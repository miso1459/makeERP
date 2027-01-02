import { and, asc, eq, sql } from 'drizzle-orm';
import { SUPPLY, values } from '../../columns.ts';
import { auditOf, type Actor } from '../audit.ts';
import { lockRow, save } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { bom_lines, items, processes } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { plain } from './items.ts';
import { applyLines, readChanges, readLines } from './lines.ts';
import { loadRefs } from './refs.ts';
import { childItems, lockBom, routingsOf, stepOf } from './routing.ts';

/** 소요량 × (1 + 로스율)은 DB에서 계산한다. */
export const realQty = (qty: unknown, loss: unknown) =>
	sql<string>`trim_scale(${qty} * (1 + ${loss}))::text`;
export const lossPct = (loss: unknown) => sql<string>`trim_scale(${loss} * 100)::text`;

export const listBom = (reader: Reader, parentId?: number) =>
	reader
		.select({
			id: bom_lines.id,
			version: bom_lines.version,
			parent_id: bom_lines.parent_id,
			parent_code: items.code,
			parent_name: items.name,
			child_id: bom_lines.child_id,
			child_code: childItems.code,
			child_name: childItems.name,
			unit: childItems.unit,
			qty: plain(bom_lines.qty),
			loss_pct: lossPct(bom_lines.loss_rate),
			real_qty: realQty(bom_lines.qty, bom_lines.loss_rate),
			supply: bom_lines.supply,
			/** 사용 공정: 공정번호/번째 */
			process_key: sql<string | null>`${bom_lines.process_id} || '/' || ${bom_lines.process_nth}`,
			process_name: processes.name,
			start_date: bom_lines.start_date,
			end_date: bom_lines.end_date,
			is_active: bom_lines.is_active,
			remark: bom_lines.remark,
			audit: auditOf('bom_lines')
		})
		.from(bom_lines)
		.innerJoin(items, eq(items.id, bom_lines.parent_id))
		.innerJoin(childItems, eq(childItems.id, bom_lines.child_id))
		.leftJoin(processes, eq(processes.id, bom_lines.process_id))
		.where(parentId ? eq(bom_lines.parent_id, parentId) : undefined)
		.orderBy(asc(items.code), asc(childItems.code), asc(bom_lines.start_date));

export type TreeNode = {
	path: string;
	level: number;
	item_id: number;
	code: string;
	name: string;
	unit: string;
	qty: string | null;
	procurement: string;
};

/** 기준일에 유효한 줄로 전체 단계를 펼친다. */
export async function bomTree(reader: Reader, itemId: number, date: string): Promise<TreeNode[]> {
	return (await reader.execute(sql`
		with recursive tree as (
			select ${itemId}::bigint as item_id, 0 as level, null::numeric as qty,
				array[]::text[] as path, null::bigint as line_id
			union all
			select b.child_id, t.level + 1, b.qty * (1 + b.loss_rate),
				t.path || (c.code || '/' || b.id), b.id
			from tree t
			join ${bom_lines} b on b.parent_id = t.item_id
			join ${items} c on c.id = b.child_id
			where b.is_active and t.level < 20
				and b.start_date <= ${date}::date and (b.end_date is null or b.end_date >= ${date}::date)
		)
		select array_to_string(t.path, '>') as path, t.level, i.id::int as item_id, i.code, i.name,
			i.unit, i.procurement, trim_scale(t.qty)::text as qty
		from tree t join ${items} i on i.id = t.item_id
		order by t.path
	`)) as unknown as TreeNode[];
}

export function readBomLine(row: Record<string, unknown>) {
	const input = new Input(row);
	const key = input.text('process_key', '사용 공정');
	const step = /^([1-9]\d{0,15})\/([1-9]\d{0,3})$/.exec(key);
	if (key && !step) input.fail('process_key', '사용 공정 값을 고르세요.');
	const line = {
		id: input.optionalId('id', '줄'),
		version: input.optionalInt('version', '버전') ?? undefined,
		values: {
			child_id: input.id('child_id', '부품'),
			qty: input.decimal('qty', '소요량', { positive: true }),
			loss_rate: input.percent('loss_pct', '로스율(%)'),
			supply: input.optionalChoice('supply', '사급구분', values(SUPPLY)),
			process_id: step ? Number(step[1]) : null,
			process_nth: step ? Number(step[2]) : null,
			...input.period(),
			is_active: input.bool('is_active'),
			remark: input.text('remark', '비고')
		}
	};
	input.done();
	return line;
}
type BomLine = ReturnType<typeof readBomLine>;

/** 한 생산품의 BOM 줄을 저장한다. 엑셀 가져오기도 이 함수를 쓴다. */
export async function storeBom(
	tx: Tx,
	actor: Actor,
	parentId: number,
	lines: BomLine[],
	removed: { id: number; version: number }[] = []
) {
	await lockBom(tx);
	const parent = await lockRow(tx, items, parentId);
	if (parent.procurement === 'buy')
		throw new AppError(`${parent.code}: 조달구분이 구매인 품목에는 BOM을 등록할 수 없습니다.`);
	const old = await tx.select().from(bom_lines).where(eq(bom_lines.parent_id, parentId));
	await loadRefs(tx, items, lines.map((l) => l.values.child_id), old.map((o) => o.child_id));

	const { steps } = (await routingsOf(tx, [parentId])).get(parentId)!;
	for (const { id, values: line } of lines) {
		const before = old.find((o) => o.id === id);
		if (line.child_id === parentId)
			throw new AppError('생산품 자신을 부품으로 넣을 수 없습니다.', { child_code: '자기 자신입니다.' });
		if (line.supply && parent.procurement !== 'outsource')
			throw new AppError('사급구분은 조달구분이 외주인 생산품에만 입력합니다.', {
				supply: '외주 품목에만 입력합니다.'
			});
		if (line.process_id && parent.issue_method !== 'by_process')
			throw new AppError('사용 공정은 자재 사용 방식이 "공정별 지정"인 생산품에만 입력합니다.');
		// 공정을 고쳐서 이미 어긋난 줄은 다른 칸을 고칠 수 있게 둔다.
		const same = before?.process_id === line.process_id && before.process_nth === line.process_nth;
		if (line.process_id && !same && stepOf(steps, line) < 0) throw new AppError('이 생산품에 없는 공정입니다. 다시 조회하세요.');
	}
	await applyLines(tx, actor, bom_lines, lines, removed, { parent_id: parentId });

	const loop = await tx.execute(sql`
		with recursive below as (
			select child_id from ${bom_lines} where parent_id = ${parentId} and is_active
			union
			select b.child_id from ${bom_lines} b join below on b.parent_id = below.child_id
			where b.is_active
		)
		select 1 from below where child_id = ${parentId}
	`);
	if (loop.length)
		throw new AppError(`${parent.code}: 생산품이 자기 하위에 들어가 저장할 수 없습니다.`, {
			child_code: '순환하는 부품입니다.'
		});
	return parentId;
}

export function saveBom(actor: Actor, data: Record<string, unknown>) {
	const head = new Input(data);
	const parentId = head.id('item_id', '생산품');
	head.done();
	const { rows, removed } = readChanges(data);
	const lines = readLines(rows, readBomLine);
	return save((tx) => storeBom(tx, actor, parentId, lines, removed));
}

/** 외주 part list를 만들 때 불러올 줄. 기준일에 유효한 사용 줄만 고른다. */
export const bomLinesOn = (reader: Reader, parentId: number, date: string) =>
	reader
		.select({
			child_id: bom_lines.child_id,
			child_code: childItems.code,
			child_name: childItems.name,
			unit: childItems.unit,
			qty: plain(bom_lines.qty),
			loss_pct: lossPct(bom_lines.loss_rate),
			supply: bom_lines.supply
		})
		.from(bom_lines)
		.innerJoin(childItems, eq(childItems.id, bom_lines.child_id))
		.where(
			and(
				eq(bom_lines.parent_id, parentId),
				eq(bom_lines.is_active, true),
				sql`daterange(${bom_lines.start_date}, ${bom_lines.end_date}, '[]') @> ${date}::date`
			)
		)
		.orderBy(asc(childItems.code));

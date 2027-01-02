import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm';
import { CATEGORY, ISSUE_METHOD, LOT_DATE, LOT_MODE, PROCUREMENT, values } from '../../columns.ts';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { bom_lines, doc_lines, item_processes, item_units, items, part_list_lines, part_lists, prices, stock_ledger } from '../db/schema.ts';
import { AppError, fieldError } from '../errors.ts';
import { Input } from '../input.ts';
import { lockPosting } from '../stock/post.ts';
import { removeMaster } from './codes.ts';

/** 끝의 0을 뺀 소수: 4.040000 → 4.04 */
export const plain = (column: unknown) => sql<string | null>`trim_scale(${column})::text`;

export async function listItems(reader: Reader) {
	const rows = await reader
		.select({
			id: items.id,
			version: items.version,
			code: items.code,
			name: items.name,
			spec: items.spec,
			category: items.category,
			unit: items.unit,
			procurement: items.procurement,
			issue_method: items.issue_method,
			allow_negative: items.allow_negative,
			inspect_in: items.inspect_in,
			inspect_final: items.inspect_final,
			inspect_ship: items.inspect_ship,
			lot_mode: items.lot_mode,
			lot_date_format: items.lot_date_format,
			lot_use_seq: items.lot_use_seq,
			shelf_days: items.shelf_days,
			safety_stock: plain(items.safety_stock),
			is_active: items.is_active,
			remark: items.remark,
			audit: auditOf('items')
		})
		.from(items)
		.orderBy(asc(items.code));
	const units = await reader
		.select({
			id: item_units.id,
			version: item_units.version,
			item_id: item_units.item_id,
			unit: item_units.unit,
			factor: plain(item_units.factor),
			audit: auditOf('item_units')
		})
		.from(item_units)
		.orderBy(asc(item_units.unit));
	const unitsOf = Map.groupBy(units, (u) => u.item_id);
	return rows.map((item) => ({ ...item, units: unitsOf.get(item.id) ?? [] }));
}

export function readItem(data: unknown) {
	const input = new Input(data);
	const id = input.optionalId('id', '품목');
	const code = id ? '' : input.code('code', '품목코드');
	const procurement = input.choice('procurement', '조달구분', values(PROCUREMENT));
	const lot_mode = input.choice('lot_mode', '로트 관리', values(LOT_MODE));
	const auto = lot_mode === 'auto';
	const fields = {
		name: input.text('name', '품목명', { required: true, max: 200 }),
		spec: input.text('spec', '규격'),
		category: input.choice('category', '품목구분', values(CATEGORY)),
		unit: input.text('unit', '재고 단위', { required: true, max: 20 }),
		procurement,
		issue_method:
			procurement === 'make'
				? input.choice('issue_method', '자재 사용 방식', values(ISSUE_METHOD))
				: null,
		allow_negative: input.bool('allow_negative'),
		inspect_in: input.bool('inspect_in'),
		inspect_final: input.bool('inspect_final'),
		inspect_ship: input.bool('inspect_ship'),
		lot_mode,
		lot_date_format: auto ? input.choice('lot_date_format', '날짜형식', values(LOT_DATE)) : null,
		lot_use_seq: auto ? input.bool('lot_use_seq') : null,
		shelf_days: input.optionalInt('shelf_days', '유효일수', { min: 1, max: 36500 }),
		safety_stock: input.optionalDecimal('safety_stock', '안전재고'),
		is_active: input.bool('is_active'),
		remark: input.text('remark', '비고')
	};
	const version = id ? input.int('version', '버전') : undefined;
	input.done();
	return { id, version, code, fields };
}

export function readUnit(data: unknown, itemUnit?: string) {
	const input = new Input(data);
	const line = {
		id: input.optionalId('id', '단위환산'),
		unit: input.text('unit', '단위', { required: true, max: 20 }),
		factor: input.decimal('factor', '환산값', { positive: true })
	};
	if (itemUnit && line.unit === itemUnit)
		input.fail('unit', '재고 단위와 같은 단위는 환산값을 등록할 수 없습니다.');
	input.done();
	return line;
}

export async function insertItem(tx: Tx, actor: Actor, item: ReturnType<typeof readItem>) {
	return insertRow(tx, actor, items, { code: item.code, ...item.fields });
}

export function saveItem(actor: Actor, data: Record<string, unknown>) {
	const item = readItem(data);
	const units = (Array.isArray(data.units) ? data.units : []).map((u) =>
		readUnit(u, item.fields.unit)
	);
	return save(async (tx) => {
		// 재고를 보고 막는 설정이 있으므로 확정과 차례를 지킨다.
		await lockPosting(tx);
		const id = item.id
			? (await updateItem(tx, actor, item.id, item.version!, item.fields)).id
			: (await insertItem(tx, actor, item)).id;
		const old = await tx.select().from(item_units).where(eq(item_units.item_id, id)).for('update');
		for (const row of old)
			if (!units.some((u) => u.id === row.id)) {
				await assertUnitFree(tx, id, row.unit);
				await deleteRow(tx, actor, item_units, row);
			}
		for (const { id: unitId, unit, factor } of units) {
			const before = old.find((o) => o.id === unitId);
			if (!before) await insertRow(tx, actor, item_units, { item_id: id, unit, factor });
			else if (before.unit !== unit || Number(before.factor) !== Number(factor)) {
				if (before.unit !== unit) await assertUnitFree(tx, id, before.unit);
				await updateRow(tx, actor, item_units, before, { unit, factor });
			}
		}
		return id;
	});
}

async function assertUnitFree(tx: Tx, itemId: number, unit: string) {
	if (await tx.$count(prices, and(eq(prices.item_id, itemId), eq(prices.unit, unit))))
		throw new AppError(`단위 ${unit}: 단가 이력에서 쓰고 있어 바꾸거나 지울 수 없습니다.`);
}

async function updateItem(
	tx: Tx,
	actor: Actor,
	id: number,
	version: number,
	fields: ReturnType<typeof readItem>['fields']
) {
	const before = await lockRow(tx, items, id, version);
	if (before.unit !== fields.unit) {
		const used =
			(await tx.$count(item_units, eq(item_units.item_id, id))) +
			(await tx.$count(bom_lines, or(eq(bom_lines.parent_id, id), eq(bom_lines.child_id, id)))) +
			(await tx.$count(part_lists, eq(part_lists.item_id, id))) +
			(await tx.$count(part_list_lines, eq(part_list_lines.child_id, id))) +
			(await tx.$count(prices, eq(prices.item_id, id)));
		if (used)
			throw fieldError(
				'unit',
				'단위환산, BOM, 외주 part list, 단가에서 쓰는 품목은 재고 단위를 바꿀 수 없습니다.'
			);
	}
	if (before.unit !== fields.unit && (await tx.$count(doc_lines, eq(doc_lines.item_id, id))))
		throw fieldError('unit', '전표에서 쓴 품목은 재고 단위를 바꿀 수 없습니다.');
	if ((before.lot_mode === 'none') !== (fields.lot_mode === 'none') && (await tx.$count(stock_ledger, eq(stock_ledger.item_id, id))))
		throw fieldError('lot_mode', '재고가 움직인 적이 있는 품목은 로트 사용 여부를 바꿀 수 없습니다.');
	if (before.allow_negative && !fields.allow_negative) {
		const [minus] = (await tx.execute(sql`
			select w.name, b.date::text as date from (
				select warehouse_id, date, sum(sum(qty)) over (partition by warehouse_id, lot_id order by date) as balance
				from stock_ledger where item_id = ${id} and state = 'ok' and id not in (select id from stock_kept) group by warehouse_id, lot_id, date
			) b join warehouses w on w.id = b.warehouse_id
			where b.balance < 0 and b.date >= coalesce((select max(month) + interval '1 month' from stock_closings), '-infinity'::timestamp)
			order by b.date limit 1
		`)) as unknown as { name: string; date: string }[];
		if (minus) throw fieldError('allow_negative', `${minus.date}에 ${minus.name}의 재고가 마이너스라 허용을 끌 수 없습니다.`);
	}
	if (before.procurement !== 'buy' && fields.procurement === 'buy') {
		const used =
			(await tx.$count(bom_lines, eq(bom_lines.parent_id, id))) +
			(await tx.$count(item_processes, eq(item_processes.item_id, id)));
		if (used)
			throw fieldError('procurement', 'BOM이나 공정이 등록된 생산품은 조달구분을 구매로 바꿀 수 없습니다.');
	}
	if (before.procurement === 'outsource' && fields.procurement !== 'outsource') {
		if (await tx.$count(bom_lines, and(eq(bom_lines.parent_id, id), isNotNull(bom_lines.supply))))
			throw fieldError('procurement', 'BOM에 사급구분이 남아 있어 조달구분을 바꿀 수 없습니다.');
		if (await tx.$count(part_lists, eq(part_lists.item_id, id)))
			throw fieldError('procurement', '외주 part list가 있어 조달구분을 바꿀 수 없습니다.');
	}
	if (before.issue_method === 'by_process' && fields.issue_method !== 'by_process') {
		if (
			await tx.$count(
				bom_lines,
				and(eq(bom_lines.parent_id, id), isNotNull(bom_lines.item_process_id))
			)
		)
			throw fieldError(
				'issue_method',
				'BOM에 사용 공정이 남아 있어 자재 사용 방식을 바꿀 수 없습니다. 사용 공정을 먼저 비우세요.'
			);
	}
	return updateRow(tx, actor, items, before, fields);
}

export const removeItem = (actor: Actor, data: Record<string, unknown>) =>
	removeMaster(actor, items, data);

export async function findItem(reader: Reader, id: number) {
	if (!Number.isSafeInteger(id)) return null;
	const [item] = await reader
		.select({
			id: items.id,
			code: items.code,
			name: items.name,
			unit: items.unit,
			procurement: items.procurement,
			issue_method: items.issue_method
		})
		.from(items)
		.where(eq(items.id, id));
	return item ?? null;
}

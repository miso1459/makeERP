import { eq, sql } from 'drizzle-orm';
import { fromQty, halfStep, timesUnit, toQty } from '../../qty.ts';
import { today } from '../input.ts';
import { loadFormats, QTY_SCALE } from '../settings.ts';
import type { Reader, Tx } from '../db/index.ts';
import { doc_lines, docs, lots, order_parts, order_steps } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { lockBom, routingsOf, stepOf } from '../master/routing.ts';
import type { Context, Handler, Line } from './core.ts';
import { needSource, receive } from './purchase.ts';

export const production_order: Handler = {
	prepare({ lines, items, sources }) {
		if (lines.length !== 1) throw new AppError('제조오더에는 생산품을 하나만 넣습니다.');
		const [line] = lines;
		if (items.get(line.item_id)!.procurement === 'buy')
			throw new AppError('조달구분이 구매인 품목은 생산할 수 없습니다.', { item_id: '생산품을 고르세요.' });
		const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
		if (source && source.doc.kind !== 'sales_order') throw new AppError('수주만 연결할 수 있습니다.');
	},
	/** 오늘 유효한 BOM과, 품목별공정이나 표준공정을 저장한다. 그 뒤에 기준정보를 고쳐도 바뀌지 않는다. */
	async confirm({ tx, lines: [line], items }) {
		const item = items.get(line.item_id)!;
		await lockBom(tx);
		const bom = (await tx.execute(sql`
			select b.child_id::int as item_id, b.process_id::int as process_id, b.process_nth, (b.qty * (1 + b.loss_rate))::text as unit_qty, i.code
			from bom_lines b join items i on i.id = b.child_id
			where b.parent_id = ${item.id} and b.is_active and daterange(b.start_date, b.end_date, '[]') @> ${today()}::date
		`)) as unknown as { item_id: number; process_id: number | null; process_nth: number | null; unit_qty: string; code: string }[];
		if (bom.length === 0) throw new AppError(`${item.code}: 오늘 쓰는 BOM이 없습니다. BOM등록에서 부품을 넣으세요.`);
		const { steps: routing } = (await routingsOf(tx, [item.id])).get(item.id)!;
		const byProcess = item.issue_method === 'by_process' && routing.length > 0;
		// 공정을 모두 지웠는데 사용 공정을 정한 부품이 남아 있으면, 모두 한 공정에서 차감하지 않고 알린다.
		const missing = bom.filter((b) => item.issue_method === 'by_process' && (byProcess || b.process_id) && stepOf(routing, b) < 0);
		if (missing.length)
			throw new AppError(`BOM에 사용 공정이 없는 부품이 있습니다: ${missing.map((m) => m.code).join(', ')}. BOM등록에서 사용 공정을 다시 정하세요.`);
		const steps = await tx
			.insert(order_steps)
			.values(
				routing.length
					? routing.map((s) => ({ line_id: line.id, seq: s.seq, process_id: s.process_id, name: s.process_name, inspect: s.inspect }))
					: [{ line_id: line.id, seq: 10, process_id: null, name: '생성공정', inspect: false }]
			)
			.returning();
		const fixed = item.issue_method === 'first' ? steps[0] : steps.at(-1)!;
		await tx.insert(order_parts).values(
			bom.map((b) => ({
				line_id: line.id,
				item_id: b.item_id,
				unit_qty: b.unit_qty,
				step_id: byProcess ? steps[stepOf(routing, b)].id : fixed.id
			}))
		);
		return tooSmall(tx, [line.id]);
	}
};

export type StepState = {
	id: number;
	seq: number;
	name: string;
	inspect: boolean;
	good: string;
	bad: string;
	passed: string;
	failed: string;
	/** 이 공정에 넣을 수 있는 수량의 합계 */
	limit: string;
	left: string;
	last: boolean;
};

/** 공정마다 지금까지의 실적과 더 넣을 수 있는 수량 */
export async function stepStates(reader: Reader, lineIds: number[]): Promise<Map<number, StepState[]>> {
	if (lineIds.length === 0) return new Map();
	const rows = (await reader.execute(sql`
		select s.line_id::int as line_id, s.id::int as id, s.seq, s.name, s.inspect, o.base_qty::text as order_qty,
			coalesce(r.good, 0)::text as good, coalesce(r.bad, 0)::text as bad,
			coalesce(c.passed, 0)::text as passed, coalesce(c.failed, 0)::text as failed
		from order_steps s join doc_lines o on o.id = s.line_id
		left join lateral (
			select sum(l.qty) as good, sum(l.bad_qty) as bad from doc_lines l join docs d on d.id = l.doc_id
			where l.step_id = s.id and d.status = 'confirmed' and d.kind = 'production_result'
		) r on true
		left join lateral (
			select sum(i.qty) as passed, sum(i.bad_qty) as failed from doc_lines i join docs d on d.id = i.doc_id
			join doc_lines l on l.id = i.source_line_id
			where l.step_id = s.id and d.status = 'confirmed' and d.kind = 'inspection'
		) c on true
		where s.line_id in ${lineIds} order by s.line_id, s.seq
	`)) as unknown as (Omit<StepState, 'limit' | 'left' | 'last'> & { line_id: number; order_qty: string })[];
	const result = new Map<number, StepState[]>();
	for (const [lineId, steps] of Map.groupBy(rows, (r) => r.line_id)) {
		let limit = toQty(steps[0].order_qty);
		result.set(
			lineId,
			steps.map((s, i) => {
				const last = i === steps.length - 1;
				const state = {
					...s,
					good: fromQty(toQty(s.good)),
					bad: fromQty(toQty(s.bad)),
					passed: fromQty(toQty(s.passed)),
					failed: fromQty(toQty(s.failed)),
					limit: fromQty(limit),
					left: fromQty(limit - toQty(s.good) - toQty(s.bad)),
					last
				};
				limit = s.inspect && !last ? toQty(s.passed) : toQty(s.good);
				return state;
			})
		);
	}
	return result;
}

/** 오더 수량 − 마지막 공정 양품 − 모든 불량 − 공정검사 불합격 */
export function orderLeft(orderQty: string, steps: StepState[]): bigint {
	return steps.reduce(
		(left, s) => left - toQty(s.bad) - (s.last ? toQty(s.good) : s.inspect ? toQty(s.failed) : 0n),
		toQty(orderQty)
	);
}

export async function checkSteps(tx: Tx, orderLineId: number) {
	// 자릿수보다 자세한 오더를 보이는 수량으로 마칠 수 있다.
	const half = halfStep((await loadFormats(tx)).qty);
	for (const step of (await stepStates(tx, [orderLineId])).get(orderLineId) ?? [])
		if (toQty(step.left) < -half)
			throw new AppError(
				`${step.name}: 넣을 수 있는 수량(${step.limit})보다 ${step.left.slice(1)} 많아집니다. ${step.seq === 10 ? '' : '앞 공정의 양품이나 합격 수량을 확인하세요.'}`.trim(),
				{ qty: '넣을 수 있는 수량을 넘었습니다.' }
			);
}

/**
 * 이 실적으로 차감할 부품과 수량. 실적마다 반올림하면 작은 소요량이 사라지므로,
 * 지금까지의 실적에 드는 수량에서 이미 차감한 수량을 뺀다. line은 지금 확정하는 실적의 줄이다.
 */
export async function partsFor(reader: Reader, stepId: number, total: bigint, line?: { id: number; doc_id: number }) {
	const parts = await reader.select().from(order_parts).where(eq(order_parts.step_id, stepId)).orderBy(order_parts.id);
	if (parts.length === 0) return [];
	const { qty: scale } = await loadFormats(reader);
	const [made] = (await reader.execute(sql`
		select coalesce(sum(l.qty + coalesce(l.bad_qty, 0)), 0)::text as qty from doc_lines l join docs d on d.id = l.doc_id
		where l.step_id = ${stepId} and d.kind = 'production_result' and d.status = 'confirmed'
			${line ? sql`and (l.doc_id <> ${line.doc_id} or l.id < ${line.id})` : sql``}
	`)) as unknown as { qty: string }[];
	const used = (await reader.execute(sql`
		select g.item_id::int as item_id, (-sum(g.qty))::text as qty from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
		where l.step_id = ${stepId} and d.kind = 'production_result' and d.status = 'confirmed' and g.item_id <> l.item_id group by 1
	`)) as unknown as { item_id: number; qty: string }[];
	return parts.map((p) => {
		const need = timesUnit(toQty(made.qty) + total, p.unit_qty, scale) - toQty(used.find((u) => u.item_id === p.item_id)?.qty);
		return { item_id: p.item_id, qty: need > 0n ? need : 0n };
	});
}
/** 오더를 모두 만들어도 반올림하면 0이 되어 차감되지 않는 자재 */
export async function tooSmall(tx: Tx, lineIds: number[]): Promise<string> {
	const rows = (await tx.execute(sql`
		select distinct i.code from order_parts p join doc_lines l on l.id = p.line_id join items i on i.id = p.item_id
		where p.line_id in ${lineIds} and ${NEED} = 0 order by 1
	`)) as unknown as { code: string }[];
	return rows.length
		? `필요 수량이 수량 자릿수보다 작아 차감되지 않는 자재가 있습니다: ${rows.map((r) => r.code).join(', ')}. 더 작은 재고 단위로 등록하거나 시스템설정의 수량 자릿수를 늘리세요.`
		: '';
}
/** 오더 줄(l)에 드는 자재(p)의 수량 */
export const NEED = sql`round(p.unit_qty * l.qty * l.factor / l.divisor, ${QTY_SCALE})`;

async function orderOf(tx: Tx, line: Pick<Line, 'source_line_id' | 'step_id'>) {
	const [step] = line.step_id ? await tx.select().from(order_steps).where(eq(order_steps.id, line.step_id)) : [];
	if (!step || step.line_id !== line.source_line_id) throw new AppError('공정을 다시 불러오세요.');
	const [row] = await tx
		.select({ doc: docs })
		.from(doc_lines)
		.innerJoin(docs, eq(docs.id, doc_lines.doc_id))
		.where(eq(doc_lines.id, step.line_id));
	return { step, order: row.doc };
}

export const production_result: Handler = {
	prepare(p) {
		needSource(p, ['production_order'], '공정');
		for (const line of p.lines) {
			line.bad_qty ??= '0';
			if (toQty(line.bad_qty) > 0n && !line.defect_type_id)
				throw new AppError(`${line.seq}번 줄: 불량이 있으면 불량 유형을 고르세요.`, { defect_type_id: '고르세요.' });
			if (toQty(line.bad_qty) === 0n) line.defect_type_id = null;
		}
	},
	async confirm(c) {
		for (const line of c.lines) {
			const { step, order } = await orderOf(c.tx, line as never);
			if (order.status !== 'confirmed' || order.is_closed) throw new AppError(`${order.no}은 진행 중인 제조오더가 아닙니다.`);
			if (order.doc_date > c.doc.doc_date)
				throw new AppError(`${order.no}의 오더일(${order.doc_date})보다 빠른 날짜로는 실적을 넣을 수 없습니다.`);
			await consume(c, line, step.id, order.warehouse_id!);
			const states = (await stepStates(c.tx, [step.line_id])).get(step.line_id)!;
			if (states.at(-1)!.id === step.id && toQty(line.qty) > 0n)
				await receive(c, line, order.to_warehouse_id!, c.items.get(line.item_id)!.inspect_final);
		}
		for (const id of new Set(c.lines.map((l) => l.source_line_id!))) await checkSteps(c.tx, id);
	},
	async canceled({ tx, lines }) {
		for (const id of new Set(lines.map((l) => l.source_line_id!))) await checkSteps(tx, id);
	}
};

/** 양품과 불량을 더한 수량만큼 그 공정의 부품을 차감한다. */
async function consume({ tx, post }: Context, line: Line, stepId: number, warehouse_id: number) {
	for (const part of await partsFor(tx, stepId, toQty(line.qty) + toQty(line.bad_qty), line)) {
		if (part.qty === 0n) continue;
		const prefer = line.lot_picks?.[part.item_id] ?? null;
		if (prefer && !(await tx.$count(lots, sql`${lots.id} = ${prefer} and ${lots.item_id} = ${part.item_id}`)))
			throw new AppError('고른 로트를 찾을 수 없습니다. 다시 고르세요.');
		for (const { lot_id, qty } of await post.allocate(part.item_id, warehouse_id, part.qty, { prefer }))
			await post.add([{ line_id: line.id, item_id: part.item_id, warehouse_id, state: 'ok', lot_id, qty: -qty }]);
	}
}

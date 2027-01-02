import { sql } from 'drizzle-orm';
import { divide, fromQty, halfStep, roundTo, timesUnit, toQty } from '../../qty.ts';
import { confirmedOf } from '../audit.ts';
import type { Reader } from '../db/index.ts';
import { orderLeft, stepStates } from '../docs/production.ts';
import { LEFT_SQL } from '../docs/queries.ts';
import { AppError } from '../errors.ts';
import { Input, today } from '../input.ts';
import { loadFormats } from '../settings.ts';

/** 오더와 공정별 진행률 */
export async function listProgress(reader: Reader) {
	const orders = (await reader.execute(sql`
		select l.id::int as line_id, d.id::int as doc_id, d.no, d.doc_date::text as doc_date, l.due_date::text as due_date, d.is_closed, i.code as item_code, i.name as item_name, i.unit, trim_scale(l.base_qty)::text as order_qty, ${confirmedOf('d')} as audit
		from docs d join doc_lines l on l.doc_id = d.id join items i on i.id = l.item_id
		where d.kind = 'production_order' and d.status = 'confirmed' order by d.doc_date desc, d.no desc
	`)) as unknown as { line_id: number; is_closed: boolean; order_qty: string; due_date: string | null; [key: string]: unknown }[];
	const states = await stepStates(reader, orders.map((o) => o.line_id));
	const now = today();
	const half = halfStep((await loadFormats(reader)).qty);
	return orders.flatMap(({ line_id, is_closed, ...order }) => {
		const steps = states.get(line_id) ?? [];
		const left = orderLeft(order.order_qty, steps);
		const status = is_closed ? 'closed' : left < half ? 'done' : order.due_date && order.due_date < now ? 'late' : 'open';
		return steps.map((s) => ({
			...order,
			id: s.id,
			step_name: s.name,
			limit: s.limit,
			good: s.good,
			bad: s.bad,
			passed: s.inspect && !s.last ? s.passed : null,
			left: s.left,
			percent: fromQty(divide(toQty(s.good) * 10000n, toQty(order.order_qty)), 2),
			order_left: fromQty(left),
			status
		}));
	});
}

type Edge = { parent_id: number; child_id: number; unit_qty: string };

/** 만들 수량에 필요한 자재. 위 단계의 부족분만 아래 단계로 펼친다. */
export async function listRequirements(reader: Reader, data: Record<string, unknown>) {
	const wanted = (Array.isArray(data.rows) ? data.rows : []).map((row) => {
		const input = new Input(row);
		const r = { item_id: input.id('item_id', '생산품'), qty: input.decimal('qty', '수량', { positive: true }) };
		input.done();
		return r;
	});
	if (wanted.length === 0) throw new AppError('생산품과 수량을 넣으세요.');
	const edges = (await reader.execute(sql`
		select parent_id::int as parent_id, child_id::int as child_id, (qty * (1 + loss_rate))::text as unit_qty from bom_lines
		where is_active and daterange(start_date, end_date, '[]') @> ${today()}::date
	`)) as unknown as Edge[];
	const children = Map.groupBy(edges, (e) => e.parent_id);
	const items = new Map(
		(
			(await reader.execute(sql`
				select i.id::int as id, i.code, i.name, i.unit, i.procurement, coalesce((select sum(s.qty) from free_stock s where s.item_id = i.id), 0)::text as ok,
					coalesce((select sum(${LEFT_SQL}) from doc_lines l join docs d on d.id = l.doc_id where l.item_id = i.id and d.status = 'confirmed' and not d.is_closed
						and d.kind in ('purchase_order', 'subcontract_order') and ${LEFT_SQL} > 0), 0)::text as incoming
				from items i
			`)) as unknown as { id: number; code: string; name: string; unit: string; procurement: string; ok: string; incoming: string }[]
		).map((i) => [i.id, i])
	);
	// 여러 경로로 쓰는 품목은 가장 아래 단계에서 한 번만 계산한다.
	const level = new Map<number, number>();
	const visit = (id: number, depth: number) => {
		if ((level.get(id) ?? -1) >= depth) return;
		level.set(id, depth);
		for (const e of children.get(id) ?? []) visit(e.child_id, depth + 1);
	};
	const { qty: scale } = await loadFormats(reader);
	const gross = new Map<number, bigint>();
	const make = new Map<number, bigint>();
	for (const w of wanted) {
		if (!items.has(w.item_id)) throw new AppError('없는 품목입니다.');
		visit(w.item_id, 0);
		make.set(w.item_id, (make.get(w.item_id) ?? 0n) + roundTo(toQty(w.qty), scale));
	}
	const rows = [];
	for (const [id, depth] of [...level].sort((a, b) => a[1] - b[1])) {
		const item = items.get(id)!;
		// 생산품마다 반올림하면 작은 소요량이 합계에서 사라지므로 모두 더한 뒤 한 번만 반올림한다.
		const total = gross.get(id) ?? 0n;
		const need = roundTo(total, scale);
		const ok = toQty(item.ok);
		const lack = need > ok ? need - (ok > 0n ? ok : 0n) : 0n;
		const build = (make.get(id) ?? 0n) + lack;
		if (item.procurement !== 'buy')
			for (const e of children.get(id) ?? [])
				gross.set(e.child_id, (gross.get(e.child_id) ?? 0n) + timesUnit(build, e.unit_qty, 6));
		if (total === 0n) continue;
		const short = need - ok - toQty(item.incoming);
		rows.push({
			id, level: depth, item_code: item.code, item_name: item.name, unit: item.unit, procurement: item.procurement,
			need: fromQty(need), ok: fromQty(ok), incoming: fromQty(toQty(item.incoming)), short: fromQty(short > 0n ? short : 0n)
		});
	}
	return rows;
}

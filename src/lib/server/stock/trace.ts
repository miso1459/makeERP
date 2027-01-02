import { sql } from 'drizzle-orm';
import type { Reader } from '../db/index.ts';

export type TraceRow = {
	id: string;
	direction: 'back' | 'forward';
	level: number;
	kind: 'material' | 'product' | 'receipt' | 'shipment';
	no: string;
	doc_id: number | null;
	doc_kind: string;
	doc_date: string | null;
	item_code: string;
	item_name: string;
	unit: string;
	lot_id: number | null;
	lot_no: string;
	qty: string;
	partner_name: string | null;
};
const LIMIT = 15;

/**
 * 제조오더와 외주 발주 단위로 잇는다. used는 오더가 쓴 자재 로트, made는 오더가 만든 로트.
 * 유상 자재는 외주처에서 차감하지 않으므로 그 발주에 출고한 로트를 쓴 것으로 본다.
 */
const EDGES = sql`
	moved as (
		select l.source_line_id as order_line, g.item_id, g.lot_id, sum(g.qty) as qty,
			case when d.kind <> 'supply_issue' and g.item_id = l.item_id then 'made' else 'used' end as side
		from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
		where g.lot_id is not null and l.source_line_id is not null and g.state in ('ok', 'wait')
			and (d.kind in ('production_result', 'subcontract_receipt') or d.kind = 'supply_issue' and l.supply = 'paid')
		group by 1, 2, 3, 5
	), used as (select order_line, item_id, lot_id, -qty as qty from moved where side = 'used' and qty < 0),
	made as (select order_line, item_id, lot_id, qty from moved where side = 'made' and qty > 0)`;

type Edge = Omit<TraceRow, 'id' | 'direction' | 'level'> & { from_lot: number };

const related = (reader: Reader, lots: number[], back: boolean) => {
	const [from, to] = back ? [sql`made`, sql`used`] : [sql`used`, sql`made`];
	return reader.execute(sql`
		with ${EDGES}
		select f.lot_id::int as from_lot, ${back ? 'material' : 'product'}::text as kind, d.no, d.id::int as doc_id, d.kind as doc_kind,
			d.doc_date::text as doc_date, i.code as item_code, i.name as item_name, i.unit, t.lot_id::int as lot_id, lots.lot_no,
			trim_scale(t.qty)::text as qty, p.name as partner_name
		from ${from} f join ${to} t on t.order_line = f.order_line
		join doc_lines o on o.id = f.order_line join docs d on d.id = o.doc_id left join partners p on p.id = d.partner_id
		join items i on i.id = t.item_id join lots on lots.id = t.lot_id
		where f.lot_id in ${lots} order by i.code, lots.lot_no, d.no
	`) as unknown as Promise<Edge[]>;
};

/** 로트가 처음 들어온 입고(뒤로)나 나간 출고(앞으로) */
const ends = (reader: Reader, lots: number[], back: boolean) =>
	reader.execute(sql`
		select g.lot_id::int as from_lot, ${back ? 'receipt' : 'shipment'}::text as kind, d.no, d.id::int as doc_id, d.kind as doc_kind,
			d.doc_date::text as doc_date, i.code as item_code, i.name as item_name, i.unit, g.lot_id::int as lot_id, t.lot_no,
			trim_scale(abs(sum(g.qty)))::text as qty, p.name as partner_name
		from stock_ledger g join docs d on d.id = g.doc_id join items i on i.id = g.item_id join lots t on t.id = g.lot_id
		left join partners p on p.id = d.partner_id
		where g.lot_id in ${lots} and d.status = 'confirmed' and d.kind = ${back ? 'receipt' : 'shipment'}
			and g.state in ('ok', 'wait', 'hold')
		group by g.lot_id, d.id, i.id, t.lot_no, p.name having sum(g.qty) <> 0 order by d.no
	`) as unknown as Promise<Edge[]>;

/** 고른 로트에서 자재 로트(뒤로)와 제품 로트, 고객(앞으로)을 단계마다 찾는다. */
export async function traceLot(reader: Reader, lotId: number): Promise<TraceRow[]> {
	const rows: TraceRow[] = [];
	for (const back of [true, false]) {
		const found: (Edge & { level: number })[] = [];
		const seen = new Set([lotId]);
		let lots = [lotId];
		for (let level = 1; lots.length > 0 && level <= LIMIT; level++) {
			const [next, last] = [await related(reader, lots, back), await ends(reader, lots, back)];
			found.push(...[...next, ...last].map((e) => ({ ...e, level })));
			lots = [...new Set(next.map((e) => e.lot_id!))].filter((id) => !seen.has(id));
			for (const id of lots) seen.add(id);
		}
		// 로트마다 처음 나온 자리 아래에 그 로트의 다음 단계를 붙여 나무 차례로 놓는다.
		const placed = new Set<number>();
		const put = (lot: number) => {
			if (placed.has(lot)) return;
			placed.add(lot);
			for (const edge of found.filter((e) => e.from_lot === lot)) {
				rows.push({ ...edge, id: String(rows.length + 1), direction: back ? 'back' : 'forward' });
				if (edge.kind === 'material' || edge.kind === 'product') put(edge.lot_id!);
			}
		};
		put(lotId);
	}
	return rows;
}

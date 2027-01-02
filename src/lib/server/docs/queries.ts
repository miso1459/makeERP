import { sql, type SQL } from 'drizzle-orm';
import { docKind, type DocKindId } from '../../doc-kinds.ts';
import { fromQty, halfStep, toQty } from '../../qty.ts';
import { auditOf, confirmedOf } from '../audit.ts';
import type { Reader } from '../db/index.ts';
import { AppError } from '../errors.ts';
import { factorsOf } from '../master/units.ts';
import { loadFormats, remains } from '../settings.ts';
import { NEED, stepStates, partsFor } from './production.ts';
import { priceSql } from './pricing.ts';
import { listPending } from './quality.ts';
import { UNASSIGNED } from './stock.ts';

type Row = Record<string, unknown>;
const run = <T = Row>(reader: Reader, query: SQL) => reader.execute(query) as unknown as Promise<T[]>;
/** 단가를 볼 수 없으면 조회하지 않는다. */
const money = (price: boolean, column: SQL, name: string) => (price ? sql`, ${column} as ${sql.raw(name)}` : sql``);

const laterStep = (step: SQL) => sql`exists (select 1 from order_steps s1 join order_steps s2 on s2.line_id = s1.line_id and s2.seq > s1.seq where s1.id = ${step})`;

/** 오더 줄 하나(l, 전표 d)의 잔량, 전표 단위. 입고와 출고는 오더와 단위가 같아 끝수가 생기지 않는다. */
const LEFT = sql`case when d.kind = 'production_order' then l.qty - (
		select coalesce(sum(r.bad_qty + case when ${laterStep(sql`r.step_id`)} then coalesce((
				select sum(n.bad_qty) from doc_lines n join docs nd on nd.id = n.doc_id where n.source_line_id = r.id and nd.kind = 'inspection' and nd.status = 'confirmed'
			), 0) else r.qty end), 0)
		from doc_lines r join docs rd on rd.id = r.doc_id where r.source_line_id = l.id and rd.kind = 'production_result' and rd.status = 'confirmed'
	) else l.qty - (
		select coalesce(sum(c.qty), 0) from doc_lines c join docs cd on cd.id = c.doc_id
		where c.source_line_id = l.id and cd.kind in ('receipt', 'subcontract_receipt', 'shipment') and cd.status in ('waiting', 'confirmed')
	) end`;
const DONE = sql`case when d.status <> 'confirmed' or d.kind not in ('purchase_order', 'subcontract_order', 'sales_order', 'production_order') then d.status
	when d.is_closed then 'closed'
	when not exists (select 1 from doc_lines l where l.doc_id = d.id and ${remains(LEFT)}) then 'done' else d.status end`;

/** 이 줄을 불러온 전표들의 합계, 전표 단위 */
const used = (kinds: string[]) => sql`(select coalesce(sum(c.qty), 0) from doc_lines c join docs cd on cd.id = c.doc_id
	where c.source_line_id = l.id and cd.kind in ${kinds} and cd.status in ('waiting', 'confirmed'))`;

export const listDocs = (reader: Reader, kind: DocKindId, { from, to, price }: { from: string; to: string; price: boolean }) => {
	const def = docKind(kind);
	return run(
		reader,
		sql`
		select d.id::int as id, d.no, d.doc_date::text as doc_date, ${DONE} as status, p.code as partner_code, p.name as partner_name,
			w.name as warehouse_name, w2.name as to_warehouse_name, x.line_count, x.item_text, x.qty,
			(select json_agg(json_build_object('unit', q.unit, 'qty', q.qty))
				from (select unit, trim_scale(sum(qty))::text as qty from doc_lines where doc_id = d.id group by unit) q) as qty_units,
			${def.dueDate ? sql`x.due_date` : sql`null`} as due_date, u.name as created_name, d.remark, ${auditOf('d')} as audit
			${def.price ? money(price, sql`x.amount`, 'amount') : sql``}
			${def.price && def.order ? money(price, sql`x.price_kind`, 'price_kind') : sql``}
		from docs d left join partners p on p.id = d.partner_id left join warehouses w on w.id = d.warehouse_id
		left join warehouses w2 on w2.id = d.to_warehouse_id left join users u on u.id = d.created_by
		left join lateral (
			select count(*)::int as line_count, min(i.name) filter (where l.seq = 1) || case when count(*) > 1 then ' 외 ' || count(*) - 1 || '건' else '' end as item_text,
				case when count(distinct l.unit) = 1 then trim_scale(sum(l.qty))::text end as qty,
				trim_scale(sum(l.amount))::text as amount, min(l.due_date)::text as due_date,
				case when bool_or(l.price_kind = 'provisional') then 'provisional' else 'final' end as price_kind
			from doc_lines l join items i on i.id = l.item_id where l.doc_id = d.id
		) x on true
		where d.kind = ${kind} and d.doc_date between ${from} and ${to} order by d.doc_date desc, d.id desc limit 5000`
	);
};

export type DocHead = {
	id: number; version: number; kind: DocKindId; no: string; doc_date: string; status: string; shown_status: string;
	partner_id: number | null; partner_code: string; partner_name: string; warehouse_id: number | null; to_warehouse_id: number | null;
	warehouse_name: string; to_warehouse_name: string;
	is_closed: boolean; auto_confirmed: boolean; request_date: string | null; remark: string; created_by: number | null; created_name: string; confirmed_name: string; confirmed_at: string | null; copied_no: string;
};

export async function readDoc(reader: Reader, kind: DocKindId, id: number, { price }: { price: boolean }) {
	if (!Number.isSafeInteger(id) || id <= 0) return null;
	const [head] = await run<DocHead>(
		reader,
		sql`
		select d.id::int as id, d.version, d.kind, d.no, d.doc_date::text as doc_date, d.status, ${DONE} as shown_status,
			d.partner_id::int as partner_id, p.code as partner_code, p.name as partner_name,
			d.warehouse_id::int as warehouse_id, d.to_warehouse_id::int as to_warehouse_id, w.name as warehouse_name, w2.name as to_warehouse_name,
			d.is_closed, d.auto_confirmed, d.request_date::text as request_date, d.remark, d.created_by::int as created_by, u.name as created_name, cu.name as confirmed_name, d.confirmed_at, o.no as copied_no
		from docs d left join partners p on p.id = d.partner_id left join users u on u.id = d.created_by left join users cu on cu.id = d.confirmed_by
		left join docs o on o.id = d.copied_from left join warehouses w on w.id = d.warehouse_id left join warehouses w2 on w2.id = d.to_warehouse_id
		where d.id = ${id} and d.kind = ${kind}`
	);
	if (!head) return null;
	const lines = await run(
		reader,
		sql`
		select l.id::int as id, l.version, l.seq, l.item_id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit as item_unit, i.lot_mode,
			trim_scale(l.qty)::text as qty, trim_scale(l.bad_qty)::text as bad_qty, l.unit, trim_scale(l.factor)::text as factor, trim_scale(l.base_qty)::text as base_qty,
			trim_scale(l.request_qty)::text as request_qty, l.due_date::text as due_date, l.source_line_id::int as source_line_id, sd.no as source_no, sd.kind as source_kind, coalesce(sd.request_date, sd.doc_date)::text as request_date,
			l.part_id::int as part_id, l.step_id::int as step_id, s.name as step_name, l.stock_state, l.lot_no, l.lot_picks, l.vendor_lot, l.expiry::text as expiry,
			trim_scale(l.system_qty)::text as system_qty, trim_scale(l.qty - l.system_qty)::text as diff_qty, l.supply, l.disposal,
			l.defect_type_id::int as defect_type_id, f.name as defect_name, l.reason, l.return_free, l.remark,
			${docKind(kind).order ? sql`trim_scale(${LEFT})::text` : sql`null`} as left_qty,
			${['receipt', 'subcontract_receipt', 'shipment'].includes(kind) ? sql`(select string_agg(distinct t.lot_no, ', ') from stock_ledger g join lots t on t.id = g.lot_id where g.line_id = l.id and g.item_id = l.item_id)` : sql`null`} as used_lots,
			${kind === 'inspection' ? sql`case when sd.kind = 'shipment' then 'ship' when sd.kind <> 'production_result' then 'in' when ${laterStep(sql`sl.step_id`)} then 'process' else 'final' end` : sql`null`} as "check"
			${money(price, sql`trim_scale(l.price)::text`, 'price')} ${money(price, sql`l.price_kind`, 'price_kind')} ${money(price, sql`trim_scale(l.amount)::text`, 'amount')},
			${auditOf('l')} as audit
		from doc_lines l join docs d on d.id = l.doc_id join items i on i.id = l.item_id left join doc_lines sl on sl.id = l.source_line_id left join docs sd on sd.id = sl.doc_id
		left join order_steps s on s.id = coalesce(l.step_id, sl.step_id) left join defect_types f on f.id = l.defect_type_id
		where l.doc_id = ${id} order by l.seq`
	);
	return { head, lines };
}

/** 제조오더의 공정과 부품, 외주 발주의 사급대상 */
export async function readOrderDetail(reader: Reader, kind: DocKindId, lineIds: number[], price: boolean) {
	if (!['production_order', 'subcontract_order'].includes(kind) || lineIds.length === 0) return null;
	const parts = await run(
		reader,
		sql`
		select p.id::int as id, o.code as order_item, i.code as item_code, i.name as item_name, i.unit, s.name as step_name, p.supply,
			trim_scale(p.unit_qty)::text as unit_qty, trim_scale(${NEED})::text as need_qty,
			trim_scale(case when p.supply is null then coalesce((
				select -sum(g.qty) from stock_ledger g join doc_lines r on r.id = g.line_id where r.source_line_id = l.id and r.step_id = p.step_id and g.item_id = p.item_id and g.item_id <> r.item_id
			), 0) else coalesce((
				select sum(c.base_qty) from doc_lines c join docs cd on cd.id = c.doc_id where c.part_id = p.id and cd.status = 'confirmed'
			), 0) end)::text as done_qty ${money(price, sql`trim_scale(p.price)::text`, 'price')}
		from order_parts p join doc_lines l on l.id = p.line_id join items o on o.id = l.item_id join items i on i.id = p.item_id left join order_steps s on s.id = p.step_id
		where p.line_id in ${lineIds} order by l.seq, s.seq, i.code`
	);
	return { parts, steps: [...(await stepStates(reader, lineIds)).values()].flat() };
}

type Filter = {
	partner_id: number | null; warehouse_id: number | null; date: string; price: boolean;
	/** 일괄 처리: 작성 중인 수량을 함께 읽고, 원전표의 날짜나 줄로 좁힌다. */
	batch?: { from?: string; to?: string; lines?: number[] };
};
export const SOURCE_LIMIT = 2000;

/** 불러올 수 있는 줄. 전표 줄과 같은 이름의 열을 주므로 그대로 줄이 된다. */
export async function listSources(reader: Reader, kind: DocKindId, f: Filter): Promise<Row[]> {
	const mine = f.partner_id ? sql`and d.partner_id = ${f.partner_id}` : sql``;
	const priced = f.price ? sql`, trim_scale(l.price)::text as price, l.price_kind` : sql``;
	const { batch } = f;
	const narrow = batch
		? sql`${batch.lines ? sql`and l.id in ${batch.lines}` : sql``} ${batch.from ? sql`and d.doc_date >= ${batch.from}` : sql``} ${batch.to ? sql`and d.doc_date <= ${batch.to}` : sql``}`
		: sql``;
	const extra = batch
		? sql`, (select trim_scale(coalesce(sum(c.qty), 0))::text from doc_lines c join docs cd on cd.id = c.doc_id where c.source_line_id = l.id and cd.kind = ${kind} and cd.status = 'draft') as draft_qty
			${kind === 'shipment' ? sql`, (select json_object_agg(s.warehouse_id, s.qty) from (select warehouse_id, trim_scale(sum(qty))::text as qty from free_stock where item_id = l.item_id group by 1) s) as stocks` : sql``}`
		: sql``;
	/** 앞 전표의 줄마다 남은 수량 */
	const lines = (from: string[], left: SQL, more = sql``, where = sql``, base = false) =>
		run(
			reader,
			sql`
			select * from (
				select l.id::text as key, l.id::int as source_line_id, d.no as source_no, d.doc_date::text as doc_date, l.due_date::text as due_date, d.partner_id::int as partner_id, p.code as partner_code,
					p.name as partner_name, l.item_id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit as item_unit, i.lot_mode,
					${base ? sql`i.unit` : sql`l.unit`}, trim_scale(${left})::text as left_qty, trim_scale(${left})::text as qty, ${auditOf('l')} as audit ${priced} ${more} ${extra}
				from doc_lines l join docs d on d.id = l.doc_id join items i on i.id = l.item_id left join partners p on p.id = d.partner_id
				where d.kind in ${from} and d.status = 'confirmed' and not d.is_closed and d.doc_date <= ${f.date} ${mine} ${where} ${narrow}
			) x where ${remains(sql`x.left_qty::numeric`)} order by x.due_date nulls last, x.source_no, x.source_line_id limit ${SOURCE_LIMIT}`
		);
	switch (kind) {
		case 'receipt':
			return lines(['purchase_order'], sql`l.qty - ${used(['receipt'])}`);
		case 'subcontract_receipt':
			return lines(['subcontract_order'], sql`l.qty - ${used(['subcontract_receipt'])}`);
		case 'shipment':
			return lines(['sales_order'], sql`l.qty - ${used(['shipment'])}`);
		case 'purchase_return':
			return lines(['receipt', 'subcontract_receipt'], sql`l.qty - ${used(['purchase_return'])}`, sql`, l.lot_no, 'bad' as stock_state`);
		case 'sales_return':
			return lines(['shipment'], sql`l.qty - ${used(['sales_return'])}`);
		case 'production_order':
			return lines(['sales_order'], sql`round((l.qty - ${used(['shipment'])}) * l.factor / l.divisor, 6) - ${used(['production_order'])}`, sql``, sql`and i.procurement <> 'buy'`, true);
		case 'supply_issue':
			return run(
				reader,
				sql`
				select * from (
					select p.id::text as key, p.id::int as part_id, d.no as source_no, d.doc_date::text as doc_date, l.due_date::text as due_date, d.partner_id::int as partner_id, c.code as partner_code, c.name as partner_name,
						p.item_id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit, i.unit as item_unit, i.lot_mode, p.supply, l.seq, ${confirmedOf('d')} as audit,
						trim_scale(${NEED} - coalesce((select sum(x.base_qty) from doc_lines x join docs cd on cd.id = x.doc_id where x.part_id = p.id and cd.status = 'confirmed'), 0)) as left_qty
						${f.price ? sql`, trim_scale(p.price)::text as price` : sql``}
					from order_parts p join doc_lines l on l.id = p.line_id join docs d on d.id = l.doc_id join items i on i.id = p.item_id join partners c on c.id = d.partner_id
					where d.kind = 'subcontract_order' and d.status = 'confirmed' and not d.is_closed and d.doc_date <= ${f.date} ${mine}
				) x where ${remains(sql`x.left_qty`)} order by x.source_no, x.seq, x.item_code`
			).then((rows) => rows.map((r) => ({ ...r, qty: r.left_qty })));
		case 'production_result': {
			const orders = await run<{ id: number; no: string; doc_date: string; due_date: string; item_id: number; item_code: string; item_name: string; spec: string; unit: string; audit: unknown }>(
				reader,
				sql`
				select ${confirmedOf('d')} as audit, l.id::int as id, d.no, d.doc_date::text as doc_date, l.due_date::text as due_date, i.id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit
				from docs d join doc_lines l on l.doc_id = d.id join items i on i.id = l.item_id
				where d.kind = 'production_order' and d.status = 'confirmed' and not d.is_closed and d.doc_date <= ${f.date} order by l.due_date nulls last, d.no`
			);
			const states = await stepStates(reader, orders.map((o) => o.id));
			const half = halfStep((await loadFormats(reader)).qty);
			return orders.flatMap(({ id, no, ...o }) =>
				(states.get(id) ?? [])
					.filter((s) => toQty(s.left) >= half)
					.map((s) => ({ ...o, key: String(s.id), source_line_id: id, source_no: no, step_id: s.id, step_name: s.name, item_unit: o.unit, left_qty: s.left, qty: s.left, bad_qty: '0' }))
			);
		}
		case 'inspection':
			return (await listPending(reader)).map(({ kind: check, no, qty, ...p }) => ({
				...p, key: `${p.source_line_id}/${p.lot_id}`, check, source_no: no, request_date: p.doc_date, lot_no: p.lot_no ?? '', item_unit: p.unit, left_qty: qty, qty, bad_qty: '0'
			}));
		case 'disposal':
		case 'stock_move':
		case 'stock_adjust':
		case 'stock_count': {
			if (!f.warehouse_id) throw new AppError('창고를 먼저 고르세요.', { warehouse_id: '창고를 고르세요.' });
			const states = { disposal: ['bad'], stock_move: ['ok', 'bad'], stock_adjust: ['ok', 'bad'], stock_count: ['ok', 'bad'] }[kind];
			return run(
				reader,
				sql`
				select g.item_id || '/' || g.state || '/' || coalesce(g.lot_id, 0) as key, g.item_id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit, i.unit as item_unit, i.lot_mode, g.state as stock_state,
					case when g.lot_id is not null then t.lot_no when i.lot_mode <> 'none' then ${UNASSIGNED} else '' end as lot_no, t.expiry::text as expiry,
					trim_scale(sum(g.qty))::text as left_qty, trim_scale(sum(g.qty))::text as system_qty, trim_scale(greatest(sum(g.qty), 0))::text as qty
				from stock_ledger g join items i on i.id = g.item_id left join lots t on t.id = g.lot_id
				where g.warehouse_id = ${f.warehouse_id} and g.date <= ${f.date} and g.state in ${states} ${kind === 'stock_move' ? sql`and g.id not in (select id from stock_kept)` : sql``}
				group by g.item_id, g.state, g.lot_id, i.code, i.name, i.spec, i.unit, i.lot_mode, t.lot_no, t.expiry, t.made_date
				having sum(g.qty) <> 0 ${['disposal', 'stock_move'].includes(kind) ? sql`and sum(g.qty) > 0` : sql``}
				order by i.code, g.state desc, t.made_date, t.lot_no`
			);
		}
		default:
			return [];
	}
}

/** 품목과 단위마다 그날의 단가와, 쓸 수 있는 단위. 준 차례대로 돌려준다. */
export async function pricesOn(reader: Reader, kind: DocKindId, partner: number | null, rows: { item_id: number; unit: string }[], date: string, price: boolean) {
	const direction = docKind(kind).price;
	if (!direction || rows.length === 0) return [];
	const list = await run<{ id: number; unit: string }>(reader, sql`select id::int as id, unit from items where id in ${rows.map((r) => r.item_id)}`);
	const units = await factorsOf(reader, list);
	const prices = new Map<string, string | null>();
	if (price && partner)
		for (const r of await run<{ key: string; price: string | null }>(
			reader,
			sql`select w.item_id || '/' || w.unit as key, ${priceSql(partner, sql`w.item_id`, sql`w.unit`, direction, date)} as price
				from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) w(item_id bigint, unit text)`
		))
			prices.set(r.key, r.price);
	return rows.map((r) => ({ price: prices.get(`${r.item_id}/${r.unit}`) ?? null, units: [...(units.get(r.item_id)?.keys() ?? [])] }));
}

/** 이 실적으로 차감할 부품과, 자재 창고에서 고를 수 있는 로트 */
export async function previewParts(reader: Reader, stepId: number, qty: string, date: string) {
	const [order] = await run<{ warehouse_id: number }>(
		reader,
		sql`select d.warehouse_id::int as warehouse_id from order_steps s join doc_lines l on l.id = s.line_id join docs d on d.id = l.doc_id where s.id = ${stepId}`
	);
	if (!order) throw new AppError('공정을 다시 불러오세요.');
	const parts = await partsFor(reader, stepId, toQty(qty));
	if (parts.length === 0) return [];
	const ids = parts.map((p) => p.item_id);
	const rows = await run<{ id: number; code: string; name: string; unit: string; lot_mode: string; stock: string; lots: { id: number; lot_no: string; qty: string; expiry: string | null }[] | null }>(
		reader,
		sql`
		select i.id::int as id, i.code, i.name, i.unit, i.lot_mode,
			trim_scale(coalesce((select sum(s.qty) from free_stock s where s.item_id = i.id and s.warehouse_id = ${order.warehouse_id}), 0))::text as stock,
			(select json_agg(json_build_object('id', t.id, 'lot_no', t.lot_no, 'qty', trim_scale(s.qty)::text, 'expiry', t.expiry, 'expired', coalesce(t.expiry < ${date}::date, false)) order by t.made_date, t.lot_no)
				from free_stock s join lots t on t.id = s.lot_id where s.item_id = i.id and s.warehouse_id = ${order.warehouse_id} and s.qty > 0) as lots
		from items i where i.id in ${ids}`
	);
	return parts.map((p) => {
		const { id, ...row } = rows.find((r) => r.id === p.item_id)!;
		return { ...row, item_id: id, lots: row.lots ?? [], need: fromQty(p.qty) };
	});
}

/** 납기별 잔량: 발주, 외주 발주, 수주 */
export const listOpenLines = (reader: Reader, kinds: DocKindId[], date: string, price: boolean) =>
	run(
		reader,
		sql`
		select * from (
			select l.id::int as id, d.id::int as doc_id, d.kind as doc_kind, d.no, d.doc_date::text as doc_date, l.due_date::text as due_date, p.name as partner_name,
				i.code as item_code, i.name as item_name, l.unit, trim_scale(l.qty)::text as qty, trim_scale(l.qty - ${LEFT})::text as done_qty,
				trim_scale(${LEFT}) as left_qty, trim_scale(s.ok)::text as ok,
				case when l.due_date < ${date}::date then 'late' when l.due_date <= ${date}::date + 7 then 'soon' else 'ok' end as alert, ${auditOf('l')} as audit
				${money(price, sql`trim_scale(round(${LEFT} * l.price, (select amount_scale from settings)))::text`, 'left_amount')}
			from doc_lines l join docs d on d.id = l.doc_id join items i on i.id = l.item_id left join partners p on p.id = d.partner_id
			left join lateral (select coalesce(sum(qty), 0) as ok from stock where item_id = i.id and state = 'ok') s on true
			where d.kind in ${kinds} and d.status = 'confirmed' and not d.is_closed
		) x where ${remains(sql`x.left_qty`)} order by x.due_date nulls last, x.no, x.id`
	);

/** 오더 줄의 잔량, 재고 단위 */
export const LEFT_SQL = sql`round((${LEFT}) * l.factor / l.divisor, 6)`;

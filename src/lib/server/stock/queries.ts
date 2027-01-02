import { sql } from 'drizzle-orm';
import type { Reader } from '../db/index.ts';
import { remains } from '../settings.ts';
import { LEFT_SQL } from '../docs/queries.ts';

type Rows = Promise<Record<string, unknown>[]>;
const run = (reader: Reader, query: ReturnType<typeof sql>) => reader.execute(query) as unknown as Rows;

/** 품목과 창고별 현재고. 한 번이라도 움직인 재고만 나온다. */
export const listOnHand = (reader: Reader, { kind }: { kind?: 'subcontractor' } = {}) =>
	run(
		reader,
		sql`
		select s.item_id || '/' || s.warehouse_id as id, i.code as item_code, i.name as item_name, i.spec, i.unit, w.name as warehouse_name, p.name as partner_name,
			trim_scale(s.ok)::text as ok, trim_scale(s.wait)::text as wait, trim_scale(s.bad)::text as bad, trim_scale(s.hold)::text as hold,
			trim_scale(s.total)::text as total, trim_scale(i.safety_stock)::text as safety_stock,
			case when s.ok < 0 then 'minus' when i.safety_stock > 0 and s.item_ok - coalesce((select sum(k.qty) from stock_kept k where k.item_id = i.id), 0) < i.safety_stock then 'short' else 'ok' end as alert
		from (
			select item_id, warehouse_id, coalesce(sum(qty) filter (where state = 'ok'), 0) as ok,
				coalesce(sum(qty) filter (where state = 'wait'), 0) as wait, coalesce(sum(qty) filter (where state = 'bad'), 0) as bad,
				coalesce(sum(qty) filter (where state = 'hold'), 0) as hold, sum(qty) as total,
				sum(coalesce(sum(qty) filter (where state = 'ok'), 0)) over (partition by item_id) as item_ok
			from stock group by item_id, warehouse_id
		) s join items i on i.id = s.item_id join warehouses w on w.id = s.warehouse_id left join partners p on p.id = w.partner_id
		where ${kind ? sql`w.partner_id is not null and s.total <> 0` : sql`true`}
		order by i.code, w.code`
	);

export const listLedger = (reader: Reader, from: string, to: string) =>
	run(
		reader,
		sql`
		select g.id::int as id, g.date::text as date, d.id::int as doc_id, d.kind as doc_kind, d.no, i.code as item_code, i.name as item_name, i.unit,
			w.name as warehouse_name, g.state, t.lot_no, trim_scale(g.qty)::text as qty,
			case when g.reverses is not null then 'reverse' when g.offset_lot_id is not null then 'offset' else '' end as note,
			p.name as partner_name, u.name as created_by, g.created_at
		from stock_ledger g join docs d on d.id = g.doc_id join items i on i.id = g.item_id join warehouses w on w.id = g.warehouse_id
		left join lots t on t.id = g.lot_id left join partners p on p.id = d.partner_id left join users u on u.id = g.created_by
		where g.date between ${from} and ${to} order by g.date desc, g.id desc limit 20000`
	);

/** 로트별 재고. 로트를 쓰는 품목의 미지정 수량도 한 줄로 보인다. */
export const listLots = (reader: Reader, date: string) =>
	run(
		reader,
		sql`
		select s.item_id || '/' || s.warehouse_id || '/' || coalesce(s.lot_id, 0) as id, s.item_id::int as item_id, s.lot_id::int as lot_id,
			i.code as item_code, i.name as item_name, i.unit, w.name as warehouse_name, coalesce(t.lot_no, '미지정') as lot_no,
			t.made_date::text as made_date, t.expiry::text as expiry,
			trim_scale(coalesce(sum(s.qty) filter (where s.state = 'ok'), 0))::text as ok,
			trim_scale(coalesce(sum(s.qty) filter (where s.state = 'wait'), 0))::text as wait,
			trim_scale(coalesce(sum(s.qty) filter (where s.state = 'bad'), 0))::text as bad,
			trim_scale(coalesce(sum(s.qty) filter (where s.state = 'hold'), 0))::text as hold,
			case when s.lot_id is null then 'none' when t.expiry < ${date}::date then 'expired'
				when t.expiry <= ${date}::date + 30 then 'soon' else 'ok' end as alert
		from stock s join items i on i.id = s.item_id join warehouses w on w.id = s.warehouse_id left join lots t on t.id = s.lot_id
		where s.qty <> 0 and i.lot_mode <> 'none'
		group by s.item_id, s.warehouse_id, s.lot_id, i.code, i.name, i.unit, w.name, t.lot_no, t.made_date, t.expiry
		order by i.code, w.name, t.made_date, t.lot_no`
	);

/** 가용 재고의 합계가 마이너스인 품목과 창고. 사용하지 않는 품목이나 창고는 조정할 수 없어 fixable이 아니다. */
export const listMinus = (reader: Reader) =>
	reader.execute(sql`
		select s.item_id::int as item_id, s.warehouse_id::int as warehouse_id, w.name as warehouse_name, i.is_active and w.is_active as fixable
		from stock s join items i on i.id = s.item_id join warehouses w on w.id = s.warehouse_id
		where s.state = 'ok' group by s.item_id, s.warehouse_id, w.name, w.code, i.is_active, w.is_active having sum(s.qty) < 0
		order by w.code, s.item_id
	`) as unknown as Promise<{ item_id: number; warehouse_id: number; warehouse_name: string; fixable: boolean }[]>;

/** 안전재고보다 모자란 품목. 검사대기와, 작성 중이거나 확정한 발주와 제조오더의 잔량은 들어올 것으로 보고 뺀다. */
export const listShort = (reader: Reader) =>
	reader.execute(sql`
		select * from (
			select i.id::int as item_id, i.code as item_code, i.name as item_name, i.spec, i.unit, i.lot_mode, i.procurement,
				trim_scale(i.safety_stock - coalesce((select sum(s.qty) from stock s where s.item_id = i.id and s.state in ('ok', 'wait')), 0)
					+ coalesce((select sum(k.qty) from stock_kept k where k.item_id = i.id), 0)
					- coalesce((select sum(greatest(${LEFT_SQL}, 0)) from doc_lines l join docs d on d.id = l.doc_id
						where l.item_id = i.id and d.kind in ('purchase_order', 'subcontract_order', 'production_order') and d.status in ('draft', 'confirmed') and not d.is_closed), 0))::text as qty
			from items i where i.is_active and i.safety_stock > 0
		) x where ${remains(sql`x.qty::numeric`)} order by x.item_code
	`) as unknown as Promise<{ item_id: number; item_code: string; item_name: string; spec: string; unit: string; lot_mode: string; procurement: string; qty: string }[]>;

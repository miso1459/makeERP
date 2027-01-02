import { eq, sql, type SQL } from 'drizzle-orm';
import { auditOf } from '../audit.ts';
import { abs, min, toQty } from '../../qty.ts';
import type { Reader } from '../db/index.ts';
import { doc_lines } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { loadFormats, remains } from '../settings.ts';
import { findLot, type Handler } from './core.ts';
import { checkSteps } from './production.ts';
import { sameAsStock } from './stock.ts';

export type Pending = {
	source_line_id: number;
	kind: 'in' | 'process' | 'final' | 'ship';
	doc_id: number;
	no: string;
	/** 검사요청일 */
	doc_date: string;
	partner_name: string | null;
	item_id: number;
	item_code: string;
	item_name: string;
	unit: string;
	warehouse_id: number | null;
	warehouse_name: string | null;
	lot_id: number | null;
	lot_no: string | null;
	step_name: string | null;
	qty: string;
	audit: unknown;
};

/** 검사를 기다리는 수량. 원래 전표의 줄과 로트마다 한 줄이다. 확정하는 중인 검사(mine)는 세지 않는다. */
export const listPending = (reader: Reader, only?: SQL, mine = 0) =>
	reader.execute(sql`
		with moved as (
			select case when d.kind = 'inspection' then l.source_line_id else l.id end as line_id,
				g.item_id, g.warehouse_id, g.state, g.lot_id, sum(g.qty) as qty
			from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
			where g.state in ('wait', 'hold') group by 1, 2, 3, 4, 5
		), pending as (
			select m.line_id, m.warehouse_id, m.lot_id, m.qty
			from moved m join items i on i.id = m.item_id
			where m.state = 'wait' or i.inspect_ship
			union all
			select l.id, null, null, l.qty - coalesce((select sum(c.qty + coalesce(c.bad_qty, 0)) from doc_lines c join docs cd on cd.id = c.doc_id
				where c.source_line_id = l.id and cd.kind = 'inspection' and cd.status = 'confirmed' and cd.id <> ${mine}), 0)
			from doc_lines l join docs d on d.id = l.doc_id join order_steps s on s.id = l.step_id
			where d.kind = 'production_result' and d.status = 'confirmed' and s.inspect
				and exists (select 1 from order_steps n where n.line_id = s.line_id and n.seq > s.seq)
		)
		select q.line_id::int as source_line_id,
			case when d.kind = 'shipment' then 'ship' when d.kind <> 'production_result' then 'in'
				when q.warehouse_id is null then 'process' else 'final' end as kind,
			d.id::int as doc_id, d.no, d.doc_date::text as doc_date, p.name as partner_name,
			i.id::int as item_id, i.code as item_code, i.name as item_name, i.unit,
			q.warehouse_id::int as warehouse_id, w.name as warehouse_name, q.lot_id::int as lot_id, t.lot_no,
			s.name as step_name, trim_scale(q.qty)::text as qty, ${auditOf('l')} as audit
		from pending q join doc_lines l on l.id = q.line_id join docs d on d.id = l.doc_id join items i on i.id = l.item_id
		left join partners p on p.id = d.partner_id left join warehouses w on w.id = q.warehouse_id
		left join lots t on t.id = q.lot_id left join order_steps s on s.id = l.step_id
		where case when q.warehouse_id is null then ${remains(sql`q.qty`)} else q.qty > 0 end ${only ? sql`and ${only}` : sql``}
		order by d.doc_date, d.no, l.seq, t.lot_no
	`) as unknown as Promise<Pending[]>;

export const inspection: Handler = {
	async untouched({ tx, line }) {
		if (!line.source_line_id) return false;
		const waiting = await listPending(tx, sql`q.line_id = ${line.source_line_id}`);
		return waiting.some((w) => (w.lot_no ?? '') === (line.lot_no ?? '') && toQty(w.qty) === toQty(line.qty) + toQty(line.bad_qty));
	},
	prepare({ lines }) {
		for (const line of lines) {
			if (!line.source_line_id) throw new AppError('검사 대기 목록에서 불러오세요.');
			line.bad_qty ??= '0';
			if (toQty(line.bad_qty) > 0n && !line.defect_type_id)
				throw new AppError(`${line.seq}번 줄: 불합격이 있으면 불량 유형을 고르세요.`, { defect_type_id: '고르세요.' });
			if (toQty(line.bad_qty) === 0n) line.defect_type_id = null;
		}
	},
	async confirm({ tx, doc, lines, items, post }) {
		const { qty: qty_scale } = await loadFormats(tx);
		for (const line of lines) {
			const item = items.get(line.item_id)!;
			const waiting = await listPending(tx, sql`q.line_id = ${line.source_line_id}`, doc.id);
			const target = waiting.find((w) => (w.lot_no ?? '') === line.lot_no) ?? (line.lot_no ? undefined : waiting[0]);
			let pass = toQty(line.base_qty);
			let fail = toQty(line.bad_qty);
			// 대기 수량이 입력할 수 있는 자릿수보다 자세하면, 한 자리보다 적은 차이는 모두 검사한 것으로 본다.
			const step = 10n ** BigInt(6 - qty_scale);
			const rest = toQty(target?.qty) - pass - fail;
			if (toQty(target?.qty) % step !== 0n && abs(rest) < min(step, 10000n)) {
				if (pass >= fail) pass += rest;
				else fail += rest;
			}
			if (!target || pass + fail > toQty(target.qty))
				throw new AppError(
					`${line.seq}번 줄 ${item.code}: 검사를 기다리는 수량(${target?.qty ?? 0} ${item.unit})보다 많습니다. 다시 불러오세요.`,
					{ qty: '대기 수량을 넘었습니다.' }
				);
			if (target.doc_date > doc.doc_date)
				throw new AppError(`${target.no}의 검사요청일(${target.doc_date})보다 빠른 날로는 검사를 확정할 수 없습니다.`);
			await tx.update(doc_lines).set({ lot_id: target.lot_id, lot_no: target.lot_no ?? '' }).where(eq(doc_lines.id, line.id));
			if (target.kind === 'process') continue;
			const row = { line_id: line.id, item_id: item.id, warehouse_id: target.warehouse_id!, lot_id: target.lot_id };
			// 수불은 검사확정일에 쌓는다. 출하검사를 기다리는 제품은 출하대기, 나머지는 검사대기에 있다.
			await post.add([
				{ ...row, state: target.kind === 'ship' ? 'hold' : 'wait', qty: -(pass + fail) },
				{ ...row, state: 'ok', qty: pass },
				{ ...row, state: 'bad', qty: fail }
			], undefined, { exact: target.kind === 'ship' });
		}
	},
	async cancel({ tx, lines }) {
		const [shipped] = (await tx.execute(sql`
			select d.no from doc_lines l join docs d on d.id = l.doc_id
			where l.id in ${lines.map((l) => l.source_line_id)} and d.kind = 'shipment' and d.status <> 'waiting' limit 1
		`)) as unknown as { no: string }[];
		if (shipped) throw new AppError(`${shipped.no}은 검사중인 출고가 아니어서 그 검사를 취소할 수 없습니다.`);
	},
	async canceled({ tx, lines }) {
		// 공정검사를 취소해 합격 수량이 줄면 뒤 공정의 실적이 남을 수 없다.
		const orders = (await tx.execute(sql`
			select distinct source_line_id::int as id from doc_lines where id in ${lines.map((l) => l.source_line_id)} and step_id is not null
		`)) as unknown as { id: number }[];
		for (const { id } of orders) await checkSteps(tx, id);
	}
};

export const disposal: Handler = {
	untouched: sameAsStock,
	prepare({ lines }) {
		for (const line of lines)
			if (!line.disposal) throw new AppError(`${line.seq}번 줄: 처리 방법을 고르세요.`, { disposal: '고르세요.' });
	},
	async confirm({ tx, doc, lines, items, post }) {
		for (const line of lines) {
			const item = items.get(line.item_id)!;
			for (const { lot_id, qty } of await post.allocate(item.id, doc.warehouse_id!, toQty(line.base_qty), {
				state: 'bad',
				prefer: await findLot(tx, item, line.lot_no)
			})) {
				const row = { line_id: line.id, item_id: item.id, warehouse_id: doc.warehouse_id!, lot_id };
				await post.add([{ ...row, state: 'bad', qty: -qty }]);
				if (line.disposal === 'pass') await post.add([{ ...row, state: 'ok', qty }]);
			}
		}
	}
};

import { desc, eq, sql } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { stock_closings, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input, today } from '../input.ts';
import { readMonth } from '../docs/closing.ts';
import { lockPosting } from './post.ts';

export const listStockClosings = (reader: Reader) =>
	reader
		.select({
			id: stock_closings.id,
			version: stock_closings.version,
			month: sql<string>`to_char(${stock_closings.month}, 'YYYY-MM')`,
			closed_by: users.name,
			closed_at: stock_closings.created_at,
			remark: stock_closings.remark,
			audit: auditOf('stock_closings')
		})
		.from(stock_closings)
		.leftJoin(users, eq(users.id, stock_closings.created_by))
		.orderBy(desc(stock_closings.month));

/** 마감할 때 저장한 월말 수량 */
export const listMonthEnd = (reader: Reader, closing: number) =>
	reader.execute(sql`
		select l.id::int as id, i.code as item_code, i.name as item_name, i.spec, w.name as warehouse_name, l.state, t.lot_no, i.unit, trim_scale(l.qty)::text as qty
		from stock_closing_lines l join items i on i.id = l.item_id join warehouses w on w.id = l.warehouse_id left join lots t on t.id = l.lot_id
		where l.closing_id = ${closing} order by i.code, w.code, l.state, t.made_date, t.lot_no
	`) as unknown as Promise<Record<string, unknown>[]>;

export type Problem = {
	kind: 'negative' | 'unassigned' | 'waiting' | 'inspect';
	code: string;
	name: string;
	warehouse_name: string;
	qty: string | null;
	no: string;
};
/** 마감을 막는 것. 검사대기(inspect)와 검사중인 출고(waiting)는 알리기만 한다. */
export const blocks = (p: Problem) => p.kind === 'negative' || p.kind === 'unassigned';
export const listProblems = (reader: Reader, month: string) =>
	reader.execute(sql`
		with ending as (
			select g.item_id, g.warehouse_id, g.state, g.lot_id, sum(g.qty) as qty from stock_ledger g
			where g.date < (${month}::date + interval '1 month') group by 1, 2, 3, 4
		), found as (
			select 'negative' as kind, item_id, warehouse_id, sum(qty) as qty from ending where state = 'ok' group by 2, 3 having sum(qty) < 0
			union all
			select 'unassigned', e.item_id, e.warehouse_id, e.qty from ending e join items i on i.id = e.item_id
			where e.state = 'ok' and e.lot_id is null and i.lot_mode <> 'none' and e.qty <> 0
			union all
			select 'inspect', item_id, warehouse_id, sum(qty) from ending where state = 'wait' group by 2, 3 having sum(qty) <> 0
		)
		select f.kind, i.code, i.name, w.name as warehouse_name, trim_scale(f.qty)::text as qty, '' as no
		from found f join items i on i.id = f.item_id join warehouses w on w.id = f.warehouse_id
		union all
		select 'waiting', '', '', w.name, null, d.no from docs d join warehouses w on w.id = d.warehouse_id
		where d.status = 'waiting' and d.doc_date < (${month}::date + interval '1 month')
		order by kind, code, no
	`) as unknown as Promise<Problem[]>;

export async function nextMonth(reader: Reader): Promise<string | null> {
	const [last] = await reader
		.select({ next: sql<string>`to_char(max(${stock_closings.month}) + interval '1 month', 'YYYY-MM')` })
		.from(stock_closings);
	return last.next;
}

export async function closeStock(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const month = readMonth(input);
	const remark = input.text('remark', '비고');
	input.done();
	if (month.slice(0, 7) > today().slice(0, 7)) throw new AppError('아직 시작하지 않은 달은 마감할 수 없습니다.');
	return save(async (tx) => {
		await lockPosting(tx);
		const next = await nextMonth(tx);
		if (next && next !== month.slice(0, 7)) throw new AppError(`${next}을 먼저 마감하세요. 달 차례로 마감합니다.`, { month: '다음에 마감할 달이 아닙니다.' });
		const problems = (await listProblems(tx, month)).filter(blocks);
		if (problems.length) throw new AppError(`마감을 막는 재고가 ${problems.length}건 있습니다. 아래 목록을 확인하세요.`);
		const { id } = await insertRow(tx, actor, stock_closings, { month, remark });
		await tx.execute(sql`
			insert into stock_closing_lines (closing_id, item_id, warehouse_id, state, lot_id, qty)
			select ${id}, item_id, warehouse_id, state, lot_id, sum(qty) from stock_ledger
			where date < (${month}::date + interval '1 month') group by item_id, warehouse_id, state, lot_id having sum(qty) <> 0
		`);
		return id;
	});
}

export async function reopenStock(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '마감');
	const version = input.int('version', '버전', { max: 2 ** 31 });
	input.done();
	return save(async (tx) => {
		await lockPosting(tx);
		const row = await lockRow(tx, stock_closings, id, version);
		if (await tx.$count(stock_closings, sql`${stock_closings.month} > ${row.month}`))
			throw new AppError('가장 최근에 마감한 달부터 취소하세요.');
		await deleteRow(tx, actor, stock_closings, row);
	});
}

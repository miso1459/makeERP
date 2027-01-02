import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { labelOf, CLOSING_KIND } from '../../columns.ts';
import { fromQty, toQty } from '../../qty.ts';
import { audit, auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { closings, doc_lines, partners } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { plain } from '../master/items.ts';
import { loadRefs } from '../master/refs.ts';
import { lockPosting } from '../stock/post.ts';

export type ClosingKind = 'purchase' | 'subcontract' | 'sales';

/** 화면의 2027-01을 그달 1일로 바꾼다. */
export function readMonth(input: Input): string {
	const value = input.raw('month');
	if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(value)) input.fail('month', '마감월을 2027-01처럼 입력하세요.');
	return `${value}-01`;
}


/** 외주 가공품 반품인지. 이력이 없으면 조달구분으로 정한다. */
const outsourced = sql`coalesce((select sd.kind = 'subcontract_receipt' from doc_lines s join docs sd on sd.id = s.doc_id
	where s.id = l.source_line_id), i.procurement = 'outsource')`;

const KIND_SQL = {
	purchase: sql`(d.kind = 'receipt' or d.kind = 'purchase_return' and not ${outsourced})`,
	subcontract: sql`(d.kind = 'subcontract_receipt' or d.kind = 'purchase_return' and ${outsourced}
		or d.kind = 'supply_issue' and l.supply = 'paid')`,
	sales: sql`d.kind in ('shipment', 'sales_return')`
};

export type ClosingLine = {
	id: number;
	doc_id: number;
	kind: string;
	no: string;
	doc_date: string;
	partner_id: number;
	item_code: string;
	item_name: string;
	unit: string;
	qty: string;
	price: string;
	price_kind: string | null;
	/** 빼는 줄은 음수 */
	amount: string;
	audit: object;
};

const selectLines = (where: ReturnType<typeof sql>) => sql`
	select l.id::int as id, d.id::int as doc_id, d.kind, d.no, d.doc_date::text as doc_date, d.partner_id::int as partner_id,
		i.code as item_code, i.name as item_name, l.unit, trim_scale(l.qty)::text as qty, trim_scale(l.price)::text as price, l.price_kind,
		trim_scale(l.amount * case when d.kind in ('purchase_return', 'supply_issue', 'sales_return') then -1 else 1 end)::text as amount, ${auditOf('l')} as audit
	from doc_lines l join docs d on d.id = l.doc_id join items i on i.id = l.item_id
	where ${where} order by d.doc_date, d.no, l.seq`;

/** 그달 말일까지 확정하고 아직 마감하지 않은 줄 */
export const listCandidates = (reader: Reader, kind: ClosingKind, partner: number, month: string) =>
	reader.execute(
		selectLines(sql`d.status = 'confirmed' and d.partner_id = ${partner} and ${KIND_SQL[kind]}
			and l.closing_id is null and l.qty > 0 and d.doc_date < (${month}::date + interval '1 month')`)
	) as unknown as Promise<ClosingLine[]>;

export const listClosingLines = (reader: Reader, closing: number) =>
	reader.execute(selectLines(sql`l.closing_id = ${closing}`)) as unknown as Promise<ClosingLine[]>;

export const listClosings = (reader: Reader, kind: ClosingKind) =>
	reader
		.select({
			id: closings.id,
			version: closings.version,
			partner_id: closings.partner_id,
			partner_code: partners.code,
			partner_name: partners.name,
			month: sql<string>`to_char(${closings.month}, 'YYYY-MM')`,
			in_amount: plain(closings.in_amount),
			return_amount: plain(closings.return_amount),
			paid_amount: plain(closings.paid_amount),
			carry_in: plain(closings.carry_in),
			amount: plain(closings.amount),
			carry_out: plain(closings.carry_out),
			audit: auditOf('closings'),
			remark: closings.remark
		})
		.from(closings)
		.innerJoin(partners, eq(partners.id, closings.partner_id))
		.where(eq(closings.kind, kind))
		.orderBy(desc(closings.month), partners.code);

/** 아직 마감하지 않은 줄이 있는 업체 */
export const listOpenPartners = (reader: Reader, kind: ClosingKind, month: string) =>
	reader.execute(sql`
		select p.id::int as id, p.code, p.name, count(*)::int as line_count,
			trim_scale(sum(l.amount * case when d.kind in ('purchase_return', 'supply_issue', 'sales_return') then -1 else 1 end))::text as amount
		from doc_lines l join docs d on d.id = l.doc_id join items i on i.id = l.item_id join partners p on p.id = d.partner_id
		where d.status = 'confirmed' and ${KIND_SQL[kind]} and l.closing_id is null and l.qty > 0
			and d.doc_date < (${month}::date + interval '1 month')
		group by p.id, p.code, p.name order by p.code
	`) as unknown as Promise<Record<string, unknown>[]>;

/** 가장 최근 마감. 외주 매입의 전월 이월도 여기서 온다. */
export async function lastClosing(reader: Reader, kind: ClosingKind, partner: number) {
	const [row] = await reader
		.select()
		.from(closings)
		.where(and(eq(closings.kind, kind), eq(closings.partner_id, partner)))
		.orderBy(desc(closings.month))
		.limit(1);
	return row;
}

export function totals(kind: ClosingKind, lines: ClosingLine[], carryIn: string) {
	const sum = (kinds: string[]) =>
		lines.filter((l) => kinds.includes(l.kind)).reduce((total, l) => total + toQty(l.amount), 0n);
	const plus = sum(['receipt', 'subcontract_receipt', 'shipment']);
	const back = -sum(['purchase_return', 'sales_return']);
	const paid = -sum(['supply_issue']);
	const net = plus - back - paid - toQty(carryIn);
	const carry = kind === 'subcontract' && net < 0n;
	return {
		in_amount: fromQty(plus),
		return_amount: fromQty(back),
		paid_amount: fromQty(paid),
		carry_in: carryIn,
		amount: fromQty(carry ? 0n : net),
		carry_out: fromQty(carry ? -net : 0n)
	};
}

export async function saveClosing(actor: Actor, kind: ClosingKind, data: Record<string, unknown>) {
	const input = new Input(data);
	const partner_id = input.id('partner_id', '업체');
	const month = readMonth(input);
	const remark = input.text('remark', '비고');
	input.done();
	const ids = (Array.isArray(data.lines) ? data.lines : []).map(Number);
	if (ids.length === 0) throw new AppError('마감할 줄이 없습니다.');
	return save(async (tx) => {
		await lockPosting(tx);
		await loadRefs(tx, partners, [partner_id], [partner_id]);
		const last = await lastClosing(tx, kind, partner_id);
		if (last && last.month >= month)
			throw new AppError(`이 업체는 ${last.month.slice(0, 7)}까지 마감했습니다. 그 뒤의 달만 마감할 수 있습니다.`, {
				month: '이미 마감한 달이거나 그보다 앞선 달입니다.'
			});
		const all = await listCandidates(tx, kind, partner_id, month);
		const lines = all.filter((l) => ids.includes(l.id));
		if (lines.length !== new Set(ids).size) throw new AppError('마감할 줄이 바뀌었습니다. 다시 조회하세요.', {}, 409);
		const provisional = [...new Set(lines.filter((l) => l.price_kind === 'provisional').map((l) => l.no))];
		if (provisional.length)
			throw new AppError(`가단가인 전표가 있습니다: ${provisional.slice(0, 5).join(', ')}. 진단가로 바꾸거나 이번 마감에서 빼세요.`);
		const row = await insertRow(tx, actor, closings, {
			kind,
			partner_id,
			month,
			remark,
			...totals(kind, lines, last?.carry_out ?? '0')
		});
		await tx.update(doc_lines).set({ closing_id: row.id }).where(inArray(doc_lines.id, lines.map((l) => l.id)));
		await audit(tx, actor, { table: 'closings', rowId: row.id, action: 'save_lines', after: { lines: lines.map((l) => l.id) } });
		return row.id;
	});
}

export async function cancelClosing(actor: Actor, kind: ClosingKind, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '마감');
	const version = input.int('version', '버전', { max: 2 ** 31 });
	input.done();
	return save(async (tx) => {
		await lockPosting(tx);
		const row = await lockRow(tx, closings, id, version);
		if (row.kind !== kind) throw new AppError('다른 종류의 마감입니다.');
		const last = await lastClosing(tx, kind, row.partner_id);
		if (last.id !== row.id)
			throw new AppError(`마지막 ${labelOf(CLOSING_KIND, kind)} 마감(${last.month.slice(0, 7)})부터 취소하세요.`);
		const lines = await tx.update(doc_lines).set({ closing_id: null }).where(eq(doc_lines.closing_id, id)).returning({ id: doc_lines.id });
		await audit(tx, actor, { table: 'closings', rowId: id, action: 'save_lines', before: { lines: lines.map((l) => l.id) } });
		await deleteRow(tx, actor, closings, row);
	});
}

/** 마감에 넣은 줄을 회계 담당자에게 줄 모양으로 */
export const listAmounts = (reader: Reader, kinds: ClosingKind[], from: string, to: string) =>
	reader.execute(sql`
		select l.id::int as id, c.kind, to_char(c.month, 'YYYY-MM') as month, p.code as partner_code, p.name as partner_name, p.biz_no,
			d.kind as doc_kind, d.id::int as doc_id, d.no, d.doc_date::text as doc_date, i.code as item_code, i.name as item_name, i.spec,
			l.unit, trim_scale(l.qty)::text as qty, trim_scale(l.price)::text as price,
			trim_scale(l.amount * case when d.kind in ('purchase_return', 'supply_issue', 'sales_return') then -1 else 1 end)::text as amount, ${auditOf('l')} as audit
		from doc_lines l join closings c on c.id = l.closing_id join docs d on d.id = l.doc_id
		join partners p on p.id = c.partner_id join items i on i.id = l.item_id
		where c.kind in ${kinds} and c.month between ${from}::date and ${to}::date
		union all
		select -c.id::int, c.kind, to_char(c.month, 'YYYY-MM'), p.code, p.name, p.biz_no, v.kind, null, '', null, '', v.name, '', '', null, null, trim_scale(v.amount)::text, ${auditOf('c')}
		from closings c join partners p on p.id = c.partner_id
		cross join lateral (values ('carry_in', '전월 이월', -c.carry_in), ('carry_out', '차월 이월', c.carry_out)) v (kind, name, amount)
		where c.kind in ${kinds} and c.month between ${from}::date and ${to}::date and v.amount <> 0
		order by month, partner_code, kind, doc_date nulls last, no, id
	`) as unknown as Promise<Record<string, unknown>[]>;

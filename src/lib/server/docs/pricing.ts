import { and, eq, inArray, sql } from 'drizzle-orm';
import { docKind } from '../../doc-kinds.ts';
import { fit } from '../../formats.ts';
import { amountOf } from '../../qty.ts';
import { loadFormats } from '../settings.ts';
import { audit, auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { doc_lines, docs, items, prices } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { lockPosting, type Doc } from '../stock/post.ts';
import type { Line } from './core.ts';

export type Direction = 'purchase' | 'sale';

/** 그날 유효한 단가: 적용시작일이 그날과 같거나 빠른 이력 가운데 가장 늦은 것. 시스템설정의 자릿수로 반올림한다. */
export const priceSql = (partner: unknown, item: unknown, unit: unknown, direction: unknown, date: unknown) => sql<string | null>`(
	select trim_scale(round(p.price, (select price_scale from settings)))::text from prices p
	where p.partner_id = ${partner} and p.item_id = ${item} and p.unit = ${unit}
		and p.direction = ${direction} and p.start_date <= ${date}::date
	order by p.start_date desc limit 1)`;

export async function priceOn(
	reader: Reader,
	partner: number,
	item: number,
	unit: string,
	direction: Direction,
	date: string
): Promise<string | null> {
	const [row] = (await reader.execute(
		sql`select ${priceSql(partner, item, unit, direction, date)} as price`
	)) as unknown as { price: string | null }[];
	return row.price;
}

const keyOf = (doc: Doc, line: Line, direction: Direction) =>
	and(
		eq(prices.partner_id, doc.partner_id!),
		eq(prices.item_id, line.item_id),
		eq(prices.unit, line.unit),
		eq(prices.direction, direction)
	);

/** 진단가가 그날 유효한 단가와 다르면 전표일을 시작일로 이력을 만든다. */
export async function applyPrices(tx: Tx, actor: Actor, doc: Doc, lines: Line[]) {
	const direction = docKind(doc.kind).price!;
	const seen = new Map<string, string>();
	const { price: scale } = await loadFormats(tx);
	for (const line of lines) {
		if (line.price_kind !== 'final') continue;
		const key = `${line.item_id}/${line.unit}`;
		const price = line.price!;
		if (seen.has(key) && Number(seen.get(key)) !== Number(price))
			throw new AppError('같은 품목의 진단가가 줄마다 다릅니다. 하나로 맞추거나 가단가로 바꾸세요.');
		seen.set(key, price);
		const now = await priceOn(tx, doc.partner_id!, line.item_id, line.unit, direction, doc.doc_date);
		if (now !== null && Number(now) === Number(fit(price, scale))) continue;
		const [old] = await tx
			.select()
			.from(prices)
			.where(and(keyOf(doc, line, direction), eq(prices.start_date, doc.doc_date)))
			.for('update');
		if (old) await updateRow(tx, actor, prices, old, { price, prev_price: old.price, source_line_id: line.id });
		else
			await insertRow(tx, actor, prices, {
				partner_id: doc.partner_id!,
				item_id: line.item_id,
				unit: line.unit,
				direction,
				start_date: doc.doc_date,
				price,
				source_line_id: line.id
			});
	}
}

/** 확정을 취소할 때 그 확정으로 만든 이력을 되돌린다. 다른 전표가 쓰고 있으면 두고 알린다. */
export async function revertPrices(tx: Tx, actor: Actor, doc: Doc, lines: Line[]): Promise<string | void> {
	const made = await tx
		.select()
		.from(prices)
		.where(inArray(prices.source_line_id, lines.map((l) => l.id)))
		.for('update');
	const kept: string[] = [];
	for (const row of made) {
		const [used] = (await tx.execute(sql`
			select d.no from doc_lines l join docs d on d.id = l.doc_id
			where d.status = 'confirmed' and d.id <> ${doc.id} and d.partner_id = ${row.partner_id}
				and d.kind in ${row.direction === 'sale' ? ['sales_order'] : ['purchase_order', 'subcontract_order']}
				and l.item_id = ${row.item_id} and l.unit = ${row.unit} and l.price_kind = 'final' and l.price = ${row.price}
				and d.doc_date >= ${row.start_date} and d.doc_date < coalesce((
					select min(n.start_date) from prices n where n.partner_id = ${row.partner_id} and n.item_id = ${row.item_id}
						and n.unit = ${row.unit} and n.direction = ${row.direction} and n.start_date > ${row.start_date}
				), 'infinity'::date)
			limit 1
		`)) as unknown as { no: string }[];
		if (used) kept.push(used.no);
		else if (row.prev_price !== null)
			await updateRow(tx, actor, prices, row, { price: row.prev_price, prev_price: null, source_line_id: null });
		else await deleteRow(tx, actor, prices, row);
	}
	if (kept.length) return `${kept.join(', ')}에서 쓰는 단가 이력은 그대로 두었습니다.`;
}

/** 확정된 발주나 수주의 가단가 줄 */
export const listProvisional = (reader: Reader, direction: Direction) =>
	reader.execute(sql`
		select l.id::int as id, l.version, d.no, d.doc_date::text as doc_date, p.code as partner_code, p.name as partner_name,
			i.code as item_code, i.name as item_name, l.unit, trim_scale(l.qty)::text as qty,
			trim_scale(l.price)::text as price, trim_scale(l.price)::text as new_price, trim_scale(l.amount)::text as amount,
			coalesce((select trim_scale(sum(c.qty))::text from doc_lines c join docs cd on cd.id = c.doc_id
				where c.source_line_id = l.id and cd.status = 'confirmed' and cd.kind in ('receipt', 'subcontract_receipt', 'shipment')), '0') as done_qty,
			${priceSql(sql`d.partner_id`, sql`l.item_id`, sql`l.unit`, direction, sql`(now() at time zone 'Asia/Seoul')::date`)} as today_price, ${auditOf('l')} as audit
		from doc_lines l join docs d on d.id = l.doc_id join partners p on p.id = d.partner_id join items i on i.id = l.item_id
		where d.status = 'confirmed' and l.price_kind = 'provisional'
			and d.kind in ${direction === 'sale' ? ['sales_order'] : ['purchase_order', 'subcontract_order']}
		order by d.doc_date, d.no, l.seq
	`) as unknown as Promise<Record<string, unknown>[]>;

/** 고른 줄의 단가를 확정하고, 이어진 입고·출고·반품의 금액도 함께 바꾼다. */
export async function settleProvisional(actor: Actor, direction: Direction, data: Record<string, unknown>) {
	const rows = (Array.isArray(data.rows) ? data.rows : []).map((row) => {
		const input = new Input(row);
		const r = {
			id: input.id('id', '줄'),
			version: input.int('version', '버전', { max: 2 ** 31 }),
			price: input.decimal('new_price', '진단가')
		};
		input.done();
		return r;
	});
	if (rows.length === 0) throw new AppError('바꿀 줄을 고르세요.');
	return save(async (tx) => {
		await lockPosting(tx);
		const formats = await loadFormats(tx);
		for (const row of rows) row.price = fit(row.price, formats.price);
		for (const row of rows) {
			const [found] = await tx
				.select({ line: doc_lines, doc: docs, code: items.code })
				.from(doc_lines)
				.innerJoin(docs, eq(docs.id, doc_lines.doc_id))
				.innerJoin(items, eq(items.id, doc_lines.item_id))
				.where(eq(doc_lines.id, row.id));
			if (!found || docKind(found.doc.kind).price !== direction || !docKind(found.doc.kind).order)
				throw new AppError('없는 줄입니다. 다시 조회하세요.');
			const { line, doc, code } = found;
			if (doc.status !== 'confirmed' || line.price_kind !== 'provisional' || line.version !== row.version)
				throw new AppError(`${doc.no} ${code}: 다른 사용자가 먼저 바꿨습니다. 다시 조회하세요.`, {}, 409);
			// 입고·출고와 그 반품까지 모두 같은 단가를 쓴다.
			const linked = (await tx.execute(sql`
				with recursive tree as (
					select id from doc_lines where id = ${line.id}
					union all
					select c.id from doc_lines c join tree t on c.source_line_id = t.id join docs d on d.id = c.doc_id
					where c.price_kind is not null and d.status <> 'canceled'
				)
				select l.id::int as id, trim_scale(l.qty)::text as qty, l.closing_id, d.no from tree t
				join doc_lines l on l.id = t.id join docs d on d.id = l.doc_id
			`)) as unknown as { id: number; qty: string; closing_id: string | null; no: string }[];
			const closed = linked.find((l) => l.closing_id !== null);
			if (closed) throw new AppError(`${doc.no} ${code}: 이미 마감한 ${closed.no}이 있어 단가를 바꿀 수 없습니다.`);
			for (const l of linked)
				await tx
					.update(doc_lines)
					.set({
						price: row.price,
						price_kind: 'final',
						amount: amountOf(l.qty, row.price, formats.amount),
						version: sql`${doc_lines.version} + 1`,
						modified_by: actor.userId,
						modified_at: sql`now()`
					})
					.where(eq(doc_lines.id, l.id));
			await audit(tx, actor, {
				table: 'doc_lines',
				rowId: line.id,
				action: 'settle_price',
				before: { price: line.price, price_kind: line.price_kind },
				after: { price: row.price, price_kind: 'final', lines: linked.map((l) => l.id) }
			});
			await applyPrices(tx, actor, doc, [{ ...line, price: row.price, price_kind: 'final' }]);
		}
		return rows.length;
	});
}

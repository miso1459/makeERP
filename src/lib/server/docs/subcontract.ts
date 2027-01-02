import { and, eq, inArray, sql } from 'drizzle-orm';
import { min, timesUnit, toQty, fromQty } from '../../qty.ts';
import type { Tx } from '../db/index.ts';
import { doc_lines, items, lots, order_parts, part_list_lines, part_lists, partners, stock_ledger, warehouses } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { checkRemaining, findLot, type Context, type Handler, type Line, type Source } from './core.ts';
import { loadFormats } from '../settings.ts';
import { tooSmall } from './production.ts';
import { applyPrices, priceOn, revertPrices } from './pricing.ts';
import { needSource, receive } from './purchase.ts';

/** 그날 유효한 외주 part list의 자재와 단위당 실소요량 */
const partsOn = (tx: Tx, partner: number, item: number, date: string) =>
	tx
		.select({
			item_id: part_list_lines.child_id,
			unit_qty: sql<string>`(${part_list_lines.qty} * (1 + ${part_list_lines.loss_rate}))::text`,
			supply: part_list_lines.supply,
			no_return_free: part_lists.no_return_free
		})
		.from(part_list_lines)
		.innerJoin(part_lists, eq(part_lists.id, part_list_lines.part_list_id))
		.where(
			and(
				eq(part_lists.partner_id, partner),
				eq(part_lists.item_id, item),
				eq(part_lists.is_active, true),
				sql`daterange(${part_list_lines.start_date}, ${part_list_lines.end_date}, '[]') @> ${date}::date`
			)
		);

export async function partnerWarehouse(tx: Tx, partner: number): Promise<number> {
	const [row] = await tx
		.select({ id: warehouses.id })
		.from(warehouses)
		.where(eq(warehouses.partner_id, partner));
	if (!row) throw new AppError('외주처 창고가 없습니다. 거래처등록에서 외주처를 켜고 저장하세요.');
	return row.id;
}

export const subcontract_order: Handler = {
	async confirm({ tx, actor, doc, lines, items: all }) {
		const note = await applyPrices(tx, actor, doc, lines);
		for (const line of lines) {
			const parts = await partsOn(tx, doc.partner_id!, line.item_id, doc.doc_date);
			const code = all.get(line.item_id)!.code;
			if (parts.length === 0)
				throw new AppError(`${code}: ${doc.doc_date}에 쓰는 외주 part list 자재가 없습니다.`);
			for (const part of parts) {
				const [item] = await tx.select().from(items).where(eq(items.id, part.item_id));
				const price =
					part.supply === 'paid'
						? await priceOn(tx, doc.partner_id!, part.item_id, item.unit, 'sale', doc.doc_date)
						: null;
				if (part.supply === 'paid' && price === null)
					throw new AppError(`${code}의 유상 자재 ${item.code}: 이 외주처에 등록한 매출 단가가 없습니다.`);
				await tx
					.insert(order_parts)
					.values({ line_id: line.id, item_id: part.item_id, unit_qty: part.unit_qty, supply: part.supply, price });
			}
		}
		return [note, await tooSmall(tx, lines.map((l) => l.id))].filter(Boolean).join(' ');
	},
	cancel: ({ tx, actor, doc, lines }) => revertPrices(tx, actor, doc, lines)
};

export const supply_issue: Handler = {
	async prepare({ tx, doc, lines, items: all }) {
		for (const line of lines) {
			const item = all.get(line.item_id)!;
			Object.assign(line, { source_line_id: null, unit: item.unit, factor: '1', divisor: '1' });
			if (line.part_id) {
				const [part] = await tx.select().from(order_parts).where(eq(order_parts.id, line.part_id));
				if (!part || part.item_id !== line.item_id) throw new AppError(`${line.seq}번 줄: 사급대상을 다시 불러오세요.`);
				Object.assign(line, { supply: part.supply, price: part.price, source_line_id: part.line_id });
			} else {
				if (!line.supply) throw new AppError(`${line.seq}번 줄 ${item.code}: 사급구분을 고르세요.`, { supply: '고르세요.' });
				line.price =
					line.supply === 'paid' ? await priceOn(tx, doc.partner_id!, item.id, item.unit, 'sale', doc.doc_date) : null;
			}
			line.price_kind = null;
		}
	},
	async confirm(c) {
		const { tx, doc, post } = c;
		const parts = c.lines.filter((l) => l.source_line_id);
		if (parts.length) {
			const orders = (await tx.execute(sql`
				select distinct d.no, d.status, d.partner_id::int as partner_id, d.doc_date::text as doc_date, d.is_closed
				from docs d join doc_lines l on l.doc_id = d.id where l.id in ${parts.map((l) => l.source_line_id)}
			`)) as unknown as { no: string; status: string; partner_id: number; doc_date: string; is_closed: boolean }[];
			for (const o of orders) {
				if (o.status !== 'confirmed' || o.is_closed) throw new AppError(`${o.no}은 확정되어 진행 중인 외주 발주가 아닙니다.`);
				if (o.partner_id !== doc.partner_id) throw new AppError(`${o.no}은 다른 외주처의 발주입니다.`);
				if (o.doc_date > doc.doc_date) throw new AppError(`${o.no}의 발주일보다 빠른 날짜로는 출고할 수 없습니다.`);
			}
		}
		const to = await partnerWarehouse(tx, doc.partner_id!);
		for (const line of c.lines) {
			const item = c.items.get(line.item_id)!;
			const free = line.supply === 'free';
			for (const { lot_id, qty } of await post.allocate(item.id, doc.warehouse_id!, toQty(line.base_qty), {
				prefer: await findLot(tx, item, line.lot_no),
				exact: free
			})) {
				const row = { line_id: line.id, item_id: item.id, state: 'ok' as const, lot_id };
				await post.add([{ ...row, warehouse_id: doc.warehouse_id!, qty: -qty }]);
				if (free) await post.add([{ ...row, warehouse_id: to, qty }]);
			}
		}
	}
};

export const subcontract_receipt: Handler = {
	prepare: (p) => needSource(p, ['subcontract_order'], '외주 발주'),
	async confirm(c) {
		await checkRemaining(c);
		const from = await partnerWarehouse(c.tx, c.doc.partner_id!);
		const { qty: scale } = await loadFormats(c.tx);
		for (const line of c.lines) {
			await receive(c, line, c.doc.warehouse_id!, c.items.get(line.item_id)!.inspect_in);
			const parts = await c.tx
				.select()
				.from(order_parts)
				.where(and(eq(order_parts.line_id, line.source_line_id!), eq(order_parts.supply, 'free')));
			// 입고마다 반올림하면 오차가 쌓이므로, 이 발주로 입고한 전체에 드는 수량에서 이미 차감한 수량을 뺀다.
			const got = parts.length ? await receivedOf(c.tx, line) : { qty: 0n, used: new Map<number, bigint>() };
			for (const part of parts) {
				const need = timesUnit(got.qty, part.unit_qty, scale, line) - (got.used.get(part.item_id) ?? 0n);
				if (need <= 0n) continue;
				for (const { lot_id, qty } of await c.post.allocate(part.item_id, from, need))
					await c.post.add([{ line_id: line.id, item_id: part.item_id, warehouse_id: from, state: 'ok', lot_id, qty: -qty }]);
			}
		}
	}
};

/** 같은 발주로 이 줄까지 입고한 수량(전표 단위)과, 그때 차감한 자재 */
async function receivedOf(tx: Tx, line: Line) {
	const [row] = (await tx.execute(sql`
		select sum(l.qty)::text as qty from doc_lines l join docs d on d.id = l.doc_id
		where l.source_line_id = ${line.source_line_id} and d.kind = 'subcontract_receipt' and d.status = 'confirmed' and (l.doc_id <> ${line.doc_id} or l.id <= ${line.id})
	`)) as unknown as { qty: string }[];
	const rows = (await tx.execute(sql`
		select g.item_id::int as item_id, (-sum(g.qty))::text as qty from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
		where l.source_line_id = ${line.source_line_id} and d.kind = 'subcontract_receipt' and d.status = 'confirmed' and g.item_id <> l.item_id group by 1
	`)) as unknown as { item_id: number; qty: string }[];
	return { qty: toQty(row.qty), used: new Map(rows.map((r) => [r.item_id, toQty(r.qty)])) };
}

/** 이 반품으로 되돌릴 자재. 지금까지의 반품에 드는 수량에서 이미 되돌린 수량을 빼고, 입고분을 모두 반품하면 그때 차감한 수량을 모두 되돌린다. */
async function backOf({ tx }: Context, line: Line, source: Source, part: { item_id: number; unit_qty: string }, scale: number) {
	const [row] = (await tx.execute(sql`
		select (select sum(l.qty) from doc_lines l join docs d on d.id = l.doc_id
				where l.source_line_id = ${source.line.id} and d.kind = 'purchase_return' and d.status = 'confirmed' and l.return_free and (l.doc_id <> ${line.doc_id} or l.id <= ${line.id}))::text as qty,
			coalesce((select -sum(qty) from stock_ledger where line_id = ${source.line.id} and item_id = ${part.item_id}), 0)::text as used,
			coalesce((select sum(g.qty) from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
				where l.source_line_id = ${source.line.id} and d.kind = 'purchase_return' and g.item_id = ${part.item_id}), 0)::text as back
	`)) as unknown as { qty: string; used: string; back: string }[];
	const all = toQty(row.qty) >= toQty(source.line.qty);
	const due = all ? toQty(row.used) : min(toQty(row.used), timesUnit(toQty(row.qty), part.unit_qty, scale, line));
	return due - toQty(row.back);
}

/** 외주 가공품을 반품할 때, 입고하면서 차감한 무상 자재를 외주처 창고로 되돌린다. */
export async function returnFreeParts(c: Context, line: Line, source: Source | undefined) {
	const { tx, doc, post } = c;
	const [partner] = await tx.select().from(partners).where(eq(partners.id, doc.partner_id!));
	const [list] = await tx
		.select()
		.from(part_lists)
		.where(and(eq(part_lists.partner_id, doc.partner_id!), eq(part_lists.item_id, line.item_id)));
	const back = !partner.no_return_free && !list?.no_return_free;
	await tx.update(doc_lines).set({ return_free: back }).where(eq(doc_lines.id, line.id));
	if (!back) return;

	const parts = source
		? await tx
				.select()
				.from(order_parts)
				.where(and(eq(order_parts.line_id, source.line.source_line_id!), eq(order_parts.supply, 'free')))
		: (await partsOn(tx, doc.partner_id!, line.item_id, doc.doc_date)).filter((p) => p.supply === 'free');
	const to = await partnerWarehouse(tx, doc.partner_id!);
	const { qty: scale } = await loadFormats(tx);
	for (const part of parts) {
		let left = source ? await backOf(c, line, source, part, scale) : timesUnit(toQty(line.qty), part.unit_qty, scale, line);
		if (left <= 0n) continue;
		const add = (lot_id: number | null, qty: bigint) =>
			post.add([{ line_id: line.id, item_id: part.item_id, warehouse_id: to, state: 'ok', lot_id, qty }]);
		const item = await post.item(part.item_id);
		if (item.lot_mode === 'none') {
			await add(null, left);
			continue;
		}
		if (source) {
			// 입고할 때 쓴 로트에서 이미 되돌린 수량을 뺀 만큼, 나중에 쓴 것부터 되돌린다.
			const family = await tx
				.select({ id: doc_lines.id })
				.from(doc_lines)
				.where(eq(doc_lines.source_line_id, source.line.id));
			for (const used of await post.netOf([source.line.id, ...family.map((f) => f.id)], 'ok', part.item_id)) {
				if (used.qty >= 0n || used.warehouse_id !== to || left === 0n) continue;
				const take = min(left, -used.qty);
				if (used.lot_id) await add(used.lot_id, take);
				else {
					const mine = await tx
						.select({ id: stock_ledger.id })
						.from(stock_ledger)
						.where(and(eq(stock_ledger.line_id, source.line.id), eq(stock_ledger.item_id, part.item_id)));
					left += await post.fillShortages(part.item_id, to, take, line.id, mine.map((m) => m.id));
				}
				left -= take;
			}
		}
		if (left === 0n) continue;
		const [last] = await tx
			.select({ id: lots.id })
			.from(lots)
			.where(
				inArray(
					lots.id,
					tx
						.select({ id: stock_ledger.lot_id })
						.from(stock_ledger)
						.where(and(eq(stock_ledger.item_id, part.item_id), eq(stock_ledger.warehouse_id, to)))
				)
			)
			.orderBy(sql`${lots.made_date} desc, ${lots.id} desc`)
			.limit(1);
		if (!last)
			throw new AppError(
				`${item.code} ${fromQty(left)} ${item.unit}: 외주처 창고에 되돌릴 로트가 없습니다. 무상 자재를 되돌리지 않도록 설정하거나 사급출고를 먼저 등록하세요.`
			);
		await add(last.id, left);
	}
}

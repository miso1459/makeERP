import { and, eq, inArray, sql } from 'drizzle-orm';
import { min, timesUnit, toQty, fromQty } from '../../qty.ts';
import type { Tx } from '../db/index.ts';
import { doc_lines, items, lots, order_parts, part_list_lines, part_lists, partners, stock_ledger, warehouses } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { checkRemaining, findLot, type Context, type Handler, type Line, type Source } from './core.ts';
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
		await applyPrices(tx, actor, doc, lines);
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
	},
	cancel: ({ tx, actor, doc, lines }) => revertPrices(tx, actor, doc, lines)
};

export const supply_issue: Handler = {
	async prepare({ tx, doc, lines, items: all }) {
		for (const line of lines) {
			const item = all.get(line.item_id)!;
			Object.assign(line, { source_line_id: null, unit: item.unit, factor: '1' });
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
				if (o.status !== 'confirmed' || o.is_closed) throw new AppError(`${o.no}은 승인되어 있거나 진행 중인 외주 발주가 아닙니다.`);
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
		for (const line of c.lines) {
			await receive(c, line, c.doc.warehouse_id!, c.items.get(line.item_id)!.inspect_in);
			const parts = await c.tx
				.select()
				.from(order_parts)
				.where(and(eq(order_parts.line_id, line.source_line_id!), eq(order_parts.supply, 'free')));
			for (const part of parts)
				for (const { lot_id, qty } of await c.post.allocate(part.item_id, from, timesUnit(toQty(line.base_qty), part.unit_qty)))
					await c.post.add([{ line_id: line.id, item_id: part.item_id, warehouse_id: from, state: 'ok', lot_id, qty: -qty }]);
		}
	}
};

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
	for (const part of parts) {
		let left = timesUnit(toQty(line.base_qty), part.unit_qty);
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

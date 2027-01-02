import { eq, sql } from 'drizzle-orm';
import { abs, amountOf, fromBase, fromQty, min, toQty } from '../../qty.ts';
import { updateRow } from '../crud.ts';
import { doc_lines, docs } from '../db/schema.ts';
import { AppError, fieldError } from '../errors.ts';
import { loadFormats } from '../settings.ts';
import { openDay } from '../stock/post.ts';
import { checkRemaining, findLot, type Context, type Handler, type Line } from './core.ts';
import { needSource, orderHandler } from './purchase.ts';
import { listPending } from './quality.ts';

export const sales_order = orderHandler();

/** 이 줄의 몫으로 잡아 둔 재고. 검사하지 않은 것은 출하대기에, 합격한 것은 가용에 있다. */
async function held(c: Context, line: Line) {
	const checks = (await c.tx.select({ id: doc_lines.id }).from(doc_lines).where(eq(doc_lines.source_line_id, line.id))).map((x) => x.id);
	return [
		...(await c.post.netOf([line.id, ...checks], 'hold')).map((l) => ({ ...l, state: 'hold' as const })),
		...(await c.post.netOf(checks, 'ok')).map((l) => ({ ...l, state: 'ok' as const }))
	];
}

/** 합격품이 가용이 된 뒤에 나가도록, 출고일을 마지막 검사확정일과 마감하지 않은 날 뒤로 맞춘다. */
async function moveDate(c: Context): Promise<string | null> {
	const [last] = (await c.tx.execute(sql`
		select max(g.date)::text as day from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
		where d.kind = 'inspection' and d.status = 'confirmed' and l.source_line_id in ${c.lines.map((l) => l.id)}
	`)) as unknown as { day: string | null }[];
	const day = [c.doc.doc_date, last.day ?? '', (await openDay(c.tx)) ?? ''].sort().at(-1)!;
	if (day === c.doc.doc_date) return null;
	c.doc = await updateRow(c.tx, c.actor, docs, c.doc, { doc_date: day });
	c.post.doc = c.doc;
	return day;
}

export const shipment: Handler = {
	prepare: (p) => needSource(p, ['sales_order'], '수주'),
	async confirm(c) {
		const { tx, post } = c;
		await checkRemaining(c);
		const { doc } = c;
		const warehouse_id = doc.warehouse_id!;
		if (doc.status === 'waiting') {
			c.doc = await updateRow(tx, c.actor, docs, doc, { request_date: doc.doc_date });
			post.doc = c.doc;
			for (const line of c.lines) {
				const item = c.items.get(line.item_id)!;
				await tx.update(doc_lines).set({ request_qty: line.qty }).where(eq(doc_lines.id, line.id));
				for (const { lot_id, qty } of await post.allocate(item.id, warehouse_id, toQty(line.base_qty), {
					line: line.id,
					prefer: await findLot(tx, item, line.lot_no),
					exact: true
				})) {
					const row = { line_id: line.id, item_id: item.id, warehouse_id, lot_id };
					await post.add([
						{ ...row, state: 'ok', qty: -qty },
						{ ...row, state: 'hold', qty }
					]);
				}
			}
			return '출하검사를 기다립니다. 검사를 마친 뒤 확정하세요.';
		}
		const reserved = c.lines.some((l) => l.request_qty !== null);
		if (reserved) {
			const waiting = await listPending(tx, sql`d.id = ${doc.id}`);
			if (waiting.length)
				throw new AppError(`출하검사를 마치지 않은 품목이 있습니다: ${[...new Set(waiting.map((w) => w.item_code))].join(', ')}`);
		}
		const moved = reserved && (await moveDate(c));
		const short: string[] = [];
		for (const line of c.lines) {
			const item = c.items.get(line.item_id)!;
			if (!reserved) {
				for (const { lot_id, qty } of await post.allocate(item.id, warehouse_id, toQty(line.base_qty), {
					line: line.id,
					prefer: await findLot(tx, item, line.lot_no)
				}))
					await post.add([{ line_id: line.id, item_id: item.id, warehouse_id, state: 'ok', lot_id, qty: -qty }]);
				continue;
			}
			const lots = await held(c, line);
			const passed = lots.reduce((sum, l) => sum + l.qty, 0n);
			for (const { lot_id, qty, state } of lots)
				await post.add([{ line_id: line.id, item_id: item.id, warehouse_id, state, lot_id, qty: -qty }], undefined, { exact: true });
			const loose = await post.looseOf(item.id);
			if (abs(passed - toQty(line.base_qty)) <= loose) continue;
			short.push(`${item.code} ${fromQty(passed)} ${item.unit}`);
			const qty = fromQty(fromBase(passed, line, loose));
			await tx
				.update(doc_lines)
				.set({ qty, base_qty: fromQty(passed), amount: line.price === null ? null : amountOf(qty, line.price, (await loadFormats(tx)).amount), modified_by: c.actor.userId, modified_at: sql`now()` })
				.where(eq(doc_lines.id, line.id));
		}
		return [
			moved && `검사확정일에 맞춰 출고일을 ${moved}로 바꿨습니다.`,
			short.length && `합격한 수량만 출고했습니다: ${short.join(', ')}. 나머지는 수주 잔량에 남습니다.`
		]
			.filter(Boolean)
			.join(' ');
	},
	/** 검사 결과는 남긴다. 검사가 출하대기에서 뺀 수량을, 검사 수불이 있는 날(마감했으면 마감 다음 날)에 가용에서 채운다. */
	async canceled({ tx, post, lines }) {
		const checked = (await tx.execute(sql`
			select g.line_id, l.source_line_id::int as source, g.item_id::int as item_id, g.warehouse_id::int as warehouse_id, g.lot_id::int as lot_id, g.date::text as date, sum(g.qty)::text as qty
			from stock_ledger g join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
			where d.kind = 'inspection' and g.state = 'hold' and l.source_line_id in ${lines.map((l) => l.id)}
			group by 1, 2, 3, 4, 5, 6 having sum(g.qty) <> 0
		`)) as unknown as { date: string; source: number; item_id: number; warehouse_id: number; lot_id: number | null; qty: string }[];
		const open = (await openDay(tx)) ?? '';
		for (const { source, qty, date, ...row } of checked) {
			const back = { line_id: source, item_id: row.item_id, warehouse_id: row.warehouse_id, lot_id: row.lot_id };
			await post.add(
				[
					{ ...back, state: 'ok', qty: toQty(qty) },
					{ ...back, state: 'hold', qty: -toQty(qty) }
				],
				date < open ? open : date,
				{ exact: true }
			);
		}
	}
};

export const sales_return: Handler = {
	prepare({ lines, sources, items }) {
		for (const line of lines) {
			const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
			if (source && source.doc.kind !== 'shipment') throw new AppError('출고한 줄만 불러올 수 있습니다.');
			if (!source && items.get(line.item_id)!.lot_mode !== 'none' && !line.lot_no)
				throw new AppError(`${line.seq}번 줄: 출고 이력이 없는 반품은 로트번호를 입력하세요.`, { lot_no: '로트번호를 입력하세요.' });
		}
	},
	async confirm(c) {
		const { tx, doc, post } = c;
		const sources = await checkRemaining(c);
		for (const line of c.lines) {
			const item = c.items.get(line.item_id)!;
			const row = { line_id: line.id, item_id: item.id, warehouse_id: doc.warehouse_id!, state: 'bad' as const };
			let left = toQty(line.base_qty);
			const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
			if (source && item.lot_mode !== 'none' && !line.lot_no) {
				const returns = (await tx.execute(sql`
					select g.lot_id::int as lot_id, sum(g.qty)::text as qty, max(g.id) as last from stock_ledger g
					join doc_lines l on l.id = g.line_id join docs d on d.id = l.doc_id
					where g.item_id = ${item.id} and ((g.line_id = ${source.line.id} and g.state in ('ok', 'hold'))
						or (l.source_line_id = ${source.line.id} and d.kind = 'sales_return' and g.state = 'bad'))
					group by g.lot_id having sum(g.qty) < 0 order by max(g.id) desc
				`)) as unknown as { lot_id: number | null; qty: string }[];
				const loose = await post.looseOf(item.id);
				for (const used of returns) {
					if (!used.lot_id || left <= 0n) continue;
					const sold = -toQty(used.qty);
					const take = abs(sold - left) <= loose ? sold : min(left, sold);
					await post.add([{ ...row, lot_id: used.lot_id, qty: take }]);
					left -= take;
				}
				if (left > loose)
					throw fieldError('lot_no', `${item.code}: 로트 없이 출고한 수량입니다. 반품한 제품의 로트번호를 입력하세요.`);
				continue;
			}
			const lot = item.lot_mode === 'none' ? null : (await post.makeLot(item.id, line)).lot_id;
			await post.add([{ ...row, lot_id: lot, qty: left }]);
			await tx.update(doc_lines).set({ lot_id: lot }).where(eq(doc_lines.id, line.id));
		}
	}
};

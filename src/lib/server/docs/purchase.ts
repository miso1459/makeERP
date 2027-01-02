import { eq } from 'drizzle-orm';
import { toQty } from '../../qty.ts';
import { doc_lines } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import type { State } from '../stock/post.ts';
import { checkRemaining, findLot, type Context, type Handler, type Line, type Prepare } from './core.ts';
import { applyPrices, revertPrices } from './pricing.ts';
import { returnFreeParts } from './subcontract.ts';

/** 발주, 외주 발주, 수주에서 같다: 확정하면 단가 이력을 만들고 취소하면 되돌린다. */
export function orderHandler(): Handler {
	return {
		confirm: ({ tx, actor, doc, lines }) => applyPrices(tx, actor, doc, lines),
		cancel: ({ tx, actor, doc, lines }) => revertPrices(tx, actor, doc, lines)
	};
}
export const purchase_order = orderHandler();

export const needSource = (p: Prepare, kinds: string[], what: string) => {
	for (const line of p.lines) {
		const source = line.source_line_id ? p.sources.get(line.source_line_id) : undefined;
		if (!source || !kinds.includes(source.doc.kind)) throw new AppError(`${what} 불러오기로 줄을 넣으세요.`);
	}
};

/** 입고한 수량을 로트와 함께 쌓는다. 외주 입고도 쓴다. */
export async function receive({ tx, post }: Context, line: Line, warehouse_id: number, wait: boolean) {
	const lot = await post.makeLot(line.item_id, line);
	await tx.update(doc_lines).set(lot).where(eq(doc_lines.id, line.id));
	await post.add([
		{
			line_id: line.id,
			item_id: line.item_id,
			warehouse_id,
			state: wait ? 'wait' : 'ok',
			lot_id: lot.lot_id,
			qty: toQty(line.base_qty)
		}
	]);
}

export const receipt: Handler = {
	prepare: (p) => needSource(p, ['purchase_order'], '발주'),
	async confirm(c) {
		await checkRemaining(c);
		for (const line of c.lines) await receive(c, line, c.doc.warehouse_id!, c.items.get(line.item_id)!.inspect_in);
	}
};

export const purchase_return: Handler = {
	prepare(p) {
		for (const line of p.lines) {
			const source = line.source_line_id ? p.sources.get(line.source_line_id) : undefined;
			if (source && !['receipt', 'subcontract_receipt'].includes(source.doc.kind))
				throw new AppError('입고한 줄만 불러올 수 있습니다.');
			line.stock_state ??= 'bad';
			if (source && p.items.get(line.item_id)!.lot_mode !== 'none') line.lot_no = source.line.lot_no;
			else if (!line.lot_no && p.items.get(line.item_id)!.lot_mode !== 'none')
				throw new AppError(`${line.seq}번 줄: 입고 이력이 없는 반품은 로트번호를 입력하세요.`, { lot_no: '로트번호를 입력하세요.' });
		}
	},
	async confirm(c) {
		const sources = await checkRemaining(c);
		for (const line of c.lines) {
			const item = c.items.get(line.item_id)!;
			const state = line.stock_state as State;
			const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
			const lot_id = source ? source.line.lot_id : await findLot(c.tx, item, line.lot_no);
			await c.tx.update(doc_lines).set({ lot_id }).where(eq(doc_lines.id, line.id));
			const move = { line_id: line.id, item_id: item.id, warehouse_id: c.doc.warehouse_id!, state, lot_id };
			await c.post.add([{ ...move, qty: -(await c.post.whole(move, toQty(line.base_qty))) }]);
			if (source ? source.doc.kind === 'subcontract_receipt' : item.procurement === 'outsource')
				await returnFreeParts(c, line, source);
		}
	}
};

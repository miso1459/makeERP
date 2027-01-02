import { eq, sql } from 'drizzle-orm';
import { abs, fromQty, halfStep, roundTo, toQty } from '../../qty.ts';
import type { Tx } from '../db/index.ts';
import { doc_lines } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { loadFormats } from '../settings.ts';
import type { Item, State } from '../stock/post.ts';
import { findLot, type Context, type Handler, type Prepare } from './core.ts';

/** 로트를 쓰는 품목의 로트 미지정 수량을 고칠 때 로트번호 자리에 쓴다. */
export const UNASSIGNED = '미지정';

/** 그날까지의 전산 수량 */
export async function balanceOn(
	tx: Tx,
	key: { item_id: number; warehouse_id: number; state: string; lot_id: number | null },
	date: string
): Promise<bigint> {
	const [row] = (await tx.execute(sql`
		select coalesce(sum(qty), 0)::text as qty from stock_ledger
		where item_id = ${key.item_id} and warehouse_id = ${key.warehouse_id} and state = ${key.state}
			and lot_id is not distinct from ${key.lot_id} and date <= ${date}
	`)) as unknown as { qty: string }[];
	return toQty(row.qty);
}

/** 로트 미지정이면 null, 새 로트를 만들 줄이면 undefined */
async function lotKey(tx: Tx, item: Parameters<typeof findLot>[1], lot_no: string | null | undefined) {
	if (item.lot_mode === 'none' || lot_no === UNASSIGNED) return null;
	if (!lot_no) return undefined;
	try {
		return await findLot(tx, item, lot_no);
	} catch {
		return undefined; // 아직 없는 번호는 확정할 때 만든다.
	}
}

/** 그날의 전산 수량을 불러와 그대로 둔 줄 */
export async function sameAsStock({ tx, doc, line, item }: Parameters<NonNullable<Handler['untouched']>>[0]) {
	const lot_id = await lotKey(tx, item, line.lot_no);
	if (lot_id === undefined) return false;
	const key = { item_id: item.id, warehouse_id: doc.warehouse_id!, state: line.stock_state ?? (doc.kind === 'disposal' ? 'bad' : 'ok'), lot_id };
	return (await balanceOn(tx, key, doc.doc_date)) === toQty(line.qty);
}

async function prepareCount({ tx, doc, lines, items }: Prepare) {
	const seen = new Set<string>();
	for (const line of lines) {
		const item = items.get(line.item_id)!;
		const at = `${line.seq}번 줄 ${item.code}: `;
		line.stock_state ??= 'ok';
		if (doc.kind === 'stock_adjust' && !line.reason) throw new AppError(`${at}사유를 입력하세요.`, { reason: '사유를 입력하세요.' });
		if (line.lot_no === UNASSIGNED && item.lot_mode !== 'none' && (toQty(line.qty) !== 0n || line.stock_state !== 'ok'))
			throw new AppError(`${at}로트 미지정 수량은 0으로만 고칠 수 있습니다.`, { qty: '0을 입력하세요.' });
		const key = `${item.id}/${line.stock_state}/${line.lot_no}`;
		if ((line.lot_no || item.lot_mode === 'none') && seen.has(key)) throw new AppError(`${at}같은 재고가 두 줄입니다.`);
		seen.add(key);
		const lot_id = await lotKey(tx, item, line.lot_no);
		line.system_qty =
			lot_id === undefined
				? '0'
				: fromQty(await balanceOn(tx, { item_id: item.id, warehouse_id: doc.warehouse_id!, state: line.stock_state, lot_id }, doc.doc_date));
	}
}

/** 조정 후 수량과 그날의 전산 수량의 차이를 쌓는다. */
async function confirmCount({ tx, doc, lines, items, post }: Context): Promise<string | void> {
	const changed: string[] = [];
	const filled: string[] = [];
	const { qty: scale } = await loadFormats(tx);
	const warehouse_id = doc.warehouse_id!;
	/** 로트 없이 차감한 수량을 0으로 만든다. 남겨 두면 새로 맞춘 로트에서 다시 차감된다. */
	const fill = async (item: Item, line: number) => {
		await post.undoOffsets(item.id, warehouse_id, doc.doc_date);
		const open = await post.openShortages(item.id, warehouse_id, doc.doc_date);
		const total = open.reduce((sum, o) => sum + o.qty, 0n);
		if (total > 0n) await post.fillShortages(item.id, warehouse_id, total, line);
		return total;
	};
	const given = new Set(lines.filter((l) => l.lot_no === UNASSIGNED).map((l) => l.item_id));
	for (const line of lines) {
		const item = items.get(line.item_id)!;
		if (item.lot_mode === 'none' || line.stock_state !== 'ok' || given.has(item.id)) continue;
		given.add(item.id);
		const total = await fill(item, line.id);
		if (total > 0n) filled.push(`${item.code} ${fromQty(total)} ${item.unit}`);
	}
	for (const line of lines) {
		const item = items.get(line.item_id)!;
		const state = line.stock_state as State;
		let lot_id = await lotKey(tx, item, line.lot_no);
		if (lot_id === null && item.lot_mode !== 'none') {
			await fill(item, line.id);
			continue;
		}
		if (lot_id === undefined) {
			if (toQty(line.base_qty) === 0n) continue;
			const made = await post.makeLot(item.id, line);
			lot_id = made.lot_id;
			await tx.update(doc_lines).set(made).where(eq(doc_lines.id, line.id));
		}
		const now = await balanceOn(tx, { item_id: item.id, warehouse_id, state, lot_id }, doc.doc_date);
		if (now !== toQty(line.system_qty)) changed.push(`${item.code}${line.lot_no ? ` ${line.lot_no}` : ''} ${fromQty(now)}`);
		await tx.update(doc_lines).set({ system_qty: fromQty(now), lot_id }).where(eq(doc_lines.id, line.id));
		// 보이는 수량을 그대로 입력한 줄은 재고도 바꾸지 않는다. 0은 정말 0으로 맞춘다.
		if (toQty(line.base_qty) !== 0n && roundTo(now, scale) === toQty(line.base_qty) && abs(now - toQty(line.base_qty)) <= halfStep(scale)) continue;
		await post.add([{ line_id: line.id, item_id: item.id, warehouse_id, state, lot_id, qty: toQty(line.base_qty) - now }]);
	}
	return [
		filled.length && `로트 없이 차감한 마이너스 수량도 0으로 맞췄습니다: ${filled.slice(0, 5).join(', ')}.`,
		changed.length && `작성한 뒤 전산 수량이 바뀌어 지금 수량과 비교했습니다: ${changed.slice(0, 5).join(', ')}.`
	]
		.filter(Boolean)
		.join(' ');
}

export const stock_adjust: Handler = { untouched: sameAsStock, prepare: prepareCount, confirm: confirmCount };
export const stock_count: Handler = { untouched: sameAsStock, prepare: prepareCount, confirm: confirmCount };

export const stock_move: Handler = {
	untouched: sameAsStock,
	prepare({ lines }) {
		for (const line of lines) line.stock_state ??= 'ok';
	},
	async confirm({ tx, doc, lines, items, post }) {
		for (const line of lines) {
			const item = items.get(line.item_id)!;
			const state = line.stock_state as State;
			for (const { lot_id, qty } of await post.allocate(item.id, doc.warehouse_id!, toQty(line.base_qty), {
				state,
				prefer: await findLot(tx, item, line.lot_no),
				exact: true
			})) {
				const row = { line_id: line.id, item_id: item.id, state, lot_id };
				await post.add([
					{ ...row, warehouse_id: doc.warehouse_id!, qty: -qty },
					{ ...row, warehouse_id: doc.to_warehouse_id!, qty }
				]);
			}
		}
	}
};

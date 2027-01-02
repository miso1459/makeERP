import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { DocKindId } from '../../src/lib/doc-kinds.ts';
import type { Actor } from '../../src/lib/server/audit.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { cancelDoc, confirmDoc, saveDoc, type Who } from '../../src/lib/server/docs/core.ts';
import { listSources, readDoc } from '../../src/lib/server/docs/queries.ts';
import { saveItem } from '../../src/lib/server/master/items.ts';
import { resetDb } from './helper.ts';

export let who: Who;
export let actor: Actor;
export async function start() {
	actor = await resetDb();
	who = { actor, access: { scope: 'write', price: true, confirm: true, close: true, editOthers: true } };
}

/** 코드로 번호를 찾는다. 창고 코드와 품목 코드는 겹치지 않는다. */
export async function id(code: string): Promise<number> {
	const [row] = (await db().execute(sql`
		select id::int as id from items where code = ${code} union all select id::int from partners where code = ${code}
		union all select id::int from warehouses where code = ${code} union all select id::int from defect_types where code = ${code}
	`)) as unknown as { id: number }[];
	return row.id;
}
/** 외주처 창고 */
export const outside = async (partner: string) => {
	const [row] = (await db().execute(
		sql`select w.id::int as id from warehouses w join partners p on p.id = w.partner_id where p.code = ${partner}`
	)) as unknown as { id: number }[];
	return row.id;
};

export const makeItem = (code: string, more = {}) =>
	saveItem(actor, {
		code, name: code, category: 'raw', unit: 'EA', procurement: 'buy', issue_method: 'last', lot_mode: 'auto', lot_date_format: 'YYMMDD',
		lot_use_seq: true, is_active: true, ...more
	});

/** 저장하고 확정까지 한다. */
export async function doc(kind: DocKindId, head: Record<string, unknown>, lines: Record<string, unknown>[], confirm = true) {
	const saved = await saveDoc(who, kind, { ...head, lines });
	if (!confirm || saved.confirmed) return saved;
	return { ...saved, note: await confirmDoc(who, kind, saved.id, undefined), confirmed: true };
}
const kindOf = async (docId: number) => {
	const [row] = (await db().execute(sql`select kind from docs where id = ${docId}`)) as unknown as { kind: DocKindId }[];
	return row.kind;
};
export const confirm = async (docId: number) => confirmDoc(who, await kindOf(docId), docId, undefined);
export const cancel = async (docId: number) => cancelDoc(who, await kindOf(docId), docId, undefined);
export const read = async (kind: DocKindId, docId: number) => (await readDoc(db(), kind, docId, { price: true }))!;

export const sources = (kind: DocKindId, { date = '2027-12-31', ...f }: { date?: string; partner_id?: number; warehouse_id?: number } = {}) =>
	listSources(db(), kind, { partner_id: null, warehouse_id: null, price: true, ...f, date });
/** 불러온 줄을 그대로, 또는 수량을 바꿔 쓴다. */
export async function load(kind: DocKindId, match: (row: Record<string, unknown>) => boolean, more: Record<string, unknown> = {}, from: Parameters<typeof sources>[1] = {}) {
	const rows = (await sources(kind, from)).filter(match);
	expect(rows.length).toBeGreaterThan(0);
	return rows.map((r) => ({ ...r, ...more }));
}

/** 현재고 합계 */
export async function stockOf(item: number, warehouse: number, state = 'ok', lot?: string): Promise<number> {
	const [row] = (await db().execute(sql`
		select coalesce(sum(s.qty), 0)::float as qty from stock s left join lots t on t.id = s.lot_id
		where s.item_id = ${item} and s.warehouse_id = ${warehouse} and s.state = ${state} ${lot === undefined ? sql`` : lot === '' ? sql`and s.lot_id is null` : sql`and t.lot_no = ${lot}`}
	`)) as unknown as { qty: number }[];
	return row.qty;
}

/** 수불의 합계가 현재고와 같은지 */
export async function ledgerMatchesStock() {
	const wrong = await db().execute(sql`
		select * from (select item_id, warehouse_id, state, lot_id, sum(qty) as qty from stock_ledger group by 1, 2, 3, 4) l
		full join stock s on s.item_id = l.item_id and s.warehouse_id = l.warehouse_id and s.state = l.state and s.lot_id is not distinct from l.lot_id
		where coalesce(l.qty, 0) <> coalesce(s.qty, 0)
	`);
	expect([...wrong]).toEqual([]);
}

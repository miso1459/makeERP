import { asc, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Audit } from '../../src/lib/components/AuditCell.svelte';
import { auditOf } from '../../src/lib/server/audit.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { allowed_networks } from '../../src/lib/server/db/schema.ts';
import type { DocKindId } from '../../src/lib/doc-kinds.ts';
import { VIEWS, type View, type ViewId } from '../../src/lib/views.ts';
import { listCandidates, listClosingLines, listClosings, saveClosing } from '../../src/lib/server/docs/closing.ts';
import { confirmDoc, saveDoc, type Who } from '../../src/lib/server/docs/core.ts';
import { listDocs } from '../../src/lib/server/docs/queries.ts';
import { listProvisional } from '../../src/lib/server/docs/pricing.ts';
import { listBom } from '../../src/lib/server/master/bom.ts';
import { listItems } from '../../src/lib/server/master/items.ts';
import { defectCodes, processCodes } from '../../src/lib/server/master/codes.ts';
import { listPartners } from '../../src/lib/server/master/partners.ts';
import { listPrices } from '../../src/lib/server/master/prices.ts';
import { listConversions, listItemUnits } from '../../src/lib/server/master/units.ts';
import { listWarehouses } from '../../src/lib/server/master/warehouses.ts';
import { listPartLines, listPartLists } from '../../src/lib/server/master/part-lists.ts';
import { listRouting, listStandardLines, listStandards } from '../../src/lib/server/master/routing.ts';
import { listNotices, saveNotice } from '../../src/lib/server/queries/notices.ts';
import { readView } from '../../src/lib/server/queries/views.ts';
import { listStockClosings, closeStock } from '../../src/lib/server/stock/closing.ts';
import { listRoles } from '../../src/lib/server/system/roles.ts';
import { listUsers } from '../../src/lib/server/system/users.ts';
import { actor, confirm, doc, id, load, makeItem, read, sources, start, who } from './docs.ts';

let w2: number, wood: number, shop: number, defect: number, kim: Who;
beforeAll(async () => {
	await start();
	[w2, wood, shop, defect] = await Promise.all(['WH-02', 'S-001', 'C-001', 'D01'].map(id));
	const [row] = (await db().execute(
		sql`insert into users (google_sub, email, name, status) values ('kim', 'kim@example.com', '김신입', 'active') returning id::int as id`
	)) as unknown as { id: number }[];
	kim = { ...who, actor: { userId: row.id, source: 'web' } };
});
const auto = (kind: DocKindId, on: boolean) =>
	db().execute(sql`update settings set auto_confirm = auto_confirm || ${JSON.stringify({ [kind]: on })}::jsonb`);
const ME = '테스트 관리자';
type Line = Record<string, unknown> & { id: number; audit: Audit };
const linesOf = async (kind: DocKindId, docId: number) => (await read(kind, docId)).lines as Line[];
const names = (lines: Line[]) => lines.map(({ audit: a }) => [a.created_name, a.modified_name, a.modified_at === a.created_at]);

describe('전표 줄의 등록·수정 정보', () => {
	const draft = async (code: string) => {
		const item = await makeItem(code);
		const rows = [{ item_id: item, qty: '10', price: '100' }, { item_id: item, qty: '20', price: '200' }];
		const { id: docId } = await saveDoc(who, 'purchase_order', { doc_date: '2027-01-02', partner_id: wood, lines: rows });
		return { item, docId, before: await linesOf('purchase_order', docId) };
	};
	const store = async (by: Who, docId: number, lines: Record<string, unknown>[]) => {
		const { head } = await read('purchase_order', docId);
		await saveDoc(by, 'purchase_order', { ...head, lines });
		return linesOf('purchase_order', docId);
	};
	beforeAll(() => auto('purchase_order', false));

	it('고친 줄만 수정자가 바뀌고 등록자는 그대로다', async () => {
		const { docId, before } = await draft('AUDIT-A');
		expect(names(before)).toEqual([[ME, ME, true], [ME, ME, true]]);
		const after = await store(kim, docId, [before[0], { ...before[1], qty: '21' }]);
		expect(names(after)).toEqual([[ME, ME, true], [ME, '김신입', false]]);
		const made = (lines: Line[]) => lines.map((l) => new Date(l.audit.created_at).getTime());
		expect(made(after)).toEqual(made(before));
		// 차례를 바꾸고 수량의 표기만 다르게 보내면 수정이 아니다.
		expect(names(await store(kim, docId, [after[1], { ...after[0], qty: '10.000000' }]))).toEqual([[ME, '김신입', false], [ME, ME, true]]);
	});
	it('지우고 더한 줄, 다른 전표의 번호, 두 번 보낸 번호는 새 줄이다', async () => {
		const { docId, before } = await draft('AUDIT-B');
		const other = await draft('AUDIT-C');
		const [first] = before;
		const after = await store(kim, docId, [first, { ...first }, { ...first, id: other.before[0].id }, { ...first, id: null }]);
		expect(names(after)).toEqual([[ME, ME, true], ...Array(3).fill(['김신입', '김신입', true])]);
		expect(names(await linesOf('purchase_order', other.docId))).toEqual([[ME, ME, true], [ME, ME, true]]);
	});
	it('단가를 볼 수 없는 사람이 고쳐도 같은 품목의 다른 줄은 그대로다', async () => {
		const { docId, before } = await draft('AUDIT-D');
		const blind = { ...kim, access: { ...kim.access, price: false } };
		const after = await store(blind, docId, [{ ...before[0], qty: '11', price: undefined }, { ...before[1], price: undefined }]);
		expect(after.map((l) => l.price)).toEqual(['100', '200']);
		expect(names(after)).toEqual([[ME, '김신입', false], [ME, ME, true]]);
	});
	it('확정과 마감은 수정이 아니고, 일부만 합격한 출고는 수정이다', async () => {
		const item = await makeItem('AUDIT-E', { inspect_ship: true });
		await doc('stock_adjust', { doc_date: '2027-01-03', warehouse_id: w2 }, [{ item_id: item, qty: '10', reason: '시험' }]);
		const order = await doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id: item, qty: '5', price: '100' }, { item_id: item, qty: '4', price: '100' }]);
		const sh = await doc('shipment', { doc_date: '2027-01-04', partner_id: shop, warehouse_id: w2 }, await load('shipment', (r) => r.source_no === order.no));
		const waiting = await load('inspection', (r) => r.item_id === item);
		await doc('inspection', { doc_date: '2027-01-04' }, waiting.map((r, i) => ({ ...r, qty: i ? r.left_qty : '3', bad_qty: i ? '0' : '2', defect_type_id: defect })));
		await confirm(sh.id);
		const lines = await linesOf('shipment', sh.id);
		expect(lines.map((l) => [l.qty, l.audit.modified_at === l.audit.created_at]).sort()).toEqual([['3', false], ['4', true]]);

		const picked = (await listCandidates(db(), 'sales', shop, '2027-01-01')).filter((l) => l.no === sh.no);
		const closing = await saveClosing(actor, 'sales', { partner_id: shop, month: '2027-01', remark: '', lines: picked.map((l) => l.id) });
		const stamp = (l: { id: number; audit: unknown }) => [l.id, l.audit];
		expect((await listClosingLines(db(), closing)).map(stamp)).toEqual(picked.map(stamp));
	});
});

it('기준정보와 시스템의 줄도 등록·수정 정보를 준다', async () => {
	await db().insert(allowed_networks).values({ name: '공장', cidr: '192.0.2.0/24', created_by: actor.userId, modified_by: kim.actor.userId });
	await doc('purchase_order', { doc_date: '2027-01-02', partner_id: wood }, [{ item_id: await makeItem('AUDIT-F'), qty: '1', price: '10', price_kind: 'provisional' }]);
	const lists = [
		await listBom(db()), await listRouting(db()), await listPartLines(db()), await listStandardLines(db()), await listProvisional(db(), 'purchase'),
		await db().select({ audit: auditOf('allowed_networks') }).from(allowed_networks).orderBy(asc(allowed_networks.id))
	];
	for (const [i, rows] of lists.entries()) {
		expect(rows.length, `${i}번째 목록`).toBeGreaterThan(0);
		for (const { audit } of rows as { audit: Audit }[]) expect(audit.created_at).toMatch(/^\d{4}-\d\d-\d\dT/);
	}
	expect(lists.at(-1)).toMatchObject([{ audit: { created_name: ME, modified_name: '김신입' } }]);
});

describe('목록과 조회 화면의 등록·수정 정보', () => {
	const AT = /^\d{4}-\d\d-\d\d[T ]/;
	const filled = (rows: unknown[], name: string) => {
		expect(rows.length, name).toBeGreaterThan(0);
		for (const { audit } of rows as { audit: Audit }[]) expect([audit?.created_at, audit?.modified_at], name).toEqual([expect.stringMatching(AT), expect.stringMatching(AT)]);
	};
	const none = (rows: unknown[], name: string) => {
		expect(rows.length, name).toBeGreaterThan(0);
		expect((rows as Partial<Line>[]).every((r) => !r.audit), name).toBe(true);
	};
	let w1: number, welder: number;
	beforeAll(async () => {
		[w1, welder] = await Promise.all(['WH-01', 'O-001'].map(id));
		await auto('purchase_order', true);
		const parts = await Promise.all(['RM-204', 'RM-205', 'SM-303', 'SM-304'].map(id));
		await doc('stock_adjust', { doc_date: '2027-01-01', warehouse_id: w1 }, parts.map((item_id) => ({ item_id, qty: '900', reason: '시험' })));
		const sub = await doc('subcontract_order', { doc_date: '2027-01-02', partner_id: welder }, [{ item_id: await id('SA-120'), qty: '10' }]);
		await doc('supply_issue', { doc_date: '2027-01-03', partner_id: welder, warehouse_id: w1 }, await load('supply_issue', (r) => r.source_no === sub.no && r.item_code !== 'RM-205'));
		const checked = await makeItem('AUDIT-G', { inspect_in: true, lot_mode: 'none' });
		await doc('purchase_order', { doc_date: '2027-01-02', partner_id: wood }, [{ item_id: checked, qty: '9', price: '10' }]);
		await doc('receipt', { doc_date: '2027-01-03', partner_id: wood, warehouse_id: w1 }, await load('receipt', (r) => r.item_id === checked, { qty: '4' }));
		await doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id: await id('DK-100'), qty: '5', price: '100' }]);
		await doc('production_order', { doc_date: '2027-01-02', warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: await id('DK-100'), qty: '3' }]);
	});

	it('기준정보와 전표 목록의 줄마다 있다', async () => {
		await saveNotice(actor, { title: '공지', body: '', posted_on: '2027-01-02', until_on: null, is_pinned: false });
		const lists = { listItems, listStandards, listConversions, listItemUnits, listPartners, listWarehouses, listPrices, listPartLists, listNotices, listUsers, listRoles, processes: processCodes.list, defects: defectCodes.list };
		for (const [name, list] of Object.entries(lists)) filled(await list(db()), name);
		const period = { from: '2027-01-01', to: '2027-01-31', price: true };
		for (const kind of ['purchase_order', 'production_order', 'stock_adjust'] as const) filled(await listDocs(db(), kind, period), kind);
	});
	it('확정도 전표의 수정이고, 오더의 공정은 확정한 사람의 것이다', async () => {
		await auto('sales_order', false);
		const { id: docId, no } = await doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id: await id('DK-100'), qty: '5', price: '100' }], false);
		const head = async () => (await listDocs(db(), 'sales_order', { from: '2027-01-02', to: '2027-01-02', price: true })).filter((d) => d.no === no) as Line[];
		expect(names(await head())).toEqual([[ME, ME, true]]);
		await db().execute(sql`update docs set confirmed_by = null where id = ${docId}`);
		await confirmDoc(kim, 'sales_order', docId, undefined);
		expect(names(await head())).toEqual([[ME, '김신입', false]]);
		await db().execute(sql`update docs set confirmed_by = ${kim.actor.userId} where kind = 'production_order'`);
		expect(new Set((await sources('production_result')).map((r) => (r.audit as Audit).created_name))).toEqual(new Set(['김신입']));
	});
	it('불러올 원전표의 줄에는 있고 재고의 합계에는 없다', async () => {
		for (const kind of ['receipt', 'subcontract_receipt', 'shipment', 'purchase_return', 'production_order', 'supply_issue', 'production_result', 'inspection'] as const)
			filled(await sources(kind), kind);
		for (const kind of ['stock_adjust', 'stock_move', 'stock_count'] as const) none(await sources(kind, { warehouse_id: w1 }), kind);
	});
	it('조회 화면은 한 줄이 기록 하나일 때만 있다', async () => {
		// 입고 없이 유상 자재를 보낸 달은 차월 이월 줄이 생긴다.
		const lines = (await listCandidates(db(), 'subcontract', welder, '2027-01-01')).map((l) => l.id);
		await saveClosing(actor, 'subcontract', { partner_id: welder, month: '2027-01', remark: '', lines });
		filled(await listClosings(db(), 'subcontract'), '마감한 내역');
		const url = new URL('http://x/?from=2027-01-01&to=2027-01-31');
		const months = new URL('http://x/?from=2027-01&to=2027-01');
		for (const id of Object.keys(VIEWS) as ViewId[]) {
			const view: View = VIEWS[id];
			const { rows } = await readView(db(), id, view.period === 'month' ? months : url, true);
			if (!view.audit) none(rows, id);
			else if (view.audit === true) filled(rows, id);
			else filled(rows.map((r) => ({ audit: JSON.parse(JSON.stringify((view.audit as (r: unknown) => Audit)(r))) })), id);
			if (id === 'purchase-amounts') expect(rows.map((r) => r.doc_kind)).toContain('carry_out');
		}
		await closeStock(actor, { month: '2027-01' });
		filled(await listStockClosings(db()), '마감한 달');
	});
});

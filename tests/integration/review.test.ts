import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DocKindId } from '../../src/lib/doc-kinds.ts';
import { MODULES } from '../../src/lib/screens.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { saveBatch } from '../../src/lib/server/docs/batch.ts';
import { cancelDoc, confirmDoc, saveDoc, type Who } from '../../src/lib/server/docs/core.ts';
import { fillDoc } from '../../src/lib/server/docs/fill.ts';
import { listSources } from '../../src/lib/server/docs/queries.ts';
import { combine } from '../../src/lib/server/permissions.ts';
import { homeCounts } from '../../src/lib/server/queries/home.ts';
import { homeNotices, listNotices, readNotice, removeNotice, saveNotice } from '../../src/lib/server/queries/notices.ts';
import { closeStock, listMonthEnd, listStockClosings, reopenStock } from '../../src/lib/server/stock/closing.ts';
import { loadSettings } from '../../src/lib/server/settings.ts';
import { listRoles, saveRole } from '../../src/lib/server/system/roles.ts';
import { actor, cancel, confirm, doc, id, ledgerMatchesStock, load, makeItem, read, start, stockOf, who } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, w2: number, wood: number, steel: number, shop: number, defect: number, user: Who;
beforeAll(async () => {
	await start();
	[w1, w2, wood, steel, shop, defect] = await Promise.all(['WH-01', 'WH-02', 'S-001', 'S-002', 'C-001', 'D01'].map(id));
	user = { ...who, access: { ...who.access, confirm: false, close: false } };
});
const auto = (kind: DocKindId, on: boolean) =>
	db().execute(sql`update settings set auto_confirm = auto_confirm || ${JSON.stringify({ [kind]: on })}::jsonb`);
const adjust = (item_id: number, qty: string, doc_date = '2027-01-03', warehouse_id = w1) => ({ doc_date, warehouse_id, lines: [{ item_id, qty, reason: '시험' }] });
const grants = (grade: string) => combine(MODULES.map((m) => ({ module: m.id, grade, screens: {} })) as Parameters<typeof combine>[0]);

describe('자동확정', () => {
	it('켜면 확정 권한이 없는 사용자도 저장만으로 확정하고, 끄면 관리자가 확정한다', async () => {
		const item = await makeItem('AUTO', { lot_mode: 'none' });
		// 기본값은 모두 켬이다.
		expect((await loadSettings(db())).auto_confirm).toMatchObject({ sales_order: true, purchase_order: true, stock_adjust: true });
		await auto('stock_adjust', false);
		const draft = await saveDoc(user, 'stock_adjust', adjust(item, '3'));
		expect(draft.confirmed).toBe(false);
		await refuses(confirmDoc(user, 'stock_adjust', draft.id, undefined), /확정할 권한/, 403);
		await confirmDoc(who, 'stock_adjust', draft.id, undefined);
		await auto('stock_adjust', true);
		// 관리자가 확인하고 확정한 전표는 자동확정을 켜도 사용자가 취소하지 못한다.
		await refuses(cancelDoc(user, 'stock_adjust', draft.id, undefined), /확정 권한이 있는 사람이/, 403);
		const own = await saveDoc(user, 'stock_adjust', adjust(item, '8'));
		expect([own.confirmed, await stockOf(item, w1)]).toEqual([true, 8]);
		await cancelDoc(user, 'stock_adjust', own.id, undefined);
		expect(await stockOf(item, w1)).toBe(3);
		const again = await saveDoc(user, 'stock_adjust', adjust(item, '5'));
		await auto('stock_adjust', false);
		await refuses(cancelDoc(user, 'stock_adjust', again.id, undefined), /확정할 권한/, 403);
	});
});

describe('일괄 처리', () => {
	const order = (partner_id: number, item_id: number, qty: string, price: string | null = '100') =>
		doc('purchase_order', { doc_date: '2027-01-02', partner_id }, [{ item_id, qty, price }]);
	const rows = async (kind: DocKindId, nos: string[]) =>
		(await listSources(db(), kind, { partner_id: null, warehouse_id: null, date: '2027-01-31', price: false, batch: {} }))
			.filter((r) => nos.includes(String(r.source_no)))
			.map((r) => ({ ...r, qty: r.left_qty }) as Record<string, unknown>);
	const head = { doc_date: '2027-01-05', warehouse_id: 0, remark: '' };

	it('공급처마다 전표를 만들고, 실패한 곳은 저장하지 않는다', async () => {
		const [a, b] = [await makeItem('BATCH-A'), await makeItem('BATCH-B', { lot_mode: 'manual' })];
		const [p1, p2] = [await order(wood, a, '10'), await order(steel, b, '4')];
		const picked = await rows('receipt', [p1.no, p2.no]);
		expect(picked).toHaveLength(2);
		// 수동 로트의 번호가 없으면 그 공급처만 확정하지 못한다.
		const result = await saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: picked });
		expect(result.map((r) => [r.partner_id, r.ok]).sort()).toEqual([[wood, true], [steel, false]].sort());
		expect(result.find((r) => !r.ok)!.message).toMatch(/로트/);
		expect([await stockOf(a, w1), await stockOf(b, w1)]).toEqual([10, 0]);
		const rest = await rows('receipt', [p1.no, p2.no]);
		expect(rest).toMatchObject([{ source_no: p2.no, draft_qty: '0' }]);
		// 같은 요청을 다시 보내면 이미 처리한 줄이라 막는다.
		expect(await saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [picked.find((r) => r.source_no === p1.no)!] })).toMatchObject([{ ok: false }]);
		expect(await saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [{ ...rest[0], lot_no: 'L1' }] })).toMatchObject([{ ok: true, status: 'confirmed' }]);
		await refuses(saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [] }), /고르세요/);
		await refuses(saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [picked[0], picked[0]] }), /두 번/);
	});
	it('자동확정을 끄면 작성으로 만들고, 그 수량을 다음 일괄 처리에서 뺀다', async () => {
		const item = await makeItem('BATCH-C');
		const po = await order(wood, item, '10');
		await auto('receipt', false);
		const [row] = await rows('receipt', [po.no]);
		expect(await saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [{ ...row, qty: '6' }] })).toMatchObject([{ ok: true, status: 'draft' }]);
		const [next] = await rows('receipt', [po.no]);
		expect(next).toMatchObject({ left_qty: '10', draft_qty: '6' });
		const [over] = await saveBatch(user, 'receipt', { ...head, warehouse_id: w1, rows: [{ ...next, qty: '5' }] });
		expect(over).toMatchObject({ ok: false });
		expect(over.message).toMatch(/4 EA/);
		await auto('receipt', true);
	});
	it('미출고 수주를 출고하고, 입고와 출고를 기준으로 반품한다', async () => {
		const item = await makeItem('BATCH-D', { category: 'product' });
		const po = await order(wood, item, '10');
		await saveBatch(user, 'receipt', { ...head, warehouse_id: w2, rows: await rows('receipt', [po.no]) });
		const so = await doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id: item, qty: '4', price: '500' }]);
		const [sh] = await saveBatch(user, 'shipment', { ...head, warehouse_id: w2, rows: await rows('shipment', [so.no]) });
		expect([sh.ok, await stockOf(item, w2)]).toEqual([true, 6]);
		const back = (await rows('sales_return', [sh.no])).map((r) => ({ ...r, qty: '1' }));
		expect(await saveBatch(user, 'sales_return', { ...head, doc_date: '2027-01-06', warehouse_id: w2, rows: back })).toMatchObject([{ ok: true, partner_id: shop }]);
		expect(await stockOf(item, w2, 'bad')).toBe(1);
		const [rc] = (await db().execute(sql`select d.no from docs d join doc_lines l on l.doc_id = d.id where d.kind = 'receipt' and l.item_id = ${item}`)) as unknown as { no: string }[];
		const returns = (await rows('purchase_return', [rc.no])).map((r) => ({ ...r, qty: '2', stock_state: 'ok' }));
		expect(await saveBatch(user, 'purchase_return', { ...head, doc_date: '2027-01-06', warehouse_id: w2, rows: returns })).toMatchObject([{ ok: true, partner_id: wood }]);
		expect(await stockOf(item, w2)).toBe(4);
	});
});

describe('권한', () => {
	it('추가 권한은 프로그램마다 저장한다', async () => {
		const off = { can_price: false, can_confirm: false, can_close: false, can_edit_others: false };
		const screens = { receipts: { ...off, scope: 'write', can_confirm: true }, 'open-orders': { ...off, scope: 'read', can_confirm: true } };
		const role = await saveRole(actor, { name: '입고 담당', module: 'purchase', remark: '', screens });
		expect((await listRoles(db())).find((r) => r.id === role)!.screens).toEqual({ receipts: screens.receipts, 'open-orders': { ...off, scope: 'read' } });
		const p = combine([{ module: 'purchase', grade: 'viewer', screens: {} }, { module: 'purchase', grade: null, screens: screens as never }]);
		expect([p.receipts.scope, p.receipts.confirm, p['purchase-orders'].scope, p['purchase-orders'].confirm]).toEqual(['write', true, 'read', false]);
	});
	it('사용자는 다른 사람 전표를 고칠 수 있고, 공지사항은 관리자만 저장한다', () => {
		const [u, a] = [grants('user'), grants('admin')];
		expect([u.receipts.editOthers, u.receipts.confirm, u.notices.scope, u.items.scope, a.notices.scope]).toEqual([true, false, 'read', 'write', 'write']);
	});
	it('이전 판의 추가 권한을 프로그램마다 옮긴다', async () => {
		const moves = readFileSync('drizzle/0004_review1.sql', 'utf8').split('--> statement-breakpoint').filter((s) => /^\s*(--.*\n)*(UPDATE "role_screens"|DELETE FROM "role_screens")/.test(s));
		expect(moves).toHaveLength(3);
		await db().transaction(async (tx) => {
			await tx.execute(sql`alter table roles add can_price boolean default false, add can_confirm boolean default false, add can_approve boolean default false, add can_edit_others boolean default false`);
			const [{ id: role }] = (await tx.execute(sql`insert into roles (name, module, can_approve, can_edit_others) values ('옛 권한', 'purchase', true, true) returning id`)) as unknown as { id: number }[];
			for (const screen of ['purchase-orders', 'receipts', 'provisional', 'purchase-closing'])
				await tx.execute(sql`insert into role_screens (role_id, screen, scope) values (${role}, ${screen}, 'write')`);
			for (const move of moves) await tx.execute(sql.raw(move));
			const rows = await tx.execute(sql`select screen, scope, can_confirm, can_close, can_edit_others from role_screens where role_id = ${role} order by screen`);
			expect([...rows]).toEqual([
				{ screen: 'purchase-orders', scope: 'write', can_confirm: true, can_close: true, can_edit_others: true },
				{ screen: 'receipts', scope: 'write', can_confirm: false, can_close: false, can_edit_others: true }
			]);
			throw new Error('되돌리기');
		}).catch((e: Error) => expect(e.message).toBe('되돌리기'));
	});
});

describe('공지사항', () => {
	it('게시하는 동안만 고정한 것부터 보인다', async () => {
		const add = async (title: string, posted_on: string, more = {}) => saveNotice(actor, { title, body: `${title} 내용`, posted_on, ...more });
		const old = await add('지난 공지', '2026-01-01', { until_on: '2026-01-31' });
		await add('예정 공지', '2099-01-01');
		const plain = await add('새 공지', '2026-02-02');
		await add('고정 공지', '2026-02-01', { is_pinned: true });
		const at = '2026-02-05';
		expect((await homeNotices(db(), at)).map((n) => n.title)).toEqual(['고정 공지', '새 공지']);
		expect(await readNotice(db(), plain, at)).toBe('새 공지 내용');
		await refuses(readNotice(db(), old, at), /내려간/);
		expect((await listNotices(db(), at)).find((n) => n.id === old)!.state).toBe('over');
		await refuses(add('거꾸로', '2026-02-02', { until_on: '2026-02-01' }), /종료일/);
		await refuses(add('', '2026-02-02'), /제목/);
		await removeNotice(actor, { id: plain, version: 1 });
		expect(await homeNotices(db(), at)).toHaveLength(1);
	});
});

describe('할일', () => {
	it('저장 권한이 있으면 처리 화면으로, 없으면 조회 화면으로 간다', async () => {
		const item = await makeItem('MINUS', { lot_mode: 'none', allow_negative: true });
		await doc('stock_move', { doc_date: '2027-01-02', warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: item, qty: '2' }]);
		const short = await makeItem('SHORT', { safety_stock: '7' });
		const href = async (grade: string) => Object.fromEntries((await homeCounts(db(), grants(grade))).map((c) => [c.label, c.href]));
		expect(await href('user')).toMatchObject({
			'출고할 수주': '/sales/shipments/batch',
			'납기 지난 자재': '/purchase/receipts/batch?late=1',
			'미입고 외주': '/purchase/sub-receipts/batch',
			'마이너스 재고': `/stock/adjust?fill=minus&warehouse=${w1}`,
			'안전재고 부족': '/purchase/purchase-orders?fill=short'
		});
		expect(await href('viewer')).toMatchObject({ '출고할 수주': '/sales/due', '미입고 자재': '/purchase/open-orders', '마이너스 재고': '/stock/on-hand', '안전재고 부족': '/stock/on-hand' });

		const buy = (await fillDoc(db(), 'purchase_order', new URLSearchParams('fill=short')))!;
		expect(buy.lines.find((l) => l.item_id === short)).toMatchObject({ qty: '7', item_code: 'SHORT' });
		// 작성 중인 발주도 들어올 것으로 본다.
		await doc('purchase_order', { doc_date: '2027-01-02', partner_id: wood }, [{ item_id: short, qty: '7', price: '1' }], false);
		expect((await fillDoc(db(), 'purchase_order', new URLSearchParams('fill=short')))!.lines.find((l) => l.item_id === short)).toBeUndefined();

		const minus = (await fillDoc(db(), 'stock_adjust', new URLSearchParams(`fill=minus&warehouse=${w1}`)))!;
		expect(minus.lines).toMatchObject([{ item_id: item, qty: '0' }]);
		await doc('stock_adjust', { doc_date: '2027-01-03', warehouse_id: w1 }, minus.lines.map((l) => ({ ...l, reason: '실사' })));
		expect(await stockOf(item, w1)).toBe(0);
		expect((await fillDoc(db(), 'stock_adjust', new URLSearchParams(`fill=minus&warehouse=${w1}`)))!.lines).toEqual([]);
	});
});

describe('월 재고 마감', () => {
	let item: number;
	const ship = async () => {
		const or = await doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id: item, qty: '5', price: '1000' }]);
		return doc('shipment', { doc_date: '2027-01-15', partner_id: shop, warehouse_id: w2 }, await load('shipment', (r) => r.source_no === or.no));
	};
	const inspect = async (no: string, qty: string, bad_qty: string, doc_date: string) =>
		doc('inspection', { doc_date }, (await load('inspection', (r) => r.item_id === item && r.source_no === no)).slice(0, 1).map((r) => ({ ...r, qty, bad_qty, defect_type_id: defect })));
	const state = async () => [await stockOf(item, w2), await stockOf(item, w2, 'hold'), await stockOf(item, w2, 'bad')];

	it('검사 중인 재고가 있어도 마감하고, 월말 수량을 저장한다', async () => {
		item = await makeItem('CLOSE', { inspect_ship: true });
		await doc('stock_adjust', { doc_date: '2027-01-03', warehouse_id: w2 }, [{ item_id: item, qty: '20', reason: '시험' }]);
		const [a, b, done] = [await ship(), await ship(), await ship()];
		await inspect(done.no, '5', '0', '2027-01-15');
		await confirm(done.id);
		const closing = await closeStock(actor, { month: '2027-01' });
		const sums = async (from: string) =>
			[...(await db().execute(sql.raw(`select item_id, warehouse_id, state, lot_id, sum(qty)::float as qty from ${from} group by 1, 2, 3, 4 having sum(qty) <> 0 order by 1, 2, 3, 4`)))];
		expect(await sums(`stock_closing_lines where closing_id = ${closing}`)).toEqual(await sums(`stock_ledger where date < '2027-02-01'`));
		expect((await listMonthEnd(db(), closing)).filter((r) => r.item_code === 'CLOSE')).toMatchObject([{ state: 'hold', qty: '10' }, { state: 'ok', qty: '5' }]);

		// 마감한 뒤 검사하고 확정하면 출고일이 마감하지 않은 날로 바뀐다.
		await refuses(inspect(a.no, '4', '1', '2027-01-20'), /마감/);
		await inspect(a.no, '4', '1', '2027-02-03');
		expect(await confirm(a.id)).toMatch(/2027-02-03/);
		expect((await read('shipment', a.id)).head.doc_date).toBe('2027-02-03');
		expect(await state()).toEqual([5, 5, 1]);
		// 취소하면 합격품만 돌아온다. 검사 중인 출고도 취소할 수 있다.
		await cancel(a.id);
		await cancel(b.id);
		expect(await state()).toEqual([14, 0, 1]);
		// 마감하기 전에 나간 출고는 취소할 수 없다.
		await refuses(cancel(done.id), /마감/);

		// 마감한 달의 수량은 그대로다.
		expect(await sums(`stock_closing_lines where closing_id = ${closing}`)).toEqual(await sums(`stock_ledger where date < '2027-02-01'`));
		const [row] = await listStockClosings(db());
		await reopenStock(actor, { id: row.id, version: row.version });
		expect(await listMonthEnd(db(), closing)).toEqual([]);
		await cancel(done.id);
		expect(await state()).toEqual([19, 0, 1]);
		await ledgerMatchesStock();
	});
});

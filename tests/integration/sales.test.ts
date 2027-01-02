import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db/index.ts';
import { listCandidates, saveClosing, listClosings } from '../../src/lib/server/docs/closing.ts';
import { listItems, saveItem } from '../../src/lib/server/master/items.ts';
import { MODULES } from '../../src/lib/screens.ts';
import { combine } from '../../src/lib/server/permissions.ts';
import { homeCounts } from '../../src/lib/server/queries/home.ts';
import { closeStock } from '../../src/lib/server/stock/closing.ts';
import { traceLot } from '../../src/lib/server/stock/trace.ts';
import { actor, cancel, confirm, doc, id, ledgerMatchesStock, load, makeItem, outside, read, sources, start, stockOf } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, w2: number, shop: number, desk: number, defect: number;
beforeAll(async () => {
	await start();
	[w1, w2, shop, desk, defect] = await Promise.all(['WH-01', 'WH-02', 'C-001', 'DK-100', 'D01'].map(id));
});
afterAll(ledgerMatchesStock);

const order = (item_id: number, qty: string, more = {}) =>
	doc('sales_order', { doc_date: '2027-01-02', partner_id: shop }, [{ item_id, qty, due_date: '2027-01-20', ...more }]);
const ship = async (no: string, qty: string, more = {}) =>
	doc('shipment', { doc_date: '2027-01-15', partner_id: shop, warehouse_id: w2 }, await load('shipment', (r) => r.source_no === no, { qty, ...more }));
const make = (item_id: number, qty: string, more = {}) =>
	doc('stock_adjust', { doc_date: '2027-01-03', warehouse_id: w2 }, [{ item_id, qty, reason: '시험', ...more }]);

describe('출고', () => {
	it('나누어 출고하고, 불러온 반품은 나중에 쓴 로트부터 되돌린다', async () => {
		const item = await makeItem('SALE');
		await make(item, '5');
		await make(item, '5');
		const or = await order(item, '9', { price: '1000' });
		const sh = await ship(or.no, '7');
		expect([await stockOf(item, w2, 'ok', '270103-001'), await stockOf(item, w2, 'ok', '270103-002')]).toEqual([0, 3]);
		await refuses(ship(or.no, '3'), /1 EA 많습니다/);
		const back = await doc('sales_return', { doc_date: '2027-01-16', partner_id: shop, warehouse_id: w2 }, await load('sales_return', (r) => r.source_no === sh.no, { qty: '3' }));
		expect([await stockOf(item, w2, 'bad', '270103-002'), await stockOf(item, w2, 'bad', '270103-001')]).toEqual([2, 1]);
		expect((await read('sales_order', or.id)).lines[0].left_qty).toBe('2');
		await cancel(back.id);
		await cancel(sh.id);
		expect(await stockOf(item, w2)).toBe(10);
	});
	it('로트 없이 출고한 것은 로트번호를 넣어야 반품한다', async () => {
		const item = await makeItem('NOSTOCK', { allow_negative: true });
		const or = await order(item, '2', { price: '1000' });
		const sh = await ship(or.no, '2');
		const back = async (more = {}) =>
			doc('sales_return', { doc_date: '2027-01-16', partner_id: shop, warehouse_id: w2 }, await load('sales_return', (r) => r.source_no === sh.no, { qty: '1', ...more }));
		await refuses(back(), /로트번호를 입력/);
		await back({ lot_no: 'R-1' });
		expect(await stockOf(item, w2, 'bad', 'R-1')).toBe(1);
	});
});

describe('출하검사', () => {
	let item: number, or: { id: number; no: string };
	beforeAll(async () => {
		item = await makeItem('CHECK', { inspect_ship: true });
		await make(item, '6');
		await make(item, '6');
		or = await order(item, '10', { price: '1000' });
	});
	const state = async () => [await stockOf(item, w2), await stockOf(item, w2, 'hold'), await stockOf(item, w2, 'bad')];
	const inspect = async (rows: [string, string][]) => {
		const waiting = await load('inspection', (r) => r.item_id === item);
		return doc('inspection', { doc_date: '2027-01-15' }, waiting.slice(0, rows.length).map((w, i) => ({ ...w, qty: rows[i][0], bad_qty: rows[i][1], defect_type_id: defect })));
	};

	it('합격한 수량만 출고하고 나머지는 수주 잔량에 남는다', async () => {
		const sh = await ship(or.no, '10');
		expect(sh.note).toMatch(/출하검사를 기다립니다/);
		expect(await state()).toEqual([2, 10, 0]);
		await expect(ship(or.no, '1')).rejects.toThrow(); // 불러올 잔량이 없다.
		await refuses(closeStock(actor, { month: '2027-01' }), /막는/);
		await refuses(confirm(sh.id), /마치지 않은/);
		const check = await inspect([['5', '1'], ['4', '0']]);
		// 합격하면 바로 가용이지만 이 출고의 몫이라 다른 전표는 쓰지 못한다.
		expect(await state()).toEqual([11, 0, 1]);
		const move = async (qty: string) =>
			doc('stock_move', { doc_date: '2027-01-15', warehouse_id: w2, to_warehouse_id: w1 }, [{ item_id: item, qty }]);
		await refuses(move('3'), /출하검사에 합격해 출고를 기다리는 9은 다른 전표에 쓸 수 없습니다/);
		const free = (await sources('stock_move', { warehouse_id: w2 })).filter((r) => r.item_id === item && r.stock_state === 'ok');
		expect(free.reduce((sum, r) => sum + Number(r.qty), 0)).toBe(2);
		expect(await confirm(sh.id)).toMatch(/CHECK 9 EA/);
		expect(await state()).toEqual([2, 0, 1]);
		expect((await read('shipment', sh.id)).lines[0]).toMatchObject({ qty: '9', request_qty: '10', amount: '9000' });
		expect((await read('sales_order', or.id)).lines[0].left_qty).toBe('1');
		await refuses(cancel(check.id), /검사중인 출고가 아니/);
		// 취소하면 합격품만 가용으로 돌아온다.
		await cancel(sh.id);
		expect(await state()).toEqual([11, 0, 1]);
	});
	it('검사중인 출고를 취소해도 불합격품은 불량에 남는다', async () => {
		const sh = await ship(or.no, '4');
		const check = await inspect([['3', '1']]);
		await cancel(check.id);
		expect(await state()).toEqual([7, 4, 1]);
		await inspect([['3', '1']]);
		await cancel(sh.id);
		expect(await state()).toEqual([10, 0, 2]);
		expect(await load('inspection', (r) => r.item_id === item).catch(() => [])).toEqual([]);
	});
	it('수불은 검사확정일에 쌓이고, 출고일은 마지막 검사확정일로 바뀐다', async () => {
		const item = await makeItem('DATES', { inspect_ship: true });
		await make(item, '10');
		const or = await order(item, '10', { price: '1000' });
		const request = () => ship(or.no, '10');
		const check = async (doc_date: string, qty: string, bad_qty: string) =>
			doc('inspection', { doc_date }, await load('inspection', (r) => r.item_id === item, { qty, bad_qty, defect_type_id: defect }));
		const ledger = async () =>
			[...(await db().execute(sql`select date::text as date, state, sum(qty)::float as qty from stock_ledger where item_id = ${item} and state <> 'wait' group by 1, 2 having sum(qty) <> 0 order by 1, 2`))];

		const first = await request();
		expect((await load('inspection', (r) => r.item_id === item))[0].doc_date).toBe('2027-01-15');
		await refuses(check('2027-01-14', '4', '0'), /검사요청일\(2027-01-15\)보다 빠른/);
		await check('2027-01-17', '4', '1');
		const last = await check('2027-01-20', '5', '0');
		expect(await ledger()).toMatchObject([
			{ date: '2027-01-03', state: 'ok', qty: 10 },
			{ date: '2027-01-15', state: 'hold', qty: 10 }, { date: '2027-01-15', state: 'ok', qty: -10 },
			{ date: '2027-01-17', state: 'bad', qty: 1 }, { date: '2027-01-17', state: 'hold', qty: -5 }, { date: '2027-01-17', state: 'ok', qty: 4 },
			{ date: '2027-01-20', state: 'hold', qty: -5 }, { date: '2027-01-20', state: 'ok', qty: 5 }
		]);
		expect(await confirm(first.id)).toMatch(/출고일을 2027-01-20로/);
		const { head } = await read('shipment', first.id);
		expect(head).toMatchObject({ doc_date: '2027-01-20', request_date: '2027-01-15' });
		expect((await read('inspection', last.id)).lines[0].request_date).toBe('2027-01-15');

		// 취소하면 검사한 날마다 되돌려, 불합격품만 그날부터 불량에 남는다.
		await cancel(first.id);
		expect(await ledger()).toMatchObject([
			{ date: '2027-01-03', state: 'ok', qty: 10 }, { date: '2027-01-17', state: 'bad', qty: 1 }, { date: '2027-01-17', state: 'ok', qty: -1 }
		]);
	});
	it('합격이 없어도 확정하고, 반품은 출고한 수량까지만 된다', async () => {
		const sh = await ship(or.no, '2');
		await inspect([['0', '2']]);
		await confirm(sh.id);
		expect((await read('shipment', sh.id)).lines[0]).toMatchObject({ qty: '0', request_qty: '2', amount: '0' });
		expect((await listCandidates(db(), 'sales', shop, '2027-01-01')).map((l) => l.no)).not.toContain(sh.no);
		const ok = await ship(or.no, '5');
		await doc('inspection', { doc_date: '2027-01-15' }, await load('inspection', (r) => r.item_id === item));
		await confirm(ok.id);
		await doc('sales_return', { doc_date: '2027-01-16', partner_id: shop, warehouse_id: w2 }, await load('sales_return', (r) => r.source_no === ok.no));
		expect(await state()).toEqual([3, 0, 9]);
	});
});

it('수주 1건을 발주, 외주, 생산, 출고, 매출까지 처리하고 로트를 거슬러 찾는다', async () => {
	// 검사를 모두 켜지 않고 흐름만 본다.
	for (const i of await listItems(db())) if (i.inspect_in || i.inspect_final) await saveItem(actor, { ...i, inspect_in: false, inspect_final: false });
	const or = await order(desk, '10');
	for (const [partner, codes] of [['S-001', ['RM-201', 'RM-202', 'RM-203']], ['S-002', ['RM-204', 'RM-205', 'RM-206']]] as const) {
		const partner_id = await id(partner);
		const po = await doc('purchase_order', { doc_date: '2027-01-03', partner_id }, await Promise.all(codes.map(async (c) => ({ item_id: await id(c), qty: '200' }))));
		await doc('receipt', { doc_date: '2027-01-05', partner_id, warehouse_id: w1 }, await load('receipt', (r) => r.source_no === po.no));
	}
	const welder = await id('O-001');
	const so = await doc('subcontract_order', { doc_date: '2027-01-05', partner_id: welder }, [{ item_id: await id('SA-120'), qty: '10' }]);
	const sub = { partner_id: welder, warehouse_id: w1 };
	await doc('supply_issue', { doc_date: '2027-01-06', ...sub }, await load('supply_issue', (r) => r.source_no === so.no));
	await doc('subcontract_receipt', { doc_date: '2027-01-08', ...sub }, await load('subcontract_receipt', (r) => r.source_no === so.no));
	expect(await stockOf(await id('RM-204'), await outside('O-001'))).toBe(0);
	for (const [code, qty, to, date] of [['SA-110', '10', w1, '2027-01-09'], ['SA-130', '20', w1, '2027-01-10'], ['DK-100', '10', w2, '2027-01-12']] as const) {
		const mo = await doc('production_order', { doc_date: '2027-01-09', warehouse_id: w1, to_warehouse_id: to }, [{ item_id: await id(code), qty }]);
		for (;;) {
			const steps = await load('production_result', (r) => r.source_no === mo.no).catch(() => []);
			if (!steps.length) break;
			await doc('production_result', { doc_date: date }, steps.slice(0, 1));
		}
	}
	const sh = await ship(or.no, '10');
	const [lot] = (await db().execute(sql`select lot_id::int as id from stock_ledger where doc_id = ${sh.id}`)) as unknown as { id: number }[];
	const rows = await traceLot(db(), lot.id);
	expect([...new Set(rows.filter((r) => r.kind === 'material').map((r) => r.item_code))].sort()).toEqual(['RM-201', 'RM-202', 'RM-203', 'RM-204', 'RM-205', 'RM-206', 'SA-110', 'SA-120', 'SA-130']);
	expect(rows.filter((r) => r.direction === 'forward')).toMatchObject([{ kind: 'shipment', no: sh.no, partner_name: '연습 가구점', qty: '10' }]);
	const pipe = rows.find((r) => r.item_code === 'RM-204' && r.kind === 'material')!;
	expect((await traceLot(db(), pipe.lot_id!)).map((r) => [r.direction, r.level, r.kind, r.item_code])).toEqual([
		['back', 1, 'receipt', 'RM-204'],
		['forward', 1, 'product', 'SA-120'],
		['forward', 2, 'product', 'DK-100'],
		['forward', 3, 'shipment', 'DK-100']
	]);

	const all = await listCandidates(db(), 'sales', shop, '2027-01-01');
	await saveClosing(actor, 'sales', { partner_id: shop, month: '2027-01', lines: all.filter((l) => l.no === sh.no).map((l) => l.id) });
	expect((await listClosings(db(), 'sales'))[0].amount).toBe('1800000');
	await refuses(cancel(sh.id), /마감을 먼저/);
	expect((await homeCounts(db(), combine(MODULES.map((m) => ({ module: m.id, grade: 'admin', screens: {} }))))).map((c) => c.label)).toHaveLength(9);
});

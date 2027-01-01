import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db/index.ts';
import { saveItem, listItems } from '../../src/lib/server/master/items.ts';
import { closeStock, listProblems, listStockClosings, reopenStock } from '../../src/lib/server/stock/closing.ts';
import { listLedger, listLots, listOnHand } from '../../src/lib/server/stock/queries.ts';
import { removeDoc } from '../../src/lib/server/docs/core.ts';
import { actor, cancel, doc, id, ledgerMatchesStock, load, makeItem, sources, start, stockOf, who } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, w2: number, supplier: number, glue: number;
beforeAll(async () => {
	await start();
	[w1, w2, supplier, glue] = [await id('WH-01'), await id('WH-02'), await id('S-001'), await id('SM-302')];
});
afterAll(ledgerMatchesStock);

const adjust = (item_id: number, doc_date: string, qty: string, more = {}, warehouse_id = w1) =>
	doc('stock_adjust', { doc_date, warehouse_id }, [{ item_id, qty, reason: '시험', ...more }]);
const move = (item_id: number, doc_date: string, qty: string, more = {}) =>
	doc('stock_move', { doc_date, warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id, qty, ...more }]);
/** 발주 없이 재고를 늘리고 줄이는 전표로 쓴다. */
const buy = async (item_id: number, doc_date: string, qty: string, more = {}) => {
	await doc('purchase_order', { doc_date, partner_id: supplier }, [{ item_id, qty, price: '100' }]);
	const lines = await load('receipt', (r) => r.item_id === item_id && r.doc_date === doc_date, { qty, ...more });
	return doc('receipt', { doc_date, partner_id: supplier, warehouse_id: w1 }, [lines.at(-1)!]);
};
/** 미지정 차감을 만든다: 불량 처리나 이동이 아닌 가용 차감은 매입 반품이 아닌 유상 사급출고로 한다. */
const use = (item_id: number, doc_date: string, qty: string, more = {}) =>
	id('O-001').then(async (partner_id) => {
		const { addPrice } = await import('../../src/lib/server/master/prices.ts');
		await addPrice(actor, { partner_id, item_id, unit: 'EA', direction: 'sale', start_date: '2026-01-01', price: '10' }).catch(() => {});
		return doc('supply_issue', { doc_date, partner_id, warehouse_id: w1 }, [{ item_id, qty, supply: 'paid', ...more }]);
	});

describe('조정과 이동', () => {
	it('차이만큼 수불을 쌓고, 취소하면 되돌린다', async () => {
		const a = await adjust(glue, '2027-01-02', '10');
		expect(await stockOf(glue, w1)).toBe(10);
		const b = await adjust(glue, '2027-01-03', '7.5');
		expect(await stockOf(glue, w1)).toBe(7.5);
		await cancel(b.id);
		expect(await stockOf(glue, w1)).toBe(10);
		await refuses(cancel(b.id), /확정한 전표만/);
		await refuses(removeDoc(who, 'stock_adjust', a.id, undefined), /지울 수 없습니다/);
	});
	it('사유가 없으면 저장하지 않는다', () => refuses(adjust(glue, '2027-01-02', '1', { reason: '' }), /사유/));
	it('마이너스를 허용하면 모자라도 이동하고, 아니면 막는다', async () => {
		await move(glue, '2027-01-04', '12');
		expect([await stockOf(glue, w1), await stockOf(glue, w2)]).toEqual([-2, 12]);
		const item = await makeItem('NOLOT', { lot_mode: 'none' });
		await adjust(item, '2027-01-02', '5');
		await refuses(move(item, '2027-01-04', '6'), /NOLOT.*원자재 창고.*1 EA 모자랍니다/);
		expect(await stockOf(item, w1)).toBe(5);
	});
	it('지난 날짜로 줄이면 뒤 날짜까지 검사한다', async () => {
		const item = await makeItem('PAST', { lot_mode: 'none' });
		await adjust(item, '2027-01-02', '5');
		await move(item, '2027-01-10', '4');
		await refuses(move(item, '2027-01-05', '2'), /2027-01-10에 1 EA/);
		// 조정한 날보다 앞선 날짜로 바꾸면 알린다.
		expect((await doc('stock_move', { doc_date: '2026-12-01', warehouse_id: w2, to_warehouse_id: w1 }, [{ item_id: glue, qty: '1' }])).note).toMatch(/SM-302.*조정했습니다/);
	});
});

describe('로트', () => {
	it('번호를 차례로 만들고 먼저 만든 로트부터 쓴다', async () => {
		const item = await makeItem('FIFO');
		await adjust(item, '2027-01-02', '5');
		await adjust(item, '2027-01-02', '5');
		await adjust(item, '2027-01-01', '5');
		await move(item, '2027-01-05', '12');
		expect(await stockOf(item, w1, 'ok', '270101-001')).toBe(0);
		expect(await stockOf(item, w1, 'ok', '270102-002')).toBe(3);
		expect(await stockOf(item, w2, 'ok', '270102-001')).toBe(5);
		await refuses(move(item, '2027-01-05', '4'), /로트가 1 EA 모자랍니다/);
		await refuses(doc('stock_move', { doc_date: '2027-01-05', warehouse_id: w2, to_warehouse_id: w2 }, [{ item_id: item, qty: '1' }]), /같습니다/);
	});
	it('유효기한이 지난 로트는 직접 골라야 쓴다', async () => {
		const item = await makeItem('SHELF', { shelf_days: '10' });
		await adjust(item, '2027-01-01', '5');
		await refuses(move(item, '2027-01-12', '1'), /유효기한이 지난/);
		await move(item, '2027-01-11', '1');
		await move(item, '2027-01-12', '1', { lot_no: '270101-001' });
		expect((await listLots(db(), '2027-01-12')).find((r) => r.item_code === 'SHELF')).toMatchObject({ expiry: '2027-01-11', alert: 'expired' });
	});
	it('수동 로트는 번호를 요구한다', async () => {
		const item = await makeItem('MANUAL', { lot_mode: 'manual' });
		await refuses(adjust(item, '2027-01-02', '5'), /로트번호를 입력/);
		await adjust(item, '2027-01-02', '5', { lot_no: 'M-1' });
		expect(await stockOf(item, w1, 'ok', 'M-1')).toBe(5);
	});
	it('3개 남은 로트에서 5개를 쓰고 20개를 입고하면 18개가 남는다', async () => {
		const item = await makeItem('SHORT', { allow_negative: true });
		await adjust(item, '2027-01-02', '3');
		const out = await use(item, '2027-01-05', '5');
		expect(await stockOf(item, w1, 'ok', '')).toBe(-2);
		const into = await buy(item, '2027-01-07', '20');
		expect(await stockOf(item, w1)).toBe(18);
		expect(await stockOf(item, w1, 'ok', '')).toBe(0);
		expect(await stockOf(item, w1, 'ok', '270107-001')).toBe(18);
		// 상계는 차감한 전표에 붙고, 입고를 취소하면 다시 미지정이 된다.
		const offset = (await listLedger(db(), '2027-01-07', '2027-01-07')).filter((r) => r.item_code === 'SHORT' && r.note === 'offset');
		expect(offset.map((r) => r.no)).toEqual([out.no, out.no]);
		await cancel(into.id);
		expect([await stockOf(item, w1, 'ok', ''), await stockOf(item, w1)]).toEqual([-2, -2]);
		// 지난 날짜로 들어오면 그 날짜의 로트로 다시 메운다.
		await buy(item, '2027-01-04', '1');
		await buy(item, '2027-01-09', '9');
		expect(await stockOf(item, w1, 'ok', '270104-001')).toBe(0);
		expect(await stockOf(item, w1, 'ok', '270109-001')).toBe(8);
		await cancel(out.id);
		expect(await stockOf(item, w1)).toBe(13);
		expect(await stockOf(item, w1, 'ok', '')).toBe(0);
	});
	it('직접 쓴 로트의 입고는 취소할 수 없다', async () => {
		const item = await makeItem('USED', { allow_negative: true });
		const into = await buy(item, '2027-01-03', '10');
		await move(item, '2027-01-04', '4');
		await refuses(cancel(into.id), /로트 270103-001.*4 EA 모자랍니다/);
	});
	it('미지정 수량을 0으로 조정하면 나중에 들어온 로트가 또 메우지 않는다', async () => {
		const item = await makeItem('NULLFIX', { allow_negative: true });
		const out = await use(item, '2027-01-05', '2');
		await refuses(adjust(item, '2027-01-06', '1', { lot_no: '미지정' }), /0으로만/);
		const fix = await adjust(item, '2027-01-06', '0', { lot_no: '미지정' });
		expect(await stockOf(item, w1)).toBe(0);
		await buy(item, '2027-01-07', '20');
		expect(await stockOf(item, w1)).toBe(20);
		await refuses(cancel(out.id), new RegExp(fix.no));
	});
	it('동시에 같은 재고를 쓰면 하나만 된다', async () => {
		const item = await makeItem('RACE');
		await adjust(item, '2027-01-02', '5');
		const done = await Promise.allSettled([move(item, '2027-01-05', '4'), move(item, '2027-01-05', '4')]);
		expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
		expect(await stockOf(item, w1)).toBe(1);
	});
});

it('실사는 창고 재고를 불러와 맞춘다', async () => {
	await refuses(sources('stock_count'), /창고를 먼저/);
	const rows = (await sources('stock_count', { warehouse_id: w2, date: '2027-01-31' })).map((r) => (r.item_code === 'FIFO' && r.lot_no === '270101-001' ? { ...r, qty: '4' } : r));
	expect(rows.length).toBeGreaterThan(3);
	await doc('stock_count', { doc_date: '2027-01-31', warehouse_id: w2 }, rows);
	expect(await stockOf(await id('FIFO'), w2, 'ok', '270101-001')).toBe(4);
	expect((await listOnHand(db())).find((r) => r.item_code === 'FIFO' && r.warehouse_name === '제품 창고')).toMatchObject({ ok: '11', alert: 'ok' });
});

it('품목 설정은 재고가 있으면 바꿀 수 없다', async () => {
	const item = (await listItems(db())).find((i) => i.code === 'SHORT')!;
	await refuses(saveItem(actor, { ...item, lot_mode: 'none' }), /로트 사용 여부/);
	await refuses(saveItem(actor, { ...item, unit: 'KG' }), /재고 단위/);
	const minus = (await listItems(db())).find((i) => i.code === 'SM-302')!;
	await refuses(saveItem(actor, { ...minus, allow_negative: false }), /마이너스라/);
});

it('마이너스가 없어야 마감하고, 마감한 달은 바꿀 수 없다', async () => {
	// 이 시험에서는 2026년 12월까지 재고가 없으므로 창고이동 1건만 걸린다.
	expect((await listProblems(db(), '2026-12-01')).map((p) => p.kind)).toEqual(['negative']);
	await refuses(closeStock(actor, { month: '2026-12' }), /1건/);
	await refuses(closeStock(actor, { month: '2090-01' }), /시작하지 않은/);
	await closeStock(actor, { month: '2026-11' });
	await refuses(closeStock(actor, { month: '2027-01' }), /2026-12을 먼저/);
	await refuses(adjust(glue, '2026-11-30', '5'), /2026-11은 월 재고 마감/);
	const [row] = await listStockClosings(db());
	await reopenStock(actor, row);
	await adjust(glue, '2026-11-30', '5');
});

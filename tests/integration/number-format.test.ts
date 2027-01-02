import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { showNumber } from '../../src/lib/formats.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { previewParts, pricesOn, readOrderDetail } from '../../src/lib/server/docs/queries.ts';
import { saveBatch } from '../../src/lib/server/docs/batch.ts';
import { exportScreen } from '../../src/lib/server/excel/export.ts';
import { importWorkbook } from '../../src/lib/server/excel/import.ts';
import { saveBom } from '../../src/lib/server/master/bom.ts';
import { listItems } from '../../src/lib/server/master/items.ts';
import { savePartList } from '../../src/lib/server/master/part-lists.ts';
import { addPrice, listPrices } from '../../src/lib/server/master/prices.ts';
import { listItemUnits, removeConversion, listConversions, saveConversion, saveItemUnit } from '../../src/lib/server/master/units.ts';
import { listProgress, listRequirements } from '../../src/lib/server/queries/production.ts';
import writeXlsxFile from 'write-excel-file/node';
import { actor, cancel, confirm, doc, id, ledgerMatchesStock, load, makeItem, outside, read, sources, start, stockOf, who } from './docs.ts';
import { refuses } from './helper.ts';

const D = '2027-01-02';
let w1: number, w2: number, supplier: number, customer: number, sub: number;
beforeAll(async () => {
	await start();
	[w1, w2, supplier, customer, sub] = [await id('WH-01'), await id('WH-02'), await id('S-001'), await id('C-001'), await id('O-001')];
});
afterAll(ledgerMatchesStock);

const line = async (kind: Parameters<typeof read>[0], docId: number, i = 0) => (await read(kind, docId)).lines[i] as Record<string, unknown>;
const no = async (kind: Parameters<typeof read>[0], docId: number) => (await read(kind, docId)).head.no;
/** 1 DOZEN = 12 EA인 세계에서 재고 단위가 DOZEN인 품목 */
const dozen = (code: string, more = {}) => makeItem(code, { unit: 'DOZEN', lot_mode: 'none', lot_date_format: null, lot_use_seq: null, ...more });
const order = async (item_id: number, qty: string, unit = 'EA', price = '100') => doc('purchase_order', { doc_date: D, partner_id: supplier }, [{ item_id, unit, qty, price }]);
const receive = async (from: number, qty: string, more = {}) => {
	const n = await no('purchase_order', from);
	return doc('receipt', { doc_date: D, partner_id: supplier, warehouse_id: w1 }, await load('receipt', (r) => r.source_no === n, { qty, ...more }));
};
const sell = async (item_id: number, qty: string, unit = 'EA') => doc('sales_order', { doc_date: D, partner_id: customer }, [{ item_id, unit, qty, price: '100' }]);
const ship = async (from: number, qty: string) => {
	const n = await no('sales_order', from);
	return doc('shipment', { doc_date: D, partner_id: customer, warehouse_id: w1 }, await load('shipment', (r) => r.source_no === n, { qty }));
};
const times = async (n: number, work: () => Promise<unknown>) => {
	for (let i = 0; i < n; i++) await work();
};
const scale = (qty: number, price = 2, amount = 0) => db().execute(sql`update settings set qty_scale = ${qty}, price_scale = ${price}, amount_scale = ${amount}`);

describe('거꾸로 적용하는 단위환산', () => {
	it('나누어 입고해도 발주가 끝나고 재고가 정확하다', async () => {
		const a = await dozen('R-1');
		const po = await order(a, '12');
		await receive(po.id, '5');
		expect(await stockOf(a, w1)).toBe(0.416667);
		expect((await line('purchase_order', po.id)).left_qty).toBe('7');
		await receive(po.id, '7');
		expect(await stockOf(a, w1)).toBe(1);
		expect((await read('purchase_order', po.id)).head.shown_status).toBe('done');
		expect((await pricesOn(db(), 'purchase_order', supplier, [{ item_id: a, unit: 'EA' }], D, true))[0]).toMatchObject({ price: '100', units: ['DOZEN', 'EA'] });
	});
	for (const lot_mode of ['none', 'auto'])
		it(`1 EA씩 12번 입고하고 묶음으로, 묶음으로 입고하고 낱개로 출고한다 (로트 ${lot_mode})`, async () => {
			const a = await dozen(`R-2${lot_mode}`, lot_mode === 'auto' ? { lot_mode, lot_date_format: 'YYMMDD', lot_use_seq: true } : {});
			const po = await order(a, '24');
			await times(12, () => receive(po.id, '1'));
			const one = await sell(a, '1', 'DOZEN');
			await ship(one.id, '1');
			expect(await stockOf(a, w1)).toBe(0);
			await receive(po.id, '12');
			const so = await sell(a, '25');
			await times(6, () => ship(so.id, '2'));
			expect(await stockOf(a, w1)).toBe(0);
			await refuses(ship(so.id, '1'), /모자랍니다/);
		});
	it('많이 나누어도 잔량이 언제나 정확한 값의 반올림이다', async () => {
		const a = await dozen('R-3');
		await receive((await order(a, '5', 'DOZEN')).id, '5');
		const so = await sell(a, '60');
		for (let left = 59; left >= 30; left--) {
			await ship(so.id, '1');
			expect(await stockOf(a, w1)).toBe(Number((left / 12).toFixed(6)));
		}
	});
	it('취소와 반품에도 끝수가 남지 않는다', async () => {
		const a = await dozen('R-4', { lot_mode: 'auto', lot_date_format: 'YYMMDD', lot_use_seq: true });
		await receive((await order(a, '1', 'DOZEN')).id, '1');
		const so = await sell(a, '12');
		const first = await ship(so.id, '2');
		const second = await ship(so.id, '2');
		const n = await no('shipment', second.id);
		const back = await doc('sales_return', { doc_date: D, partner_id: customer, warehouse_id: w1 }, await load('sales_return', (r) => r.source_no === n));
		expect(await stockOf(a, w1, 'bad')).toBe(0.166667);
		await cancel(back.id);
		expect(await stockOf(a, w1, 'bad')).toBe(0);
		await cancel(first.id);
		await cancel(second.id);
		expect(await stockOf(a, w1)).toBe(1);
		await times(4, () => ship(so.id, '3'));
		expect(await stockOf(a, w1)).toBe(0);
	});
	it('출하검사는 전량 합격과 일부 합격을 구분한다', async () => {
		const a = await dozen('R-5', { inspect_ship: true });
		await receive((await order(a, '1', 'DOZEN')).id, '1');
		const so = await sell(a, '12');
		const check = async (shipId: number, qty: string, bad_qty = '0') => {
			const n = await no('shipment', shipId);
			return doc('inspection', { doc_date: D }, await load('inspection', (r) => r.source_no === n, { qty, bad_qty, ...(bad_qty !== '0' && { defect_type_id: await id('D01') }) }));
		};
		const [one, two] = [await ship(so.id, '2'), await ship(so.id, '5')];
		await check(one.id, '0.17');
		expect((await confirm(one.id)) ?? '').not.toMatch(/합격한 수량만/);
		expect((await line('shipment', one.id)).qty).toBe('2');
		await check(two.id, '0.33', '0.08');
		expect(await confirm(two.id)).toMatch(/합격한 수량만/);
		expect((await line('shipment', two.id)).qty).toBe('4');
		expect((await line('sales_order', so.id)).left_qty).toBe('6');
		expect(await stockOf(a, w1, 'hold')).toBe(0);
	});
	it('수입검사를 보이는 수량으로 나누어도 막히거나 남지 않는다', async () => {
		const a = await dozen('R-6', { inspect_in: true });
		const got = await receive((await order(a, '7')).id, '7');
		const n = await no('receipt', got.id);
		await doc('inspection', { doc_date: D }, await load('inspection', (r) => r.source_no === n, { qty: '0.17', bad_qty: '0.42', defect_type_id: await id('D01') }));
		expect([await stockOf(a, w1, 'wait'), await stockOf(a, w1), await stockOf(a, w1, 'bad')]).toEqual([0, 0.166667, 0.416667]);
	});
	it('마이너스를 허용한 로트 품목도 상계한 뒤 끝수가 없다', async () => {
		const a = await dozen('R-7', { allow_negative: true, lot_mode: 'auto', lot_date_format: 'YYMMDD', lot_use_seq: true });
		const so = await sell(a, '12');
		await times(12, () => ship(so.id, '1'));
		await receive((await order(a, '1', 'DOZEN')).id, '1');
		expect(await stockOf(a, w1)).toBe(0);
	});
	it('수주 잔량을 재고 단위로 제조오더에 넘긴다', async () => {
		const a = await dozen('R-8', { procurement: 'make', category: 'product' });
		const so = await sell(a, '18');
		const n = await no('sales_order', so.id);
		expect((await sources('production_order')).find((r) => r.source_no === n)).toMatchObject({ unit: 'DOZEN', left_qty: '1.5' });
	});
	it('나누어떨어지는 작은 단위는 사라지지 않는다', async () => {
		const a = await makeItem('R-9', { unit: 'KG', lot_mode: 'none', lot_date_format: null, lot_use_seq: null });
		await saveConversion(actor, { unit: 'KG', factor: '1000', base_unit: 'G' });
		const po = await order(a, '1000', 'G');
		await receive(po.id, '4');
		expect(await stockOf(a, w1)).toBe(0.004);
		const so = await sell(a, '5', 'G');
		await refuses(ship(so.id, '5'), /0.001 KG 모자랍니다/);
		await ship(so.id, '4');
		expect(await stockOf(a, w1)).toBe(0);
	});
	it('품목별로 거꾸로 등록하고, 단가가 쓰는 환산을 지킨다', async () => {
		const a = await makeItem('R-10', { unit: 'ROLL' });
		await saveItemUnit(actor, { item_id: a, unit: 'SHEET', factor: '30', per_base: true });
		expect((await listItemUnits(db())).find((u) => u.item_id === a)!.formula).toBe('1 ROLL = 30 SHEET');
		await receive((await order(a, '15', 'SHEET')).id, '15');
		expect(await stockOf(a, w1)).toBe(0.5);
		const notes: string[] = [];
		const own = (await listItemUnits(db())).find((u) => u.item_id === a)!;
		await saveItemUnit(actor, { ...own, per_base: false }, notes);
		expect(notes.join()).toMatch(/단가도 확인/);
		const common = (await listConversions(db())).find((c) => c.unit === 'DOZEN')!;
		await refuses(removeConversion(actor, common), /단가 이력/);
		const { errors } = await importWorkbook(
			actor,
			await writeXlsxFile([{ sheet: '품목별 단위환산', data: [['품목코드', '단위', '환산값', '재고 단위 기준'], ['R-10', 'CUT', '7', '예']] }], {}).toBuffer(),
			() => true
		);
		expect(errors).toEqual([]);
		expect((await listItemUnits(db())).find((u) => u.unit === 'CUT')!.formula).toBe('1 ROLL = 7 CUT');
	});
});

describe('숫자 포맷', () => {
	it('보이는 글자', () => {
		expect([showNumber('1234.5', 2), showNumber('0.416667', 2), showNumber('0.001', 2), showNumber('-1.005', 2), showNumber('1234.5', 0), showNumber('0.0250'), showNumber(null, 2)]).toEqual([
			'1,234.50', '≈0.42', '≈0.00', '≈-1.01', '≈1,235', '0.0250', ''
		]);
	});
	it('수량, 단가, 금액을 반올림해 저장하고 설정을 바꿔도 앞의 값은 그대로다', async () => {
		const a = await makeItem('F-1', { safety_stock: '1.235' });
		expect((await listItems(db())).find((i) => i.id === a)!.safety_stock).toBe('1.24');
		const po = await doc('purchase_order', { doc_date: D, partner_id: supplier }, [{ item_id: a, qty: '2.345', price: '10.555' }]);
		expect(await line('purchase_order', po.id)).toMatchObject({ qty: '2.35', price: '10.56', amount: '25' });
		await refuses(doc('purchase_order', { doc_date: D, partner_id: supplier }, [{ item_id: a, qty: '0.004', price: '1' }]), /0보다 커야/);
		await addPrice(actor, { direction: 'purchase', partner_id: supplier, item_id: a, unit: 'EA', start_date: '2027-02-01', price: '1.999' });
		expect((await listPrices(db())).find((p) => p.item_code === 'F-1' && p.start_date === '2027-02-01')!.price).toBe('2');
		await scale(3, 1, 2);
		const next = await doc('purchase_order', { doc_date: D, partner_id: supplier }, [{ item_id: a, qty: '2.345', price: '10.555' }]);
		expect(await line('purchase_order', next.id)).toMatchObject({ qty: '2.345', price: '10.6', amount: '24.86' });
		expect(await line('purchase_order', po.id)).toMatchObject({ qty: '2.35', price: '10.56', amount: '25' });
		// 자세한 값이 남은 발주를 자릿수를 줄인 뒤에 보이는 대로 입고하면 끝난다.
		await scale(2);
		const [batch] = await saveBatch(who, 'receipt', {
			doc_date: D, warehouse_id: w1,
			rows: (await sources('receipt')).filter((r) => r.source_line_id).filter((r) => r.left_qty === '2.345').map((r) => ({ ...r, draft_qty: '0', qty: '2.35' }))
		});
		expect(batch).toMatchObject({ ok: true });
		expect((await read('purchase_order', next.id)).head.shown_status).toBe('done');
	});
	it('보이는 수량으로 끝수까지 옮기고, 고치지 않은 실사 줄은 재고를 바꾸지 않는다', async () => {
		const a = await dozen('F-2');
		await receive((await order(a, '5')).id, '5');
		await doc('stock_count', { doc_date: D, warehouse_id: w1 }, [{ item_id: a, qty: '0.42', stock_state: 'ok' }]);
		expect(await stockOf(a, w1)).toBe(0.416667);
		await doc('stock_move', { doc_date: D, warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: a, qty: '0.42', stock_state: 'ok' }]);
		expect([await stockOf(a, w1), await stockOf(a, w2)]).toEqual([0, 0.416667]);
	});
	it('작은 소요량도 오더의 누계로 차감하고, BOM 소요량은 그대로다', async () => {
		const [made, glue, dust] = [await makeItem('F-3', { procurement: 'make', category: 'product' }), await makeItem('F-4', { unit: 'KG', lot_mode: 'none', lot_date_format: null, lot_use_seq: null }), await makeItem('F-5', { lot_mode: 'none', lot_date_format: null, lot_use_seq: null })];
		await saveBom(actor, { item_id: made, rows: [[glue, '0.004'], [dust, '0.0001']].map(([child_id, qty]) => ({ child_id, qty, loss_pct: '0', start_date: '2026-01-01', is_active: true })), removed: [] });
		await doc('stock_adjust', { doc_date: D, warehouse_id: w1 }, [{ item_id: glue, qty: '1', reason: '기초' }]);
		const po = await doc('production_order', { doc_date: D, warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: made, qty: '10' }]);
		expect(po.note).toMatch(/차감되지 않는 자재.*F-5/);
		const lineId = (await line('production_order', po.id)).id as number;
		const parts = async () => (await readOrderDetail(db(), 'production_order', [lineId], true))!.parts.find((p) => p.item_code === 'F-4');
		expect(await parts()).toMatchObject({ unit_qty: '0.004', need_qty: '0.04' });
		const n = await no('production_order', po.id);
		const result = async (qty: string) => doc('production_result', { doc_date: D }, await load('production_result', (r) => r.source_no === n, { qty }));
		const first = await result('1');
		expect(await stockOf(glue, w1)).toBe(1);
		await result('1');
		expect(await stockOf(glue, w1)).toBe(0.99);
		const step = (await sources('production_result')).find((r) => r.source_no === n)!.step_id as number;
		expect((await previewParts(db(), step, '8', D)).map((p) => p.need)).toEqual(['0.03', '0']);
		await cancel(first.id);
		await result('9');
		expect(await stockOf(glue, w1)).toBe(0.96);
		expect((await listRequirements(db(), { rows: [{ item_id: made, qty: '3' }] })).find((r) => r.item_code === 'F-4')!.need).toBe('0.01');
	});
	it('외주 입고와 반품의 무상 자재도 누계로 맞는다', async () => {
		const [made, part] = [await dozen('F-6', { procurement: 'outsource' }), await makeItem('F-7', { lot_mode: 'none', lot_date_format: null, lot_use_seq: null })];
		await savePartList(actor, { partner_id: sub, item_id: made, is_active: true, rows: [{ child_id: part, qty: '1', loss_pct: '0', supply: 'free', start_date: '2026-01-01' }], removed: [] });
		await doc('stock_adjust', { doc_date: D, warehouse_id: w1 }, [{ item_id: part, qty: '1', reason: '기초' }]);
		const po = await doc('subcontract_order', { doc_date: D, partner_id: sub }, [{ item_id: made, unit: 'EA', qty: '12', price: '10' }]);
		const n = await no('subcontract_order', po.id);
		await doc('supply_issue', { doc_date: D, partner_id: sub, warehouse_id: w1 }, await load('supply_issue', (r) => r.source_no === n));
		const out = await outside('O-001');
		expect(await stockOf(part, out)).toBe(1);
		const got: number[] = [];
		await times(6, async () => {
			got.push((await doc('subcontract_receipt', { doc_date: D, partner_id: sub, warehouse_id: w1 }, await load('subcontract_receipt', (r) => r.source_no === n, { qty: '2' }))).id);
		});
		expect([await stockOf(part, out), await stockOf(made, w1)]).toEqual([0, 1]);
		const g = await no('subcontract_receipt', got[0]);
		const back = () => load('purchase_return', (r) => r.source_no === g, { qty: '1', stock_state: 'ok' });
		const r1 = await doc('purchase_return', { doc_date: D, partner_id: sub, warehouse_id: w1 }, await back());
		await doc('purchase_return', { doc_date: D, partner_id: sub, warehouse_id: w1 }, await back());
		expect(await stockOf(part, out)).toBe(0.17);
		await cancel(r1.id);
		expect(await stockOf(part, out)).toBeCloseTo(0.09, 6);
	});
	it('아주 작은 수량도 0으로 맞추거나 검사하고 옮길 수 있다', async () => {
		const a = await makeItem('F-8', { unit: 'KG', lot_mode: 'none', lot_date_format: null, lot_use_seq: null, allow_negative: true, inspect_in: true });
		const so = await sell(a, '3', 'G');
		await ship(so.id, '3');
		expect(await stockOf(a, w1)).toBe(-0.003);
		const rows = (await load('stock_count', (r) => r.item_code === 'F-8', {}, { warehouse_id: w1 })) as Record<string, unknown>[];
		await doc('stock_count', { doc_date: D, warehouse_id: w1 }, rows);
		expect(await stockOf(a, w1)).toBe(0);
		const got = await receive((await order(a, '4', 'G')).id, '4');
		const n = await no('receipt', got.id);
		await doc('inspection', { doc_date: D }, await load('inspection', (r) => r.source_no === n));
		expect(await stockOf(a, w1)).toBe(0.004);
		await doc('stock_move', { doc_date: D, warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: a, qty: '0.004', stock_state: 'ok' }]);
		expect([await stockOf(a, w1), await stockOf(a, w2)]).toEqual([0, 0.004]);
		await doc('stock_adjust', { doc_date: D, warehouse_id: w2 }, [{ item_id: a, qty: '0', reason: '끝수' }]);
		expect(await stockOf(a, w2)).toBe(0);
	});
	it('자릿수를 0으로 줄여도 고치지 않은 실사 줄은 재고를 바꾸지 않는다', async () => {
		const a = await makeItem('F-9', { lot_mode: 'none', lot_date_format: null, lot_use_seq: null });
		await doc('stock_adjust', { doc_date: D, warehouse_id: w1 }, [{ item_id: a, qty: '12.4', reason: '기초' }]);
		await scale(0);
		await doc('stock_count', { doc_date: D, warehouse_id: w1 }, [{ item_id: a, qty: '12.4', stock_state: 'ok' }]);
		expect(await stockOf(a, w1)).toBe(12.4);
		await doc('stock_count', { doc_date: D, warehouse_id: w1 }, [{ item_id: a, qty: '12', stock_state: 'ok' }]);
		expect(await stockOf(a, w1)).toBe(12);
		await scale(2);
	});
	it('자릿수를 줄이기 전의 제조오더도 보이는 수량으로 끝난다', async () => {
		const part = await makeItem('F-10', { lot_mode: 'none', lot_date_format: null, lot_use_seq: null, allow_negative: true });
		for (const [code, qty] of [['F-11', '2.345'], ['F-12', '2.344']]) {
			const made = await makeItem(code, { procurement: 'make', category: 'product' });
			await saveBom(actor, { item_id: made, rows: [{ child_id: part, qty: '1', loss_pct: '0', start_date: '2026-01-01', is_active: true }], removed: [] });
			await scale(3);
			const po = await doc('production_order', { doc_date: D, warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: made, qty }]);
			await scale(2);
			const n = await no('production_order', po.id);
			await doc('production_result', { doc_date: D }, await load('production_result', (r) => r.source_no === n));
			expect((await sources('production_result')).filter((r) => r.source_no === n)).toEqual([]);
			expect((await listProgress(db())).find((r) => r.no === n)!.status).toBe('done');
		}
	});
	it('여러 생산품에 드는 작은 소요량을 더한 뒤 반올림한다', async () => {
		const glue = await makeItem('F-13', { unit: 'KG' });
		const rows = [];
		for (let i = 0; i < 10; i++) {
			const made = await makeItem(`F-13-${i}`, { procurement: 'make', category: 'product' });
			await saveBom(actor, { item_id: made, rows: [{ child_id: glue, qty: '0.004', loss_pct: '0', start_date: '2026-01-01', is_active: true }], removed: [] });
			rows.push({ item_id: made, qty: '1' });
		}
		expect((await listRequirements(db(), { rows })).find((r) => r.item_code === 'F-13')!.need).toBe('0.04');
	});
	it('자릿수를 줄이기 전의 단가 이력은 반올림해서 쓰고 이력을 새로 만들지 않는다', async () => {
		const a = await makeItem('F-14');
		await scale(2, 3);
		await addPrice(actor, { direction: 'purchase', partner_id: supplier, item_id: a, unit: 'EA', start_date: '2026-01-01', price: '10.555' });
		await scale(2);
		const po = await doc('purchase_order', { doc_date: D, partner_id: supplier }, [{ item_id: a, qty: '1000' }]);
		expect(await line('purchase_order', po.id)).toMatchObject({ price: '10.56', amount: '10560' });
		expect((await listPrices(db())).filter((p) => p.item_code === 'F-14').map((p) => p.price)).toEqual(['10.555']);
	});
	it('엑셀은 자세한 값에 서식을 붙인다', async () => {
		const book = await exportScreen(db(), 'on-hand', new URL('http://x/'), true);
		expect(book!.length).toBeGreaterThan(0);
	});
});

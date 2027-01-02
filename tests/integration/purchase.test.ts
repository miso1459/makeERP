import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db/index.ts';
import { cancelClosing, listCandidates, listClosings, saveClosing } from '../../src/lib/server/docs/closing.ts';
import { closeDoc, confirmDoc, saveDoc } from '../../src/lib/server/docs/core.ts';
import { listProvisional, settleProvisional } from '../../src/lib/server/docs/pricing.ts';
import { listDocs, listOpenLines, listSources, readDoc } from '../../src/lib/server/docs/queries.ts';
import { listPrices } from '../../src/lib/server/master/prices.ts';
import { actor, cancel, confirm, doc, id, ledgerMatchesStock, load, read, sources, start, stockOf, who } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, wood: number, steel: number, board: number, foot: number, defect: number;
beforeAll(async () => {
	await start();
	[w1, wood, steel, board, foot, defect] = [await id('WH-01'), await id('S-001'), await id('S-002'), await id('RM-201'), await id('SM-306'), await id('D01')];
});
afterAll(ledgerMatchesStock);

const order = (partner_id: number, item_id: number, qty: string, more = {}, doc_date = '2027-01-02') =>
	doc('purchase_order', { doc_date, partner_id }, [{ item_id, qty, due_date: '2027-01-10', ...more }]);
const receive = async (no: string, qty: string, doc_date = '2027-01-05', partner_id = wood) =>
	doc('receipt', { doc_date, partner_id, warehouse_id: w1 }, await load('receipt', (r) => r.source_no === no, { qty }));
const priceAt = async (date: string) =>
	(await listPrices(db())).find((p) => p.item_code === 'RM-201' && p.start_date === date)?.price;

describe('발주와 입고', () => {
	it('나누어 입고하고 잔량을 넘으면 막는다', async () => {
		const po = await order(wood, board, '100');
		expect((await read('purchase_order', po.id)).lines[0]).toMatchObject({ price: '32000', amount: '3200000', left_qty: '100' });
		const [a] = [await receive(po.no, '60')];
		expect((await read('purchase_order', po.id)).lines[0].left_qty).toBe('40');
		await refuses(receive(po.no, '41'), /40? ?1 매 많습니다|1 매 많습니다/);
		await receive(po.no, '40');
		expect((await read('purchase_order', po.id)).head.shown_status).toBe('done');
		expect(await sources('receipt', { partner_id: wood })).toEqual([]);
		// 수입검사 대상이므로 검사대기로 들어온다.
		expect([await stockOf(board, w1, 'wait'), await stockOf(board, w1)]).toEqual([100, 0]);
		await refuses(cancel(po.id), new RegExp(a.no));
		await cancel(a.id);
		expect((await read('purchase_order', po.id)).head.shown_status).toBe('confirmed');
		await closeDoc(who, 'purchase_order', po.id, undefined, true);
		await refuses(doc('receipt', { doc_date: '2027-01-05', partner_id: wood, warehouse_id: w1 }, [{ source_line_id: (await read('purchase_order', po.id)).lines[0].id, item_id: board, qty: '1' }]), /끝낸 전표/);
		await closeDoc(who, 'purchase_order', po.id, undefined, false);
		await receive(po.no, '60');
	});
	it('발주 단위로 들어와도 재고 단위로 쌓는다', async () => {
		const po = await order(steel, foot, '2.5', { unit: 'BOX' });
		await receive(po.no, '2.5', '2027-01-05', steel);
		expect(await stockOf(foot, w1)).toBe(250);
		await refuses(order(steel, foot, '1', { unit: 'PACK' }), /등록하지 않은 단위/);
	});
	it('공급처가 아니거나 발주가 없으면 막는다', async () => {
		await refuses(order(await id('C-001'), board, '1'), /공급처로 등록한/);
		await refuses(doc('receipt', { doc_date: '2027-01-05', partner_id: wood, warehouse_id: w1 }, [{ item_id: board, qty: '1' }]), /발주 불러오기/);
	});
	it('단가가 없으면 작성까지만 되고, 단가 권한이 없으면 단가를 보낼 수도 볼 수도 없다', async () => {
		const pipe = await id('RM-204');
		const no = await doc('purchase_order', { doc_date: '2027-01-02', partner_id: wood }, [{ item_id: pipe, qty: '1' }], false);
		await refuses(confirm(no.id), /단가가 없습니다/);
		const blind = { ...who, access: { ...who.access, price: false } };
		const saved = await saveDoc(blind, 'purchase_order', { doc_date: '2027-01-02', partner_id: wood, lines: [{ item_id: board, qty: '1', price: '1' }] });
		expect((await read('purchase_order', saved.id)).lines[0].price).toBe('32000');
		const seen = (await readDoc(db(), 'purchase_order', saved.id, { price: false }))!;
		expect(JSON.stringify([seen, await listDocs(db(), 'purchase_order', { from: '2027-01-01', to: '2027-12-31', price: false }), await listSources(db(), 'receipt', { partner_id: null, warehouse_id: null, date: '2027-12-31', price: false }), await listOpenLines(db(), ['purchase_order'], '2027-01-01', false)])).not.toMatch(/price|amount/);
		await refuses(confirmDoc({ ...who, access: { ...who.access, confirm: false } }, 'purchase_order', saved.id, undefined), /확정할 권한이 없습니다/, 403);
	});
});

describe('검사와 반품', () => {
	it('합격과 불합격을 나누고, 불량을 처리한다', async () => {
		const [wait] = await load('inspection', (r) => r.item_id === board);
		const inspect = (qty: string, bad_qty: string, more = {}) =>
			doc('inspection', { doc_date: '2027-01-06' }, [{ ...wait, qty, bad_qty, ...more }]);
		await refuses(inspect('30', '10'), /불량 유형/);
		await refuses(inspect('60', '1', { defect_type_id: defect }), /보다 많습니다/);
		const done = await inspect('30', '5', { defect_type_id: defect });
		expect([await stockOf(board, w1, 'wait'), await stockOf(board, w1), await stockOf(board, w1, 'bad')]).toEqual([65, 30, 5]);
		const [bad] = await sources('disposal', { warehouse_id: w1 });
		await doc('disposal', { doc_date: '2027-01-07', warehouse_id: w1 }, [{ ...bad, qty: '2', disposal: 'pass' }, { ...bad, qty: '1', disposal: 'scrap' }]);
		expect([await stockOf(board, w1), await stockOf(board, w1, 'bad')]).toEqual([32, 2]);
		await refuses(cancel(done.id), /모자랍니다/);
	});
	it('이력이 있으면 입고 단가와 로트로, 없으면 로트번호를 받아 반품한다', async () => {
		const [line] = await load('purchase_return', (r) => r.item_id === board && r.lot_no === '270105-002');
		const back = (rows: object[]) => doc('purchase_return', { doc_date: '2027-01-08', partner_id: wood, warehouse_id: w1 }, rows as never);
		const lots = (await sources('disposal', { warehouse_id: w1 }))[0];
		const mine = (await load('purchase_return', (r) => r.item_id === board && r.lot_no === lots.lot_no))[0];
		const saved = await back([{ ...mine, qty: '2', price: '1' }]);
		expect((await read('purchase_return', saved.id)).lines[0]).toMatchObject({ price: '32000', stock_state: 'bad' });
		await refuses(back([{ ...line, source_line_id: null, lot_no: '', qty: '1' }]), /로트번호를 입력/);
		await refuses(back([{ ...line, source_line_id: null, lot_no: 'NONE', qty: '1' }]), /NONE이 없습니다/);
		await refuses(back([{ ...mine, qty: '99' }]), /많습니다/);
	});
});

describe('단가', () => {
	it('진단가로 확정하면 이력을 만들고 취소하면 되돌린다', async () => {
		const a = await order(wood, board, '1', { price: '33000' });
		expect(await priceAt('2027-01-02')).toBe('33000');
		const b = await order(wood, board, '1', { price: '34000' });
		expect(await priceAt('2027-01-02')).toBe('34000');
		await cancel(b.id);
		expect(await priceAt('2027-01-02')).toBe('33000');
		await cancel(a.id);
		const d = await order(wood, board, '1', { price: '35000' }, '2027-01-03');
		const c = await order(wood, board, '1', {}, '2027-01-04');
		expect(await cancel(d.id)).toMatch(new RegExp(`${c.no}에서 쓰는 단가`));
		await cancel(c.id);
		expect(await priceAt('2027-01-03')).toBe('35000');
	});
	it('가단가를 바꾸면 이어진 입고와 반품의 금액도 바뀐다', async () => {
		const po = await order(wood, board, '10', { price: '100', price_kind: 'provisional' }, '2027-02-01');
		expect(await priceAt('2027-02-01')).toBeUndefined();
		const into = await receive(po.no, '10', '2027-02-02');
		const back = await doc('purchase_return', { doc_date: '2027-02-03', partner_id: wood, warehouse_id: w1 }, await load('purchase_return', (r) => r.source_no === into.no, { qty: '0', bad_qty: null })).catch(() => null);
		expect(back).toBeNull();
		await refuses(saveClosing(actor, 'purchase', { partner_id: wood, month: '2027-02', lines: (await listCandidates(db(), 'purchase', wood, '2027-02-01')).map((l) => l.id) }), /가단가인 전표/);
		const [row] = await listProvisional(db(), 'purchase');
		await settleProvisional(actor, 'purchase', { rows: [{ ...row, new_price: '31000.5' }] });
		expect((await read('receipt', into.id)).lines[0]).toMatchObject({ price: '31000.5', price_kind: 'final', amount: '310005' });
		expect(await priceAt('2027-02-01')).toBe('31000.5');
		await refuses(settleProvisional(actor, 'purchase', { rows: [{ ...row, new_price: '1' }] }), /먼저 바꿨습니다/, 409);
	});
});

describe('매입 마감', () => {
	it('고른 줄만 넣고, 뺀 줄은 다음에 나온다', async () => {
		const jan = await listCandidates(db(), 'purchase', wood, '2027-01-01');
		const [skip, ...lines] = jan;
		const closing = await saveClosing(actor, 'purchase', { partner_id: wood, month: '2027-01', lines: lines.map((l) => l.id) });
		const sum = lines.reduce((t, l) => t + Number(l.amount), 0);
		expect((await listClosings(db(), 'purchase'))[0]).toMatchObject({ month: '2027-01', amount: String(sum) });
		expect((await listCandidates(db(), 'purchase', wood, '2027-02-01')).map((l) => l.id)).toContain(skip.id);
		await refuses(saveClosing(actor, 'purchase', { partner_id: wood, month: '2027-01', lines: [skip.id] }), /2027-01까지 마감/);
		await refuses(cancel(lines.find((l) => l.kind === 'purchase_return')!.doc_id), /마감을 먼저 취소/);
		const feb = await saveClosing(actor, 'purchase', { partner_id: wood, month: '2027-02', lines: [skip.id] });
		await refuses(cancelClosing(actor, 'purchase', { id: closing, version: 1 }), /2027-02\)부터/);
		await cancelClosing(actor, 'purchase', { id: feb, version: 1 });
	});
	it('입고 취소와 마감을 동시에 하면 하나만 된다', async () => {
		const [line] = await listCandidates(db(), 'purchase', wood, '2027-02-01');
		const done = await Promise.allSettled([cancel(line.doc_id), saveClosing(actor, 'purchase', { partner_id: wood, month: '2027-02', lines: [line.id] })]);
		expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
	});
});

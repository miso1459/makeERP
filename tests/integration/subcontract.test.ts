import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db/index.ts';
import { listCandidates, listClosings, saveClosing, listAmounts } from '../../src/lib/server/docs/closing.ts';
import { readOrderDetail } from '../../src/lib/server/docs/queries.ts';
import { listPartLists, listPartLines, savePartList } from '../../src/lib/server/master/part-lists.ts';
import { listOnHand } from '../../src/lib/server/stock/queries.ts';
import { actor, cancel, doc, id, ledgerMatchesStock, load, outside, read, start, stockOf } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, welder: number, out: number, leg: number, pipe: number, plate: number, rod: number, paint: number;
beforeAll(async () => {
	await start();
	[w1, welder, leg, pipe, plate, rod, paint] = await Promise.all(['WH-01', 'O-001', 'SA-120', 'RM-204', 'RM-205', 'SM-303', 'SM-304'].map(id));
	out = await outside('O-001');
	await doc('stock_adjust', { doc_date: '2027-01-01', warehouse_id: w1 }, [pipe, plate, rod, paint].map((item_id) => ({ item_id, qty: '1000', reason: '시험' })));
});
afterAll(ledgerMatchesStock);

const order = (qty: string) => doc('subcontract_order', { doc_date: '2027-01-02', partner_id: welder }, [{ item_id: leg, qty }]);
const head = (doc_date: string) => ({ doc_date, partner_id: welder, warehouse_id: w1 });
let first: { id: number; no: string };

it('승인하면 사급대상을 고정한다', async () => {
	first = await order('100');
	const line = (await read('subcontract_order', first.id)).lines[0].id as number;
	const detail = await readOrderDetail(db(), 'subcontract_order', [line], true);
	// 4.5 × 1.06 × 100, 0.7 × 1.1 × 100
	expect(detail!.parts).toMatchObject([
		{ item_code: 'RM-204', need_qty: '477', supply: 'free' },
		{ item_code: 'RM-205', need_qty: '77', supply: 'free' },
		{ item_code: 'SM-303', need_qty: '5.25', supply: 'paid', price: '5200' },
		{ item_code: 'SM-304', need_qty: '22', supply: 'paid', price: '9800' }
	]);
	expect(JSON.stringify(await readOrderDetail(db(), 'subcontract_order', [line], false))).not.toContain('price');
});

it('무상은 외주처 창고로 옮기고 유상은 차감만 한다', async () => {
	const lines = await load('supply_issue', (r) => r.source_no === first.no);
	const saved = await doc('supply_issue', head('2027-01-03'), lines);
	expect((await read('supply_issue', saved.id)).lines.map((l) => [l.item_code, l.price, l.amount])).toEqual([
		['RM-204', null, null],
		['RM-205', null, null],
		['SM-303', '5200', '27300'],
		['SM-304', '9800', '215600']
	]);
	expect([await stockOf(pipe, w1), await stockOf(pipe, out), await stockOf(rod, w1), await stockOf(rod, out)]).toEqual([523, 477, 994.75, 0]);
	expect(await load('supply_issue', () => true).catch(() => [])).toEqual([]);
	expect(await listOnHand(db(), { kind: 'subcontractor' })).toHaveLength(2);
	await refuses(cancel(first.id), new RegExp(saved.no));
});

it('사급대상에 없는 자재는 사급구분과 단가가 있어야 보낸다', async () => {
	const board = await id('RM-201');
	await refuses(doc('supply_issue', head('2027-01-03'), [{ item_id: board, qty: '1' }]), /사급구분/);
	await refuses(doc('supply_issue', head('2027-01-03'), [{ item_id: board, qty: '1', supply: 'paid' }]), /단가가 없습니다/);
});

describe('입고와 반품', () => {
	it('입고하면 외주처의 무상 자재를 차감한다', async () => {
		const into = await doc('subcontract_receipt', head('2027-01-10'), await load('subcontract_receipt', () => true, { qty: '60' }));
		expect([await stockOf(leg, w1), await stockOf(pipe, out), await stockOf(plate, out)]).toEqual([60, 190.8, 30.8]);
		await refuses(doc('subcontract_receipt', head('2027-01-10'), await load('subcontract_receipt', () => true, { qty: '41' })), /1 EA 많습니다/);
		const back = await doc('purchase_return', head('2027-01-12'), await load('purchase_return', (r) => r.source_no === into.no, { qty: '10', stock_state: 'ok' }));
		expect([await stockOf(leg, w1), await stockOf(pipe, out), await stockOf(pipe, out, 'ok', '')]).toEqual([50, 238.5, 0]);
		expect((await read('purchase_return', back.id)).lines[0]).toMatchObject({ return_free: true, price: '28000' });
		await refuses(cancel(into.id), new RegExp(back.no));
	});
	it('part list에서 되돌리지 않음으로 바꾸면 무상 자재를 두고, 지난 반품은 그대로다', async () => {
		const [list] = await listPartLists(db());
		await savePartList(actor, { ...list, no_return_free: true, rows: [] });
		const lines = await load('purchase_return', () => true, { qty: '5', stock_state: 'ok' });
		const back = await doc('purchase_return', head('2027-01-13'), lines);
		expect([await stockOf(leg, w1), await stockOf(pipe, out)]).toEqual([45, 238.5]);
		expect((await read('purchase_return', back.id)).lines[0].return_free).toBe(false);
		const [now] = await listPartLists(db());
		await savePartList(actor, { ...now, no_return_free: false, rows: [] });
		expect((await listPartLines(db(), list.id)).length).toBe(4);
	});
	it('이력 없이 반품하면 반품일의 part list로 계산한다', async () => {
		await doc('purchase_return', head('2027-01-14'), [{ item_id: leg, qty: '1', lot_no: '270110-001', stock_state: 'ok' }]);
		expect(await stockOf(pipe, out)).toBe(243.27);
	});
	it('외주처의 자재가 모자라면 막는다', async () => {
		const more = await order('200');
		await refuses(doc('subcontract_receipt', head('2027-01-15'), await load('subcontract_receipt', (r) => r.source_no === more.no)), /RM-204.*연습 용접.*모자랍니다/);
	});
});

it('유상사급을 빼고, 모자라면 다음 달로 넘긴다', async () => {
	const close = async (month: string, pick: (l: { kind: string }) => boolean) =>
		saveClosing(actor, 'subcontract', { partner_id: welder, month, lines: (await listCandidates(db(), 'subcontract', welder, `${month}-01`)).filter(pick).map((l) => l.id) });
	await close('2027-01', (l) => l.kind === 'supply_issue');
	await close('2027-02', () => true);
	const [feb, jan] = await listClosings(db(), 'subcontract');
	expect(jan).toMatchObject({ in_amount: '0', paid_amount: '242900', amount: '0', carry_out: '242900' });
	// 60개 입고 − 16개 반품 − 전월 이월
	expect(feb).toMatchObject({ in_amount: '1680000', return_amount: '448000', carry_in: '242900', amount: '989100', carry_out: '0' });
	const rows = await listAmounts(db(), ['purchase', 'subcontract'], '2027-01-01', '2027-02-01');
	const sum = (month: string) => rows.filter((r) => r.month === month).reduce((t, r) => t + Number(r.amount), 0);
	expect([sum('2027-01'), sum('2027-02')]).toEqual([0, 989100]);
});

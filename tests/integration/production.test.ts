import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db/index.ts';
import { previewParts, readOrderDetail } from '../../src/lib/server/docs/queries.ts';
import { saveBom } from '../../src/lib/server/master/bom.ts';
import { listRequirements, listProgress } from '../../src/lib/server/queries/production.ts';
import { saveRouting } from '../../src/lib/server/master/routing.ts';
import { processCodes } from '../../src/lib/server/master/codes.ts';
import { item_processes } from '../../src/lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { actor, cancel, doc, id, ledgerMatchesStock, load, makeItem, read, start, stockOf } from './docs.ts';
import { refuses } from './helper.ts';

let w1: number, w2: number, defect: number;
beforeAll(async () => {
	await start();
	[w1, w2, defect] = [await id('WH-01'), await id('WH-02'), await id('D01')];
});
afterAll(ledgerMatchesStock);

const order = (item_id: number, qty: string) =>
	doc('production_order', { doc_date: '2027-01-02', warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id, qty, due_date: '2027-01-20' }]);
const result = async (no: string, step: string, qty: string, more = {}, doc_date = '2027-01-05') =>
	doc('production_result', { doc_date }, await load('production_result', (r) => r.source_no === no && r.step_name === step, { qty, ...more }));
const steps = async (no: string) =>
	(await listProgress(db())).filter((r) => r.no === no).map((r) => ({ step_id: r.id, source_line_id: lineOf.get(no) }));
const lineOf = new Map<string, number>();
const give = (rows: [number, string][]) =>
	doc('stock_adjust', { doc_date: '2027-01-01', warehouse_id: w1 }, rows.map(([item_id, qty]) => ({ item_id, qty, reason: '시험' })));

/** 공정 2개(재단, 조립)와 부품 2개(A 1개, B 2개 + 로스 50%)인 생산품 */
let n = 0;
async function product(issue_method: string, routing = true, more = {}) {
	const tag = `P${++n}`;
	const [a, b] = [await makeItem(`${tag}-A`), await makeItem(`${tag}-B`, { lot_mode: 'none' })];
	const item = await makeItem(tag, { category: 'product', procurement: 'make', issue_method, ...more });
	let steps: number[] = [];
	if (routing) {
		const all = await processCodes.list(db());
		await saveRouting(actor, { item_id: item, rows: ['재단', '조립'].map((name, i) => ({ seq: (i + 1) * 10, process_id: all.find((p) => p.name === name)!.id, inspect: !!(more as { check?: boolean }).check && i === 0 })) });
		steps = (await db().select().from(item_processes).where(eq(item_processes.item_id, item)).orderBy(item_processes.seq)).map((s) => s.id);
	}
	const by = issue_method === 'by_process' && routing;
	await saveBom(actor, {
		item_id: item,
		rows: [
			{ child_id: a, qty: '1', loss_pct: '0', start_date: '2026-01-01', is_active: true, item_process_id: by ? steps[0] : '' },
			{ child_id: b, qty: '2', loss_pct: '50', start_date: '2026-01-01', is_active: true, item_process_id: by ? steps[1] : '' }
		]
	});
	await give([[a, '100'], [b, '100']]);
	return { item, a, b, left: async () => [await stockOf(a, w1), await stockOf(b, w1)] };
}

describe('자재 사용 방식', () => {
	it.each([
		['by_process', [90, 100], [90, 70]],
		['first', [90, 70], [90, 70]],
		['last', [100, 100], [90, 70]]
	])('%s', async (method, afterFirst, afterLast) => {
		const p = await product(method as string);
		const mo = await order(p.item, '10');
		await result(mo.no, '재단', '10');
		expect(await p.left()).toEqual(afterFirst);
		expect(await stockOf(p.item, w2)).toBe(0);
		await result(mo.no, '조립', '10');
		expect(await p.left()).toEqual(afterLast);
		expect(await stockOf(p.item, w2, 'ok', '270105-001')).toBe(10);
		expect((await read('production_order', mo.id)).head.shown_status).toBe('done');
	});
	it('공정이 없으면 생성공정에서 모두 차감한다', async () => {
		const p = await product('by_process', false);
		const mo = await order(p.item, '10');
		const line = (await read('production_order', mo.id)).lines[0].id as number;
		expect(await readOrderDetail(db(), 'production_order', [line], true)).toMatchObject({ steps: [{ name: '생성공정', limit: '10', left: '10' }], parts: [{ need_qty: '10' }, { need_qty: '30' }] });
		await result(mo.no, '생성공정', '4');
		expect(await p.left()).toEqual([96, 88]);
	});
});

describe('실적', () => {
	it('앞 공정의 양품을 넘지 못하고, 불량도 자재를 쓴다', async () => {
		const p = await product('first');
		const mo = await order(p.item, '10');
		await refuses(result(mo.no, '재단', '9', { bad_qty: '2', defect_type_id: defect }), /1 많아집니다/);
		await refuses(result(mo.no, '재단', '8', { bad_qty: '2' }), /불량 유형/);
		const first = await result(mo.no, '재단', '8', { bad_qty: '2', defect_type_id: defect });
		expect(await p.left()).toEqual([90, 70]);
		await refuses(result(mo.no, '조립', '9'), /조립.*1 많아집니다/);
		const last = await result(mo.no, '조립', '5');
		expect((await listProgress(db())).filter((r) => r.no === mo.no).map((r) => [r.step_name, r.good, r.left, r.percent, r.order_left])).toEqual([
			['재단', '8', '0', '80', '3'],
			['조립', '5', '3', '50', '3']
		]);
		await refuses(cancel(first.id), /조립.*5 많아집니다/);
		await refuses(cancel(mo.id), new RegExp(first.no));
		await cancel(last.id);
		await cancel(first.id);
		expect(await p.left()).toEqual([100, 100]);
		await cancel(mo.id);
	});
	it('고른 로트를 먼저 쓴다', async () => {
		const p = await product('first');
		await doc('stock_adjust', { doc_date: '2027-01-01', warehouse_id: w1 }, [{ item_id: p.a, qty: '5', reason: '시험' }]);
		const mo = await order(p.item, '10');
		const [step] = await load('production_result', (r) => r.source_no === mo.no);
		const parts = await previewParts(db(), step.step_id as number, '10', '2027-01-05');
		expect(parts[0]).toMatchObject({ need: '10', stock: '105' });
		await result(mo.no, '재단', '10', { lot_picks: { [p.a]: parts[0].lots[1].id } });
		expect([await stockOf(p.a, w1, 'ok', '270101-001'), await stockOf(p.a, w1, 'ok', '270101-002')]).toEqual([95, 0]);
	});
	it('공정검사 합격분만 다음 공정으로 간다', async () => {
		const p = await product('last', true, { check: true });
		const mo = await order(p.item, '10');
		lineOf.set(mo.no, (await read('production_order', mo.id)).lines[0].id as number);
		await result(mo.no, '재단', '10');
		await refuses(doc('production_result', { doc_date: '2027-01-05' }, [{ ...(await steps(mo.no))[1], item_id: p.item, qty: '1' }]), /조립.*1 많아집니다/);
		const [wait] = await load('inspection', (r) => r.source_no !== '' && r.item_id === p.item);
		expect(wait).toMatchObject({ check: 'process', step_name: '재단', left_qty: '10' });
		const check = await doc('inspection', { doc_date: '2027-01-05' }, [{ ...wait, qty: '7', bad_qty: '3', defect_type_id: defect }]);
		await refuses(result(mo.no, '조립', '8'), /1 많아집니다/);
		await result(mo.no, '조립', '7');
		expect((await read('production_order', mo.id)).head.shown_status).toBe('done');
		await refuses(cancel(check.id), /7 많아집니다/);
	});
	it('최종검사 대상이면 검사대기로 들어온다', async () => {
		const p = await product('last', true, { inspect_final: true });
		const mo = await order(p.item, '10');
		await result(mo.no, '재단', '10');
		await result(mo.no, '조립', '10');
		expect([await stockOf(p.item, w2), await stockOf(p.item, w2, 'wait')]).toEqual([0, 10]);
		const [wait] = await load('inspection', (r) => r.item_id === p.item);
		expect(wait).toMatchObject({ check: 'final', lot_no: '270105-001', left_qty: '10' });
		const done = await doc('inspection', { doc_date: '2027-01-06' }, [{ ...wait, qty: '9', bad_qty: '1', defect_type_id: defect }]);
		expect([await stockOf(p.item, w2), await stockOf(p.item, w2, 'bad')]).toEqual([9, 1]);
		await cancel(done.id);
		expect(await stockOf(p.item, w2, 'wait')).toBe(10);
	});
});

it('자재 소요량은 위 단계의 부족분만 펼친다', async () => {
	const rows = await listRequirements(db(), { rows: [{ item_id: await id('DK-100'), qty: '10' }] });
	const find = (code: string) => rows.find((r) => r.item_code === code);
	expect(find('SA-130')).toMatchObject({ need: '20', short: '20', level: 1 });
	expect(find('RM-203')).toMatchObject({ need: '4.32' });
	// 접착제는 상판과 서랍 두 경로에서 쓴다: 10 × 0.11 + 20 × 0.033
	expect(find('SM-302')).toMatchObject({ need: '1.76' });
	await doc('stock_adjust', { doc_date: '2027-01-02', warehouse_id: w1 }, [{ item_id: await id('SA-130'), qty: '15', reason: '시험' }]);
	const after = await listRequirements(db(), { rows: [{ item_id: await id('DK-100'), qty: '10' }] });
	expect(after.find((r) => r.item_code === 'RM-203')).toMatchObject({ need: '1.08' });
});

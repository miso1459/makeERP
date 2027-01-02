import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { db } from '../../src/lib/server/db/index.ts';
import { pricesOn, readOrderDetail } from '../../src/lib/server/docs/queries.ts';
import { importWorkbook } from '../../src/lib/server/excel/import.ts';
import { listBom, saveBom } from '../../src/lib/server/master/bom.ts';
import { processCodes } from '../../src/lib/server/master/codes.ts';
import { listItems, saveItem } from '../../src/lib/server/master/items.ts';
import { addPrice } from '../../src/lib/server/master/prices.ts';
import { listRouting, listStandardLines, listStandards, removeStandard, routingsOf, saveRouting, saveStandard } from '../../src/lib/server/master/routing.ts';
import { listConversions, listItemUnits, removeConversion, removeItemUnit, saveConversion, saveItemUnit } from '../../src/lib/server/master/units.ts';
import { actor, confirm, doc, id, ledgerMatchesStock, makeItem, read, start } from './docs.ts';
import { refuses } from './helper.ts';

let p: Record<string, number>, w1: number, w2: number;
beforeAll(async () => {
	await start();
	p = Object.fromEntries((await processCodes.list(db())).map((r) => [r.name, r.id]));
	[w1, w2] = [await id('WH-01'), await id('WH-02')];
});
afterAll(ledgerMatchesStock);

const on = { is_active: true };
const rows = (...names: string[]) => names.map((name, i) => ({ seq: (i + 1) * 10, process_id: p[name] }));
const itemOf = async (itemId: number) => (await listItems(db())).find((i) => i.id === itemId)!;
const standardOf = async (sid: number) => (await listStandards(db())).find((s) => s.id === sid)!;
const routeOf = async (itemId: number) => {
	const r = (await routingsOf(db(), [itemId])).get(itemId)!;
	return [r.source, ...r.steps.map((s) => s.process_name)];
};
const keysOf = async (itemId: number) => (await listBom(db(), itemId)).map((b) => b.process_key);
const order = (item_id: number, auto = true) =>
	doc('production_order', { doc_date: '2027-01-02', warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id, qty: '1' }], auto);
const detail = async (docId: number) => {
	const line = (await read('production_order', docId)).lines[0].id as number;
	const { steps, parts } = (await readOrderDetail(db(), 'production_order', [line], true))! as { steps: { name: string }[]; parts: { item_code: string; step_name: string }[] };
	return { steps: steps.map((s) => s.name), parts: parts.map((r) => r.step_name) };
};
const auto = (value: boolean) => db().execute(sql`update settings set auto_confirm = auto_confirm || ${JSON.stringify({ production_order: value })}::jsonb`);
let n = 0;
/** 공정별 지정인 생산품. keys마다 부품 하나 */
async function product(standard_routing_id: number | '', keys: string[] = [], more = {}) {
	const tag = `R${++n}`;
	const item = await makeItem(tag, { category: 'semi', procurement: 'make', issue_method: 'by_process', standard_routing_id, ...more });
	const parts = [];
	for (const [i, process_key] of (keys.length ? keys : ['']).entries())
		parts.push({ child_id: await makeItem(`${tag}-${i}`), qty: '1', loss_pct: '0', start_date: '2026-01-01', ...on, process_key });
	await saveBom(actor, { item_id: item, rows: parts });
	return item;
}

describe('표준공정', () => {
	it('품목별공정이 먼저고, 지우면 표준공정으로 돌아간다', async () => {
		const standard = await saveStandard(actor, { name: '가', ...on, rows: rows('재단', '포장') });
		const [both, none] = [await product(standard), await product('')];
		expect([await routeOf(both), await routeOf(none)]).toEqual([['standard', '재단', '포장'], ['none']]);
		await saveRouting(actor, { item_id: both, rows: rows('조립') });
		await saveRouting(actor, { item_id: none, rows: rows('조립') });
		expect([await routeOf(both), await routeOf(none)]).toEqual([['own', '조립'], ['own', '조립']]);
		await saveRouting(actor, { item_id: both, rows: [], removed: await listRouting(db(), both) });
		expect(await routeOf(both)).toEqual(['standard', '재단', '포장']);
	});
	it('확정한 오더는 그대로이고 작성 상태의 오더는 확정할 때의 공정을 쓴다', async () => {
		await auto(false);
		const standard = await saveStandard(actor, { name: '나', ...on, rows: rows('재단', '포장') });
		const item = await product(standard, [`${p['재단']}/1`, `${p['포장']}/1`]);
		const [done, draft] = [await order(item), await order(item, false)];
		const head = await standardOf(standard);
		await saveStandard(actor, { ...head, rows: [{ seq: 15, process_id: p['조립'] }] });
		await confirm(draft.id);
		expect(await detail(done.id)).toEqual({ steps: ['재단', '포장'], parts: ['재단', '포장'] });
		expect(await detail(draft.id)).toEqual({ steps: ['재단', '조립', '포장'], parts: ['재단', '포장'] });
		await auto(true);
	});
	it('쓰는 공정을 빼면 부품을 알리고 확정을 막는다', async () => {
		const standard = await saveStandard(actor, { name: '다', ...on, rows: rows('재단', '포장') });
		const item = await product(standard, [`${p['재단']}/1`, `${p['포장']}/1`]);
		const lines = await listStandardLines(db(), standard);
		const notes: string[] = [];
		await saveStandard(actor, { ...(await standardOf(standard)), rows: [], removed: [lines[1]] }, notes);
		expect(notes.join()).toMatch(/다시 정할 부품.*R\d+ 1개/);
		await refuses(order(item), /사용 공정이 없는 부품.*-1/);
		// 어긋난 줄의 다른 칸은 고칠 수 있고, 없는 공정을 새로 고를 수는 없다.
		const bom = await listBom(db(), item);
		await saveBom(actor, { item_id: item, rows: [{ ...bom[1], qty: '2' }] });
		const [first] = await listBom(db(), item);
		await refuses(saveBom(actor, { item_id: item, rows: [{ ...first, process_key: `${p['조립']}/1` }] }), /없는 공정/);
	});
	it('공정이 하나도 없는데 사용 공정이 남아 있으면 확정을 막는다', async () => {
		const item = await product('');
		await saveRouting(actor, { item_id: item, rows: rows('재단') });
		const [line] = await listBom(db(), item);
		await saveBom(actor, { item_id: item, rows: [{ ...line, process_key: `${p['재단']}/1` }] });
		const notes: string[] = [];
		await saveRouting(actor, { item_id: item, rows: [], removed: await listRouting(db(), item) }, notes);
		expect(notes).toHaveLength(1);
		await refuses(order(item), /사용 공정이 없는 부품/);
	});
	it('같은 공정이 두 번 있으면 조용히 다른 공정으로 옮기지 않는다', async () => {
		const [a, b] = [`${p['재단']}/1`, `${p['재단']}/2`];
		const standard = await saveStandard(actor, { name: '라', ...on, rows: rows('재단', '조립', '재단') });
		const item = await product(standard, [a, b]);
		expect((await detail((await order(item)).id)).parts).toEqual(['재단', '재단']);
		let lines = await listStandardLines(db(), standard);
		// 둘의 순서를 바꾸면 지정도 따라간다.
		await saveStandard(actor, { ...(await standardOf(standard)), rows: [{ ...lines[0], seq: 30 }, { ...lines[2], seq: 10 }] });
		expect(await keysOf(item)).toEqual([b, a]);
		// 앞의 것을 지우면 그것을 쓰던 부품은 비우고, 남은 것은 첫 번째가 된다.
		lines = await listStandardLines(db(), standard);
		const notes: string[] = [];
		await saveStandard(actor, { ...(await standardOf(standard)), rows: [], removed: [lines[0]] }, notes);
		expect(await keysOf(item)).toEqual([a, null]);
		expect(notes.join()).toMatch(/1개/);
	});
	it('표준공정을 불러와 품목별공정으로 저장하면 사용 공정이 그대로다', async () => {
		const standard = await saveStandard(actor, { name: '마', ...on, rows: rows('재단', '조립', '재단') });
		const keys = [`${p['재단']}/1`, `${p['재단']}/2`];
		const item = await product(standard, keys);
		const notes: string[] = [];
		await saveRouting(actor, { item_id: item, rows: rows('재단', '조립', '재단') }, notes);
		expect([await keysOf(item), notes]).toEqual([keys, []]);
		// 품목이 고른 표준공정을 바꿔도 품목별공정을 쓰므로 그대로다.
		await saveItem(actor, { ...(await itemOf(item)), standard_routing_id: '' }, notes);
		expect([await keysOf(item), notes]).toEqual([keys, []]);
	});
	it('쓰는 품목이 있으면 지울 수 없고, 빈 목록과 구매 품목을 막는다', async () => {
		const standard = await saveStandard(actor, { name: '바', ...on, rows: rows('재단') });
		const item = await makeItem('R-USE', { procurement: 'outsource', issue_method: '', standard_routing_id: standard });
		await refuses(removeStandard(actor, await standardOf(standard)), /품목 1개/);
		await refuses(saveStandard(actor, { name: '빈 것', ...on, rows: [] }), /한 줄 이상/);
		await refuses(saveStandard(actor, { name: '바', ...on, rows: rows('재단') }), /같은 별칭/);
		await refuses((async () => saveItem(actor, { ...(await itemOf(item)), procurement: 'buy' }))(), /구매 품목/);
		await saveItem(actor, { ...(await itemOf(item)), procurement: 'buy', standard_routing_id: null });
		await saveStandard(actor, { ...(await standardOf(standard)), is_active: false });
		await refuses(makeItem('R-OFF', { procurement: 'make', standard_routing_id: standard }), /사용안함/);
		await removeStandard(actor, await standardOf(standard));
		expect(await standardOf(standard)).toBeUndefined();
	});
});

describe('단위환산', () => {
	const on26 = { direction: 'purchase', start_date: '2026-01-01' };
	const buy = async (item_id: number, unit: string, qty = '2') => {
		const made = await doc('purchase_order', { doc_date: '2027-01-02', partner_id: await id('S-001') }, [{ item_id, unit, qty, price: '100' }]);
		return (await read('purchase_order', made.id)).lines[0] as Record<string, unknown>;
	};
	const baseOf = async (lineId: unknown) => {
		const [row] = (await db().execute(sql`select base_qty::float as qty from doc_lines where id = ${Number(lineId)}`)) as unknown as { qty: number }[];
		return row.qty;
	};
	it('품목별이 먼저이고, 재고 단위가 다르면 적용하지 않는다', async () => {
		await saveConversion(actor, { unit: 'PACK', factor: '10', base_unit: 'EA' });
		const [a, b, kg] = [await makeItem('U-A'), await makeItem('U-B'), await makeItem('U-KG', { unit: 'KG' })];
		await saveItemUnit(actor, { item_id: b, unit: 'PACK', factor: '25' });
		const first = await buy(a, 'PACK');
		expect([await baseOf(first.id), await baseOf((await buy(b, 'PACK')).id)]).toEqual([20, 50]);
		await refuses(buy(kg, 'PACK'), /등록하지 않은 단위/);
		// 환산을 고쳐도 확정한 전표는 그대로고 단가를 확인하라고 알린다.
		const notes: string[] = [];
		const pack = (await listConversions(db())).find((c) => c.unit === 'PACK')!;
		await saveConversion(actor, { ...pack, factor: '11' }, notes);
		expect([await baseOf(first.id), notes.join()]).toEqual([20, expect.stringMatching(/단가가 1건.*U-A PACK/)]);
	});
	it('단가가 쓰는 단위는 대신할 환산이 없으면 지울 수 없다', async () => {
		const item = await makeItem('U-C');
		const partner_id = await id('S-001');
		await refuses(addPrice(actor, { partner_id, item_id: item, unit: 'CASE', price: '5', ...on26 }), /쓸 수 있는 단위: EA/);
		await saveItemUnit(actor, { item_id: item, unit: 'CASE', factor: '6' });
		await addPrice(actor, { partner_id, item_id: item, unit: 'CASE', price: '5', ...on26 });
		const own = async () => (await listItemUnits(db())).find((u) => u.item_id === item)!;
		await refuses(removeItemUnit(actor, await own()), /단가 이력/);
		await refuses(saveItemUnit(actor, { ...(await own()), unit: 'CS' }), /단가 이력/);
		await saveConversion(actor, { unit: 'CASE', factor: '6', base_unit: 'EA' });
		const notes: string[] = [];
		await removeItemUnit(actor, await own(), notes);
		expect(notes).toEqual([]);
		const common = (await listConversions(db())).find((c) => c.unit === 'CASE')!;
		await refuses(removeConversion(actor, common), /단가 이력/);
		await refuses(saveConversion(actor, { ...common, base_unit: 'KG' }), /단가 이력/);
	});
	it('틀린 환산을 막고, 거꾸로 된 환산과 맞지 않으면 알린다', async () => {
		await refuses((async () => saveConversion(actor, { unit: 'EA', factor: '1', base_unit: 'EA' }))(), /다른 단위/);
		await refuses(saveConversion(actor, { unit: 'BOX', factor: '1', base_unit: 'Ea' }), /품목이 없습니다/);
		await refuses(saveConversion(actor, { unit: 'DOZEN', factor: '12', base_unit: 'EA' }), /이미/);
		await refuses(saveItemUnit(actor, { item_id: await id('SM-306'), unit: 'EA', factor: '2' }), /재고 단위와 같은/);
		await saveConversion(actor, { unit: 'M', factor: '2', base_unit: 'KG' });
		const notes: string[] = [];
		await saveConversion(actor, { unit: 'KG', factor: '0.5', base_unit: 'M' }, notes);
		expect(notes.join()).toMatch(/하나만 두세요/);
		expect(notes.join()).not.toMatch(/맞지 않습니다/);
		const back = (await listConversions(db())).find((c) => c.base_unit === 'M')!;
		await saveConversion(actor, { ...back, factor: '3' }, notes);
		expect(notes.join()).toMatch(/맞지 않습니다: 1 M = 2 KG/);
	});
	it('단위마다 단가와 쓸 수 있는 단위를 준다', async () => {
		const [foot, supplier] = [await id('SM-306'), await id('S-002')];
		const ask = [{ item_id: foot, unit: 'EA' }, { item_id: foot, unit: 'BOX' }];
		const found = await pricesOn(db(), 'purchase_order', supplier, ask, '2027-01-02', true);
		expect(found.map((f) => f.price)).toEqual([null, '25000']);
		expect(found[0].units).toEqual(expect.arrayContaining(['EA', 'BOX', 'DOZEN']));
		expect((await pricesOn(db(), 'purchase_order', supplier, ask, '2027-01-02', false)).map((f) => f.price)).toEqual([null, null]);
	});
});

describe('엑셀', () => {
	const head = ['품목코드', '품목명', '규격', '품목구분', '재고 단위', '조달구분', '자재 사용 방식', '마이너스 재고', '수입검사', '최종검사', '출하검사', '로트 관리', '로트 날짜형식', '로트 순번 사용', '유효일수', '안전재고', '비고'];
	const item = (code: string, buy = false) => [code, code, '', '반제품', 'EA', buy ? '구매' : '생산', buy ? '' : '최후 공정', ...Array(10).fill('')];
	const file = (sheets: { sheet: string; data: string[][] }[]) => writeXlsxFile(sheets, {}).toBuffer();
	const units = (sheet: string, code: string) => ({ sheet, data: [['품목코드', '단위', '환산값'], [code, 'BAG', '30']] });

	it('표준공정 열이 없는 옛 양식과 옛 시트 이름을 읽는다', async () => {
		const { errors } = await importWorkbook(actor, await file([{ sheet: '품목', data: [head, item('XL-1')] }, units('단위환산', 'XL-1')]), () => true);
		expect(errors).toEqual([]);
		expect((await listItemUnits(db())).find((u) => u.item_code === 'XL-1')).toMatchObject({ unit: 'BAG', factor: '30' });
		const both = await importWorkbook(actor, await file([units('단위환산', 'XL-1'), units('품목별 단위환산', 'XL-1')]), () => true);
		expect(both.errors[0].message).toMatch(/두 개/);
		await refuses(importWorkbook(actor, await file([units('단위환산', 'XL-1')]), (s) => s !== 'item-units'), /권한/, 403);
	});
	it('표준공정을 별칭으로 연결하고 없는 별칭을 알린다', async () => {
		const data = [[...head, '표준공정'], [...item('XL-2'), '재단·조립'], [...item('XL-3'), '없는 것'], [...item('XL-4', true), '재단·조립']];
		const { errors } = await importWorkbook(actor, await file([{ sheet: '품목', data }]), () => true);
		expect(errors.map((e) => [e.row, e.column])).toEqual([[3, '표준공정'], [4, '표준공정']]);
		await importWorkbook(actor, await file([{ sheet: '품목', data: data.slice(0, 2) }]), () => true);
		expect((await listItems(db())).find((i) => i.code === 'XL-2')).toMatchObject({ standard_routing_name: '재단·조립', has_routing: false });
	});
});

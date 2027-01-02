import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import type { Actor } from '../../src/lib/server/audit.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { audit_log, items } from '../../src/lib/server/db/schema.ts';
import { SHEETS } from '../../src/lib/excel-sheets.ts';
import { exportScreen } from '../../src/lib/server/excel/export.ts';
import { importWorkbook, parseWorkbook } from '../../src/lib/server/excel/import.ts';
import { buildTemplate } from '../../src/lib/server/excel/template.ts';
import { bomTree, listBom, saveBom } from '../../src/lib/server/master/bom.ts';
import { listItems, saveItem } from '../../src/lib/server/master/items.ts';
import { savePartner } from '../../src/lib/server/master/partners.ts';
import { addPrice, listPrices } from '../../src/lib/server/master/prices.ts';
import { listRouting, saveRouting } from '../../src/lib/server/master/routing.ts';
import { idOf, refuses, resetDb } from './helper.ts';

let actor: Actor;
beforeAll(async () => {
	actor = await resetDb();
});
const line = (child_id: number, more = {}) => ({ child_id, qty: '1', loss_pct: '0', start_date: '2026-01-01', is_active: true, ...more });

describe('BOM', () => {
	it('로스율과 실소요량을 DB에서 계산한다', async () => {
		const rows = await listBom(db(), await idOf('items', 'DK-100'));
		expect(rows.find((r) => r.child_code === 'SM-306')).toMatchObject({ qty: '4', loss_pct: '1', real_qty: '4.04' });
		const tree = await bomTree(db(), await idOf('items', 'DK-100'), '2026-06-01');
		expect(tree.filter((t) => t.level === 2)).toHaveLength(12);
	});
	it('순환과 자기 자신을 막는다', async () => {
		const [dk, sa] = [await idOf('items', 'DK-100'), await idOf('items', 'SA-110')];
		await refuses(saveBom(actor, { item_id: sa, rows: [line(dk)] }), /하위에 들어가/);
		await refuses(saveBom(actor, { item_id: sa, rows: [line(sa)] }), /자신/);
	});
	it('동시에 서로를 넣어도 순환이 생기지 않는다', async () => {
		const make = (code: string) =>
			saveItem(actor, { code, name: code, category: 'semi', unit: 'EA', procurement: 'make', issue_method: 'last', lot_mode: 'none', is_active: true });
		const [a, b] = [await make('LOOP-A'), await make('LOOP-B')];
		const done = await Promise.allSettled([
			saveBom(actor, { item_id: a, rows: [line(b)] }),
			saveBom(actor, { item_id: b, rows: [line(a)] })
		]);
		expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
	});
	it('사용기간이 겹치면 막고, 이어지면 저장한다', async () => {
		const [sa, glue] = [await idOf('items', 'SA-110'), await idOf('items', 'SM-302')];
		await refuses(saveBom(actor, { item_id: sa, rows: [line(glue, { start_date: '2027-01-01' })] }), /겹/);
		const old = (await listBom(db(), sa)).find((r) => r.child_code === 'SM-302')!;
		await saveBom(actor, { item_id: sa, rows: [{ ...old, end_date: '2026-12-31' }, line(glue, { start_date: '2027-01-01' })] });
	});
});

it('공정 순서를 맞바꾼다', async () => {
	const item_id = await idOf('items', 'DK-100');
	const [a, b] = await listRouting(db(), item_id);
	await saveRouting(actor, { item_id, rows: [{ ...a, seq: b.seq }, { ...b, seq: a.seq }] });
	expect((await listRouting(db(), item_id)).map((r) => r.id)).toEqual([b.id, a.id]);
});

it('다른 사람이 먼저 고치면 409', async () => {
	const item = (await listItems(db())).find((i) => i.code === 'RM-201')!;
	await saveItem(actor, { ...item, name: '합판 A' });
	await refuses(saveItem(actor, { ...item, name: '합판 B' }), /다른 사용자/, 409);
});

it('BOM에서 쓰는 품목은 재고 단위를 바꿀 수 없다', async () => {
	const item = (await listItems(db())).find((i) => i.code === 'RM-204')!;
	await refuses(saveItem(actor, { ...item, unit: 'EA' }), /재고 단위/);
});

it('외주처를 저장하면 외주처 창고가 생긴다', async () => {
	const id = await savePartner(actor, { code: 'O-009', name: '외주', is_subcontractor: true, is_active: true });
	const [row] = await db().execute(sql`select kind, is_active from warehouses where partner_id = ${id}`);
	expect(row).toEqual({ kind: 'subcontractor', is_active: true });
});

it('단가 이력의 종료일은 다음 이력의 전날이다', async () => {
	const keys = { partner_id: await idOf('partners', 'S-002'), item_id: await idOf('items', 'SM-309'), unit: 'SET', direction: 'purchase' };
	await addPrice(actor, { ...keys, start_date: '2026-03-01', price: '100' });
	await addPrice(actor, { ...keys, start_date: '2026-05-01', price: '120.5' });
	const mine = (await listPrices(db())).filter((p) => p.item_code === 'SM-309' && p.start_date >= '2026-03-01');
	expect(mine.map((p) => [p.price, p.end_date])).toEqual([['120.5', null], ['100', '2026-04-30']]);
});

it('변경 이력은 고치거나 지울 수 없다', async () => {
	await expect(db().update(audit_log).set({ action: 'x' })).rejects.toThrow();
	await expect(db().delete(audit_log)).rejects.toThrow();
	expect(await db().$count(audit_log)).toBeGreaterThan(50);
});

describe('엑셀', () => {
	/** 열 이름으로 값을 넣어 파일을 만든다. */
	const book = (sheets: Record<string, Record<string, unknown>[]>) =>
		writeXlsxFile(
			Object.entries(sheets).map(([sheet, rows]) => {
				const headers = SHEETS.find((s) => s.name === sheet)!.columns.map((c) => c.header);
				return { sheet, data: [headers, ...rows.map((r) => headers.map((h) => r[h] as string))] };
			}),
			{}
		).toBuffer();
	const item = (code: string, more = {}) => ({ 품목코드: code, 품목명: `=${code}`, 품목구분: '원자재', '재고 단위': 'EA', 조달구분: '구매', ...more });

	it('한 파일의 품목으로 BOM까지 저장하고 소수가 그대로다', async () => {
		const file = await book({
			품목: [item('X-1', { 조달구분: '생산', '자재 사용 방식': '최초 공정' }), item('X-2', { 안전재고: 0.1 })],
			'품목별 단위환산': [{ 품목코드: 'X-2', 단위: 'BOX', 환산값: 12 }],
			BOM: [{ 생산품코드: 'X-1', 부품코드: 'X-2', 소요량: 0.3, '로스율(%)': 1.5, 사용시작일: '2027-01-01' }]
		});
		expect(await importWorkbook(actor, file, () => true)).toEqual({ errors: [], counts: { 품목: 2, '품목별 단위환산': 1, BOM: 1 } });
		const [bom] = await listBom(db(), await idOf('items', 'X-1'));
		expect(bom).toMatchObject({ qty: '0.3', loss_pct: '1.5', real_qty: '0.3045' });
	});
	it('오류가 1건이면 아무것도 저장하지 않고 모든 오류를 알린다', async () => {
		const before = await db().$count(items);
		const file = await book({
			품목: [item('Y-1'), item('X-1'), item('Y-3', { 품목구분: '이상' })],
			BOM: [
				{ 생산품코드: 'X-1', 부품코드: 'Y-1', 소요량: 1, 사용시작일: '2027-01-01' },
				{ 생산품코드: 'X-1', 부품코드: '없음', 소요량: 1, 사용시작일: '2027-01-01' },
				{ 생산품코드: 'X-1', 부품코드: 'Y-3', 소요량: 1, 사용시작일: '2027-01-01' }
			]
		});
		const { errors } = await importWorkbook(actor, file, () => true);
		expect(errors.map((e) => [e.sheet, e.row, e.column])).toEqual([['품목', 4, '품목구분'], ['품목', 3, '품목코드'], ['BOM', 3, '부품코드']]);
		expect(await db().$count(items)).toBe(before);
	});
	it('기초재고를 확정된 재고 조정으로 만든다', async () => {
		const row = (more = {}) => ({ 일자: '2027-01-01', 창고코드: 'WH-01', 품목코드: 'RM-201', 수량: 5, ...more });
		const rows = [row(), row({ 로트번호: 'OLD-1', 유효기한: '2027-06-30' }), row({ 창고코드: 'WH-02', 품목코드: 'SM-302', 수량: 1.5 })];
		expect((await importWorkbook(actor, await book({ 기초재고: rows }), () => true)).counts).toEqual({ 기초재고: 3 });
		const made = await db().execute(sql`select d.status, d.remark, count(*)::int as lines from docs d join doc_lines l on l.doc_id = d.id group by d.id order by d.id`);
		expect([...made]).toEqual([{ status: 'confirmed', remark: '기초재고', lines: 2 }, { status: 'confirmed', remark: '기초재고', lines: 1 }]);
		const { errors } = await importWorkbook(actor, await book({ 기초재고: [row({ 창고코드: 'W' }), row({ 수량: -1 }), row()] }), () => true);
		expect(errors.map((e) => [e.row, e.column])).toEqual([[2, '창고코드'], [3, '수량']]);
		const twice = await importWorkbook(actor, await book({ 기초재고: [row({ 로트번호: 'A' }), row({ 로트번호: 'A' })] }), () => true);
		expect(twice.errors[0].message).toMatch(/두 번/);
	});
	it('시트마다 권한이 있어야 한다', async () => {
		const file = await book({ 품목: [item('Z-1')] });
		await refuses(importWorkbook(actor, file, (s) => s !== 'items'), /권한/, 403);
	});
	it('양식은 비어 있고, 열이 없으면 알린다', async () => {
		await refuses(importWorkbook(actor, await buildTemplate(), () => true), /내용이 없/);
		const bad = await writeXlsxFile([{ sheet: '품목', data: [['품목코드'], ['A']] }], {}).toBuffer();
		expect((await parseWorkbook(bad)).errors[0].message).toMatch(/열이 없/);
		await refuses(parseWorkbook(Buffer.from('x')), /읽을 수 없/);
	});
	it('"="로 시작하는 값을 수식으로 쓰지 않고, 품목 목록에 단가가 없다', async () => {
		const file = (await exportScreen(db(), 'items', new URL('http://x/'), true))!;
		const read = (await import('read-excel-file/node')).readSheet;
		const rows = await read(file);
		expect(rows.some((r) => r[1] === '=X-2')).toBe(true);
		expect(rows[0].join()).not.toMatch(/단가|금액/);
		expect(Object.keys((await listItems(db()))[0]).join()).not.toMatch(/price|amount/);
	});
});

import { eq } from 'drizzle-orm';
import type { DocKindId } from '../doc-kinds.ts';
import { db } from './db/index.ts';
import { defect_types, docs, items, partners, users, warehouses } from './db/schema.ts';
import { confirmDoc, saveDoc, type Who } from './docs/core.ts';
import { listSources } from './docs/queries.ts';
import { today } from './input.ts';

/** 예시 자료로 수주부터 출고까지 진행 중인 전표를 만든다. 날짜는 오늘을 기준으로 한다. */
export async function seedDemoDocs(): Promise<boolean> {
	if (await db().$count(docs)) return false;
	const [tester] = await db().select().from(users).where(eq(users.is_test, true));
	const who: Who = {
		actor: { userId: tester.id, source: 'cli' },
		access: { scope: 'write', price: true, confirm: true, approve: true, editOthers: true }
	};
	const codes = new Map<string, number>();
	// 외주처 창고의 코드는 거래처코드와 같으므로 거래처를 나중에 넣는다.
	for (const table of [warehouses, items, partners])
		for (const row of await db().select({ id: table.id, code: table.code }).from(table)) codes.set(row.code, row.id);
	const id = (code: string) => codes.get(code)!;
	const [defect] = await db().select().from(defect_types).orderBy(defect_types.code);
	const day = (offset: number) => new Date(Date.parse(today()) + offset * 86_400_000).toISOString().slice(0, 10);

	type Line = Record<string, unknown>;
	const doc = async (kind: DocKindId, doc_date: string, head: Line, lines: Line[], confirm = true) => {
		const saved = await saveDoc(who, kind, { doc_date, ...head, lines });
		if (confirm && !saved.confirmed) await confirmDoc(who, kind, saved.id, undefined);
		return saved;
	};
	/** 앞 전표의 남은 줄을 불러와 품목마다 수량을 바꾼다. */
	const load = async (kind: DocKindId, change: (row: Line) => Line | null, warehouse_id: number | null = null) =>
		(await listSources(db(), kind, { partner_id: null, warehouse_id, date: today(), price: true })).flatMap((row) => {
			const more = change(row);
			return more ? [{ ...row, ...more }] : [];
		});
	const [w1, w2] = [id('WH-01'), id('WH-02')];

	const START: [string, string][] = [
		['RM-201', '20'], ['RM-202', '30'], ['RM-203', '30'], ['RM-204', '200'], ['RM-205', '40'], ['RM-206', '60'],
		['SM-301', '200'], ['SM-302', '10'], ['SM-303', '5'], ['SM-304', '20'], ['SM-305', '40'], ['SM-306', '200'],
		['SM-307', '60'], ['SM-308', '4'], ['SM-309', '30']
	];
	await doc('stock_adjust', day(-25), { warehouse_id: w1, remark: '기초재고' }, START.map(([code, qty]) => ({ item_id: id(code), qty, reason: '기초재고' })));

	const shop = { partner_id: id('C-001') };
	await doc('sales_order', day(-22), shop, [{ item_id: id('DK-100'), qty: '5', due_date: day(-1) }]);
	await doc('sales_order', day(-12), shop, [{ item_id: id('DK-100'), qty: '10', due_date: day(5) }]);
	await doc('sales_order', day(-1), shop, [{ item_id: id('DK-100'), qty: '8', due_date: day(20) }], false);

	const wood = { partner_id: id('S-001') };
	const metal = { partner_id: id('S-002') };
	await doc('purchase_order', day(-21), wood, [
		{ item_id: id('RM-201'), qty: '40', due_date: day(-14) },
		{ item_id: id('RM-202'), qty: '40', due_date: day(-2) }
	]);
	await doc('purchase_order', day(-10), metal, [
		{ item_id: id('RM-204'), qty: '300', due_date: day(3) },
		{ item_id: id('SM-306'), qty: '2', unit: 'BOX', due_date: day(3) }
	]);
	await doc('purchase_order', day(-6), wood, [{ item_id: id('RM-203'), qty: '20', price: '15000', price_kind: 'provisional', due_date: day(4) }]);
	await doc('purchase_order', today(), metal, [{ item_id: id('RM-205'), qty: '100', due_date: day(10) }], false);
	await doc('receipt', day(-14), { ...wood, warehouse_id: w1 }, await load('receipt', (r) => (r.item_code === 'RM-201' ? {} : r.item_code === 'RM-202' ? { qty: '25' } : null)));
	await doc('receipt', day(-4), { ...metal, warehouse_id: w1 }, await load('receipt', (r) => (r.item_code === 'RM-204' ? { qty: '150' } : null)));
	await doc('inspection', day(-13), {}, await load('inspection', (r) => (r.item_code === 'RM-201' ? { qty: '37', bad_qty: '3', defect_type_id: defect.id } : r.item_code === 'RM-202' ? {} : null)));
	await doc('purchase_return', day(-12), { ...wood, warehouse_id: w1 }, await load('purchase_return', (r) => (r.item_code === 'RM-201' ? { qty: '2' } : null)));

	const welder = { partner_id: id('O-001'), warehouse_id: w1 };
	await doc('subcontract_order', day(-20), welder, [{ item_id: id('SA-120'), qty: '20', due_date: day(2) }]);
	await doc('supply_issue', day(-19), welder, await load('supply_issue', () => ({})));
	await doc('subcontract_receipt', day(-11), welder, await load('subcontract_receipt', () => ({ qty: '12' })));

	const make = async (code: string, qty: string, offset: number, to: number, steps: [string, string, string][]) => {
		const order = await doc('production_order', day(offset), { warehouse_id: w1, to_warehouse_id: to }, [{ item_id: id(code), qty, due_date: day(offset + 12) }]);
		for (const [step, good, bad] of steps)
			await doc('production_result', day(offset + 1), {}, await load('production_result', (r) =>
				r.source_no === order.no && r.step_name === step ? { qty: good, bad_qty: bad, defect_type_id: bad === '0' ? null : defect.id } : null));
	};
	await make('SA-110', '20', -12, w1, [['재단', '19', '1']]);
	await make('SA-130', '30', -11, w1, [['재단', '30', '0'], ['조립', '28', '2']]);
	await make('DK-100', '12', -8, w2, [['조립', '12', '0'], ['포장', '9', '0']]);
	await doc('inspection', day(-6), {}, await load('inspection', (r) => (r.item_code === 'DK-100' ? { qty: '7', bad_qty: '1', defect_type_id: defect.id } : null)));
	await doc('shipment', day(-5), { ...shop, warehouse_id: w2 }, (await load('shipment', () => ({ qty: '5' }))).slice(0, 1));
	await doc('stock_move', day(-3), { warehouse_id: w1, to_warehouse_id: w2 }, [{ item_id: id('SM-309'), qty: '5' }]);
	return true;
}

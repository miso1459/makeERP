import { eq } from 'drizzle-orm';
import type { Actor } from './audit.ts';
import { db } from './db/index.ts';
import { items, partners, users } from './db/schema.ts';
import { today } from './input.ts';
import { saveNotice } from './queries/notices.ts';
import { defectCodes, processCodes } from './master/codes.ts';
import { saveBom } from './master/bom.ts';
import { saveCompany } from './master/company.ts';
import { saveItem } from './master/items.ts';
import { savePartList } from './master/part-lists.ts';
import { savePartner } from './master/partners.ts';
import { addPrice } from './master/prices.ts';
import { saveRouting, saveStandard } from './master/routing.ts';
import { saveConversion, saveItemUnit } from './master/units.ts';
import { saveWarehouse } from './master/warehouses.ts';

const START = '2026-01-01';

/** 코드, 이름, 규격, 품목구분, 단위, 조달구분 */
const ITEMS = [
	['DK-100', '연습용 책상', '1000x600', 'product', 'EA', 'make'],
	['SA-110', '상판 반제품', '1000x600', 'semi', 'EA', 'make'],
	['SA-120', '다리 반제품', '', 'semi', 'EA', 'outsource'],
	['SA-130', '서랍 반제품', '', 'semi', 'EA', 'make'],
	['RM-201', '합판', '1220x2440x18', 'raw', '매', 'buy'],
	['RM-202', '마감 시트', '1220x2440', 'raw', '매', 'buy'],
	['RM-203', '얇은 합판', '1220x2440x9', 'raw', '매', 'buy'],
	['RM-204', '사각 파이프', '30x30', 'raw', 'M', 'buy'],
	['RM-205', '철판', '2T', 'raw', 'KG', 'buy'],
	['RM-206', '서랍 레일', '400', 'raw', 'SET', 'buy'],
	['SM-301', '가장자리 띠', '20mm', 'sub', 'M', 'buy'],
	['SM-302', '목공 접착제', '', 'sub', 'KG', 'buy'],
	['SM-303', '용접봉', '', 'sub', 'KG', 'buy'],
	['SM-304', '도료', '검정', 'sub', 'KG', 'buy'],
	['SM-305', '조립 나사 묶음', '', 'sub', 'SET', 'buy'],
	['SM-306', '높이조절 발', 'M8', 'sub', 'EA', 'buy'],
	['SM-307', '손잡이', '', 'sub', 'EA', 'buy'],
	['SM-308', '포장 상자', '', 'sub', 'EA', 'buy'],
	['SM-309', '완충재', '', 'sub', 'SET', 'buy']
] as const;

/** 생산품: [부품, 소요량, 로스율(%), 사급구분 또는 공정] */
const BOM: Record<string, [string, string, string, string][]> = {
	'SA-110': [
		['RM-201', '0.25', '5', ''],
		['RM-202', '0.5', '5', ''],
		['SM-301', '3.2', '3', ''],
		['SM-302', '0.1', '10', '']
	],
	'SA-120': [
		['RM-204', '4.5', '6', 'free'],
		['RM-205', '0.7', '10', 'free'],
		['SM-303', '0.05', '5', 'paid'],
		['SM-304', '0.2', '10', 'paid']
	],
	'SA-130': [
		['RM-203', '0.2', '8', ''],
		['RM-206', '1', '0', ''],
		['SM-302', '0.03', '10', ''],
		['SM-307', '1', '1', '']
	],
	'DK-100': [
		['SA-110', '1', '0', '조립'],
		['SA-120', '1', '0', '조립'],
		['SA-130', '2', '0', '조립'],
		['SM-305', '1', '2', '조립'],
		['SM-306', '4', '1', '조립'],
		['SM-308', '1', '1', '포장'],
		['SM-309', '1', '3', '포장']
	]
};

/** 화면을 바로 볼 수 있는 가상 자료. 실제 회사나 제품과 관계가 없다. */
export async function seedDemo(): Promise<boolean> {
	if (await db().$count(items)) return false;
	const [tester] = await db().select().from(users).where(eq(users.is_test, true));
	const actor: Actor = { userId: tester.id, source: 'cli' };
	const on = { is_active: true };

	await saveCompany(actor, { name: '연습 제조', ceo: '홍길동', phone: '02-000-0000' });
	for (const [code, name] of [['WH-01', '원자재 창고'], ['WH-02', '제품 창고']])
		await saveWarehouse(actor, { code, name, ...on });
	for (const [code, name] of [['P10', '재단'], ['P20', '조립'], ['P30', '포장']])
		await processCodes.save(actor, { code, name, ...on });
	for (const [code, name] of [['D01', '흠집'], ['D02', '치수 불량'], ['D03', '부품 누락']])
		await defectCodes.save(actor, { code, name, ...on });
	for (const [code, name, role] of [
		['C-001', '연습 가구점', 'is_customer'],
		['S-001', '연습 목재', 'is_supplier'],
		['S-002', '연습 철물', 'is_supplier'],
		['O-001', '연습 용접', 'is_subcontractor']
	])
		await savePartner(actor, { code, name, [role]: true, ...on });

	for (const [title, body, is_pinned] of [
		['MakeERP를 연습용으로 열었습니다', '들어 있는 품목과 전표는 모두 가상 자료입니다.\n마음껏 고치고 지워 보세요.', true],
		['월말 재고실사 안내', '매월 마지막 근무일에 재고실사를 합니다.\n실사를 마친 뒤 월 재고 마감을 합니다.', false]
	] as const)
		await saveNotice(actor, { title, body, is_pinned, posted_on: today() });

	const processes = await processCodes.list(db());
	const processId = (name: string) => processes.find((p) => p.name === name)!.id;
	const rowsOf = (names: readonly string[]) => names.map((name, i) => ({ seq: (i + 1) * 10, process_id: processId(name) }));
	const standard = await saveStandard(actor, { name: '재단·조립', rows: rowsOf(['재단', '조립']), ...on });

	const ids = new Map<string, number>();
	for (const [code, name, spec, category, unit, procurement] of ITEMS)
		ids.set(
			code,
			await saveItem(actor, {
				code,
				name,
				spec,
				category,
				unit,
				procurement,
				issue_method: code === 'DK-100' ? 'by_process' : 'last',
				lot_mode: category === 'sub' ? 'none' : 'auto',
				lot_date_format: 'YYMMDD',
				lot_use_seq: true,
				inspect_in: category === 'raw',
				inspect_final: category === 'product',
				allow_negative: category === 'sub',
				standard_routing_id: code === 'SA-130' ? standard : '',
				...on
			})
		);

	await saveConversion(actor, { unit: 'DOZEN', factor: '12', base_unit: 'EA' });
	await saveItemUnit(actor, { item_id: ids.get('SM-306'), unit: 'BOX', factor: '100' });
	for (const [code, names] of [
		['SA-110', ['재단']],
		['DK-100', ['조립', '포장']]
	] as const)
		await saveRouting(actor, {
			item_id: ids.get(code),
			rows: rowsOf(names)
		});

	for (const [parent, lines] of Object.entries(BOM))
		await saveBom(actor, {
			item_id: ids.get(parent),
			rows: lines.map(([child, qty, loss_pct, extra]) => ({
				child_id: ids.get(child),
				qty,
				loss_pct,
				supply: parent === 'SA-120' ? extra : '',
				process_key: parent === 'DK-100' ? `${processId(extra)}/1` : '',
				start_date: START,
				...on
			}))
		});

	const allPartners = await db().select().from(partners);
	const partnerId = (code: string) => allPartners.find((p) => p.code === code)!.id;
	await savePartList(actor, {
		partner_id: partnerId('O-001'),
		item_id: ids.get('SA-120'),
		...on,
		rows: BOM['SA-120'].map(([child, qty, loss_pct, supply]) => ({
			child_id: ids.get(child),
			qty,
			loss_pct,
			supply,
			start_date: START
		}))
	});

	for (const [partner, item, unit, direction, price] of [
		['C-001', 'DK-100', 'EA', 'sale', '180000'],
		['S-001', 'RM-201', '매', 'purchase', '32000'],
		['S-001', 'RM-202', '매', 'purchase', '21000'],
		['S-001', 'RM-203', '매', 'purchase', '14000'],
		['S-002', 'RM-204', 'M', 'purchase', '3100'],
		['S-002', 'RM-205', 'KG', 'purchase', '1900'],
		['S-002', 'RM-206', 'SET', 'purchase', '4500'],
		['S-002', 'SM-306', 'BOX', 'purchase', '25000'],
		['O-001', 'SA-120', 'EA', 'purchase', '28000'],
		['O-001', 'SM-303', 'KG', 'sale', '5200'],
		['O-001', 'SM-304', 'KG', 'sale', '9800']
	])
		await addPrice(actor, {
			partner_id: partnerId(partner),
			item_id: ids.get(item),
			unit,
			direction,
			start_date: START,
			price
		});
	return true;
}

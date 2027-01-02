import { moduleName, SCREENS, screenPath, type ScreenId } from './screens.ts';

/** 전표 종류의 유일한 목록. 번호, 권한, 화면, 서버 처리가 함께 쓴다. */
export type DocKind = {
	id: string;
	name: string;
	/** 전표번호 머리 */
	prefix: string;
	screen: ScreenId;
	/** 시스템설정의 자동확정 목록에 보일 설명과 처음 값. 없으면 저장하면 늘 확정한다. */
	auto?: { effect: string; on: boolean };
	/** 일괄 처리 단추의 이름 */
	batch?: string;
	date: string;
	/** 거래처를 고르는 전표: 이름과 거래처 구분 */
	partner?: { label: string; role: string };
	/** 창고 이름. 받는 창고가 있으면 둘째 */
	warehouses?: [string, string?];
	price?: 'purchase' | 'sale';
	/** 금액이 있는 줄만 보이는 전표(발주, 수주, 입고, 출고, 반품) */
	dueDate?: boolean;
	/** 잔량이 있는 전표 */
	order?: boolean;
	print?: string;
};

export const DOC_KINDS = [
	{ id: 'stock_adjust', name: '재고 조정', prefix: 'AD', screen: 'adjust', auto: { effect: '재고를 조정 후 수량으로 맞춤', on: false }, date: '조정일', warehouses: ['창고'] },
	{ id: 'stock_count', name: '실사', prefix: 'CT', screen: 'count', auto: { effect: '재고를 실사 수량으로 맞춤', on: false }, date: '실사일', warehouses: ['창고'] },
	{
		id: 'stock_move', name: '창고 이동', prefix: 'MV', screen: 'move', date: '이동일',
		warehouses: ['보내는 창고', '받는 창고'], auto: { effect: '창고 사이의 재고 이동', on: true }
	},
	{
		id: 'purchase_order', name: '자재 발주', prefix: 'PO', screen: 'purchase-orders', auto: { effect: '입고할 수 있음', on: false }, date: '발주일',
		partner: { label: '공급처', role: 'supplier' }, price: 'purchase', dueDate: true, order: true, print: '발주서'
	},
	{
		id: 'receipt', name: '입고', prefix: 'RC', screen: 'receipts', batch: '일괄 입고', date: '입고일',
		partner: { label: '공급처', role: 'supplier' }, warehouses: ['입고 창고'], price: 'purchase',
		auto: { effect: '재고가 늘어남', on: true }
	},
	{
		id: 'purchase_return', name: '매입 반품', prefix: 'PR', screen: 'purchase-returns', batch: '일괄 반품', date: '반품일',
		partner: { label: '업체', role: 'supplier,subcontractor' }, warehouses: ['나가는 창고'], price: 'purchase',
		auto: { effect: '재고에서 차감', on: true }
	},
	{
		id: 'subcontract_order', name: '외주 발주', prefix: 'SO', screen: 'sub-orders', auto: { effect: '사급대상 생성, 입고할 수 있음', on: false }, date: '발주일',
		partner: { label: '외주처', role: 'subcontractor' }, price: 'purchase', dueDate: true, order: true, print: '외주 발주서'
	},
	{
		id: 'supply_issue', name: '사급출고', prefix: 'SI', screen: 'supply-issues', date: '출고일',
		partner: { label: '외주처', role: 'subcontractor' }, warehouses: ['보내는 창고'], price: 'sale',
		auto: { effect: '외주처로 재고 이동', on: true }
	},
	{
		id: 'subcontract_receipt', name: '외주 입고', prefix: 'SR', screen: 'sub-receipts', batch: '일괄 외주입고', date: '입고일',
		partner: { label: '외주처', role: 'subcontractor' }, warehouses: ['입고 창고'], price: 'purchase',
		auto: { effect: '재고가 늘고 무상 자재 차감', on: true }
	},
	{
		id: 'production_order', name: '제조오더', prefix: 'MO', screen: 'work-orders', date: '오더일',
		warehouses: ['자재 창고', '입고 창고'], dueDate: true, order: true, auto: { effect: '공정별 사용량 생성', on: true }
	},
	{ id: 'production_result', name: '공정 실적', prefix: 'PD', screen: 'results', date: '실적일' },
	{ id: 'inspection', name: '검사', prefix: 'IN', screen: 'inspections', date: '검사일' },
	{ id: 'disposal', name: '불량 처리', prefix: 'DF', screen: 'disposals', auto: { effect: '불량 재고 폐기나 합격 전환', on: false }, date: '처리일', warehouses: ['창고'] },
	{
		id: 'sales_order', name: '수주', prefix: 'OR', screen: 'sales-orders', auto: { effect: '출고할 수 있음', on: false }, date: '수주일',
		partner: { label: '고객', role: 'customer' }, price: 'sale', dueDate: true, order: true
	},
	{
		id: 'shipment', name: '출고', prefix: 'SH', screen: 'shipments', batch: '일괄 출고', date: '출고일',
		partner: { label: '고객', role: 'customer' }, warehouses: ['출고 창고'], price: 'sale', print: '거래명세서',
		auto: { effect: '재고에서 차감', on: true }
	},
	{
		id: 'sales_return', name: '매출 반품', prefix: 'RT', screen: 'sales-returns', batch: '일괄 반품', date: '반품일',
		partner: { label: '고객', role: 'customer' }, warehouses: ['들어오는 창고'], price: 'sale',
		auto: { effect: '불량 재고로 입고', on: true }
	}
] as const satisfies readonly DocKind[];

export type DocKindId = (typeof DOC_KINDS)[number]['id'];
export const docKind = (id: string): DocKind & { id: DocKindId } => DOC_KINDS.find((k) => k.id === id)!;
export const docKindOf = (screen: string) =>
	DOC_KINDS.find((k) => k.screen === screen) as (DocKind & { id: DocKindId }) | undefined;

/** 시스템설정에서 자동확정을 고르는 전표 */
export const AUTO_CONFIRM = (DOC_KINDS as readonly DocKind[])
	.filter((k) => k.auto)
	.map((k) => ({ id: k.id as DocKindId, name: k.name, module: moduleName(SCREENS.find((s) => s.id === k.screen)!.module), ...k.auto! }));
/** 저장하면 바로 확정하는 전표인지. 설정에 없는 종류는 처음 값을 쓴다. */
export const isAuto = (kind: DocKindId, settings: Record<string, boolean>) => {
	const { auto } = docKind(kind);
	return !auto || (settings[kind] ?? auto.on);
};

/** 조회 화면의 행에서 전표로 가는 주소. 그 전표 화면을 열 수 없으면 없다. */
export function docHref(row: Record<string, unknown> | null, screens: readonly string[]): string | undefined {
	const kind = row && DOC_KINDS.find((k) => k.id === (row.doc_kind ?? ORDER_OF[String(row.no).slice(0, 2)]));
	if (!kind || !row.doc_id || !screens.includes(kind.screen)) return undefined;
	const screen = SCREENS.find((s) => s.id === kind.screen)!;
	return `${screenPath(screen)}?id=${row.doc_id}`;
}
const ORDER_OF: Record<string, DocKindId> = Object.fromEntries(DOC_KINDS.map((k) => [k.prefix, k.id]));

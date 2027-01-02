import {
	CHECK_KIND, CLOSING_KIND, DISPOSAL, DOC_STATUS, PRICE_KIND, STOCK_STATE, SUPPLY, choices, type Choice, type Col
} from './columns.ts';
import { docKind, type DocKindId } from './doc-kinds.ts';

/** 전표 목록 열. 단가를 볼 수 없으면 금액 열이 없다. */
export function docListColumns(kind: DocKindId, price: boolean): Col[] {
	const def = docKind(kind);
	return [
		{ field: 'no', header: '전표번호', width: 135 },
		{ field: 'doc_date', header: def.date, width: 115, type: 'date', align: 'center' },
		{ field: 'status', header: '상태', width: 90, align: 'center', choices: DOC_STATUS },
		...(def.partner ? [{ field: 'partner_name', header: def.partner.label, width: 170 }] : []),
		...(def.warehouses ? [{ field: 'warehouse_name', header: def.warehouses[0], width: 130 }] : []),
		...(def.warehouses?.[1] ? [{ field: 'to_warehouse_name', header: def.warehouses[1], width: 130 }] : []),
		{ field: 'item_text', header: '품목', width: 230 },
		{ field: 'qty', header: '수량', width: 100, type: 'number', as: 'qty', sum: true },
		...(def.price && price ? [{ field: 'amount', header: '금액', width: 120, type: 'number', as: 'amount', sum: true } as Col] : []),
		...(def.price && def.order && price
			? [{ field: 'price_kind', header: '단가구분', width: 105, align: 'center', choices: PRICE_KIND } as Col]
			: []),
		...(def.dueDate ? [{ field: 'due_date', header: kind === 'production_order' ? '예정일' : '납기', width: 115, type: 'date', align: 'center' } as Col] : []),
		{ field: 'created_name', header: '작성자', width: 110 },
		{ field: 'remark', header: '비고', width: 160 }
	];
}

type Row = Record<string, unknown>;
const hasLot = (row: Row) => row.lot_mode !== 'none';
const noSource = (row: Row) => !row.source_line_id;

const ITEM: Col[] = [
	{ field: 'item_code', header: '품목코드', width: 120 },
	{ field: 'item_name', header: '품목명', width: 190 }
];
const SPEC: Col = { field: 'spec', header: '규격', width: 120 };
const SOURCE: Col = { field: 'source_no', header: '원전표', width: 135 };
const UNIT: Col = { field: 'unit', header: '단위', width: 75, align: 'center' };
const LEFT: Col = { field: 'left_qty', header: '잔량', width: 95, type: 'number', as: 'qty', sum: true };
const QTY: Col = { field: 'qty', header: '수량', width: 100, type: 'number', as: 'qty', sum: true, edit: true, required: true };
const LOT: Col = { field: 'lot_no', header: '로트번호', width: 135, edit: hasLot };
const REMARK: Col = { field: 'remark', header: '비고', width: 160, edit: true };
const DUE: Col = { field: 'due_date', header: '납기', width: 125, type: 'date', align: 'center', edit: true };
const STATE: Col = {
	field: 'stock_state', header: '재고 상태', width: 105, align: 'center', edit: true,
	choices: STOCK_STATE.filter((c) => c.value === 'ok' || c.value === 'bad')
};
const price = (edit: Col['edit']): Col[] => [
	{ field: 'price', header: '단가', width: 105, type: 'number', as: 'price', edit },
	{ field: 'amount', header: '금액', width: 115, type: 'number', as: 'amount', sum: true }
];
const ORDER_PRICE: Col[] = [
	price(true)[0],
	{ field: 'price_kind', header: '단가구분', width: 105, align: 'center', choices: PRICE_KIND, edit: true },
	price(true)[1]
];

/** 전표 줄의 열 */
export function docLineColumns(kind: DocKindId, { price: show, defects }: { price: boolean; defects: readonly Choice[] }): Col[] {
	const bad = (good: string, no: string): Col[] => [
		{ ...QTY, header: good },
		{ field: 'bad_qty', header: no, width: 100, type: 'number', as: 'qty', sum: true, edit: true },
		{ field: 'defect_type_id', header: '불량 유형', width: 130, align: 'center', choices: defects, edit: true }
	];
	const columns = (): Col[] => {
		switch (kind) {
			case 'stock_adjust':
			case 'stock_count':
				return [
					...ITEM, SPEC, UNIT, STATE, LOT,
					{ field: 'system_qty', header: '전산 수량', width: 105, type: 'number', as: 'qty', sum: true },
					{ ...QTY, header: kind === 'stock_count' ? '실사 수량' : '조정 후 수량', width: 120 },
					{ field: 'diff_qty', header: '차이', width: 95, type: 'number', as: 'qty', sum: true },
					...(kind === 'stock_adjust' ? [{ field: 'reason', header: '사유', width: 200, edit: true, required: true }] : []),
					REMARK
				];
			case 'stock_move':
				return [...ITEM, SPEC, UNIT, STATE, LOT, LEFT, QTY, REMARK];
			case 'purchase_order':
			case 'subcontract_order':
			case 'sales_order':
				return [...ITEM, SPEC, { ...UNIT, edit: true }, QTY, ...ORDER_PRICE, DUE, LEFT, REMARK];
			case 'receipt':
			case 'subcontract_receipt':
				return [
					SOURCE, ...ITEM, UNIT, LEFT, QTY, ...price(false), LOT,
					{ field: 'vendor_lot', header: '업체 로트번호', width: 135, edit: true },
					{ field: 'expiry', header: '유효기한', width: 125, type: 'date', align: 'center', edit: hasLot },
					REMARK
				];
			case 'purchase_return':
				return [
					SOURCE, ...ITEM, UNIT, LEFT, QTY, STATE, { ...LOT, edit: (r) => hasLot(r) && noSource(r) }, ...price(noSource),
					{ field: 'return_free', header: '무상 자재', width: 115, align: 'center', choices: choices({ true: ['되돌림', 'info'], false: '되돌리지 않음' }) },
					REMARK
				];
			case 'supply_issue':
				return [
					SOURCE, ...ITEM, UNIT,
					{ field: 'supply', header: '사급구분', width: 105, align: 'center', choices: SUPPLY, edit: (r) => !r.part_id, required: true },
					LEFT, QTY, LOT, ...price(false), REMARK
				];
			case 'production_order':
				return [SOURCE, ...ITEM, SPEC, UNIT, QTY, { ...DUE, header: '예정일' }, LEFT, REMARK];
			case 'production_result':
				return [SOURCE, ...ITEM, { field: 'step_name', header: '공정', width: 110 }, UNIT, LEFT, ...bad('양품', '불량'), REMARK];
			case 'inspection':
				return [
					{ field: 'check', header: '검사', width: 80, align: 'center', choices: CHECK_KIND },
					SOURCE, { field: 'request_date', header: '검사요청일', width: 115, type: 'date', align: 'center' },
					...ITEM, { field: 'step_name', header: '공정', width: 100 }, { ...LOT, edit: false }, UNIT, LEFT,
					...bad('합격', '불합격'), REMARK
				];
			case 'disposal':
				return [
					...ITEM, UNIT, LOT, LEFT, QTY,
					{ field: 'disposal', header: '처리 방법', width: 115, align: 'center', choices: DISPOSAL, edit: true, required: true },
					{ field: 'reason', header: '사유', width: 180, edit: true }, REMARK
				];
			case 'shipment':
				return [
					SOURCE, ...ITEM, UNIT, LEFT, { field: 'request_qty', header: '검사 요청', width: 105, type: 'number', as: 'qty', sum: true }, QTY, LOT,
					...price(false), { field: 'used_lots', header: '나간 로트', width: 170 }, REMARK
				];
			case 'sales_return':
				return [SOURCE, ...ITEM, UNIT, LEFT, QTY, LOT, ...price(noSource), REMARK];
		}
	};
	return show ? columns() : columns().filter((c) => !['price', 'price_kind', 'amount'].includes(c.field));
}

/** 불러오기 창의 열 */
export function sourceColumns(kind: DocKindId): Col[] {
	const stock = ['disposal', 'stock_move', 'stock_adjust', 'stock_count'].includes(kind);
	return [
		...(stock
			? [{ ...STATE, edit: false }]
			: [
					...(kind === 'inspection' ? [{ field: 'check', header: '검사', width: 80, align: 'center', choices: CHECK_KIND } as Col] : []),
					{ ...SOURCE, header: '전표번호' },
					{ field: 'doc_date', header: kind === 'inspection' ? '검사요청일' : '전표일', width: 115, type: 'date', align: 'center' } as Col,
					...(docKind(kind).partner || kind === 'production_order' || kind === 'inspection'
						? [{ field: 'partner_name', header: '거래처', width: 140 }]
						: [])
				]),
		...ITEM,
		...(kind === 'production_result' || kind === 'inspection' ? [{ field: 'step_name', header: '공정', width: 90 }] : []),
		...(kind === 'supply_issue' ? [{ field: 'supply', header: '사급구분', width: 90, align: 'center', choices: SUPPLY } as Col] : []),
		...(stock || kind === 'inspection' || kind === 'purchase_return' ? [{ field: 'lot_no', header: '로트번호', width: 130 }] : []),
		UNIT,
		{ ...LEFT, header: stock ? '재고' : '잔량' },
		...(stock || kind === 'inspection' ? [] : [{ ...DUE, edit: false }])
	];
}

/** 일괄 처리 화면의 열 */
export function batchColumns(kind: DocKindId): Col[] {
	const back = kind.endsWith('_return');
	const inbound = kind === 'receipt' || kind === 'subcontract_receipt';
	return [
		{ field: 'checked', header: '선택', width: 50, align: 'center', type: 'check' },
		SOURCE,
		...(back ? [] : [{ ...DUE, width: 110, edit: false }]),
		{ field: 'partner_name', header: docKind(kind).partner!.label, width: 125 },
		...ITEM,
		UNIT,
		LEFT,
		...(kind === 'shipment' ? [{ field: 'stock', header: '가용 재고', width: 105, type: 'number', as: 'qty' } as Col] : []),
		{ ...QTY, header: back ? '반품 수량' : kind === 'shipment' ? '출고 수량' : '입고 수량', width: 115 },
		{ field: 'draft_qty', header: '작성 중', width: 90, type: 'number', as: 'qty', sum: true },
		...(kind === 'purchase_return' ? [STATE] : []),
		{ ...LOT, edit: kind === 'purchase_return' ? false : hasLot },
		...(inbound
			? [
					{ field: 'vendor_lot', header: '업체 로트번호', width: 135, edit: true },
					{ field: 'expiry', header: '유효기한', width: 125, type: 'date', align: 'center', edit: hasLot } as Col
				]
			: []),
		{ field: 'doc_date', header: '원전표일', width: 110, type: 'date', align: 'center' },
		REMARK
	];
}
export const BATCH_NOTE: Partial<Record<DocKindId, string>> = {
	receipt: '아직 입고하지 않은 발주를 골라 한 번에 입고합니다.',
	subcontract_receipt: '아직 입고하지 않은 외주 발주를 골라 한 번에 입고합니다.',
	shipment: '아직 출고하지 않은 수주를 골라 한 번에 출고합니다.',
	purchase_return: '입고한 자재와 외주 가공품을 골라 한 번에 반품합니다.',
	sales_return: '출고한 제품을 골라 한 번에 반품받습니다.'
};

/** 불러오기 단추의 이름. 없으면 품목을 직접 넣는다. */
export const SOURCE_NAME: Partial<Record<DocKindId, string>> = {
	receipt: '발주 불러오기',
	subcontract_receipt: '외주 발주 불러오기',
	supply_issue: '사급대상 불러오기',
	purchase_return: '입고 불러오기',
	shipment: '수주 불러오기',
	sales_return: '출고 불러오기',
	production_order: '수주 불러오기',
	production_result: '공정 불러오기',
	inspection: '검사 대기 불러오기',
	disposal: '불량 재고 불러오기',
	stock_move: '재고 불러오기',
	stock_adjust: '재고 불러오기',
	stock_count: '재고 불러오기'
};
/** 행추가로 품목을 직접 넣을 수 있는 전표와, 고를 수 있는 조달구분 */
export const ITEM_FILTER: Partial<Record<DocKindId, string>> = {
	stock_adjust: '',
	stock_count: '',
	stock_move: '',
	purchase_order: 'buy',
	subcontract_order: 'outsource',
	sales_order: '',
	production_order: 'make,outsource',
	supply_issue: '',
	purchase_return: '',
	sales_return: '',
	disposal: ''
};

export const CLOSING_SCREENS = {
	'purchase-closing': { kind: 'purchase', partner: '공급처', plus: '입고', back: '반품' },
	'sub-closing': { kind: 'subcontract', partner: '외주처', plus: '외주 입고', back: '반품' },
	'sales-closing': { kind: 'sales', partner: '고객', plus: '출고', back: '반품' }
} as const;
export const PROVISIONAL_SCREENS = { provisional: 'purchase', 'sales-provisional': 'sale' } as const;

const MONTH: Col = { field: 'month', header: '마감월', width: 95, align: 'center' };
const won = (field: string, header: string, width = 125, sum = true): Col => ({ field, header, width, type: 'number', as: 'amount', sum });
export const closingColumns = (screen: keyof typeof CLOSING_SCREENS): Col[] => {
	const { partner, plus, back } = CLOSING_SCREENS[screen];
	return [
		MONTH,
		{ field: 'partner_code', header: `${partner}코드`, width: 115 },
		{ field: 'partner_name', header: partner, width: 180 },
		won('in_amount', plus),
		won('return_amount', back),
		...(screen === 'sub-closing' ? [won('paid_amount', '유상사급'), won('carry_in', '전월 이월', 125, false)] : []),
		won('amount', screen === 'sales-closing' ? '매출 금액' : '매입 금액'),
		...(screen === 'sub-closing' ? [won('carry_out', '차월 이월', 125, false)] : []),
		{ field: 'remark', header: '비고', width: 160 }
	];
};
export const AMOUNT_COLUMNS: Col[] = [
	MONTH,
	{ field: 'kind', header: '마감 구분', width: 105, align: 'center', choices: CLOSING_KIND },
	{ field: 'partner_code', header: '거래처코드', width: 115 },
	{ field: 'partner_name', header: '거래처', width: 160 },
	{ field: 'biz_no', header: '사업자번호', width: 125 },
	{ field: 'no', header: '전표번호', width: 135 },
	{ field: 'doc_date', header: '전표일', width: 115, type: 'date', align: 'center' },
	...ITEM,
	SPEC,
	UNIT,
	{ ...QTY, edit: false, required: false, sum: false },
	...price(false)
];

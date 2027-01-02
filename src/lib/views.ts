import type { Audit } from './components/AuditCell.svelte';
import { PROCUREMENT, STOCK_STATE, choices, type Choice, type Col } from './columns.ts';
import { AMOUNT_COLUMNS } from './doc-columns.ts';
import type { NumberKind } from './formats.ts';
import { DOC_KINDS } from './doc-kinds.ts';

/** 조회만 하는 화면의 열과 조건. 화면 하나가 모두 그린다. */
export type View = {
	columns: readonly Col[];
	/** 찾는 말을 찾을 열 */
	search: string[];
	filters?: { field: string; label: string; choices: readonly Choice[] }[];
	/** 기간 조건: 날짜나 마감월 */
	period?: 'date' | 'month';
	note?: string;
	/** 줄이 기록 하나일 때 등록·수정 정보를 보인다. */
	audit?: true | ((row: Record<string, unknown>) => Audit);
	empty: string;
};

const ITEM: Col[] = [
	{ field: 'item_code', header: '품목코드', width: 120 },
	{ field: 'item_name', header: '품목명', width: 190 }
];
const UNIT: Col = { field: 'unit', header: '단위', width: 75, align: 'center' };
const num = (field: string, header: string, width = 100, as: NumberKind = 'qty'): Col => ({ field, header, width, type: 'number', as });
/** 하단에 합계를 보이는 숫자 열 */
const total = (...args: Parameters<typeof num>): Col => ({ ...num(...args), sum: true });
const day = (field: string, header: string): Col => ({ field, header, width: 115, type: 'date', align: 'center' });
const KIND = DOC_KINDS.map((k) => ({ value: k.id, label: k.name }));
/** 수불은 더하기만 하므로 처리한 사람과 시각이 전부다. */
const appended = (r: Record<string, unknown>): Audit => {
	const [name, at] = [r.created_by as string | null, r.created_at as string];
	return { created_name: name, created_at: at, modified_name: name, modified_at: at };
};
const STATES = [total('ok', '가용'), total('wait', '검사대기'), total('bad', '불량'), total('hold', '출하대기')];

const STOCK_ALERT = choices({ minus: ['마이너스', 'bad'], short: ['안전재고 부족', 'warn'], ok: '' });
const LOT_ALERT = choices({ expired: ['기한 지남', 'bad'], soon: ['30일 이내', 'warn'], none: ['미지정', 'bad'], ok: '' });
const DUE_ALERT = choices({ late: ['지남', 'bad'], soon: ['7일 이내', 'warn'], ok: '' });
export const PROGRESS = choices({ open: ['진행', 'info'], late: ['지연', 'bad'], done: ['완료', 'ok'], closed: '끝냄' });
const shown = (list: readonly Choice[]) => list.filter((c) => c.label);

const openLines = (partner: string, kinds: boolean): View => ({
	columns: [
		day('due_date', '납기'),
		{ field: 'alert', header: '납기 상태', width: 105, align: 'center', choices: DUE_ALERT },
		...(kinds ? [{ field: 'doc_kind', header: '구분', width: 105, align: 'center', choices: KIND } as Col] : []),
		{ field: 'no', header: '전표번호', width: 135 },
		day('doc_date', kinds ? '발주일' : '수주일'),
		{ field: 'partner_name', header: partner, width: 160 },
		...ITEM,
		UNIT,
		total('qty', kinds ? '발주 수량' : '수주 수량', 110),
		total('done_qty', kinds ? '입고 수량' : '출고 수량', 110),
		total('left_qty', '잔량'),
		...(kinds ? [] : [num('ok', '가용 재고', 110)]),
		total('left_amount', '잔량 금액', 120, 'amount')
	],
	search: ['no', 'partner_name', 'item_code', 'item_name'],
	filters: [{ field: 'alert', label: '납기', choices: shown(DUE_ALERT) }],
	audit: true,
	empty: '남은 수량이 없습니다.'
});

export const VIEWS = {
	'on-hand': {
		columns: [
			...ITEM,
			{ field: 'spec', header: '규격', width: 120 },
			{ field: 'warehouse_name', header: '창고', width: 140 },
			UNIT,
			...STATES,
			total('total', '합계'),
			num('safety_stock', '안전재고', 105),
			{ field: 'alert', header: '알림', width: 130, align: 'center', choices: STOCK_ALERT }
		],
		search: ['item_code', 'item_name', 'warehouse_name'],
		filters: [{ field: 'alert', label: '알림', choices: shown(STOCK_ALERT) }],
		note: '안전재고는 모든 창고의 가용 재고를 더해 비교합니다.',
		empty: '움직인 재고가 없습니다.'
	},
	ledger: {
		columns: [
			day('date', '수불일'),
			{ field: 'no', header: '전표번호', width: 135 },
			{ field: 'doc_kind', header: '전표', width: 105, align: 'center', choices: KIND },
			...ITEM,
			{ field: 'warehouse_name', header: '창고', width: 130 },
			{ field: 'state', header: '상태', width: 95, align: 'center', choices: STOCK_STATE },
			{ field: 'lot_no', header: '로트번호', width: 125 },
			total('qty', '증감'),
			UNIT,
			{ field: 'note', header: '구분', width: 90, align: 'center', choices: choices({ reverse: ['취소', 'bad'], offset: ['상계', 'info'] }) },
			{ field: 'partner_name', header: '거래처', width: 140 },
			{ field: 'created_by', header: '처리한 사람', width: 110 },
			{ field: 'created_at', header: '처리 시각', width: 150, type: 'datetime', align: 'center' }
		],
		search: ['no', 'item_code', 'item_name', 'warehouse_name', 'lot_no'],
		filters: [{ field: 'state', label: '상태', choices: STOCK_STATE }],
		period: 'date',
		note: '최근 2만 건까지 보입니다. 기간을 줄이면 더 정확하게 볼 수 있습니다.',
		audit: appended,
		empty: '이 기간에 움직인 재고가 없습니다.'
	},
	lots: {
		columns: [
			...ITEM,
			{ field: 'warehouse_name', header: '창고', width: 140 },
			{ field: 'lot_no', header: '로트번호', width: 135 },
			day('made_date', '생성일'),
			day('expiry', '유효기한'),
			{ field: 'alert', header: '알림', width: 110, align: 'center', choices: LOT_ALERT },
			UNIT,
			...STATES
		],
		search: ['item_code', 'item_name', 'lot_no', 'warehouse_name'],
		filters: [{ field: 'alert', label: '알림', choices: shown(LOT_ALERT) }],
		note: '미지정은 로트가 모자라 번호 없이 차감한 수량입니다. 로트가 들어오면 저절로 메워집니다.',
		empty: '로트가 있는 재고가 없습니다.'
	},
	'sub-stock': {
		columns: [
			{ field: 'partner_name', header: '외주처', width: 170 },
			...ITEM,
			{ field: 'spec', header: '규격', width: 120 },
			UNIT,
			...STATES.slice(0, 3),
			total('total', '합계')
		],
		search: ['partner_name', 'item_code', 'item_name'],
		note: '무상으로 보낸 자재 가운데 아직 가공품으로 들어오지 않은 수량입니다.',
		empty: '외주처에 남은 자재가 없습니다.'
	},
	'open-orders': openLines('업체', true),
	due: openLines('고객', false),
	progress: {
		columns: [
			{ field: 'no', header: '제조오더', width: 135 },
			{ field: 'status', header: '상태', width: 85, align: 'center', choices: PROGRESS },
			day('due_date', '예정일'),
			...ITEM,
			num('order_qty', '오더 수량', 110),
			{ field: 'step_name', header: '공정', width: 110 },
			num('good', '양품'),
			num('bad', '불량'),
			num('passed', '검사 합격', 110),
			num('left', '넣을 수 있는 수량', 150),
			{ field: 'percent', header: '진행률(%)', width: 110, type: 'number' },
			num('order_left', '오더 잔량', 110)
		],
		search: ['no', 'item_code', 'item_name', 'step_name'],
		filters: [{ field: 'status', label: '상태', choices: PROGRESS }],
		audit: true,
		empty: '확정한 제조오더가 없습니다.'
	},
	'purchase-amounts': {
		columns: AMOUNT_COLUMNS,
		search: ['partner_code', 'partner_name', 'no', 'item_code', 'item_name'],
		period: 'month',
		note: '매입 마감에 넣은 줄입니다. 외주는 유상사급과 이월 금액도 한 줄씩 나오며, 모두 더하면 매입 금액입니다.',
		audit: true,
		empty: '이 기간에 마감한 매입이 없습니다.'
	},
	'sales-amounts': {
		columns: AMOUNT_COLUMNS.filter((c) => c.field !== 'kind'),
		search: ['partner_code', 'partner_name', 'no', 'item_code', 'item_name'],
		period: 'month',
		note: '매출 마감에 넣은 줄입니다. 모두 더하면 매출 금액입니다.',
		audit: true,
		empty: '이 기간에 마감한 매출이 없습니다.'
	}
} satisfies Record<string, View>;
export type ViewId = keyof typeof VIEWS;
/** 단가를 볼 수 없으면 금액 열을 뺀다. */
export const viewColumns = (id: ViewId, price: boolean): Col[] =>
	(VIEWS[id] as View).columns.filter((c) => price || !/price|amount/.test(c.field));

export const REQUIREMENT_COLUMNS: Col[] = [
	{ field: 'level', header: '단계', width: 75, type: 'number' },
	...ITEM,
	{ field: 'procurement', header: '조달구분', width: 105, align: 'center', choices: PROCUREMENT },
	UNIT,
	total('need', '필요량', 110),
	num('ok', '가용 재고', 110),
	num('incoming', '미입고', 110),
	num('short', '부족량', 110)
];

/** 그리드와 엑셀 내보내기가 함께 쓰는 열 정의 */
import type { NumberKind } from './formats.ts';
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'plain';
export type Choice = { value: string; label: string; tone?: Tone };
export type Col = {
	field: string;
	header: string;
	width?: number;
	align?: 'left' | 'center' | 'right';
	/** number는 오른쪽 정렬하고 엑셀에서 숫자로 쓴다. */
	type?: 'text' | 'number' | 'date' | 'datetime' | 'check';
	/** 시스템설정의 숫자 포맷으로 보이고 입력한다. 없으면 있는 그대로 보인다(소요량, 환산값, 순서). */
	as?: NumberKind;
	/** 그리드 하단에 합계를 보인다. 여러 행에 반복되는 값과 단가는 켜지 않는다. */
	sum?: boolean;
	/** 저장된 값을 화면 이름으로 바꾼다. */
	choices?: readonly Choice[];
	/** 그리드에서 고칠 수 있는 열. 함수면 행마다 정한다. */
	edit?: boolean | ((row: Record<string, unknown>) => boolean);
	required?: boolean;
};

export const choices = (pairs: Record<string, string | [string, Tone]>): Choice[] =>
	Object.entries(pairs).map(([value, v]) =>
		typeof v === 'string' ? { value, label: v } : { value, label: v[0], tone: v[1] }
	);

export const CATEGORY = choices({ product: '제품', semi: '반제품', raw: '원자재', sub: '부자재' });
export const PROCUREMENT = choices({ buy: '구매', make: '생산', outsource: '외주' });
export const ISSUE_METHOD = choices({ by_process: '공정별 지정', first: '최초 공정', last: '최후 공정' });
export const LOT_MODE = choices({ none: '사용안함', auto: '자동', manual: '수동' });
export const LOT_DATE = choices({ YYYYMMDD: 'YYYYMMDD', YYMMDD: 'YYMMDD' });
export const SUPPLY = choices({ free: '무상', paid: ['유상', 'warn'] });
export const DIRECTION = choices({ purchase: '매입', sale: '매출' });
export const WAREHOUSE_KIND = choices({ own: '자사', subcontractor: ['외주처', 'info'] });
export const USER_KIND = choices({ internal: '내부', external: '외부' });
export const USER_STATUS = choices({
	pending: ['권한 대기', 'warn'],
	active: ['사용', 'ok'],
	suspended: ['중지', 'plain']
});
export const ACTIVE = choices({ true: ['사용', 'ok'], false: ['사용안함', 'plain'] });
export const YES_NO = choices({ true: '예', false: '아니오' });
export const ALLOW = choices({ true: '허용', false: '허용 안 함' });
export const STOCK_STATE = choices({
	ok: ['가용', 'ok'],
	wait: ['검사대기', 'warn'],
	bad: ['불량', 'bad'],
	hold: ['출하대기', 'info']
});
export const PRICE_KIND = choices({ final: '진단가', provisional: ['가단가', 'warn'] });
export const DISPOSAL = choices({ scrap: '폐기', pass: ['합격 전환', 'ok'] });
export const DOC_STATUS = choices({
	draft: ['작성', 'plain'],
	waiting: ['검사중', 'warn'],
	confirmed: ['확정', 'ok'],
	done: ['완료', 'info'],
	closed: ['끝냄', 'info'],
	canceled: ['취소', 'bad']
});
export const CLOSING_KIND = choices({ purchase: '자재 매입', subcontract: '외주 매입', sales: '매출' });
export const CHECK_KIND = choices({ in: '수입', process: '공정', final: '최종', ship: '출하' });
export const NOTICE_STATE = choices({ on: ['게시 중', 'ok'], later: ['예정', 'info'], over: ['끝남', 'plain'] });
export const TARGET = choices({ true: '대상', false: '대상 아님' });

export const values = (list: readonly Choice[]) => list.map((c) => c.value);
export const labelOf = (list: readonly Choice[], value: unknown) =>
	value === null || value === undefined || value === ''
		? ''
		: (list.find((c) => c.value === String(value))?.label ?? String(value));

/** 월 재고 마감에 저장한 월말 수량 */
export const MONTH_END: Col[] = [
	{ field: 'item_code', header: '품목코드', width: 125 },
	{ field: 'item_name', header: '품목명', width: 200 },
	{ field: 'spec', header: '규격', width: 130 },
	{ field: 'warehouse_name', header: '창고', width: 150 },
	{ field: 'state', header: '재고 상태', width: 105, align: 'center', choices: STOCK_STATE },
	{ field: 'lot_no', header: '로트번호', width: 140 },
	{ field: 'unit', header: '단위', width: 75, align: 'center' },
	{ field: 'qty', header: '월말 수량', width: 115, type: 'number', as: 'qty', sum: true }
];

const activeCol: Col = { field: 'is_active', header: '사용여부', width: 105, align: 'center', choices: ACTIVE };
const remarkCol: Col = { field: 'remark', header: '비고', width: 160 };

/** 화면별 목록 열. 엑셀 내보내기도 이 열을 그대로 쓴다. */
export const LIST_COLUMNS = {
	items: [
		{ field: 'code', header: '품목코드', width: 130 },
		{ field: 'name', header: '품목명', width: 220 },
		{ field: 'spec', header: '규격', width: 150 },
		{ field: 'category', header: '품목구분', width: 105, align: 'center', choices: CATEGORY },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'procurement', header: '조달구분', width: 105, align: 'center', choices: PROCUREMENT },
		{ field: 'issue_method', header: '자재 사용 방식', width: 135, align: 'center', choices: ISSUE_METHOD },
		{ field: 'standard_routing_name', header: '표준공정', width: 130 },
		{ field: 'allow_negative', header: '마이너스 재고', width: 130, align: 'center', choices: ALLOW },
		{ field: 'lot_mode', header: '로트 관리', width: 105, align: 'center', choices: LOT_MODE },
		{ field: 'safety_stock', header: '안전재고', width: 105, type: 'number', as: 'qty' },
		activeCol,
		remarkCol
	],
	'unit-conversions': [
		{ field: 'unit', header: '단위', width: 110, align: 'center' },
		{ field: 'factor', header: '환산값', width: 120, type: 'number' },
		{ field: 'base_unit', header: '기준 단위', width: 110, align: 'center' },
		{ field: 'item_count', header: '적용 품목 수', width: 130, type: 'number' },
		remarkCol
	],
	'item-units': [
		{ field: 'item_code', header: '품목코드', width: 130 },
		{ field: 'item_name', header: '품목명', width: 220 },
		{ field: 'unit', header: '단위', width: 110, align: 'center' },
		{ field: 'factor', header: '환산값', width: 120, type: 'number' },
		{ field: 'base_unit', header: '재고 단위', width: 110, align: 'center' },
		{ field: 'formula', header: '환산식', width: 180 },
		remarkCol
	],
	partners: [
		{ field: 'code', header: '거래처코드', width: 130 },
		{ field: 'name', header: '거래처명', width: 220 },
		{ field: 'biz_no', header: '사업자번호', width: 130 },
		{ field: 'is_customer', header: '고객', width: 80, align: 'center', choices: YES_NO },
		{ field: 'is_supplier', header: '공급처', width: 90, align: 'center', choices: YES_NO },
		{ field: 'is_subcontractor', header: '외주처', width: 90, align: 'center', choices: YES_NO },
		{ field: 'no_return_free', header: '무상 자재 되돌리지 않음', width: 190, align: 'center', choices: YES_NO },
		activeCol,
		remarkCol
	],
	warehouses: [
		{ field: 'code', header: '창고코드', width: 130 },
		{ field: 'name', header: '창고명', width: 220 },
		{ field: 'kind', header: '유형', width: 90, align: 'center', choices: WAREHOUSE_KIND },
		{ field: 'partner_name', header: '외주처', width: 200 },
		activeCol,
		remarkCol
	],
	processes: [
		{ field: 'code', header: '공정코드', width: 130 },
		{ field: 'name', header: '공정명', width: 240 },
		activeCol,
		remarkCol
	],
	defects: [
		{ field: 'code', header: '불량코드', width: 130 },
		{ field: 'name', header: '불량명', width: 240 },
		activeCol,
		remarkCol
	],
	notices: [
		{ field: 'state', header: '상태', width: 90, align: 'center', choices: NOTICE_STATE },
		{ field: 'is_pinned', header: '위에 고정', width: 95, align: 'center', choices: choices({ true: ['고정', 'info'], false: '' }) },
		{ field: 'title', header: '제목', width: 380 },
		{ field: 'posted_on', header: '게시일', width: 115, type: 'date', align: 'center' },
		{ field: 'until_on', header: '종료일', width: 115, type: 'date', align: 'center' },
		{ field: 'author', header: '작성자', width: 130 }
	],
	company: [
		{ field: 'name', header: '회사명', width: 200 },
		{ field: 'biz_no', header: '사업자번호', width: 130 },
		{ field: 'ceo', header: '대표자', width: 110 },
		{ field: 'address', header: '주소', width: 300 },
		{ field: 'phone', header: '연락처', width: 130 }
	],
	routing: [
		{ field: 'item_code', header: '생산품코드', width: 130 },
		{ field: 'item_name', header: '생산품명', width: 200 },
		{ field: 'seq', header: '순서', width: 80, type: 'number' },
		{ field: 'process_code', header: '공정코드', width: 110 },
		{ field: 'process_name', header: '공정명', width: 160 },
		{ field: 'inspect', header: '공정검사', width: 105, align: 'center', choices: TARGET },
		remarkCol
	],
	'standard-routings': [
		{ field: 'standard_name', header: '별칭', width: 160 },
		{ field: 'seq', header: '순서', width: 80, type: 'number' },
		{ field: 'process_code', header: '공정코드', width: 110 },
		{ field: 'process_name', header: '공정명', width: 160 },
		{ field: 'inspect', header: '공정검사', width: 105, align: 'center', choices: TARGET },
		activeCol,
		remarkCol
	],
	bom: [
		{ field: 'parent_code', header: '생산품코드', width: 130 },
		{ field: 'parent_name', header: '생산품명', width: 200 },
		{ field: 'child_code', header: '부품코드', width: 130 },
		{ field: 'child_name', header: '부품명', width: 200 },
		{ field: 'qty', header: '소요량', width: 105, type: 'number' },
		{ field: 'loss_pct', header: '로스율(%)', width: 105, type: 'number' },
		{ field: 'real_qty', header: '실소요량', width: 105, type: 'number' },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'supply', header: '사급구분', width: 105, align: 'center', choices: SUPPLY },
		{ field: 'process_name', header: '사용 공정', width: 120 },
		{ field: 'start_date', header: '사용시작일', width: 125, type: 'date', align: 'center' },
		{ field: 'end_date', header: '사용종료일', width: 125, type: 'date', align: 'center' },
		activeCol,
		remarkCol
	],
	'part-lists': [
		{ field: 'partner_code', header: '외주처코드', width: 120 },
		{ field: 'partner_name', header: '외주처', width: 180 },
		{ field: 'item_code', header: '가공 품목코드', width: 130 },
		{ field: 'item_name', header: '가공 품목명', width: 200 },
		{ field: 'child_code', header: '자재코드', width: 130 },
		{ field: 'child_name', header: '자재명', width: 200 },
		{ field: 'qty', header: '소요량', width: 105, type: 'number' },
		{ field: 'loss_pct', header: '로스율(%)', width: 105, type: 'number' },
		{ field: 'real_qty', header: '실소요량', width: 105, type: 'number' },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'supply', header: '사급구분', width: 105, align: 'center', choices: SUPPLY },
		{ field: 'start_date', header: '사용시작일', width: 125, type: 'date', align: 'center' },
		{ field: 'end_date', header: '사용종료일', width: 125, type: 'date', align: 'center' }
	],
	prices: [
		{ field: 'direction', header: '거래구분', width: 105, align: 'center', choices: DIRECTION },
		{ field: 'partner_code', header: '거래처코드', width: 120 },
		{ field: 'partner_name', header: '거래처', width: 180 },
		{ field: 'item_code', header: '품목코드', width: 130 },
		{ field: 'item_name', header: '품목명', width: 200 },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'start_date', header: '적용시작일', width: 125, type: 'date', align: 'center' },
		{ field: 'end_date', header: '적용종료일', width: 125, type: 'date', align: 'center' },
		{ field: 'price', header: '단가', width: 110, type: 'number', as: 'price' },
		remarkCol
	],
	users: [
		{ field: 'name', header: '이름', width: 130 },
		{ field: 'email', header: '구글 계정', width: 220 },
		{ field: 'kind', header: '구분', width: 80, align: 'center', choices: USER_KIND },
		{ field: 'role_names', header: '권한', width: 320 },
		{ field: 'status', header: '상태', width: 100, align: 'center', choices: USER_STATUS },
		{ field: 'last_login_at', header: '최근 로그인', width: 150, type: 'datetime', align: 'center' }
	],
	roles: [
		{ field: 'name', header: '권한명', width: 190 },
		{ field: 'module_name', header: '모듈', width: 90, align: 'center' },
		{ field: 'kind', header: '구분', width: 80, align: 'center', choices: choices({ basic: '기본', extra: ['추가', 'info'] }) },
		{ field: 'scope_name', header: '범위', width: 210 },
		{ field: 'user_count', header: '사용자 수', width: 120, type: 'number' }
	]
} satisfies Record<string, Col[]>;

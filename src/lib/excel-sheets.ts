import {
	ALLOW,
	CATEGORY,
	ISSUE_METHOD,
	LOT_DATE,
	LOT_MODE,
	PROCUREMENT,
	SUPPLY,
	TARGET,
	YES_NO,
	type Choice
} from './columns.ts';
import type { ScreenId } from './screens.ts';

/** 가져오기 양식. 양식 만들기, 읽기, 화면 설명이 함께 쓴다. */
export type SheetColumn = {
	field: string;
	header: string;
	required?: boolean;
	/** 나중에 더한 열. 없어도 옛 양식을 그대로 읽는다. */
	optional?: boolean;
	choices?: readonly Choice[];
	/** 빈칸일 때 쓰는 값 */
	empty?: string;
	example: string;
	note?: string;
};
/** aliases는 전에 쓰던 시트 이름이다. */
export type SheetSpec = { name: string; aliases?: string[]; screen: ScreenId; columns: SheetColumn[] };

const remark: SheetColumn = { field: 'remark', header: '비고', example: '' };

export const SHEETS: SheetSpec[] = [
	{
		name: '품목',
		screen: 'items',
		columns: [
			{ field: 'code', header: '품목코드', required: true, example: 'DK-100' },
			{ field: 'name', header: '품목명', required: true, example: '연습용 책상' },
			{ field: 'spec', header: '규격', example: '1000x600' },
			{ field: 'category', header: '품목구분', required: true, choices: CATEGORY, example: '제품' },
			{ field: 'unit', header: '재고 단위', required: true, example: 'EA' },
			{ field: 'procurement', header: '조달구분', required: true, choices: PROCUREMENT, example: '생산' },
			{ field: 'issue_method', header: '자재 사용 방식', choices: ISSUE_METHOD, example: '공정별 지정', note: '조달구분이 생산일 때 필수' },
			{ field: 'standard_routing_id', header: '표준공정', optional: true, example: '', note: '표준공정등록의 별칭. 구매 품목은 비움' },
			{ field: 'allow_negative', header: '마이너스 재고', choices: ALLOW, empty: 'false', example: '허용 안 함' },
			{ field: 'inspect_in', header: '수입검사', choices: TARGET, empty: 'false', example: '대상 아님' },
			{ field: 'inspect_final', header: '최종검사', choices: TARGET, empty: 'false', example: '대상' },
			{ field: 'inspect_ship', header: '출하검사', choices: TARGET, empty: 'false', example: '대상 아님' },
			{ field: 'lot_mode', header: '로트 관리', choices: LOT_MODE, empty: 'none', example: '자동' },
			{ field: 'lot_date_format', header: '로트 날짜형식', choices: LOT_DATE, example: 'YYMMDD', note: '로트 관리가 자동일 때 필수' },
			{ field: 'lot_use_seq', header: '로트 순번 사용', choices: YES_NO, empty: 'true', example: '예' },
			{ field: 'shelf_days', header: '유효일수', example: '' },
			{ field: 'safety_stock', header: '안전재고', example: '10' },
			remark
		]
	},
	{
		name: '품목별 단위환산',
		aliases: ['단위환산'],
		screen: 'item-units',
		columns: [
			{ field: 'item_code', header: '품목코드', required: true, example: 'SM-306' },
			{ field: 'unit', header: '단위', required: true, example: 'BOX' },
			{ field: 'factor', header: '환산값', required: true, example: '100', note: '1 BOX가 재고 단위로 100개' },
			{ field: 'per_base', header: '재고 단위 기준', choices: YES_NO, empty: 'false', optional: true, example: '아니오', note: '예: 환산값을 거꾸로 적습니다. 1 재고 단위가 이 단위로 몇 개인지' }
		]
	},
	{
		name: '거래처',
		screen: 'partners',
		columns: [
			{ field: 'code', header: '거래처코드', required: true, example: 'S-001' },
			{ field: 'name', header: '거래처명', required: true, example: '연습 목재' },
			{ field: 'biz_no', header: '사업자번호', example: '' },
			{ field: 'is_customer', header: '고객', choices: YES_NO, empty: 'false', example: '아니오' },
			{ field: 'is_supplier', header: '공급처', choices: YES_NO, empty: 'false', example: '예' },
			{ field: 'is_subcontractor', header: '외주처', choices: YES_NO, empty: 'false', example: '아니오' },
			{ field: 'no_return_free', header: '무상 자재 되돌리지 않음', choices: YES_NO, empty: 'false', example: '아니오' },
			remark
		]
	},
	{
		name: 'BOM',
		screen: 'bom',
		columns: [
			{ field: 'parent_code', header: '생산품코드', required: true, example: 'DK-100' },
			{ field: 'child_code', header: '부품코드', required: true, example: 'SM-306' },
			{ field: 'qty', header: '소요량', required: true, example: '4' },
			{ field: 'loss_pct', header: '로스율(%)', empty: '0', example: '1', note: '1%면 1을 입력' },
			{ field: 'supply', header: '사급구분', choices: SUPPLY, example: '', note: '생산품의 조달구분이 외주일 때만' },
			{ field: 'start_date', header: '사용시작일', required: true, example: '2027-01-01' },
			{ field: 'end_date', header: '사용종료일', example: '', note: '비우면 계속' },
			remark
		]
	},
	{
		name: '기초재고',
		screen: 'adjust',
		columns: [
			{ field: 'doc_date', header: '일자', required: true, example: '2027-01-01', note: '이날의 수량으로 맞춤' },
			{ field: 'warehouse_code', header: '창고코드', required: true, example: 'WH-01' },
			{ field: 'item_code', header: '품목코드', required: true, example: 'RM-201' },
			{ field: 'lot_no', header: '로트번호', example: '', note: '로트 관리가 수동이면 필수, 자동이면 비워도 됨' },
			{ field: 'expiry', header: '유효기한', example: '', note: '비우면 유효일수로 계산' },
			{ field: 'qty', header: '수량', required: true, example: '50', note: '재고 단위' }
		]
	}
];

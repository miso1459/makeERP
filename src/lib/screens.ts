/** 모듈, 등급, 화면 목록. 메뉴와 권한 검사가 함께 쓴다. */

export const MODULES = [
	{ id: 'sales', name: '영업' },
	{ id: 'purchase', name: '구매' },
	{ id: 'production', name: '생산' },
	{ id: 'stock', name: '재고' },
	{ id: 'quality', name: '품질' },
	{ id: 'master', name: '기준정보' },
	{ id: 'system', name: '시스템' }
] as const;
export type ModuleId = (typeof MODULES)[number]['id'];
export const moduleName = (id: string) => MODULES.find((m) => m.id === id)?.name ?? id;

export const GRADES = [
	{ id: 'limited', name: '단순참고자', price: false, confirm: false, approve: false, editOthers: false },
	{ id: 'viewer', name: '참고자', price: true, confirm: false, approve: false, editOthers: false },
	{ id: 'user', name: '사용자', price: true, confirm: true, approve: false, editOthers: false },
	{ id: 'admin', name: '관리자', price: true, confirm: true, approve: true, editOthers: true }
] as const;
export type GradeId = (typeof GRADES)[number]['id'];

export const SCREENS = [
	{ id: 'items', module: 'master', name: '품목등록', desc: '품목과 재고, 로트 관리 방법을 등록합니다.' },
	{ id: 'partners', module: 'master', name: '거래처등록', desc: '고객, 공급처, 외주처를 등록합니다.' },
	{ id: 'warehouses', module: 'master', name: '창고등록', desc: '자사 창고를 등록하고 외주처 창고를 봅니다.' },
	{ id: 'processes', module: 'master', name: '공정등록', desc: '재단, 조립, 포장 같은 공정을 등록합니다.' },
	{ id: 'bom', module: 'master', name: 'BOM등록', desc: '생산품에 들어가는 부품과 소요량을 등록합니다.' },
	{ id: 'routing', module: 'master', name: '품목별공정등록', desc: '생산품마다 거치는 공정의 순서를 등록합니다.' },
	{ id: 'part-lists', module: 'master', name: '외주 part list 등록', desc: '외주처와 가공 품목별로 지급할 자재를 등록합니다.' },
	{ id: 'prices', module: 'master', name: '단가이력조회', desc: '거래처와 품목별 단가를 등록하고 이력을 봅니다.' },
	{ id: 'defects', module: 'master', name: '불량유형등록', desc: '검사와 공정 실적에서 쓸 불량 유형을 등록합니다.' },
	{ id: 'company', module: 'master', name: '회사정보등록', desc: '출력물에 나오는 우리 회사 정보를 등록합니다.' },
	{ id: 'import', module: 'master', name: '엑셀가져오기', desc: '품목, 단위환산, 거래처, BOM을 한 번에 등록합니다.' },
	{ id: 'users', module: 'system', name: '사용자등록', desc: '구글 계정으로 로그인한 사용자에게 모듈별 권한을 줍니다.' },
	{ id: 'roles', module: 'system', name: '권한등록', desc: '기본 권한을 보고 회사에 필요한 권한을 추가합니다.' },
	{ id: 'settings', module: 'system', name: '시스템설정', desc: '로그인과 외부접속, 자동확정을 정합니다.' }
] as const satisfies readonly { id: string; module: ModuleId; name: string; desc: string }[];
export type ScreenId = (typeof SCREENS)[number]['id'];
export const screenPath = (s: { id: string; module: string }) => `/${s.module}/${s.id}`;

/** 경로에서 화면을 찾는다: /master/items/export → 품목등록 */
export function screenOfPath(pathname: string) {
	const [, module, id] = pathname.split('/');
	return SCREENS.find((s) => s.module === module && s.id === id);
}

/** 저장과 동시에 확정할 수 있는 전표. 해당 전표를 만드는 단계에서 이 값을 읽는다. */
export const AUTO_CONFIRM = [
	{ id: 'receipt', module: '구매', name: '입고', effect: '재고가 늘어남' },
	{ id: 'purchase_return', module: '구매', name: '매입 반품', effect: '재고에서 차감' },
	{ id: 'supply_issue', module: '구매', name: '사급출고', effect: '외주처로 재고 이동' },
	{ id: 'subcontract_receipt', module: '구매', name: '외주 입고', effect: '재고가 늘고 무상 자재 차감' },
	{ id: 'shipment', module: '영업', name: '출고', effect: '재고에서 차감' },
	{ id: 'sales_return', module: '영업', name: '매출 반품', effect: '불량 재고로 입고' },
	{ id: 'production_order', module: '생산', name: '제조오더', effect: '공정별 사용량 생성' },
	{ id: 'stock_move', module: '재고', name: '창고 이동', effect: '창고 사이의 재고 이동' }
] as const;

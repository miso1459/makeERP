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

/** 기본 권한. 모듈의 모든 프로그램에 똑같이 적용한다. 사용자도 자동확정이 켜진 전표는 저장하면 확정된다. */
export const GRADES = [
	{ id: 'limited', name: '단순참고자', scope: 'read', price: false, confirm: false, close: false, editOthers: false },
	{ id: 'viewer', name: '참고자', scope: 'read', price: true, confirm: false, close: false, editOthers: false },
	{ id: 'user', name: '사용자', scope: 'write', price: true, confirm: false, close: false, editOthers: true },
	{ id: 'admin', name: '관리자', scope: 'write', price: true, confirm: true, close: true, editOthers: true }
] as const;
export type GradeId = (typeof GRADES)[number]['id'];

export const SCREENS = [
	{ id: 'sales-orders', module: 'sales', name: '수주등록', desc: '고객의 주문을 등록하고 확정합니다.' },
	{ id: 'shipments', module: 'sales', name: '출고등록', desc: '수주 잔량을 불러와 나누어 출고합니다.' },
	{ id: 'sales-returns', module: 'sales', name: '매출반품등록', desc: '고객이 돌려보낸 제품을 불량 재고로 받습니다.' },
	{ id: 'due', module: 'sales', name: '납기현황', desc: '납기별로 아직 출고하지 않은 수량을 봅니다.' },
	{ id: 'sales-provisional', module: 'sales', name: '수주 가단가 처리', desc: '가단가인 수주의 단가를 고쳐 진단가로 바꿉니다.', price: true },
	{ id: 'sales-closing', module: 'sales', name: '매출마감', desc: '고객별로 한 달의 출고와 반품을 모아 매출을 정합니다.', price: true },
	{ id: 'sales-amounts', module: 'sales', name: '매출 내보내기', desc: '매출 마감에 넣은 내역을 엑셀로 내보냅니다.', price: true },
	{ id: 'purchase-orders', module: 'purchase', name: '자재발주등록', desc: '공급처에 보낼 발주를 등록하고 확정합니다.' },
	{ id: 'receipts', module: 'purchase', name: '입고등록', desc: '발주 잔량을 불러와 나누어 입고합니다.' },
	{ id: 'purchase-returns', module: 'purchase', name: '매입반품등록', desc: '입고한 자재나 외주 가공품을 업체로 돌려보냅니다.' },
	{ id: 'sub-orders', module: 'purchase', name: '외주발주등록', desc: '외주 발주를 확정하면 외주처에 줄 자재가 정해집니다.' },
	{ id: 'supply-issues', module: 'purchase', name: '사급출고등록', desc: '외주처에 무상이나 유상으로 자재를 보냅니다.' },
	{ id: 'sub-receipts', module: 'purchase', name: '외주입고등록', desc: '가공품을 받고 외주처의 무상 자재를 차감합니다.' },
	{ id: 'open-orders', module: 'purchase', name: '미입고현황', desc: '납기별로 아직 들어오지 않은 수량을 봅니다.' },
	{ id: 'sub-stock', module: 'purchase', name: '외주처 자재 잔량', desc: '외주처에 남아 있는 우리 자재를 봅니다.' },
	{ id: 'provisional', module: 'purchase', name: '발주 가단가 처리', desc: '가단가인 발주의 단가를 고쳐 진단가로 바꿉니다.', price: true },
	{ id: 'purchase-closing', module: 'purchase', name: '자재매입마감', desc: '공급처별로 한 달의 입고와 반품을 모아 매입을 정합니다.', price: true },
	{ id: 'sub-closing', module: 'purchase', name: '외주매입마감', desc: '외주 입고에서 반품과 유상사급을 빼 매입을 정합니다.', price: true },
	{ id: 'purchase-amounts', module: 'purchase', name: '매입 내보내기', desc: '매입 마감에 넣은 내역을 엑셀로 내보냅니다.', price: true },
	{ id: 'work-orders', module: 'production', name: '제조오더등록', desc: '확정하면 공정별 자재 사용량이 정해집니다.' },
	{ id: 'results', module: 'production', name: '공정실적등록', desc: '양품과 불량을 넣으면 자재가 자동으로 차감됩니다.' },
	{ id: 'progress', module: 'production', name: '생산진행현황', desc: '오더와 공정별 진행률을 봅니다.' },
	{ id: 'requirements', module: 'production', name: '자재소요량조회', desc: '만들 수량에 필요한 자재와 부족량을 계산합니다.' },
	{ id: 'on-hand', module: 'stock', name: '현재고조회', desc: '품목과 창고별 재고를 상태별로 봅니다.' },
	{ id: 'ledger', module: 'stock', name: '수불이력조회', desc: '재고가 늘고 준 기록과 그 전표를 봅니다.' },
	{ id: 'lots', module: 'stock', name: '로트재고조회', desc: '로트별 수량과 유효기한을 봅니다.' },
	{ id: 'trace', module: 'stock', name: '로트추적', desc: '제품에 들어간 자재 로트와, 자재가 들어간 제품과 고객을 찾습니다.' },
	{ id: 'adjust', module: 'stock', name: '재고조정등록', desc: '실제 수량과 다른 품목의 재고를 사유와 함께 고칩니다.' },
	{ id: 'move', module: 'stock', name: '창고이동등록', desc: '창고 사이로 재고를 옮깁니다.' },
	{ id: 'count', module: 'stock', name: '실사등록', desc: '창고 전체를 세어 실제 수량으로 맞춥니다.' },
	{ id: 'stock-closing', module: 'stock', name: '월 재고 마감', desc: '마감한 달의 재고는 바꿀 수 없습니다.' },
	{ id: 'inspections', module: 'quality', name: '검사등록', desc: '수입, 공정, 최종, 출하 검사의 합격과 불합격을 등록합니다.' },
	{ id: 'disposals', module: 'quality', name: '불량처리등록', desc: '불량 재고를 폐기하거나 합격으로 바꿉니다.' },
	{ id: 'items', module: 'master', name: '품목등록', desc: '품목과 재고, 로트 관리 방법을 등록합니다.' },
	{ id: 'unit-conversions', module: 'master', name: '단위환산', desc: '모든 품목에 적용할 단위의 환산값을 등록합니다.' },
	{ id: 'item-units', module: 'master', name: '품목별 단위환산', desc: '한 품목에만 적용할 단위의 환산값을 등록합니다.' },
	{ id: 'partners', module: 'master', name: '거래처등록', desc: '고객, 공급처, 외주처를 등록합니다.' },
	{ id: 'warehouses', module: 'master', name: '창고등록', desc: '자사 창고를 등록하고 외주처 창고를 봅니다.' },
	{ id: 'processes', module: 'master', name: '공정등록', desc: '재단, 조립, 포장 같은 공정을 등록합니다.' },
	{ id: 'standard-routings', module: 'master', name: '표준공정등록', desc: '여러 품목이 함께 쓰는 공정 순서를 별칭으로 등록합니다.' },
	{ id: 'bom', module: 'master', name: 'BOM등록', desc: '생산품에 들어가는 부품과 소요량을 등록합니다.' },
	{ id: 'routing', module: 'master', name: '품목별공정등록', desc: '생산품마다 거치는 공정의 순서를 등록합니다.' },
	{ id: 'part-lists', module: 'master', name: '외주 part list 등록', desc: '외주처와 가공 품목별로 지급할 자재를 등록합니다.' },
	{ id: 'prices', module: 'master', name: '단가이력조회', desc: '거래처와 품목별 단가를 등록하고 이력을 봅니다.', price: true },
	{ id: 'defects', module: 'master', name: '불량유형등록', desc: '검사와 공정 실적에서 쓸 불량 유형을 등록합니다.' },
	{ id: 'company', module: 'master', name: '회사정보등록', desc: '출력물에 나오는 우리 회사 정보를 등록합니다.' },
	{ id: 'notices', module: 'master', name: '공지사항등록', desc: '홈 화면에 보일 공지사항을 등록합니다.', admin: true },
	{ id: 'import', module: 'master', name: '엑셀가져오기', desc: '품목, 품목별 단위환산, 거래처, BOM, 기초재고를 한 번에 등록합니다.' },
	{ id: 'users', module: 'system', name: '사용자등록', desc: '구글 계정으로 로그인한 사용자에게 모듈별 권한을 줍니다.' },
	{ id: 'roles', module: 'system', name: '권한등록', desc: '기본 권한을 보고 회사에 필요한 권한을 추가합니다.' },
	{ id: 'settings', module: 'system', name: '시스템설정', desc: '로그인과 외부접속, 자동확정을 정합니다.' }
] as const satisfies readonly { id: string; module: ModuleId; name: string; desc: string; price?: true; admin?: true }[];
export type ScreenId = (typeof SCREENS)[number]['id'];
export const screenPath = (s: { id: string; module: string }) => `/${s.module}/${s.id}`;

/** 단가와 금액이 중심이라 단가를 볼 수 없으면 열 수 없는 화면 */
export const needsPrice = (screen: object) => 'price' in screen;

/** 등급 가운데 관리자만 저장할 수 있는 화면. 추가 권한으로는 따로 줄 수 있다. */
export const adminOnly = (screen: object) => 'admin' in screen;

/** 경로에서 화면을 찾는다: /master/items/export → 품목등록 */
export function screenOfPath(pathname: string) {
	const [, module, id] = pathname.split('/');
	return SCREENS.find((s) => s.module === module && s.id === id);
}

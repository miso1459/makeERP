# 화면 검토 순서

일이 흘러가는 순서로 화면을 적었습니다. `npm run seed:demo`로 가상의 책상 공장 자료를 넣으면 대부분의 화면에 내용이 있습니다.

전표 화면은 모두 모양이 같습니다. 위에서 목록을 고르면 아래에 내용이 나옵니다. "불러오기"로 앞 전표의 잔량을 가져오고, 확정한 전표는 고치지 않고 확정 취소한 뒤 복사해서 씁니다.

## 기준정보

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 품목등록 | /master/items | 조달구분, 로트 부여 방식, 자재 차감 시점, 마이너스 허용, 검사 설정 |
| 거래처등록 | /master/partners | 고객, 공급처, 외주처 구분. 외주처는 창고가 함께 생김 |
| 창고등록 | /master/warehouses | 사내 창고와 외주처 창고 |
| 공정등록 | /master/processes | 공정 목록 |
| BOM등록 | /master/bom | 단계별 펼쳐 보기, 로스율, 투입 공정 |
| 품목별공정등록 | /master/routing | 공정 순서 |
| 외주 part list 등록 | /master/part-lists | 무상과 유상 사급 구분 |
| 단가이력조회 | /master/prices | 적용일별 단가. 고치려면 지우고 다시 등록 |
| 불량유형등록 | /master/defects | 불량 유형 |
| 회사정보등록 | /master/company | 발주서와 거래명세서에 찍히는 내용 |
| 엑셀가져오기 | /master/import | 양식 내려받기, 오류 줄 표시, 기초재고 시트 |

## 수주와 구매

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 수주등록 | /sales/sales-orders | 품목을 넣으면 단가가 자동으로 채워짐. 잔량이 있어도 "끝냄"으로 마칠 수 있음 |
| 자재소요량조회 | /production/requirements | 만들 수량을 넣으면 필요한 자재와 부족량을 계산 |
| 자재발주등록 | /purchase/purchase-orders | 저장한 뒤 승인해야 입고할 수 있음. 발주서 인쇄. 단가가 없으면 가단가 |
| 입고등록 | /purchase/receipts | 발주 불러오기, 나누어 입고, 발주보다 많으면 막음, 로트 자동 생성 |
| 매입반품등록 | /purchase/purchase-returns | 입고를 불러와 반품 |
| 미입고현황 | /purchase/open-orders | 납기가 지난 발주 |
| 발주 가단가 처리 | /purchase/provisional | 확정 단가를 넣으면 이어진 입고 금액도 바뀜 |

## 외주

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 외주발주등록 | /purchase/sub-orders | 아래에 사급대상과 보낸 수량이 나옴 |
| 사급출고등록 | /purchase/supply-issues | 무상은 외주처 창고로 이동, 유상은 매출로 처리 |
| 외주입고등록 | /purchase/sub-receipts | 입고하면 무상 사급 자재가 외주처 창고에서 차감됨 |
| 외주처 자재 잔량 | /purchase/sub-stock | 외주처에 남아 있는 우리 자재 |

## 생산

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 제조오더등록 | /production/work-orders | 확정하면 그때의 BOM과 공정을 복사. 아래에서 공정별 진행을 봄 |
| 공정실적등록 | /production/results | 차감할 자재와 로트가 미리 나오고, 로트를 직접 고를 수도 있음 |
| 생산진행현황 | /production/progress | 오더마다 공정별 수량 |

## 품질

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 검사등록 | /quality/inspections | 수입, 공정, 최종, 출하 검사를 한 화면에서 처리 |
| 불량처리등록 | /quality/disposals | 불량 재고 폐기. 승인해야 재고가 빠짐 |

## 재고

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 현재고조회 | /stock/on-hand | 창고와 상태별 수량, 마이너스 재고 |
| 수불이력조회 | /stock/ledger | 모든 재고 변화와 그 전표 |
| 로트재고조회 | /stock/lots | 로트별 수량. 여기서 로트추적으로 이동 |
| 로트추적 | /stock/trace | 제품에 들어간 자재 로트, 자재가 들어간 제품과 고객 |
| 재고조정등록 | /stock/adjust | 승인해야 재고가 바뀜 |
| 창고이동등록 | /stock/move | 보내는 창고와 받는 창고 |
| 실사등록 | /stock/count | 재고 불러오기 뒤 실제 수량 입력, 승인 |
| 월 재고 마감 | /stock/stock-closing | 마감을 막는 항목이 목록으로 나옴 |

## 출고와 마감

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 출고등록 | /sales/shipments | 수주 불러오기, 출하검사, 거래명세서 인쇄 |
| 매출반품등록 | /sales/sales-returns | 나간 로트로 되돌아옴 |
| 납기현황 | /sales/due | 남은 수주와 납기 |
| 수주 가단가 처리 | /sales/sales-provisional | 확정 단가를 넣으면 이어진 출고 금액도 바뀜 |
| 자재매입마감 | /purchase/purchase-closing | 이번 마감에서 뺄 줄을 고를 수 있음. 가단가는 마감할 수 없음 |
| 외주매입마감 | /purchase/sub-closing | 외주처별 월 마감 |
| 매출마감 | /sales/sales-closing | 고객별 월 마감 |
| 매입 내보내기 | /purchase/purchase-amounts | 기간을 정해 엑셀로 받음 |
| 매출 내보내기 | /sales/sales-amounts | 기간을 정해 엑셀로 받음 |

## 시스템

| 화면 | 주소 | 볼 것 |
| :- | :- | :- |
| 사용자등록 | /system/users | 구글로 로그인한 사람에게 권한을 줌 |
| 권한등록 | /system/roles | 모듈별 조회, 입력, 승인, 단가 권한 |
| 시스템설정 | /system/settings | 시스템 메뉴 외부접속 허용(기본은 불가), 사내 주소, 2단계 인증 |

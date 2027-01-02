# MakeERP 1단계: 로그인·권한과 기준정보

- **상태:** egm 검토 5~8단계의 지적과 9단계 구현 준비 검토의 지적을 반영한 수정본
- **날짜:** 2027-01-01
- **범위:** 계획서의 개발 1단계

이 문서는 확정된 ERP 설계에서 1단계 규칙만 옮기고, 그것을 만드는 데 필요한 기술 결정을 더한 것입니다. **(제안)** 표시가 있는 항목은 사용자가 정한 것이 아니라 구현을 위해 새로 제안한 것입니다.


## Overview

MakeERP는 제조기업 1곳이 사내 서버에서 쓰는 ERP입니다. 사용자는 약 10명이고 사무실 PC의 웹 브라우저로 접속합니다. 원자재 구매, 사내 가공, 외주임가공의 3가지 방법으로 재고를 만듭니다. 전체 개발은 1 기준정보, 2 재고, 3 구매, 4 생산, 5 외주, 6 영업, 7 시범 운영 순서이며 이 문서는 1단계만 다룹니다.

## The Problem

품목, 거래처, BOM(자재명세서)이 엑셀에 흩어져 있어 재고와 구매를 계산할 기준이 없습니다. 모든 뒤 단계가 이 기준정보를 읽으므로 먼저 정확하게 등록할 곳이 필요합니다. 공개 저장소의 코드로 만들고 사내 서버에서 운영하므로, 누가 로그인하고 무엇을 볼 수 있는지도 첫 단계에서 정해야 합니다.

## Goals

- 구글 계정으로 로그인하고, 시스템 관리자가 준 권한만큼만 화면을 쓸 수 있다.
- 완제품 1개, 반제품 3개, 원자재 6개, 부자재 9개(19개 품목)로 된 2단계 책상 BOM, 공정, 자재 사용 방식, 외주 지급 구분을 등록할 수 있다.
- 품목, 거래처, BOM을 엑셀로 한 번에 등록하고, 틀린 행과 이유를 볼 수 있다.
- 다른 사람이 README만 보고 사내 서버에 설치할 수 있다.

## Non-Goals

- 전표, 재고수불, 로트 생성, 마감, 기초재고 가져오기 (2단계 이후)
- 외부 사용자용 화면. 사용자에 내부·외부 구분과 거래처 항목만 둔다.
- 설계변경 이력, 대체 자재, 다국어, 모바일 화면
- 첫 화면의 업무 건수 표시 (6단계). 1단계 첫 화면은 메뉴 안내만 보인다.

## Open Questions

사용자가 답해야 하는 질문입니다. 답이 없으면 괄호 안의 기본값으로 만듭니다.

- **서버 운영체제**: 실제 서버 1대의 운영체제는 무엇인가? (기본값: Windows. 설치 설명, 서비스 등록, 백업은 그 운영체제 하나만 쓴다)
- **도메인**: 직원 PC에서 구글 로그인을 쓰려면 회사 도메인의 하위 이름(예: erp.회사도메인)과 HTTPS 인증서가 필요하다. 도메인과 DNS 관리 계정이 있는가? (기본값: 없어도 개발은 localhost에서 진행하고, 직원이 쓰기 전까지 준비한다)
- **기준정보 사용자 등급**: 다른 사람이 등록한 품목과 BOM을 고칠 수 있는가? (기본값: 고칠 수 있다. 여럿이 함께 쓰는 자료이고 변경 이력이 남는다)

- **라이선스**: 공개 저장소의 코드를 다른 사람이 어떤 조건으로 쓰게 할 것인가? (기본값: 정할 때까지 `LICENSE` 파일을 만들지 않는다. 이 경우 볼 수는 있어도 사용을 허락한 것은 아니다)

기존 코드의 그리드는 1-1을 시작할 때 열어 보고 사용 방법을 정합니다.

## Critical User Journeys (CUJs)

### CUJ 1: 최초 관리자 등록

- **Given**: 서버에 설치를 마쳤고 테스트 관리자 말고는 사용자가 없다.
- **When**: 서버에서 `http://localhost:3000`으로 접속해 구글 계정으로 로그인한다.
- **Then**: 7개 모듈 모두 관리자 권한을 받는다. 다시는 이 기능이 열리지 않는다. 다른 PC나 다른 주소에서는 "서버에서 localhost나 127.0.0.1로 접속해야 등록할 수 있습니다"가 나오고, 이때 로그인한 사람은 저장하지 않는다.

### CUJ 2: 신규 직원

- **Given**: 관리자가 있다.
- **When**: 새 직원이 구글 계정으로 로그인한다.
- **Then**: "권한 대기" 상태가 되어 안내 화면만 보인다. 관리자가 권한을 주면 사용할 수 있다.

### CUJ 3: 테스트 로그인

- **Given**: `.env`에 `TEST_LOGIN=true`가 있다.
- **When**: 127.0.0.1이나 localhost로 접속해 "테스트 로그인"을 누른다.
- **Then**: 테스트 관리자로 들어가 7개 모듈 관리자 권한을 쓴다. 다른 주소에서 온 요청은 서버가 거부한다. 2단계 인증은 구글 사용자와 똑같이 적용하고(`review1_design.md`에서 바꿈), 시스템 관리자 수에 넣지 않는다.

### CUJ 4: 책상 BOM 등록

- **Given**: 품목 19개가 등록되어 있다.
- **When**: 반제품 3개의 부품을 먼저 등록하고, 책상에 공정(조립, 포장)과 레벨 1 부품 7개를 등록해 부품마다 사용 공정을 정한다.
- **Then**: 왼쪽 트리에서 2단계 전체를 볼 수 있고, 높이조절 발은 소요량 4, 로스율 1%, 실소요량 4.04로 보인다.

### CUJ 5: 엑셀 가져오기

- **Given**: 양식에 품목과 BOM을 채웠다.
- **When**: 파일을 올린다.
- **Then**: 품목과 거래처 시트에 이미 등록된 코드가 있으면 오류다(신규 등록만 지원). BOM과 단위환산 시트는 이미 등록된 품목이나 같은 파일의 품목을 쓸 수 있다. 오류가 하나라도 있으면 아무것도 저장하지 않고 시트, 행, 열, 이유를 보인다. 모두 맞으면 한 번에 저장한다.

## Technical Plan (Architecture)

```text
직원 PC ─(HTTPS, 회사 도메인)─ 프록시 ─ 127.0.0.1:3001 ┐
                                                          ├ server.js ─ SvelteKit 처리기 ─ PostgreSQL
서버에서 직접 ─ http://localhost:3000 ────────────────────┘
```

서버에서 쓰는 포트(3000)와 프록시가 쓰는 포트(3001)를 나눕니다. 둘 다 127.0.0.1에만 열며, 직원 PC에는 프록시만 보입니다. 직원 PC는 구글 로그인 때문에 HTTPS가 필요하므로 프록시는 운영에서 필수입니다.

SvelteKit 애플리케이션 1개와 PostgreSQL 1개로 구성합니다. 화면은 서버에서 데이터를 읽어 그리고, 저장은 SvelteKit form action으로 처리합니다. 별도의 공개 API는 만들지 않습니다.

### 권한 모델

모듈은 영업, 구매, 생산, 재고, 품질, 기준정보, 시스템 7가지입니다.

| 등급 | 조회 | 단가와 금액 | 등록·수정·삭제 | 확정 | 승인과 마감 | 다른 사람 전표 수정 |
| :- | :- | :- | :- | :- | :- | :- |
| 관리자 | 가능 | 표시 | 가능 | 가능 | 가능 | 가능 |
| 사용자 | 가능 | 표시 | 자기 전표만 | 가능 | 불가 | 불가 |
| 참고자 | 가능 | 표시 | 불가 | 불가 | 불가 | 불가 |
| 단순참고자 | 가능 | 표시 안 함 | 불가 | 불가 | 불가 | 불가 |

- 모듈 7개 × 등급 4개 = 기본 권한 28개. 고치거나 지울 수 없다.
- 추가 권한은 모듈 하나를 골라 화면마다 없음, 조회, 전체 중 하나를 정하고 단가와 금액, 확정, 승인과 마감, 다른 사람 전표 수정을 켜고 끈다.
- 한 사람이 여러 권한을 가지면 화면마다 계산한다. 그 화면을 열 수 있는 권한들만 모아 범위는 더 넓은 쪽, 단가·확정·승인·다른 사람 수정은 하나라도 켜져 있으면 허용한다. 예: 영업 관리자이면서 기준정보 단순참고자인 사람은 기준정보의 단가 이력을 볼 수 없다.
- 단순참고자에게는 단가와 금액을 조회할 때부터 제외한다. 단가 이력 화면은 메뉴에 나오지 않는다.
- "시스템 관리자"는 시스템 모듈의 기본 권한 "관리자"를 가진 사용자다. 사용자, 권한, 시스템 설정의 저장은 시스템 관리자만 할 수 있다. 시스템 모듈의 추가 권한은 조회만 줄 수 있다. **(제안)**
- 상태가 "사용"이고 테스트 관리자가 아닌 시스템 관리자가 한 명도 남지 않게 하는 변경은 저장할 수 없다. 잠금을 잡고 검사한다.
- 기준정보에는 전표가 없으므로 "자기 전표만" 규칙을 적용하지 않는다(Open Questions의 기본값). 1단계 화면에서는 확정과 승인 권한이 쓰이지 않는다.

### 로그인과 접속 주소

- 구글 로그인은 Authorization Code 방식에 state, nonce, PKCE를 쓴다. 주소 생성과 토큰 교환은 `arctic`에 맡기고, `arctic`이 하지 않는 nonce 추가와 `iss`, `aud`, `exp`, `nonce`, `email_verified` 확인은 직접 한다. ID 토큰은 구글 서버에서 직접 받는다. 사용자는 `sub` 값으로 구별하고 이메일은 표시용이다. **(제안)**
- 콜백 주소는 `http://localhost:3000/login/google/callback`과 `{PUBLIC_ORIGIN}/login/google/callback` 두 개뿐이다. 127.0.0.1로 들어와 구글 로그인을 누르면 먼저 localhost로 이동시킨다. 두 이름은 쿠키가 달라 그대로 두면 로그인이 실패하기 때문이다.
- "localhost 접속"은 다음을 모두 만족할 때만 참이다: 3000번 포트로 들어옴, 소켓 상대가 loopback, Host 이름이 `localhost`나 `127.0.0.1`, 전달 헤더(`x-forwarded-*`, `forwarded`, `x-real-ip`)가 없음.
- 3001번 포트는 Host가 `PUBLIC_ORIGIN`의 주소가 아니거나 `x-forwarded-proto`가 `https`가 아니면 400으로 거부한다. 이 검사는 `server.js`가 한다.
- 3001번 포트의 접속 주소는 `x-forwarded-for`의 오른쪽부터 `TRUSTED_PROXIES`에 있는 주소를 건너뛴 첫 주소다. 값이 없거나 잘못되면 "주소 모름"이며 시스템 모듈을 열 수 없다.
- 최초 관리자가 생기기 전에는 localhost 접속이 아닌 로그인을 저장하지 않고 안내만 한다.
- 테스트 관리자의 세션은 요청마다 `TEST_LOGIN`과 localhost 접속을 다시 확인하고, 하나라도 맞지 않으면 끝낸다. `TEST_LOGIN=true`와 `PUBLIC_ORIGIN`이 함께 있으면 서버를 시작하지 않는다. **(제안)**
- 2단계 인증 대상은 사용안함, 관리자만, 모두 중 하나다. "관리자만"은 어느 모듈이든 관리자 등급을 가진 사용자다. 인증 앱의 6자리 숫자(TOTP)를 쓴다. 등록하지 않은 대상자는 로그인 직후 등록 화면으로 간다. 첫 번호가 맞아야 등록이 끝나며, 도중에 나가면 다음 로그인 때 새로 등록한다. 5번 틀리면 15분 동안 막고, 한 번 쓴 번호는 다시 쓸 수 없다. **(제안)**
- 세션은 16시간 쓰지 않거나 로그인한 지 7일이 지나면 끝난다. **(제안)**
- 시스템 모듈(사용자, 권한, 시스템 설정)은 외부접속이 불가(기본)이면 localhost 접속, 등록한 사내 주소, 서버와 같은 IP 대역에서만 열린다. 서버 대역 허용은 켜짐이 기본이고 끌 수 있다.
- 시스템 설정 저장은 지금 접속한 주소가 저장 후에도 허용되는지 검사한다.
- 관리자가 모두 들어올 수 없으면 서버에서 `npm run admin -- <명령>`을 쓴다. 명령은 `grant-admin <이메일>`, `reset-mfa <이메일>`, `allow-external` 세 가지뿐이고 변경 이력에 남긴다. `grant-admin`은 시스템 관리자 권한을 주고 상태를 "사용"으로 바꾼다. 이메일이 맞는 사용자가 정확히 1명이 아니면 실패한다. `reset-mfa`는 그 사용자의 세션도 지운다.

### 기준정보 규칙

- **사용여부**: 품목, 거래처, 창고, 공정, 불량 유형, 외주 part list, BOM 줄에 있다. 다른 곳에서 쓰이는 자료는 삭제할 수 없고 "사용안함"으로 바꾼다. 사용안함인 자료는 찾기 창에 나오지 않고 새로 연결할 수 없지만 이미 연결된 것은 그대로 보인다.
- **품목**: 품목코드는 직접 입력하고 저장한 뒤에는 바꿀 수 없다. 품목구분은 제품, 반제품, 원자재, 부자재. 조달구분은 구매, 생산, 외주. 자재 사용 방식은 공정별 지정, 최초 공정, 최후 공정 중 하나로 조달구분이 생산인 품목에만 정한다. 4단계의 생산 실적에서 부품 재고를 어느 공정에 차감할지 정하는 값이다. 로트 관리는 사용안함, 자동, 수동. 자동이면 날짜형식(YYYYMMDD, YYMMDD)과 순번 사용 여부를 정한다. 마이너스 재고 허용, 수입·최종·출하검사 여부, 안전재고, 유효일수가 있다. 단위환산, BOM, 외주 part list, 단가에서 쓰는 품목은 재고 단위를 바꿀 수 없다. 조달구분이나 자재 사용 방식을 바꿀 때 맞지 않는 사급구분이나 사용 공정이 남아 있으면 이유를 보이고 저장을 막는다.
- **단위환산**: 품목마다 단위와 환산값. 전표 수량 × 환산값 = 재고 수량.
- **거래처**: 거래처코드는 저장한 뒤 바꿀 수 없다. 고객, 공급처, 외주처를 여러 개 겸할 수 있고 하나는 골라야 한다. 외주처에는 "반품 시 무상 자재 되돌리지 않음"이 있다. 거래처와 외주 part list 중 한 곳이라도 켜면 되돌리지 않는다.
- **창고**: 자사 또는 외주처. 외주처마다 1개이며, 거래처를 외주처로 처음 저장할 때 "<거래처명> 창고"를 자동으로 만든다. 창고코드는 거래처코드와 같고, 같은 코드의 창고가 이미 있으면 이유를 보이고 거래처 저장을 막는다. 외주처 창고는 직접 만들 수 없다. 외주처 구분을 끄면 창고도 "사용안함", 다시 켜면 "사용"이 된다. **(제안)**
- **BOM**: 한 줄이 생산품과 바로 아래 부품의 관계 1개다. 실소요량 = 소요량 × (1 + 로스율). 로스율은 화면과 엑셀에서 %로 쓰고(1) DB에는 비율로 저장한다(0.01). %는 소수 둘째 자리까지만 받는다. 사급구분(무상: 그대로 지급, 유상: 대금을 받고 지급)은 생산품의 조달구분이 외주일 때만 입력하며 외주 part list를 만들 때 기본값으로 쓴다. 사용 공정은 자재 사용 방식이 "공정별 지정"일 때만 입력하고, 빠져 있어도 저장은 되며 경고만 한다. 사용여부, 시작일, 종료일이 있고 양 끝 날짜를 포함하며 종료일이 비면 계속이다. 같은 생산품과 부품의 기간이 겹치거나, 생산품이 자기 하위에 들어가면 저장할 수 없다. 두 검사 모두 사용안함인 줄은 빼며, 순환은 날짜와 관계없이 검사한다.
- **품목별 공정**: 생산품마다 순서, 공정, 공정검사 여부. BOM에서 쓰는 공정은 지울 수 없다. 없으면 뒤 단계에서 "생성공정" 하나로 본다.
- **외주 part list**: 외주처와 가공 품목마다 1개. BOM을 불러와 만들고 자재별 소요량, 로스율, 사급구분(무상, 유상), 기간을 고친다. 고른 기준일에 유효한 "사용" 줄만 불러오고 시작일은 기준일로 한다. 외주처인 거래처와 조달구분이 외주인 품목만 고를 수 있다.
- **단가 이력**: 업체, 품목, 단위, 거래구분(매입, 매출), 적용시작일마다 1개. 적용종료일은 저장하지 않고 다음 이력의 전날로 계산한다. 1단계에서는 직접 등록과 삭제만 있고, 금액을 고치려면 지우고 다시 등록한다.
- **불량 유형, 공정**: 코드와 이름.
- **회사 정보**: 회사명, 사업자번호, 대표자, 주소, 연락처. 1개뿐이다.
- 공통 항목은 비고, 등록자, 등록일시, 수정자, 수정일시다. 기준정보, 사용자 권한, 추가 권한, 시스템 설정의 변경과 테스트 로그인 사용은 변경 이력에 전후 값을 남긴다. 2단계 인증 비밀은 남기지 않는다.

### 화면

디자인은 승인된 초안을 따른다. 표준 버튼은 조회, 신규, 저장, 삭제, 복사, 행추가, 행삭제, 취소, 행복사 순서이고 쓸 수 없으면 비활성이다. 검은색 버튼은 화면마다 1개다. 그리드 행 높이는 28px이며 번호 열, 열별 필터, 줄무늬를 쓴다.

## Alternatives Considered

- **오픈소스 ERP(ERPNext) 도입**: 더 빠를 수 있으나 유상사급 상계 같은 국내 업무와 한국어 화면을 따로 맞춰야 한다.
- **이메일과 비밀번호 로그인**: 인터넷 없이 쓸 수 있으나 비밀번호 보관과 재설정을 회사가 맡아야 한다. 사용자 10명에게 계정을 따로 관리할 이유가 없어 제외한다.
- **통합 인증 도구(Auth.js 등)**: 최초 관리자, 권한 대기, 요청마다 하는 주소 검사를 끼워 넣기 어렵다. 표준 규격 부분은 작은 라이브러리(`arctic`, `otpauth`)에 맡기고 세션과 업무 규칙만 직접 만든다. **(제안)**
- **포트 하나로 localhost 판정**: nginx의 기본 설정처럼 Host를 바꾸고 전달 헤더를 넣지 않는 프록시가 있으면 외부 접속이 localhost와 똑같이 보인다. 포트를 나누면 프록시 접속이 3000번으로 들어오지 않으므로 구별된다.
- **다른 프레임워크와 DB**: 사용자가 SvelteKit에 익숙하고, 기간 겹침 제약과 재귀 조회를 PostgreSQL이 기본으로 지원한다.
- **마이크로서비스**: 사용자 10명이 같은 재고를 다루므로 관리 부담만 늘어 제외한다.
- **exceljs로 엑셀 처리**: 의존 패키지(unzipper, uuid)에 알려진 취약점이 있어 제외하고 `read-excel-file`과 `write-excel-file`을 쓴다. **(제안)**

## Risks & Mitigations

| 위험 | 대응 |
| :- | :- |
| 프록시를 실수로 3000번 포트에 연결하면 외부 접속이 localhost로 보임 | 전달 헤더가 있으면 인정하지 않지만, 헤더를 넣지 않는 프록시는 막지 못하는 위험이 남음. README에 "최초 관리자 등록 → `TEST_LOGIN` 끄기 → 프록시를 3001번에 연결" 순서를 필수로 적음 |
| 인터넷 장애 중에는 새로 로그인할 수 없음 | 남는 위험으로 받아들임. 16시간 안에 쓴 세션만 로그인한 지 7일까지 이어짐 |
| 서버나 디스크 고장 | 매일 자동 백업하고 다른 장치에 보관. README에 복구 방법을 쓰고 설치할 때 한 번 시험 |
| 단순참고자에게 단가가 샘 | 단가 열은 공통 함수로만 조회하고, 모든 1단계 목록과 엑셀 응답에 단가가 없는지 시험 |
| 모르는 사람이 구글 계정으로 로그인 | 권한 대기로만 남고, 승인 화면에 확인된 이메일을 표시. 관리자가 대기 사용자를 지울 수 있음 |
| 두 사람이 같은 품목을 동시에 수정 | 버전 번호를 비교해 나중 저장을 막고 다시 조회하게 한다 **(제안)** |
| 시스템 메뉴가 스스로 잠김 | 저장할 때 지금 접속한 주소가 허용 범위인지 검사하고, 복구 명령을 둔다 |
| 공개 저장소에 비밀 값이 올라감 | `.env`는 제외하고 `.env.example`만 둔다 |

## Detailed Implementation Plan

기능 코드는 사용자가 이 검토를 확인한 뒤 시작합니다. 계획서에 있는 기술(SvelteKit, Drizzle ORM, PostgreSQL, Tailwind CSS)을 뺀 아래 선택은 모두 **(제안)**이며, 모든 파일은 새로 만듭니다.

### 기술과 버전

Node.js 22.17 이상, PostgreSQL 16, SvelteKit 3, Svelte 5(runes), TypeScript, adapter-node 6, Drizzle ORM 0.45와 `postgres` 드라이버, Vitest. 화면은 계획서대로 Tailwind CSS 4를 쓰고 색과 간격은 `src/app.css`의 변수로 정한다.

사용 패키지: `arctic`(구글 로그인), `otpauth`(TOTP), `tailwindcss`, `@tailwindcss/vite`, `qrcode`(등록용 QR), `ipaddr.js`(주소 대역), `read-excel-file`, `write-excel-file`, `tsx`(스크립트 실행), 개발용 `drizzle-kit`, `@playwright/test`. 명령은 `npm run dev`, `build`, `start`, `migrate`, `seed`, `admin`, `test`다.

화면과 서버는 아래 방식을 모든 곳에서 똑같이 쓴다.

- 저장은 form action이고 성공하면 목록을 다시 읽는다. 오류는 `fail(400, { message, fields })`로 돌려주며 `fields`는 입력 이름별 이유다. 권한이 없으면 403, 버전이 다르면 `fail(409)`와 "다른 사용자가 먼저 고쳤습니다. 다시 조회하세요"를 보인다.
- 소요량과 단가는 문자열로 주고받고 DB에서 계산한다. 로스율의 %와 비율 변환도 DB에서 한다. JavaScript의 소수 계산을 쓰지 않는다. 엑셀 숫자도 문자열로 읽도록 `read-excel-file`의 `parseNumber`를 지정한다.
- 날짜는 시간대 없는 `date`, 시각은 `timestamptz`다. 오늘은 서울 시간으로 정한다.

### 1-1. 뼈대와 DB

| 파일 | 내용 |
| :- | :- |
| `package.json`, `vite.config.ts`, `tsconfig.json`, `src/app.html`, `src/app.css`, `src/app.d.ts` | SvelteKit 기본 구성 |
| `server.js` | 운영 시작 파일. 아래 설명 |
| `src/lib/server/env.ts` | `.env` 값 검사 함수. 불러올 때가 아니라 서버를 시작할 때(`hooks.server.ts`의 `init`) 부르고, 문제가 있으면 이유를 쓰고 종료. 불러올 때 검사하면 값이 없는 곳에서 빌드가 실패함 |
| `src/lib/server/db/schema.ts`, `src/lib/server/db/index.ts` | 아래 테이블과 연결 |
| `src/lib/server/audit.ts` | 변경 이력 기록 |
| `drizzle.config.ts`, `drizzle/0000_init.sql`, `drizzle/0001_constraints.sql`, `drizzle/meta/` | 이관. 둘째 파일은 `drizzle-kit generate --custom`으로 만들고 `btree_gist`, `EXCLUDE`, 이력 보호 트리거를 직접 쓴다 |
| `scripts/migrate.ts`, `scripts/seed.ts`, `scripts/seed-demo.ts` | 이관, 기본 권한 28개, 설정 1행, 테스트 관리자 1명(7개 모듈 관리자, 화면에서 수정·삭제 불가), 가상 예시 자료 |
| `.env.example` | 아래 환경 변수 |
| `vitest.config.ts`, `playwright.config.ts` | 시험 설정 |
| `src/lib/components/Grid.svelte`, `Toolbar.svelte`, `FormCard.svelte`, `Lookup.svelte` | 그리드, 표준 버튼 줄, 입력 카드, 찾기 창. 1-2의 시스템 화면부터 쓰므로 여기서 만든다 |

1-1을 시작할 때 그리드를 정한다. 아래 순서로 정하고, 결과를 이 문서에 적는다.

1. 기존 그리드를 옮겨 쓰고 모자란 기능만 보완한다. SQL Server 조회와 회사 정보는 떼어 낸다.
2. 떼어 낼 수 없거나 Svelte 5에서 동작하지 않으면 무료 오픈소스 그리드를 쓴다. 고른 이름은 사용자에게 알린다.
3. 둘 다 안 되면 직접 만든다. 이때는 열별 필터, 행 편집, 행추가·삭제·복사만 넣는다.

환경 변수: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_SECRET`(무작위 32바이트, base64), `PUBLIC_ORIGIN`(운영만), `TRUSTED_PROXIES`(기본 `127.0.0.1,::1`), `TEST_LOGIN`(기본 꺼짐). 포트는 3000과 3001로 고정하고, `PUBLIC_ORIGIN`이 없으면 3001번을 열지 않는다.

adapter-node는 프로토콜 헤더가 없으면 주소를 `https`로 가정하므로 `http://localhost`의 form 저장이 CSRF 검사에 걸린다. `server.js`는 두 포트를 열고, 들어온 포트에 따라 `x-erp-proto`를 `http`(3000)나 `https`(3001)로 덮어쓴 뒤 adapter-node의 처리기를 부른다. `server.js`는 `process.loadEnvFile()`로 `.env`를 읽고 `PROTOCOL_HEADER=x-erp-proto`와 `BODY_SIZE_LIMIT=6M`(기본 512KB로는 5MB 엑셀을 올릴 수 없음)을 정한 **다음에** `await import('./build/handler.js')`로 처리기를 부른다. 처리기는 불러올 때 이 값을 한 번만 읽기 때문이다. 스크립트와 `vite.config.ts`도 같은 방법으로 `.env`를 읽는다. 포트와 상대 주소는 헤더가 아니라 adapter-node가 넘겨주는 원래 요청의 소켓(`event.platform.req.socket`)에서 `net.ts`가 직접 읽으므로 위조할 수 없다. 소켓을 읽을 수 없으면 localhost 접속으로 인정하지 않는다. 개발 서버(`vite dev`)도 3000번을 쓰며, 이때는 `event.platform`이 없으므로 `dev` 값이 참일 때만 `event.getClientAddress()`로 상대 주소를 읽는다.

공통 열: "편집" 표시가 있는 테이블은 `id`(bigint 자동 증가), `remark`, `created_by`, `created_at`, `modified_by`, `modified_at`, `version`(1부터 1씩 증가)을 갖는다. "사용" 표시는 `is_active`(기본 true)를 갖는다.

| 테이블 | 표시 | 열 | 제약 |
| :- | :- | :- | :- |
| `users` | 편집 | `google_sub`, `email`, `name`, `kind`(internal, external), `partner_id`, `status`(pending, active, suspended), `is_test`, `totp_secret_enc`, `totp_confirmed_at`, `totp_last_step`, `totp_fail_count`, `totp_locked_until`, `last_login_at` | `google_sub` 유일(테스트 관리자만 null), `is_test`는 1명 |
| `sessions` | | `token_hash` 기본 키, `user_id`, `mfa_passed`, `created_at`, `last_seen_at` | 사용자를 지우면 함께 삭제 |
| `roles` | 편집 | `module`, `grade`(admin, user, viewer, limited. 추가 권한은 null), `name`, `can_price`, `can_confirm`, `can_approve`, `can_edit_others` | 이름 유일, 모듈과 등급 유일 |
| `role_screens` | | `role_id`, `screen`, `scope`(read, write) | 추가 권한에만 사용. 기본 권한은 등급으로 계산하되 시스템 모듈의 쓰기는 관리자 등급만 |
| `user_roles` | | `user_id`, `role_id` | 복합 기본 키. 기본 권한은 모듈마다 1개이며 저장할 때 사용자 행을 잠그고 서버에서 검사 |
| `settings` | 편집 | `mfa_target`(none, admin, all), `system_external`, `allow_server_subnet`, `auto_confirm` jsonb | 1행 |
| `allowed_networks` | 편집 | `name`, `cidr` | `cidr` 유일 |
| `company` | 편집 | `name`, `biz_no`, `ceo`, `address`, `phone` | 1행 |
| `items` | 편집, 사용 | `code`, `name`, `spec`, `category`(product, semi, raw, sub), `unit`, `procurement`(buy, make, outsource), `issue_method`(by_process, first, last), `allow_negative`, `inspect_in`, `inspect_final`, `inspect_ship`, `lot_mode`(none, auto, manual), `lot_date_format`, `lot_use_seq`, `shelf_days`, `safety_stock` | `code` 유일, 조달구분이 make일 때만 `issue_method` 필수 |
| `item_units` | 편집 | `item_id`, `unit`, `factor` numeric(18,6) | 품목과 단위 유일, `factor` > 0, 재고 단위와 달라야 함 |
| `partners` | 편집, 사용 | `code`, `name`, `biz_no`, `is_customer`, `is_supplier`, `is_subcontractor`, `no_return_free` | `code` 유일, 역할 하나 이상 |
| `warehouses` | 편집, 사용 | `code`, `name`, `kind`(own, subcontractor), `partner_id` | `code` 유일, `partner_id` 유일 |
| `processes`, `defect_types` | 편집, 사용 | `code`, `name` | `code` 유일 |
| `item_processes` | 편집 | `item_id`, `seq`, `process_id`, `inspect` | 품목과 순서 유일 |
| `bom_lines` | 편집, 사용 | `parent_id`, `child_id`, `qty` numeric(18,6), `loss_rate` numeric(7,4), `supply`(free, paid), `item_process_id`, `start_date`, `end_date`(null이면 계속) | `qty` > 0, 로스율 0 이상, 사용 중인 줄의 생산품·부품·기간 겹침 금지(`EXCLUDE`) |
| `part_lists` | 편집, 사용 | `partner_id`, `item_id`, `no_return_free` | 외주처와 품목 유일 |
| `part_list_lines` | 편집 | `part_list_id`, `child_id`, `qty`, `loss_rate`, `supply` 필수, `start_date`, `end_date` | 기간 겹침 금지(`EXCLUDE`) |
| `prices` | 편집 | `partner_id`, `item_id`, `unit`, `direction`(purchase, sale), `start_date`, `price` numeric(18,4) | 앞 5개 항목 유일, `price` 0 이상 |
| `audit_log` | | `id`, `table_name`, `row_id`, `action`, `before`, `after`, `user_id`(명령 실행이면 null), `source`(web, cli), `at` | 수정·삭제는 트리거가 막음 |

표에서 null을 허용하는 열은 `end_date`, 안전재고, 유효일수, 규격, 사업자번호, `supply`, `item_process_id`, 로트 세부 설정과 표에 null이라고 적은 것뿐이다. 나머지는 모두 필수다. 공정 순서의 유일 제약과 기간 겹침 제약은 한 번의 저장에서 순서나 날짜를 서로 바꿀 수 있도록 `DEFERRABLE INITIALLY DEFERRED`로 만들고, 저장이 끝날 때 난 제약 오류(23505, 23P01)는 이유를 붙여 `fail(400)`으로 바꾼다. 종료일이 시작일보다 빠른지는 저장 전에 검사한다.

`prices.source`(원전표)는 발주를 만드는 3단계에서 더한다. 시스템 설정의 자동확정은 확정된 설계가 1단계 화면에 넣었으므로 값만 저장한다. 대상은 입고, 매입 반품, 사급출고, 외주 입고, 출고, 매출 반품, 제조오더, 창고 이동이다.

### 1-2. 로그인과 권한

| 파일 | 내용 |
| :- | :- |
| `src/lib/server/net.ts` | localhost 판정, 접속 주소, CIDR, 서버 대역(`os.networkInterfaces`) |
| `src/lib/screens.ts` | 화면 목록. 아래 표 |
| `src/lib/server/permissions.ts` | 권한 합산, `requireScreen(event, screen, scope)` |
| `src/lib/server/auth/google.ts`, `session.ts`, `totp.ts`, `test-login.ts`, `first-admin.ts` | 로그인 처리 |
| `src/hooks.server.ts` | 세션, 2단계 인증과 권한 대기 이동, 경로별 화면 조회 권한, 시스템 모듈 주소 검사 |
| `src/routes/login/+page`, `login/google/+server.ts`, `login/google/callback/+server.ts`, `login/mfa/+page`, `login/pending/+page`, `logout/+server.ts` | 로그인 화면 |
| `src/routes/(app)/+layout`, `(app)/+page` | 메뉴 틀과 안내 화면 |
| `src/routes/(app)/system/users`, `system/roles`, `system/settings` | 시스템 화면 |
| `scripts/admin.ts` | 복구 명령 |

1단계 화면은 기준정보 11개(`items`, `partners`, `warehouses`, `processes`, `bom`, `routing`, `part-lists`, `prices`, `defects`, `company`, `import`)와 시스템 3개(`users`, `roles`, `settings`)다. 나머지 화면은 그 화면을 만드는 단계에 목록에 더한다. 아직 화면이 없는 모듈에도 기본 권한을 미리 줄 수 있다.

세션 값은 무작위 32바이트이고 쿠키 이름은 `erp_session`(`HttpOnly`, `SameSite=Lax`, 프록시 접속이면 `Secure`)이며 DB에는 SHA-256만 둔다. 권한과 사용자 상태는 요청마다 DB에서 읽는다. 최초 관리자는 트랜잭션 안에서 `pg_advisory_xact_lock`을 잡고 테스트 관리자를 뺀 사용자가 0명일 때만 만든다. TOTP 비밀은 `APP_SECRET`으로 AES-256-GCM 암호화하며, `APP_SECRET`은 백업 대상이다.

### 1-3. 기준정보 화면

| 파일 | 내용 |
| :- | :- |
| `src/lib/server/master/items.ts`, `partners.ts`, `warehouses.ts`, `codes.ts`, `company.ts` | 품목, 거래처, 창고, 공정·불량 유형, 회사 정보의 조회와 저장 |
| `src/lib/server/master/bom.ts`, `routing.ts`, `part-lists.ts`, `prices.ts` | BOM, 품목별 공정, 외주 part list, 단가 이력 |
| `src/routes/(app)/master/<화면>/+page.server.ts`, `+page.svelte` | `import`를 뺀 10개 화면 |
| `src/routes/(app)/lookup/[kind]/+server.ts` | 찾기 창 자료. 상태가 "사용"인 로그인 사용자에게 코드, 이름, 규격, 단위만 준다 |

만드는 순서는 품목, 거래처, 창고, 공정, 불량 유형, 회사 정보, 품목별 공정, BOM, 외주 part list, 단가 이력이다. 단가 이력은 수정 없이 등록과 삭제만 있다. 여러 줄을 고치는 화면은 저장할 때 바뀐 줄을 한 트랜잭션으로 처리한다. BOM 저장은 `pg_advisory_xact_lock`을 잡고 재귀 조회로 순환을 검사한다. 단가를 담는 조회는 `prices.ts`에만 두고 `can_price`가 없으면 403이다.

### 1-4. 엑셀과 설치

| 파일 | 내용 |
| :- | :- |
| `src/lib/server/excel/template.ts`, `import.ts`, `export.ts` | 양식, 가져오기, 내보내기 |
| `src/routes/(app)/master/import/`, `import/template/+server.ts` | 가져오기 화면과 양식 내려받기 |
| `src/routes/(app)/master/<화면>/export/+server.ts` | 엑셀 내보내기. 그 화면의 조회 권한이 필요하고 단가 이력은 단가 권한도 필요 |
| `README.md` | 설치 방법 |

시트는 품목, 단위환산, 거래처, BOM 4개이고 열 이름은 화면과 같다. 사용 공정은 엑셀에 넣지 않고 화면에서 정한다. 파일은 5MB, 시트마다 5,000행까지다. 가져오기 권한과 함께 행이 있는 시트마다 그 화면의 등록 권한이 있어야 하며 하나라도 없으면 403이다. 모두 검사한 뒤 화면 저장과 같은 함수로 한 트랜잭션에 저장한다. 내보내기는 모든 값을 문자열이나 숫자 셀로 쓰고 수식으로 쓰지 않는다.

README에는 PostgreSQL 설치, `.env`, 구글 등록, 최초 관리자 등록, 테스트 로그인 끄기, HTTPS 프록시(3001번) 연결, 서비스 등록, 백업과 복구를 실제 서버의 운영체제 기준으로 쓴다.

### 시험

- 단위(`src/**/*.test.ts`, Vitest): localhost 판정(다른 포트, 전달 헤더, Host 위조), 접속 주소(여러 프록시, 값 없음), CIDR, 권한 합산(영업 관리자 + 기준정보 단순참고자), TOTP 재사용과 잠금
- 통합(`tests/integration/*.test.ts`, 시험용 PostgreSQL): 최초 관리자 동시 요청 2개 중 1개만 성공, 테스트 세션이 프록시 포트에서 끊김, 권한 없는 저장 403, 마지막 시스템 관리자 해제 거부, 단순참고자 응답에 단가 없음, BOM 순환과 기간 겹침 거부, 로스율 1% → 0.01과 실소요량 4.04, 공정 순서 맞바꾸기, 버전 충돌 409, 엑셀 오류 1건이면 저장 0건, 이력 수정 거부
- 화면(`tests/e2e/*.spec.ts`, Playwright): 빌드한 `server.js`를 대상으로 CUJ 3, 4, 5와 1MB가 넘는 엑셀 올리기. 개발 서버는 CSRF와 파일 크기 검사를 건너뛰므로 쓰지 않는다
- CUJ 1과 2의 실제 구글 로그인은 구글 등록 정보가 필요해 사용자와 함께 손으로 확인한다

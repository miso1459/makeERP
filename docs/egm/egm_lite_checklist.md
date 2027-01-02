> **BLUF:** 그리드 2차 수정은 PR 3에 이어서 합니다. 화면 표시만 바꾸며 DB와 저장 로직은 건드리지 않습니다.

# 그리드 2차 수정 체크리스트

## 확인한 현재 상태 (1440×900, 테스트 DB)

- 감사(이력) 컬럼의 필터 행에 검색 칸이 보입니다.
- 합계 행은 마지막 자료 바로 아래에 붙어, 자료가 적으면 그리드 중간에 옵니다.
- 수주등록은 페이지가 34px 넘쳐 브라우저 세로 스크롤이 생깁니다.
- 납기현황은 페이지 이동줄 아래에 "2건" 줄과 여백이 있습니다.
- 편집 그리드의 포커스 행은 행 강조색이 입력 가능 셀의 색을 덮습니다.

## 표시 규칙 (셀과 입력칸 공통)

| 구분 | 테두리 | 바탕 |
| --- | --- | --- |
| 필수입력 | 주황 2px | 흰색 |
| 선택입력 | 파랑 1px | 흰색 |
| 읽기전용 | 없음 | 회색 |

## 작업

- [x] [Grid.svelte](../../src/lib/components/Grid.svelte): 감사 컬럼의 필터 칸을 숨깁니다. SvGrid 행 필터는 컬럼별 `filterable: false`를 따르지 않아 CSS로 숨깁니다.
- [x] [Grid.svelte](../../src/lib/components/Grid.svelte): 합계 행을 그리드 하단에 고정합니다. 표를 세로 flex로 두고 합계에 `margin-top:auto`를 줍니다. 자료 2줄 화면에서 동작을 확인했습니다.
- [x] [Grid.svelte](../../src/lib/components/Grid.svelte): 남은 높이를 채우는 그리드의 최소 높이를 260px에서 120px로 낮춥니다.
- [x] [DocScreen.svelte](<../../src/routes/(app)/[module]/[screen=doc]/DocScreen.svelte>): 화면 맨 아래 그리드는 모두 남은 높이를 채웁니다(투입 자재, 생산실적 포함).
- [x] [Screen.svelte](../../src/lib/components/Screen.svelte), [조회 화면](<../../src/routes/(app)/[module]/[screen=view]/+page.svelte>), [Grid.svelte](../../src/lib/components/Grid.svelte): "N건" 안내 문구를 그리드 왼쪽 아래 집계 줄로 옮기고 화면 아래 여백을 줄입니다. 다른 화면에서 맨 아래 그리드 밑에 문구가 있으면 같은 방식으로 옮깁니다.
- [x] [Grid.svelte](../../src/lib/components/Grid.svelte): 편집 그리드의 포커스 행 셀에 위 표시 규칙의 테두리를 그립니다.
- [x] [app.css](../../src/app.css), [Field.svelte](../../src/lib/components/Field.svelte), [LookupField.svelte](../../src/lib/components/LookupField.svelte): 입력칸에 위 표시 규칙을 적용합니다. `class="field"`를 직접 쓰는 입력칸도 포함합니다.

## 검증

- `npm run check`, `npm test`, e2e(복사본, 3100 포트).
- 수주등록(신규, 확정 전표), 생산실적, 납기현황, 품목등록을 1440×900과 1366×768에서 캡처해 세로 스크롤, 아래 여백, 합계 위치, 테두리를 확인합니다. 라이트와 다크 모두 봅니다.

## 범위 밖

- 화면이 아주 낮아 위쪽 고정 영역만으로 넘치는 경우에는 페이지 스크롤이 남습니다.
- 품목등록처럼 그리드 아래에 입력 폼이 있는 화면은 스크롤을 그대로 둡니다.

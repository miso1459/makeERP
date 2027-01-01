# MakeERP

소기업용 제조 ERP입니다. 답변과 문서는 한글로 씁니다.

## 코딩 전 egm 검토

- 기능 코드를 쓰기 전에 설계를 egm으로 검토하고, 사용자가 결과를 확인한 뒤 시작합니다.
- 사용자가 egm 검토를 요청하면 `.claude/skills/egm-review/SKILL.md`를 읽고 그대로 따릅니다. 작은 변경은 `.claude/skills/egm-lite/SKILL.md`를 씁니다. egm 스킬은 `Skill` 도구로 실행되지 않으므로 파일을 직접 읽습니다.
- EGM artifact directory: docs/egm

## 공개 저장소 주의

- `.env`, 비밀번호, 개인정보, 회사 내부 주소, 실제 BOM 자료는 커밋하지 않습니다. 예시 데이터는 가상으로 만듭니다.

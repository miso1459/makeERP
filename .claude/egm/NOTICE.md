# EGM (Elephant-Goldfish Model) 사본

- 출처: https://github.com/google/elephant-goldfish-model (0.1.1 이후 개발본)
- 저작권: Copyright 2026 Google LLC
- 라이선스: Apache License 2.0 ([LICENSE](LICENSE))

클라우드 세션은 저장소에 적힌 플러그인 마켓플레이스를 불러오지 않으므로, 실행에 필요한 파일만 저장소에 넣었습니다.

## 원본에서 바꾼 것

- 플러그인 경로(`${CLAUDE_PLUGIN_ROOT}`, `../../`)를 이 저장소의 `.claude/egm`, `.claude/skills` 경로로 고쳤습니다.
- 명령과 에이전트 이름에서 `egm:` 접두사를 뺐습니다. `/egm:egm-review` 대신 `/egm-review`를 씁니다.
- 에이전트 파일 이름을 `egm-*.md`로 바꾸고, `resources/execution_instructions.md`에 경로 안내를 추가했습니다.
- 사이트, 시험, 아이콘, 다른 도구용 파일은 넣지 않았습니다.

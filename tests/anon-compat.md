# 익명 커뮤니티 업스트림 테스트 호환 기록

`tests/upstream-anon/community-v36…v57.cjs`와 `community-rp-time-equals.cjs` 15개는 **무수정 복사**이고, `tests/anon-compat.test.js`가 `patch.mjs`를 거친 화면(vm 형태)에 대해 실행한다.

| 파일 | 결과 | 사유 |
|---|---|---|
| v36 v38 v39 v40 v41 v43 v47 v49 v51 v53 v57 rp-time-equals | 통과 | 패치가 닿지 않는 로직(상태·렌더·정규화·백업·압축·테마 등) |
| v52 | **건너뜀(패치가 원인)** | 원본의 '기억 서재' 참고(생성 참고 칩·설정 스위치·읽기 함수)를 확인한다. 기억 서재는 별도 확장(marinara-memory-module 포크)으로 분리돼 이 빌드에서는 그 연동을 통째로 제거했다(`patch.mjs`의 'memory …' 앵커). 번들에 흔적이 없는지는 `tests/dist-frontend.test.js`가 확인 |
| v42 | **건너뜀(패치가 원인)** | 원본의 `window.fetch` 후킹이 `/api/generate` 본문에 `generationGuide`를 덧붙이는 동작을 확인한다. 이식본은 후킹을 없애고 소재를 백엔드로 넘긴다 → `tests/rp-material.test.js`(같은 원본 함수 `pinnedRpMaterial`/`optionalRpMaterial`로 만든 소재가 `LV.setRpMaterial`로 넘어감)와 `tests/injector.test.js`(인터셉터 삽입)로 대체 |
| v48 | **건너뜀(패치가 원인)** | 앞부분의 관점(POV) 격리 검사는 통과하지만 마지막에 같은 fetch 본문을 읽는다 → 관점 격리는 `tests/rp-material.test.js`의 "POV isolation"이 대신 확인 |

원본이 `extension.js`를 `vm`에 올리는 방식이라, 패치본의 vm 형태(`patchAnon(src, {vm:true})`)는 원본의 `(() => { … })();` 모양을 그대로 유지하고 `marinara`/`LV`만 전역에서 받는다.

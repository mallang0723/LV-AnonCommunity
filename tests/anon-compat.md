# 익명 커뮤니티 업스트림 테스트 호환 기록

`tests/upstream-anon/community-v36…v57.cjs`와 `community-rp-time-equals.cjs` 15개는 **무수정 복사**이고, `tests/anon-compat.test.js`가 `patch.mjs`를 거친 화면(vm 형태)에 대해 실행한다. 1.0.2-lv.1부터 **13개 실행·통과, 2개(v42·v48)만 건너뛰고 대체 시험이 있다.**

| 파일 | 결과 | 사유 |
|---|---|---|
| v36 v38 v39 v40 v41 v43 v47 v49 v51 v52 v53 v57 rp-time-equals | 통과 | 패치가 닿지 않는 로직. **v52(기억 서재 참고)는 1.0.2-lv.1에서 복원돼 무수정으로 실행된다**(1.0.0·1.0.1에서는 앵커로 제거해 건너뛰었다) |
| v42 | **건너뜀 → `tests/rp-material-e2e.test.js`("v42 equivalent")로 대체** | 원본이 `window.fetch` 후킹이 `/api/generate` 본문에 덧붙인 `generationGuide`를 읽는데, Lumiverse에는 그 본문이 없다. 같은 입력(고른 글·댓글·상황 모드, 세 관점, 고르지 않음, 별도 관점)을 화면 → 백엔드 라우터 → 인터셉터로 보내고 인터셉터가 넣은 시스템 메시지를 `generationGuide`처럼 검사한다(사용자 글·기존 지침 불변 포함) |
| v48 | **건너뜀 → 같은 파일("v48 equivalent")로 대체** | 앞부분의 관점(POV) 격리 검사는 원본 그대로 통과하지만 마지막에 같은 fetch 본문을 읽는다. 대체 시험은 세 관점 각각에서 해당 관점의 소재만 생성 요청에 실림을 확인 |

원본 v42/v48을 **무수정으로 돌릴 수는 없다**: 두 파일이 스스로 `window.fetch`를 만들어 `installRpMaterialHook`이 감싸게 한 뒤 그 본문을 읽기 때문에, 후킹을 없앤 이식본에서는 같은 입구가 존재하지 않는다(후킹을 되살리면 호스트가 그 요청을 만들지 않아 무의미).

추가 시험(이식 전용): `tests/rp-material-e2e.test.js`의 Gap 2 시험 5개(보내는 글의 시각 우선 / 시각 없으면 저장 메시지 / 이미 저장된 글 / 화면이 답하지 않으면 고른 원문만 / 화면이 없으면 기다리지 않음), `tests/adapter.test.js`·`tests/routes.test.js`의 기억 서재 채널 시험, `tests/dist-frontend.test.js`(번들에 기억 서재 참고가 있고 기억 서재 본체는 없음).

원본이 `extension.js`를 `vm`에 올리는 방식이라, 패치본의 vm 형태(`patchAnon(src, {vm:true})`)는 원본의 `(() => { … })();` 모양을 그대로 유지하고 `marinara`/`LV`만 전역에서 받는다.

## 1.0.3-lv.1

업스트림 15개 중 13개 무수정 통과·2개(v42·v48) 대체는 그대로. 패치 앵커 `launcher button`을 **제거**했다(떠 있는 런처 복원) — 업스트림 시험에는 런처 검사가 없어 결과가 바뀌지 않는다. 추가 시험(이식 전용): `tests/launcher.test.js`(원본 런처 마크업·CSS·끌기 코드가 패치본에 그대로 있음, 끌기·위치 저장·좁은 창 보정·저장소 차단), `tests/injector.test.js`의 생성 유형별 시험(regenerate·swipe·continue = 고른 원문만, impersonate·quiet = 그대로). 대역 유지(요약·LTM)는 관리자 결정 11-19.

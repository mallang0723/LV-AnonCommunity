# 원작 2.3.56 → 2.3.58 변경 반영표 (원작 7984842) + 1.0.3-lv.1 리뷰어 조건 반영 + 1.0.2-lv.1 복원 두 건

## 1.0.5-lv.2-v1: 프런트엔드 UUID 호환

- 앵커 **`frontend uuid helper` 1개 추가** (`src/anon/patch.mjs`): 원본 `uid` 한 줄을 `${p}-${LV.newId()}`로 교체합니다. 게시글·댓글 등 기존 접두어와 모든 호출부는 유지합니다. 원본 파일과 SHA-256 핀은 그대로입니다.
- `setup(ctx)`가 `LV.newId`에 ctx를 캡처하고, RPC 요청 ID도 같은 `src/shim/uuid.js`의 `newId(ctx)`를 사용합니다. 1.3.0에서는 `ctx.uuid.v4()`, API가 없는 1.2.5에서는 `crypto.getRandomValues`로 RFC4122 v4를 생성합니다. HTTP/LAN에서도 동작합니다.
- 테스트용 vm에는 기본 ID 스텁을 제공하며, 전달된 `LV.newId`가 있으면 우선합니다. 배포 모듈에는 스텁이 포함되지 않습니다.
- `tests/dist-frontend.test.js`는 모든 `dist/frontend*.js`의 직접·옵셔널·대괄호·구조 분해 UUID 접근을 검사합니다. 가드가 있어도 실패합니다.


## 1.0.3-lv.1: 리뷰어 검수 조건 반영 (관리자 결정 11-19 "권장대로")

| 결정 | 내용 | 방식 |
|---|---|---|
| 1. 다시 생성·스와이프·이어쓰기에도 고른 원문(pinned) 첨부 | 원작 2905·2911·2917행과 같다: `impersonate`·`quiet`은 통째로 건너뛰고, `regenerate`·`swipe`(마리나라는 스와이프를 regenerate로 보낸다)·`continue`는 자동 소재만 빼고 고른 원문만 붙인다. `normal`은 고른 원문 + 자동 소재. 고른 원문이 없으면 원작처럼 아무것도 안 붙인다(미전송). pinned만 붙인 생성은 소재를 소비하지 않고 보내는 글을 기다리지도 않는다 | `src/common/injector.js`(생성 유형 → 원작 분기 대응), `src/anon/backend.js`(`peek().pinnedText`). 시험: `tests/injector.test.js`(유형별) |
| 2. 떠 있는 `커뮤니티` 런처 복원 | 원본의 버튼·CSS·끌기 코드·위치 저장(`localStorage` `marinara.anonCommunity.launcherPos.v1`, 설정의 「떠 있는 버튼 위치 처음으로」)이 그대로 실행된다. 서랍 탭·Extras·Ctrl+K도 그대로 둔다 | 앵커 `launcher button` **제거**(새 UI 없음). 호스트 진입(`LV.mountHost`)만 기존. 시험: `tests/launcher.test.js`(끌기·저장·좁은 창 보정·저장소 차단·http 출처 가정) |
| 3. 채팅 요약 `loom_summary`·LTM `getMemories` 대역 | **관리자 결정 11-19: 대역 유지** | 변경 없음 |

**패치 앵커 변경(1.0.3)**: 제거 — `launcher button` 1개(총 12개). 추가 0.
**관측 상태**: 실제 Lumiverse 화면에서 런처 위치·겹침(채팅 입력창·서랍), 휴대폰 폭, http 출처는 **아직 관측하지 않았다**(단위·가짜 DOM 시험만).


## 1.0.2-lv.1: 원작에서 빠졌던 두 가지를 복원 (관리자 결정 11-19 "복원")

| 원작 기능 | 1.0.0·1.0.1 | 1.0.2-lv.1 | 방식 |
|---|---|---|---|
| 「기억 서재 참고」: 생성 참고 칩·설정 스위치·상태 줄·읽기(최대 16,000자)·프롬프트 3곳·기본값·정규화 (v52) | 없음(앵커로 제거) | **있음** | 원본 코드가 그대로 실행된다. `api("memory-module/chats/:id")`만 어댑터 라우트가 받아 기억 서재 확장에 rpcPool로 묻는다. 확장이 없거나 꺼져 있으면 404 → 원작의 "기억 모듈 없음" 경로(상태 줄 숨김, 아무것도 전송 안 함) |
| 보내는 글(`body.userMessage`)의 RP 시각 우선, 없으면 저장된 메시지 (v42/v48, 원본 2922행) | 대역이면서 동작이 달랐음(저장 메시지 8개만) | **대역(동작 동일)** | 아래 |

**패치 앵커 변경(스크립트 생성, 원본 파일은 그대로)**: 제거 — `memory …` 9개 앵커(칩·상태 줄·설정 스위치·토글 키·기본값·정규화·읽기 호출 3곳·프롬프트 3곳·기억 서재 블록). 수정 — `rp material hook` 범위 교체 안에서 `lvPushRpMaterial(chatId, outgoing)`: `parseRpTime(sent?.text) ?? rememberRpTime(chatId, messages)`(원본 식 그대로), 보내는 글 알림 수신 `LV.onUserMessage`, 답 표식 `forMessage`. vm 형태에서 `let readMemoryReferences;` 줄 제거. 앵커 총 14개(전 13개 + 기존 대역 1개 범위 교체).

**기억 서재 채널**: rpcPool에는 인자도 사용자도 없다(`read(endpoint)` → 핸들러 ctx는 `{endpoint, requesterExtensionId, effectivePermissions}`뿐). 그래서 요청 쪽(익명)이 `anon_community_lv.mem-req = {v, nonce, userId, chatId}`를 올리고(정책 `requires: []`, 아이디만 담김) `anon_memory_lv.rendered`를 읽으면, 기억 서재(≥ 1.4.2-lv.1, `src/adapter/reference.js`)가 그 요청 값을 읽어 `host.rawChat(userId, chatId)`로 채팅이 그 사용자의 것인지 확인한 뒤 `{state, enabled, rendered}`를 돌려준다. 호출은 직렬화하고 nonce·userId·chatId가 답에 되돌아와야 받는다. 허용 요청자는 `anon_community_lv` 하나, 엔드포인트는 `chats`·`chat_mutation`을 명시. **사용자 범위는 호스트가 보증하지 않는다**(요청 쪽이 userId를 주장하고 기억 서재가 채팅 소유를 확인). 마스터 스위치 꺼짐은 "기억 서재 없음"(404)으로, 방별 꺼짐은 원작의 `enabled:false`("이 방은 … 꺼져 있어 넣지 않았어요")로 매핑.

**보내는 글의 시각**: Lumiverse는 사용자 글을 먼저 저장하고 생성한다. 백엔드가 `MESSAGE_SENT`(사용자 글)를 받아 화면에 `{messageId, text}`를 알리고, 화면이 원본 식 `parseRpTime(보내는 글) ?? rememberRpTime(저장 메시지 꼬리 8개)`로 자동 소재를 다시 계산해 `forMessage`로 넘긴다. 인터셉터는 그 답을 최대 6초 기다린다. 시간 초과·화면 없음이면 고른 원문만 붙인다(원작도 조회 실패 시 고른 원문만). 화면이 한 번도 답하지 않은 방이나 답하지 않은 뒤에는 기다리지 않는다. 최근 메시지는 `getMessages({tail:8, light:true})`로만 읽는다(대화 전체 조회 없음).

**남은 없음/대역 (전체 이식 기준)**
- 대역: 원작 `window.fetch` 후킹 → 화면이 만든 소재를 백엔드에 넘기고 단일 인터셉터가 시스템 메시지로 붙임(동작 동일화는 위, 시험은 `tests/rp-material-e2e.test.js`).
- 대역: 채팅 요약은 `chat.metadata.loom_summary`, LTM은 Lumiverse `getMemories`(점수·가중치 조절 없음). **관리자 결정 11-19: 대역 유지.**
- 없음: 0건 (런처 버튼은 1.0.3-lv.1에서 복원, 결정 2).
- 원작과 같게 맞춤(1.0.3-lv.1, 결정 1): 다시 생성·스와이프·이어쓰기에도 고른 원문을 붙이고 자동 소재만 뺀다.
- 미검증: 실제 Lumiverse에서 기억 서재 참고 칩·rpcPool 왕복·`MESSAGE_SENT` 순서(단위·가짜 호스트 시험만).

---

## 원작 2.3.56 → 2.3.58 변경 (원작 7984842)

원작 3커밋(0020802, 9479cb2, 7984842)의 변경 전부가 `extension.js` 한 파일 안에 있고, 이식본은 그 파일을 바이트 그대로 싣는다
(`src/anon/vendor/extension.orig.js`, sha256 `ca476fe4e61a42a3848fea3e1579133631256667c77cc28307b166d83a06d517`).
(2.3.58 반영 당시) 패치 앵커 변경 0건. 아래 모든 항목은 원본 코드가 그대로 실행되므로 호스트별 대역이 필요 없다.

| 원작 변경 | 커밋 | 판정 | 비고 |
|---|---|---|---|
| 설정 → RP 시간 연동 → 「추가 날짜·시간 형식」 셀렉트(기본 형식 / 시각 \| 날짜(영어 월 포함)) | 9479cb2 (2.3.57) | 있음 | 원본 화면 코드 그대로 |
| 설정값 `rpTimeFormat` 기본값·정규화(`time-first` 외는 `default`) | 9479cb2 | 있음 | 저장은 기존 설정 저장 경로(어댑터)를 그대로 사용, 신규 키라 기존 저장본은 `default`로 읽힘 |
| `시각 \| 날짜` 형식 인식(`09:48 AM \| Oct 31, 2026`, `09:49 AM \| 2026-10-31`, 영어 월 이름, AM/PM, 파이프 칸 단위 탐색, 불가능한 날짜 거부, 못 찾으면 기본 규칙) | 9479cb2 | 있음 | `parseRpTime` 그대로. 원작 시험 v57 통과 |
| `Date=…\|Time=…`, `날짜=… 시간=…` 키=값 상태창 인식(콜론 외 `=` 허용) | 0020802, 7984842 (2.3.58, PR #1) | 있음 | 원작 시험 rp-time-equals 통과 |
| 원작 README/CHANGELOG 문구 | 전부 | 해당 없음 | 이식본 README/CHANGELOG에 요지만 기록 |

없음/대역(이 델타 한정): **없음 0건, 대역 0건.** 전체 현황은 위 「남은 없음/대역」.

이 이식의 RP 시간 읽기 경로: 어댑터가 보내는 글과 최근 메시지 꼬리 8개만 조회(`patch.mjs`의 `lvPushRpMaterial`)해 원본 `rememberRpTime`→`parseRpTime`에 넘기므로 새 형식도 같은 경로로 적용된다(대화 전체 조회 없음).
미검증: 실제 Lumiverse 화면에서 새 셀렉트의 표시·저장(단위·원작 시험은 통과, 실호스트 QA는 하지 않음).

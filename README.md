# 익명 커뮤니티 (Lumiverse) — `anon_community_lv`

현재 버전: **1.0.5-lv.2-v1** — Lumiverse 1.3.0 프런트엔드 UUID 검사 대응. `ctx.uuid.v4()`를 우선 사용하고, API가 없는 1.2.5에서는 HTTP/LAN에서도 사용 가능한 `crypto.getRandomValues`로 RFC4122 v4를 만듭니다.

> **비공식 개인 이식판 · 비공개 저장소 · 재배포 금지.** 원 공유글 기준 MIT, 개인용 비공개 포팅.

> ### 기억 서재는 따로 갔습니다
> 이 저장소는 예전에 **익명 커뮤니티 + 기억 서재**를 한 확장(`anon_memory_lv`)으로 묶었지만, 이제 **익명 커뮤니티만** 남깁니다.
> 기억 서재는 별도 확장으로 분리됐습니다: **https://github.com/mallang0723/marinara-memory-module** (`lumiverse` 브랜치).
>
> **이전 `anon_memory_lv`를 쓰고 있었다면:** 새 확장들을 설치하기 **전에** 옛 `anon_memory_lv`를 먼저 지워 주세요(둘 다 쓸 때도 마찬가지입니다). 식별자가 바뀌어(`anon_community_lv`) 옛 확장과 새 확장은 서로 다른 확장으로 인식되고, 저장 공간도 따로라서 **게시판 데이터는 비어 있는 채로 시작**합니다. 옛 확장을 그대로 두면 서랍 탭·Extras·Ctrl+K 항목과 인터셉터가 겹쳐 같은 소재가 두 번 들어갈 수 있습니다.
> 기억 서재를 계속 쓰려면 위 저장소의 확장을 따로 설치하세요.

Marinara 엔진용 **익명 커뮤니티**(tlsiddl)를 **Lumiverse(Spindle) 확장**으로 옮겼습니다. 지금 보는 채팅(RP)을 참고해 그 세계의 익명 게시판 글·댓글을 만들고, 고른 글을 다음 RP에 소재로 넣습니다.

## 원작과 라이선스

- 원작자: **tlsiddl** — https://github.com/tlsiddl/marinara-anon-community , 커밋 `7984842c2cd74055285bf6fb7feee98f0b4e2975` (manifest 2.3.58). **그 저장소에는 LICENSE 파일이 없습니다.**
- **원 공유글 기준 MIT, 개인용 비공개 포팅.** 원작은 공유된 커뮤니티 글에서 MIT로 공유됐고, 이 저장소는 저장소 소유자의 개인용·비공개 이식 승인에 따라 옮겼습니다. 공개 전환·재배포는 별도 결정입니다(**원작자의 게시 허락이 없어 비공개로 둡니다**). 자세한 해시와 사용 파일은 `NOTICE`.
- 원작 코드는 **고쳐 쓰지 않고** 그대로 둡니다. 익명 원본(`src/anon/vendor/extension.orig.js`)은 SHA-256으로 고정돼 있고(`npm run verify:original`), 화면은 빌드할 때 **앵커가 정확히 한 번 일치하는 패치**로만 바뀝니다(앵커가 0번·2번 이상이면 빌드 실패).
- Lumiverse·Marinara·원작자와 관계가 없는 비공식 이식입니다.

## 구성

```
spindle.json  package.json  NOTICE
src/backend.js            start(api): 라우터·인터셉터·생성 끝 이벤트·명령 연결
src/common/               store(userStorage 래퍼) · router · host-adapter · host-routes · injector(단일 인터셉터)
src/anon/                 원본(무수정) + patch.mjs + backend.js(RP 소재 대기열·저장)
src/shim/marinara.js      프런트↔백엔드 RPC, `marinara` 호환 객체
src/frontend.js shell.js  서랍 탭 · 입력창 Extras · Ctrl+K · 화면 마운트
src/overlay-guard.js      폰에서 화면을 닫는 길(닫기 버튼 · 뒤로가기 · Esc)
src/overrides.anon.css    원본 CSS 뒤에 붙는 덮어쓰기 시트(글자 15/13px · 44px · 대비 · 안전영역)
scripts/                  build · verify-original · browser-qa · qa-server
tests/                    단위(가짜 호스트) · tests/upstream-anon(원본 익명 테스트)
qa/                       브라우저 QA 하네스(서랍·Extras 대역)와 QA 백엔드
dist/                     빌드 산출물(커밋)
```

## 쓰는 법

- **서랍 탭**: `커뮤니티`. 화면을 열고, 이 채팅 상태와 `게시판 소재를 RP에 넣기` 스위치를 봅니다.
- **입력창 Extras**: `커뮤니티 열기`.
- **Ctrl+K**: `익명 커뮤니티 열기`.
- 화면은 원작처럼 화면 위에 뜨는 패널입니다(서랍 안이 아님). 폰에서는 화면 위 닫기 버튼과 뒤로가기(Android back)로, 데스크톱에서는 Esc와 원본의 닫기 버튼으로 닫습니다.
- **RP 소재**: 화면에서 고른 글(그리고 자동 소재)을 화면이 백엔드로 넘기면, 다음 일반 생성에 채팅 기록 바로 앞 시스템 메시지로 한 번 들어갑니다. 다시 생성·스와이프·이어쓰기·impersonate·quiet에는 들어가지 않습니다. 이미 같은 글이 프롬프트에 있으면 두 번 넣지 않고, 응답이 오류면 소재를 그대로 둡니다. 서랍 탭의 스위치를 끄면 어떤 소재도 붙지 않습니다.

## 권한

| 권한 | 쓰는 곳 |
|---|---|
| `generation` | 게시판 생성(`generate.quiet`), 연결 목록(`connections.list`), 생성 끝 이벤트 |
| `chats` | 채팅 목록·메타데이터(요약 `loom_summary`, 로어북 연결), LTM(`getMemories`) |
| `chat_mutation` | `chat.getMessages`(읽기만 합니다. 이 권한이 문턱입니다) |
| `characters` · `personas` | 화자 이름, 게시판 생성의 인물 참고 |
| `world_books` | 연결 로어북 참고, 게시글 요약을 로어북 항목으로 저장(원작 기능) |
| `interceptor` | 소재 주입 |
| `ui_panels` | 서랍 탭 |

`embeddings`는 요청하지 않습니다(기억 서재 쪽 기능이었습니다). 입력창 Extras·Ctrl+K·`userStorage`는 권한이 필요 없는 표면입니다(소스 주석 기준, 실호스트 확인 ⚠️).

## 저장 위치(모두 `userStorage`, 사용자별)

`anon/state.json`(게시판 전체; 180,000자 넘으면 원작이 gzip+base64로 감쌉니다) · `anon/state.v1.json`(옛 V1) · `settings.json`(소재 주입 스위치). 카드·채팅 메타데이터는 저장소로 쓰지 않습니다. 읽을 수 없는 파일은 `….broken-<시각>`으로 복사해 두고 **덮어쓰지 않습니다**.

로어북에 정리해 둔 게시글 항목의 표식은 항목의 `extensions.anon_community_lv`에 씁니다. 옛 `anon_memory_lv`에 쓴 표식은 **읽기만** 해서 이미 정리한 항목을 계속 알아봅니다.

## 빌드·시험

```bash
BUN_BIN=/path/to/bun npm run build   # 화면 패치 → dist/backend.js, dist/frontend.js (bun 1.4.0)
npm test                            # node --test: 단위 + 원본 익명 테스트
npm run verify:original
npm run qa:browser                  # Firefox + Chromium, 360×460 · 360×740(터치) · 1280×800, 밝/어두운 호스트 테마, 화면의 밝/어둠
npm run qa:insecure                 # 비보안 출처(http://qa.test, isSecureContext=false)만
```
브라우저 QA는 `PLAYWRIGHT_MODULE`, `FIREFOX_BIN`, `CHROMIUM_BIN` 환경변수가 필요하고(포트는 임의), 스크린샷은 `QA_SHOT_DIR`로 갑니다. 모델·외부 네트워크를 부르지 않습니다.

## 원작과 달라진 점

- 원작의 Marinara 서버 패치(`window.fetch` 후킹)는 쓰지 않습니다. 화면이 같은 원본 함수로 소재를 만들어 백엔드에 넘기고, 단일 인터셉터가 프롬프트에 넣습니다. 보내는 글의 RP 시각도 원작처럼 먼저 읽습니다: 글이 저장되면(`MESSAGE_SENT`) 화면이 그 글로 자동 소재를 다시 계산하고 인터셉터가 그 답을 최대 6초 기다립니다(`docs/anon-2.3.58-parity.md`). 원본 테스트 v42·v48(fetch 본문을 직접 보는 부분)은 건너뛰고 `tests/rp-material-e2e.test.js`가 같은 입력으로 대신합니다.
- 원본의 '기억 서재' 참고(생성 참고 칩, 설정 스위치, 읽기 함수, 프롬프트 3곳)는 **원본 그대로 들어 있습니다**(1.0.2-lv.1에서 복원). 본문은 별도 확장 「기억 서재」(`anon_memory_lv` 1.4.2-lv.1 이상)가 rpcPool(`anon_memory_lv.rendered`)로 내줍니다. 그 확장이 없거나 꺼져 있으면 원작이 기억 모듈이 없을 때 하던 대로 아무것도 표시·전송하지 않습니다. 원본 테스트 v52도 무수정으로 돕니다(`tests/anon-compat.md`).
- 채팅 요약은 `chat.metadata.loom_summary` 한 덩어리입니다. LTM 검색은 Lumiverse의 `getMemories`라서 점수·가중치 조절이 없습니다.
- 떠 있는 `커뮤니티` 런처 버튼은 없습니다(서랍 탭·Extras·Ctrl+K로 엽니다).

## ⚠️ 실호스트에서 확인하지 못한 것

이 저장소의 시험은 모두 가짜 Spindle 호스트와 브라우저 대역입니다. 아래는 실제 Lumiverse에서 봐야 합니다.

1. **무권한 표면** — Extras·Ctrl+K·`userStorage`가 권한 없이 되는지, Ctrl+K에 서랍 탭 항목과 우리 `열기` 명령이 **중복**으로 보이는지(중복이면 명령을 빼면 됩니다).
2. **Ctrl+K 방송** — 호스트가 명령 핸들러에 사용자 id를 주지 않아(`worker-runtime.ts:5195-5200`) 백엔드가 "명령 X, 채팅 Y"를 **모든 접속 프런트에 방송**하고, 그 채팅을 보고 있는 화면만 반응합니다. 한 사람이 쓰는 설치에선 문제없지만 다인 설치에선 같은 채팅을 보는 다른 사용자 화면도 반응할 수 있습니다.
3. **익명 상태 크기** — 게시판 전체를 한 번에 `sendToBackend`로 보냅니다. 프런트→백엔드 메시지 크기 제한이 있는지.
4. **폰(http) 실기기** — 비보안 출처는 보안 API를 지운 브라우저로 흉내 냈습니다. 번들 파싱 시간(약 390KB)과 패널의 체감은 실기기에서.
5. **로어북** — 연결 판별은 채팅·캐릭터·페르소나·전역 연결의 합집합입니다. 요약을 저장한 항목은 위치·역할 기본값을 씁니다.
6. **자동 RP 소재·기억 서재 참고** — 보내는 글의 시각을 `MESSAGE_SENT`→화면→인터셉터(최대 6초 대기) 순으로 먼저 읽는 길, 그리고 기억 서재 확장과의 rpcPool 왕복(`anon_community_lv.mem-req` ↔ `anon_memory_lv.rendered`)이 실제 호스트에서 이 순서·권한대로 도는지.
7. **라이선스** — 익명 커뮤니티 원본 저장소에 LICENSE가 없습니다. 공개·재배포 전에 원작자 허락이 필요합니다.

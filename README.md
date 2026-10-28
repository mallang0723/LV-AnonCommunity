# 익명 커뮤니티 + 기억 서재 (Lumiverse) — `anon_memory_lv`

> **비공식 개인 이식판 · 비공개 저장소 · 재배포 금지.** 원 공유글 기준 MIT, 개인용 비공개 포팅.

Marinara 엔진용 확장 두 개를 **Lumiverse(Spindle) 확장 하나**로 옮겼습니다.

| 원작 | 하는 일 |
|---|---|
| **익명 커뮤니티** (tlsiddl) | 지금 보는 채팅(RP)을 참고해 그 세계의 익명 게시판 글·댓글을 만들고, 고른 글을 다음 RP에 소재로 넣습니다. |
| **기억 서재** (tlsiddl, marinara-memory-module) | 긴 RP를 장면·챕터·사실·미해결 장부로 정리해 두었다가 답변 직전에 프롬프트에 넣습니다. 화면에서 보고 고칩니다. |

둘을 한 확장에 둔 이유: 익명 커뮤니티가 기억 서재가 만든 기억 문자열을 읽는데, Lumiverse에서 확장끼리 서로 부르는 길(`rpcPool`)은 인자가 없어 "이 채팅의 기억"을 요청할 수 없습니다. 같은 워커 안 함수 호출로만 연동이 됩니다. 또 확장당 인터셉터가 1개뿐이라(두 번째 등록이 첫 번째를 해제) 기억 주입과 RP 소재 주입을 한 디스패처가 함께 관리해야 합니다.

## 원작과 라이선스

- 원작자: **tlsiddl**
- 익명 커뮤니티 — https://github.com/tlsiddl/marinara-anon-community , 커밋 `af7bf64ccc013ec689bc8f749014d4454e12a05a` (manifest 2.3.56). **그 저장소에는 LICENSE 파일이 없습니다.**
- 기억 서재 — https://github.com/tlsiddl/marinara-memory-module , 커밋 `3b12f818c1bef52444141505482a94d230fbd3be` (runtime 0.10.4). MIT (`LICENSE-memory-module.MIT`).
- **원 공유글 기준 MIT, 개인용 비공개 포팅.** 두 원작은 공유된 커뮤니티 글에서 MIT로 공유됐고, 이 저장소는 저장소 소유자의 개인용·비공개 이식 승인에 따라 옮겼습니다. 공개 전환·재배포는 별도 결정입니다. 자세한 해시와 사용 파일은 `NOTICE`.
- 원작 코드는 **고쳐 쓰지 않고** 그대로 둡니다. 기억 코어 5개(`src/memory/core/*.cjs`), 익명 원본(`src/anon/vendor/extension.orig.js`), 기억 화면 3개(`src/memory/ui/*.orig.*`)는 SHA-256으로 고정돼 있고(`npm run verify:original`), 화면은 빌드할 때 **앵커가 정확히 한 번 일치하는 패치**로만 바뀝니다(앵커가 0번·2번 이상이면 빌드 실패).
- Lumiverse·Marinara·원작자와 관계가 없는 비공식 이식입니다.

## 구성

```
spindle.json  package.json  NOTICE  LICENSE-memory-module.MIT
src/backend.js            start(api): 라우터·인터셉터·매크로·이벤트·명령 연결
src/common/               store(userStorage 래퍼) · router · host-adapter · host-routes · injector(단일 인터셉터)
src/memory/core/          원본 순수 로직 5개(무수정) · service.js(원본 service.cjs 접착층 재작성) · routes.js(라우트 30개) · api.js
src/memory/ui/            원본 화면 3개(무수정) + patch.mjs
src/anon/                 원본(무수정) + patch.mjs + backend.js(RP 소재 대기열·저장)
src/shim/marinara.js      프런트↔백엔드 RPC, `marinara` 호환 객체
src/frontend.js shell.js  서랍 탭 2개 · 입력창 Extras · Ctrl+K · 화면 마운트
src/overrides.*.css       원본 CSS 뒤에 붙는 덮어쓰기 시트(글자 15/13px · 44px · 대비)
scripts/                  build · verify-original · browser-qa · qa-server
tests/                    단위(가짜 호스트) · tests/upstream(원본 순수 로직 테스트) · tests/upstream-anon(원본 익명 테스트)
qa/                       브라우저 QA 하네스(서랍·Extras 대역)와 QA 백엔드
dist/                     빌드 산출물(커밋)
```

## 쓰는 법

- **서랍 탭 두 개**: `커뮤니티`, `기억 서재`. 각 탭에서 화면을 열고, 이 채팅의 상태와 스위치를 봅니다.
- **입력창 Extras**: `커뮤니티 열기`, `기억 서재 열기`.
- **Ctrl+K**: `익명 커뮤니티 열기`, `기억 서재 열기`, `이 방 기억 이어서 정리`, `이 방 기억 켜기/끄기`.
- 두 화면은 원작처럼 화면 위에 뜨는 패널입니다(서랍 안이 아님).
- **기억 켜기**: 기억 서재 > 설정에서 `기억 정리에 쓸 연결`을 고르면 **바로 저장**됩니다. 이 방에서 `기억 사용`을 켜고 `이어서 정리`를 누르면 정리가 시작됩니다. 이후엔 답변마다 자동으로 갱신됩니다.
- **프롬프트에 들어가는 방법**: (1) 기본은 인터셉터가 채팅 기록 바로 앞에 시스템 메시지 한 개를 넣습니다. (2) 프리셋에 `{{memory_ledger}}` 매크로를 넣어 쓸 수도 있습니다 — 이미 들어 있는 기억 블록은 **최신 내용으로 교체**되고 두 번 들어가지 않습니다. 매크로 이름이 원작의 `{{기억}}`이 아닌 이유: Lumiverse 매크로 문법은 영문·숫자·`_`·`-`만 이름으로 받습니다(`src/macros/MacroLexer.ts:136`).
- **익명 커뮤니티의 RP 소재**: 화면에서 고른 글(그리고 자동 소재)을 화면이 백엔드로 넘기면, 다음 일반 생성에 시스템 메시지로 한 번 들어갑니다. 다시 생성·스와이프·이어쓰기·impersonate·quiet에는 들어가지 않습니다.
- **시간 예산**: 인터셉터는 호스트 기본 10초 안에 끝나야 합니다. 이 확장은 **6초**를 예산으로 잡고(서랍 `기억 서재` 탭의 `기억 주입에 쓸 수 있는 시간`에서 4·6·8·10초), 뜻 찾기 질의는 4초, 모델 회상은 남은 시간이 3초 미만이면 시작하지 않고 원작의 빠른 회상(`fastRecall`)으로 대신합니다. 모든 단계가 시간 제한으로 끊기고, 어떤 오류도 인터셉터 밖으로 던지지 않습니다.

## 권한

| 권한 | 쓰는 곳 |
|---|---|
| `generation` | 기억·게시판 생성(`generate.quiet`), 연결 목록(`connections.list`), 생성 끝 이벤트 |
| `chats` | 채팅 목록·메타데이터(요약 `loom_summary`, 로어북 연결), LTM(`getMemories`) |
| `chat_mutation` | `chat.getMessages`(읽기만 합니다. 이 권한이 문턱입니다) |
| `characters` · `personas` | 화자 이름, 게시판 생성의 인물 참고 |
| `world_books` | 연결 로어북 참고, 게시글 요약을 로어북 항목으로 저장(원작 기능) |
| `interceptor` | 기억·소재 주입 |
| `ui_panels` | 선택 — 이 버전은 떠 있는 위젯을 쓰지 않습니다 |

`embeddings`(뜻으로 찾기)는 **현재 매니페스트에서 요청하지 않습니다.** 구버전 루미버스(1.2.5 main 빌드 등)는 이 권한 이름을 몰라 시작 때 `Invalid permission: embeddings`로 백엔드가 뜨지 않기 때문입니다. 뜻 기반 회상(임베딩)은 이 권한을 아는 더 새 루미버스가 필요하며, 지금은 꺼진 채 나머지 기억 기능이 동작합니다.

서랍 탭·입력창 Extras·Ctrl+K·매크로·`userStorage`는 권한이 필요 없는 표면입니다(소스 주석 기준, 실호스트 확인 ⚠️).

## 저장 위치(모두 `userStorage`, 사용자별)

`anon/state.json`(게시판 전체; 180,000자 넘으면 원작이 gzip+base64로 감쌉니다) · `anon/state.v1.json`(옛 V1) · `memory/settings.json`(연결·회상·임베딩·방별 켜짐·창 크기·주입 시간) · `memory/chats/<채팅>.json`(장부) · `.scenes.json`(장면·챕터·큰 흐름·사실) · `.vectors.json`(뜻 색인) · `.scene-error.txt`. 카드·채팅 메타데이터는 저장소로 쓰지 않습니다. 읽을 수 없는 파일은 `….broken-<시각>`으로 복사해 두고 **덮어쓰지 않습니다**(복구 안내가 화면에 뜹니다).

## 빌드·시험

```bash
BUN_BIN=/path/to/bun npm run build   # 화면 패치 → dist/backend.js, dist/frontend.js (bun 1.4.0)
npm test                            # node --test: 단위 + 원본 테스트
npm run verify:original
npm run qa:browser                  # Firefox + Chromium, 360×460 · 360×740(터치) · 1280×800, 밝/어두운 호스트 테마, 두 화면의 밝/어둠
npm run qa:insecure                 # 비보안 출처(http://qa.test, isSecureContext=false)만
```
브라우저 QA는 `PLAYWRIGHT_MODULE`, `FIREFOX_BIN`, `CHROMIUM_BIN` 환경변수가 필요하고(포트는 임의), 스크린샷은 `QA_SHOT_DIR`로 갑니다. 모델·외부 네트워크를 부르지 않습니다.

## 원작과 달라진 점

- 원작 서버 패치(`registerHooks`로 Marinara 소스에 한 줄 삽입)·`install.sh`·CLI·`mm`은 가져오지 않았습니다. `service.cjs`는 같은 논리(배치·재시도·반으로 쪼개기·장면/챕터/큰 흐름 순서·회상)로 **다시 썼습니다**.
- **원작 기준 커밋**: tlsiddl/marinara-memory-module `09d0699`(원작 런타임 0.10.9). 3b12f81(0.10.4) 이후 변경 중 이 이식에 해당하는 것만 옮겼습니다: 채팅 분기 때 기억 이어받기(0.10.7), 이미 표현한 내용을 되풀이하지 않게 하는 기억 지침과 정정 요청 범위 한정(0.10.8, 0.10.9). Windows 설치 수정과 `<speaker>` 태그 생성·복구(0.10.5, 0.10.6)는 Marinara 전용이라 옮기지 않았습니다.
- **분기 이어받기**: Lumiverse가 채팅을 분기하면 보내는 `CHAT_FORKED` 이벤트(권한 불필요, 원본 id·새 id·메시지 id 대응표 포함)를 받아, 원본의 장부·장면·사실·챕터·큰 흐름·뜻 색인·방별 설정을 새 방으로 복사합니다. 메시지 id와 원문 번호는 새 방 것으로 다시 연결하고, 과거 메시지에서 분기하면 그 뒤 내용은 제외합니다. 새 방에 기억 파일이나 설정이 이미 있으면 덮어쓰지 않습니다. 원작은 서버 `onSend` 훅이었고, 여기서는 이벤트로 대신합니다(이벤트가 첫 답변보다 늦게 오는 경우는 실호스트에서 확인하지 못했습니다). 업데이트 전에 만든 분기는 소급하지 않습니다.
- 말풍선 `<speaker>` 태그 복구·생성 지침(Marinara 전용)과 게임 상태 트래커 시계는 없습니다(작중 시간은 본문 날짜 줄만 읽습니다). 라우트 `speaker-tags`는 항상 꺼짐으로 답합니다.
- 수동 메모 파일(`<채팅>.txt`)은 옮기지 않았습니다(원작도 파일을 직접 고치는 방식이었습니다).
- 채팅 요약은 `chat.metadata.loom_summary` 한 덩어리입니다. LTM 검색은 `getMemories`라서 점수·가중치 조절이 없습니다.
- 모델 JSON 모드(`response_format`)는 먼저 시도하고, 거절되면 그 연결은 빼고 다시 묻습니다.
- 연결·회상 옵션은 **고르는 즉시 저장**됩니다(원작은 저장 버튼). 연결이 없으면 "연결을 고르세요" 안내가 첫 칸에 있습니다.
- 임베딩은 마리나라 연결에 딸린 설정이 아니라 Lumiverse의 **임베딩 연결**(설정 > 임베딩)을 씁니다. 기본은 대표 연결입니다.

## ⚠️ 실호스트에서 확인하지 못한 것

이 저장소의 시험은 모두 가짜 Spindle 호스트와 브라우저 대역입니다. 아래는 실제 Lumiverse에서 봐야 합니다.

1. **인터셉터 지연** — 실제 모델로 6초 예산이 맞는지, 호스트가 사용자 설정(10초 미만)이면 어떤지. 타입에는 `interceptorDeadlineAt`이 있지만 스테이징 호스트 소스는 값을 채우지 않습니다(있으면 쓰도록 해 뒀습니다).
2. **무권한 표면** — 서랍 탭·Extras·Ctrl+K·매크로·`userStorage`가 권한 없이 되는지, Ctrl+K에 서랍 탭 항목과 우리 `열기` 명령이 **중복**으로 보이는지(중복이면 두 명령을 빼면 됩니다).
3. **Ctrl+K 방송** — 호스트가 명령 핸들러에 사용자 id를 주지 않아(`worker-runtime.ts:5195-5200`) 백엔드가 "명령 X, 채팅 Y"를 **모든 접속 프런트에 방송**하고, 그 채팅을 보고 있는 화면만 반응합니다. 한 사람이 쓰는 설치에선 문제없지만 다인 설치에선 같은 채팅을 보는 다른 사용자 화면도 반응할 수 있습니다.
4. **모델 JSON 모드** — `generate.quiet`가 `response_format`을 연결 종류별로 어떻게 처리하는지. 장부 읽기가 JSON을 못 주는 모델은 한 번 재시도 후 배치를 반으로 줄입니다.
5. **메시지 식별** — 원작은 `rowid`, 여기서는 `index_in_chat + 1`과 메시지 `id`+본문 해시입니다. 삭제·브랜치·스와이프 뒤 `reconcile`이 맞게 되돌리는지 실제 채팅에서.
6. **숨김 메시지** — `extra.hidden` 메시지도 **읽습니다**(이야기의 일부로 봅니다).
7. **그룹 채팅 화자** — `message.name`이 화자 이름으로 믿을 만한지, 페르소나 이름 출처.
8. **채팅 창 크기** — Lumiverse에는 방별 메시지 한도가 없어 `window` 설정(기본 30)을 씁니다. 실제 프롬프트에 몇 개가 들어가는지와 어긋나면 "장면으로 접는 시점"이 어긋납니다.
9. **저장 규모·지연** — 장면·벡터 JSON이 수 MB가 될 때의 쓰기 시간. `userStorage.write`는 임시 파일 후 이름 바꾸기가 아니라 바로 쓰기입니다(`worker-host-storage-api.ts:272-279`); 쓰기는 500ms 디바운스와 작업 끝 플러시를 합니다.
10. **익명 상태 크기** — 게시판 전체를 한 번에 `sendToBackend`로 보냅니다. 프런트→백엔드 메시지 크기 제한이 있는지.
11. **폰(http) 실기기** — 비보안 출처는 보안 API를 지운 브라우저로 흉내 냈습니다. 번들 파싱 시간(약 550KB)과 두 패널의 체감은 실기기에서.
12. **로어북** — 연결 판별은 채팅·캐릭터·페르소나·전역 연결의 합집합입니다. 요약을 저장한 항목은 위치·역할 기본값을 씁니다.
13. **자동 RP 소재** — 원작은 보내는 입력창 글(`userMessage`)에서 RP 시각을 읽었지만, 여기선 저장된 최근 메시지에서만 읽습니다.
14. **라이선스** — 익명 커뮤니티 원본 저장소에 LICENSE가 없습니다. 공개·재배포 전에 다시 확인해야 합니다.

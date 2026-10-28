// Turns the unmodified anon community original (vendor/extension.orig.js, an IIFE that installs itself into Marinara) into
// a module the Lumiverse frontend can mount: `export function mountAnon(marinara, LV)`.
//  - `marinara`: a compatible host object (src/shim/marinara.js) — it shadows the global the original looks for,
//  - `LV`: the few places where Lumiverse differs (active chat, where the panel goes, chat-change hook, material hand-over, CSS).
// Every patch point is an anchor that must match exactly once, so a changed original fails the build instead of shipping silently.
import { createHash } from 'node:crypto';
import { replaceAnchor, replaceRange } from '../patch-util.mjs';

export const ORIGINAL_SHA256 = '3e5c5a232789d87a77e7aa1ed789afa0cece928d74ea3103cf2ab2cc0d2a19e3';

const MATERIAL = `  // LV: Lumiverse's host cannot be hooked through window.fetch (and the original body field generationGuide does not exist).
  // The material the original would have attached to the next normal generation is computed here with the original's own
  // functions (pinnedRpMaterial / optionalRpMaterial) and handed to the backend, whose single interceptor adds it as one
  // system message. It is pushed again whenever the selection, the chat or the board data changes.
  let lvPushTimer = 0, lvPushing = false;
  const lvAutoIds = new Map();
  function installRpMaterialHook() { lvSchedulePush(); }
  function lvSchedulePush(ms = 250) {
    if (disposed) return;
    if (lvPushTimer) timers.clear(lvPushTimer);
    lvPushTimer = timers.set(() => { lvPushTimer = 0; void lvPushRpMaterial(state.activeChatId); }, ms);
  }
  async function lvPushRpMaterial(chatId) {
    if (disposed || !state.data || !chatId || lvPushing) { if (lvPushing) lvSchedulePush(400); return; }
    lvPushing = true;
    try {
      const board = state.data.boards[chatId];
      let pinned = "", auto = "", ids = [], count = 0;
      if (board && canUseRpMaterial(chatId)) {
        count = selectedRpPosts(chatId).length;
        pinned = pinnedRpMaterial(chatId);
        const session = rpMaterialSessions.get(chatId) || { used: new Set(), skip: 0, pending: false };
        rpMaterialSessions.set(chatId, session);
        if (povOf(chatId).mode === "world" && state.data.settings.rpTimeRead && state.data.settings.rpInject && !session.skip) {
          try {
            const payload = await api(\`chats/\${encodeURIComponent(chatId)}/messages?limit=8\`, { timeoutMs: 4000 });
            const messages = extractArray(payload,["messages","items","results"]).filter(m => ["assistant","user","narrator"].includes(m?.role) && !parseRecord(m.extra).hiddenFromUser);
            const now = rememberRpTime(chatId,messages);
            if (now !== null) {
              board.rpNow = now;
              const automatic = optionalRpMaterial(chatId,now,session.used);
              if (automatic) { auto = automatic.text; ids = automatic.ids; }
            }
          } catch (e) { log.warn("자동 롤플 소재 생략",e); }
        }
      }
      lvAutoIds.set(chatId, ids);
      await LV.setRpMaterial(chatId, { pinned, auto, ids });
      const chars = (pinned + auto).length;
      setRpInjectionStatus(chatId, chars ? { message: \`다음 RP 생성에 선택 소재 \${count}개\${auto ? " + 자동 소재" : ""}를 붙여요 · \${chars.toLocaleString("ko-KR")}자 · 응답 대기\`, chars, count } : { message: "붙일 소재가 없어요.", count });
    } catch (e) { log.warn("롤플 소재 준비 실패", e); }
    finally { lvPushing = false; }
  }
  // the backend tells the screen which reply carried the material (original: session.used / session.skip after a good response)
  registerCleanup(LV.onRpMaterialUsed(({ chatId, ids }) => {
    const session = rpMaterialSessions.get(chatId) || { used: new Set(), skip: 0, pending: false };
    rpMaterialSessions.set(chatId, session);
    const sent = Array.isArray(ids) ? ids : lvAutoIds.get(chatId) || [];
    if (sent.length) { sent.forEach(id => session.used.add(id)); session.skip = 2; if (session.used.size > CAPS.posts) session.used = new Set(sent); }
    else if (session.skip) session.skip--;
    setRpInjectionStatus(chatId, { message: "선택 소재를 붙인 RP 생성이 끝났어요.", count: selectedRpPosts(chatId).length });
    lvSchedulePush(50);
  }));

`;

export function patchAnon(source, { vm = false } = {}) {
    const sha = createHash('sha256').update(source).digest('hex');
    if (sha !== ORIGINAL_SHA256) throw new Error(`anon original changed: sha256 ${sha} != pinned ${ORIGINAL_SHA256}`);
    let s = source;
    // vm form (tests only): keeps the original's `(() => { ... })();` shape so the upstream tests can inject their probes at the end
    s = replaceAnchor(s, '(() => {\n  "use strict";\n  // ── 익명 커뮤니티 v2', vm ? '(() => {\n  "use strict";\n  const marinara = globalThis.marinara, LV = globalThis.LV || NULL_LV;\n  // ── 익명 커뮤니티 v2' : 'export function mountAnon(marinara, LV) {\n  "use strict";\n  // ── 익명 커뮤니티 v2', { name: 'iife open' });
    // the active chat comes from the host (ctx.getActiveChat), not from Marinara's localStorage key
    s = replaceAnchor(s, 'const v = localStorage.getItem("marinara-active-chat-id");', 'const v = LV.activeChatId();', { name: 'active chat id' });
    // the panel is attached where the shell says (document.body for the overlay), see src/frontend.js
    s = replaceAnchor(s, '    document.body.append(host);\n    registerCleanup(() => host.remove());', '    LV.mountHost(host);\n    registerCleanup(() => host.remove());', { name: 'mount host' });
    // no floating launcher: the drawer tab, the input-bar action and Ctrl+K open the panel
    s = replaceAnchor(s, '<button type="button" class="launcher" data-act="toggle-app" aria-label="익명 커뮤니티 열기" title="끌어서 옮길 수 있어요"><b>커뮤니티</b></button>\n      ', '', { name: 'launcher button' });
    // this build is the community only: the original's optional "기억 서재" reference (memory library) is removed completely
    // (source list, chip, settings switch, status line, the read itself, the three prompt call sites, the default and its sanitizer)
    s = replaceAnchor(s, ',["ltmRead","LTM 기억"],["memoryRead","기억 서재"]];', ',["ltmRead","LTM 기억"]];', { name: 'memory source chip' });
    s = replaceAnchor(s, '${s.memoryRead ? `<div class="ref-sub">${memoryStatusHtml(chatId)}</div>` : ""}', '', { name: 'memory status line' });
    s = replaceRange(s, '<label class="rowset"><span>기억 서재<small>', '<h2>채팅 요약 참고</h2>', '', 'memory settings switch');
    s = replaceAnchor(s, ',"ltmRead","memoryRead"].includes(key)', ',"ltmRead"].includes(key)', { name: 'memory toggle key' });
    s = replaceAnchor(s, ' memoryRead: true,', '', { name: 'memory default' });
    s = replaceAnchor(s, ' memoryRead: s.memoryRead !== false,', '', { name: 'memory sanitizer' });
    s = replaceAnchor(s, '      const memory = await timedSource("기억 서재",()=>readMemoryReferences(chatId,id.povMode));\n', '', { name: 'memory read call', count: 3 });
    s = replaceAnchor(s, '${memory ? `${memory}\\n\\n` : ""}', '', { name: 'memory prompt part', count: 3 });
    s = replaceRange(s, '  // ── 기억 서재(marinara-memory-module) 연동 ──', '  const loreReadCache = new Map();', '', 'memory library block');
    // our override sheet (sizes / tap targets / host theme) comes after the original's CSS, in all three places it is used
    s = replaceAnchor(s, 'sheet.replaceSync(SHADOW_CSS + POV_CSS)', 'sheet.replaceSync(SHADOW_CSS + POV_CSS + LV.css)', { name: 'css adopted' });
    s = replaceAnchor(s, 'st.textContent = SHADOW_CSS + POV_CSS;', 'st.textContent = SHADOW_CSS + POV_CSS + LV.css;', { name: 'css style tag' });
    s = replaceAnchor(s, '(SHADOW_CSS + POV_CSS).replace(/:host/g', '(SHADOW_CSS + POV_CSS + LV.css).replace(/:host/g', { name: 'css fallback' });
    // chat switch: the host tells us (events), the original polled localStorage on popstate / storage / visibility
    s = replaceAnchor(s, '    on(window, "popstate", refreshRoom);\n', '    registerCleanup(LV.onChat(refreshRoom));\n    on(window, "popstate", refreshRoom);\n', { name: 'chat change hook' });
    // push the material when the room changes and after every successful save
    s = replaceAnchor(s, '    state.activeChatId = id;\n    if (state.viewChatId === id) state.viewChatId = "";', '    state.activeChatId = id;\n    lvSchedulePush();\n    if (state.viewChatId === id) state.viewChatId = "";', { name: 'push on room change' });
    s = replaceAnchor(s, 'state.saveError=null;refreshSaveNotice();return true;', 'state.saveError=null;refreshSaveNotice();lvSchedulePush();return true;', { name: 'push after save' });
    // the fetch hook becomes the material hand-over
    s = replaceRange(s, '  function installRpMaterialHook() {', '  function cleanup() {', MATERIAL, 'rp material hook');
    // the shell's overlay guard (floating close button, back button) is told whenever the panel is (re)drawn open or closed
    s = replaceAnchor(s, '    panel.hidden = !state.open;\n    if (!state.open) { panel.replaceChildren(); return; }', '    panel.hidden = !state.open;\n    LV.onOpen?.(state.open);\n    if (!state.open) { panel.replaceChildren(); return; }', { name: 'open state hook' });
    // return a handle instead of an immediately-invoked function
    s = replaceAnchor(s, '  else installDom();\n})();', vm ? '  else installDom();\n})();' : '  else installDom();\n  return { open: () => openApp(), close: () => closeApp(), dispose: cleanup, isOpen: () => state.open, refreshMaterial: () => lvSchedulePush(0) };\n}', { name: 'iife close' });
    // vm form only: community-v53 assigns a stub to the removed readMemoryReferences; a plain binding keeps that assignment legal
    return vm ? `let readMemoryReferences;\nconst NULL_LV = { activeChatId: () => "", mountHost() {}, onChat: () => () => {}, setRpMaterial: async () => {}, onRpMaterialUsed: () => () => {}, onOpen() {}, css: "" };\n${s}` : s;
}

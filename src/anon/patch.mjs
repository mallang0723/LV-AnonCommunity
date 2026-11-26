// Turns the unmodified anon community original (vendor/extension.orig.js, an IIFE that installs itself into Marinara) into
// a module the Lumiverse frontend can mount: `export function mountAnon(marinara, LV)`.
//  - `marinara`: a compatible host object (src/shim/marinara.js) — it shadows the global the original looks for,
//  - `LV`: the few places where Lumiverse differs (active chat, where the panel goes, chat-change hook, material hand-over, CSS).
// Every patch point is an anchor that must match exactly once, so a changed original fails the build instead of shipping silently.
import { createHash } from 'node:crypto';
import { replaceAnchor, replaceRange } from '../patch-util.mjs';

export const ORIGINAL_SHA256 = 'ca476fe4e61a42a3848fea3e1579133631256667c77cc28307b166d83a06d517';

const MATERIAL = `  // LV: Lumiverse's host cannot be hooked through window.fetch (and the original body field generationGuide does not exist).
  // The material the original would have attached to the next normal generation is computed here with the original's own
  // functions (pinnedRpMaterial / optionalRpMaterial) and handed to the backend, whose single interceptor adds it as one
  // system message. It is pushed again whenever the selection, the chat or the board data changes.
  let lvPushTimer = 0, lvPushing = false;
  const lvAutoIds = new Map();
  // The original read the RP time from the message being sent first (parseRpTime(body.userMessage) ?? rememberRpTime(...)). Here the
  // backend tells the screen about the message as soon as it is saved (LV.onUserMessage) and holds the next generation until the
  // material for that message is handed over (forMessage); chat -> { text, id, at }, used once.
  const lvOutgoing = new Map();
  function installRpMaterialHook() { lvSchedulePush(); }
  function lvSchedulePush(ms = 250) {
    if (disposed) return;
    if (lvPushTimer) timers.clear(lvPushTimer);
    lvPushTimer = timers.set(() => { lvPushTimer = 0; void lvPushRpMaterial(state.activeChatId); }, ms);
  }
  async function lvPushRpMaterial(chatId, outgoing) {
    if (outgoing) lvOutgoing.set(chatId, outgoing);
    if (disposed || !state.data || !chatId || lvPushing) { if (lvPushing) lvSchedulePush(400); return; }
    lvPushing = true;
    const out = lvOutgoing.get(chatId);
    lvOutgoing.delete(chatId);
    const sent = out && Date.now() - out.at < 30000 ? out : null;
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
            const now = parseRpTime(sent?.text) ?? rememberRpTime(chatId,messages);
            if (now !== null) {
              board.rpNow = now;
              const automatic = optionalRpMaterial(chatId,now,session.used);
              if (automatic) { auto = automatic.text; ids = automatic.ids; }
            }
          } catch (e) { log.warn("자동 롤플 소재 생략",e); }
        }
      }
      lvAutoIds.set(chatId, ids);
      await LV.setRpMaterial(chatId, { pinned, auto, ids, forMessage: sent?.id || "" });
      const chars = (pinned + auto).length;
      setRpInjectionStatus(chatId, chars ? { message: \`다음 RP 생성에 선택 소재 \${count}개\${auto ? " + 자동 소재" : ""}를 붙여요 · \${chars.toLocaleString("ko-KR")}자 · 응답 대기\`, chars, count } : { message: "붙일 소재가 없어요.", count });
    } catch (e) {
      log.warn("롤플 소재 준비 실패", e);
      // original: a failure leaves the request as it was (no material); the backend must not wait for an answer that will not come
      if (sent?.id) { try { await LV.setRpMaterial(chatId, { pinned: "", auto: "", ids: [], forMessage: sent.id }); } catch {} }
    }
    finally { lvPushing = false; }
  }
  registerCleanup(LV.onUserMessage(({ chatId, messageId, text }) => {
    if (!chatId) return;
    if (disposed || !state.data) { void LV.setRpMaterial(chatId, { pinned: "", auto: "", ids: [], forMessage: messageId }); return; }
    void lvPushRpMaterial(chatId, { text: String(text || ""), id: messageId, at: Date.now() });
  }));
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
    // Keep every original ID prefix, routing generation through the captured host context.
    s = replaceAnchor(s, "  const uid = (p = \"x\") => `${p}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`}`;", "  const uid = (p = \"x\") => `${p}-${LV.newId()}`;", { name: 'frontend uuid helper' });
    // vm form (tests only): keeps the original's `(() => { ... })();` shape so the upstream tests can inject their probes at the end
    s = replaceAnchor(s, '(() => {\n  "use strict";\n  // ── 익명 커뮤니티 v2', vm ? '(() => {\n  "use strict";\n  const marinara = globalThis.marinara, LV = { ...NULL_LV, ...globalThis.LV };\n  // ── 익명 커뮤니티 v2' : 'export function mountAnon(marinara, LV) {\n  "use strict";\n  // ── 익명 커뮤니티 v2', { name: 'iife open' });
    // the active chat comes from the host (ctx.getActiveChat), not from Marinara's localStorage key
    s = replaceAnchor(s, 'const v = localStorage.getItem("marinara-active-chat-id");', 'const v = LV.activeChatId();', { name: 'active chat id' });
    // the panel is attached where the shell says (document.body for the overlay), see src/frontend.js
    s = replaceAnchor(s, '    document.body.append(host);\n    registerCleanup(() => host.remove());', '    LV.mountHost(host);\n    registerCleanup(() => host.remove());', { name: 'mount host' });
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
    // 하단 블록 빼고 읽기: the text of the recent turns that goes into the model prompt is the backend's `promptContent` (bottom blocks
    // stripped) when it sent one; the RP clock above keeps reading the stored `content`
    s = replaceAnchor(s, 'return `[${i + 1} · ${speaker}] ${cleanText(m.content, 5000)}`;', 'return `[${i + 1} · ${speaker}] ${cleanText(m.promptContent ?? m.content, 5000)}`;', { name: 'prompt text without bottom blocks' });
    // the shell's overlay guard (floating close button, back button) is told whenever the panel is (re)drawn open or closed
    s = replaceAnchor(s, '    panel.hidden = !state.open;\n    if (!state.open) { panel.replaceChildren(); return; }', '    panel.hidden = !state.open;\n    LV.onOpen?.(state.open);\n    if (!state.open) { panel.replaceChildren(); return; }', { name: 'open state hook' });
    // return a handle instead of an immediately-invoked function
    s = replaceAnchor(s, '  else installDom();\n})();', vm ? '  else installDom();\n})();' : '  else installDom();\n  return { open: () => openApp(), close: () => closeApp(), dispose: cleanup, isOpen: () => state.open, refreshMaterial: () => lvSchedulePush(0) };\n}', { name: 'iife close' });
    return vm ? `let testId = 0;\nconst NULL_LV = { newId: () => "test-id-" + ++testId, activeChatId: () => "", mountHost() {}, onChat: () => () => {}, setRpMaterial: async () => {}, onRpMaterialUsed: () => () => {}, onUserMessage: () => () => {}, onOpen() {}, css: "" };\n${s}` : s;
}

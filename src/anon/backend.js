// Anon community, backend side: the board-material queue, the screen's storage, and the glue routes.
// The original hooked window.fetch and added the chosen post to the next /api/generate body (generationGuide). Here the
// screen computes the material (same functions as the original) and hands it to the backend (RPC); the single interceptor
// (src/common/injector.js) adds it as one system message to the next normal generation.
//  - `pinned`: what the user selected (stays until the screen changes it, like the original which sent it with every reply),
//  - `auto`:   the automatic, time-windowed material (spent by the reply that carried it; the screen then marks its ids used,
//              the original's session.used/skip bookkeeping, and pushes the next one).
export function createAnonBackend({ log = () => {}, store = null, notify = () => {}, now = () => Date.now(), freshWaitMs = 6000, freshTtlMs = 15_000 } = {}) {
    /** `${userId}\0${chatId}` -> {pinned, auto, ids, at, used} */
    const pending = new Map();
    const key = (userId, chatId) => `${userId}\u0000${chatId}`;
    const need = (userId, chatId) => { if (!userId) throw new Error('userId required'); if (typeof chatId !== 'string' || !chatId) throw new Error('chatId required'); };
    const clip = v => String(v || '').trim().slice(0, 60_000);

    // ---- the message being sent (original: body.userMessage, read by the fetch hook at send time) ----
    // Lumiverse saves the user's message before it generates, so the backend hears MESSAGE_SENT first (`sent`), tells the screen,
    // and the interceptor waits (bounded) for the screen's answer (`set` with forMessage = that message id) before it reads the
    // material. `live` = the screen answered the last time (a closed screen must not make every send wait).
    /** key -> { id, at, done, promise, resolve } */
    const waiting = new Map();
    const live = new Map();
    function sent(userId, chatId, messageId, text) {
        need(userId, chatId);
        if (!messageId) return false;
        let resolve; const promise = new Promise(r => { resolve = r; });
        waiting.set(key(userId, chatId), { id: String(messageId), at: now(), promise, resolve });
        try { notify(userId, { event: 'user-message', chatId, messageId: String(messageId), text: String(text || '').slice(0, 100_000) }); } catch { /* frontend gone */ }
        return true;
    }
    /** 'none' (no send to wait for, or the screen is not answering), 'fresh' (the screen answered for this send), 'timeout' (it did not answer in time). Consumes the wait. */
    async function waitFresh(userId, chatId) {
        const k = key(userId, chatId), w = waiting.get(k);
        if (!w) return 'none';
        if (now() - w.at > freshTtlMs || live.get(k) !== true) { waiting.delete(k); return 'none'; }
        let timer;
        const timeout = new Promise(r => { timer = setTimeout(() => r('timeout'), freshWaitMs); });
        const outcome = await Promise.race([w.promise.then(() => 'fresh'), timeout]);
        clearTimeout(timer);
        if (waiting.get(k) === w) waiting.delete(k);
        if (outcome === 'timeout') {
            live.set(k, false);
            // the automatic part was computed before this message: never send it stale (the original sends the pinned part only when its lookup fails)
            const m = pending.get(k);
            if (m) { m.auto = ''; m.ids = []; if (!m.pinned) pending.delete(k); }
        }
        return outcome;
    }

    function set(userId, chatId, { pinned = '', auto = '', text = '', ids = [], forMessage = '' } = {}) {
        need(userId, chatId);
        const p = clip(pinned), a = clip(auto || text);
        const k = key(userId, chatId);
        live.set(k, true);
        try {
            if (!p && !a) { pending.delete(k); return { pending: false }; }
            pending.set(k, { pinned: p, auto: a, ids: Array.isArray(ids) ? ids.map(String).slice(0, 200) : [], at: Date.now(), used: false });
            return { pending: true, chars: (p + a).length };
        } finally {
            const w = waiting.get(k);
            if (w && forMessage && String(forMessage) === w.id) w.resolve();
        }
    }
    function peek(userId, chatId) {
        const m = pending.get(key(userId, chatId));
        if (!m) return null;
        return { text: [m.pinned, m.auto].filter(Boolean).join('\n\n'), ids: m.ids, used: m.used, pinned: !!m.pinned, pinnedText: m.pinned };
    }
    const markUsed = (userId, chatId) => { const m = pending.get(key(userId, chatId)); if (m) m.used = true; };
    /** After a normal reply: a slot that was inserted is spent (the automatic part), or kept for the next try when the reply failed. */
    function afterReply(userId, chatId, { error } = {}) {
        const m = pending.get(key(userId, chatId));
        if (!m?.used) return false;
        if (error) { m.used = false; return false; }
        const ids = m.ids;
        m.auto = ''; m.ids = []; m.used = false;
        if (!m.pinned) pending.delete(key(userId, chatId));
        log(`board material used for ${chatId}`);
        try { notify(userId, { event: 'rp-material-used', chatId, ids }); } catch { /* frontend gone */ }
        return true;
    }
    const clear = (userId, chatId) => pending.delete(key(userId, chatId));

    // ---- the screen's own data (what marinara.storage.get/patch kept): the whole board state, V1 data for the migration ----
    const KEYS = { anonymousCommunityV2: 'anon/state.json', anonymousCommunityV1: 'anon/state.v1.json' };
    async function storageGet(userId) {
        if (!store) throw new Error('store missing');
        const out = {};
        for (const [name, file] of Object.entries(KEYS)) {
            const v = await store.getJson(userId, file, undefined);
            if (v !== undefined && v !== null) out[name] = v;
        }
        return out;
    }
    async function storagePatch(userId, patch) {
        if (!store) throw new Error('store missing');
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('patch must be an object');
        for (const [name, value] of Object.entries(patch)) {
            const file = KEYS[name];
            if (!file) throw new Error(`unknown storage key ${name}`);
            await store.setJson(userId, file, value, { immediate: true });
        }
        return { ok: true };
    }

    function registerRoutes(router) {
        router.add('POST', 'anon/rp-material', ({ userId, body }) => set(userId, String(body?.chatId || ''), body));
        router.add('GET', 'anon/rp-material/:chatId', ({ userId, params }) => { const m = peek(userId, params.chatId); return { pending: !!m, chars: m?.text.length || 0, ids: m?.ids || [], used: !!m?.used }; });
        router.add('GET', 'anon/storage', ({ userId }) => storageGet(userId));
        router.add('POST', 'anon/storage', ({ userId, body }) => storagePatch(userId, body?.patch));
    }
    return { set, sent, waitFresh, peek, markUsed, afterReply, clear, registerRoutes, storageGet, storagePatch, size: () => pending.size };
}

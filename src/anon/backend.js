// Anon community, backend side: the board-material queue, the screen's storage, and the glue routes.
// The original hooked window.fetch and added the chosen post to the next /api/generate body (generationGuide). Here the
// screen computes the material (same functions as the original) and hands it to the backend (RPC); the single interceptor
// (src/common/injector.js) adds it as one system message to the next normal generation.
//  - `pinned`: what the user selected (stays until the screen changes it, like the original which sent it with every reply),
//  - `auto`:   the automatic, time-windowed material (spent by the reply that carried it; the screen then marks its ids used,
//              the original's session.used/skip bookkeeping, and pushes the next one).
export function createAnonBackend({ log = () => {}, store = null, notify = () => {} } = {}) {
    /** `${userId}\0${chatId}` -> {pinned, auto, ids, at, used} */
    const pending = new Map();
    const key = (userId, chatId) => `${userId}\u0000${chatId}`;
    const need = (userId, chatId) => { if (!userId) throw new Error('userId required'); if (typeof chatId !== 'string' || !chatId) throw new Error('chatId required'); };
    const clip = v => String(v || '').trim().slice(0, 60_000);

    function set(userId, chatId, { pinned = '', auto = '', text = '', ids = [] } = {}) {
        need(userId, chatId);
        const p = clip(pinned), a = clip(auto || text);
        if (!p && !a) { pending.delete(key(userId, chatId)); return { pending: false }; }
        pending.set(key(userId, chatId), { pinned: p, auto: a, ids: Array.isArray(ids) ? ids.map(String).slice(0, 200) : [], at: Date.now(), used: false });
        return { pending: true, chars: (p + a).length };
    }
    function peek(userId, chatId) {
        const m = pending.get(key(userId, chatId));
        if (!m) return null;
        return { text: [m.pinned, m.auto].filter(Boolean).join('\n\n'), ids: m.ids, used: m.used, pinned: !!m.pinned };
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
    return { set, peek, markUsed, afterReply, clear, registerRoutes, storageGet, storagePatch, size: () => pending.size };
}

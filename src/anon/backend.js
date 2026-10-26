// Anon community, backend side: the board-material queue and the glue routes.
// The original hooked window.fetch and added the chosen post to the next /api/generate body (generationGuide). Here the
// screen tells the backend what is chosen (RPC) and the single interceptor (src/common/injector.js) adds it as one system
// message to the next normal generation. The original's own session.used/skip bookkeeping stays in the screen; the backend
// only keeps a plain "pending" slot per user + chat and clears it after a successful reply.
export function createAnonBackend({ log = () => {} } = {}) {
    /** `${userId}\0${chatId}` -> {text, ids, at, used:boolean} */
    const pending = new Map();
    const key = (userId, chatId) => `${userId}\u0000${chatId}`;
    const need = (userId, chatId) => { if (!userId) throw new Error('userId required'); if (typeof chatId !== 'string' || !chatId) throw new Error('chatId required'); };

    function set(userId, chatId, { text = '', ids = [] } = {}) {
        need(userId, chatId);
        const t = String(text || '').trim().slice(0, 60_000);
        if (!t) { pending.delete(key(userId, chatId)); return { pending: false }; }
        pending.set(key(userId, chatId), { text: t, ids: Array.isArray(ids) ? ids.map(String).slice(0, 200) : [], at: Date.now(), used: false });
        return { pending: true, chars: t.length };
    }
    const peek = (userId, chatId) => pending.get(key(userId, chatId)) || null;
    const markUsed = (userId, chatId) => { const p = pending.get(key(userId, chatId)); if (p) p.used = true; };
    /** After a successful reply: a slot that was inserted is spent. A failed reply keeps it. */
    function afterReply(userId, chatId, { error } = {}) {
        const p = pending.get(key(userId, chatId));
        if (p?.used && !error) { pending.delete(key(userId, chatId)); log(`board material used for ${chatId}`); return true; }
        if (p?.used && error) p.used = false;
        return false;
    }
    const clear = (userId, chatId) => pending.delete(key(userId, chatId));

    function registerRoutes(router) {
        router.add('POST', 'anon/rp-material', ({ userId, body }) => set(userId, String(body?.chatId || ''), body));
        router.add('GET', 'anon/rp-material/:chatId', ({ userId, params }) => { const p = peek(userId, params.chatId); return { pending: !!p, chars: p?.text.length || 0, ids: p?.ids || [], used: !!p?.used }; });
    }
    return { set, peek, markUsed, afterReply, clear, registerRoutes, size: () => pending.size };
}

// The Marinara REST surface the anon community screen calls, answered from the host
// adapter. Paths are the originals' ('connections', 'chats/:id/messages?limit=8', 'generate/raw', ...).
export function registerHostRoutes(router, host, { log = () => {} } = {}) {
    router.add('GET', 'connections', ({ userId }) => host.connections(userId));
    router.add('GET', 'chats', ({ userId }) => host.chatsList(userId));
    router.add('GET', 'chats/:id', ({ userId, params }) => host.chat(userId, params.id));
    router.add('GET', 'chats/:id/messages', ({ userId, params, query }) => host.messages(userId, params.id, Number(query.limit) || 50));
    router.add('GET', 'characters/:id', ({ userId, params }) => host.character(userId, params.id));
    router.add('GET', 'characters/personas/:id', ({ userId, params }) => host.persona(userId, params.id));
    router.add('GET', 'lorebooks', ({ userId }) => host.lorebooks(userId));
    router.add('GET', 'lorebooks/:id', ({ userId, params }) => host.lorebook(userId, params.id));
    router.add('GET', 'lorebooks/:id/entries', async ({ userId, params }) => {
        const [book, list] = await Promise.all([host.lorebook(userId, params.id).catch(() => null), host.entries(userId, params.id)]);
        return list.map(e => ({ ...e, lorebookName: book?.name || '' }));
    });
    router.add('POST', 'lorebooks/:id/entries', ({ userId, params, body }) => host.createEntry(userId, params.id, body || {}));
    router.add('PATCH', 'lorebooks/:id/entries/:entryId', ({ userId, params, body }) => host.updateEntry(userId, params.id, params.entryId, body || {}));

    /** runId -> AbortController: the anon screen's "중단" calls generate/raw/abort with the run id. */
    const runs = new Map();
    router.add('POST', 'generate/raw', async ({ userId, body }) => {
        const runId = String(body?.runId || '');
        const controller = new AbortController();
        if (runId) runs.set(runId, controller);
        try {
            const content = await host.generate(userId, { connectionId: body?.connectionId, messages: body?.messages || [], maxTokens: body?.parameters?.maxTokens, temperature: body?.parameters?.temperature, signal: controller.signal });
            if (controller.signal.aborted) return { aborted: true, content: '' };
            return { content };
        } catch (error) {
            if (controller.signal.aborted || error?.name === 'AbortError') return { aborted: true, content: '' };
            throw error;
        } finally { if (runId) runs.delete(runId); }
    });
    router.add('POST', 'generate/raw/abort', ({ body }) => {
        const c = runs.get(String(body?.runId || ''));
        if (c) { c.abort(); return { aborted: true }; }
        return { aborted: false };
    });
    // the original's 「기억 서재 참고」 reads this (enabled + rendered); answered by the Memory Library extension, 404 when it is not there
    router.add('GET', 'memory-module/chats/:id', ({ userId, params }) => host.memory(userId, params.id));
    router.add('POST', 'long-term-memory/search', ({ userId, body }) => host.ltm(userId, String(body?.scope?.chatId || ''), Math.min(6, Number(body?.maxChunks) || 6)));
    return { runs };
}

// The single interceptor dispatcher. A Spindle extension owns ONE interceptor (a second registerInterceptor() releases the
// first, src/spindle/worker-host.ts:3052 `this.interceptorUnregister?.()`). It adds the anon community's board material to the
// next normal generation.
//
// Host facts (Lumiverse HEAD 11a66b75):
//  - chat turns arrive flagged __isChatHistory with sourceMessageId (worker-host.ts:3076-3083, types/api.d.ts:74-82)
//  - ctx.generationType: normal | continue | regenerate | swipe | impersonate | quiet (types/api.d.ts)
//  - on timeout or error the host goes on with the previous prompt: this handler never throws.

export const MATERIAL_MARKER = '[게시판 소재';

export function createInjector({ anon, settingsOf = async () => ({ moduleAnon: true }), log = () => {}, now = () => Date.now() }) {
    const text = m => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map(p => p?.text || '').join('') : '');

    async function handler(messages, ctx) {
        const started = now();
        const untouched = () => messages;
        try {
            const userId = ctx?.userId, chatId = ctx?.chatId, type = ctx?.generationType;
            if (typeof userId !== 'string' || !userId || typeof chatId !== 'string' || !chatId) return untouched();
            // original (extension.js ~2905-2918): impersonate / turnGameBots / autonomous skip everything; regenerate / continue (and a swipe, which
            // Marinara sends as a regenerate) drop only the AUTOMATIC material and still attach the user-picked (pinned) source.
            // Lumiverse: normal -> pinned + auto; regenerate | swipe | continue -> pinned only; impersonate | quiet (and unknown) -> untouched.
            const pinnedOnly = type === 'regenerate' || type === 'swipe' || type === 'continue';
            if (type !== 'normal' && !pinnedOnly) return untouched();
            if ((await settingsOf(userId)).moduleAnon === false) return untouched();
            // the message being sent first (original: parseRpTime(body.userMessage) before the saved ones): the screen recomputes the automatic material for it
            // no new user message on a regenerate / swipe / continue: nothing to wait for
            if (!pinnedOnly && !ctx.isDryRun) await anon?.waitFresh?.(userId, chatId);
            const found = anon?.peek(userId, chatId);
            const material = pinnedOnly ? (found?.pinnedText ? { text: found.pinnedText } : null) : found;
            if (!material?.text || messages.some(m => text(m).includes(material.text.slice(0, 200)))) return untouched();
            const out = messages.map(m => ({ ...m }));
            const at = historyStart(out);
            out.splice(at, 0, { role: 'system', content: material.text });
            if (!ctx.isDryRun && !pinnedOnly) anon.markUsed(userId, chatId);   // pinned stays; only the automatic part is ever spent
            log(`interceptor ${type} ${chatId}: ${now() - started} ms (게시판 소재)`);
            return { messages: out, breakdown: [{ messageIndex: at, name: '게시판 소재' }] };
        } catch (error) {
            log(`interceptor failed, prompt left as it was: ${error?.message || error}`);
            return untouched();
        }
    }

    /** Index of the first chat-history turn (the block goes right before it); else before the last message; else the end. */
    function historyStart(list) {
        const i = list.findIndex(m => m.__isChatHistory === true);
        if (i >= 0) return i;
        return Math.max(0, list.length - 1);
    }

    return { handler };
}

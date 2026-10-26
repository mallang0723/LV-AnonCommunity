// The one contact point between the two modules (SPEC 1.3 / row R): the anon community reads what the memory module put in
// the prompt, by a plain function call inside the same worker (the extension-to-extension rpcPool has no argument, so it
// could not ask "for this chat").
import { sanitize } from './service.js';

/** {enabled, rendered} for a chat: the same text the reply prompt gets, as the anon screen's contract expects (v2.3.52). */
export async function getRendered(service, userId, chatId) {
    const um = service.forUser(userId);
    await um.ready();
    await um.ensureChat(chatId);
    const enabled = um.chatEnabled(chatId);
    return { enabled, rendered: enabled ? sanitize(um.renderLedger(chatId), service.T.MAX_RENDER_CHARS) : '' };
}

export function registerApi(router, service) {
    // 'anon-memory/chats/:id' is the path the anon screen's memory read is rewritten to (patch.mjs); it must not collide with
    // the memory screen's 'memory-module/chats/:id' which returns the whole picture.
    router.add('GET', 'anon-memory/chats/:id', ({ userId, params }) => getRendered(service, userId, params.id));
}

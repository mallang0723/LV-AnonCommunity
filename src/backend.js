// 익명 커뮤니티 (Lumiverse) — backend entry. The Spindle worker exposes the API as global `spindle`.
// Wires: store, host adapter, the router (frontend RPC), the single interceptor (board material), GENERATION_ENDED -> spend the
// material, the Ctrl+K command, and permission changes (a permission granted later is picked up).
import { createStore } from './common/store.js';
import { createHostAdapter } from './common/host-adapter.js';
import { createRouter } from './common/router.js';
import { createInjector } from './common/injector.js';
import { registerHostRoutes } from './common/host-routes.js';
import { createAnonBackend } from './anon/backend.js';
import { cleanList, tagsOf } from './common/hide-blocks.js';

export const PERMISSIONS = ['generation', 'chats', 'chat_mutation', 'characters', 'personas', 'world_books', 'interceptor', 'ui_panels'];
export const COMMANDS = [
    { id: 'open-community', label: '익명 커뮤니티 열기', description: '이 방의 익명 게시판을 엽니다', keywords: ['익명', '커뮤니티', '게시판', 'anon', 'community'], scope: 'global' },
];
const SETTINGS_FILE = 'settings.json';

export function start(api, options = {}) {
    const log = m => { try { api.log?.info?.(`[anon-community] ${m}`); } catch { /* optional */ } };
    const store = createStore(api, options.store);
    const host = createHostAdapter(api, { log });
    const router = createRouter();
    const anon = createAnonBackend({ log, store, notify: (userId, msg) => api.sendToFrontend(msg, userId), ...(options.anon || {}) });
    const disposers = [];

    /** per-user switches of this extension (whether the board material goes into the RP prompt; whether the floating launcher is shown) */
    const settingsOf = async userId => {
        const s = await store.getJson(userId, SETTINGS_FILE, {});
        const t = tagsOf({ extra: s?.hideExtra, keep: Array.isArray(s?.hideKeep) || typeof s?.hideKeep === 'string' ? s.hideKeep : undefined });
        return { moduleAnon: s?.moduleAnon !== false, showLauncher: s?.showLauncher !== false, hideBlocks: s?.hideBlocks !== false, hideExtra: t.extra, hideKeep: t.keep };
    };

    registerHostRoutes(router, host, { log, hideOptions: async userId => { const s = await settingsOf(userId); return s.hideBlocks ? { extra: s.hideExtra, keep: s.hideKeep } : null; } });
    anon.registerRoutes(router);
    router.add('GET', 'ext/info', async ({ userId }) => ({ permissions: Object.fromEntries(PERMISSIONS.map(p => [p, api.permissions?.has ? api.permissions.has(p) : true])), userId: !!userId }));
    router.add('POST', 'ext/settings', async ({ userId, body }) => {
        const next = await settingsOf(userId);
        if (body && 'moduleAnon' in body) next.moduleAnon = body.moduleAnon !== false;
        if (body && 'showLauncher' in body) next.showLauncher = body.showLauncher !== false;
        if (body && 'hideBlocks' in body) next.hideBlocks = body.hideBlocks !== false;
        if (body && 'hideExtra' in body) next.hideExtra = cleanList(body.hideExtra);
        if (body && 'hideKeep' in body) next.hideKeep = cleanList(body.hideKeep);
        await store.setJson(userId, SETTINGS_FILE, next, { immediate: true });
        return { settings: { ...next } };
    });
    router.add('GET', 'ext/settings', async ({ userId }) => settingsOf(userId));
    disposers.push(router.attach(api));

    const injector = createInjector({ anon, settingsOf, log });
    let offInterceptor = null, offEnded = null, offPerm = null, offCommands = null;

    function wire() {
        // the interceptor needs the `interceptor` permission; it can be granted after the extension started
        if (!offInterceptor && (!api.permissions?.has || api.permissions.has('interceptor'))) {
            try { offInterceptor = api.registerInterceptor(injector.handler, 100); } catch (e) { log(`registerInterceptor: ${e?.message || e}`); }
        }
        // GENERATION_ENDED is refused silently without `generation`; wire it again when that is granted
        if (!offEnded && (!api.permissions?.has || api.permissions.has('generation'))) {
            offEnded = api.on('GENERATION_ENDED', (payload, userId) => {
                try {
                    if (!payload || typeof payload.chatId !== 'string' || !userId) return;
                    if (!payload.generationType || payload.generationType === 'normal') anon.afterReply(userId, payload.chatId, { error: payload.error });
                } catch (e) { log(`GENERATION_ENDED: ${e?.message || e}`); }
            });
        }
    }
    // the user's message was saved: tell the screen what is being sent (the automatic RP material is recomputed for it, see anon/backend.js)
    let offSent = null;
    try {
        offSent = api.on('MESSAGE_SENT', (payload, userId) => {
            try {
                const m = payload?.message;
                if (!userId || typeof payload?.chatId !== 'string' || !m || m.is_user !== true || payload.inserted) return;
                anon.sent(userId, payload.chatId, m.id, typeof m.content === 'string' ? m.content : '');
            } catch (e) { log(`MESSAGE_SENT: ${e?.message || e}`); }
        });
    } catch (e) { log(`MESSAGE_SENT: ${e?.message || e}`); }
    wire();
    try { offPerm = api.permissions?.onChanged?.(() => wire()); } catch { /* optional */ }

    // Ctrl+K: the host passes the invoking user to the worker message but not to the handler (worker-runtime.ts:5195-5200),
    // so the backend only broadcasts "command X in chat Y" and each frontend acts if it is looking at that chat.
    try {
        api.commands.register(COMMANDS);
        offCommands = api.commands.onInvoked((id, context) => {
            try { api.sendToFrontend({ event: 'command', id, chatId: context?.chatId || null }); } catch (e) { log(`command ${id}: ${e?.message || e}`); }
        });
    } catch (e) { log(`commands: ${e?.message || e}`); }

    return async () => {
        for (const d of [offInterceptor, offEnded, offSent, offPerm, offCommands, ...disposers]) { try { d?.(); } catch { /* ignore */ } }
        try { await store.flush(); } catch { /* ignore */ }
    };
}

if (typeof spindle !== 'undefined') start(spindle);

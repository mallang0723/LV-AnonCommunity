// 익명 커뮤니티 (Lumiverse) — frontend entry: wires the link to the backend, the original screen and the shell.
import { createLink, createMarinara } from './shim/marinara.js';
import { newId } from './shim/uuid.js';
import { createShell } from './shell.js';
import { createOverlayGuard } from './overlay-guard.js';
import { mountAnon } from './anon/ui.generated.js';
import { ANON_OVERRIDES } from './style.js';
import { createLauncherSwitch } from './launcher-switch.js';

export function setup(ctx, opts = {}) {
    const doc = opts.document || globalThis.document;
    const win = opts.window || globalThis.window;
    const link = createLink(ctx, opts.link);
    const hosts = new Set();
    const chatListeners = new Set();
    const usedListeners = new Set();
    const sentListeners = new Set();
    let alive = true;
    const guard = createOverlayGuard({ doc, win });
    const anonGuard = guard.register({ label: '익명 커뮤니티 닫기', close: () => anon?.close() });

    /** The chat the user is looking at. Subscriptions give no first value (AGENTS 2): read it when needed. */
    const getChatId = () => {
        try { const c = ctx.getActiveChat?.(); if (c && typeof c.chatId === 'string') return c.chatId; } catch { /* older host */ }
        try { return ctx.state?.get?.('chat.active')?.chatId || ''; } catch { return ''; }
    };
    const fireChat = () => { setTimeout(() => { for (const fn of [...chatListeners]) { try { fn(getChatId()); } catch { /* ignore */ } } shell?.refresh?.(); }, 0); };
    const offs = [];
    for (const ev of ['CHAT_SWITCHED', 'CHAT_CHANGED']) { try { const off = ctx.events?.on?.(ev, fireChat); if (typeof off === 'function') offs.push(off); } catch { /* optional */ } }
    try { const off = ctx.state?.subscribe?.('chat.active', fireChat); if (typeof off === 'function') offs.push(off); } catch { /* optional */ }
    offs.push(link.onEvent(msg => {
        if (msg.event === 'rp-material-used') for (const fn of [...usedListeners]) { try { fn(msg); } catch { /* ignore */ } }
        if (msg.event === 'user-message') for (const fn of [...sentListeners]) { try { fn(msg); } catch { /* ignore */ } }
    }));

    const launcher = createLauncherSwitch();
    const mountHost = el => { hosts.add(el); launcher.track(el); (doc.body || doc.documentElement).append(el); };

    // ---- anon community: mounted at start (the pinned posts must reach the backend even before the panel is opened) ----
    const { marinara, runCleanups } = createMarinara(link);
    const anonLV = {
        newId: () => newId(ctx),
        css: ANON_OVERRIDES,
        activeChatId: getChatId,
        mountHost,
        onOpen: open => anonGuard.sync(open),
        onChat: fn => { chatListeners.add(fn); return () => chatListeners.delete(fn); },
        onRpMaterialUsed: fn => { usedListeners.add(fn); return () => usedListeners.delete(fn); },
        onUserMessage: fn => { sentListeners.add(fn); return () => sentListeners.delete(fn); },
        setRpMaterial: async (chatId, material) => { try { await link.call('POST', 'anon/rp-material', { chatId, ...material }); } catch { /* backend busy: the next push repeats it */ } },
    };
    let anon = null;
    const mountAnonNow = () => { if (anon || !alive) return anon; try { anon = mountAnon(marinara, anonLV); } catch (e) { console.warn('[anon-community] 커뮤니티 화면을 열지 못했어요', e); } return anon; };

    const openAnon = () => { const a = mountAnonNow(); return a?.open(); };

    let shell = null;
    shell = createShell(ctx, { link, getChatId, openAnon, setLauncherVisible: launcher.set, doc });
    mountAnonNow();

    return () => {
        alive = false;
        for (const off of offs) { try { off(); } catch { /* ignore */ } }
        try { shell.dispose(); } catch { /* ignore */ }
        try { anon?.dispose(); } catch { /* ignore */ }
        try { runCleanups(); } catch { /* ignore */ }
        for (const h of hosts) { try { h.remove(); } catch { /* ignore */ } }
        try { guard.dispose(); } catch { /* ignore */ }
        link.dispose();
    };
}

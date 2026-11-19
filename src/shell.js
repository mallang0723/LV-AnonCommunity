// Shell: where the anon community screen lives in Lumiverse.
//  - drawer tab `커뮤니티` (registerDrawerTab): a home card with an "open" button, this chat's status and the module switch.
//    The original screen is a full overlay (shadow DOM on document.body, like the original), opened from the tab, from the
//    input bar's Extras (registerInputBarAction) and from Ctrl+K (the backend forwards the command).
//  - the screen is mounted at start (its selected board posts must reach the backend for the next reply even when the panel was
//    never opened this session).
// Host facts: types/dom.d.ts:122-153 (drawer tab: root / onActivate; onActivate is not fired when the same tab is re-opened,
// so the card reads the current chat when it is built and on chat events), :384-398 (input bar action), :1255 (getActiveChat),
// :1136 (ctx.events.on), AGENTS 2 (state subscriptions give no first value).
import { STYLE } from './style.js';

export const TITLE_ANON = '익명 커뮤니티';
const NEED = { generation: '생성(generation)', chats: '채팅(chats)', chat_mutation: '메시지(chat_mutation)', characters: '캐릭터(characters)', personas: '페르소나(personas)', world_books: '월드북(world_books)', interceptor: '게시판 소재 주입(interceptor)', ui_panels: '화면(ui_panels)' };
const ICON_ANON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>';

export function createShell(ctx, { link, getChatId, openAnon, setLauncherVisible = () => {}, doc = globalThis.document }) {
    let alive = true;
    const disposers = [];
    const handles = [];
    let info = null;          // ext/info
    let ext = null;           // ext/settings
    let anonTab = null, anonRoot = null;

    const el = (tag, attrs = {}, ...kids) => {
        const n = doc.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null || v === false) continue;
            if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
        }
        for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) n.append(typeof c === 'object' && 'nodeType' in c ? c : doc.createTextNode(String(c)));
        return n;
    };
    const toast = m => { try { ctx.ui?.showToast?.(m); } catch { /* optional */ } };
    const safe = async (fn, fallback = null) => { try { return await fn(); } catch (e) { return fallback; } };
    const note = e => toast(String(e?.message || e || '요청을 처리하지 못했습니다.'));

    // ---------- data ----------
    // the floating-button switch is applied on the click itself; a settings read that started before the click (or while its save
    // is still in flight) must not put the old value back
    let launcherEpoch = 0, launcherSaves = 0;
    async function refresh() {
        if (!alive) return;
        const epoch = launcherEpoch;
        info = await safe(() => link.call('GET', 'ext/info'), info);
        ext = await safe(() => link.call('GET', 'ext/settings'), ext);
        if (ext && epoch === launcherEpoch && !launcherSaves) setLauncherVisible(ext.showLauncher !== false);
        paint();
    }
    async function saveExt(patch) {
        try { const r = await link.call('POST', 'ext/settings', patch); ext = { ...(ext || {}), ...r.settings }; } catch (e) { note(e); }
        await refresh();
    }
    const missing = () => Object.entries(NEED).filter(([k]) => info && info.permissions && info.permissions[k] === false).map(([, l]) => l);

    // ---------- tab content ----------
    const switchRow = (label, checked, onChange, hint) => el('div', { class: 'ac-card-row' },
        el('div', { class: 'ac-row' }, el('label', {}, (() => { const c = el('input', { type: 'checkbox' }); c.checked = checked; c.addEventListener('change', () => onChange(c.checked)); return c; })(), el('span', { text: label }))),
        hint ? el('div', { class: 'ac-hint', text: hint }) : null);
    const tagField = (label, list, onSave, hint) => el('div', { class: 'ac-card-row' },
        el('label', { class: 'ac-field' }, el('span', { text: label }), (() => { const c = el('input', { type: 'text', placeholder: '태그 이름, 쉼표로 구분' }); c.value = list.join(', '); c.addEventListener('change', () => onSave(c.value)); return c; })()),
        hint ? el('div', { class: 'ac-hint', text: hint }) : null);
    const warn = () => (missing().length ? el('p', { class: 'ac-warn', text: `허용되지 않은 권한: ${missing().join(', ')} — 루미버스의 확장 설정에서 허용해 주세요.` }) : null);

    function communityCard() {
        const chatId = getChatId();
        return el('div', { class: 'ac-tab' },
            el('div', { class: 'ac-card' },
                el('h2', { text: TITLE_ANON }),
                el('p', { text: '지금 보고 있는 채팅(RP)을 참고해 그 세계의 익명 게시판 글·댓글을 만들고, 고른 글을 다음 RP에 소재로 넣을 수 있어요.' }),
                el('p', { class: chatId ? 'ac-ok' : 'ac-hint', text: chatId ? '지금 열린 채팅의 게시판을 보여 줘요.' : '채팅을 열어 두면 그 방의 게시판이 열려요. 지금은 채팅이 열려 있지 않아요.' }),
                el('button', { class: 'ac-btn', type: 'button', text: '커뮤니티 열기', onclick: () => openAnon() })),
            warn(),
            el('div', { class: 'ac-card' },
                el('h2', { text: '설정' }),
                switchRow('게시판 소재를 RP에 넣기', ext ? ext.moduleAnon !== false : true, v => saveExt({ moduleAnon: v }), '끄면 골라 둔 글이 다음 RP 생성에 붙지 않아요.'),
                switchRow('떠 있는 커뮤니티 버튼 표시', ext ? ext.showLauncher !== false : true, v => { launcherEpoch++; launcherSaves++; setLauncherVisible(v); void saveExt({ showLauncher: v }).finally(() => { launcherSaves--; if (!launcherSaves && ext) setLauncherVisible(ext.showLauncher !== false); }); }, '끄면 화면 위에 떠 있는 버튼만 숨겨요. 서랍의 커뮤니티 탭·입력창 Extras·Ctrl+K로는 그대로 열 수 있어요.'),
                switchRow('하단 블록 빼고 읽기', ext ? ext.hideBlocks !== false : true, v => saveExt({ hideBlocks: v }), '커뮤니티가 최근 대화를 읽을 때 상태창·트래커처럼 `wi-exclude`가 붙은 하단 블록과 <style>을 빼고 이야기만 모델에 보내요. 막간·일기는 남겨요. 채팅 화면과 저장된 글은 그대로예요.'),
                tagField('추가로 뺄 태그', ext ? (ext.hideExtra || []) : [], v => saveExt({ hideExtra: v }), '쉼표로 구분 (예: ad-stat, tracker). wi-exclude가 없어도 줄 맨 앞의 이 태그 블록을 뺍니다. 비워 두면 추가로 빼는 태그는 없어요.'),
                tagField('남길 태그', ext ? (ext.hideKeep || ['meanwhile', 'diary', 'diaries']) : ['meanwhile', 'diary', 'diaries'], v => saveExt({ hideKeep: v }), '쉼표로 구분. wi-exclude가 붙어 있어도 이 태그는 남겨요.')));
    }
    function paint() {
        if (!alive) return;
        if (anonRoot) anonRoot.replaceChildren(el('style', { text: STYLE }), communityCard());
    }

    // ---------- registration ----------
    function register() {
        try {
            anonTab = ctx.ui.registerDrawerTab({ id: 'community', title: TITLE_ANON, shortName: '커뮤니티', headerTitle: TITLE_ANON, description: '이 세계의 익명 게시판 — 글·댓글 생성, RP 소재', keywords: ['익명', '커뮤니티', '게시판', 'anon', 'community'], iconSvg: ICON_ANON });
            anonRoot = el('div', { class: 'ac-drawer' });
            anonTab.root.replaceChildren(anonRoot);
            handles.push(anonTab);
            disposers.push(anonTab.onActivate(() => refresh()));
        } catch { anonTab = null; }
        for (const [id, label, open, icon] of [['community-open', '커뮤니티 열기', () => openAnon(), ICON_ANON]]) {
            try {
                const a = ctx.ui.registerInputBarAction({ id, label, iconSvg: icon });
                handles.push(a);
                disposers.push(a.onClick(open));
            } catch { /* optional surface */ }
        }
    }
    register();
    paint();
    void refresh();

    // Ctrl+K: the backend only forwards "command X in chat Y" to every connected frontend (the host gives a command handler no
    // user id, worker-runtime.ts:5195-5200); act only when this tab looks at that chat (or no chat is involved)
    disposers.push(link.onEvent(msg => {
        if (msg.event !== 'command') return;
        const chatId = getChatId();
        if (msg.chatId && chatId && msg.chatId !== chatId) return;
        if (msg.id === 'open-community') openAnon();
    }));

    return {
        refresh, paint,
        get info() { return info; },
        dispose() {
            alive = false;
            for (const d of disposers) { try { d(); } catch { /* ignore */ } }
            for (const h of handles) { try { h.destroy(); } catch { /* ignore */ } }
        },
    };
}

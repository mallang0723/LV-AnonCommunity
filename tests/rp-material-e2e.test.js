// Equivalent of the two upstream tests that read the original's window.fetch hook (community-v42, community-v48: they inspect the
// `generationGuide` the hook put into the /api/generate body). Lumiverse has no such request body, so the same inputs go through the
// real path instead: the patched screen (vm form, the original's functions) <-> the real backend (router, MESSAGE_SENT, interceptor) on the
// fake host. "request.generationGuide" here is the system message the interceptor adds to the prompt.
// Also: Gap 2 — the RP time is read from the message being sent first (original: parseRpTime(body.userMessage) ?? rememberRpTime(...)).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { patchAnon } from '../src/anon/patch.mjs';
import { start } from '../src/backend.js';
import { fake, promptFor } from './fake.js';
import { responseLike } from '../src/shim/marinara.js';

const SRC = patchAnon(readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8'), { vm: true });
const CHAT = 'chat-a', U = 'u1';

/** host + backend + the screen wired like src/frontend.js wires them (events from the backend reach the screen, calls go through the router) */
async function rig({ saved = [], anon = {}, answer = true } = {}) {
    const sentListeners = new Set(); let usedCb = null;
    const f = fake({ onSend: msg => { if (msg.event === 'user-message' && answer) for (const fn of [...sentListeners]) fn(msg); if (msg.event === 'rp-material-used') usedCb?.(msg); } });
    f.addMessages(CHAT, saved.map(content => ({ role: 'assistant', content })));
    start(f.api, { store: { debounceMs: 0 }, anon });
    const LV = {
        activeChatId: () => CHAT, mountHost() {}, onChat: () => () => {}, css: '',
        setRpMaterial: async (chatId, m) => { const r = await f.rpc('POST', 'anon/rp-material', { chatId, ...m }); assert.ok(r.ok, JSON.stringify(r)); },
        onRpMaterialUsed: fn => { usedCb = fn; return () => {}; },
        onUserMessage: fn => { sentListeners.add(fn); return () => sentListeners.delete(fn); },
    };
    const box = {
        console, URL, Request, Response, AbortController,
        document: { readyState: 'loading', addEventListener() {}, getElementById: () => null },
        window: { setTimeout, clearTimeout, location: { href: 'https://example.test', origin: 'https://example.test' } },
        marinara: { onCleanup() {}, apiFetch: async path => { const r = await f.rpc('GET', path); return r.ok ? responseLike(200, r.data) : responseLike(r.status || 400, { error: r.error }); } },
        LV,
    };
    vm.createContext(box);
    vm.runInContext(SRC.replace(/\}\)\(\);\s*$/, 'globalThis.t={state,normalizeState,lvPushRpMaterial,pinnedRpMaterial,canUseRpMaterial,selectedRpPosts};})();'), box);
    const t = box.t;
    const load = (data) => { t.state.data = t.normalizeState(data); t.state.activeChatId = CHAT; };
    /** a user sends `text`: saved first (like Lumiverse), MESSAGE_SENT, then the generation reaches the interceptor */
    async function send(text, { save = true, generationType = 'normal' } = {}) {
        const turns = f.messages.get(CHAT).map(m => ({ role: m.is_user ? 'user' : 'assistant', content: m.content, id: m.id }));
        let message = { id: `sent-${Math.random().toString(36).slice(2)}`, is_user: true, content: text };
        if (save) { const row = f.addMessages(CHAT, [{ role: 'user', content: text }]).at(-1); message = { id: row.id, is_user: true, content: text }; turns.push({ role: 'user', content: text, id: row.id }); }
        f.emit('MESSAGE_SENT', { chatId: CHAT, message }, U);
        const out = await f.intercept(promptFor(turns), { generationType });
        const at = out.breakdown.find(b => b.name === '게시판 소재')?.messageIndex;
        return { text: at === undefined ? '' : String(out.messages[at].content), out };
    }
    return { f, t, load, send, push: (text) => t.lvPushRpMaterial(CHAT, text ? { text, id: 'x', at: Date.now() } : undefined) };
}
const pinnedBoard = mode => ({ schemaVersion: 2, settings: { pov: { mode }, rpTimeRead: false, rpInject: false }, boards: { [CHAT]: { chatType: 'RP', posts: [
    { id: 'p1', title: '가짜 약혼', body: '연회에 함께 참석하는 상황을 제안', rpPinned: true, comments: [{ id: 'c1', body: '댓글원문전부', a: { k: 1 } }, { id: 'c2', body: '답글원문전부', a: { k: 2 }, parentId: 'c1', toId: 'c1' }] },
    { id: 'p2', title: '상황', body: '차 안에서 화해', rpPinned: true, rpPinMode: 'situation', comments: [{ id: 's1', body: '상황모드참고댓글', a: { k: 1 } }, { id: 's2', body: '상황모드참고답글', a: { k: 2 }, parentId: 's1', toId: 's1' }] },
] } } });

test('v42 equivalent: pinned originals reach the generation in reader / drama / world POV, unrelated parts of the prompt stay, unselected and custom POV send nothing', async () => {
    for (const mode of ['reader', 'drama', 'world']) {
        const r = await rig();
        r.load(pinnedBoard(mode));
        for (const p of r.t.state.data.boards[CHAT].posts) p.pov = mode;
        assert.ok(r.t.canUseRpMaterial(CHAT));
        await r.push();
        const { text, out } = await r.send('내 입력 유지');
        assert.ok(text.includes('상황모드참고댓글') && text.includes('상황모드참고답글'), mode);
        if (mode !== 'world') assert.ok(text.includes('댓글원문전부') && text.includes('답글원문전부') && text.includes('응답 대상: s1') && text.includes('사용자의 행동·대사·내면을 대신 결정하지 않는다'), mode);
        if (mode === 'world') assert.ok(text.includes('가능한 발견·전달 계기') && text.includes('인물이 글을 읽거나 게시판을 발견하거나 소문을 듣는 과정을 만들지 않는다'));
        else assert.ok(text.includes('설정·전개 채택') && text.includes('상충하는 의견을 모두 구현하거나') && !text.includes('가능한 발견·전달 계기'));
        assert.equal(out.messages.at(-1).content, '내 입력 유지', 'the user message is untouched');
        assert.equal(out.messages[0].content, '당신은 롤플레이 어시스턴트입니다.');
    }
    const r = await rig();
    r.load(pinnedBoard('reader'));
    r.t.state.data.settings.pov = { mode: 'custom', custom: '별도 관점' };
    assert.ok(!r.t.canUseRpMaterial(CHAT));
    await r.push();
    assert.equal((await r.send('x')).text, '', 'custom POV sends nothing');
    r.t.state.data.settings.pov = { mode: 'reader' };
    for (const p of r.t.state.data.boards[CHAT].posts) p.rpPinned = false;
    await r.push();
    assert.equal((await r.send('y')).text, '', 'unselected fan material is not sent');
});

test('v48 equivalent: only the active POV reaches the generation request', async () => {
    for (const mode of ['world', 'reader', 'drama']) {
        const r = await rig();
        const posts = ['world', 'reader', 'drama'].map(m => ({ id: m, pov: m, title: `${m} TITLE`, body: `${m} BODY`, rpPinned: true, comments: [] }));
        r.load({ schemaVersion: 2, settings: { pov: { mode }, rpTimeRead: false }, boards: { [CHAT]: { chatType: 'RP', posts } } });
        await r.push();
        const { text } = await r.send('UNCHANGED');
        for (const m of ['world', 'reader', 'drama']) assert.equal(text.includes(`${m} BODY`), m === mode, `${mode}: ${m} crosses POV`);
    }
});

// ---- Gap 2: the RP time of the message being sent ----
const AUTO = [{ id: 'a1', pov: 'world', title: 'AUTO TITLE', body: 'AUTO BODY', createdAt: new Date(2026, 9, 21, 11, 58).toISOString(), rpTimed: true, comments: [] }];
const worldBoard = { schemaVersion: 2, settings: { pov: { mode: 'world' }, rpTimeRead: true, rpInject: true }, boards: { [CHAT]: { chatType: 'RP', posts: AUTO } } };

test('Gap 2: the time in the message being sent wins over the saved ones (original: parseRpTime(userMessage) ?? rememberRpTime)', async () => {
    // saved messages say 2026-10-21 09:00 (before the post), the message being sent says 12:00 (just after it)
    const r = await rig({ saved: ['2026-10-21 09:00 아침.'] });
    r.load(worldBoard);
    await r.push();                                  // what the screen pushed before the send: from the saved messages only
    assert.equal(r.f.rpc && (await r.f.rpc('GET', `anon/rp-material/${CHAT}`)).data.pending, false, 'the earlier push holds no automatic material (time 09:00)');
    const { text } = await r.send('2026-10-21 12:00 빵집 앞.', { save: false });
    assert.ok(text.includes('AUTO BODY'), 'material computed for the outgoing time 12:00');
});

test('Gap 2: a sent message without a time falls back to the saved ones (the original rememberRpTime)', async () => {
    const r = await rig({ saved: ['2026-10-21 12:00 빵집 앞.'] });
    r.load(worldBoard);
    await r.push();
    const { text } = await r.send('그냥 인사했다.');
    assert.ok(text.includes('AUTO BODY'));
});

test('Gap 2: the sent message already saved (Lumiverse saves before it generates) gives the same result', async () => {
    const r = await rig({ saved: ['2026-10-21 09:00 아침.'] });
    r.load(worldBoard);
    await r.push();
    const { text } = await r.send('2026-10-21 12:00 빵집 앞.', { save: true });
    assert.ok(text.includes('AUTO BODY'));
});

test('Gap 2: the screen never answers: pinned only, never the stale automatic part (original: a failed lookup sends the pinned part)', async () => {
    const r = await rig({ saved: ['2026-10-21 12:00 빵집 앞.'], anon: { freshWaitMs: 600 }, answer: false });
    const board = JSON.parse(JSON.stringify(worldBoard));
    board.boards[CHAT].posts.push({ id: 'p9', pov: 'world', title: 'PIN TITLE', body: 'PIN BODY', rpPinned: true, comments: [] });
    r.load(board);
    await r.push();                                  // pushed before the send: automatic + pinned
    assert.equal((await r.f.rpc('GET', `anon/rp-material/${CHAT}`)).data.pending, true);
    const first = await r.send('메시지', { save: true });
    assert.ok(first.text.includes('PIN BODY') && !first.text.includes('AUTO BODY'));
    // a screen that did not answer is not waited for again until it pushes. Wall-clock check kept loose on purpose: waiting again would
    // cost the full freshWaitMs (600), so < 300 separates the two cases even on a loaded machine (a fixed 25 ms flaked under CPU load).
    const t0 = Date.now(); await r.send('또', { save: true }); assert.ok(Date.now() - t0 < 300, `second send took ${Date.now() - t0} ms`);
});

test('Gap 2: a send in a chat whose screen never pushed does not wait', async () => {
    const r = await rig({ anon: { freshWaitMs: 5000 }, answer: false });   // no push ever came from a screen
    const t0 = Date.now();
    const { text } = await r.send('hello');
    assert.equal(text, '');
    assert.ok(Date.now() - t0 < 1000);
});

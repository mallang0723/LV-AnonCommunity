// Replacement for the two upstream tests that exercised the original's window.fetch hook (community-v42 / v48, see
// tests/anon-compat.md): the patched screen computes the same material with the original's own functions and hands it to the
// backend (LV.setRpMaterial); the backend side (single interceptor, one-shot vs sticky) is covered in tests/injector.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { patchAnon } from '../src/anon/patch.mjs';

const SRC = patchAnon(readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8'), { vm: true });

function load({ messages = [] } = {}) {
    const pushes = [];
    let usedCb = null;
    const LV = { activeChatId: () => 'room', mountHost() {}, onChat: () => () => {}, setRpMaterial: async (chatId, m) => { pushes.push({ chatId, ...m }); }, onRpMaterialUsed: fn => { usedCb = fn; return () => {}; }, onUserMessage: () => () => {}, css: '' };
    const box = {
        console, URL, Request, Response, AbortController,
        document: { readyState: 'loading', addEventListener() {}, getElementById: () => null },
        window: { setTimeout, clearTimeout, location: { href: 'https://example.test', origin: 'https://example.test' } },
        marinara: { onCleanup() {}, apiFetch: async path => (/\/messages/.test(path) ? { ok: true, status: 200, json: async () => messages, text: async () => JSON.stringify(messages) } : { ok: true, status: 200, json: async () => ({}), text: async () => '{}' }) },
        LV,
    };
    vm.createContext(box);
    vm.runInContext(SRC.replace(/\}\)\(\);\s*$/, 'globalThis.t={state,normalizeState,lvPushRpMaterial,pinnedRpMaterial,selectedRpPosts,rpInjectionStatus,rpMaterialSessions};})();'), box);
    return { t: box.t, pushes, used: p => usedCb(p) };
}
const board = (mode, extra = {}) => ({ schemaVersion: 2, settings: { pov: { mode }, rpTimeRead: false, rpInject: false, ...extra.settings }, boards: { room: { chatType: 'RP', posts: extra.posts || [
    { id: 'p1', title: '가짜 약혼', body: '연회에 함께 참석하는 상황을 제안', rpPinned: true, comments: [{ id: 'c1', body: '댓글원문전부', a: { k: 1 } }, { id: 'c2', body: '답글원문전부', a: { k: 2 }, parentId: 'c1', toId: 'c1' }] },
    { id: 'p2', title: '상황', body: '차 안에서 화해', rpPinned: true, rpPinMode: 'situation', comments: [{ id: 's1', body: '상황모드참고댓글', a: { k: 1 } }] },
] } } });
const flush = () => new Promise(r => setTimeout(r, 5));

test('pinned posts are handed over as `pinned` with the original text (reader / drama / world)', async () => {
    for (const mode of ['reader', 'drama', 'world']) {
        const { t, pushes } = load();
        t.state.data = t.normalizeState(board(mode));
        for (const p of t.state.data.boards.room.posts) p.pov = mode;
        t.state.activeChatId = 'room';
        await t.lvPushRpMaterial('room');
        const m = pushes.at(-1);
        assert.equal(m.chatId, 'room');
        assert.equal(m.pinned, t.pinnedRpMaterial('room'), mode);
        assert.ok(m.pinned.includes('댓글원문전부') && m.pinned.includes('답글원문전부') && m.pinned.includes('상황모드참고댓글'), mode);
        assert.ok(m.pinned.includes(mode === 'world' ? '가능한 발견·전달 계기' : '설정·전개 채택'), mode);
        assert.equal(m.auto, '');
        assert.match(t.rpInjectionStatus.get('room').message, /선택 소재 2개/);
    }
});

test('nothing selected or a custom POV: an empty hand-over (clears what the backend holds)', async () => {
    const { t, pushes } = load();
    t.state.data = t.normalizeState(board('reader'));
    t.state.activeChatId = 'room';
    for (const p of t.state.data.boards.room.posts) { p.pov = 'reader'; p.rpPinned = false; }
    await t.lvPushRpMaterial('room');
    assert.deepEqual([pushes.at(-1).pinned, pushes.at(-1).auto], ['', '']);
    assert.match(t.rpInjectionStatus.get('room').message, /붙일 소재가 없어요/);
    t.state.data.settings.pov = { mode: 'custom', custom: '별도 관점' };
    for (const p of t.state.data.boards.room.posts) p.rpPinned = true;
    await t.lvPushRpMaterial('room');
    assert.equal(pushes.at(-1).pinned, '');
});

test('POV isolation: only the active POV material is handed over', async () => {
    const posts = ['world', 'reader', 'drama'].map(m => ({ id: m, pov: m, title: `${m} TITLE`, body: `${m} BODY`, rpPinned: true, comments: [] }));
    const { t, pushes } = load();
    t.state.data = t.normalizeState({ schemaVersion: 2, settings: { pov: { mode: 'world' }, rpTimeRead: false }, boards: { room: { chatType: 'RP', posts } } });
    t.state.activeChatId = 'room';
    await t.lvPushRpMaterial('room');
    const text = pushes.at(-1).pinned;
    assert.ok(text.includes('world BODY') && !text.includes('reader BODY') && !text.includes('drama BODY'));
});

test('automatic material (world POV, RP clock read): sent as `auto` with ids, then the used event marks them and pauses the next one (session.skip = 2)', async () => {
    const t0 = new Date(2026, 9, 21, 12, 0).toISOString();
    const posts = [{ id: 'a1', pov: 'world', title: 'AUTO TITLE', body: 'AUTO BODY', createdAt: new Date(2026, 9, 21, 11, 58).toISOString(), rpTimed: true, comments: [] }];
    const { t, pushes, used } = load({ messages: [{ id: 'm1', role: 'assistant', content: '2026-10-21 12:00 빵집 앞.', extra: {} }] });
    t.state.data = t.normalizeState({ schemaVersion: 2, settings: { pov: { mode: 'world' }, rpTimeRead: true, rpInject: true }, boards: { room: { chatType: 'RP', posts } } });
    t.state.activeChatId = 'room';
    await t.lvPushRpMaterial('room');
    const first = pushes.at(-1);
    assert.ok(first.auto.includes('AUTO BODY'), first.auto.slice(0, 80));
    assert.equal(first.pinned, '');
    assert.equal(first.ids.length, 1);
    used({ chatId: 'room', ids: first.ids });
    assert.equal(t.rpMaterialSessions.get('room').skip, 2);
    assert.ok(t.rpMaterialSessions.get('room').used.size === 1);
    await flush(); await flush();
    await t.lvPushRpMaterial('room');
    assert.equal(pushes.at(-1).auto, '', 'the same article is not offered again');
});

test('a failed read of the recent messages only drops the automatic part', async () => {
    const { t, pushes } = load();
    t.state.data = t.normalizeState(board('world', { settings: { rpTimeRead: true, rpInject: true } }));
    for (const p of t.state.data.boards.room.posts) p.pov = 'world';
    t.state.activeChatId = 'room';
    await t.lvPushRpMaterial('room');
    assert.ok(pushes.at(-1).pinned.length > 100);
    assert.equal(pushes.at(-1).auto, '');
});

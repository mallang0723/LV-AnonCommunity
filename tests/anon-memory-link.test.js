// S7: the anon screen reads the memory module's text by a plain call inside the same worker.
// Real patched screen (vm) -> shim -> router -> backend -> memory service on the fake host. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { patchAnon } from '../src/anon/patch.mjs';
import { createLink, createMarinara } from '../src/shim/marinara.js';
import { fake } from './fake.js';
import { start } from '../src/backend.js';
import { story, waitUntil } from './env.js';

const SRC = patchAnon(readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8'), { vm: true });

async function setup() {
    const f = fake({ onSend: m => setTimeout(() => toFrontend?.(m), 1) });
    let toFrontend = null;
    start({ ...f.api, log: { info() {} } }, { store: { debounceMs: 0 }, afterReplyMs: 5, tunables: { SCENE_MIN_PENDING: 1 } });
    story(f, 'room', 15);
    f.chats.set('room', { id: 'room', character_id: 'char-haru', name: '방', metadata: {}, created_at: 1, updated_at: 2 });
    const ctx = { sendToBackend: m => setTimeout(() => f.frontendHandler(JSON.parse(JSON.stringify(m)), 'u1', 's'), 1), onBackendMessage: fn => { toFrontend = fn; return () => {}; } };
    const { marinara } = createMarinara(createLink(ctx));
    const box = { console, URL, Request, Response, AbortController, document: { readyState: 'loading', addEventListener() {}, getElementById: () => null }, window: { setTimeout, clearTimeout, location: { href: 'https://x.test', origin: 'https://x.test' } }, marinara };
    vm.createContext(box);
    vm.runInContext(SRC.replace(/\}\)\(\);\s*$/, 'globalThis.t={state,normalizeState,readMemoryReferences,memoryStatusHtml,clear:()=>{memoryReadCache.clear();memoryReadStatus.clear();}};})();'), box);
    const t = box.t;
    t.state.data = t.normalizeState({ schemaVersion: 2, settings: { rpTimeRead: false }, boards: { room: { chatType: 'RP', identity: { pov: 'world' }, posts: [] } } });
    return { f, t };
}
const rpc = (f, m, p, b) => f.rpc(m, 'memory-module/' + p, b);

test('memory on: the anon screen gets the module text (guidance stripped, macros inert, POV rules added)', async () => {
    const { f, t } = await setup();
    await f.rpc('POST', 'ext/settings', { window: 4 });
    await rpc(f, 'POST', 'settings', { connection: 'conn-a' });
    await rpc(f, 'POST', 'settings/recall', { mode: 'fast' });
    await rpc(f, 'POST', 'chats/room/start', {});
    await waitUntil(async () => (await rpc(f, 'GET', 'chats/room')).data.sceneJob.state === 'done');
    const direct = (await f.rpc('GET', 'anon-memory/chats/room')).data;
    assert.equal(direct.enabled, true);
    const out = await t.readMemoryReferences('room', 'world');
    assert.ok(out.startsWith('[현재 RP의 장기 기억'));
    assert.ok(!out.includes('[Memory: what the characters'), 'RP guidance head removed');
    assert.ok(!out.includes('[End of memory.'), 'RP guidance tail removed');
    assert.ok(out.includes('약속'), 'the open promise is in it');
    assert.ok(!out.includes('{{'), 'macros neutralised');
    assert.ok(out.length < 16000 + 1000);
    assert.match(t.memoryStatusHtml('room'), /켜짐 · 마지막으로 [\d,]+자 넣음/);
});

test('memory off in the room: quiet "disabled" status, nothing sent', async () => {
    const { f, t } = await setup();
    assert.equal(await t.readMemoryReferences('room', 'world'), '');
    assert.match(t.memoryStatusHtml('room'), /꺼져 있어/);
});

test('unknown chat id: an error status, no crash', async () => {
    const { t } = await setup();
    assert.equal(await t.readMemoryReferences('nope', 'world'), '');
});

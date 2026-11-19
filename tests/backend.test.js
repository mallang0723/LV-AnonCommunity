import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fake, promptFor } from './fake.js';
import { start, COMMANDS, PERMISSIONS } from '../src/backend.js';
import { story } from './env.js';

const boot = (opts = {}, fakeOpts) => {
    const f = fake(fakeOpts);
    const logs = [];
    const stop = start({ ...f.api, log: { info: m => logs.push(m) } }, { store: { debounceMs: 0 }, ...opts });
    return { f, stop, logs, rpc: (m, p, b) => f.rpc(m, p, b) };
};

test('start registers one interceptor, the one command and the frontend channel; no macro', async () => {
    const { f } = boot();
    assert.equal(f.interceptors.length, 1);
    assert.equal(f.macros.size, 0, 'no memory_ledger macro in the community-only build');
    assert.deepEqual(f.commands.list.map(c => c.id), ['open-community']);
    for (const c of COMMANDS) { assert.ok(c.label.length <= 80 && c.description.length <= 200 && (c.keywords || []).length <= 10); }
    assert.ok(f.frontendHandler);
});

test('GENERATION_ENDED (normal) spends the board material; errors keep it; only GENERATION_ENDED and MESSAGE_SENT (the message being sent) hooks of this build are wired', async () => {
    const { f, rpc } = boot();
    story(f, 'chat-a', 9);
    await rpc('POST', 'anon/rp-material', { chatId: 'chat-a', pinned: '[게시판 소재] 고른 글' , auto: '[게시판 소재] 자동', ids: ['p1'] });
    const out = await f.intercept(promptFor0(f), { generationType: 'normal' });
    assert.ok(out.messages.some(m => String(m.content).startsWith('[게시판 소재')));
    f.emit('GENERATION_ENDED', { generationId: 'g', chatId: 'chat-a', error: 'boom' }, 'u1');
    assert.equal((await rpc('GET', 'anon/rp-material/chat-a')).data.ids.length, 1, 'kept after a failed reply');
    await f.intercept(promptFor0(f), { generationType: 'normal' });
    f.emit('GENERATION_ENDED', { generationId: 'g', chatId: 'chat-a', generationType: 'normal' }, 'u1');
    const after = (await rpc('GET', 'anon/rp-material/chat-a')).data;
    assert.deepEqual(after.ids, []);
    assert.equal(after.pending, true, 'the pinned part stays');
    assert.deepEqual([...f.handlers.keys()].sort(), ['GENERATION_ENDED', 'MESSAGE_SENT']);
    // an event without a user id (cannot be routed) is ignored
    f.emit('GENERATION_ENDED', { generationId: 'g', chatId: 'chat-a' }, undefined);
});

test('permission granted later: the interceptor and the generation event are wired then', async () => {
    const f = fake({ denied: ['interceptor', 'generation'] });
    start({ ...f.api, log: { info() {} } }, { store: { debounceMs: 0 } });
    assert.equal(f.interceptors.length, 0);
    f.state.denied.splice(0, 2);
    f.api._onPerm({ permission: 'interceptor', granted: true, allGranted: [] });
    assert.equal(f.interceptors.length, 1);
    assert.ok((f.handlers.get('GENERATION_ENDED')?.size || 0) === 1);
    // wiring again does not double up
    f.api._onPerm({ permission: 'generation', granted: true, allGranted: [] });
    assert.equal(f.interceptors.length, 1);
    assert.equal(f.handlers.get('GENERATION_ENDED').size, 1);
});

test('Ctrl+K: the backend only forwards the command (+chat id) to the frontends', async () => {
    const { f } = boot();
    await f.invokeCommand('open-community', { chatId: 'chat-a' });
    const msg = f.sent.at(-1);
    assert.deepEqual(msg.msg, { event: 'command', id: 'open-community', chatId: 'chat-a' });
    assert.equal(msg.user, undefined);
});

const HB = { hideBlocks: true, hideExtra: [], hideKeep: ['meanwhile', 'diary', 'diaries'] };   // 하단 블록 빼고 읽기 defaults (ON)
test('ext/info lists exactly the manifest permissions; ext/settings: the board switch is saved per user', async () => {
    const { f } = boot();
    const info = (await f.rpc('GET', 'ext/info')).data;
    assert.deepEqual(Object.keys(info.permissions).sort(), [...PERMISSIONS].sort());
    const manifest = JSON.parse(readFileSync(new URL('../spindle.json', import.meta.url), 'utf8'));
    assert.deepEqual([...manifest.permissions].sort(), [...PERMISSIONS].sort());
    const r = await f.rpc('POST', 'ext/settings', { moduleAnon: false, junk: 1, moduleMemory: false });
    assert.deepEqual(r.data.settings, { moduleAnon: false, showLauncher: true, ...HB });
    assert.deepEqual((await f.rpc('GET', 'ext/settings')).data, { moduleAnon: false, showLauncher: true, ...HB });
    assert.deepEqual((await f.rpc('GET', 'ext/settings', undefined, 'u2')).data, { moduleAnon: true, showLauncher: true, ...HB }, 'per user');
});

test('ext/settings: the floating-launcher switch defaults ON, saves per user, only a real false turns it off, the board switch is untouched', async () => {
    const { f } = boot();
    assert.deepEqual((await f.rpc('GET', 'ext/settings')).data, { moduleAnon: true, showLauncher: true, ...HB });
    assert.deepEqual((await f.rpc('POST', 'ext/settings', { showLauncher: false })).data.settings, { moduleAnon: true, showLauncher: false, ...HB });
    assert.deepEqual((await f.rpc('GET', 'ext/settings')).data, { moduleAnon: true, showLauncher: false, ...HB });
    assert.equal((await f.rpc('GET', 'ext/settings', undefined, 'u2')).data.showLauncher, true, 'per user');
    // a board-switch save does not reset it
    assert.deepEqual((await f.rpc('POST', 'ext/settings', { moduleAnon: false })).data.settings, { moduleAnon: false, showLauncher: false, ...HB });
    assert.equal((await f.rpc('POST', 'ext/settings', { showLauncher: true })).data.settings.showLauncher, true);
});

test('the switch really keeps the material out of the prompt', async () => {
    const { f, rpc } = boot();
    story(f, 'chat-a', 9);
    await rpc('POST', 'anon/rp-material', { chatId: 'chat-a', pinned: '[게시판 소재] 고른 글' });
    await rpc('POST', 'ext/settings', { moduleAnon: false });
    const out = await f.intercept(promptFor0(f), { generationType: 'normal' });
    assert.ok(!out.messages.some(m => String(m.content).startsWith('[게시판 소재')));
});

test('the disposer removes everything and flushes writes', async () => {
    const { f, stop } = boot({ store: { debounceMs: 60000 } });
    await f.rpc('POST', 'anon/storage', { patch: { anonymousCommunityV2: { schemaVersion: 2, boards: {}, settings: {} } } });
    await stop();
    assert.equal(f.interceptors.length, 0);
    assert.equal(f.frontendHandler, null);
    assert.ok(f.files.has('u1:anon/state.json'));
});

function promptFor0(f) {
    const turns = f.messages.get('chat-a').map(m => ({ role: m.is_user ? 'user' : 'assistant', content: m.content, id: m.id }));
    return promptFor(turns);
}

test('dist/backend.js passes the host\'s static scan for forbidden worker capabilities', () => {
    if (!existsSync(new URL('../dist/backend.js', import.meta.url))) return;
    const src = readFileSync(new URL('../dist/backend.js', import.meta.url), 'utf8');
    // regexes copied from src/spindle/manager.service.ts:105-144 (detectDangerousBackendCapabilities)
    const checks = [
        /(?:from\s*["'`](?:node:)?fs(?:\/promises)?["'`]|require\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\)|import\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\))/,
        /(?:from\s*["'`](?:node:)?child_process["'`]|require\s*\(\s*["'`](?:node:)?child_process["'`]\s*\))/,
        /(?:from\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]|require\s*\(\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]\s*\))/,
        /(?:from\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]|require\s*\(\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]\s*\))/,
        /\bBun\.(?:file|write|spawn|spawnSync|serve|connect|listen)\b/,
        /\bprocess\.(?:env|exit|kill|chdir|dlopen)\b/,
        /(?<![.\w$])fetch\s*(?:\?\.\s*)?\(|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*fetch\b|(?<![.\w$])fetch\s*\.\s*(?:call|apply|bind)\s*\(/,
        /(?:from\s*["'`](?:node-fetch|undici|cross-fetch)["'`])/,
        /(?:from\s*["'`]bun["'`]|import\s*["'`]bun["'`])/,
    ];
    for (const re of checks) assert.ok(!re.test(src), `dist/backend.js matches ${re}`);
});

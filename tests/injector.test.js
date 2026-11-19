import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, story, U } from './env.js';
import { promptFor } from './fake.js';
import { createInjector } from '../src/common/injector.js';
import { createAnonBackend } from '../src/anon/backend.js';

/** a chat with a story and the interceptor registered */
async function ready({ n = 9 } = {}) {
    const env = makeEnv();
    const { f } = env;
    story(f, 'chat-a', n);
    const anon = createAnonBackend();
    let settings = { moduleAnon: true };
    const injector = createInjector({ anon, settingsOf: async () => settings });
    f.api.registerInterceptor(injector.handler, 100);
    const turns = f.messages.get('chat-a').map(m => ({ role: m.is_user ? 'user' : 'assistant', content: m.content, id: m.id }));
    return { ...env, anon, injector, turns, setSettings: v => { settings = v; }, prompt: () => promptFor(turns) };
}

test('board material: one system message right before the chat history on a normal generation, named in the breakdown', async () => {
    const e = await ready();
    e.anon.set(U, 'chat-a', { text: '[게시판 소재 — 선택한 글]\n제목: 빵집 앞 소문\n본문: 하루가 어제…', ids: ['p1'] });
    const out = await e.f.intercept(e.prompt(), { generationType: 'normal' });
    const h = out.messages.findIndex(m => m.__isChatHistory);
    assert.ok(out.messages[h - 1].content.startsWith('[게시판 소재'));
    assert.deepEqual(out.breakdown.map(b => b.name), ['게시판 소재']);
    assert.deepEqual(out.breakdown.map(b => b.messageIndex), [h - 1]);
    assert.equal(e.anon.peek(U, 'chat-a').used, true);
});

test('board material: impersonate / quiet are untouched entirely (original: impersonate skips everything)', async () => {
    for (const generationType of ['quiet', 'impersonate']) {
        const e = await ready({ n: 9 });
        e.anon.set(U, 'chat-a', { pinned: '[게시판 소재 — 고른 원문] P', auto: '[게시판 소재 — 자동] A', ids: ['p1'] });
        const out = await e.f.intercept(e.prompt(), { generationType, excludeMessageId: e.f.messages.get('chat-a').at(-1).id });
        assert.ok(!out.messages.some(m => String(m.content).startsWith('[게시판 소재')), generationType);
        assert.equal(e.anon.peek(U, 'chat-a').used, false, generationType);
    }
});

test('board material: regenerate / swipe / continue attach the picked (pinned) source only, drop the automatic one, spend nothing (original ~2911/2917)', async () => {
    for (const generationType of ['regenerate', 'swipe', 'continue']) {
        const e = await ready({ n: 9 });
        e.anon.set(U, 'chat-a', { pinned: '[게시판 소재 — 고른 원문] P', auto: '[게시판 소재 — 자동] A', ids: ['p1'] });
        const out = await e.f.intercept(e.prompt(), { generationType, excludeMessageId: e.f.messages.get('chat-a').at(-1).id });
        const h = out.messages.findIndex(m => m.__isChatHistory);
        assert.equal(out.messages[h - 1].content, '[게시판 소재 — 고른 원문] P', generationType);
        assert.ok(!out.messages.some(m => String(m.content).includes('자동')), generationType);
        assert.deepEqual(out.breakdown.map(b => b.name), ['게시판 소재'], generationType);
        assert.equal(e.anon.peek(U, 'chat-a').used, false, `${generationType}: not marked used`);
        assert.equal(e.anon.peek(U, 'chat-a').pinnedText, '[게시판 소재 — 고른 원문] P');
        assert.equal(e.anon.afterReply(U, 'chat-a', {}), false, `${generationType}: nothing spent`);
        assert.equal(e.anon.peek(U, 'chat-a').auto === undefined, true);
        // a second regenerate still gets the pinned source, and still never waits for a screen answer
        const again = await e.f.intercept(e.prompt(), { generationType });
        assert.ok(again.messages.some(m => m.content === '[게시판 소재 — 고른 원문] P'), generationType);
    }
});

test('board material: regenerate / swipe / continue with only automatic material (nothing picked): untouched ("미전송: 선택한 원문이 없고 …")', async () => {
    for (const generationType of ['regenerate', 'swipe', 'continue']) {
        const e = await ready({ n: 9 });
        e.anon.set(U, 'chat-a', { auto: '[게시판 소재 — 자동] A', ids: ['p1'] });
        const out = await e.f.intercept(e.prompt(), { generationType });
        assert.ok(!out.messages.some(m => String(m.content).startsWith('[게시판 소재')), generationType);
        assert.equal(e.anon.peek(U, 'chat-a').used, false, generationType);
    }
});

test('board material: a normal generation after a regenerate still carries pinned + automatic and then spends only the automatic part', async () => {
    const e = await ready({ n: 9 });
    e.anon.set(U, 'chat-a', { pinned: 'P', auto: 'A', ids: ['p1'] });
    await e.f.intercept(e.prompt(), { generationType: 'regenerate' });
    const out = await e.f.intercept(e.prompt(), { generationType: 'normal' });
    assert.ok(out.messages.some(m => m.content === 'P\n\nA'));
    assert.equal(e.anon.afterReply(U, 'chat-a', {}), true);
    assert.equal(e.anon.peek(U, 'chat-a').text, 'P');
});

test('board material: spent after a good reply, kept after a failed one', async () => {
    const e = await ready({ n: 9 });
    e.anon.set(U, 'chat-a', { text: '[게시판 소재] x', ids: ['p1'] });
    await e.f.intercept(e.prompt(), { generationType: 'normal' });
    assert.equal(e.anon.afterReply(U, 'chat-a', { error: 'boom' }), false);
    assert.ok(e.anon.peek(U, 'chat-a'), 'kept');
    await e.f.intercept(e.prompt(), { generationType: 'normal' });
    assert.equal(e.anon.afterReply(U, 'chat-a', {}), true);
    assert.equal(e.anon.peek(U, 'chat-a'), null);
});

test('board material: switched off in the settings, or a dry run, or no material: prompt untouched / nothing spent', async () => {
    const e = await ready();
    e.anon.set(U, 'chat-a', { text: '[게시판 소재] x', ids: ['p1'] });
    e.setSettings({ moduleAnon: false });
    const off = await e.f.intercept(e.prompt(), { generationType: 'normal' });
    assert.ok(!off.messages.some(m => String(m.content).startsWith('[게시판 소재')));
    e.setSettings({ moduleAnon: true });
    const dry = await e.f.intercept(e.prompt(), { generationType: 'normal', isDryRun: true });
    assert.equal(dry.messages.filter(m => String(m.content).startsWith('[게시판 소재')).length, 1);
    assert.equal(e.anon.peek(U, 'chat-a').used, false, 'a preview does not spend the material');
    const none = await e.f.intercept(e.prompt(), { generationType: 'normal', userId: U, chatId: 'other' });
    assert.ok(!none.messages.some(m => String(m.content).startsWith('[게시판 소재')));
});

test('the same material text already in the prompt is not added twice', async () => {
    const e = await ready({ n: 9 });
    const text = '[게시판 소재] 이미 들어 있는 글';
    e.anon.set(U, 'chat-a', { text, ids: [] });
    const out = await e.f.intercept(promptFor(e.turns, { system: ['규칙', text] }), { generationType: 'normal' });
    assert.equal(out.messages.filter(m => String(m.content).includes('이미 들어 있는 글')).length, 1);
});

test('a second registerInterceptor replaces the first (host rule), the fake host enforces it', async () => {
    const e = await ready({ n: 9 });
    const before = e.f.interceptors.length;
    e.f.api.registerInterceptor(async m => m, 1);
    assert.equal(before, 1);
    assert.equal(e.f.interceptors.length, 1);
});

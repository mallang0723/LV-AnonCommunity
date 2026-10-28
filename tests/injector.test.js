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

test('board material: not on regenerate / swipe / quiet / impersonate / continue', async () => {
    for (const generationType of ['regenerate', 'swipe', 'quiet', 'impersonate', 'continue']) {
        const e = await ready({ n: 9 });
        e.anon.set(U, 'chat-a', { text: '[게시판 소재] x', ids: ['p1'] });
        const out = await e.f.intercept(e.prompt(), { generationType, excludeMessageId: e.f.messages.get('chat-a').at(-1).id });
        assert.ok(!out.messages.some(m => String(m.content).startsWith('[게시판 소재')), generationType);
        assert.equal(e.anon.peek(U, 'chat-a').used, false, generationType);
    }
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

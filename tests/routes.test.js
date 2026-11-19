import test from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
import { start } from '../src/backend.js';
import { story } from './env.js';

const boot = async (opts = {}) => {
    const f = fake();
    const logs = [];
    const stop = start({ ...f.api, log: { info: m => logs.push(m) } }, { store: { debounceMs: 0 }, ...opts });
    story(f, 'chat-a', 15);
    return { f, stop, logs };
};

test('a frame without a user id is refused', async () => {
    const { f } = await boot();
    const before = f.sent.length;
    f.frontendHandler({ requestId: 'x1', type: 'api', method: 'GET', path: 'connections' }, '', 's');
    await new Promise(r => setTimeout(r, 10));
    const reply = f.sent.slice(before).find(s => s.msg.requestId === 'x1').msg;
    assert.equal(reply.ok, false);
    assert.match(reply.error, /userId required/);
});

test('no memory-library screen route is served; the one the original read answers 404 without the Memory Library extension', async () => {
    const { f } = await boot();
    for (const [m, p] of [['GET', 'memory-module/status'], ['GET', 'memory-module/chats/chat-a'], ['GET', 'anon-memory/chats/chat-a'], ['POST', 'memory-module/settings']]) {
        const r = await f.rpc(m, p, {});
        assert.equal(r.ok, false, p);
        assert.equal(r.status, 404, p);
    }
});

test('host routes the anon screen uses: connections, chats, messages, characters, lorebooks, generate/raw', async () => {
    const { f } = await boot();
    const g = (m, p, b) => f.rpc(m, p, b);
    assert.equal((await g('GET', 'connections')).data.length, 2);
    assert.equal((await g('GET', 'chats')).data[0].mode, 'roleplay');
    assert.equal((await g('GET', 'chats/chat-a/messages?limit=4')).data.length, 4);
    assert.equal((await g('GET', 'characters/char-haru')).data.name, '하루');
    assert.equal((await g('GET', 'characters/personas/p-user')).data.name, '서아');
    assert.ok((await g('GET', 'lorebooks')).data.length >= 4);
    const ents = (await g('GET', 'lorebooks/wb-town/entries')).data;
    assert.equal(ents[0].lorebookName, '동네');
    const created = (await g('POST', 'lorebooks/wb-town/entries', { name: '[게시판] 글', content: '요약', keys: ['설표의 약속'], enabled: true, tag: 'anonymous-community:chat-a:p1', dynamicState: { anonymousCommunity: { chatId: 'chat-a', postId: 'p1' } } })).data;
    assert.equal(created.tag, 'anonymous-community:chat-a:p1');
    assert.equal((await g('PATCH', `lorebooks/wb-town/entries/${created.id}`, { content: '새 요약' })).data.content, '새 요약');
    f.model = async () => '{"posts":[]}';
    const raw = await g('POST', 'generate/raw', { connectionId: 'conn-a', runId: 'r1', messages: [{ role: 'user', content: 'x' }], parameters: { maxTokens: 100, temperature: 0.9 } });
    assert.equal(raw.data.content, '{"posts":[]}');
    assert.deepEqual(f.state.modelCalls.at(-1).parameters, { max_tokens: 100, temperature: 0.9 });
    assert.deepEqual((await g('POST', 'generate/raw/abort', { runId: 'none' })).data, { aborted: false });
});

test('generate/raw abort: the pending call ends as aborted', async () => {
    const { f } = await boot();
    f.state.modelHang = true;
    const p = f.rpc('POST', 'generate/raw', { connectionId: 'conn-a', runId: 'r9', messages: [] });
    await new Promise(r => setTimeout(r, 20));
    const a = await f.rpc('POST', 'generate/raw/abort', { runId: 'r9' });
    assert.equal(a.data.aborted, true);
    assert.equal((await p).data.aborted, true);
});

test('GET memory-module/chats/:id (the original\'s 기억 서재 참고) is answered by the Memory Library over the rpcPool, for the asking user', async () => {
    const { f } = await boot();
    let seen = null;
    f.rpcPool.peers.set('anon_memory_lv.rendered', req => { seen = req; return { v: 1, nonce: req.nonce, userId: req.userId, chatId: req.chatId, state: 'ok', enabled: true, rendered: '[지난 이야기 흐름]\nC1' }; });
    const r = await f.rpc('GET', 'memory-module/chats/chat-a');
    assert.equal(r.ok, true);
    assert.deepEqual(r.data, { enabled: true, rendered: '[지난 이야기 흐름]\nC1' });
    assert.equal(seen.userId, 'u1');
    assert.equal(seen.chatId, 'chat-a');
    assert.deepEqual(f.rpcPool.policies.get('mem-req'), { requires: [] });
});

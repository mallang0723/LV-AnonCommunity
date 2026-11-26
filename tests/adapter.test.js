import test from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
import { createHostAdapter } from '../src/common/host-adapter.js';

const U = 'u1';
const mk = opts => { const f = fake(opts); return { f, a: createHostAdapter(f.api) }; };

test('every adapter call refuses a missing userId and forwards it to the host', async () => {
    const { f, a } = mk();
    for (const fn of [() => a.connections(), () => a.chatsList(), () => a.chat('', 'chat-a'), () => a.allMessages(null, 'chat-a'), () => a.lorebooks(), () => a.generate('', { messages: [] }), () => a.ltm(undefined, 'chat-a')]) {
        await assert.rejects(fn, /userId required/);
    }
    // and with a userId the fake host (which also demands it) accepts everything
    assert.equal((await a.connections(U)).length, 2);
    assert.equal((await a.chatsList(U)).length, 1);
    assert.ok(f.state.userRequired);
});

test('permission denial becomes code permission with the permission name', async () => {
    for (const [perm, call] of [['chat_mutation', a => a.allMessages(U, 'chat-a')], ['generation', a => a.connections(U)], ['chats', a => a.chatsList(U)], ['world_books', a => a.lorebooks(U)], ['characters', a => a.character(U, 'char-haru')]]) {
        const { a } = mk({ denied: [perm] });
        await assert.rejects(() => call(a), e => e.code === 'permission' && e.message.includes(perm), perm);
    }
});

test('chats: mode is always roleplay, group members from metadata.character_ids, ISO times', async () => {
    const { f, a } = mk();
    f.chats.set('grp', { id: 'grp', character_id: 'char-haru', name: '단체', metadata: { character_ids: ['char-haru', 'char-seoa'] }, created_at: 1700000000, updated_at: 1700000100 });
    const grp = (await a.chatsList(U)).find(c => c.id === 'grp');
    assert.equal(grp.mode, 'roleplay');
    assert.deepEqual(grp.characterIds, ['char-haru', 'char-seoa']);
    assert.equal(grp.updatedAt, '2023-11-14T22:15:00.000Z');
    const one = await a.chat(U, 'chat-a');
    assert.deepEqual(one.characterIds, ['char-haru']);
});

test('chat(): loom_summary becomes an enabled summary entry; connected books = chat + character + persona + global', async () => {
    const { f, a } = mk();
    f.chats.get('chat-a').metadata.loom_summary = '둘은 가을 축제를 준비했다.';
    const c = await a.chat(U, 'chat-a');
    assert.deepEqual(c.metadata.summaryEntries.map(e => [e.title, e.content, e.enabled]), [['Loom 요약', '둘은 가을 축제를 준비했다.', true]]);
    assert.deepEqual([...c.metadata.activeLorebookIds].sort(), ['wb-global', 'wb-haru', 'wb-persona', 'wb-town']);
    assert.equal(c.personaId, 'p-user');
});

test('chat(): without optional permissions it still answers (no persona, no books from characters)', async () => {
    const { a } = mk({ denied: ['personas', 'characters', 'world_books'] });
    const c = await a.chat(U, 'chat-a');
    assert.equal(c.personaId, null);
    assert.deepEqual(c.metadata.activeLorebookIds, ['wb-town']);
});

test('messages: hidden ones are kept and marked, newest N oldest-first, number = index_in_chat + 1', async () => {
    const { f, a } = mk();
    f.addMessages('chat-a', Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `본문 ${i}`, hidden: i === 3 })));
    const all = await a.allMessages(U, 'chat-a');
    assert.equal(all.length, 12);
    assert.equal(all[3].hidden, true);
    assert.equal(all[0].number, 1);
    const tail = await a.messages(U, 'chat-a', 5);
    assert.deepEqual(tail.map(m => m.content), ['본문 7', '본문 8', '본문 9', '본문 10', '본문 11']);
    assert.equal(tail[0].role, 'assistant');
});

test('lorebooks / entries are read through every page (3 pages of 200 + remainder)', async () => {
    const { f, a } = mk({ manyBooks: 450 });
    const books = await a.lorebooks(U);
    assert.equal(books.length, 455);
    // entries: 3 pages
    f.entries.set('wb-big', Array.from({ length: 401 }, (_, i) => ({ id: `e${i}`, world_book_id: 'wb-big', uid: `${i}`, key: ['k'], keysecondary: [], content: 'c', comment: `n${i}`, order_value: i, selective: false, constant: false, disabled: i % 2 === 0, extensions: {} })));
    const list = await a.entries(U, 'wb-big');
    assert.equal(list.length, 401);
    assert.equal(list[0].enabled, false);
    assert.equal(list[1].enabled, true);
});

test('chat lists also page through (450 chats)', async () => {
    const { a } = mk({ manyChats: 450 });
    assert.equal((await a.chatsList(U)).length, 451);
});

test('entry create / update: Marinara fields map to Lumiverse fields, our markers stay in our extension namespace', async () => {
    const { f, a } = mk();
    const created = await a.createEntry(U, 'wb-town', { name: '[게시판] 소문', content: '요약', keys: ['설표의 약속'], enabled: true, constant: false, selective: false, order: 100, role: 'system', preventRecursion: true, tag: 'anonymous-community:chat-a:p1', dynamicState: { anonymousCommunity: { chatId: 'chat-a', postId: 'p1' } }, description: '요약 일부' });
    assert.equal(created.tag, 'anonymous-community:chat-a:p1');
    const raw = f.entries.get('wb-town').find(e => e.id === created.id);
    assert.equal(raw.comment, '[게시판] 소문');
    assert.deepEqual(raw.key, ['설표의 약속']);
    assert.equal(raw.disabled, false);
    assert.equal(raw.prevent_recursion, true);
    assert.equal(raw.extensions.anon_community_lv.tag, 'anonymous-community:chat-a:p1');
    assert.equal(raw.role, undefined);
    raw.extensions.other_ext = { keep: 1 };
    const updated = await a.updateEntry(U, 'wb-town', created.id, { name: '[게시판] 수정', content: '새 요약', keys: ['a', 'b'], description: '바뀐 설명' });
    assert.equal(updated.name, '[게시판] 수정');
    const after = f.entries.get('wb-town').find(e => e.id === created.id);
    assert.deepEqual(after.extensions.other_ext, { keep: 1 }, 'other extensions keys survive');
    assert.equal(after.extensions.anon_community_lv.description, '바뀐 설명');
    assert.equal(after.extensions.anon_community_lv.tag, 'anonymous-community:chat-a:p1');
    for (const c of f.calls.filter(c => c.name.startsWith('entries.'))) assert.ok(c.args.length >= 2);
});

test('generate: maxTokens/temperature -> snake_case, connection_id, userId, returns text', async () => {
    const { f, a } = mk();
    f.model = async () => '안녕';
    const out = await a.generate(U, { connectionId: 'conn-b', messages: [{ role: 'user', content: 'x' }], maxTokens: 321, temperature: 0.2 });
    assert.equal(out, '안녕');
    const call = f.state.modelCalls.at(-1);
    assert.equal(call.connection_id, 'conn-b');
    assert.deepEqual(call.parameters, { max_tokens: 321, temperature: 0.2 });
});

test('generate: an abort signal reaches the host call', async () => {
    const { f, a } = mk();
    f.state.modelHang = true;
    const ctl = new AbortController();
    const p = a.generate(U, { messages: [], signal: ctl.signal });
    setTimeout(() => ctl.abort(), 5);
    await assert.rejects(p, e => e.name === 'AbortError');
});

test('ltm: chunks map to the Marinara search shape', async () => {
    const { a } = mk();
    const r = await a.ltm(U, 'chat-a', 6);
    assert.equal(r.chunks[0].chunk.text, '예전에 빵집에서 있었던 일');
    assert.equal(r.chunks[0].chunk.status, 'active');
});

test('manifest requests only permissions older Lumiverse builds know (no embeddings: this build has no memory library)', async () => {
    const { readFileSync } = await import('node:fs');
    const m = JSON.parse(readFileSync(new URL('../spindle.json', import.meta.url), 'utf8'));
    assert.deepEqual([...m.permissions].sort(), ['characters', 'chat_mutation', 'chats', 'generation', 'interceptor', 'personas', 'ui_panels', 'world_books']);
    assert.ok(!m.permissions.includes('embeddings'));
    assert.equal(m.identifier, 'anon_community_lv');
    assert.equal(m.version, '1.0.5-lv.2-v1');
});

// ---- 기억 서재 참고: the Memory Library's rendered ledger over the rpcPool (anon_memory_lv.rendered) ----
const answer = (over = {}) => req => ({ v: 1, nonce: req.nonce, userId: req.userId, chatId: req.chatId, state: 'ok', enabled: true, rendered: 'LEDGER', ...over });

test('memory: ok / room off / empty map to what the original route gave ({ enabled, rendered })', async () => {
    const { f, a } = mk();
    f.rpcPool.peers.set('anon_memory_lv.rendered', answer());
    assert.deepEqual(await a.memory(U, 'chat-a'), { enabled: true, rendered: 'LEDGER' });
    f.rpcPool.peers.set('anon_memory_lv.rendered', answer({ state: 'disabled', enabled: false, rendered: '' }));
    assert.deepEqual(await a.memory(U, 'chat-a'), { enabled: false, rendered: '' });
    assert.deepEqual(f.rpcPool.policies.get('mem-req'), { requires: [] });
});

test('memory: library not installed / master switch off / no rpcPool / foreign answer = 404 (the original "no memory module"); a failing library = a plain error', async () => {
    const { f, a } = mk();
    await assert.rejects(a.memory(U, 'chat-a'), e => e.status === 404);                       // endpoint not registered
    f.rpcPool.peers.set('anon_memory_lv.rendered', answer({ state: 'absent', enabled: false }));
    await assert.rejects(a.memory(U, 'chat-a'), e => e.status === 404);
    f.rpcPool.peers.set('anon_memory_lv.rendered', req => ({ ...answer()(req), nonce: 'other' }));
    await assert.rejects(a.memory(U, 'chat-a'), e => e.status === 404);
    f.rpcPool.peers.set('anon_memory_lv.rendered', () => { throw new Error('Shared RPC endpoint "anon_memory_lv.rendered" timed out'); });
    await assert.rejects(a.memory(U, 'chat-a'), e => e.status === undefined && /기억 서재 응답 실패/.test(e.message));
    const none = mk({ noRpcPool: true });
    await assert.rejects(none.a.memory(U, 'chat-a'), e => e.status === 404);
    await assert.rejects(a.memory('', 'chat-a'), /userId required/);
});

test('memory: a chat that is not the asking user\'s is refused before anything is asked of the library', async () => {
    const { f, a } = mk();
    f.rpcPool.peers.set('anon_memory_lv.rendered', answer());
    await assert.rejects(a.memory(U, 'chat-nope'), e => e.status === 404);
    assert.equal(f.rpcPool.reads.length, 0);
});

test('memory: simultaneous requests are serialised (one request value per extension), each gets its own answer', async () => {
    const { f, a } = mk();
    f.chats.set('chat-b', { id: 'chat-b', character_id: 'char-haru', name: 'B', metadata: {}, created_at: 1, updated_at: 2 });
    f.rpcPool.peers.set('anon_memory_lv.rendered', async req => { await new Promise(r => setTimeout(r, 5)); return answer({ rendered: `for ${req.chatId}` })(req); });
    const [x, y, z] = await Promise.all([a.memory(U, 'chat-a'), a.memory(U, 'chat-b'), a.memory(U, 'chat-a')]);
    assert.deepEqual([x.rendered, y.rendered, z.rendered], ['for chat-a', 'for chat-b', 'for chat-a']);
});

test('messages: only the tail is read (getMessages tail), and a host without the option falls back to the whole read', async () => {
    const lean = mk();
    lean.f.addMessages('chat-a', Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `본문 ${i}` })));
    const out = await lean.a.messages(U, 'chat-a', 8);
    assert.deepEqual(out.map(m => m.content), Array.from({ length: 8 }, (_, i) => `본문 ${22 + i}`));
    assert.deepEqual(lean.f.state.messageReads, [{ tail: 8, light: true }]);
    const old = mk({ noLean: true });
    old.f.addMessages('chat-a', Array.from({ length: 30 }, (_, i) => ({ role: 'user', content: `본문 ${i}` })));
    assert.equal((await old.a.messages(U, 'chat-a', 8)).length, 8);
    assert.deepEqual(old.f.state.messageReads.at(-1), null, 'then the whole read');
    await assert.rejects(lean.a.messages(U, 'chat-nope', 8), e => e.status === 404, 'not another user\'s chat');
});

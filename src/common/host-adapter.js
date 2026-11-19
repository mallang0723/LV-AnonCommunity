// Host adapter: answers the Marinara-shaped requests the anon community screen makes with Lumiverse's
// Spindle API. Every call takes the userId (operator-scoped install) and passes it on; a missing userId is refused here before
// the host does it. Permission failures become errors with code 'permission' and a Korean hint (wrapHostError).
//
// Host facts (Lumiverse ~/Lumiverse, HEAD 11a66b75; DTOs in frontend/node_modules/lumiverse-spindle-types/dist, "types/"):
//  - connections.list(userId) needs `generation` (src/spindle/worker-host.ts:3518-3523); ConnectionProfileDTO types/api.d.ts:666
//  - chats.list({limit,offset,userId}) / chats.get(id,userId) need `chats`; ChatDTO has NO mode, metadata.character_ids lists a
//    group's members (src/services/chats.service.ts:64-65); timestamps are unix seconds
//  - chat.getMessages(chatId) needs `chat_mutation`, returns ALL messages incl. hidden ones (worker-host.ts:3876-3920), role is
//    user|assistant|system only, number = index_in_chat, hidden = extra.hidden === true (worker-host.ts:4179)
//  - chat summary = chat.metadata.loom_summary (string) (src/services/prompt-assembly.service.ts:4728)
//  - connected world books: chat.metadata.chat_world_book_ids (prompt-assembly.service.ts:2295), character.world_book_ids
//    (types/api.d.ts:1168), persona.attached_world_book_id (types/api.d.ts:2020), world_books.getGlobal(userId)
//  - a user message carries extra.persona_id (chats.service.ts:1865)
//  - generate.quiet({messages, connection_id, parameters, signal, userId}) -> {content,...}; parameters are snake_case
//    (src/services/generation/direct-generation.ts:253-277, worker-host.ts:3318-3330)
//  - chats.getMemories(chatId,{topK,userId}) -> {chunks[{content,score?}], formatted} (types/spindle-api.d.ts:894)
//  - paged lists: limit <= 200 (the fake host enforces it like the real one), loop until `total`
import { wrapHostError } from './store.js';

const PAGE = 200;
const iso = t => { const n = Number(t); if (!Number.isFinite(n) || n <= 0) return null; return new Date(n < 1e12 ? n * 1000 : n).toISOString(); };

export function createHostAdapter(api, { log = () => {} } = {}) {
    const need = userId => { if (typeof userId !== 'string' || !userId) throw new Error('userId required'); return userId; };
    const call = async fn => { try { return await fn(); } catch (e) { throw wrapHostError(e); } };

    async function pages(userId, fetchPage) {
        const out = [];
        for (let offset = 0; ; offset += PAGE) {
            const res = await call(() => fetchPage({ limit: PAGE, offset, userId }));
            const data = Array.isArray(res) ? res : res?.data || [];
            out.push(...data);
            if (Array.isArray(res) || data.length < PAGE || (res.total != null && out.length >= res.total)) break;
        }
        return out;
    }

    const has = perm => { try { return api.permissions?.has ? api.permissions.has(perm) : true; } catch { return true; } };

    // ---- C: connections ----
    async function connections(userId) {
        need(userId);
        const list = await call(() => api.connections.list(userId));
        return (list || []).map(c => ({ id: c.id, name: c.name, provider: c.provider, model: c.model, isDefault: !!c.is_default }));
    }

    // ---- D: chats ----
    const shapeChat = (c, extra = {}) => {
        const meta = c.metadata && typeof c.metadata === 'object' ? c.metadata : {};
        const ids = Array.isArray(meta.character_ids) && meta.character_ids.length ? meta.character_ids : c.character_id ? [c.character_id] : [];
        const summary = typeof meta.loom_summary === 'string' && meta.loom_summary.trim() ? meta.loom_summary : '';
        const metadata = { ...meta, ...(extra.activeLorebookIds ? { activeLorebookIds: extra.activeLorebookIds } : {}) };
        if (summary) metadata.summaryEntries = [{ id: 'loom_summary', title: 'Loom 요약', content: summary, enabled: true }];
        return { id: c.id, name: c.name || '', mode: 'roleplay', characterIds: ids, personaId: extra.personaId ?? null, metadata, createdAt: iso(c.created_at), updatedAt: iso(c.updated_at), lastMessageAt: iso(c.updated_at) };
    };
    async function chatsList(userId) {
        need(userId);
        return (await pages(userId, o => api.chats.list(o))).map(c => shapeChat(c));
    }
    async function rawChat(userId, chatId) {
        need(userId);
        const c = await call(() => api.chats.get(chatId, userId));
        if (!c) throw Object.assign(new Error('채팅을 찾지 못했습니다.'), { status: 404 });
        return c;
    }
    /** connected world books = chat + character + persona + global (what Lumiverse activates for the chat) */
    async function connectedBookIds(userId, c, personaId) {
        const ids = new Set(Array.isArray(c.metadata?.chat_world_book_ids) ? c.metadata.chat_world_book_ids : []);
        const members = Array.isArray(c.metadata?.character_ids) && c.metadata.character_ids.length ? c.metadata.character_ids : c.character_id ? [c.character_id] : [];
        if (has('characters')) for (const id of members) { try { for (const b of (await api.characters.get(id, userId))?.world_book_ids || []) ids.add(b); } catch (e) { log('character books', e); } }
        if (personaId && has('personas')) { try { const b = (await api.personas.get(personaId, userId))?.attached_world_book_id; if (b) ids.add(b); } catch (e) { log('persona book', e); } }
        if (has('world_books')) { try { for (const b of (await api.world_books.getGlobal(userId)) || []) ids.add(b); } catch (e) { log('global books', e); } }
        return [...ids];
    }
    async function activePersonaId(userId) {
        if (!has('personas')) return null;
        try { return (await api.personas.getActive(userId))?.id || null; } catch { return null; }
    }
    async function chat(userId, chatId) {
        const c = await rawChat(userId, chatId);
        const personaId = await activePersonaId(userId);
        const activeLorebookIds = await connectedBookIds(userId, c, personaId);
        return shapeChat(c, { personaId, activeLorebookIds });
    }

    // ---- E/U: messages ----
    const shapeMessage = m => {
        const extra = m.extra && typeof m.extra === 'object' ? m.extra : {};
        const content = typeof m.content === 'string' ? m.content : '';
        return { id: m.id, number: (Number.isFinite(m.index_in_chat) ? m.index_in_chat : 0) + 1, role: m.role === 'system' ? 'system' : m.is_user ? 'user' : m.role || 'assistant', content, name: m.name || '', hidden: extra.hidden === true, personaId: extra.persona_id || null, extra, swipeId: m.swipe_id ?? 0, createdAt: iso(m.created_at || m.send_date) };
    };
    /** All messages in order (hidden ones included: they are still the story, see SPEC 6.4). */
    async function allMessages(userId, chatId) {
        need(userId);
        const rows = await call(() => api.chat.getMessages(chatId));
        return (rows || []).map(shapeMessage).sort((a, b) => a.number - b.number);
    }
    /** Marinara's `GET chats/:id/messages?limit=N`: the newest N, oldest first, in the shape the anon screen reads. Reads only the tail
     *  (getMessages tail, host capability chat-lean-messages-v1); a host that refuses the option gets the old whole read (sliced). */
    async function messages(userId, chatId, limit = 50) {
        const n = Math.max(1, Math.min(500, Number(limit) || 50));
        let tail = null;
        need(userId);
        await rawChat(userId, chatId);   // getMessages has no user argument: authorize before reading
        try {
            const rows = await api.chat.getMessages(chatId, { tail: n, light: true });
            if (Array.isArray(rows)) tail = rows.map(shapeMessage).sort((a, b) => a.number - b.number);
        } catch (e) { if (/PERMISSION_DENIED/.test(String(e?.message || e))) throw wrapHostError(e); log('tail read refused, reading all', e); }
        const all = tail || await allMessages(userId, chatId);
        return all.slice(-n).map(m => ({ id: m.id, role: m.role, content: m.content, name: m.name, characterName: m.role === 'assistant' ? m.name : undefined, extra: { hiddenFromUser: false, hidden: m.hidden }, createdAt: m.createdAt, number: m.number }));
    }

    // ---- F: characters / personas ----
    async function character(userId, id) {
        need(userId);
        const c = await call(() => api.characters.get(id, userId));
        if (!c) throw Object.assign(new Error('캐릭터를 찾지 못했습니다.'), { status: 404 });
        return c;
    }
    async function persona(userId, id) {
        need(userId);
        const p = await call(() => api.personas.get(id, userId));
        if (!p) throw Object.assign(new Error('페르소나를 찾지 못했습니다.'), { status: 404 });
        return p;
    }
    async function characterName(userId, id) {
        try { return (await character(userId, id)).name || null; } catch { return null; }
    }

    // ---- G: world books ----
    const shapeBook = (b, connected = false) => ({ id: b.id, name: b.name, description: b.description || '', enabled: true, isGlobal: false, connected, createdAt: iso(b.created_at), updatedAt: iso(b.updated_at) });
    async function lorebooks(userId) {
        need(userId);
        return (await pages(userId, o => api.world_books.list(o))).map(b => shapeBook(b));
    }
    async function lorebook(userId, id) {
        need(userId);
        const b = await call(() => api.world_books.get(id, userId));
        if (!b) throw Object.assign(new Error('로어북을 찾지 못했습니다.'), { status: 404 });
        return shapeBook(b);
    }
    const NS = 'anon_community_lv';
    /** entries archived by the earlier combined build (identifier anon_memory_lv) stay recognised; new writes go to NS only */
    const LEGACY_NS = 'anon_memory_lv';
    const ownExt = e => (e.extensions && typeof e.extensions === 'object' ? e.extensions[NS] || e.extensions[LEGACY_NS] || {} : {});
    const shapeEntry = (e, bookId, bookName) => {
        const mine = ownExt(e);
        return { id: e.id, lorebookId: bookId, lorebookName: bookName, name: e.comment || '', content: e.content || '', description: mine.description || '', keys: e.key || [], secondaryKeys: e.keysecondary || [], enabled: !e.disabled, constant: !!e.constant, selective: !!e.selective, selectiveLogic: ({ 0: 'and', 1: 'not', 2: 'not_all', 3: 'and_all' })[e.selective_logic] || 'and', order: e.order_value, useRegex: !!e.use_regex, caseSensitive: !!e.case_sensitive, tag: mine.tag || '', dynamicState: mine.dynamicState || {}, locked: false };
    };
    async function entries(userId, bookId) {
        need(userId);
        const list = await pages(userId, o => api.world_books.entries.list(bookId, o));
        return list.map(e => shapeEntry(e, bookId, ''));
    }
    /** Marinara-shaped fields -> Lumiverse entry fields. Our own markers go into extensions[anon_community_lv] only. */
    const toEntryFields = f => {
        const out = {};
        if (f.name !== undefined) out.comment = String(f.name);
        if (f.content !== undefined) out.content = String(f.content);
        if (Array.isArray(f.keys)) out.key = f.keys.map(String);
        if (f.enabled !== undefined) out.disabled = !f.enabled;
        if (f.constant !== undefined) out.constant = !!f.constant;
        if (f.selective !== undefined) out.selective = !!f.selective;
        if (f.order !== undefined && Number.isFinite(Number(f.order))) out.order_value = Number(f.order);
        if (f.preventRecursion !== undefined) out.prevent_recursion = !!f.preventRecursion;
        return out;
    };
    async function createEntry(userId, bookId, fields) {
        need(userId);
        const input = { ...toEntryFields(fields), extensions: { [NS]: { tag: fields.tag || '', dynamicState: fields.dynamicState || {}, description: fields.description || '' } } };
        const e = await call(() => api.world_books.entries.create(bookId, input, userId));
        return shapeEntry(e, bookId, '');
    }
    async function updateEntry(userId, bookId, entryId, fields) {
        need(userId);
        const input = toEntryFields(fields);
        let e = await call(() => api.world_books.entries.update(entryId, input, userId));
        // description lives in our namespace; setExtension keeps other extensions' keys (AGENTS 2: extensions are written through a namespace)
        if (fields.description !== undefined && typeof api.world_books.entries.setExtension === 'function') {
            const prev = ownExt(e);
            e = await call(() => api.world_books.entries.setExtension(entryId, NS, { ...prev, description: String(fields.description) }, userId)) || e;
        }
        return shapeEntry(e, bookId, '');
    }

    // ---- H/S: generation ----
    /** One model call. `maxTokens`/`temperature` are mapped to snake_case. Returns the text. */
    async function generate(userId, { connectionId, messages: msgs, maxTokens, temperature, signal, extraParameters = {} }) {
        need(userId);
        const parameters = { ...extraParameters };
        if (maxTokens != null) parameters.max_tokens = maxTokens;
        if (temperature != null) parameters.temperature = temperature;
        const res = await call(() => api.generate.quiet({ messages: msgs, ...(connectionId ? { connection_id: connectionId } : {}), parameters, signal, userId }));
        const text = typeof res === 'string' ? res : res?.content;
        return typeof text === 'string' ? text : '';
    }

    // ---- I: Lumiverse's own long-term memory (chat memories), read-only ----
    async function ltm(userId, chatId, topK = 6) {
        need(userId);
        const r = await call(() => api.chats.getMemories(chatId, { topK, userId }));
        return { chunks: (r?.chunks || []).map(c => ({ chunk: { text: c.content ?? c.text ?? '', title: c.title || '', status: 'active' }, score: c.score })), formatted: r?.formatted || '', enabled: r?.enabled !== false };
    }

    // ---- J: the memory library's ledger text ("기억 서재 참고") over the rpcPool, see docs/anon-2.3.58-parity.md ----
    // The Memory Library (identifier anon_memory_lv) answers `anon_memory_lv.rendered`; the request goes out on our own
    // `anon_community_lv.mem-req` (one value per extension, so calls are serialised). Shapes: its src/adapter/reference.js.
    const MEMORY_ID = 'anon_memory_lv', REQ_CHANNEL = 'mem-req';
    let memoryChain = Promise.resolve(), memorySeq = 0;
    const memoryError = (message, status) => Object.assign(new Error(message), status ? { status } : {});
    async function memoryOnce(userId, chatId) {
        const pool = api.rpcPool;
        if (!pool?.sync || !pool?.read) throw memoryError('기억 서재를 찾지 못했습니다.', 404);
        await rawChat(userId, chatId);
        const nonce = `${Date.now().toString(36)}-${++memorySeq}`;
        pool.sync(REQ_CHANNEL, { v: 1, nonce, userId, chatId }, { requires: [] });
        let out;
        try { out = await pool.read(`${MEMORY_ID}.rendered`); }
        catch (e) {
            const m = String(e?.message || e);
            // not registered = the Memory Library is not installed or not running: the original's "no memory module" (404)
            if (/not registered|not found/i.test(m)) throw memoryError('기억 서재를 찾지 못했습니다.', 404);
            throw memoryError(`기억 서재 응답 실패: ${m.split('\n')[0].slice(0, 160)}`);
        }
        if (!out || typeof out !== 'object' || out.v !== 1 || out.nonce !== nonce || out.chatId !== chatId || out.userId !== userId) throw memoryError('기억 서재 응답 형식을 읽지 못했어요.', 404);
        if (out.state === 'absent') throw memoryError('기억 서재가 꺼져 있습니다.', 404);
        return { enabled: out.enabled === true, rendered: typeof out.rendered === 'string' ? out.rendered : '' };
    }
    /** What GET memory-module/chats/:id gave the original: { enabled, rendered }. Throws status 404 when there is no memory library. */
    async function memory(userId, chatId) {
        need(userId);
        const run = memoryChain.then(() => memoryOnce(userId, chatId));
        memoryChain = run.catch(() => {});
        return run;
    }

    return { connections, chatsList, chat, rawChat, allMessages, messages, character, persona, characterName, lorebooks, lorebook, entries, createEntry, updateEntry, generate, ltm, memory, has, activePersonaId };
}

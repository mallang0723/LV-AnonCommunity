// anon_community_lv 1.0.5-lv.2-v1
// @bun
// src/common/store.js
var BROKEN_SUFFIX = ".broken-";
function wrapHostError(error) {
  const text = String(error?.message || error || "");
  const m = text.match(/PERMISSION_DENIED:\s*([a-z_]+)/i);
  if (m)
    return Object.assign(new Error(`\uAD8C\uD55C "${m[1]}"\uC744(\uB97C) \uD5C8\uC6A9\uD574 \uC8FC\uC138\uC694. (\uD655\uC7A5 \uC124\uC815 > \uAD8C\uD55C)`), { code: "permission", permission: m[1] });
  return error instanceof Error ? error : new Error(text);
}
function createStore(api, { debounceMs = 500, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), now = () => new Date } = {}) {
  const need = (userId) => {
    if (typeof userId !== "string" || !userId)
      throw new Error("userId required");
    return userId;
  };
  const id = (userId, key) => `${userId}\x00${key}`;
  const broken = new Map;
  const pending = new Map;
  const stamp = () => now().toISOString().replace(/[:.]/g, "-");
  async function readText(userId, key) {
    need(userId);
    const p = pending.get(id(userId, key));
    if (p)
      return typeof p.value === "string" ? p.value : JSON.stringify(p.value);
    if (!await api.userStorage.exists(key, userId))
      return null;
    return api.userStorage.read(key, userId);
  }
  async function markBroken(userId, key, error, { raw = null, reason = "broken", replaceable = false } = {}) {
    const k = id(userId, key);
    if (broken.has(k))
      return broken.get(k);
    let backup = null;
    if (raw !== null) {
      backup = `${key}${BROKEN_SUFFIX}${stamp()}`;
      try {
        await api.userStorage.write(backup, raw, userId);
      } catch {
        backup = null;
      }
    }
    const info = { key, backup, reason, error: String(error?.message || error).slice(0, 200), at: now().toISOString(), replaceable };
    broken.set(k, info);
    return info;
  }
  async function getJson(userId, key, fallback = null, { replaceable = false } = {}) {
    need(userId);
    const p = pending.get(id(userId, key));
    if (p)
      return structuredClone(p.value);
    let raw;
    try {
      if (!await api.userStorage.exists(key, userId)) {
        broken.delete(id(userId, key));
        return fallback;
      }
      raw = await api.userStorage.read(key, userId);
    } catch (error) {
      await markBroken(userId, key, error, { replaceable });
      return fallback;
    }
    try {
      const value = JSON.parse(raw);
      broken.delete(id(userId, key));
      return value;
    } catch (error) {
      await markBroken(userId, key, error, { raw, replaceable });
      return fallback;
    }
  }
  async function supported(userId, key, stored, version) {
    if (!stored)
      return null;
    if (stored.version === version)
      return stored;
    await markBroken(userId, key, Error(`\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 \uB370\uC774\uD130 \uBC84\uC804(${stored.version ?? "\uC5C6\uC74C"}, \uC774 \uD655\uC7A5\uC740 ${version})`), { raw: JSON.stringify(stored), reason: "version" });
    return null;
  }
  const blocked = (userId, key) => {
    const b = broken.get(id(userId, key));
    return b && !b.replaceable ? b : null;
  };
  function guard(userId, key) {
    const b = blocked(userId, key);
    if (b) {
      throw Object.assign(new Error(`\uAE30\uC5B5 \uD30C\uC77C(${key.split("/").pop()})\uC744 ${b.reason === "version" ? "\uC774 \uBC84\uC804\uC758 \uD655\uC7A5\uC774 \uBAA8\uB974\uB294 \uD615\uC2DD\uC774\uB77C" : "\uC190\uC0C1\uB418\uC5B4"} \uC77D\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uB36E\uC5B4\uC4F0\uC9C0 \uC54A\uB3C4\uB85D \uC800\uC7A5\uC744 \uBA48\uCDC4\uC2B5\uB2C8\uB2E4.${b.backup ? ` \uC6D0\uBCF8 \uBCF5\uC0AC\uBCF8: ${b.backup}.` : ""} \uD30C\uC77C\uC744 \uACE0\uCE58\uAC70\uB098 \uC9C0\uC6B4 \uB4A4 \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.`), { code: "broken", key });
    }
  }
  async function writeNow(userId, key, value) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    await api.userStorage.write(key, text, userId);
    broken.delete(id(userId, key));
  }
  function setJson(userId, key, value, { immediate = false } = {}) {
    need(userId);
    guard(userId, key);
    const k = id(userId, key);
    let p = pending.get(k);
    if (!p) {
      p = { value, timer: null, waiters: [] };
      pending.set(k, p);
    }
    p.value = value;
    const promise = new Promise((resolve, reject) => p.waiters.push({ resolve, reject }));
    if (p.timer) {
      clearTimer(p.timer);
      p.timer = null;
    }
    const run = async () => {
      pending.delete(k);
      p.timer = null;
      try {
        await writeNow(userId, key, p.value);
        for (const w of p.waiters)
          w.resolve(true);
      } catch (e) {
        for (const w of p.waiters)
          w.reject(wrapHostError(e));
      }
    };
    if (immediate || debounceMs <= 0)
      run();
    else
      p.timer = setTimer(run, debounceMs);
    p._run = run;
    return promise;
  }
  async function flush(userId = null) {
    const jobs = [];
    for (const [k, p] of [...pending]) {
      if (userId && !k.startsWith(`${userId}\x00`))
        continue;
      if (p.timer) {
        clearTimer(p.timer);
        p.timer = null;
      }
      jobs.push(p._run());
    }
    await Promise.allSettled(jobs);
  }
  async function remove(userId, key) {
    need(userId);
    const p = pending.get(id(userId, key));
    if (p?.timer)
      clearTimer(p.timer);
    pending.delete(id(userId, key));
    broken.delete(id(userId, key));
    try {
      if (await api.userStorage.exists(key, userId))
        await api.userStorage.delete(key, userId);
    } catch {}
  }
  const list = async (userId, prefix) => api.userStorage.list(prefix, need(userId));
  const writeText = (userId, key, text) => setJson(userId, key, String(text), { immediate: true });
  return {
    getJson,
    setJson,
    readText,
    writeText,
    remove,
    list,
    flush,
    supported,
    markBroken,
    blocked,
    guard,
    brokenList: (userId) => [...broken.entries()].filter(([k]) => k.startsWith(`${userId}\x00`)).map(([, v]) => v),
    hasPending: () => pending.size > 0
  };
}

// src/common/host-adapter.js
var PAGE = 200;
var iso = (t) => {
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0)
    return null;
  return new Date(n < 1000000000000 ? n * 1000 : n).toISOString();
};
function createHostAdapter(api, { log = () => {} } = {}) {
  const need = (userId) => {
    if (typeof userId !== "string" || !userId)
      throw new Error("userId required");
    return userId;
  };
  const call = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      throw wrapHostError(e);
    }
  };
  async function pages(userId, fetchPage) {
    const out = [];
    for (let offset = 0;; offset += PAGE) {
      const res = await call(() => fetchPage({ limit: PAGE, offset, userId }));
      const data = Array.isArray(res) ? res : res?.data || [];
      out.push(...data);
      if (Array.isArray(res) || data.length < PAGE || res.total != null && out.length >= res.total)
        break;
    }
    return out;
  }
  const has = (perm) => {
    try {
      return api.permissions?.has ? api.permissions.has(perm) : true;
    } catch {
      return true;
    }
  };
  async function connections(userId) {
    need(userId);
    const list = await call(() => api.connections.list(userId));
    return (list || []).map((c) => ({ id: c.id, name: c.name, provider: c.provider, model: c.model, isDefault: !!c.is_default }));
  }
  const shapeChat = (c, extra = {}) => {
    const meta = c.metadata && typeof c.metadata === "object" ? c.metadata : {};
    const ids = Array.isArray(meta.character_ids) && meta.character_ids.length ? meta.character_ids : c.character_id ? [c.character_id] : [];
    const summary = typeof meta.loom_summary === "string" && meta.loom_summary.trim() ? meta.loom_summary : "";
    const metadata = { ...meta, ...extra.activeLorebookIds ? { activeLorebookIds: extra.activeLorebookIds } : {} };
    if (summary)
      metadata.summaryEntries = [{ id: "loom_summary", title: "Loom \uC694\uC57D", content: summary, enabled: true }];
    return { id: c.id, name: c.name || "", mode: "roleplay", characterIds: ids, personaId: extra.personaId ?? null, metadata, createdAt: iso(c.created_at), updatedAt: iso(c.updated_at), lastMessageAt: iso(c.updated_at) };
  };
  async function chatsList(userId) {
    need(userId);
    return (await pages(userId, (o) => api.chats.list(o))).map((c) => shapeChat(c));
  }
  async function rawChat(userId, chatId) {
    need(userId);
    const c = await call(() => api.chats.get(chatId, userId));
    if (!c)
      throw Object.assign(new Error("\uCC44\uD305\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."), { status: 404 });
    return c;
  }
  async function connectedBookIds(userId, c, personaId) {
    const ids = new Set(Array.isArray(c.metadata?.chat_world_book_ids) ? c.metadata.chat_world_book_ids : []);
    const members = Array.isArray(c.metadata?.character_ids) && c.metadata.character_ids.length ? c.metadata.character_ids : c.character_id ? [c.character_id] : [];
    if (has("characters"))
      for (const id of members) {
        try {
          for (const b of (await api.characters.get(id, userId))?.world_book_ids || [])
            ids.add(b);
        } catch (e) {
          log("character books", e);
        }
      }
    if (personaId && has("personas")) {
      try {
        const b = (await api.personas.get(personaId, userId))?.attached_world_book_id;
        if (b)
          ids.add(b);
      } catch (e) {
        log("persona book", e);
      }
    }
    if (has("world_books")) {
      try {
        for (const b of await api.world_books.getGlobal(userId) || [])
          ids.add(b);
      } catch (e) {
        log("global books", e);
      }
    }
    return [...ids];
  }
  async function activePersonaId(userId) {
    if (!has("personas"))
      return null;
    try {
      return (await api.personas.getActive(userId))?.id || null;
    } catch {
      return null;
    }
  }
  async function chat(userId, chatId) {
    const c = await rawChat(userId, chatId);
    const personaId = await activePersonaId(userId);
    const activeLorebookIds = await connectedBookIds(userId, c, personaId);
    return shapeChat(c, { personaId, activeLorebookIds });
  }
  const shapeMessage = (m) => {
    const extra = m.extra && typeof m.extra === "object" ? m.extra : {};
    const content = typeof m.content === "string" ? m.content : "";
    return { id: m.id, number: (Number.isFinite(m.index_in_chat) ? m.index_in_chat : 0) + 1, role: m.role === "system" ? "system" : m.is_user ? "user" : m.role || "assistant", content, name: m.name || "", hidden: extra.hidden === true, personaId: extra.persona_id || null, extra, swipeId: m.swipe_id ?? 0, createdAt: iso(m.created_at || m.send_date) };
  };
  async function allMessages(userId, chatId) {
    need(userId);
    const rows = await call(() => api.chat.getMessages(chatId));
    return (rows || []).map(shapeMessage).sort((a, b) => a.number - b.number);
  }
  async function messages(userId, chatId, limit = 50) {
    const n = Math.max(1, Math.min(500, Number(limit) || 50));
    let tail = null;
    need(userId);
    await rawChat(userId, chatId);
    try {
      const rows = await api.chat.getMessages(chatId, { tail: n, light: true });
      if (Array.isArray(rows))
        tail = rows.map(shapeMessage).sort((a, b) => a.number - b.number);
    } catch (e) {
      if (/PERMISSION_DENIED/.test(String(e?.message || e)))
        throw wrapHostError(e);
      log("tail read refused, reading all", e);
    }
    const all = tail || await allMessages(userId, chatId);
    return all.slice(-n).map((m) => ({ id: m.id, role: m.role, content: m.content, name: m.name, characterName: m.role === "assistant" ? m.name : undefined, extra: { hiddenFromUser: false, hidden: m.hidden }, createdAt: m.createdAt, number: m.number }));
  }
  async function character(userId, id) {
    need(userId);
    const c = await call(() => api.characters.get(id, userId));
    if (!c)
      throw Object.assign(new Error("\uCE90\uB9AD\uD130\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."), { status: 404 });
    return c;
  }
  async function persona(userId, id) {
    need(userId);
    const p = await call(() => api.personas.get(id, userId));
    if (!p)
      throw Object.assign(new Error("\uD398\uB974\uC18C\uB098\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."), { status: 404 });
    return p;
  }
  async function characterName(userId, id) {
    try {
      return (await character(userId, id)).name || null;
    } catch {
      return null;
    }
  }
  const shapeBook = (b, connected = false) => ({ id: b.id, name: b.name, description: b.description || "", enabled: true, isGlobal: false, connected, createdAt: iso(b.created_at), updatedAt: iso(b.updated_at) });
  async function lorebooks(userId) {
    need(userId);
    return (await pages(userId, (o) => api.world_books.list(o))).map((b) => shapeBook(b));
  }
  async function lorebook(userId, id) {
    need(userId);
    const b = await call(() => api.world_books.get(id, userId));
    if (!b)
      throw Object.assign(new Error("\uB85C\uC5B4\uBD81\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."), { status: 404 });
    return shapeBook(b);
  }
  const NS = "anon_community_lv";
  const LEGACY_NS = "anon_memory_lv";
  const ownExt = (e) => e.extensions && typeof e.extensions === "object" ? e.extensions[NS] || e.extensions[LEGACY_NS] || {} : {};
  const shapeEntry = (e, bookId, bookName) => {
    const mine = ownExt(e);
    return { id: e.id, lorebookId: bookId, lorebookName: bookName, name: e.comment || "", content: e.content || "", description: mine.description || "", keys: e.key || [], secondaryKeys: e.keysecondary || [], enabled: !e.disabled, constant: !!e.constant, selective: !!e.selective, selectiveLogic: { 0: "and", 1: "not", 2: "not_all", 3: "and_all" }[e.selective_logic] || "and", order: e.order_value, useRegex: !!e.use_regex, caseSensitive: !!e.case_sensitive, tag: mine.tag || "", dynamicState: mine.dynamicState || {}, locked: false };
  };
  async function entries(userId, bookId) {
    need(userId);
    const list = await pages(userId, (o) => api.world_books.entries.list(bookId, o));
    return list.map((e) => shapeEntry(e, bookId, ""));
  }
  const toEntryFields = (f) => {
    const out = {};
    if (f.name !== undefined)
      out.comment = String(f.name);
    if (f.content !== undefined)
      out.content = String(f.content);
    if (Array.isArray(f.keys))
      out.key = f.keys.map(String);
    if (f.enabled !== undefined)
      out.disabled = !f.enabled;
    if (f.constant !== undefined)
      out.constant = !!f.constant;
    if (f.selective !== undefined)
      out.selective = !!f.selective;
    if (f.order !== undefined && Number.isFinite(Number(f.order)))
      out.order_value = Number(f.order);
    if (f.preventRecursion !== undefined)
      out.prevent_recursion = !!f.preventRecursion;
    return out;
  };
  async function createEntry(userId, bookId, fields) {
    need(userId);
    const input = { ...toEntryFields(fields), extensions: { [NS]: { tag: fields.tag || "", dynamicState: fields.dynamicState || {}, description: fields.description || "" } } };
    const e = await call(() => api.world_books.entries.create(bookId, input, userId));
    return shapeEntry(e, bookId, "");
  }
  async function updateEntry(userId, bookId, entryId, fields) {
    need(userId);
    const input = toEntryFields(fields);
    let e = await call(() => api.world_books.entries.update(entryId, input, userId));
    if (fields.description !== undefined && typeof api.world_books.entries.setExtension === "function") {
      const prev = ownExt(e);
      e = await call(() => api.world_books.entries.setExtension(entryId, NS, { ...prev, description: String(fields.description) }, userId)) || e;
    }
    return shapeEntry(e, bookId, "");
  }
  async function generate(userId, { connectionId, messages: msgs, maxTokens, temperature, signal, extraParameters = {} }) {
    need(userId);
    const parameters = { ...extraParameters };
    if (maxTokens != null)
      parameters.max_tokens = maxTokens;
    if (temperature != null)
      parameters.temperature = temperature;
    const res = await call(() => api.generate.quiet({ messages: msgs, ...connectionId ? { connection_id: connectionId } : {}, parameters, signal, userId }));
    const text = typeof res === "string" ? res : res?.content;
    return typeof text === "string" ? text : "";
  }
  async function ltm(userId, chatId, topK = 6) {
    need(userId);
    const r = await call(() => api.chats.getMemories(chatId, { topK, userId }));
    return { chunks: (r?.chunks || []).map((c) => ({ chunk: { text: c.content ?? c.text ?? "", title: c.title || "", status: "active" }, score: c.score })), formatted: r?.formatted || "", enabled: r?.enabled !== false };
  }
  const MEMORY_ID = "anon_memory_lv", REQ_CHANNEL = "mem-req";
  let memoryChain = Promise.resolve(), memorySeq = 0;
  const memoryError = (message, status) => Object.assign(new Error(message), status ? { status } : {});
  async function memoryOnce(userId, chatId) {
    const pool = api.rpcPool;
    if (!pool?.sync || !pool?.read)
      throw memoryError("\uAE30\uC5B5 \uC11C\uC7AC\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", 404);
    await rawChat(userId, chatId);
    const nonce = `${Date.now().toString(36)}-${++memorySeq}`;
    pool.sync(REQ_CHANNEL, { v: 1, nonce, userId, chatId }, { requires: [] });
    let out;
    try {
      out = await pool.read(`${MEMORY_ID}.rendered`);
    } catch (e) {
      const m = String(e?.message || e);
      if (/not registered|not found/i.test(m))
        throw memoryError("\uAE30\uC5B5 \uC11C\uC7AC\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", 404);
      throw memoryError(`\uAE30\uC5B5 \uC11C\uC7AC \uC751\uB2F5 \uC2E4\uD328: ${m.split(`
`)[0].slice(0, 160)}`);
    }
    if (!out || typeof out !== "object" || out.v !== 1 || out.nonce !== nonce || out.chatId !== chatId || out.userId !== userId)
      throw memoryError("\uAE30\uC5B5 \uC11C\uC7AC \uC751\uB2F5 \uD615\uC2DD\uC744 \uC77D\uC9C0 \uBABB\uD588\uC5B4\uC694.", 404);
    if (out.state === "absent")
      throw memoryError("\uAE30\uC5B5 \uC11C\uC7AC\uAC00 \uAEBC\uC838 \uC788\uC2B5\uB2C8\uB2E4.", 404);
    return { enabled: out.enabled === true, rendered: typeof out.rendered === "string" ? out.rendered : "" };
  }
  async function memory(userId, chatId) {
    need(userId);
    const run = memoryChain.then(() => memoryOnce(userId, chatId));
    memoryChain = run.catch(() => {});
    return run;
  }
  return { connections, chatsList, chat, rawChat, allMessages, messages, character, persona, characterName, lorebooks, lorebook, entries, createEntry, updateEntry, generate, ltm, memory, has, activePersonaId };
}

// src/common/router.js
function normalizePath(path) {
  const [pure, query = ""] = String(path || "").split("?");
  const clean = pure.replace(/^\/?api\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
  const q = {};
  for (const [k, v] of new URLSearchParams(query))
    q[k] = v;
  return { path: clean, query: q };
}
function createRouter() {
  const routes = [];
  const compile = (pattern) => pattern.split("/").filter(Boolean);
  function add(method, pattern, handler) {
    routes.push({ method: method.toUpperCase(), parts: compile(pattern), pattern, handler });
    return api;
  }
  function match(method, path) {
    const segs = path.split("/").filter(Boolean);
    let best = null;
    for (const r of routes) {
      if (r.method !== method || r.parts.length !== segs.length)
        continue;
      const params = {};
      let literal = 0, ok = true;
      r.parts.forEach((p, i) => {
        if (p.startsWith(":")) {
          try {
            params[p.slice(1)] = decodeURIComponent(segs[i]);
          } catch {
            ok = false;
          }
        } else if (p === segs[i])
          literal++;
        else
          ok = false;
      });
      if (ok && (!best || literal > best.literal))
        best = { route: r, params, literal };
    }
    return best;
  }
  async function handle({ method = "GET", path = "", body } = {}, userId) {
    if (typeof userId !== "string" || !userId)
      throw Object.assign(new Error("userId required"), { status: 401 });
    const norm = normalizePath(path);
    const m = match(String(method).toUpperCase(), norm.path);
    if (!m)
      throw Object.assign(new Error(`\uAE38\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4 (${method} ${norm.path})`), { status: 404 });
    return m.route.handler({ userId, params: m.params, query: norm.query, body: body ?? {}, path: norm.path });
  }
  function attach(spindle2) {
    return spindle2.onFrontendMessage(async (payload, userId, frontendSessionId) => {
      if (!payload || typeof payload.requestId !== "string" || payload.type !== "api")
        return;
      let reply;
      try {
        reply = { ok: true, data: await handle(payload, userId) };
      } catch (error) {
        reply = { ok: false, error: String(error?.message || error), ...error?.code ? { code: error.code } : {}, ...error?.status ? { status: error.status } : {} };
      }
      try {
        spindle2.sendToFrontend({ ...reply, requestId: payload.requestId }, userId, frontendSessionId ? { frontendSessionId } : undefined);
      } catch {}
    });
  }
  const api = { add, handle, attach, match, list: () => routes.map((r) => `${r.method} ${r.pattern}`) };
  return api;
}

// src/common/injector.js
function createInjector({ anon, settingsOf = async () => ({ moduleAnon: true }), log = () => {}, now = () => Date.now() }) {
  const text = (m) => typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || "").join("") : "";
  async function handler(messages, ctx) {
    const started = now();
    const untouched = () => messages;
    try {
      const userId = ctx?.userId, chatId = ctx?.chatId, type = ctx?.generationType;
      if (typeof userId !== "string" || !userId || typeof chatId !== "string" || !chatId)
        return untouched();
      const pinnedOnly = type === "regenerate" || type === "swipe" || type === "continue";
      if (type !== "normal" && !pinnedOnly)
        return untouched();
      if ((await settingsOf(userId)).moduleAnon === false)
        return untouched();
      if (!pinnedOnly && !ctx.isDryRun)
        await anon?.waitFresh?.(userId, chatId);
      const found = anon?.peek(userId, chatId);
      const material = pinnedOnly ? found?.pinnedText ? { text: found.pinnedText } : null : found;
      if (!material?.text || messages.some((m) => text(m).includes(material.text.slice(0, 200))))
        return untouched();
      const out = messages.map((m) => ({ ...m }));
      const at = historyStart(out);
      out.splice(at, 0, { role: "system", content: material.text });
      if (!ctx.isDryRun && !pinnedOnly)
        anon.markUsed(userId, chatId);
      log(`interceptor ${type} ${chatId}: ${now() - started} ms (\uAC8C\uC2DC\uD310 \uC18C\uC7AC)`);
      return { messages: out, breakdown: [{ messageIndex: at, name: "\uAC8C\uC2DC\uD310 \uC18C\uC7AC" }] };
    } catch (error) {
      log(`interceptor failed, prompt left as it was: ${error?.message || error}`);
      return untouched();
    }
  }
  function historyStart(list) {
    const i = list.findIndex((m) => m.__isChatHistory === true);
    if (i >= 0)
      return i;
    return Math.max(0, list.length - 1);
  }
  return { handler };
}

// src/common/hide-blocks.js
var DEFAULT_KEEP = ["meanwhile", "diary", "diaries"];
var cleanList = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim().toLowerCase().replace(/^<|>$/g, "")).filter((x) => /^[a-z][\w.-]*$/.test(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 40);
function tagsOf(raw) {
  return { extra: cleanList(raw?.extra), keep: raw && Array.isArray(raw.keep) ? cleanList(raw.keep) : DEFAULT_KEEP.slice() };
}
var OPEN = /<([A-Za-z][\w.-]*)(:[^\s<>/]+)?((?:\s[^<>]*)?)>/g;
var atBlockStart = (text, i) => {
  let j = i - 1;
  while (j >= 0 && (text[j] === " " || text[j] === "\t"))
    j--;
  return j < 0 || text[j] === `
` || text[j] === "\r" || j === i - 1 && text[j] === ">";
};
var escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function closeOf(text, full, from) {
  const re = new RegExp(`<(/?)${escRe(full)}(?=[\\s>/])[^<>]*>|</${escRe(full)}\\s*>`, "gi");
  re.lastIndex = from;
  let depth = 1, m;
  while (m = re.exec(text)) {
    if (m[0].startsWith("</")) {
      if (--depth === 0)
        return re.lastIndex;
    } else if (!m[0].endsWith("/>"))
      depth++;
  }
  return -1;
}
function stripHiddenBlocks(text, opts = {}) {
  if (typeof text !== "string" || !text.includes("<"))
    return text;
  const { extra, keep } = tagsOf(opts);
  let out = "", pos = 0, changed = false;
  const re = new RegExp(OPEN.source, "g");
  let m;
  while (m = re.exec(text)) {
    const base = m[1].toLowerCase();
    const wi = /(?:^|\s)wi-exclude(?=[\s=/]|$)/i.test(m[3] || "");
    const hit = wi && !keep.includes(base) || extra.includes(base) || base === "style";
    if (!hit || m[0].endsWith("/>") || !atBlockStart(text, m.index))
      continue;
    const end = closeOf(text, m[1] + (m[2] || ""), re.lastIndex);
    if (end < 0)
      continue;
    out += text.slice(pos, m.index);
    pos = end;
    re.lastIndex = end;
    changed = true;
  }
  if (!changed)
    return text;
  return (out + text.slice(pos)).replace(/(?:[ \t]*\r?\n){3,}/g, `

`).trim();
}
function promptText(raw, opts) {
  const stripped = stripHiddenBlocks(raw, opts);
  return stripped === raw || !String(stripped).trim() ? null : stripped;
}

// src/common/host-routes.js
function registerHostRoutes(router, host, { log = () => {}, hideOptions = null } = {}) {
  router.add("GET", "connections", ({ userId }) => host.connections(userId));
  router.add("GET", "chats", ({ userId }) => host.chatsList(userId));
  router.add("GET", "chats/:id", ({ userId, params }) => host.chat(userId, params.id));
  router.add("GET", "chats/:id/messages", async ({ userId, params, query }) => {
    const rows = await host.messages(userId, params.id, Number(query.limit) || 50);
    const opts = hideOptions ? await hideOptions(userId) : null;
    if (!opts || !Array.isArray(rows))
      return rows;
    return rows.map((m) => {
      const t = promptText(m.content, opts);
      return t === null ? m : { ...m, promptContent: t };
    });
  });
  router.add("GET", "characters/:id", ({ userId, params }) => host.character(userId, params.id));
  router.add("GET", "characters/personas/:id", ({ userId, params }) => host.persona(userId, params.id));
  router.add("GET", "lorebooks", ({ userId }) => host.lorebooks(userId));
  router.add("GET", "lorebooks/:id", ({ userId, params }) => host.lorebook(userId, params.id));
  router.add("GET", "lorebooks/:id/entries", async ({ userId, params }) => {
    const [book, list] = await Promise.all([host.lorebook(userId, params.id).catch(() => null), host.entries(userId, params.id)]);
    return list.map((e) => ({ ...e, lorebookName: book?.name || "" }));
  });
  router.add("POST", "lorebooks/:id/entries", ({ userId, params, body }) => host.createEntry(userId, params.id, body || {}));
  router.add("PATCH", "lorebooks/:id/entries/:entryId", ({ userId, params, body }) => host.updateEntry(userId, params.id, params.entryId, body || {}));
  const runs = new Map;
  router.add("POST", "generate/raw", async ({ userId, body }) => {
    const runId = String(body?.runId || "");
    const controller = new AbortController;
    if (runId)
      runs.set(runId, controller);
    try {
      const content = await host.generate(userId, { connectionId: body?.connectionId, messages: body?.messages || [], maxTokens: body?.parameters?.maxTokens, temperature: body?.parameters?.temperature, signal: controller.signal });
      if (controller.signal.aborted)
        return { aborted: true, content: "" };
      return { content };
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError")
        return { aborted: true, content: "" };
      throw error;
    } finally {
      if (runId)
        runs.delete(runId);
    }
  });
  router.add("POST", "generate/raw/abort", ({ body }) => {
    const c = runs.get(String(body?.runId || ""));
    if (c) {
      c.abort();
      return { aborted: true };
    }
    return { aborted: false };
  });
  router.add("GET", "memory-module/chats/:id", ({ userId, params }) => host.memory(userId, params.id));
  router.add("POST", "long-term-memory/search", ({ userId, body }) => host.ltm(userId, String(body?.scope?.chatId || ""), Math.min(6, Number(body?.maxChunks) || 6)));
  return { runs };
}

// src/anon/backend.js
function createAnonBackend({ log = () => {}, store = null, notify = () => {}, now = () => Date.now(), freshWaitMs = 6000, freshTtlMs = 15000 } = {}) {
  const pending = new Map;
  const key = (userId, chatId) => `${userId}\x00${chatId}`;
  const need = (userId, chatId) => {
    if (!userId)
      throw new Error("userId required");
    if (typeof chatId !== "string" || !chatId)
      throw new Error("chatId required");
  };
  const clip = (v) => String(v || "").trim().slice(0, 60000);
  const waiting = new Map;
  const live = new Map;
  function sent(userId, chatId, messageId, text) {
    need(userId, chatId);
    if (!messageId)
      return false;
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    waiting.set(key(userId, chatId), { id: String(messageId), at: now(), promise, resolve });
    try {
      notify(userId, { event: "user-message", chatId, messageId: String(messageId), text: String(text || "").slice(0, 1e5) });
    } catch {}
    return true;
  }
  async function waitFresh(userId, chatId) {
    const k = key(userId, chatId), w = waiting.get(k);
    if (!w)
      return "none";
    if (now() - w.at > freshTtlMs || live.get(k) !== true) {
      waiting.delete(k);
      return "none";
    }
    let timer;
    const timeout = new Promise((r) => {
      timer = setTimeout(() => r("timeout"), freshWaitMs);
    });
    const outcome = await Promise.race([w.promise.then(() => "fresh"), timeout]);
    clearTimeout(timer);
    if (waiting.get(k) === w)
      waiting.delete(k);
    if (outcome === "timeout") {
      live.set(k, false);
      const m = pending.get(k);
      if (m) {
        m.auto = "";
        m.ids = [];
        if (!m.pinned)
          pending.delete(k);
      }
    }
    return outcome;
  }
  function set(userId, chatId, { pinned = "", auto = "", text = "", ids = [], forMessage = "" } = {}) {
    need(userId, chatId);
    const p = clip(pinned), a = clip(auto || text);
    const k = key(userId, chatId);
    live.set(k, true);
    try {
      if (!p && !a) {
        pending.delete(k);
        return { pending: false };
      }
      pending.set(k, { pinned: p, auto: a, ids: Array.isArray(ids) ? ids.map(String).slice(0, 200) : [], at: Date.now(), used: false });
      return { pending: true, chars: (p + a).length };
    } finally {
      const w = waiting.get(k);
      if (w && forMessage && String(forMessage) === w.id)
        w.resolve();
    }
  }
  function peek(userId, chatId) {
    const m = pending.get(key(userId, chatId));
    if (!m)
      return null;
    return { text: [m.pinned, m.auto].filter(Boolean).join(`

`), ids: m.ids, used: m.used, pinned: !!m.pinned, pinnedText: m.pinned };
  }
  const markUsed = (userId, chatId) => {
    const m = pending.get(key(userId, chatId));
    if (m)
      m.used = true;
  };
  function afterReply(userId, chatId, { error } = {}) {
    const m = pending.get(key(userId, chatId));
    if (!m?.used)
      return false;
    if (error) {
      m.used = false;
      return false;
    }
    const ids = m.ids;
    m.auto = "";
    m.ids = [];
    m.used = false;
    if (!m.pinned)
      pending.delete(key(userId, chatId));
    log(`board material used for ${chatId}`);
    try {
      notify(userId, { event: "rp-material-used", chatId, ids });
    } catch {}
    return true;
  }
  const clear = (userId, chatId) => pending.delete(key(userId, chatId));
  const KEYS = { anonymousCommunityV2: "anon/state.json", anonymousCommunityV1: "anon/state.v1.json" };
  async function storageGet(userId) {
    if (!store)
      throw new Error("store missing");
    const out = {};
    for (const [name, file] of Object.entries(KEYS)) {
      const v = await store.getJson(userId, file, undefined);
      if (v !== undefined && v !== null)
        out[name] = v;
    }
    return out;
  }
  async function storagePatch(userId, patch) {
    if (!store)
      throw new Error("store missing");
    if (!patch || typeof patch !== "object" || Array.isArray(patch))
      throw new Error("patch must be an object");
    for (const [name, value] of Object.entries(patch)) {
      const file = KEYS[name];
      if (!file)
        throw new Error(`unknown storage key ${name}`);
      await store.setJson(userId, file, value, { immediate: true });
    }
    return { ok: true };
  }
  function registerRoutes(router) {
    router.add("POST", "anon/rp-material", ({ userId, body }) => set(userId, String(body?.chatId || ""), body));
    router.add("GET", "anon/rp-material/:chatId", ({ userId, params }) => {
      const m = peek(userId, params.chatId);
      return { pending: !!m, chars: m?.text.length || 0, ids: m?.ids || [], used: !!m?.used };
    });
    router.add("GET", "anon/storage", ({ userId }) => storageGet(userId));
    router.add("POST", "anon/storage", ({ userId, body }) => storagePatch(userId, body?.patch));
  }
  return { set, sent, waitFresh, peek, markUsed, afterReply, clear, registerRoutes, storageGet, storagePatch, size: () => pending.size };
}

// src/backend.js
var PERMISSIONS = ["generation", "chats", "chat_mutation", "characters", "personas", "world_books", "interceptor", "ui_panels"];
var COMMANDS = [
  { id: "open-community", label: "\uC775\uBA85 \uCEE4\uBBA4\uB2C8\uD2F0 \uC5F4\uAE30", description: "\uC774 \uBC29\uC758 \uC775\uBA85 \uAC8C\uC2DC\uD310\uC744 \uC5FD\uB2C8\uB2E4", keywords: ["\uC775\uBA85", "\uCEE4\uBBA4\uB2C8\uD2F0", "\uAC8C\uC2DC\uD310", "anon", "community"], scope: "global" }
];
var SETTINGS_FILE = "settings.json";
function start(api, options = {}) {
  const log = (m) => {
    try {
      api.log?.info?.(`[anon-community] ${m}`);
    } catch {}
  };
  const store = createStore(api, options.store);
  const host = createHostAdapter(api, { log });
  const router = createRouter();
  const anon = createAnonBackend({ log, store, notify: (userId, msg) => api.sendToFrontend(msg, userId), ...options.anon || {} });
  const disposers = [];
  const settingsOf = async (userId) => {
    const s = await store.getJson(userId, SETTINGS_FILE, {});
    const t = tagsOf({ extra: s?.hideExtra, keep: Array.isArray(s?.hideKeep) || typeof s?.hideKeep === "string" ? s.hideKeep : undefined });
    return { moduleAnon: s?.moduleAnon !== false, showLauncher: s?.showLauncher !== false, hideBlocks: s?.hideBlocks !== false, hideExtra: t.extra, hideKeep: t.keep };
  };
  registerHostRoutes(router, host, { log, hideOptions: async (userId) => {
    const s = await settingsOf(userId);
    return s.hideBlocks ? { extra: s.hideExtra, keep: s.hideKeep } : null;
  } });
  anon.registerRoutes(router);
  router.add("GET", "ext/info", async ({ userId }) => ({ permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, api.permissions?.has ? api.permissions.has(p) : true])), userId: !!userId }));
  router.add("POST", "ext/settings", async ({ userId, body }) => {
    const next = await settingsOf(userId);
    if (body && "moduleAnon" in body)
      next.moduleAnon = body.moduleAnon !== false;
    if (body && "showLauncher" in body)
      next.showLauncher = body.showLauncher !== false;
    if (body && "hideBlocks" in body)
      next.hideBlocks = body.hideBlocks !== false;
    if (body && "hideExtra" in body)
      next.hideExtra = cleanList(body.hideExtra);
    if (body && "hideKeep" in body)
      next.hideKeep = cleanList(body.hideKeep);
    await store.setJson(userId, SETTINGS_FILE, next, { immediate: true });
    return { settings: { ...next } };
  });
  router.add("GET", "ext/settings", async ({ userId }) => settingsOf(userId));
  disposers.push(router.attach(api));
  const injector = createInjector({ anon, settingsOf, log });
  let offInterceptor = null, offEnded = null, offPerm = null, offCommands = null;
  function wire() {
    if (!offInterceptor && (!api.permissions?.has || api.permissions.has("interceptor"))) {
      try {
        offInterceptor = api.registerInterceptor(injector.handler, 100);
      } catch (e) {
        log(`registerInterceptor: ${e?.message || e}`);
      }
    }
    if (!offEnded && (!api.permissions?.has || api.permissions.has("generation"))) {
      offEnded = api.on("GENERATION_ENDED", (payload, userId) => {
        try {
          if (!payload || typeof payload.chatId !== "string" || !userId)
            return;
          if (!payload.generationType || payload.generationType === "normal")
            anon.afterReply(userId, payload.chatId, { error: payload.error });
        } catch (e) {
          log(`GENERATION_ENDED: ${e?.message || e}`);
        }
      });
    }
  }
  let offSent = null;
  try {
    offSent = api.on("MESSAGE_SENT", (payload, userId) => {
      try {
        const m = payload?.message;
        if (!userId || typeof payload?.chatId !== "string" || !m || m.is_user !== true || payload.inserted)
          return;
        anon.sent(userId, payload.chatId, m.id, typeof m.content === "string" ? m.content : "");
      } catch (e) {
        log(`MESSAGE_SENT: ${e?.message || e}`);
      }
    });
  } catch (e) {
    log(`MESSAGE_SENT: ${e?.message || e}`);
  }
  wire();
  try {
    offPerm = api.permissions?.onChanged?.(() => wire());
  } catch {}
  try {
    api.commands.register(COMMANDS);
    offCommands = api.commands.onInvoked((id, context) => {
      try {
        api.sendToFrontend({ event: "command", id, chatId: context?.chatId || null });
      } catch (e) {
        log(`command ${id}: ${e?.message || e}`);
      }
    });
  } catch (e) {
    log(`commands: ${e?.message || e}`);
  }
  return async () => {
    for (const d of [offInterceptor, offEnded, offSent, offPerm, offCommands, ...disposers]) {
      try {
        d?.();
      } catch {}
    }
    try {
      await store.flush();
    } catch {}
  };
}
if (typeof spindle !== "undefined")
  start(spindle);
export {
  start
};

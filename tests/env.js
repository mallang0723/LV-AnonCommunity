// Test environment: fake Spindle host + store + adapter, all in memory.
import { fake } from './fake.js';
import { createStore } from '../src/common/store.js';
import { createHostAdapter } from '../src/common/host-adapter.js';

export const U = 'u1';
export function makeEnv({ fakeOpts = {}, debounceMs = 0 } = {}) {
    const f = fake(fakeOpts);
    const logs = [];
    const log = m => logs.push(String(m));
    const store = createStore(f.api, { debounceMs });
    const host = createHostAdapter(f.api, { log });
    return { f, store, host, logs, U };
}

/** A short RP to read: numbered sentences between a user and a character. */
export function story(f, chatId = 'chat-a', n = 7) {
    const rows = [];
    for (let i = 0; i < n; i++) {
        const user = i % 2 === 0;
        rows.push({ role: user ? 'user' : 'assistant', name: user ? '서아' : '하루', content: user ? `서아가 하루에게 말을 걸었다. ${i}번째 이야기.` : `하루가 대답했다. 그래, 그렇게 하자. ${i}번째 대답.` });
    }
    return f.addMessages(chatId, rows);
}

export async function waitUntil(fn, ms = 2000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 2)); }
    throw new Error('waitUntil timed out');
}

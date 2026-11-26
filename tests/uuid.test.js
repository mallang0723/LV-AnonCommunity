import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { newId } from '../src/shim/uuid.js';
import { createLink } from '../src/shim/marinara.js';
import { patchAnon } from '../src/anon/patch.mjs';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function withCrypto(value, fn) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
    try { return fn(); }
    finally {
        if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
        else delete globalThis.crypto;
    }
}

test('1.3.0 host UUID API wins without browser crypto and retains its receiver', () => {
    const uuid = { v4() { assert.equal(this, uuid); return 'host-id'; } };
    withCrypto(undefined, () => assert.equal(newId({ uuid }), 'host-id'));
});

test('1.2.5 HTTP/LAN fallback uses only getRandomValues and sets RFC4122 version/variant bits', () => {
    const crypto = {
        get randomUUID() { throw Error('blocked capability accessed'); },
        getRandomValues(bytes) {
            assert.equal(this, crypto);
            assert.ok(bytes instanceof Uint8Array);
            assert.equal(bytes.length, 16);
            return bytes.fill(255);
        },
    };
    withCrypto(crypto, () => {
        for (const ctx of [undefined, {}, { uuid: {} }, { uuid: { v4: null } }]) {
            assert.equal(newId(ctx), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
        }
    });
    withCrypto({ getRandomValues: bytes => webcrypto.getRandomValues(bytes) }, () => {
        const ids = Array.from({ length: 1000 }, () => newId({}));
        assert.equal(new Set(ids).size, ids.length);
        for (const id of ids) assert.match(id, V4);
    });
});

test('RPC request IDs use the supplied host context', async () => {
    let receive;
    let sequence = 0;
    const ctx = {
        uuid: { v4: () => `host-${++sequence}` },
        onBackendMessage(fn) { receive = fn; return () => {}; },
        sendToBackend(frame) {
            assert.equal(frame.requestId, `host-${sequence}:123`);
            receive({ requestId: frame.requestId, ok: true });
        },
    };
    const link = createLink(ctx, { now: () => 123 });
    try {
        await Promise.all([link.request('GET', 'one'), link.request('GET', 'two')]);
        assert.equal(sequence, 2);
    } finally { link.dispose(); }
});

test('patched original IDs preserve prefixes and delegate to the captured host helper', () => {
    const original = readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8');
    const source = patchAnon(original, { vm: true }).replace(/\}\)\(\);\s*$/, 'globalThis.makeId = uid;})();');
    let calls = 0;
    const ctx = { uuid: { v4: () => `host-${++calls}` } };
    const box = {
        console, AbortController,
        document: { readyState: 'loading', addEventListener() {} },
        window: { setTimeout, clearTimeout },
        marinara: { onCleanup() {} },
        LV: { newId: () => newId(ctx) },
    };
    vm.runInNewContext(source, box);
    assert.equal(box.makeId(), 'x-host-1');
    assert.equal(box.makeId('post'), 'post-host-2');
    assert.equal(box.makeId('comment'), 'comment-host-3');
});

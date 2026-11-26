// Check shipped frontend capabilities, including guarded access blocked by Lumiverse 1.3.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const file = new URL('../dist/frontend.js', import.meta.url);
const src = existsSync(file) ? readFileSync(file, 'utf8') : '';

test('dist/frontend.js exists, carries the anon screen with the original 기억 서재 참고 (the library itself is a separate extension)', () => {
    assert.ok(src.length > 200_000, `dist/frontend.js is ${src.length} bytes (run npm run build)`);
    assert.ok(src.includes('mountAnon'));
    // restored in 1.0.2-lv.1: the original's reference (chip, switch, read, three prompt spots) is in the bundle ...
    for (const re of [/memoryRead/, /readMemoryReferences/, /memoryStatusHtml/, /기억 서재 참고/, /memory-module\/chats\//, /\[현재 RP의 장기 기억/]) assert.ok(re.test(src), `frontend bundle lost ${re}`);
    assert.equal([...src.matchAll(/readMemoryReferences\(chatId,/g)].length >= 3, true, 'three prompt call sites');
    // ... but nothing of the library itself: its screens, macro and extension id stay in the other extension
    for (const re of [/mountMemory/, /anon-memory/, /anon_memory/, /memory_ledger/, /memory-module-library/]) assert.ok(!re.test(src), `frontend bundle has the library itself: ${re}`);
});

// Receiver-independent checks also catch aliases, including aliases of browser globals.
// Comments are intentionally scanned, as in the host. This conservative check also
// rejects examples inside strings; the shipped frontend needs none of these forms.
const blockedUUID = /(?:\?\.|\.)\s*randomUUID\b|(?:\?\.)?\s*\[\s*["'`]randomUUID["'`]\s*\]|\{[^}]*\brandomUUID\b[^}]*\}\s*=/;

test('all dist/frontend*.js bundles reject direct UUID access, even guarded or aliased', () => {
    const dir = new URL('../dist/', import.meta.url);
    const files = readdirSync(dir).filter(name => /^frontend.*\.js$/.test(name));
    assert.ok(files.length > 0, 'run npm run build');
    for (const name of files) assert.doesNotMatch(readFileSync(new URL(name, dir), 'utf8'), blockedUUID, name);
});

test('bundle UUID regression check catches host-blocked syntax', () => {
    for (const source of [
        'crypto.randomUUID()', 'globalThis.crypto?.randomUUID?.()',
        'window.crypto["randomUUID"]()', "self.crypto?.['randomUUID']()",
        'const c = crypto; typeof c.randomUUID === "function"',
        'const w = window, c = w.crypto; c.randomUUID()',
        'const {randomUUID: id} = crypto', 'const { randomUUID } = c',
        'const { "randomUUID": id } = crypto', '// crypto.randomUUID()',
    ]) assert.match(source, blockedUUID, source);
    for (const source of ['ctx.uuid.v4()', 'globalThis.crypto.getRandomValues(bytes)']) assert.doesNotMatch(source, blockedUUID);
});

test('release version agrees across manifests, README and rebuilt bundles', () => {
    const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const version = JSON.parse(read('package.json')).version;
    assert.equal(version, '1.0.5-lv.2-v1');
    assert.equal(JSON.parse(read('spindle.json')).version, version);
    for (const file of ['README.md', 'dist/frontend.js', 'dist/backend.js']) assert.ok(read(file).includes(version), file);
});

test('no crypto.subtle, navigator.clipboard, navigator.share, execCommand copy in the shipped frontend', () => {
    for (const re of [/crypto\.subtle/, /navigator\.clipboard/, /navigator\.share/, /execCommand\(/, /showSaveFilePicker/]) assert.ok(!re.test(src), String(re));
});

test('no fetch to the network from the shipped screens except through the shim (no bare /api/ URL strings)', () => {
    // the originals' strings "api/..." paths are request paths for the shim; a literal fetch(`/api/` must not remain
    assert.ok(!/\bfetch\(\s*[`"']\/api\//.test(src));
    assert.ok(!/window\.fetch\s*=/.test(src), 'the original window.fetch hook is gone');
});

test('the generated screens carry the override sheets after the originals', () => {
    assert.ok(src.includes('LV.css') || src.includes('${LV.css}') || /\+\s*LV\.css/.test(src));
    assert.ok(src.includes('max(15px,1em)'), 'override sheet is in the bundle');
});

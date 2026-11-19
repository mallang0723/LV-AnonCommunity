// The original floating "커뮤니티" launcher (draggable, position kept in localStorage `marinara.anonCommunity.launcherPos.v1`) is back:
// original markup/CSS/code untouched, only the host entry (LV.mountHost) differs. Works on http (non-secure) origins: nothing here needs a secure context.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { patchAnon } from '../src/anon/patch.mjs';

const orig = readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8');

test('launcher: the patched screen still carries the original launcher button, CSS, drag code and position key (no removal anchor)', () => {
    for (const vmForm of [false, true]) {
        const s = patchAnon(orig, { vm: vmForm });
        assert.ok(s.includes('<button type="button" class="launcher" data-act="toggle-app" aria-label="익명 커뮤니티 열기" title="끌어서 옮길 수 있어요"><b>커뮤니티</b></button>'));
        assert.ok(s.includes('"marinara.anonCommunity.launcherPos.v1"'));
        for (const name of ['onLauncherDown', 'onLauncherMove', 'onLauncherUp', 'placeLauncher']) assert.ok(s.includes(`function ${name}`), name);
        assert.ok(s.includes('.launcher{position:fixed;z-index:2147483600'));
    }
});

test('launcher: drag moves it, the position is remembered (and clamped on a phone-width window), reset puts it back', () => {
    const store = new Map();
    const style = new Map();
    const el = {
        offsetWidth: 96, offsetHeight: 40, classList: { add() {}, remove() {}, toggle() {} },
        style: { setProperty: (k, v) => style.set(k, v), removeProperty: k => style.delete(k) },
        getBoundingClientRect: () => ({ right: 360 - 18, bottom: 640 - 76 }),
        setPointerCapture() {}, releasePointerCapture() {},
        closest() { return el; },
    };
    class FakeElement {}
    Object.setPrototypeOf(el, FakeElement.prototype);
    const root = { contains: () => true, querySelector: s => (s === '.launcher' ? el : null) };
    const win = { setTimeout, clearTimeout, innerWidth: 360, innerHeight: 640, location: { href: 'http://192.168.0.5:7860/', origin: 'http://192.168.0.5:7860' } };
    const box = {
        console, AbortController, Element: FakeElement,
        document: { readyState: 'loading', addEventListener() {}, getElementById: () => ({ shadowRoot: root }) },
        window: win, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
        marinara: { onCleanup() {}, storage: { patch: async () => ({ ok: true }) } },
    };
    vm.createContext(box);
    const src = patchAnon(orig, { vm: true }).replace(/\}\)\(\);\s*$/, 'globalThis.t={onLauncherDown,onLauncherMove,onLauncherUp,placeLauncher,writePos,readPos};})();');
    vm.runInContext(src, box);
    const t = box.t;
    const KEY = 'marinara.anonCommunity.launcherPos.v1';
    t.onLauncherDown({ target: el, button: 0, pointerId: 1, clientX: 300, clientY: 560 });
    t.onLauncherMove({ pointerId: 1, clientX: 200, clientY: 460, preventDefault() {} });
    assert.equal(style.get('right'), '118px'); assert.equal(style.get('bottom'), '176px');
    t.onLauncherUp({ pointerId: 1 });
    assert.deepEqual(JSON.parse(store.get(KEY)), { right: 118, bottom: 176 });
    // a tiny move is a tap, not a drag: nothing saved
    store.clear();
    t.onLauncherDown({ target: el, button: 0, pointerId: 2, clientX: 300, clientY: 560 });
    t.onLauncherMove({ pointerId: 2, clientX: 302, clientY: 561, preventDefault() {} });
    t.onLauncherUp({ pointerId: 2 });
    assert.equal(store.has(KEY), false);
    // a remembered spot outside a narrower window is pulled back inside
    store.set(KEY, JSON.stringify({ right: 900, bottom: 900 }));
    t.placeLauncher();
    assert.equal(style.get('right'), `${360 - 96 - 4}px`); assert.equal(style.get('bottom'), `${640 - 40 - 4}px`);
    // storage blocked (private window): no throw, no position
    box.localStorage.getItem = () => { throw new Error('blocked'); };
    assert.doesNotThrow(() => t.placeLauncher());
});

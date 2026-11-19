// 1.0.4-lv.1: our own switch "떠 있는 커뮤니티 버튼 표시" (default ON). The original screen and its launcher are not touched: OFF puts
// data-lv-launcher="off" on the screen's host element and our override sheet hides `.launcher`. Real-browser check: see CHANGELOG / QA notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { patchAnon } from '../src/anon/patch.mjs';
import { createLauncherSwitch, LAUNCHER_ATTR } from '../src/launcher-switch.js';
import { createShell } from '../src/shell.js';
import { ANON_OVERRIDES } from '../src/style.js';
import { waitUntil } from './env.js';

const orig = readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex');
const fakeHost = () => { const a = new Map(); return { attrs: a, setAttribute: (k, v) => a.set(k, String(v)), removeAttribute: k => a.delete(k), hasAttribute: k => a.has(k) }; };

// ---- a tiny DOM, enough for the shell's drawer card ----
function fakeDoc() {
    const mk = tag => {
        const n = { nodeType: 1, tag, children: [], attrs: {}, listeners: {}, textContent: '', checked: false, className: '' };
        n.append = (...k) => { n.children.push(...k); };
        n.replaceChildren = (...k) => { n.children = k; };
        n.setAttribute = (k, v) => { n.attrs[k] = v; };
        n.addEventListener = (e, f) => { (n.listeners[e] ||= []).push(f); };
        return n;
    };
    return { createElement: mk, createTextNode: t => ({ nodeType: 3, text: String(t) }), body: mk('body') };
}
const walk = (n, f) => { f(n); for (const c of n.children || []) if (c && typeof c === 'object') walk(c, f); };
const find = (root, pred) => { let r = null; walk(root, n => { if (!r && pred(n)) r = n; }); return r; };
const labelText = n => { let t = ''; walk(n, c => { if (c.textContent) t += c.textContent; }); return t; };

function shellEnv({ saved } = {}) {
    const doc = fakeDoc();
    const tab = { root: doc.createElement('div'), onActivate: () => () => {}, destroy() {} };
    const actions = [];
    const events = new Set();
    const ctx = { ui: { registerDrawerTab: () => tab, registerInputBarAction: () => { const a = { onClick: fn => { a.click = fn; return () => {}; }, destroy() {} }; actions.push(a); return a; }, showToast() {} } };
    let stored = { moduleAnon: true, showLauncher: true, ...(saved || {}) };
    const posts = [];
    const link = {
        call: async (method, path, body) => {
            if (path === 'ext/info') return { permissions: {} };
            if (path === 'ext/settings' && method === 'POST') { posts.push(body); stored = { ...stored, ...body }; return { settings: stored }; }
            if (path === 'ext/settings') return { ...stored };
            return {};
        },
        onEvent: fn => { events.add(fn); return () => events.delete(fn); },
    };
    const visibility = [];
    let opened = 0;
    const launcher = createLauncherSwitch();
    const host = fakeHost();
    launcher.track(host);
    const shell = createShell(ctx, { link, getChatId: () => 'chat-a', openAnon: () => { opened++; }, setLauncherVisible: v => { visibility.push(v); launcher.set(v); }, doc });
    return { doc, tab, actions, events, posts, visibility, host, launcher, shell, get opened() { return opened; }, get stored() { return stored; } };
}
const ready = env => waitUntil(() => env.visibility.length > 0 && find(env.tab.root, n => n.tag === 'label' && labelText(n).includes('떠 있는 커뮤니티 버튼 표시')));
const switchInput = env => {
    const row = find(env.tab.root, n => n.tag === 'label' && labelText(n).includes('떠 있는 커뮤니티 버튼 표시'));
    assert.ok(row, 'the switch row exists in our drawer card');
    return find(row, n => n.tag === 'input');
};
const toggle = async (env, v) => { const c = switchInput(env); c.checked = v; for (const f of c.listeners.change) f(); await waitUntil(() => env.posts.length > 0 && env.stored.showLauncher === v); };

test('default ON: the screen is exactly what it was (patch output and original unchanged, no attribute on the host, switch shows checked)', async () => {
    // the generated screen does not depend on the switch: no new anchor, same output
    const out = patchAnon(orig);
    assert.equal(sha(orig), 'ca476fe4e61a42a3848fea3e1579133631256667c77cc28307b166d83a06d517');
    assert.ok(out.includes('<button type="button" class="launcher" data-act="toggle-app"'));
    assert.ok(!out.includes('data-lv-launcher') && !out.includes('showLauncher'), 'no anchor patch for this feature');
    const env = shellEnv();
    await ready(env);
    assert.equal(env.host.hasAttribute(LAUNCHER_ATTR), false);
    assert.equal(switchInput(env).checked, true);
    assert.deepEqual(env.posts, []);
});

test('OFF: the host carries the off flag and the override sheet hides only .launcher; drawer button, Extras and Ctrl+K still open the panel', async () => {
    const env = shellEnv();
    await ready(env);
    await toggle(env, false);
    assert.equal(env.host.attrs.get(LAUNCHER_ATTR), 'off');
    assert.deepEqual(env.posts, [{ showLauncher: false }]);
    // the sheet: shadow form + no-shadow fallback, both only hide `.launcher`
    assert.ok(ANON_OVERRIDES.includes(':host([data-lv-launcher=off]) .launcher{display:none!important}'));
    assert.ok(ANON_OVERRIDES.includes('acm-community[data-lv-launcher=off] .launcher{display:none!important}'));
    // other entry points
    const openBtn = find(env.tab.root, n => n.tag === 'button' && n.textContent === '커뮤니티 열기');
    for (const f of openBtn.listeners.click) f();
    env.actions[0].click();
    for (const f of [...env.events]) f({ event: 'command', id: 'open-community', chatId: 'chat-a' });
    assert.equal(env.opened, 3);
});

test('toggling back ON restores the launcher (attribute removed) immediately, and the switch is saved', async () => {
    const env = shellEnv();
    await ready(env);
    await toggle(env, false);
    assert.equal(env.host.hasAttribute(LAUNCHER_ATTR), true);
    await toggle(env, true);
    assert.equal(env.host.hasAttribute(LAUNCHER_ATTR), false);
    assert.deepEqual(env.posts, [{ showLauncher: false }, { showLauncher: true }]);
});

test('the switch applies on the click itself, before the backend answers (no reload)', async () => {
    const env = shellEnv();
    await ready(env);
    const c = switchInput(env); c.checked = false;
    for (const f of c.listeners.change) f();
    assert.equal(env.host.attrs.get(LAUNCHER_ATTR), 'off', 'synchronous');
});

test('persisted OFF: a fresh screen (new session) starts hidden, also when the host element is mounted after the settings arrive', async () => {
    const env = shellEnv({ saved: { showLauncher: false } });
    await ready(env);
    assert.equal(env.host.attrs.get(LAUNCHER_ATTR), 'off');
    assert.equal(switchInput(env).checked, false);
    const late = fakeHost(); env.launcher.track(late);
    assert.equal(late.attrs.get(LAUNCHER_ATTR), 'off');
});

// 「하단 블록 빼고 읽기」 (1.0.5-lv.1): the strip function (ported from the Memory Library's stripHiddenBlocks), the backend route that
// sends `promptContent`, and the patched screen's recent-turn prompt. Synthetic text only (DEM V4-shaped bottom blocks, no real chats).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { patchAnon } from '../src/anon/patch.mjs';
import { start } from '../src/backend.js';
import { stripHiddenBlocks as strip, tagsOf, cleanList, promptText } from '../src/common/hide-blocks.js';
import { fake } from './fake.js';
import { responseLike } from '../src/shim/marinara.js';

const P = '<prose>\nThe lamp flickered. "Stay," she said.\n</prose>';
const ST = '<status wi-exclude>\n<summary>Place: hall</summary>\n<details>Inventory: key</details>\n</status>';

const CASES = [
    ['plain text untouched', 'Just a line.', 'Just a line.'],
    ['no tags untouched', 'a < b and c > d', 'a < b and c > d'],
    ['status block removed, prose kept', `${P}\n\n${ST}`, P],
    ['block first', `${ST}\n\n${P}`, P],
    ['name-suffixed status', `${P}\n\n<status:Mira wi-exclude>\n<summary>x</summary>\n</status:Mira>`, P],
    ['two suffixed blocks of the same name', `${P}\n<status:A wi-exclude>a</status:A>\n<status:B wi-exclude>b</status:B>`, P],
    ['nested details inside', `${P}\n<tracker wi-exclude>\n<details>a<details>b</details>c</details>\n</tracker>`, P],
    ['same-name nesting pairs by depth', `${P}\n<threads wi-exclude>\n<threads>x</threads>\ny\n</threads>\nafter`, `${P}\n\nafter`],
    ['meanwhile kept even with wi-exclude', `${P}\n<meanwhile wi-exclude>\nElsewhere.\n</meanwhile>`, `${P}\n<meanwhile wi-exclude>\nElsewhere.\n</meanwhile>`],
    ['diary kept', '<diary wi-exclude>dear diary</diary>', '<diary wi-exclude>dear diary</diary>'],
    ['diaries kept', '<diaries wi-exclude>x</diaries>', '<diaries wi-exclude>x</diaries>'],
    ['same name without wi-exclude stays', '<status>\n<summary>kept</summary>\n</status>', '<status>\n<summary>kept</summary>\n</status>'],
    ['no closing tag: untouched', `${P}\n<status wi-exclude>\nnever closed`, `${P}\n<status wi-exclude>\nnever closed`],
    ['mention mid-line does not start a block', `see <visuals wi-exclude> here ${P} </visuals>`, `see <visuals wi-exclude> here ${P} </visuals>`],
    ['block right after a closing tag', `<ad-stat>x</ad-stat><scene_plan wi-exclude>plan</scene_plan>\n${P}`, `<ad-stat>x</ad-stat>\n${P}`],
    ['attribute order', `${P}\n<psych class="a" wi-exclude id="b">z</psych>`, P],
    ['wi-exclude as value text is not the attribute', '<x data-note="wi-exclude">k</x>', '<x data-note="wi-exclude">k</x>'],
    ['style removed always', `<style>.a{color:red}</style>\n${P}`, P],
    ['three blank lines collapse to two (only when stripped)', `A\n\n\n\n${ST}\n\n\n\nB`, 'A\n\nB'],
    ['untouched message keeps its blank lines', 'A\n\n\n\nB', 'A\n\n\n\nB'],
    ['self-closing is not a block', `<face wi-exclude/>\n${P}`, `<face wi-exclude/>\n${P}`],
];
for (const [name, input, want] of CASES) test(`strip: ${name}`, () => assert.equal(strip(input, {}), want));

test('strip: extra tags are removed without wi-exclude; the keep list is replaceable; an emptied keep list keeps nothing', () => {
    assert.equal(strip(`<ad-stat>\nHP 5\n</ad-stat>\n${P}`, { extra: ['ad-stat'] }), P);
    assert.equal(strip(`<stat>x</stat>${P}`, { extra: 'ad-stat, stat' }), P);
    assert.equal(strip(`${P}\n<status wi-exclude>s</status>`, { keep: ['status'] }), `${P}\n<status wi-exclude>s</status>`);
    assert.equal(strip(`${P}\n<meanwhile wi-exclude>m</meanwhile>`, { keep: [] }), P);
    assert.deepEqual(tagsOf(undefined), { extra: [], keep: ['meanwhile', 'diary', 'diaries'] });
    assert.deepEqual(cleanList('A, b-c, <d>, 9x, ;;'), ['a', 'b-c', 'd']);
    assert.equal(promptText(ST, {}), null, 'a message of blocks only is never emptied');
    assert.equal(promptText(P, {}), null, 'nothing to strip: no change');
});

// ---- the whole path: stored chat -> backend route -> patched screen -> recent-turn text for the prompt ----
const CHAT = 'chat-a', U = 'u1';
const SRC = patchAnon(readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8'), { vm: true });
const DEM = `서아가 하루의 소매를 붙잡았다. 이야기 본문 문장.\n\n<dem_status wi-exclude>\n<time>2027-04-14 20:50</time>\n<tracker_stat>HP 5 MP 3</tracker_stat>\n</dem_status>\n\n<style>.x{color:red}</style>`;
const DIARY = '<diary wi-exclude>오늘의 일기 합성 문장.</diary>';
const MEAN = '<meanwhile wi-exclude>그 시각 다른 곳의 합성 문장.</meanwhile>';

async function recent({ settings, rows } = {}) {
    const f = fake();
    start(f.api, { store: { debounceMs: 0 } });
    if (settings) assert.ok((await f.rpc('POST', 'ext/settings', settings)).ok);
    f.addMessages(CHAT, rows || [
        { role: 'user', name: '서아', content: '서아가 말을 걸었다.' },
        { role: 'assistant', name: '하루', content: `${DEM}\n\n${MEAN}\n\n${DIARY}` },
    ]);
    const responseOf = r => (r.ok ? responseLike(200, r.data) : responseLike(r.status || 400, { error: r.error }));
    const box = {
        console, URL, Request, Response, AbortController,
        document: { readyState: 'loading', addEventListener() {}, getElementById: () => null },
        window: { setTimeout, clearTimeout, location: { href: 'https://example.test', origin: 'https://example.test' } },
        marinara: { onCleanup() {}, apiFetch: async path => responseOf(await f.rpc('GET', path)) },
        LV: { activeChatId: () => CHAT, mountHost() {}, onChat: () => () => {}, setRpMaterial: async () => {}, onRpMaterialUsed: () => () => {}, onUserMessage: () => () => {}, css: '' },
    };
    vm.createContext(box);
    vm.runInContext(SRC.replace(/\}\)\(\);\s*$/, 'globalThis.t={state,normalizeState,recentContext};})();'), box);
    box.t.state.data = box.t.normalizeState({ schemaVersion: 2, settings: { turnCount: 4, rpTimeRead: false }, boards: { [CHAT]: { chatType: 'RP', posts: [] } } });
    return { f, text: await box.t.recentContext(CHAT) };
}

test('default ON: the prompt text drops the DEM-shaped bottom block and <style>, keeps prose, meanwhile and diary', async () => {
    const { text } = await recent();
    assert.ok(text.includes('이야기 본문 문장.') && text.includes('서아가 말을 걸었다.'));
    assert.ok(text.includes('그 시각 다른 곳의 합성 문장.') && text.includes('오늘의 일기 합성 문장.'), 'meanwhile and diary stay');
    assert.ok(!/dem_status|tracker_stat|HP 5|2027-04-14|color:red/.test(text), text);
});

test('OFF: the prompt text is byte-identical to the unpatched read (stored text as it is)', async () => {
    const { text, f } = await recent({ settings: { hideBlocks: false } });
    assert.ok(text.includes('dem_status') && text.includes('HP 5') && text.includes('color:red'));
    const rows = (await f.rpc('GET', `chats/${CHAT}/messages?limit=8`)).data;
    assert.ok(rows.every(m => !('promptContent' in m)), 'no new key on the route when OFF');
    // ON route: content is still the stored text (the RP clock reads it), promptContent is the stripped one
    await f.rpc('POST', 'ext/settings', { hideBlocks: true });
    const on = (await f.rpc('GET', `chats/${CHAT}/messages?limit=8`)).data;
    assert.deepEqual(on.map(m => m.content), rows.map(m => m.content), 'displayed/stored text unchanged');
    assert.ok(on[1].promptContent && !on[1].promptContent.includes('HP 5') && !('promptContent' in on[0]));
});

test('extra tags and keep tags from the settings card work and are saved cleaned', async () => {
    const rows = [{ role: 'assistant', name: '하루', content: `본문 합성.\n\n<ad-stat>\nHP 9\n</ad-stat>\n\n${MEAN}` }];
    const a = await recent({ rows, settings: { hideExtra: 'ad-stat, ;;' } });
    assert.ok(!a.text.includes('HP 9') && a.text.includes('본문 합성.') && a.text.includes('합성 문장'));
    assert.deepEqual((await a.f.rpc('GET', 'ext/settings')).data.hideExtra, ['ad-stat']);
    const b = await recent({ rows: [{ role: 'assistant', name: '하루', content: `본문 합성.\n\n${DEM}` }], settings: { hideKeep: 'dem_status' } });
    assert.ok(b.text.includes('dem_status') && b.text.includes('HP 5'), 'a kept tag stays even with wi-exclude');
    const c = await recent({ rows, settings: { hideKeep: [] } });
    assert.ok(!c.text.includes('다른 곳') && c.text.includes('본문 합성.'), 'an emptied keep list keeps nothing, not even meanwhile');
});

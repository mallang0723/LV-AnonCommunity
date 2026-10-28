// The upstream community-v36..v53 tests, unmodified, run against the PATCHED anon screen (vm form: same `(() => {...})();` shape
// as the original so their probes still attach). They read `extension.js` from the working directory; we point it at a temp
// dir holding the patched file. Which ones are expected to differ because of the patch is listed in tests/anon-compat.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { patchAnon } from '../src/anon/patch.mjs';

const dir = mkdtempSync(join(tmpdir(), 'anon-compat-'));
writeFileSync(join(dir, 'extension.js'), patchAnon(readFileSync(new URL('../src/anon/vendor/extension.orig.js', import.meta.url), 'utf8'), { vm: true }));
const here = new URL('./upstream-anon/', import.meta.url).pathname;
// tests that exercise the original's window.fetch hook for generation requests: replaced by the backend hand-over (rp-material tests)
const REPLACED = new Map([
    ['community-v42.cjs', 'asserts the generationGuide added to a window.fetch(/api/generate) body: replaced by tests/rp-material.test.js (+ tests/injector.test.js)'],
    ['community-v52.cjs', 'tests the 기억 서재 (memory library) reference of the original, which this community-only build removes (the library is its own extension now); tests/dist-frontend.test.js checks that no trace is left in the bundle'],
    ['community-v48.cjs', 'its POV-isolation checks run, then it reads the same window.fetch(/api/generate) body: POV isolation is covered by tests/rp-material.test.js'],
]);
for (const file of readdirSync(here).filter(f => /^community-v\d+\.cjs$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11)))) {
    test(`upstream ${file} on the patched screen`, { skip: REPLACED.get(file) }, () => {
        copyFileSync(join(here, file), join(dir, file));
        const r = spawnSync(process.execPath, [file], { cwd: dir, encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 0, `${file}\n${(r.stdout || '').slice(-600)}\n${(r.stderr || '').slice(-1200)}`);
    });
}

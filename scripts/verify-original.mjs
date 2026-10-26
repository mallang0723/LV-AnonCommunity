// Provenance check. The five memory core modules and the anon original must be byte-identical to the pinned upstream
// copies (SHA-256 below). UPSTREAM_MEMORY=/path/to/upstream-memory additionally compares with the clone.
// Usage: node scripts/verify-original.mjs
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
export const PINS = {
    'src/memory/core/ledger.cjs': 'ec3f0dff6eda390de666da7e2a1ec3a82dc373094bb857312d3981d31f4ec543',
    'src/memory/core/scenes.cjs': 'a7a35031103308e79db2b5a78cf479eae1ff0e8f5049bcb65dbc5d2a5b24be94',
    'src/memory/core/recall.cjs': '0a9403102871b888afe98b56aae16a7e4d73ac0de81658095c8c6ea525544fa2',
    'src/memory/core/vectors.cjs': '87e898a02bfe08d7cc79bab9279f0544ccb3a2de282313f66d80ddc8afd7b919',
    'src/memory/core/speakers.cjs': 'b0bd314b8d1ff2bf787638320552bdfa3dc18954be30c65d8077af9090e1d3c4',
    'src/anon/vendor/extension.orig.js': '3e5c5a232789d87a77e7aa1ed789afa0cece928d74ea3103cf2ab2cc0d2a19e3',
};
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
export function verify(root = '.') {
    const bad = [];
    for (const [file, pin] of Object.entries(PINS)) {
        const p = `${root}/${file}`;
        if (!existsSync(p)) { bad.push(`${file}: missing`); continue; }
        if (sha(p) !== pin) bad.push(`${file}: sha256 ${sha(p)} != pinned ${pin}`);
    }
    const up = process.env.UPSTREAM_MEMORY;
    if (up) for (const n of ['ledger', 'scenes', 'recall', 'vectors', 'speakers']) {
        const u = `${up}/memory-module/lib/${n}.cjs`;
        if (existsSync(u) && sha(u) !== sha(`${root}/src/memory/core/${n}.cjs`)) bad.push(`${n}.cjs differs from upstream clone`);
    }
    return bad;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
    const bad = verify();
    console.log(JSON.stringify({ ok: !bad.length, problems: bad.length }));
    for (const b of bad) console.log(b);
    process.exit(bad.length ? 1 : 0);
}

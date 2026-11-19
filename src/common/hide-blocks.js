// "하단 블록 빼고 읽기": text sent to the model without the per-message bottom blocks (status panels, trackers, <style>).
// Ported from the Memory Library's stripHiddenBlocks (lv-memory-library 97a137f, src/adapter/hide-blocks.cjs), ESM form.
// Applies only to what goes into a prompt; the displayed chat and the stored messages are never changed.
export const DEFAULT_KEEP = ['meanwhile', 'diary', 'diaries'];

export const cleanList = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map(x => String(x).trim().toLowerCase().replace(/^<|>$/g, '')).filter(x => /^[a-z][\w.-]*$/.test(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 40);

/** Options -> { extra, keep } (keep defaults to meanwhile, diary, diaries when never set). */
export function tagsOf(raw) {
    return { extra: cleanList(raw?.extra), keep: raw && Array.isArray(raw.keep) ? cleanList(raw.keep) : DEFAULT_KEEP.slice() };
}

const OPEN = /<([A-Za-z][\w.-]*)(:[^\s<>/]+)?((?:\s[^<>]*)?)>/g;
const atBlockStart = (text, i) => {
    let j = i - 1;
    while (j >= 0 && (text[j] === ' ' || text[j] === '\t')) j--;
    return j < 0 || text[j] === '\n' || text[j] === '\r' || (j === i - 1 && text[j] === '>');
};
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The index just after the closing tag that pairs with the opening tag ending at `from`, or -1. Same full name (with :suffix) pairs. */
function closeOf(text, full, from) {
    const re = new RegExp(`<(/?)${escRe(full)}(?=[\\s>/])[^<>]*>|</${escRe(full)}\\s*>`, 'gi');
    re.lastIndex = from;
    let depth = 1, m;
    while ((m = re.exec(text))) {
        if (m[0].startsWith('</')) { if (--depth === 0) return re.lastIndex; }
        else if (!m[0].endsWith('/>')) depth++;
    }
    return -1;
}

/** Text without the wi-exclude blocks (minus the kept tags), the tags asked for, and <style>. Unmatched openers are left alone. */
export function stripHiddenBlocks(text, opts = {}) {
    if (typeof text !== 'string' || !text.includes('<')) return text;
    const { extra, keep } = tagsOf(opts);
    let out = '', pos = 0, changed = false;
    const re = new RegExp(OPEN.source, 'g');
    let m;
    while ((m = re.exec(text))) {
        const base = m[1].toLowerCase();
        const wi = /(?:^|\s)wi-exclude(?=[\s=/]|$)/i.test(m[3] || '');
        const hit = (wi && !keep.includes(base)) || extra.includes(base) || base === 'style';
        if (!hit || m[0].endsWith('/>') || !atBlockStart(text, m.index)) continue;
        const end = closeOf(text, m[1] + (m[2] || ''), re.lastIndex);
        if (end < 0) continue;
        out += text.slice(pos, m.index);
        pos = end;
        re.lastIndex = end;
        changed = true;
    }
    if (!changed) return text;
    return (out + text.slice(pos)).replace(/(?:[ \t]*\r?\n){3,}/g, '\n\n').trim();
}

/** The prompt text of one message, or null when there is nothing to change. Never empties a message. */
export function promptText(raw, opts) {
    const stripped = stripHiddenBlocks(raw, opts);
    return stripped === raw || !String(stripped).trim() ? null : stripped;
}

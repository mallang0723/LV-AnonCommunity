// "떠 있는 커뮤니티 버튼 표시" (our own switch, default ON). The original's launcher button lives in the screen's shadow root and is
// untouched; when the switch is OFF the screen's host element carries `data-lv-launcher="off"` and our override sheet hides
// `.launcher` (src/overrides.anon.css). ON = no attribute = exactly what the original draws. The attribute lives on the host, so the
// original's own re-renders (which set `launcher.hidden = false`) cannot bring the button back. The value itself is stored by the
// backend (ext/settings.showLauncher, per user: follows the account across devices); see src/shell.js.
export const LAUNCHER_ATTR = 'data-lv-launcher';

export function createLauncherSwitch() {
    let visible = true;
    const hosts = new Set();
    const apply = host => { try { if (visible) host.removeAttribute(LAUNCHER_ATTR); else host.setAttribute(LAUNCHER_ATTR, 'off'); } catch { /* host gone */ } };
    return {
        /** the screen's host element (also one that is mounted after the switch was turned off) */
        track(host) { hosts.add(host); apply(host); },
        set(v) { visible = v !== false; for (const h of hosts) apply(h); },
        get visible() { return visible; },
    };
}

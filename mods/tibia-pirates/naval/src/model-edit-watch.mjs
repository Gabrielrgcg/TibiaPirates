// One poll per local game tab. A subscriber acknowledges a revision after its
// replacement assets load, so a transient read failure retries the same edit.
const listeners = new Set();
let timer, active = false;

async function poll() {
    active = true;
    try {
        const response = await fetch('/coastal-native/mainland/model-edits/revisions.json', {cache:'no-store'});
        if (!response.ok) return;
        const revisions = await response.json();
        await Promise.allSettled([...listeners].map(async state => {
            for (const family of state.families) {
                const revision = revisions[family];
                if (!listeners.has(state)) return;
                if (!revision || state.seen[family] === revision) continue;
                await state.changed(family, revision);
                state.seen[family] = revision;
            }
        }));
    } catch { /* The local asset server may be restarting. */ }
    finally {
        active = false;
        if (listeners.size) timer = setTimeout(poll, 2000);
    }
}

export function watchModelEdits(families, changed) {
    if (globalThis.document?.documentElement?.hasAttribute?.('data-standalone')) return () => {};
    if (!['localhost','127.0.0.1','[::1]'].includes(globalThis.location?.hostname)) return () => {};
    const state = {families, changed, seen:{}};
    listeners.add(state);
    if (listeners.size === 1 && !active) timer = setTimeout(poll, 0);
    return () => {
        listeners.delete(state);
        if (!listeners.size) clearTimeout(timer);
    };
}

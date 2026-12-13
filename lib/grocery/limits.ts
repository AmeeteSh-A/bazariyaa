/** Best-effort per-process admission control. Distributed abuse protection belongs at the gateway. */
type Bucket = {
    start: number;
    used: number;
    active: number;
};
const buckets = new Map<string, Bucket>();
export function admit(name: string, perMinute: number, concurrent: number): (() => void) | null {
    const now = Date.now();
    let state = buckets.get(name);
    if (!state) {
        state = { start: now, used: 0, active: 0 };
        buckets.set(name, state);
    }
    else if (now - state.start >= 60000) {
        state.start = now;
        state.used = 0;
    }
    if (state.used >= perMinute || state.active >= concurrent)
        return null;
    state.used++;
    state.active++;
    let done = false;
    return () => { if (!done) {
        done = true;
        state!.active = Math.max(0, state!.active - 1);
    } };
}

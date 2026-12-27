type DomMutationCallback = () => void;

const subscribers = new Set<DomMutationCallback>();
let observer: MutationObserver | null = null;
let attachPending = false;
let flushRaf: number | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function runSubscribers(): void {
    for (const cb of Array.from(subscribers)) {
        try {
            cb();
        } catch {
            // Isolate subscriber errors so one callback never breaks others
        }
    }
}

function scheduleFlush(): void {
    if (flushRaf !== null || flushTimer !== null) return;
    if (document.hidden || typeof requestAnimationFrame !== "function") {
        flushTimer = setTimeout(() => {
            flushTimer = null;
            runSubscribers();
        }, 80);
        return;
    }
    flushRaf = requestAnimationFrame(() => {
        flushRaf = null;
        runSubscribers();
    });
}

function ensureAttached(): void {
    if (observer || subscribers.size === 0) return;
    const attach = () => {
        attachPending = false;
        if (observer || subscribers.size === 0 || !document.body) return;
        observer = new MutationObserver(scheduleFlush);
        observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) {
        attach();
    } else if (!attachPending) {
        attachPending = true;
        window.addEventListener("DOMContentLoaded", attach, { once: true });
    }
}

function disconnectIfIdle(): void {
    if (subscribers.size > 0) return;
    if (observer) {
        observer.disconnect();
        observer = null;
    }
    if (flushRaf !== null) {
        cancelAnimationFrame(flushRaf);
        flushRaf = null;
    }
    if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
}

/**
 * Subscribe to a single shared rAF-coalesced MutationObserver on `document.body`.
 * Replaces redundant per-feature full-subtree observers to reduce main-thread churn.
 */
export function subscribeBodyMutations(cb: DomMutationCallback): () => void {
    subscribers.add(cb);
    ensureAttached();
    return () => {
        subscribers.delete(cb);
        disconnectIfIdle();
    };
}

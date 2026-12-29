import { subscribeBodyMutations } from "../../../utils/domObserver";

/**
 * Finds the currently visible top-right horizontal navbar anchor in Stremio Web.
 * Stremio keeps previous routes mounted in stacked `.route-container` nodes;
 * mounting persistently into EVERY navbar anchor via `findAllNavbarAnchors()`
 * prevents injected icons from disappearing or flickering on tab switches.
 */
function isElementVisible(el: HTMLElement): boolean {
    if (!el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 16) return false;
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.documentElement) {
        const style = window.getComputedStyle(cur);
        if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) <= 0.01) {
            return false;
        }
        cur = cur.parentElement;
    }
    return true;
}

function getButtonsContainer(nav: HTMLElement): HTMLElement | null {
    return (
        nav.querySelector<HTMLElement>('[class*="buttons-container"]') ||
        nav.querySelector<HTMLElement>('[class*="menu-button-container"]')?.parentElement ||
        null
    );
}

export function findAllNavbarAnchors(): HTMLElement[] {
    const navbars = Array.from(document.querySelectorAll<HTMLElement>('[class*="horizontal-nav-bar"]'));
    const anchors: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    for (let i = navbars.length - 1; i >= 0; i--) {
        const nav = navbars[i];
        const buttonsContainer = getButtonsContainer(nav);
        const anchor = buttonsContainer || nav;
        if (!seen.has(anchor)) {
            seen.add(anchor);
            anchors.push(anchor);
        }
    }
    return anchors;
}

export function findVisibleNavbarAnchor(): HTMLElement | null {
    const navbars = Array.from(document.querySelectorAll<HTMLElement>('[class*="horizontal-nav-bar"]'));
    // Iterate from last to first because Stremio stacks active routes at the end of the DOM.
    for (let i = navbars.length - 1; i >= 0; i--) {
        const nav = navbars[i];
        if (!isElementVisible(nav)) continue;
        const buttonsContainer = getButtonsContainer(nav);
        if (buttonsContainer && isElementVisible(buttonsContainer)) {
            return buttonsContainer;
        }
        return nav;
    }
    return null;
}

export function isMountedInAnchor(el: HTMLElement | null, anchor: HTMLElement | null): boolean {
    return Boolean(el && el.isConnected && anchor && el.parentElement === anchor);
}

const listeners = new Set<() => void>();
let observerStarted = false;
let notifyMicroQueued = false;

function scheduleNotify(): void {
    if (notifyMicroQueued) return;
    notifyMicroQueued = true;
    Promise.resolve().then(() => {
        notifyMicroQueued = false;
        for (const fn of listeners) {
            try {
                fn();
            } catch {
                // ignore listener error
            }
        }
    });
}

function ensureObserverStarted(): void {
    if (observerStarted) return;
    observerStarted = true;

    subscribeBodyMutations(scheduleNotify);
    window.addEventListener("hashchange", scheduleNotify);
    window.addEventListener("popstate", scheduleNotify);
    window.addEventListener("resize", scheduleNotify);
}

export function onNavbarChange(cb: () => void): () => void {
    listeners.add(cb);
    ensureObserverStarted();
    return () => {
        listeners.delete(cb);
    };
}

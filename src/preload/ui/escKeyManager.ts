import { ipcRenderer, webFrame } from "electron";
import { IPC_CHANNELS } from "../../constants";
import { EscKeyStack, EscLayerEntry } from "../../utils/EscKeyStack";

const stack = new EscKeyStack();

let initialized = false;
let handledEscapeEvent: KeyboardEvent | null = null;

function isElementVisible(el: Element | null): el is HTMLElement {
    if (!(el instanceof HTMLElement) || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
        if (cur.parentElement) {
            cur = cur.parentElement;
        } else {
            const root = cur.getRootNode();
            cur = root instanceof ShadowRoot && root.host instanceof HTMLElement ? root.host : null;
        }
    }
    return true;
}

function getDeepActiveElement(root: Document | ShadowRoot = document): Element | null {
    let active: Element | null = root.activeElement;
    const visited = new Set<Element>();
    while (active && !visited.has(active)) {
        visited.add(active);
        const sr = (active as HTMLElement).shadowRoot;
        if (!sr || !sr.activeElement) break;
        active = sr.activeElement;
    }
    return active;
}

function isEditableElement(el: Element | null): el is HTMLElement {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

function isKeybindCaptureActive(): boolean {
    return Boolean(
        document.querySelector(
            ".enhanced-shortcut-recording, [data-capturing-key='true'], [data-controller-capturing='true']"
        )
    );
}

/**
 * Inspects unmanaged plugin / Stremio Web DOM overlays in strict tier priority:
 * 1. dropdown -> 2. modal -> 3. Watch Party / player popup.
 *
 * Returns:
 * - "consumed": we closed the topmost overlay directly; caller should preventDefault + stopImmediatePropagation.
 * - "delegated": an overlay is open and its own native Escape handler will close it; caller should NOT exit
 *   Settings or Fullscreen on this Escape press.
 * - "none": no unmanaged overlay is open.
 */
function handleUnmanagedDomOverlay(): "consumed" | "delegated" | "none" {
    const syncHost = document.getElementById("stremiosync-root");
    const syncShadow = syncHost?.shadowRoot || null;
    const syncPanel = syncShadow?.getElementById("panel") as HTMLElement | null;
    const syncPanelOpen = Boolean(
        syncPanel && !syncPanel.hidden && !syncPanel.classList.contains("closing") && isElementVisible(syncPanel)
    );

    // --- Tier 1: Dropdowns / Menus / Popovers ---
    const ambientGlowPopover = document.getElementById("imberio-ambient-glow-popover");
    if (ambientGlowPopover && isElementVisible(ambientGlowPopover)) {
        // Trigger AmbientGlow's own document mousedown handler so its internal popoverOpen flag stays in sync
        document.body?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        if (ambientGlowPopover.isConnected && isElementVisible(ambientGlowPopover)) {
            ambientGlowPopover.style.display = "none";
        }
        return "consumed";
    }

    if (syncPanelOpen && syncPanel) {
        const openSyncMenu = syncPanel.querySelector<HTMLElement>(
            ".fr-dd-pill, [data-a='setcreatemode']"
        );
        if (openSyncMenu && isElementVisible(openSyncMenu)) {
            syncPanel.click();
            return "consumed";
        }
    }

    const tvtcStatusHost = document.getElementById("tvtc-status-popover-host");
    if (tvtcStatusHost && tvtcStatusHost.classList.contains("is-open")) {
        const sr = tvtcStatusHost.shadowRoot;
        const backdrop = sr?.querySelector<HTMLElement>(".sp-backdrop, [data-close]");
        if (backdrop) backdrop.click();
        else document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        return "consumed";
    }

    const tvtcPop = document.querySelector<HTMLElement>(
        ".tvtc-pop, .tvtc-status-pop, .tvtc-menu, .tvtc-dropdown"
    );
    if (tvtcPop && isElementVisible(tvtcPop)) {
        document.body?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        document.body?.click();
        if (tvtcPop.isConnected && isElementVisible(tvtcPop)) {
            tvtcPop.remove();
        }
        return "consumed";
    }

    const stremioMenus = Array.from(
        document.querySelectorAll<HTMLElement>(
            '[class*="menu-container-"]:not([class*="nav-menu-"]):not([class*="control-bar-buttons-menu-container-"])'
        )
    );
    const visibleStremioMenu = stremioMenus.find((el) => isElementVisible(el));
    if (visibleStremioMenu) {
        return "delegated";
    }

    // --- Tier 2: Modals ---
    const updateModal = document.getElementById("updateModalContainer");
    if (updateModal && isElementVisible(updateModal)) {
        updateModal.remove();
        return "consumed";
    }

    const addProfileOverlay = document.getElementById("imberio-add-profile-overlay");
    if (addProfileOverlay && isElementVisible(addProfileOverlay)) {
        return "delegated";
    }

    const tvtcModalHost = document.getElementById("tvtc-detail-modal-host");
    if (tvtcModalHost && tvtcModalHost.classList.contains("is-open")) {
        const sr = tvtcModalHost.shadowRoot;
        const lightbox = sr?.querySelector<HTMLElement>(".dm-lightbox");
        if (lightbox && isElementVisible(lightbox)) {
            const lbClose = lightbox.querySelector<HTMLElement>("[data-dm-close-lb], [data-close], button");
            if (lbClose) lbClose.click();
            else lightbox.click();
            if (lightbox.isConnected) lightbox.remove();
            return "consumed";
        }
        const closeBtn = sr?.querySelector<HTMLElement>("[data-close], .dm-close, .dm-backdrop");
        if (closeBtn) closeBtn.click();
        return "consumed";
    }

    const tvtcHost = document.getElementById("tvtc-host");
    const tvtcShadow = tvtcHost?.shadowRoot || null;
    if (tvtcShadow) {
        const openBackdrops = Array.from(tvtcShadow.querySelectorAll<HTMLElement>(".modal-backdrop")).filter((el) =>
            isElementVisible(el)
        );
        const topBackdrop = openBackdrops[openBackdrops.length - 1];
        if (topBackdrop) {
            const closeBtn = topBackdrop.querySelector<HTMLElement>(
                "button[data-close-picker], button[data-close-list-modal], button[data-close-modal], button[data-close], .circle-btn"
            );
            if (closeBtn) {
                closeBtn.click();
            } else {
                topBackdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
                topBackdrop.click();
            }
            return "consumed";
        }
    }

    const tvtcModal = document.querySelector<HTMLElement>(".tvtc-modal-backdrop, .tvtc-dm-backdrop");
    if (tvtcModal && isElementVisible(tvtcModal)) {
        const closeBtn = tvtcModal.querySelector<HTMLElement>("[data-close], .close, button[aria-label*='close' i]");
        if (closeBtn) closeBtn.click();
        else tvtcModal.click();
        return "consumed";
    }

    const stremioModals = Array.from(
        document.querySelectorAll<HTMLElement>('[class*="modal-container-"]')
    );
    const visibleStremioModal = stremioModals.find((el) => el.id !== "updateModalContainer" && isElementVisible(el));
    if (visibleStremioModal) {
        return "delegated";
    }

    // --- Tier 3: Watch Party Cover / Popup ---
    const syncCover = syncShadow?.getElementById("cover") as HTMLElement | null;
    if (syncCover && !syncCover.hidden && isElementVisible(syncCover)) {
        return "delegated";
    }

    if (syncPanelOpen && syncPanel) {
        const closeHook = (window as unknown as { __imberioStremioSyncClosePanel?: () => void })
            .__imberioStremioSyncClosePanel;
        if (typeof closeHook === "function") {
            try {
                closeHook();
                return "consumed";
            } catch {
                // Fall through to DOM fallbacks
            }
        }
        const closeBtn = syncPanel.querySelector<HTMLElement>('[data-a="close"], .close-btn');
        const allDocks = Array.from(document.querySelectorAll<HTMLElement>('[data-stremiosync-dock="1"]'));
        const visibleDock = allDocks.find((el) => isElementVisible(el));
        const pill = syncShadow?.getElementById("pill") as HTMLElement | null;
        if (closeBtn) {
            closeBtn.click();
        } else if (visibleDock) {
            visibleDock.click();
        } else if (pill && !pill.hidden && isElementVisible(pill)) {
            pill.click();
        } else if (allDocks.length > 0) {
            // Even if ProfileHub hides the nav dock, clicking a mounted dock still invokes StremioSync's toggle() cleanly
            allDocks[allDocks.length - 1].click();
        } else if (typeof webFrame?.executeJavaScript === "function") {
            void webFrame
                .executeJavaScript(
                    `(() => {
                        if (typeof window.__imberioStremioSyncClosePanel === "function") {
                            window.__imberioStremioSyncClosePanel();
                            return true;
                        }
                        return false;
                    })()`
                )
                .then((closed) => {
                    if (!closed && syncPanel.isConnected && !syncPanel.hidden) {
                        syncPanel.hidden = true;
                    }
                })
                .catch(() => {
                    if (syncPanel.isConnected && !syncPanel.hidden) {
                        syncPanel.hidden = true;
                    }
                });
        } else {
            syncPanel.hidden = true;
        }
        return "consumed";
    }

    return "none";
}

function onEscCapture(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.ctrlKey || e.altKey || e.metaKey) return;
    if (isKeybindCaptureActive()) {
        handledEscapeEvent = e;
        return;
    }

    // 1. Strict LIFO registered layers (dropdowns, popovers, modals, drawers)
    const dismissed = stack.dismissTop();
    if (dismissed) {
        handledEscapeEvent = e;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }

    // 2. Unmanaged DOM overlays in strict dropdown -> modal -> popup priority
    const domResult = handleUnmanagedDomOverlay();
    if (domResult === "consumed") {
        handledEscapeEvent = e;
        e.preventDefault();
        e.stopImmediatePropagation();
    } else if (domResult === "delegated") {
        handledEscapeEvent = e;
    }
}

function onEscBubble(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.ctrlKey || e.altKey || e.metaKey) return;
    if (handledEscapeEvent === e || e.defaultPrevented) return;

    // Blur focused input (including inside Shadow DOM) before navigating out of Settings or exiting fullscreen
    const activeEl = getDeepActiveElement();
    if (isEditableElement(activeEl)) {
        activeEl.blur();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }

    // Tier 4: Close Settings page cleanly (defer to PopupPanels when active so its animated close runs)
    if (document.documentElement.classList.contains("imberio-route-modal-active")) {
        return;
    }
    const hash = window.location.hash || "";
    if (hash.startsWith("#/settings")) {
        e.preventDefault();
        if (window.history.length > 1) {
            window.history.back();
        } else {
            window.location.hash = "#/";
        }
        return;
    }

    // Tier 5: Exit fullscreen (main process checks fullscreen state & escExitFullscreenEnabled)
    ipcRenderer.send(IPC_CHANNELS.EXIT_FULLSCREEN);
}

export function pushEscLayer(entry: EscLayerEntry): void {
    stack.push(entry);
}

export function removeEscLayer(id: string): void {
    stack.remove(id);
}

export function setupEscKeyManager(): void {
    if (initialized) return;
    initialized = true;

    window.addEventListener("keydown", onEscCapture, true);
    window.addEventListener("keydown", onEscBubble, false);
}

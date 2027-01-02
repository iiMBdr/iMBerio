import { STORAGE_KEYS } from "../../../constants";
import { getMpvPlaybackState, subscribeMpvPlayback } from "../mpvPlaybackState";
import { isEmbeddedMpvEnabled } from "../mpvShellBridge";

const STYLE_ID = "imberio-pause-ui-control-styles";
const TOGGLE_ID = "showUiOnPauseToggle";
const CLEAN_PAUSE_CLASS = "imberio-clean-pause-active";

const PAUSE_GRACE_MS = 350;
const WAKE_MOVE_PX = 12;
const REHIDE_IDLE_MS = 1800;
const PREARM_VERIFY_MS = 550;

let initialized = false;
let showUiOnPause = true;
let isPaused = false;
let cleanPauseHidden = false;
let pointerInsideWindow = true;
let pausedAt = 0;
let wakeAnchorX: number | null = null;
let wakeAnchorY: number | null = null;
let lastMouseX = 0;
let lastMouseY = 0;
let rehideTimer: ReturnType<typeof setTimeout> | null = null;
let prearmTimer: ReturnType<typeof setTimeout> | null = null;

function readBoolStorage(key: string, defaultVal: boolean): boolean {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return defaultVal;
        return raw !== "false";
    } catch {
        return defaultVal;
    }
}

function writeBoolStorage(key: string, val: boolean): void {
    try {
        localStorage.setItem(key, val ? "true" : "false");
    } catch {
        // Ignore storage errors
    }
}

function isPlayerRoute(): boolean {
    const hash = window.location.hash || "";
    if (hash.startsWith("#/player") || hash.includes("/player/")) return true;
    return document.querySelector('[class*="player-container"]') !== null;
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

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function isInteractiveFocusedControl(el: Element | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (isEditableTarget(el)) return true;
    const tag = el.tagName.toLowerCase();
    if (tag === "button" || tag === "a" || tag === "summary" || tag === "option") return true;
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (
        role === "button" ||
        role === "slider" ||
        role === "link" ||
        role === "switch" ||
        role === "checkbox" ||
        role === "menuitem" ||
        role === "menuitemcheckbox" ||
        role === "menuitemradio" ||
        role === "tab" ||
        role === "combobox" ||
        role === "listbox" ||
        role === "option" ||
        role === "spinbutton"
    ) {
        return true;
    }
    return Boolean(
        el.closest(
            'button, a[href], input, textarea, select, [role="button"], [role="slider"], [role="link"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="tab"]'
        )
    );
}

function isVisibleEl(el: Element | null): boolean {
    if (!(el instanceof HTMLElement) || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0";
}

function isStremioSyncOverlayOpen(): boolean {
    const syncHost = document.getElementById("stremiosync-root");
    if (!syncHost || !isVisibleEl(syncHost)) return false;
    const sr = syncHost.shadowRoot;
    if (!sr) return false;
    const panel = sr.getElementById("panel");
    if (panel && !panel.hidden && !panel.classList.contains("closing") && isVisibleEl(panel)) {
        return true;
    }
    const cover = sr.getElementById("cover");
    if (cover && !cover.hidden && isVisibleEl(cover)) {
        return true;
    }
    return false;
}

function hasOpenPlayerOverlay(): boolean {
    if (isStremioSyncOverlayOpen()) return true;

    const checks = [
        '[class*="player-container-"] [class*="menu-layer-"]',
        '[class*="player-container-"] [class*="side-drawer-layer-"]',
        "#imberio-xray-drawer",
        "#imberio-ambient-glow-popover",
        "#stremio-enhanced-shader-popover",
        "#stremio-enhanced-subsync-picker",
        "#stremio-enhanced-subsync-backdrop",
        "#stremio-enhanced-stats-hud",
        ".enhanced-modal-dialog",
        '[role="dialog"][aria-modal="true"]',
    ];
    for (const sel of checks) {
        const el = document.querySelector(sel);
        if (isVisibleEl(el)) return true;
    }

    // Keep HUD awake while the user is actively hovering or focusing floating player action bars
    for (const sel of ["#imberio-skip-intro-overlay", "#imberio-xray-pause-strip"]) {
        const el = document.querySelector(sel);
        if (el && isVisibleEl(el)) {
            const active = getDeepActiveElement();
            if (el.matches(":hover") || (active && el.contains(active))) {
                return true;
            }
        }
    }
    return false;
}

const INTERACTIVE_HUD_SELECTOR = [
    '[class*="nav-bar-layer-"]',
    '[class*="control-bar-layer-"]',
    '[class*="side-drawer-button-layer-"]',
    '[class*="menu-layer-"]',
    '[class*="side-drawer-layer-"]',
    "#stremiosync-root",
    '[data-stremiosync-dock="1"]',
    "#imberio-xray-drawer",
    "#imberio-xray-pause-strip",
    "#imberio-ambient-glow-popover",
    "#stremio-enhanced-shader-popover",
    "#stremio-enhanced-subsync-picker",
    "#stremio-enhanced-subsync-backdrop",
    "#imberio-skip-intro-overlay",
    "#stremio-enhanced-stats-hud",
    ".title-bar",
].join(", ");

function isPointerOverInteractiveHud(target: EventTarget | null, composedPath?: EventTarget[]): boolean {
    if (target instanceof Element && target.closest(INTERACTIVE_HUD_SELECTOR)) {
        return true;
    }
    if (Array.isArray(composedPath)) {
        for (const node of composedPath) {
            if (node instanceof Element && node.matches(INTERACTIVE_HUD_SELECTOR)) {
                return true;
            }
        }
    }
    return false;
}

function ensureStyles(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        html.${CLEAN_PAUSE_CLASS} [class*="player-container-"] {
            cursor: none !important;
        }
        html.${CLEAN_PAUSE_CLASS} [class*="player-container-"] [class*="nav-bar-layer-"],
        html.${CLEAN_PAUSE_CLASS} [class*="player-container-"] [class*="control-bar-layer-"],
        html.${CLEAN_PAUSE_CLASS} [class*="player-container-"] [class*="side-drawer-button-layer-"],
        html.${CLEAN_PAUSE_CLASS} [class*="player-container-"] [class*="indicator-layer-"],
        html.${CLEAN_PAUSE_CLASS} #imberio-xray-pause-strip,
        html.${CLEAN_PAUSE_CLASS} #imberio-skip-intro-overlay,
        html.${CLEAN_PAUSE_CLASS} .title-bar {
            opacity: 0 !important;
            visibility: hidden !important;
            pointer-events: none !important;
            transition: opacity 150ms ease, visibility 0s linear 150ms !important;
        }
    `;
    document.head.appendChild(style);
}

function clearRehideTimer(): void {
    if (rehideTimer !== null) {
        clearTimeout(rehideTimer);
        rehideTimer = null;
    }
}

function clearPrearmTimer(): void {
    if (prearmTimer !== null) {
        clearTimeout(prearmTimer);
        prearmTimer = null;
    }
}

function applyCleanPauseHidden(hidden: boolean): void {
    cleanPauseHidden = hidden;
    if (hidden) {
        ensureStyles();
        document.documentElement?.classList.add(CLEAN_PAUSE_CLASS);
    } else {
        document.documentElement?.classList.remove(CLEAN_PAUSE_CLASS);
    }
}

function scheduleRehideWhilePaused(): void {
    clearRehideTimer();
    if (showUiOnPause || !isPaused || !isPlayerRoute()) return;

    rehideTimer = setTimeout(() => {
        rehideTimer = null;
        if (showUiOnPause || !isPaused || !isPlayerRoute()) return;
        if (hasOpenPlayerOverlay()) {
            scheduleRehideWhilePaused();
            return;
        }
        if (pointerInsideWindow) {
            const underCursor = document.elementFromPoint(lastMouseX, lastMouseY);
            if (isPointerOverInteractiveHud(underCursor)) {
                scheduleRehideWhilePaused();
                return;
            }
        }
        wakeAnchorX = lastMouseX;
        wakeAnchorY = lastMouseY;
        applyCleanPauseHidden(true);
    }, REHIDE_IDLE_MS);
}

function hideImmediatelyOnPointerLeave(): void {
    pointerInsideWindow = false;
    clearRehideTimer();
    if (showUiOnPause || !isPaused || !isPlayerRoute()) return;
    if (hasOpenPlayerOverlay()) return;
    wakeAnchorX = null;
    wakeAnchorY = null;
    applyCleanPauseHidden(true);
}

function enterCleanPauseMode(): void {
    clearRehideTimer();
    clearPrearmTimer();
    if (showUiOnPause || !isPlayerRoute()) {
        applyCleanPauseHidden(false);
        return;
    }
    if (hasOpenPlayerOverlay()) {
        applyCleanPauseHidden(false);
        scheduleRehideWhilePaused();
        return;
    }
    pausedAt = performance.now();
    wakeAnchorX = lastMouseX;
    wakeAnchorY = lastMouseY;
    applyCleanPauseHidden(true);
}

function exitCleanPauseMode(): void {
    clearRehideTimer();
    clearPrearmTimer();
    wakeAnchorX = null;
    wakeAnchorY = null;
    applyCleanPauseHidden(false);
}

function prearmCleanPause(): void {
    if (showUiOnPause || isPaused || !isPlayerRoute() || hasOpenPlayerOverlay()) return;
    pausedAt = performance.now();
    wakeAnchorX = lastMouseX;
    wakeAnchorY = lastMouseY;
    applyCleanPauseHidden(true);
    clearPrearmTimer();
    prearmTimer = setTimeout(() => {
        prearmTimer = null;
        if (!isPaused) {
            exitCleanPauseMode();
        }
    }, PREARM_VERIFY_MS);
}

function handlePlaybackPaused(paused: boolean): void {
    clearPrearmTimer();
    isPaused = paused;
    if (!isPlayerRoute()) {
        exitCleanPauseMode();
        return;
    }
    if (paused && !showUiOnPause) {
        enterCleanPauseMode();
    } else {
        exitCleanPauseMode();
    }
}

export function isShowUiOnPauseEnabled(): boolean {
    return readBoolStorage(STORAGE_KEYS.SHOW_UI_ON_PAUSE, true);
}

export function setShowUiOnPauseEnabledState(enabled: boolean): void {
    showUiOnPause = Boolean(enabled);
    writeBoolStorage(STORAGE_KEYS.SHOW_UI_ON_PAUSE, showUiOnPause);
    if (showUiOnPause) {
        exitCleanPauseMode();
    } else if (isPaused && isPlayerRoute()) {
        enterCleanPauseMode();
    }
    syncShowUiOnPauseSettingsUI();
}

export function syncShowUiOnPauseSettingsUI(): void {
    const checked = isShowUiOnPauseEnabled();
    const toggles = new Set<HTMLElement>();
    for (const id of [TOGGLE_ID, "nativeShowUiOnPauseToggle"]) {
        const el = document.getElementById(id);
        if (el) toggles.add(el);
    }
    document
        .querySelectorAll<HTMLElement>('[data-enhanced-pause-ui-toggle="true"]')
        .forEach((el) => toggles.add(el));
    for (const toggle of toggles) {
        toggle.classList.toggle("checked", checked);
        toggle.setAttribute("aria-checked", checked ? "true" : "false");
    }
}

function shouldHandleHtml5Video(): boolean {
    return !isEmbeddedMpvEnabled() || !getMpvPlaybackState().path;
}

export function setupPauseUiControl(): void {
    if (initialized) return;
    initialized = true;

    showUiOnPause = isShowUiOnPauseEnabled();
    ensureStyles();

    if (isEmbeddedMpvEnabled()) {
        isPaused = getMpvPlaybackState().paused;
        subscribeMpvPlayback((event, snap) => {
            if (event === "pause") {
                handlePlaybackPaused(true);
            } else if (event === "play" || event === "ended" || event === "load") {
                handlePlaybackPaused(false);
            } else if (event === "seeked" && snap.paused && !showUiOnPause && isPlayerRoute()) {
                scheduleRehideWhilePaused();
            }
        });
    }

    // HTML5 <video> fallback (keeps paused state accurate whenever HTML5 video is active)
    document.addEventListener(
        "pause",
        (e) => {
            if (e.target instanceof HTMLVideoElement && isPlayerRoute() && shouldHandleHtml5Video()) {
                handlePlaybackPaused(true);
            }
        },
        true
    );
    document.addEventListener(
        "play",
        (e) => {
            if (e.target instanceof HTMLVideoElement && shouldHandleHtml5Video()) {
                handlePlaybackPaused(false);
            }
        },
        true
    );
    document.addEventListener(
        "ended",
        (e) => {
            if (e.target instanceof HTMLVideoElement && shouldHandleHtml5Video()) {
                handlePlaybackPaused(false);
            }
        },
        true
    );
    document.addEventListener(
        "loadstart",
        (e) => {
            if (e.target instanceof HTMLVideoElement && shouldHandleHtml5Video()) {
                handlePlaybackPaused(false);
            }
        },
        true
    );
    document.addEventListener(
        "seeked",
        (e) => {
            if (
                e.target instanceof HTMLVideoElement &&
                e.target.paused &&
                !showUiOnPause &&
                isPlayerRoute() &&
                shouldHandleHtml5Video()
            ) {
                scheduleRehideWhilePaused();
            }
        },
        true
    );

    // Pre-arm clean pause on Space / K / MediaPlayPause so Stremio's HUD never flashes for even 1 frame
    window.addEventListener(
        "keydown",
        (e: KeyboardEvent) => {
            const activeEl = getDeepActiveElement();
            if (showUiOnPause || !isPlayerRoute() || isEditableTarget(e.target) || isEditableTarget(activeEl)) return;
            const noMods = !e.ctrlKey && !e.altKey && !e.metaKey;
            const isSpace = noMods && (e.code === "Space" || e.key === " ");
            const isKeyK = noMods && e.code === "KeyK";
            const isMediaPlayPause = e.code === "MediaPlayPause";
            if (!isPaused && !e.repeat) {
                if (
                    isMediaPlayPause ||
                    isKeyK ||
                    (isSpace && !isInteractiveFocusedControl(activeEl) && !isInteractiveFocusedControl(e.target instanceof Element ? e.target : null))
                ) {
                    prearmCleanPause();
                }
            } else if (isPaused && e.key === "Tab" && cleanPauseHidden) {
                applyCleanPauseHidden(false);
                scheduleRehideWhilePaused();
            }
        },
        true
    );

    // Pre-arm clean pause on direct video-surface click while playing (zero 1-frame flash!)
    document.addEventListener(
        "mousedown",
        (e: MouseEvent) => {
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
            if (showUiOnPause || e.button !== 0 || !isPlayerRoute()) return;
            // Ignore double-click fullscreen toggles and cancel any pending pre-arm from click #1
            if (e.detail >= 2) {
                clearPrearmTimer();
                if (!isPaused && cleanPauseHidden) {
                    exitCleanPauseMode();
                }
                return;
            }
            const path = typeof e.composedPath === "function" ? e.composedPath() : undefined;
            if (!isPaused && !isPointerOverInteractiveHud(e.target, path) && !hasOpenPlayerOverlay()) {
                const targetEl = e.target instanceof Element ? e.target : null;
                if (targetEl?.closest('[class*="player-container-"]')) {
                    prearmCleanPause();
                }
            }
        },
        true
    );

    // Hovering / entering the player window while paused shows UI; leaving the window hides UI immediately!
    document.documentElement?.addEventListener("mouseenter", (e: MouseEvent) => {
        pointerInsideWindow = true;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        if (showUiOnPause || !isPaused || !isPlayerRoute()) return;
        if (performance.now() - pausedAt < PAUSE_GRACE_MS) return;
        applyCleanPauseHidden(false);
        scheduleRehideWhilePaused();
    });

    document.documentElement?.addEventListener("mouseleave", () => {
        hideImmediatelyOnPointerLeave();
    });

    window.addEventListener("mouseout", (e: MouseEvent) => {
        if (e.relatedTarget === null) {
            hideImmediatelyOnPointerLeave();
        }
    });

    window.addEventListener("blur", () => {
        hideImmediatelyOnPointerLeave();
    });

    // Deliberate mouse movement while paused wakes UI; stillness or leaving window hides it cleanly
    document.addEventListener(
        "mousemove",
        (e: MouseEvent) => {
            pointerInsideWindow = true;
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
            if (showUiOnPause || !isPaused || !isPlayerRoute()) return;

            if (cleanPauseHidden) {
                if (performance.now() - pausedAt < PAUSE_GRACE_MS) {
                    wakeAnchorX = e.clientX;
                    wakeAnchorY = e.clientY;
                    return;
                }
                if (wakeAnchorX === null || wakeAnchorY === null) {
                    wakeAnchorX = e.clientX;
                    wakeAnchorY = e.clientY;
                    return;
                }
                const dx = e.clientX - wakeAnchorX;
                const dy = e.clientY - wakeAnchorY;
                if (Math.hypot(dx, dy) >= WAKE_MOVE_PX) {
                    applyCleanPauseHidden(false);
                    scheduleRehideWhilePaused();
                }
            } else {
                scheduleRehideWhilePaused();
            }
        },
        { passive: true, capture: true }
    );

    window.addEventListener("hashchange", () => {
        if (!isPlayerRoute()) {
            isPaused = false;
            exitCleanPauseMode();
        }
    });
}

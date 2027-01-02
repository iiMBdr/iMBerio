import { ipcRenderer } from "electron";
import { CHANNEL, ICONS, IPC_CHANNELS, SELECTORS, STORAGE_KEYS } from "../../constants";
import { getTitleBarTemplate } from "../../components/title-bar/titleBar";
import logger from "../../utils/logger";
import { isTrustedUserEvent } from "../utils/trustedEvents";

let transparencyStatusCache: boolean | null = null;
let globalListenersBound = false;
let isWindowMaximized = false;
let isWindowFullscreen = false;
let isDragging = false;
let mouseOffsetX = 0;
let mouseOffsetY = 0;
let lastMoveX = Number.NaN;
let lastMoveY = Number.NaN;

function updateAllMaximizeIcons(isMax: boolean): void {
    const paths = document.querySelectorAll(".title-bar #maximizeApp-btn svg path");
    paths.forEach((pathElement) => {
        pathElement.setAttribute("d", isMax ? ICONS.RESTORE : ICONS.MAXIMIZE);
    });
}

function ensureGlobalTitleBarListeners(): void {
    if (globalListenersBound) return;
    globalListenersBound = true;

    ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED, (_, isMax: boolean) => {
        isWindowMaximized = isMax;
        updateAllMaximizeIcons(isMax);
    });

    ipcRenderer.on(IPC_CHANNELS.FULLSCREEN_CHANGED, (_, isFullscreen: boolean) => {
        isWindowFullscreen = isFullscreen;
        document.body.classList.toggle('is-fullscreen', isFullscreen);
    });

    document.addEventListener("mousemove", (e: MouseEvent) => {
        if (!isDragging) return;

        const moveX = Math.round(e.screenX - mouseOffsetX);
        const moveY = Math.round(e.screenY - mouseOffsetY);
        if (moveX === lastMoveX && moveY === lastMoveY) return;
        lastMoveX = moveX;
        lastMoveY = moveY;

        ipcRenderer.send(IPC_CHANNELS.DRAG_WINDOW, moveX, moveY);
    });

    document.addEventListener("mouseup", () => {
        isDragging = false;
    });

    window.addEventListener("blur", () => {
        isDragging = false;
    });
}

export async function getTransparencyStatus(): Promise<boolean> {
    if (transparencyStatusCache === null) {
        transparencyStatusCache = await ipcRenderer.invoke(IPC_CHANNELS.GET_TRANSPARENCY_STATUS) as boolean;
        if (transparencyStatusCache) {
            ensureGlobalTitleBarListeners();
        }
    }
    return transparencyStatusCache ?? false;
}

export function setTransparencyStatusCache(enabled: boolean): void {
    transparencyStatusCache = Boolean(enabled);
}

export function addTitleBar(): void {
    const activeRoute = document.querySelector(SELECTORS.ROUTE_CONTAINER);
    if (!activeRoute || activeRoute.querySelector(".title-bar")) return;

    ensureGlobalTitleBarListeners();
    logger.info("Adding title bar...");
    activeRoute.insertAdjacentHTML("afterbegin", getTitleBarTemplate());

    const titleBar = activeRoute.querySelector(".title-bar") as HTMLElement;
    if (!titleBar) return;

    updateAllMaximizeIcons(isWindowMaximized);
    ipcRenderer.invoke(IPC_CHANNELS.IS_MAXIMIZED).then((isMax: boolean) => {
        isWindowMaximized = isMax;
        updateAllMaximizeIcons(isMax);
    }).catch(() => {});

    titleBar.querySelector("#minimizeApp-btn")?.addEventListener("click", (e) => {
        if (!isTrustedUserEvent(e)) return;
        ipcRenderer.send(IPC_CHANNELS.MINIMIZE_WINDOW);
    });

    titleBar.querySelector("#maximizeApp-btn")?.addEventListener("click", (e) => {
        if (!isTrustedUserEvent(e)) return;
        ipcRenderer.send(IPC_CHANNELS.MAXIMIZE_WINDOW);
    });

    titleBar.querySelector("#closeApp-btn")?.addEventListener("click", (e) => {
        if (!isTrustedUserEvent(e)) return;
        ipcRenderer.send(IPC_CHANNELS.CLOSE_WINDOW);
    });

    titleBar.addEventListener("mousedown", (e: MouseEvent) => {
        if (!isTrustedUserEvent(e)) return;
        e.stopPropagation();

        if ((e.target as HTMLElement).closest('.title-bar-buttons') || isWindowMaximized || isWindowFullscreen) {
            return;
        }

        isDragging = true;
        mouseOffsetX = e.screenX - window.screenX;
        mouseOffsetY = e.screenY - window.screenY;
        lastMoveX = window.screenX;
        lastMoveY = window.screenY;
        ipcRenderer.send(IPC_CHANNELS.DRAG_WINDOW_START);
    });

    titleBar.addEventListener("dblclick", (e: MouseEvent) => {
        if (!isTrustedUserEvent(e)) return;
        e.stopPropagation();

        if ((e.target as HTMLElement).closest('.title-bar-buttons')) return;
        ipcRenderer.send(IPC_CHANNELS.MAXIMIZE_WINDOW);
    });
}

let transparentTitleBarInitialized = false;

export type WindowControlsStyleId =
    | "neon-bars"
    | "win-default"
    | "win-adaptive"
    | "traffic"
    | "ghost-dots"
    | "glass-pill"
    | "underline";

export interface WindowControlsPreset {
    id: WindowControlsStyleId;
    name: string;
    tag: string;
}

export const WINDOW_CONTROLS_PRESETS: ReadonlyArray<WindowControlsPreset> = [
    { id: "neon-bars", name: "iMBerio Bars", tag: "Current" },
    { id: "win-default", name: "Windows Default", tag: "Default" },
    { id: "win-adaptive", name: "Windows Adaptive", tag: "OS Sync" },
    { id: "traffic", name: "macOS Lights", tag: "Classic" },
    { id: "ghost-dots", name: "Minimal Dots", tag: "Stealth" },
    { id: "glass-pill", name: "Glass Capsule", tag: "Modern" },
    { id: "underline", name: "Underline Glow", tag: "Minimal" },
];

const VALID_WC_STYLES = new Set<string>(WINDOW_CONTROLS_PRESETS.map((p) => p.id));

const WC_SVGS = {
    neon: {
        min: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="10.25" width="12" height="3.5" rx="1.75" fill="currentColor"></rect></svg>`,
        max: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="7 14.5 12 9.5 17 14.5"></polyline></svg>`,
        restore: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="7 9.5 12 14.5 17 9.5"></polyline></svg>`,
        close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><line x1="7.5" y1="7.5" x2="16.5" y2="16.5"></line><line x1="16.5" y1="7.5" x2="7.5" y2="16.5"></line></svg>`,
    },
    win: {
        min: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 6h10" stroke="currentColor" stroke-width="1.1"></path></svg>`,
        max: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="1" stroke="currentColor" stroke-width="1.1"></rect></svg>`,
        restore: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><rect x="1.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1.1"></rect><path d="M3.5 3.5V2.3c0-.44.36-.8.8-.8h5.4c.44 0 .8.36.8.8v5.4c0 .44-.36.8-.8.8H8.5" stroke="currentColor" stroke-width="1.1"></path></svg>`,
        close: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"></path></svg>`,
    },
    traffic: {
        min: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"></path></svg>`,
        max: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5v7M2.5 6h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"></path></svg>`,
        restore: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9l6-6M5.2 3H9v3.8M6.8 9H3V5.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`,
        close: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"></path></svg>`,
    },
    clean: {
        min: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path></svg>`,
        max: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="2" stroke="currentColor" stroke-width="1.7"></rect></svg>`,
        restore: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3" y="5" width="7.5" height="7.5" rx="1.6" stroke="currentColor" stroke-width="1.6"></rect><path d="M5.5 5V4.2A1.7 1.7 0 0 1 7.2 2.5h4.6a1.7 1.7 0 0 1 1.7 1.7v4.6a1.7 1.7 0 0 1-1.7 1.7h-.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path></svg>`,
        close: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path></svg>`,
    },
};

export function getWindowControlsStyle(): WindowControlsStyleId {
    try {
        const stored = localStorage.getItem(STORAGE_KEYS.WINDOW_CONTROLS_STYLE);
        if (stored && VALID_WC_STYLES.has(stored)) {
            return stored as WindowControlsStyleId;
        }
    } catch {
        // Ignore storage read failures
    }
    return "neon-bars";
}

export function isCustomWindowsTitleBarActive(): boolean {
    return transparentTitleBarInitialized || Boolean(document.getElementById("enhanced-win-titlebar"));
}

function renderControlButtonsInner(styleId: WindowControlsStyleId, isMax: boolean): string {
    const maxLabel = isMax ? "Restore" : "Maximize";
    if (styleId === "neon-bars") {
        const ic = WC_SVGS.neon;
        return `
            <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-bar"></span><span class="enhanced-wc-body"></span><span class="enhanced-wc-icon">${ic.min}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-bar"></span><span class="enhanced-wc-body"></span><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-bar"></span><span class="enhanced-wc-body"></span><span class="enhanced-wc-icon">${ic.close}</span></button>
        `;
    }
    if (styleId === "win-default" || styleId === "win-adaptive") {
        const ic = WC_SVGS.win;
        return `
            <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-icon">${ic.min}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-icon">${ic.close}</span></button>
        `;
    }
    if (styleId === "traffic") {
        const ic = WC_SVGS.traffic;
        return `
            <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-icon">${ic.min}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-icon">${ic.close}</span></button>
        `;
    }
    if (styleId === "ghost-dots") {
        const ic = WC_SVGS.clean;
        return `
            <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-dot"></span><span class="enhanced-wc-icon">${ic.min}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-dot"></span><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-dot"></span><span class="enhanced-wc-icon">${ic.close}</span></button>
        `;
    }
    if (styleId === "glass-pill") {
        const ic = WC_SVGS.clean;
        return `
            <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-icon">${ic.min}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span></button>
            <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-icon">${ic.close}</span></button>
        `;
    }
    const ic = WC_SVGS.clean;
    return `
        <button type="button" class="enhanced-wc-btn enhanced-wc-min" data-wc-action="min" aria-label="Minimize"><span class="enhanced-wc-icon">${ic.min}</span><span class="enhanced-wc-line"></span></button>
        <button type="button" class="enhanced-wc-btn enhanced-wc-max" data-wc-action="max" aria-label="${maxLabel}"><span class="enhanced-wc-icon">${isMax ? ic.restore : ic.max}</span><span class="enhanced-wc-line"></span></button>
        <button type="button" class="enhanced-wc-btn enhanced-wc-close" data-wc-action="close" aria-label="Close"><span class="enhanced-wc-icon">${ic.close}</span><span class="enhanced-wc-line"></span></button>
    `;
}

export function renderWindowControlsStripHTML(
    styleId: WindowControlsStyleId,
    isMax = false,
    extraClass = ""
): string {
    const cls = `enhanced-wc-strip enhanced-wc-style-${styleId}${extraClass ? ` ${extraClass}` : ""}`;
    return `<div class="${cls}">${renderControlButtonsInner(styleId, isMax)}</div>`;
}

function renderLiveControls(styleId: WindowControlsStyleId): void {
    document.documentElement.setAttribute("data-wc-style", styleId);
    const controls = document.getElementById("enhanced-win-controls");
    if (!controls) return;
    controls.className = `enhanced-wc-strip enhanced-wc-style-${styleId}`;
    controls.setAttribute("data-wc-style", styleId);
    controls.innerHTML = renderControlButtonsInner(styleId, isWindowMaximized);
}

export function applyWindowControlsStyle(styleId: WindowControlsStyleId): void {
    const valid: WindowControlsStyleId = VALID_WC_STYLES.has(styleId) ? styleId : "neon-bars";
    try {
        localStorage.setItem(STORAGE_KEYS.WINDOW_CONTROLS_STYLE, valid);
    } catch {
        // Ignore storage write errors
    }
    renderLiveControls(valid);
    window.dispatchEvent(new CustomEvent("imberio:wc-style-changed", { detail: { styleId: valid } }));
}

function syncCustomMaxButtonIcon(isMax: boolean): void {
    isWindowMaximized = isMax;
    renderLiveControls(getWindowControlsStyle());
}

export function setupTransparentWindowsTitleBar(): void {
    if (process.platform !== "win32" || transparentTitleBarInitialized) return;
    transparentTitleBarInitialized = true;

    const applyFullscreenClass = (fs: boolean) => {
        isWindowFullscreen = fs;
        document.documentElement.classList.toggle("is-fullscreen", fs);
        document.body?.classList.toggle("is-fullscreen", fs);
    };

    ipcRenderer.on(IPC_CHANNELS.FULLSCREEN_CHANGED, (_, isFullscreen: boolean) => {
        applyFullscreenClass(Boolean(isFullscreen));
    });

    ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED, (_, isMax: boolean) => {
        syncCustomMaxButtonIcon(Boolean(isMax));
    });

    if (!document.getElementById("enhanced-win-titlebar-style")) {
        const style = document.createElement("style");
        style.id = "enhanced-win-titlebar-style";
        style.textContent = `
            html.enhanced-win-titlebar-active:not(.is-fullscreen) {
                --safe-area-inset-top: 32px !important;
            }
            html.enhanced-win-titlebar-active.is-fullscreen {
                --safe-area-inset-top: 0px !important;
            }
            #enhanced-win-titlebar {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                height: 32px;
                z-index: 9998;
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding-left: 14px;
                box-sizing: border-box;
                background: transparent !important;
                -webkit-app-region: drag;
                user-select: none;
                pointer-events: auto;
            }
            #enhanced-win-titlebar-label {
                font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
                font-size: 12px;
                font-weight: 500;
                letter-spacing: 0.01em;
                color: rgba(255, 255, 255, 0.86);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                pointer-events: none;
            }
            #enhanced-win-controls {
                -webkit-app-region: no-drag;
            }

            /* Shared Window Control Strip Base (live titlebar + Settings visualizer) */
            .enhanced-wc-strip {
                display: inline-flex;
                align-items: stretch;
                flex-shrink: 0;
                user-select: none;
            }
            .enhanced-wc-strip.is-mini {
                zoom: 0.78;
            }
            .enhanced-wc-strip.is-card-mini {
                zoom: 0.9;
            }
            .enhanced-wc-btn {
                position: relative;
                padding: 0;
                margin: 0;
                border: 0;
                background: transparent;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                outline: none;
                -webkit-app-region: no-drag;
            }
            .enhanced-wc-icon {
                display: flex;
                align-items: center;
                justify-content: center;
                pointer-events: none;
            }
            .enhanced-wc-icon svg {
                width: 100%;
                height: 100%;
                display: block;
            }

            /* 1. iMBerio Bars (Current) */
            .enhanced-wc-style-neon-bars { height: 32px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-btn { width: 46px; height: 32px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-bar {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                height: 5px;
                background: var(--wc-color);
                transition: opacity 0.14s ease, border-radius 0.14s ease;
                pointer-events: none;
                z-index: 2;
            }
            .enhanced-wc-style-neon-bars .enhanced-wc-min .enhanced-wc-bar { border-bottom-left-radius: 5px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-close .enhanced-wc-bar { border-top-right-radius: 7px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-body {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                height: 30px;
                background: var(--wc-hover-bg);
                border-bottom-left-radius: 6px;
                border-bottom-right-radius: 6px;
                opacity: 0;
                transition: opacity 0.14s ease;
                pointer-events: none;
                z-index: 1;
            }
            .enhanced-wc-style-neon-bars .enhanced-wc-close .enhanced-wc-body { border-top-right-radius: 7px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-icon {
                position: relative;
                z-index: 3;
                margin-top: 3px;
                width: 16px;
                height: 16px;
                color: var(--wc-color);
                opacity: 0;
                transform: translateY(-2px);
                transition: opacity 0.14s ease, transform 0.14s ease;
            }
            .enhanced-wc-style-neon-bars .enhanced-wc-min {
                --wc-color: #0099f7;
                --wc-hover-bg: rgba(0, 153, 247, 0.17);
            }
            .enhanced-wc-style-neon-bars .enhanced-wc-max {
                --wc-color: #a480f2;
                --wc-hover-bg: rgba(164, 128, 242, 0.19);
            }
            .enhanced-wc-style-neon-bars .enhanced-wc-close {
                --wc-color: #f778b0;
                --wc-hover-bg: rgba(247, 120, 176, 0.2);
            }
            .enhanced-wc-style-neon-bars:hover .enhanced-wc-btn:not(:hover) .enhanced-wc-bar { opacity: 0.36; }
            .enhanced-wc-style-neon-bars .enhanced-wc-btn:hover .enhanced-wc-bar { opacity: 1; }
            .enhanced-wc-style-neon-bars .enhanced-wc-min:hover .enhanced-wc-bar { border-bottom-left-radius: 4px; }
            .enhanced-wc-style-neon-bars .enhanced-wc-btn:hover .enhanced-wc-body { opacity: 1; }
            .enhanced-wc-style-neon-bars .enhanced-wc-btn:hover .enhanced-wc-icon { opacity: 1; transform: translateY(0); }
            .enhanced-wc-style-neon-bars .enhanced-wc-btn:active .enhanced-wc-body { filter: brightness(1.22); }

            /* 2. Windows Default */
            .enhanced-wc-style-win-default { height: 32px; }
            .enhanced-wc-style-win-default .enhanced-wc-btn {
                width: 46px;
                height: 32px;
                color: rgba(255, 255, 255, 0.86);
                transition: background-color 0.11s ease, color 0.11s ease;
            }
            .enhanced-wc-style-win-default .enhanced-wc-icon { width: 11px; height: 11px; }
            .enhanced-wc-style-win-default .enhanced-wc-btn:hover { background: rgba(255, 255, 255, 0.09); color: #fff; }
            .enhanced-wc-style-win-default .enhanced-wc-close:hover { background: #e81123; color: #fff; }
            .enhanced-wc-style-win-default .enhanced-wc-btn:active { filter: brightness(0.92); }

            /* 2b. Windows Adaptive (Live OS Dark/Light + Windows AccentColor + Focus Dim) */
            .enhanced-wc-style-win-adaptive {
                --wc-adp-fg: rgba(255, 255, 255, 0.9);
                --wc-adp-fg-dim: rgba(255, 255, 255, 0.44);
                --wc-adp-hover: rgba(255, 255, 255, 0.09);
                --wc-adp-active: rgba(255, 255, 255, 0.055);
                height: 32px;
            }
            @supports (background: color-mix(in srgb, AccentColor 22%, transparent)) {
                .enhanced-wc-style-win-adaptive {
                    --wc-adp-hover: color-mix(in srgb, AccentColor 22%, rgba(255, 255, 255, 0.08));
                    --wc-adp-active: color-mix(in srgb, AccentColor 32%, rgba(255, 255, 255, 0.05));
                }
            }
            html[data-wc-style="win-adaptive"][data-wc-os-mode="light"] #enhanced-win-titlebar {
                background: rgba(243, 243, 243, 0.92) !important;
                border-bottom: 1px solid rgba(0, 0, 0, 0.08);
                backdrop-filter: blur(20px) saturate(1.4);
            }
            @supports (background: color-mix(in srgb, AccentColor 7%, white)) {
                html[data-wc-style="win-adaptive"][data-wc-os-mode="light"] #enhanced-win-titlebar {
                    background: color-mix(in srgb, AccentColor 7%, rgba(243, 243, 243, 0.92)) !important;
                }
            }
            html[data-wc-style="win-adaptive"][data-wc-os-mode="light"] #enhanced-win-titlebar-label {
                color: rgba(0, 0, 0, 0.88);
            }
            html[data-wc-style="win-adaptive"][data-wc-focus="0"] #enhanced-win-titlebar-label {
                opacity: 0.48;
            }
            html[data-wc-style="win-adaptive"][data-wc-os-mode="light"] #enhanced-win-controls.enhanced-wc-style-win-adaptive {
                --wc-adp-fg: rgba(0, 0, 0, 0.88);
                --wc-adp-fg-dim: rgba(0, 0, 0, 0.42);
                --wc-adp-hover: rgba(0, 0, 0, 0.06);
                --wc-adp-active: rgba(0, 0, 0, 0.04);
            }
            @supports (background: color-mix(in srgb, AccentColor 16%, transparent)) {
                html[data-wc-style="win-adaptive"][data-wc-os-mode="light"] #enhanced-win-controls.enhanced-wc-style-win-adaptive {
                    --wc-adp-hover: color-mix(in srgb, AccentColor 16%, rgba(0, 0, 0, 0.055));
                    --wc-adp-active: color-mix(in srgb, AccentColor 24%, rgba(0, 0, 0, 0.04));
                }
            }
            .enhanced-wc-style-win-adaptive .enhanced-wc-btn {
                width: 46px;
                height: 32px;
                color: var(--wc-adp-fg);
                transition: background-color 0.1s ease, color 0.1s ease;
            }
            html[data-wc-style="win-adaptive"][data-wc-focus="0"] #enhanced-win-controls.enhanced-wc-style-win-adaptive .enhanced-wc-btn {
                color: var(--wc-adp-fg-dim);
            }
            .enhanced-wc-style-win-adaptive .enhanced-wc-icon { width: 10px; height: 10px; }
            .enhanced-wc-style-win-adaptive .enhanced-wc-btn:hover { background: var(--wc-adp-hover); color: var(--wc-adp-fg); }
            .enhanced-wc-style-win-adaptive .enhanced-wc-btn:active { background: var(--wc-adp-active); }
            .enhanced-wc-style-win-adaptive .enhanced-wc-close:hover { background: #c42b1c; color: #fff; }
            .enhanced-wc-style-win-adaptive .enhanced-wc-close:active { background: #b32618; color: #fff; }

            /* 3. macOS Traffic Lights */
            .enhanced-wc-style-traffic {
                height: 32px;
                align-items: center;
                gap: 8px;
                padding-right: 12px;
            }
            .enhanced-wc-style-traffic .enhanced-wc-btn {
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: var(--wc-color);
                box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.28);
                transition: transform 0.13s ease, filter 0.13s ease;
            }
            .enhanced-wc-style-traffic .enhanced-wc-min { --wc-color: #ffbd2e; }
            .enhanced-wc-style-traffic .enhanced-wc-max { --wc-color: #28c840; }
            .enhanced-wc-style-traffic .enhanced-wc-close { --wc-color: #ff5f57; }
            .enhanced-wc-style-traffic .enhanced-wc-icon {
                width: 9px;
                height: 9px;
                color: rgba(28, 12, 12, 0.84);
                opacity: 0;
                transition: opacity 0.11s ease;
            }
            .enhanced-wc-style-traffic:hover .enhanced-wc-icon { opacity: 1; }
            .enhanced-wc-style-traffic .enhanced-wc-btn:hover { transform: scale(1.1); filter: brightness(1.06); }
            .enhanced-wc-style-traffic .enhanced-wc-btn:active { transform: scale(0.96); }

            /* 4. Minimal Dots */
            .enhanced-wc-style-ghost-dots {
                height: 32px;
                align-items: center;
                gap: 6px;
                padding-right: 10px;
            }
            .enhanced-wc-style-ghost-dots .enhanced-wc-btn {
                width: 24px;
                height: 24px;
                border-radius: 50%;
                transition: background-color 0.15s ease;
            }
            .enhanced-wc-style-ghost-dots .enhanced-wc-dot {
                position: absolute;
                width: 7px;
                height: 7px;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.34);
                transition: opacity 0.14s ease, transform 0.14s ease;
                pointer-events: none;
            }
            .enhanced-wc-style-ghost-dots .enhanced-wc-icon {
                width: 12px;
                height: 12px;
                color: var(--wc-color);
                opacity: 0;
                transform: scale(0.65);
                transition: opacity 0.14s ease, transform 0.14s ease;
            }
            .enhanced-wc-style-ghost-dots .enhanced-wc-min { --wc-color: #38bdf8; --wc-hover-bg: rgba(56, 189, 248, 0.18); }
            .enhanced-wc-style-ghost-dots .enhanced-wc-max { --wc-color: #a78bfa; --wc-hover-bg: rgba(167, 139, 250, 0.2); }
            .enhanced-wc-style-ghost-dots .enhanced-wc-close { --wc-color: #fb7185; --wc-hover-bg: rgba(251, 113, 133, 0.22); }
            .enhanced-wc-style-ghost-dots .enhanced-wc-btn:hover { background: var(--wc-hover-bg); }
            .enhanced-wc-style-ghost-dots .enhanced-wc-btn:hover .enhanced-wc-dot { opacity: 0; transform: scale(1.6); }
            .enhanced-wc-style-ghost-dots .enhanced-wc-btn:hover .enhanced-wc-icon { opacity: 1; transform: scale(1); }

            /* 5. Glass Capsule */
            .enhanced-wc-style-glass-pill {
                height: 26px;
                align-items: center;
                gap: 3px;
                margin: 3px 8px 3px 0;
                padding: 0 4px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.09);
                box-sizing: border-box;
            }
            .enhanced-wc-style-glass-pill .enhanced-wc-btn {
                width: 24px;
                height: 20px;
                border-radius: 999px;
                color: rgba(255, 255, 255, 0.74);
                transition: background-color 0.14s ease, color 0.14s ease;
            }
            .enhanced-wc-style-glass-pill .enhanced-wc-icon { width: 12px; height: 12px; }
            .enhanced-wc-style-glass-pill .enhanced-wc-min:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
            .enhanced-wc-style-glass-pill .enhanced-wc-max:hover { background: rgba(139, 92, 246, 0.34); color: #ede9fe; }
            .enhanced-wc-style-glass-pill .enhanced-wc-close:hover { background: rgba(244, 63, 94, 0.82); color: #fff; }

            /* 6. Underline Glow */
            .enhanced-wc-style-underline { height: 32px; }
            .enhanced-wc-style-underline .enhanced-wc-btn {
                width: 42px;
                height: 32px;
                color: rgba(255, 255, 255, 0.64);
                transition: color 0.14s ease, background-color 0.14s ease;
            }
            .enhanced-wc-style-underline .enhanced-wc-icon { width: 12px; height: 12px; }
            .enhanced-wc-style-underline .enhanced-wc-line {
                position: absolute;
                bottom: 4px;
                left: 50%;
                width: 0;
                height: 2.5px;
                border-radius: 999px;
                background: var(--wc-color);
                transform: translateX(-50%);
                box-shadow: 0 0 8px var(--wc-color);
                transition: width 0.16s cubic-bezier(0.16, 1, 0.3, 1);
                pointer-events: none;
            }
            .enhanced-wc-style-underline .enhanced-wc-min { --wc-color: #38bdf8; }
            .enhanced-wc-style-underline .enhanced-wc-max { --wc-color: #a78bfa; }
            .enhanced-wc-style-underline .enhanced-wc-close { --wc-color: #fb7185; }
            .enhanced-wc-style-underline .enhanced-wc-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.045); }
            .enhanced-wc-style-underline .enhanced-wc-btn:hover .enhanced-wc-line { width: 18px; }

            html.is-fullscreen #enhanced-win-titlebar,
            body.is-fullscreen #enhanced-win-titlebar {
                display: none !important;
            }
        `;
        document.head.appendChild(style);
    }

    if (!document.getElementById("enhanced-win-titlebar") && document.body) {
        const bar = document.createElement("div");
        bar.id = "enhanced-win-titlebar";

        const label = document.createElement("span");
        label.id = "enhanced-win-titlebar-label";
        label.textContent = CHANNEL.appName;
        bar.appendChild(label);

        const controls = document.createElement("div");
        controls.id = "enhanced-win-controls";
        controls.addEventListener("click", (e) => {
            const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-wc-action]");
            const action = btn?.getAttribute("data-wc-action");
            if (!action) return;
            e.preventDefault();
            e.stopPropagation();
            if (action === "min") ipcRenderer.send(IPC_CHANNELS.MINIMIZE_WINDOW);
            else if (action === "max") ipcRenderer.send(IPC_CHANNELS.MAXIMIZE_WINDOW);
            else if (action === "close") ipcRenderer.send(IPC_CHANNELS.CLOSE_WINDOW);
        });

        bar.appendChild(controls);
        document.body.prepend(bar);
        renderLiveControls(getWindowControlsStyle());

        ipcRenderer.invoke(IPC_CHANNELS.IS_MAXIMIZED).then((isMax: boolean) => {
            syncCustomMaxButtonIcon(Boolean(isMax));
        }).catch(() => {});
    }
    if (typeof window.matchMedia === "function") {
        const lightMedia = window.matchMedia("(prefers-color-scheme: light)");
        const syncOsMode = () => {
            document.documentElement.setAttribute("data-wc-os-mode", lightMedia.matches ? "light" : "dark");
        };
        syncOsMode();
        lightMedia.addEventListener("change", syncOsMode);
    } else {
        document.documentElement.setAttribute("data-wc-os-mode", "dark");
    }
    const syncFocusAttr = (focused: boolean) => {
        document.documentElement.setAttribute("data-wc-focus", focused ? "1" : "0");
    };
    syncFocusAttr(document.hasFocus());
    window.addEventListener("focus", () => syncFocusAttr(true));
    window.addEventListener("blur", () => syncFocusAttr(false));

    document.documentElement.classList.add("enhanced-win-titlebar-active");
    window.dispatchEvent(new CustomEvent("imberio:wc-titlebar-ready"));
}
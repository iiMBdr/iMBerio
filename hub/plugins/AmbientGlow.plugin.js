/**
 * @name Ambient Glow
 * @description Replaces cinema black bars on top, bottom, and sides with a clear, real-time immersive ambient extension flowing seamlessly from the active video frame.
 * @version 1.2.0
 * @author iiMBdr
 * @default false
 * @changelog Fixed slider dragging getting stuck (eliminated mid-drag popover rebuild & IPC storm) and completely rewrote cinema bar detection with mathematical-first locking, strict sharp-edge baked-bar verification, and monotonic high-watermark anti-blink protection so the glow never invades the video.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/AmbientGlow.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioAmbientGlowCleanup === "function") {
        try { window.__imberioAmbientGlowCleanup(); } catch {}
    }

    const PLUGIN_FILENAME = "AmbientGlow.plugin.js";
    const PLUGIN_BASE = "AmbientGlow";
    const STORAGE_KEY = "imberio_ambient_glow_prefs_v2";
    const STYLE_ID = "imberio-ambient-glow-style";
    const CANVAS_ID = "imberio-ambient-glow-canvas";
    const BTN_ID = "imberio-ambient-glow-btn";
    const POPOVER_ID = "imberio-ambient-glow-popover";
    const OSD_ID = "imberio-ambient-glow-osd";

    // Fine-resolution bar scan (162px vertical -> ~6px accuracy at 1080p!) + crisp GPU extension buffers (384x216)
    const SW = 288;
    const SH = 162;
    const GW = 384;
    const GH = 216;
    const PAD = 28;
    const BW = GW + PAD * 2;
    const BH = GH + PAD * 2;
    const FRAME_INTERVAL_MS = 24; // ~42fps captures every 24/30fps film frame smoothly
    const BAR_SCAN_INTERVAL_MS = 180;

    const PRESETS = {
        clear: { intensity: 0.92, blur: 0.14, vibrance: 1.15, smoothness: 0.20, falloff: 0.24 },
        cinema: { intensity: 0.86, blur: 0.26, vibrance: 1.24, smoothness: 0.30, falloff: 0.38 },
        vivid: { intensity: 0.95, blur: 0.24, vibrance: 1.50, smoothness: 0.26, falloff: 0.28 },
        dreamy: { intensity: 0.78, blur: 0.74, vibrance: 1.42, smoothness: 0.66, falloff: 0.48 },
    };

    const DEFAULT_PREFS = {
        enabled: true,
        preset: "cinema",
        intensity: 0.86,
        blur: 0.26,
        vibrance: 1.24,
        smoothness: 0.30,
        falloff: 0.38,
        detectBakedBars: true,
        subtitleSafe: true,
        edgeAuraOnFullFrame: false,
        blendMode: "lighten", // "lighten" (zero-seam + subtitle-safe) | "screen" | "normal"
        showPlayerButton: true,
        shortcutEnabled: true,
    };

    const GLOW_ICON_SVG = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="6.5" width="18" height="11" rx="2.2"/>
            <path d="M7.5 3.2h9" opacity="0.85"/>
            <path d="M7.5 20.8h9" opacity="0.85"/>
            <path d="M12 10l.85 1.7 1.75.3-1.3 1.25.3 1.75L12 14.1l-1.6.9.3-1.75-1.3-1.25 1.75-.3L12 10z" fill="currentColor" stroke="none"/>
        </svg>
    `;

    let alive = true;
    let prefs = loadPrefs();
    let rafId = 0;
    let lastFrameAt = 0;
    let lastBarScanAt = 0;
    let snapNextFrame = true;
    let popoverOpen = false;
    let isDraggingSlider = false;
    let suppressOnSavedUntil = 0;
    let sliderPreviewRaf = 0;
    let osdTimer = null;
    let domObserver = null;
    let btnSyncRaf = 0;

    // Playback & MPV metadata state
    let isPaused = false;
    let subActive = false;
    let mpvCurrentPath = "";
    let mpvVideoParams = null;
    let mpvPanscan = 0;
    let mpvVideoZoom = 0;
    let mpvKeepAspect = true;
    const mpvUnsubs = [];
    const playerUnsubs = [];

    // Bar detection state (normalized [0..0.32] fractions of frame W/H)
    const curBars = { top: 0, bottom: 0, left: 0, right: 0 };
    const lockedBaked = { top: 0, bottom: 0, left: 0, right: 0 };
    // High-watermark: smallest bar depth proven to contain real lit video in this file (1 = unproven)
    const provenMinBar = { tb: 1, lr: 1 };
    const growStreak = { tb: 0, lr: 0, tbCand: 0, lrCand: 0 };
    const shrinkStreak = { tb: 0, lr: 0 };
    const lastMathBars = { top: 0, bottom: 0, left: 0, right: 0 };
    let visibilityAlpha = 0;
    let activeMountMode = ""; // "mpv" | "html5" | ""
    let activeSourceKind = "";
    let lastClipPath = "";

    // Sample buffer (288x162): fine bar-edge detection + crisp GPU extension source
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = SW;
    sampleCanvas.height = SH;
    const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true, alpha: false });

    const rawGlowCanvas = document.createElement("canvas");
    rawGlowCanvas.width = GW;
    rawGlowCanvas.height = GH;
    const rawGlowCtx = rawGlowCanvas.getContext("2d", { alpha: false });

    const smoothCanvas = document.createElement("canvas");
    smoothCanvas.width = GW;
    smoothCanvas.height = GH;
    const smoothCtx = smoothCanvas.getContext("2d", { alpha: false });

    const padCanvas = document.createElement("canvas");
    padCanvas.width = BW;
    padCanvas.height = BH;
    const padCtx = padCanvas.getContext("2d", { alpha: false });

    // Dual-depth progressive blur buffers: crisp near video edge -> soft ambient toward bezel
    const nearBlurCanvas = document.createElement("canvas");
    nearBlurCanvas.width = BW;
    nearBlurCanvas.height = BH;
    const nearBlurCtx = nearBlurCanvas.getContext("2d", { alpha: false });

    const farBlurCanvas = document.createElement("canvas");
    farBlurCanvas.width = BW;
    farBlurCanvas.height = BH;
    const farBlurCtx = farBlurCanvas.getContext("2d", { alpha: false });

    const farMaskCanvas = document.createElement("canvas");
    farMaskCanvas.width = GW;
    farMaskCanvas.height = GH;
    const farMaskCtx = farMaskCanvas.getContext("2d", { alpha: true });

    let displayCanvas = null;
    let displayCtx = null;

    function clamp(v, lo, hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    function getScopedSettingsBridge() {
        try {
            if (typeof StremioEnhancedAPI !== "undefined" && StremioEnhancedAPI && StremioEnhancedAPI !== window.StremioEnhancedAPI) {
                return {
                    register: (schema) => StremioEnhancedAPI.registerSettings?.(schema),
                    get: (key) => StremioEnhancedAPI.getSetting?.(key),
                    save: (key, val) => StremioEnhancedAPI.saveSetting?.(key, val),
                    onSaved: (cb) => StremioEnhancedAPI.onSettingsSaved?.(cb),
                };
            }
            const raw = window.StremioEnhancedAPI;
            if (raw && typeof raw.registerSettings === "function") {
                return {
                    register: (schema) => raw.registerSettings(PLUGIN_BASE, schema),
                    get: (key) => raw.getSetting(PLUGIN_BASE, key),
                    save: (key, val) => raw.saveSetting(PLUGIN_BASE, key, val),
                    onSaved: (cb) => raw.onSettingsSaved(PLUGIN_BASE, cb),
                };
            }
        } catch {}
        return null;
    }

    function loadPrefs() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    return { ...DEFAULT_PREFS, ...parsed };
                }
            }
        } catch {}
        return { ...DEFAULT_PREFS };
    }

    function savePrefsLocalOnly() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
        } catch {}
    }

    function savePrefs(syncSettingsBridge = false) {
        savePrefsLocalOnly();
        if (!syncSettingsBridge) return;
        try {
            const bridge = getScopedSettingsBridge();
            if (bridge) {
                suppressOnSavedUntil = Date.now() + 900;
                if (prefs.preset && PRESETS[prefs.preset]) {
                    Promise.resolve(bridge.save("preset", prefs.preset)).catch(() => {});
                }
                Promise.resolve(bridge.save("detectBakedBars", Boolean(prefs.detectBakedBars))).catch(() => {});
                Promise.resolve(bridge.save("subtitleSafe", Boolean(prefs.subtitleSafe))).catch(() => {});
                Promise.resolve(bridge.save("edgeAuraOnFullFrame", Boolean(prefs.edgeAuraOnFullFrame))).catch(() => {});
                Promise.resolve(bridge.save("showPlayerButton", Boolean(prefs.showPlayerButton))).catch(() => {});
                Promise.resolve(bridge.save("shortcutEnabled", Boolean(prefs.shortcutEnabled))).catch(() => {});
            }
        } catch {}
    }

    function isPlayerRoute() {
        const hash = String(window.location.hash || "");
        if (hash.startsWith("#/player") || hash.includes("/player/")) return true;
        return Boolean(document.querySelector('[class*="player-container"]'));
    }

    function isEditableTarget(target) {
        if (!(target instanceof HTMLElement)) return false;
        const tag = target.tagName.toLowerCase();
        return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
    }

    function resetBarState() {
        curBars.top = 0;
        curBars.bottom = 0;
        curBars.left = 0;
        curBars.right = 0;
        lockedBaked.top = 0;
        lockedBaked.bottom = 0;
        lockedBaked.left = 0;
        lockedBaked.right = 0;
        provenMinBar.tb = 1;
        provenMinBar.lr = 1;
        lastMathBars.top = 0;
        lastMathBars.bottom = 0;
        lastMathBars.left = 0;
        lastMathBars.right = 0;
        growStreak.tb = 0;
        growStreak.lr = 0;
        growStreak.tbCand = 0;
        growStreak.lrCand = 0;
        shrinkStreak.tb = 0;
        shrinkStreak.lr = 0;
        visibilityAlpha = 0;
        snapNextFrame = true;
    }

    // -------------------- Styles --------------------
    function ensureStyles() {
        if (document.getElementById(STYLE_ID) || !document.head) return;
        const st = document.createElement("style");
        st.id = STYLE_ID;
        st.textContent = `
            #${CANVAS_ID} {
                pointer-events: none !important;
                user-select: none !important;
                display: none;
                will-change: opacity;
            }
            #${BTN_ID} {
                position: relative;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                transition: transform 0.14s ease, color 0.16s ease, filter 0.16s ease;
            }
            #${BTN_ID} svg {
                width: 1.5rem;
                height: 1.5rem;
                display: block;
                pointer-events: none;
            }
            #${BTN_ID}.is-active {
                color: #b79eff !important;
                filter: drop-shadow(0 0 8px rgba(139, 92, 246, 0.72));
            }
            #${BTN_ID}:hover {
                transform: scale(1.07);
            }
            #${POPOVER_ID} {
                position: fixed;
                z-index: 2147483200;
                width: 304px;
                padding: 14px 16px 15px;
                border-radius: 16px;
                background: rgba(14, 12, 26, 0.84);
                backdrop-filter: blur(22px) saturate(1.35);
                -webkit-backdrop-filter: blur(22px) saturate(1.35);
                -webkit-app-region: no-drag;
                border: 1px solid rgba(167, 139, 250, 0.34);
                box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72), 0 0 22px rgba(123, 91, 245, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                color: rgba(255, 255, 255, 0.94);
                font-family: inherit;
                user-select: none;
                display: none;
                flex-direction: column;
                gap: 11px;
                animation: imberioAgPopIn 0.14s ease-out;
            }
            @keyframes imberioAgPopIn {
                from { opacity: 0; transform: translateY(6px) scale(0.98); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            #${POPOVER_ID} .ag-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
            }
            #${POPOVER_ID} .ag-title-wrap {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 0.92rem;
                font-weight: 700;
                letter-spacing: 0.01em;
            }
            #${POPOVER_ID} .ag-title-dot {
                width: 8px;
                height: 8px;
                border-radius: 50%;
                background: #a78bfa;
                box-shadow: 0 0 10px #8b5cf6;
            }
            #${POPOVER_ID} .ag-title-dot.is-off {
                background: rgba(255, 255, 255, 0.28);
                box-shadow: none;
            }
            #${POPOVER_ID} .ag-switch {
                position: relative;
                width: 40px;
                height: 22px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(255, 255, 255, 0.12);
                cursor: pointer;
                padding: 0;
                transition: background 0.18s ease, border-color 0.18s ease;
                flex-shrink: 0;
            }
            #${POPOVER_ID} .ag-switch.is-on {
                background: linear-gradient(135deg, #8b5cf6, #6d28d9);
                border-color: rgba(196, 181, 253, 0.55);
                box-shadow: 0 0 12px rgba(139, 92, 246, 0.45);
            }
            #${POPOVER_ID} .ag-switch::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 16px;
                height: 16px;
                border-radius: 50%;
                background: #fff;
                transition: transform 0.18s ease;
            }
            #${POPOVER_ID} .ag-switch.is-on::after {
                transform: translateX(18px);
            }
            #${POPOVER_ID} .ag-presets {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 5px;
            }
            #${POPOVER_ID} .ag-preset-btn {
                border: 1px solid rgba(255, 255, 255, 0.10);
                background: rgba(255, 255, 255, 0.05);
                color: rgba(255, 255, 255, 0.78);
                border-radius: 999px;
                padding: 5px 6px;
                font-size: 0.74rem;
                font-weight: 600;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            #${POPOVER_ID} .ag-preset-btn:hover {
                background: rgba(167, 139, 250, 0.16);
                color: #fff;
            }
            #${POPOVER_ID} .ag-preset-btn.is-active {
                background: rgba(123, 91, 245, 0.34);
                border-color: rgba(167, 139, 250, 0.72);
                color: #fff;
            }
            #${POPOVER_ID} .ag-sliders {
                display: flex;
                flex-direction: column;
                gap: 9px;
            }
            #${POPOVER_ID} .ag-slider-row {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            #${POPOVER_ID} .ag-slider-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                font-size: 0.77rem;
                color: rgba(255, 255, 255, 0.78);
            }
            #${POPOVER_ID} .ag-slider-val {
                font-variant-numeric: tabular-nums;
                color: #c4b5fd;
                font-weight: 600;
            }
            #${POPOVER_ID} .ag-range {
                position: relative;
                width: 100%;
                height: 22px;
                display: flex;
                align-items: center;
                cursor: pointer;
                touch-action: none;
                -webkit-user-select: none;
                user-select: none;
                outline: none;
            }
            #${POPOVER_ID} .ag-range-track {
                position: relative;
                width: 100%;
                height: 5px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.16);
                overflow: visible;
                pointer-events: none;
            }
            #${POPOVER_ID} .ag-range-fill {
                position: absolute;
                left: 0;
                top: 0;
                bottom: 0;
                border-radius: 999px;
                background: linear-gradient(90deg, #7c3aed, #a78bfa);
                pointer-events: none;
            }
            #${POPOVER_ID} .ag-range-thumb {
                position: absolute;
                top: 50%;
                width: 15px;
                height: 15px;
                border-radius: 50%;
                transform: translate(-50%, -50%);
                background: #ede9fe;
                border: 2px solid #161229;
                box-shadow: 0 0 10px rgba(139, 92, 246, 0.78);
                pointer-events: none;
                transition: transform 0.08s ease;
            }
            #${POPOVER_ID} .ag-range.is-dragging .ag-range-thumb {
                transform: translate(-50%, -50%) scale(1.18);
                box-shadow: 0 0 14px rgba(167, 139, 250, 0.95);
            }
            #${POPOVER_ID} .ag-divider {
                height: 1px;
                background: rgba(255, 255, 255, 0.08);
            }
            #${POPOVER_ID} .ag-toggles {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            #${POPOVER_ID} .ag-toggle-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                font-size: 0.78rem;
                color: rgba(255, 255, 255, 0.82);
            }
            #${POPOVER_ID} .ag-foot {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                font-size: 0.7rem;
                color: rgba(255, 255, 255, 0.45);
            }
            #${OSD_ID} {
                position: fixed;
                top: 68px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 2147483210;
                padding: 7px 16px;
                border-radius: 999px;
                background: rgba(14, 12, 26, 0.82);
                backdrop-filter: blur(18px);
                border: 1px solid rgba(167, 139, 250, 0.4);
                box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
                color: #fff;
                font-size: 0.84rem;
                font-weight: 600;
                pointer-events: none;
                opacity: 0;
                transition: opacity 0.18s ease;
            }
            #${OSD_ID}.is-visible {
                opacity: 1;
            }
        `;
        document.head.appendChild(st);
    }

    function showOsd(text) {
        if (!document.body) return;
        ensureStyles();
        let el = document.getElementById(OSD_ID);
        if (!el) {
            el = document.createElement("div");
            el.id = OSD_ID;
            document.body.appendChild(el);
        }
        el.textContent = text;
        el.classList.add("is-visible");
        if (osdTimer) clearTimeout(osdTimer);
        osdTimer = setTimeout(() => {
            osdTimer = null;
            el.classList.remove("is-visible");
        }, 1450);
    }

    // -------------------- Source & Display Canvas Mounting --------------------
    function resolveVideoSource() {
        const mpvCanvas = document.getElementById("stremio-mpv-canvas");
        if (
            mpvCanvas instanceof HTMLCanvasElement &&
            mpvCanvas.style.display !== "none" &&
            mpvCanvas.width >= 32 &&
            mpvCanvas.height >= 32
        ) {
            return { kind: "mpv", el: mpvCanvas, w: mpvCanvas.width, h: mpvCanvas.height };
        }
        const playerRoot = document.querySelector('[class*="player-container"]');
        const video =
            (playerRoot && playerRoot.querySelector("video")) ||
            document.querySelector("video");
        if (
            video instanceof HTMLVideoElement &&
            video.readyState >= 2 &&
            video.videoWidth >= 32 &&
            video.videoHeight >= 32
        ) {
            return { kind: "html5", el: video, w: video.videoWidth, h: video.videoHeight };
        }
        return null;
    }

    function applyBlendStyle(canvas) {
        const mode = prefs.subtitleSafe
            ? prefs.blendMode === "screen" ? "screen" : "lighten"
            : prefs.blendMode || "normal";
        if (canvas.style.mixBlendMode !== mode) {
            canvas.style.mixBlendMode = mode;
        }
    }

    function ensureDisplayCanvas(source) {
        if (!document.body) return null;
        ensureStyles();

        if (!displayCanvas || !displayCanvas.isConnected) {
            lastClipPath = "";
            displayCanvas = document.getElementById(CANVAS_ID);
            if (!displayCanvas) {
                displayCanvas = document.createElement("canvas");
                displayCanvas.id = CANVAS_ID;
                displayCanvas.width = GW;
                displayCanvas.height = GH;
            }
            displayCtx = displayCanvas.getContext("2d", { alpha: true });
        }

        if (source.kind === "mpv") {
            const mpvEl = source.el;
            if (activeMountMode !== "mpv" || displayCanvas.parentElement !== document.body || mpvEl.nextElementSibling !== displayCanvas) {
                Object.assign(displayCanvas.style, {
                    position: "fixed",
                    inset: "0",
                    width: "100vw",
                    height: "100vh",
                    zIndex: "0",
                });
                if (mpvEl.parentElement === document.body) {
                    mpvEl.insertAdjacentElement("afterend", displayCanvas);
                } else {
                    document.body.insertBefore(displayCanvas, document.body.firstChild);
                }
                activeMountMode = "mpv";
            }
        } else {
            const host =
                source.el.closest('[class*="video-container"]') ||
                source.el.parentElement ||
                document.body;
            if (activeMountMode !== "html5" || displayCanvas.parentElement !== host) {
                const hostPos = window.getComputedStyle(host).position;
                if (host !== document.body && hostPos === "static") {
                    host.style.position = "relative";
                }
                Object.assign(displayCanvas.style, {
                    position: host === document.body ? "fixed" : "absolute",
                    inset: "0",
                    width: "100%",
                    height: "100%",
                    zIndex: host === document.body ? "0" : "1",
                });
                if (source.el.parentElement === host) {
                    source.el.insertAdjacentElement("afterend", displayCanvas);
                } else {
                    host.appendChild(displayCanvas);
                }
                activeMountMode = "html5";
            }
        }

        applyBlendStyle(displayCanvas);
        return displayCanvas;
    }

    function hideDisplayCanvas() {
        if (displayCanvas) {
            displayCanvas.style.display = "none";
            if (displayCtx) displayCtx.clearRect(0, 0, GW, GH);
        }
    }

    // -------------------- Bar Geometry Detection (Math + Baked-In Pixels) --------------------
    function computeMathBars(source) {
        const out = { top: 0, bottom: 0, left: 0, right: 0 };

        if (source.kind === "html5") {
            const rect = source.el.getBoundingClientRect();
            const viewW = rect.width || window.innerWidth;
            const viewH = rect.height || window.innerHeight;
            if (viewW <= 0 || viewH <= 0) return out;
            const viewAspect = viewW / viewH;
            const vidAspect = source.w / source.h;
            if (vidAspect > viewAspect * 1.015) {
                const frac = clamp((1 - viewAspect / vidAspect) * 0.5, 0, 0.34);
                out.top = frac;
                out.bottom = frac;
            } else if (vidAspect < viewAspect * 0.985) {
                const frac = clamp((1 - vidAspect / viewAspect) * 0.5, 0, 0.34);
                out.left = frac;
                out.right = frac;
            }
            return out;
        }

        if (!mpvKeepAspect || Math.abs(mpvPanscan) > 0.005 || Math.abs(mpvVideoZoom) > 0.005) {
            lastMathBars.top = 0;
            lastMathBars.bottom = 0;
            lastMathBars.left = 0;
            lastMathBars.right = 0;
            return out;
        }
        if (!mpvVideoParams || typeof mpvVideoParams !== "object") {
            // Hold last known valid mathBars across transient track-switch/seek frames (never blink to 0!)
            return { ...lastMathBars };
        }
        const viewW = source.w || window.innerWidth;
        const viewH = source.h || window.innerHeight;
        if (viewW <= 0 || viewH <= 0) return { ...lastMathBars };

        const paramAspect = Number(mpvVideoParams.aspect || mpvVideoParams["par-aspect"] || 0);
        const paramW = Number(mpvVideoParams.dw || mpvVideoParams.w || 0);
        const paramH = Number(mpvVideoParams.dh || mpvVideoParams.h || 0);
        const vidAspect = paramAspect > 0.2 ? paramAspect : paramW > 0 && paramH > 0 ? paramW / paramH : 0;
        if (vidAspect <= 0.2) return { ...lastMathBars };

        const viewAspect = viewW / viewH;
        if (vidAspect > viewAspect * 1.015) {
            const frac = clamp((1 - viewAspect / vidAspect) * 0.5, 0, 0.34);
            out.top = frac;
            out.bottom = frac;
        } else if (vidAspect < viewAspect * 0.985) {
            const frac = clamp((1 - vidAspect / viewAspect) * 0.5, 0, 0.34);
            out.left = frac;
            out.right = frac;
        }
        lastMathBars.top = out.top;
        lastMathBars.bottom = out.bottom;
        lastMathBars.left = out.left;
        lastMathBars.right = out.right;
        return out;
    }

    function scanBakedBarsFromSample(mathBars) {
        if (!prefs.detectBakedBars || !sampleCtx) {
            lockedBaked.top = 0;
            lockedBaked.bottom = 0;
            lockedBaked.left = 0;
            lockedBaked.right = 0;
            return;
        }

        // RULE 1 (ZERO-BLINK GUARANTEE):
        // If MPV/HTML5 math ALREADY gives non-trivial viewport bars (true cropped 2.39:1 / 2.00:1 / 1.85:1 / 4:3 file),
        // trust exact mathematical bars 100% — never let pixel scanning invade dark scenes inside the video!
        if (mathBars.top > 0.015 || mathBars.bottom > 0.015 || mathBars.left > 0.015 || mathBars.right > 0.015) {
            lockedBaked.top = 0;
            lockedBaked.bottom = 0;
            lockedBaked.left = 0;
            lockedBaked.right = 0;
            growStreak.tb = 0;
            growStreak.lr = 0;
            shrinkStreak.tb = 0;
            shrinkStreak.lr = 0;
            return;
        }

        let data;
        try {
            data = sampleCtx.getImageData(0, 0, SW, SH).data;
        } catch {
            return;
        }

        // Guard against fade-to-black / dark scenes: require real lit content in the active center
        let brightCenterPx = 0;
        let maxLuma = 0;
        const cx0 = Math.floor(SW * 0.22);
        const cx1 = Math.ceil(SW * 0.78);
        const cy0 = Math.floor(SH * 0.28);
        const cy1 = Math.ceil(SH * 0.72);
        for (let y = cy0; y < cy1; y += 6) {
            for (let x = cx0; x < cx1; x += 6) {
                const idx = (y * SW + x) * 4;
                const peak = Math.max(data[idx], data[idx + 1], data[idx + 2]);
                if (peak > maxLuma) maxLuma = peak;
                if (peak > 34) brightCenterPx++;
            }
        }
        // Hold locked bar geometry untouched during dark scenes / fades / credits!
        if (maxLuma < 44 || brightCenterPx < 10) return;

        // STRICT true-black bar threshold (<= 13 catches real encoded black bars while rejecting dark cinema shadows RGB 16-30!)
        const BAR_BLACK_MAX = 13;
        const ACTIVE_EDGE_MIN = 22;
        const maxScanY = Math.floor(SH * 0.29);
        const maxScanX = Math.floor(SW * 0.29);
        const xStart = Math.max(2, Math.floor(SW * 0.02));
        const xEnd = Math.min(SW - 2, Math.ceil(SW * 0.98));
        const farLeftEnd = Math.floor(SW * 0.13);
        const farRightStart = Math.ceil(SW * 0.87);

        // Measures row stats: far-edge pixels (immune to centered subtitles!) + full-row brightness
        const analyzeRow = (y) => {
            let farSamples = 0;
            let farBright = 0;
            let totalSamples = 0;
            let totalBright = 0;
            let totalAboveEdge = 0;
            let lumaSum = 0;
            for (let x = xStart; x < xEnd; x += 2) {
                totalSamples++;
                const isFar = x < farLeftEnd || x >= farRightStart;
                if (isFar) farSamples++;
                const idx = (y * SW + x) * 4;
                const peak = Math.max(data[idx], data[idx + 1], data[idx + 2]);
                lumaSum += peak;
                if (peak > BAR_BLACK_MAX) {
                    totalBright++;
                    if (isFar) farBright++;
                }
                if (peak >= ACTIVE_EDGE_MIN) {
                    totalAboveEdge++;
                }
            }
            return {
                isVideo: (farSamples > 0 && farBright >= farSamples * 0.10) || totalBright >= totalSamples * 0.65,
                isPureFlatBar: (farSamples > 0 && farBright <= farSamples * 0.02) && totalBright <= totalSamples * 0.64,
                avgLuma: totalSamples > 0 ? lumaSum / totalSamples : 0,
                edgeCoverage: totalSamples > 0 ? totalAboveEdge / totalSamples : 0,
            };
        };

        const isColActiveVideo = (x) => {
            let samples = 0;
            let nonBlack = 0;
            const yStart = 6;
            const yEnd = SH - 6;
            for (let y = yStart; y < yEnd; y += 3) {
                samples++;
                const idx = (y * SW + x) * 4;
                if (Math.max(data[idx], data[idx + 1], data[idx + 2]) > BAR_BLACK_MAX) {
                    nonBlack++;
                }
            }
            return samples > 0 && nonBlack >= samples * 0.10;
        };

        let rawTop = 0;
        for (let y = 0; y < maxScanY; y++) {
            const st = analyzeRow(y);
            if (st.isVideo || !st.isPureFlatBar) break;
            rawTop = y + 1;
        }
        let rawBottom = 0;
        for (let y = SH - 1; y >= SH - maxScanY; y--) {
            const st = analyzeRow(y);
            if (st.isVideo || !st.isPureFlatBar) break;
            rawBottom = SH - y;
        }

        // Update monotonic high-watermark whenever real lit video extends closer to the screen edge!
        const minObservedTB = Math.min(rawTop, rawBottom) / SH;
        if (minObservedTB < provenMinBar.tb) {
            // Only tighten high-watermark if the active row actually has bright real video content (not noise)
            const topActiveRow = analyzeRow(Math.min(SH - 1, rawTop + 1));
            const botActiveRow = analyzeRow(Math.max(0, SH - 1 - rawBottom - 1));
            if (topActiveRow.edgeCoverage >= 0.25 || botActiveRow.edgeCoverage >= 0.25) {
                provenMinBar.tb = minObservedTB;
            }
        }

        // Mandatory razor-sharp horizontal step edge check (true cinema bars have an abrupt flat-black -> bright-video cliff!)
        let symTB = 0;
        if (rawTop >= 5 && rawBottom >= 5 && Math.abs(rawTop - rawBottom) <= 3) {
            const topIn1 = analyzeRow(Math.min(SH - 1, rawTop + 1));
            const topIn2 = analyzeRow(Math.min(SH - 1, rawTop + 2));
            const botIn1 = analyzeRow(Math.max(0, SH - 1 - rawBottom - 1));
            const botIn2 = analyzeRow(Math.max(0, SH - 1 - rawBottom - 2));
            const sharpTop = Math.max(topIn1.edgeCoverage, topIn2.edgeCoverage) >= 0.30 && Math.max(topIn1.avgLuma, topIn2.avgLuma) >= 22;
            const sharpBot = Math.max(botIn1.edgeCoverage, botIn2.edgeCoverage) >= 0.30 && Math.max(botIn1.avgLuma, botIn2.avgLuma) >= 22;
            if (sharpTop && sharpBot) {
                symTB = Math.min(rawTop, rawBottom) / SH;
            }
        }

        // RULE 2 (NEVER BLINK INTO THE VIDEO!):
        // - If video opens up past lockedBaked (e.g., IMAX 16:9 scene), shrink IMMEDIATELY in 2 scans!
        // - Once locked to cinema bars (> 3%), NEVER grow deeper during dark scenes!
        // - From full 16:9 (lockedBaked === 0): fast 6-scan lock (~1.1s) if unproven, or sustained 22-scan (~4s)
        //   razor-sharp exact-row lock if transitioning after a full-screen 16:9 intro/IMAX scene!
        if (minObservedTB < lockedBaked.top - 0.015) {
            shrinkStreak.tb++;
            growStreak.tb = 0;
            if (shrinkStreak.tb >= 2) {
                const nextBar = minObservedTB < 0.03 ? 0 : minObservedTB;
                lockedBaked.top = nextBar;
                lockedBaked.bottom = nextBar;
                shrinkStreak.tb = 0;
            }
        } else if (symTB >= 0.03 && symTB <= 0.27 && lockedBaked.top < 0.03) {
            shrinkStreak.tb = 0;
            const withinProven = symTB <= provenMinBar.tb + 0.015;
            const neededScans = withinProven ? 6 : 22;
            if (Math.abs(symTB - growStreak.tbCand) <= 0.012) {
                growStreak.tb++;
            } else {
                growStreak.tbCand = symTB;
                growStreak.tb = 1;
            }
            if (growStreak.tb >= neededScans) {
                lockedBaked.top = symTB;
                lockedBaked.bottom = symTB;
                growStreak.tb = 0;
            }
        } else {
            shrinkStreak.tb = 0;
            if (symTB === 0) growStreak.tb = 0;
        }

        // Pillarbox check (4:3 inside 16:9 or 16:9 inside 21:9) with identical anti-blink high-watermark!
        let rawLeft = 0;
        for (let x = 0; x < maxScanX; x++) {
            if (isColActiveVideo(x)) break;
            rawLeft = x + 1;
        }
        let rawRight = 0;
        for (let x = SW - 1; x >= SW - maxScanX; x--) {
            if (isColActiveVideo(x)) break;
            rawRight = SW - x;
        }
        const minObservedLR = Math.min(rawLeft, rawRight) / SW;
        if (minObservedLR < provenMinBar.lr) {
            provenMinBar.lr = minObservedLR;
        }

        let symLR = 0;
        if (rawLeft >= 10 && rawRight >= 10 && Math.abs(rawLeft - rawRight) <= 4) {
            symLR = Math.min(rawLeft, rawRight) / SW;
        }

        if (minObservedLR < lockedBaked.left - 0.015) {
            shrinkStreak.lr++;
            growStreak.lr = 0;
            if (shrinkStreak.lr >= 2) {
                const nextBar = minObservedLR < 0.03 ? 0 : minObservedLR;
                lockedBaked.left = nextBar;
                lockedBaked.right = nextBar;
                shrinkStreak.lr = 0;
            }
        } else if (
            symLR >= 0.035 &&
            symLR <= provenMinBar.lr + 0.015 &&
            lockedBaked.left < symLR - 0.012
        ) {
            shrinkStreak.lr = 0;
            if (Math.abs(symLR - growStreak.lrCand) <= 0.015) {
                growStreak.lr++;
            } else {
                growStreak.lrCand = symLR;
                growStreak.lr = 1;
            }
            if (growStreak.lr >= 6) {
                lockedBaked.left = symLR;
                lockedBaked.right = symLR;
                growStreak.lr = 0;
            }
        } else {
            shrinkStreak.lr = 0;
            if (symLR === 0) growStreak.lr = 0;
        }
    }

    // -------------------- Clear Progressive Cinema Extension Renderer --------------------
    function sampleSourceIntoBuffer(source) {
        if (!sampleCtx) return false;
        try {
            if (source.kind === "mpv") {
                sampleCtx.drawImage(source.el, 0, 0, source.w, source.h, 0, 0, SW, SH);
                return true;
            }
            sampleCtx.fillStyle = "#000";
            sampleCtx.fillRect(0, 0, SW, SH);
            const mb = computeMathBars(source);
            const dx = mb.left * SW;
            const dy = mb.top * SH;
            const dw = Math.max(1, (1 - mb.left - mb.right) * SW);
            const dh = Math.max(1, (1 - mb.top - mb.bottom) * SH);
            sampleCtx.drawImage(source.el, 0, 0, source.w, source.h, dx, dy, dw, dh);
            return true;
        } catch {
            return false;
        }
    }

    function renderAmbientFrame(now, forceSnap) {
        if (!alive || !prefs.enabled || !isPlayerRoute()) {
            hideDisplayCanvas();
            return;
        }

        const source = resolveVideoSource();
        if (!source) {
            hideDisplayCanvas();
            return;
        }

        if (activeSourceKind !== source.kind) {
            activeSourceKind = source.kind;
            resetBarState();
        }

        const okSample = sampleSourceIntoBuffer(source);
        if (!okSample) return;

        const mathBars = computeMathBars(source);
        if (forceSnap || now - lastBarScanAt >= BAR_SCAN_INTERVAL_MS) {
            lastBarScanAt = now;
            scanBakedBarsFromSample(mathBars);
        }

        const targetTop = clamp(Math.max(mathBars.top, lockedBaked.top), 0, 0.34);
        const targetBottom = clamp(Math.max(mathBars.bottom, lockedBaked.bottom), 0, 0.34);
        const targetLeft = clamp(Math.max(mathBars.left, lockedBaked.left), 0, 0.34);
        const targetRight = clamp(Math.max(mathBars.right, lockedBaked.right), 0, 0.34);

        const barLerp = forceSnap || snapNextFrame ? 1 : 0.18;
        curBars.top += (targetTop - curBars.top) * barLerp;
        curBars.bottom += (targetBottom - curBars.bottom) * barLerp;
        curBars.left += (targetLeft - curBars.left) * barLerp;
        curBars.right += (targetRight - curBars.right) * barLerp;

        const hasLetterbox = curBars.top > 0.008 || curBars.bottom > 0.008;
        const hasPillarbox = curBars.left > 0.008 || curBars.right > 0.008;
        const shouldShow = hasLetterbox || hasPillarbox || prefs.edgeAuraOnFullFrame;

        const targetVis = shouldShow ? 1 : 0;
        visibilityAlpha += (targetVis - visibilityAlpha) * (forceSnap ? 1 : 0.16);

        if (visibilityAlpha < 0.008) {
            hideDisplayCanvas();
            return;
        }

        const canvas = ensureDisplayCanvas(source);
        if (!canvas || !displayCtx || !rawGlowCtx || !smoothCtx || !padCtx || !nearBlurCtx || !farBlurCtx || !farMaskCtx) {
            return;
        }
        if (canvas.style.display !== "block") {
            canvas.style.display = "block";
        }

        const effTop = hasLetterbox ? curBars.top : prefs.edgeAuraOnFullFrame && !hasPillarbox ? 0.055 : 0;
        const effBottom = hasLetterbox ? curBars.bottom : prefs.edgeAuraOnFullFrame && !hasPillarbox ? 0.055 : 0;
        const effLeft = hasPillarbox ? curBars.left : 0;
        const effRight = hasPillarbox ? curBars.right : 0;

        // Trim 1.5px inward past any dark H.264/HEVC edge anti-aliasing so ZERO black bar pixels ever enter the mirror fold!
        const trimY = hasLetterbox ? 1.5 : 0;
        const trimX = hasPillarbox ? 1.5 : 0;
        const actLeftS = curBars.left * SW + trimX;
        const actTopS = curBars.top * SH + trimY;
        const actWS = Math.max(8, (1 - curBars.left - curBars.right) * SW - trimX * 2);
        const actHS = Math.max(8, (1 - curBars.top - curBars.bottom) * SH - trimY * 2);

        const topPx = effTop * GH;
        const botPx = effBottom * GH;
        const leftPx = effLeft * GW;
        const rightPx = effRight * GW;

        // 1:1 natural spatial scale mirror strips — preserves real proportions of skies, horizons, silhouettes & lights!
        const topStripS = clamp(effTop * SH * 1.05, 6, actHS * 0.44);
        const botStripS = clamp(effBottom * SH * 1.05, 6, actHS * 0.44);
        const leftStripS = clamp(effLeft * SW * 1.05, 8, actWS * 0.44);
        const rightStripS = clamp(effRight * SW * 1.05, 8, actWS * 0.44);

        // 1. Build 1:1 edge-anchored mirrored extension into rawGlowCanvas
        rawGlowCtx.globalCompositeOperation = "source-over";
        rawGlowCtx.globalAlpha = 1;
        // Draw clean trimmed active video right in its exact position so near-edge blur pulls ONLY pure movie colors (zero dark seam!)
        rawGlowCtx.drawImage(
            sampleCanvas,
            actLeftS, actTopS, actWS, actHS,
            effLeft * GW, effTop * GH,
            Math.max(4, (1 - effLeft - effRight) * GW),
            Math.max(4, (1 - effTop - effBottom) * GH)
        );

        if (topPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(0, topPx);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS, actWS, topStripS,
                effLeft * GW, 0, Math.max(4, (1 - effLeft - effRight) * GW), topPx
            );
            rawGlowCtx.restore();
        }

        if (botPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(0, GH - botPx);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS + actHS - botStripS, actWS, botStripS,
                effLeft * GW, -botPx, Math.max(4, (1 - effLeft - effRight) * GW), botPx
            );
            rawGlowCtx.restore();
        }

        if (leftPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(leftPx, 0);
            rawGlowCtx.scale(-1, 1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS, leftStripS, actHS,
                0, effTop * GH, leftPx, Math.max(4, (1 - effTop - effBottom) * GH)
            );
            rawGlowCtx.restore();
        }

        if (rightPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(GW - rightPx, 0);
            rawGlowCtx.scale(-1, 1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS + actWS - rightStripS, actTopS, rightStripS, actHS,
                -rightPx, effTop * GH, rightPx, Math.max(4, (1 - effTop - effBottom) * GH)
            );
            rawGlowCtx.restore();
        }

        // 2. Responsive temporal smoothing (tracks moving scenes cleanly without smearing!)
        const emaAlpha = forceSnap || snapNextFrame
            ? 1
            : clamp(0.76 - prefs.smoothness * 0.68, 0.08, 0.85);
        snapNextFrame = false;

        smoothCtx.globalCompositeOperation = "source-over";
        smoothCtx.globalAlpha = emaAlpha;
        smoothCtx.drawImage(rawGlowCanvas, 0, 0);
        smoothCtx.globalAlpha = 1;

        // 3. Edge-clamped padded buffer so neither crisp nor soft blur ever darkens at screen edges
        padCtx.drawImage(smoothCanvas, 0, 0, GW, GH, PAD, PAD, GW, GH);
        padCtx.drawImage(smoothCanvas, 0, 0, GW, 1, PAD, 0, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, GW, 1, PAD, PAD + GH, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, GH, 0, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, GH, PAD + GW, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, 1, 0, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, 1, PAD + GW, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, 1, 1, 0, PAD + GH, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, GH - 1, 1, 1, PAD + GW, PAD + GH, PAD, PAD);

        // 4. Dual-Depth Progressive Blur:
        //    - Near Layer: subtle optical softness preserving clear scene structure right off the video border!
        //    - Far Layer: deeper ambient glow blending smoothly in toward the outer screen edges!
        const sat = prefs.vibrance.toFixed(2);
        const bright = (0.90 + prefs.intensity * 0.08).toFixed(2);
        const nearPx = (1.0 + prefs.blur * 7.2).toFixed(1);
        const farPx = (3.4 + prefs.blur * 18.0).toFixed(1);

        nearBlurCtx.save();
        nearBlurCtx.filter = `blur(${nearPx}px) saturate(${sat}) brightness(${bright})`;
        nearBlurCtx.drawImage(padCanvas, 0, 0);
        nearBlurCtx.restore();

        farBlurCtx.save();
        farBlurCtx.filter = `blur(${farPx}px) saturate(${(prefs.vibrance * 1.06).toFixed(2)}) brightness(${bright})`;
        farBlurCtx.drawImage(padCanvas, 0, 0);
        farBlurCtx.restore();

        // Build progressive depth mask for Far Layer (0% at movie border -> smooth outer ambient bloom toward bezel)
        farMaskCtx.globalCompositeOperation = "source-over";
        farMaskCtx.clearRect(0, 0, GW, GH);
        farMaskCtx.drawImage(farBlurCanvas, PAD, PAD, GW, GH, 0, 0, GW, GH);
        farMaskCtx.globalCompositeOperation = "destination-in";
        const farMaxAlpha = clamp(0.42 + prefs.blur * 0.48, 0.35, 0.90);
        if (topPx > 1 || botPx > 1) {
            const dGrad = farMaskCtx.createLinearGradient(0, 0, 0, GH);
            dGrad.addColorStop(0, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
            if (topPx > 1) dGrad.addColorStop(clamp(effTop, 0.01, 0.45), "rgba(255,255,255,0)");
            if (botPx > 1) dGrad.addColorStop(clamp(1 - effBottom, 0.55, 0.99), "rgba(255,255,255,0)");
            dGrad.addColorStop(1, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
            farMaskCtx.fillStyle = dGrad;
            farMaskCtx.fillRect(0, 0, GW, GH);
        } else if (leftPx > 1 || rightPx > 1) {
            const dGrad = farMaskCtx.createLinearGradient(0, 0, GW, 0);
            dGrad.addColorStop(0, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
            if (leftPx > 1) dGrad.addColorStop(clamp(effLeft, 0.01, 0.45), "rgba(255,255,255,0)");
            if (rightPx > 1) dGrad.addColorStop(clamp(1 - effRight, 0.55, 0.99), "rgba(255,255,255,0)");
            dGrad.addColorStop(1, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
            farMaskCtx.fillStyle = dGrad;
            farMaskCtx.fillRect(0, 0, GW, GH);
        }
        farMaskCtx.globalCompositeOperation = "source-over";

        // 5. Final composite onto displayCanvas: Crisp Near Extension + Progressive Outer Glow
        displayCtx.globalCompositeOperation = "source-over";
        displayCtx.clearRect(0, 0, GW, GH);
        const masterAlpha = clamp(prefs.intensity * visibilityAlpha, 0, 1);
        displayCtx.globalAlpha = masterAlpha;
        displayCtx.drawImage(nearBlurCanvas, PAD, PAD, GW, GH, 0, 0, GW, GH);
        displayCtx.drawImage(farMaskCanvas, 0, 0);
        displayCtx.globalAlpha = 1;

        // Subtle organic cinema vignette falloff toward monitor bezel (full 100% brightness right at the video edge!)
        const outerMin = clamp(1 - prefs.falloff, 0.30, 0.96);
        displayCtx.globalCompositeOperation = "destination-in";
        if (topPx > 1 || botPx > 1) {
            const vGrad = displayCtx.createLinearGradient(0, 0, 0, GH);
            vGrad.addColorStop(0, `rgba(255,255,255,${outerMin.toFixed(3)})`);
            if (topPx > 1) vGrad.addColorStop(clamp(effTop, 0.01, 0.45), "rgba(255,255,255,1)");
            if (botPx > 1) vGrad.addColorStop(clamp(1 - effBottom, 0.55, 0.99), "rgba(255,255,255,1)");
            vGrad.addColorStop(1, `rgba(255,255,255,${outerMin.toFixed(3)})`);
            displayCtx.fillStyle = vGrad;
            displayCtx.fillRect(0, 0, GW, GH);
        }
        if (leftPx > 1 || rightPx > 1) {
            const hGrad = displayCtx.createLinearGradient(0, 0, GW, 0);
            hGrad.addColorStop(0, `rgba(255,255,255,${outerMin.toFixed(3)})`);
            if (leftPx > 1) hGrad.addColorStop(clamp(effLeft, 0.01, 0.45), "rgba(255,255,255,1)");
            if (rightPx > 1) hGrad.addColorStop(clamp(1 - effRight, 0.55, 0.99), "rgba(255,255,255,1)");
            hGrad.addColorStop(1, `rgba(255,255,255,${outerMin.toFixed(3)})`);
            displayCtx.fillStyle = hGrad;
            displayCtx.fillRect(0, 0, GW, GH);
        }

        // ZERO-SHADOW NATIVE-RESOLUTION CUTOUT:
        // Use hardware CSS clip-path: polygon(evenodd, ...) instead of low-res canvas destination-out!
        // Eliminates the 5-10px bilinear alpha dip that looks like a dark drop shadow separating video & glow!
        if (hasLetterbox || hasPillarbox) {
            const L = (effLeft * 100).toFixed(3);
            const R = ((1 - effRight) * 100).toFixed(3);
            const T = (effTop * 100).toFixed(3);
            const B = ((1 - effBottom) * 100).toFixed(3);
            const nextClip = `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${L}% ${T}%, ${R}% ${T}%, ${R}% ${B}%, ${L}% ${B}%, ${L}% ${T}%)`;
            if (lastClipPath !== nextClip) {
                lastClipPath = nextClip;
                canvas.style.clipPath = nextClip;
            }
        } else {
            // Optional subtle outer aura on full-bleed 16:9 (no black bars)
            if (lastClipPath !== "") {
                lastClipPath = "";
                canvas.style.clipPath = "";
            }
            displayCtx.globalCompositeOperation = "destination-out";
            const padOut = 12;
            const cutLeft = effLeft > 0.002 ? effLeft * GW : -padOut;
            const cutTop = effTop > 0.002 ? effTop * GH : -padOut;
            const cutRight = effRight > 0.002 ? (1 - effRight) * GW : GW + padOut;
            const cutBottom = effBottom > 0.002 ? (1 - effBottom) * GH : GH + padOut;
            const cutW = Math.max(0, cutRight - cutLeft);
            const cutH = Math.max(0, cutBottom - cutTop);
            if (cutW > 2 && cutH > 2) {
                displayCtx.save();
                displayCtx.fillStyle = "#000";
                displayCtx.shadowColor = "#000";
                displayCtx.shadowBlur = 10.0;
                displayCtx.fillRect(cutLeft, cutTop, cutW, cutH);
                displayCtx.restore();
            }
        }

        // Subtle subtitle contrast cushion ONLY when a subtitle line is actively shown inside bottom bar
        if (prefs.subtitleSafe && subActive && botPx > 6) {
            displayCtx.globalCompositeOperation = "destination-out";
            const cx = GW * 0.5;
            const cy = GH - botPx * 0.46;
            const rx = GW * 0.34;
            const ry = Math.max(8, botPx * 0.52);
            displayCtx.save();
            displayCtx.translate(cx, cy);
            displayCtx.scale(1, ry / rx);
            const subGrad = displayCtx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
            subGrad.addColorStop(0, "rgba(0,0,0,0.34)");
            subGrad.addColorStop(0.65, "rgba(0,0,0,0.16)");
            subGrad.addColorStop(1, "rgba(0,0,0,0)");
            displayCtx.fillStyle = subGrad;
            displayCtx.beginPath();
            displayCtx.arc(0, 0, rx, 0, Math.PI * 2);
            displayCtx.fill();
            displayCtx.restore();
        }

        displayCtx.globalCompositeOperation = "source-over";
    }

    // -------------------- Smart Zero-Idle Frame Loop --------------------
    function stopLoop() {
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
    }

    function renderSingleSnapshot() {
        if (!alive || !prefs.enabled || !isPlayerRoute()) return;
        renderAmbientFrame(performance.now(), true);
    }

    function tick(now) {
        rafId = 0;
        if (!alive || !prefs.enabled || document.hidden || !isPlayerRoute()) {
            if (!prefs.enabled || !isPlayerRoute()) hideDisplayCanvas();
            return;
        }

        if (now - lastFrameAt >= FRAME_INTERVAL_MS) {
            lastFrameAt = now;
            renderAmbientFrame(now, false);
        }

        if (isPaused && Math.abs(visibilityAlpha - (visibilityAlpha > 0.5 ? 1 : 0)) < 0.02) {
            return;
        }
        rafId = requestAnimationFrame(tick);
    }

    function ensureLoopRunning() {
        if (!alive) return;
        if (!prefs.enabled || !isPlayerRoute()) {
            stopLoop();
            hideDisplayCanvas();
            return;
        }
        if (document.hidden) {
            stopLoop();
            return;
        }
        if (!rafId) {
            lastFrameAt = 0;
            rafId = requestAnimationFrame(tick);
        }
    }

    // -------------------- Player Control Bar Button + Acrylic Popover --------------------
    function stopPlayerPropagation(el) {
        for (const evt of ["mousedown", "mouseup", "mousemove", "pointerdown", "pointerup", "pointermove", "click", "dblclick"]) {
            el.addEventListener(evt, (e) => e.stopPropagation());
        }
    }

    function scheduleSliderPreview() {
        if (!alive || sliderPreviewRaf) return;
        sliderPreviewRaf = requestAnimationFrame(() => {
            sliderPreviewRaf = 0;
            if (prefs.enabled && isPlayerRoute()) {
                renderSingleSnapshot();
            }
        });
    }

    function closePopover() {
        popoverOpen = false;
        const pop = document.getElementById(POPOVER_ID);
        if (pop) pop.style.display = "none";
    }

    function positionPopover(pop, btn) {
        const bRect = btn.getBoundingClientRect();
        const pW = 304;
        const pad = 14;
        const left = clamp(bRect.left + bRect.width / 2 - pW / 2, pad, window.innerWidth - pW - pad);
        const bottom = Math.max(pad, window.innerHeight - bRect.top + 14);
        pop.style.left = `${Math.round(left)}px`;
        pop.style.bottom = `${Math.round(bottom)}px`;
        pop.style.top = "auto";
    }

    function syncButtonVisual() {
        const btn = document.getElementById(BTN_ID);
        if (!btn) return;
        btn.classList.toggle("is-active", prefs.enabled);
        const stateLabel = prefs.enabled ? "On" : "Off";
        btn.setAttribute("aria-label", `Ambient Glow (${stateLabel})`);
        btn.setAttribute("data-imberio-tooltip", `Ambient Glow: ${stateLabel}`);
    }

    function renderCustomSliderHtml(key, label, min, max, step, curValPct) {
        const clamped = clamp(curValPct, min, max);
        const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
        return `
            <div class="ag-slider-row">
                <div class="ag-slider-head"><span>${label}</span><span class="ag-slider-val" data-ag-val="${key}">${Math.round(clamped)}%</span></div>
                <div class="ag-range" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${Math.round(clamped)}" data-ag-slider="${key}" data-min="${min}" data-max="${max}" data-step="${step}">
                    <div class="ag-range-track">
                        <div class="ag-range-fill" style="width:${pct.toFixed(2)}%"></div>
                        <div class="ag-range-thumb" style="left:${pct.toFixed(2)}%"></div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderPopover() {
        let pop = document.getElementById(POPOVER_ID);
        if (!pop) {
            ensureStyles();
            pop = document.createElement("div");
            pop.id = POPOVER_ID;
            stopPlayerPropagation(pop);
            document.body.appendChild(pop);
        }

        pop.innerHTML = `
            <div class="ag-head">
                <div class="ag-title-wrap">
                    <span class="ag-title-dot${prefs.enabled ? "" : " is-off"}"></span>
                    <span>Ambient Glow</span>
                </div>
                <button type="button" class="ag-switch${prefs.enabled ? " is-on" : ""}" data-ag-toggle="enabled" aria-label="Toggle Ambient Glow"></button>
            </div>
            <div class="ag-presets">
                ${["clear", "cinema", "vivid", "dreamy"]
                    .map(
                        (id) =>
                            `<button type="button" class="ag-preset-btn${prefs.preset === id ? " is-active" : ""}" data-ag-preset="${id}">${id[0].toUpperCase() + id.slice(1)}</button>`
                    )
                    .join("")}
            </div>
            <div class="ag-sliders">
                ${renderCustomSliderHtml("intensity", "Intensity", 20, 100, 1, Math.round(prefs.intensity * 100))}
                ${renderCustomSliderHtml("blur", "Blur", 0, 100, 1, Math.round(prefs.blur * 100))}
                ${renderCustomSliderHtml("vibrance", "Vibrance", 100, 200, 5, Math.round(prefs.vibrance * 100))}
                ${renderCustomSliderHtml("smoothness", "Smoothness", 0, 90, 1, Math.round(prefs.smoothness * 100))}
            </div>
            <div class="ag-divider"></div>
            <div class="ag-toggles">
                <div class="ag-toggle-row">
                    <span>Auto-detect cinema bars</span>
                    <button type="button" class="ag-switch${prefs.detectBakedBars ? " is-on" : ""}" data-ag-toggle="detectBakedBars"></button>
                </div>
                <div class="ag-toggle-row">
                    <span>Subtitle-safe glow</span>
                    <button type="button" class="ag-switch${prefs.subtitleSafe ? " is-on" : ""}" data-ag-toggle="subtitleSafe"></button>
                </div>
                <div class="ag-toggle-row">
                    <span>Subtle aura on full 16:9</span>
                    <button type="button" class="ag-switch${prefs.edgeAuraOnFullFrame ? " is-on" : ""}" data-ag-toggle="edgeAuraOnFullFrame"></button>
                </div>
            </div>
            <div class="ag-foot">
                <span style="white-space:nowrap;">Right-click icon: toggle</span>
                <span style="white-space:nowrap;flex-shrink:0;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,0.08);color:rgba(255,255,255,0.75);font-weight:600;">Alt+G</span>
            </div>
        `;

        pop.querySelectorAll("[data-ag-preset]").forEach((btn) => {
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                const id = btn.getAttribute("data-ag-preset");
                const p = PRESETS[id];
                if (!p) return;
                prefs.preset = id;
                prefs.intensity = p.intensity;
                prefs.blur = p.blur;
                prefs.vibrance = p.vibrance;
                prefs.smoothness = p.smoothness;
                prefs.falloff = p.falloff;
                prefs.enabled = true;
                savePrefs(true);
                syncButtonVisual();
                renderPopover();
                ensureLoopRunning();
                renderSingleSnapshot();
            });
        });

        pop.querySelectorAll("[data-ag-toggle]").forEach((btn) => {
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                const key = btn.getAttribute("data-ag-toggle");
                if (!key || !(key in prefs)) return;
                prefs[key] = !prefs[key];
                savePrefs(true);
                if (key === "detectBakedBars" && !prefs.detectBakedBars) {
                    lockedBaked.top = 0;
                    lockedBaked.bottom = 0;
                    lockedBaked.left = 0;
                    lockedBaked.right = 0;
                }
                if (displayCanvas) applyBlendStyle(displayCanvas);
                syncButtonVisual();
                renderPopover();
                ensureLoopRunning();
                if (prefs.enabled) renderSingleSnapshot();
            });
        });

        pop.querySelectorAll("[data-ag-slider]").forEach((sliderEl) => {
            const key = sliderEl.getAttribute("data-ag-slider");
            const min = Number(sliderEl.getAttribute("data-min") || 0);
            const max = Number(sliderEl.getAttribute("data-max") || 100);
            const step = Number(sliderEl.getAttribute("data-step") || 1);
            const fillEl = sliderEl.querySelector(".ag-range-fill");
            const thumbEl = sliderEl.querySelector(".ag-range-thumb");
            const valEl = pop.querySelector(`[data-ag-val="${key}"]`);

            const applySliderVal = (rawVal) => {
                if (!key) return;
                const snapped = clamp(Math.round((rawVal - min) / step) * step + min, min, max);
                const pct = max > min ? ((snapped - min) / (max - min)) * 100 : 0;
                prefs[key] = snapped / 100;
                prefs.preset = "custom";
                sliderEl.setAttribute("aria-valuenow", String(Math.round(snapped)));
                if (fillEl) fillEl.style.width = `${pct.toFixed(2)}%`;
                if (thumbEl) thumbEl.style.left = `${pct.toFixed(2)}%`;
                if (valEl) valEl.textContent = `${Math.round(snapped)}%`;
                pop.querySelectorAll(".ag-preset-btn.is-active").forEach((n) => n.classList.remove("is-active"));
                scheduleSliderPreview();
            };

            const updateFromClientX = (clientX) => {
                const rect = sliderEl.getBoundingClientRect();
                if (rect.width <= 0) return;
                const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
                applySliderVal(min + ratio * (max - min));
            };

            let activePointerId = null;
            let dragging = false;

            const onWindowMove = (ev) => {
                if (!dragging) return;
                ev.preventDefault();
                ev.stopPropagation();
                updateFromClientX(ev.clientX);
            };
            const onWindowUp = (ev) => {
                if (!dragging) return;
                dragging = false;
                isDraggingSlider = false;
                sliderEl.classList.remove("is-dragging");
                if (activePointerId !== null) {
                    try { sliderEl.releasePointerCapture(activePointerId); } catch {}
                    activePointerId = null;
                }
                window.removeEventListener("pointermove", onWindowMove, true);
                window.removeEventListener("mousemove", onWindowMove, true);
                window.removeEventListener("pointerup", onWindowUp, true);
                window.removeEventListener("mouseup", onWindowUp, true);
                window.removeEventListener("pointercancel", onWindowUp, true);
                window.removeEventListener("blur", onWindowUp);
                if (ev && typeof ev.clientX === "number") updateFromClientX(ev.clientX);
                savePrefsLocalOnly();
            };

            const startDrag = (ev) => {
                if (ev.button !== undefined && ev.button !== 0) return;
                ev.preventDefault();
                ev.stopPropagation();
                if (dragging) return;
                dragging = true;
                isDraggingSlider = true;
                sliderEl.classList.add("is-dragging");
                if (typeof ev.pointerId === "number") {
                    activePointerId = ev.pointerId;
                    try { sliderEl.setPointerCapture(ev.pointerId); } catch {}
                }
                updateFromClientX(ev.clientX);
                window.addEventListener("pointermove", onWindowMove, true);
                window.addEventListener("mousemove", onWindowMove, true);
                window.addEventListener("pointerup", onWindowUp, true);
                window.addEventListener("mouseup", onWindowUp, true);
                window.addEventListener("pointercancel", onWindowUp, true);
                window.addEventListener("blur", onWindowUp);
            };

            sliderEl.addEventListener("pointerdown", startDrag);
            sliderEl.addEventListener("mousedown", startDrag);
            sliderEl.addEventListener("keydown", (e) => {
                const cur = Math.round((prefs[key] || 0) * 100);
                if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                    e.preventDefault();
                    applySliderVal(cur + step);
                    savePrefsLocalOnly();
                } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                    e.preventDefault();
                    applySliderVal(cur - step);
                    savePrefsLocalOnly();
                }
            });
        });
    }

    function togglePopover(btn) {
        popoverOpen = !popoverOpen;
        if (!popoverOpen) {
            closePopover();
            return;
        }
        renderPopover();
        const pop = document.getElementById(POPOVER_ID);
        if (pop && btn) {
            pop.style.display = "flex";
            positionPopover(pop, btn);
        }
    }

    function toggleEnabledWithOsd() {
        prefs.enabled = !prefs.enabled;
        savePrefs();
        syncButtonVisual();
        if (popoverOpen) renderPopover();
        ensureLoopRunning();
        if (prefs.enabled) {
            snapNextFrame = true;
            renderSingleSnapshot();
        }
        showOsd(prefs.enabled ? "Ambient Glow: On" : "Ambient Glow: Off");
    }

    function ensurePlayerButton() {
        if (!alive || !prefs.showPlayerButton || !isPlayerRoute()) {
            document.getElementById(BTN_ID)?.remove();
            if (!isPlayerRoute()) closePopover();
            return;
        }

        const menuBox = document.querySelector('[class*="control-bar-buttons-menu-container-"]');
        if (!menuBox) return;

        let btn = document.getElementById(BTN_ID);
        if (!btn) {
            ensureStyles();
            const children = Array.from(menuBox.children);
            const sibling =
                children.find(
                    (el) =>
                        el.id !== "stremiosync-dock" &&
                        typeof el.className === "string" &&
                        el.className.includes("control-bar-button-") &&
                        !/disabled/i.test(el.className)
                ) ||
                children.find(
                    (el) =>
                        el.id !== "stremiosync-dock" &&
                        typeof el.className === "string" &&
                        el.className.includes("control-bar-button-")
                );

            btn = document.createElement("div");
            btn.id = BTN_ID;
            btn.setAttribute("role", "button");
            btn.setAttribute("tabindex", "0");
            if (sibling && typeof sibling.className === "string") {
                btn.className = sibling.className
                    .split(/\s+/)
                    .filter((c) => c && !/^(disabled|active|selected|open)$/i.test(c) && !/disabled/i.test(c))
                    .join(" ");
            }
            btn.innerHTML = GLOW_ICON_SVG;
            stopPlayerPropagation(btn);

            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                togglePopover(btn);
            });
            btn.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                e.stopPropagation();
                closePopover();
                toggleEnabledWithOsd();
            });
            btn.addEventListener("auxclick", (e) => {
                if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    closePopover();
                    toggleEnabledWithOsd();
                }
            });
            btn.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    togglePopover(btn);
                }
            });

            menuBox.insertBefore(btn, menuBox.firstChild);
        }

        syncButtonVisual();
    }

    function scheduleButtonSync() {
        if (!alive || btnSyncRaf) return;
        const existingBtn = document.getElementById(BTN_ID);
        if (existingBtn && existingBtn.isConnected && (!prefs.enabled || rafId || isPaused)) {
            return;
        }
        btnSyncRaf = requestAnimationFrame(() => {
            btnSyncRaf = 0;
            ensurePlayerButton();
            if (isPlayerRoute() && prefs.enabled && !isPaused) ensureLoopRunning();
        });
    }

    // -------------------- Native Plugin Settings Modal Integration --------------------
    function setupPluginSettings() {
        try {
            const bridge = getScopedSettingsBridge();
            if (!bridge) return;
            Promise.resolve(
                bridge.register([
                    {
                        key: "preset",
                        type: "select",
                        label: "Glow Style Preset",
                        description: "Controls clarity vs softness of the ambient cinema bar extension.",
                        defaultValue: prefs.preset === "custom" ? "cinema" : prefs.preset,
                        options: [
                            { label: "Clear (Crisp Extension)", value: "clear" },
                            { label: "Cinema (Balanced Extension)", value: "cinema" },
                            { label: "Vivid (Rich Extension)", value: "vivid" },
                            { label: "Dreamy (Soft Diffused Glow)", value: "dreamy" },
                        ],
                    },
                    {
                        key: "detectBakedBars",
                        type: "toggle",
                        label: "Auto-Detect Baked-In Cinema Bars",
                        description: "Detects 21:9 / 2.39:1 black bars encoded inside 16:9 video files (immune to dark scenes).",
                        defaultValue: prefs.detectBakedBars,
                    },
                    {
                        key: "subtitleSafe",
                        type: "toggle",
                        label: "Subtitle-Safe Blending",
                        description: "Uses Screen blending plus a soft lower-center cushion so subtitles stay crisp over bright glow.",
                        defaultValue: prefs.subtitleSafe,
                    },
                    {
                        key: "edgeAuraOnFullFrame",
                        type: "toggle",
                        label: "Subtle Edge Aura on Full 16:9",
                        description: "Adds a soft ambient rim even when a show fills the entire screen with no black bars.",
                        defaultValue: prefs.edgeAuraOnFullFrame,
                    },
                    {
                        key: "showPlayerButton",
                        type: "toggle",
                        label: "Show Player Control Bar Button",
                        description: "Adds an Ambient Glow quick-controls button in the video player bar.",
                        defaultValue: prefs.showPlayerButton,
                    },
                    {
                        key: "shortcutEnabled",
                        type: "toggle",
                        label: "Keyboard Shortcut (Alt+G)",
                        description: "Toggle Ambient Glow on or off anytime during playback with Alt+G.",
                        defaultValue: prefs.shortcutEnabled,
                    },
                ])
            ).catch(() => {});

            bridge.onSaved(async () => {
                // Ignore self-echoed saves or mid-drag events so open sliders are NEVER destroyed mid-drag!
                if (!alive || isDraggingSlider || Date.now() < suppressOnSavedUntil) return;
                try {
                    const presetVal = await bridge.get("preset");
                    if (typeof presetVal === "string" && PRESETS[presetVal] && presetVal !== prefs.preset) {
                        const p = PRESETS[presetVal];
                        prefs.preset = presetVal;
                        prefs.intensity = p.intensity;
                        prefs.blur = p.blur;
                        prefs.vibrance = p.vibrance;
                        prefs.smoothness = p.smoothness;
                        prefs.falloff = p.falloff;
                    }
                    for (const key of ["detectBakedBars", "subtitleSafe", "edgeAuraOnFullFrame", "showPlayerButton", "shortcutEnabled"]) {
                        const val = await bridge.get(key);
                        if (typeof val === "boolean") prefs[key] = val;
                    }
                    savePrefsLocalOnly();
                    if (displayCanvas) applyBlendStyle(displayCanvas);
                    ensurePlayerButton();
                    if (popoverOpen && !isDraggingSlider) renderPopover();
                    ensureLoopRunning();
                    if (prefs.enabled) renderSingleSnapshot();
                } catch {}
            });
        } catch {}
    }

    // -------------------- MPV & Player Event Hooks --------------------
    function setupPlayerHooks() {
        try {
            const api = typeof StremioEnhancedAPI !== "undefined" ? StremioEnhancedAPI : window.StremioEnhancedAPI;
            if (!api) return;

            if (api.mpv && typeof api.mpv.observe === "function") {
                mpvUnsubs.push(
                    api.mpv.observe("path", (val) => {
                        const nextPath = typeof val === "string" ? val : "";
                        if (nextPath && nextPath !== mpvCurrentPath) {
                            mpvCurrentPath = nextPath;
                            mpvVideoParams = null;
                            resetBarState();
                        } else if (!nextPath) {
                            mpvCurrentPath = "";
                        }
                    }),
                    api.mpv.observe("video-params", (val) => {
                        if (val && typeof val === "object") {
                            mpvVideoParams = val;
                            snapNextFrame = true;
                            if (isPlayerRoute() && prefs.enabled) renderSingleSnapshot();
                        }
                    }),
                    api.mpv.observe("panscan", (val) => {
                        const n = Number(val);
                        if (Number.isFinite(n)) mpvPanscan = n;
                    }),
                    api.mpv.observe("video-zoom", (val) => {
                        const n = Number(val);
                        if (Number.isFinite(n)) mpvVideoZoom = n;
                    }),
                    api.mpv.observe("keepaspect", (val) => {
                        mpvKeepAspect = val !== false && val !== "no";
                    }),
                    api.mpv.observe("sub-text", (val) => {
                        subActive = Boolean(typeof val === "string" && val.trim().length > 0);
                    })
                );
            }

            if (api.player && typeof api.player.on === "function") {
                playerUnsubs.push(
                    api.player.on("play", () => {
                        isPaused = false;
                        ensureLoopRunning();
                    }),
                    api.player.on("pause", () => {
                        isPaused = true;
                        renderSingleSnapshot();
                    }),
                    api.player.on("seeked", () => {
                        snapNextFrame = true;
                        renderSingleSnapshot();
                        ensureLoopRunning();
                    }),
                    api.player.on("ended", () => {
                        isPaused = false;
                        subActive = false;
                        resetBarState();
                        hideDisplayCanvas();
                        stopLoop();
                    })
                );
            }
        } catch {}
    }

    // -------------------- Document & Route Events --------------------
    function onHashChange() {
        closePopover();
        if (!isPlayerRoute()) {
            stopLoop();
            hideDisplayCanvas();
            resetBarState();
            document.getElementById(BTN_ID)?.remove();
        } else {
            resetBarState();
            ensurePlayerButton();
            ensureLoopRunning();
        }
    }

    function onVisibilityChange() {
        if (document.hidden) {
            stopLoop();
        } else if (isPlayerRoute() && prefs.enabled) {
            ensureLoopRunning();
        }
    }

    function onResize() {
        if (popoverOpen) {
            const pop = document.getElementById(POPOVER_ID);
            const btn = document.getElementById(BTN_ID);
            if (pop && btn) positionPopover(pop, btn);
        }
        if (isPlayerRoute() && prefs.enabled) {
            snapNextFrame = true;
            renderSingleSnapshot();
        }
    }

    function onDocumentMouseDown(e) {
        if (!popoverOpen) return;
        const t = e.target instanceof Element ? e.target : null;
        if (t?.closest(`#${POPOVER_ID}`) || t?.closest(`#${BTN_ID}`)) return;
        closePopover();
    }

    function onDocumentKeyDown(e) {
        if (e.key === "Escape" && popoverOpen) {
            e.preventDefault();
            e.stopPropagation();
            closePopover();
            return;
        }
        if (
            prefs.shortcutEnabled &&
            isPlayerRoute() &&
            !isEditableTarget(e.target) &&
            e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey &&
            (e.code === "KeyG" || e.key.toLowerCase() === "g")
        ) {
            e.preventDefault();
            e.stopPropagation();
            toggleEnabledWithOsd();
        }
    }

    function onPluginsChanged(e) {
        const detail = e?.detail;
        if (detail && detail.pluginName === PLUGIN_FILENAME && detail.loaded === false) {
            cleanup();
        }
    }

    function cleanup() {
        if (!alive) return;
        alive = false;
        stopLoop();
        if (btnSyncRaf) {
            cancelAnimationFrame(btnSyncRaf);
            btnSyncRaf = 0;
        }
        if (sliderPreviewRaf) {
            cancelAnimationFrame(sliderPreviewRaf);
            sliderPreviewRaf = 0;
        }
        if (osdTimer) {
            clearTimeout(osdTimer);
            osdTimer = null;
        }
        if (domObserver) {
            domObserver.disconnect();
            domObserver = null;
        }
        for (const unsub of mpvUnsubs) {
            try { unsub(); } catch {}
        }
        mpvUnsubs.length = 0;
        for (const unsub of playerUnsubs) {
            try { unsub(); } catch {}
        }
        playerUnsubs.length = 0;

        window.removeEventListener("hashchange", onHashChange);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        document.removeEventListener("mousedown", onDocumentMouseDown, true);
        document.removeEventListener("keydown", onDocumentKeyDown, true);

        document.getElementById(CANVAS_ID)?.remove();
        document.getElementById(BTN_ID)?.remove();
        document.getElementById(POPOVER_ID)?.remove();
        document.getElementById(OSD_ID)?.remove();
        document.getElementById(STYLE_ID)?.remove();
        displayCanvas = null;
        displayCtx = null;
    }

    function init() {
        if (!document.body) {
            document.addEventListener("DOMContentLoaded", init, { once: true });
            return;
        }
        ensureStyles();
        setupPluginSettings();
        setupPlayerHooks();

        domObserver = new MutationObserver(() => {
            if (!alive || !isPlayerRoute()) return;
            scheduleButtonSync();
        });
        domObserver.observe(document.body, { childList: true, subtree: true });

        window.addEventListener("hashchange", onHashChange);
        window.addEventListener("resize", onResize);
        window.addEventListener("imberio:plugins-changed", onPluginsChanged);
        document.addEventListener("visibilitychange", onVisibilityChange);
        document.addEventListener("mousedown", onDocumentMouseDown, true);
        document.addEventListener("keydown", onDocumentKeyDown, true);

        if (isPlayerRoute()) {
            ensurePlayerButton();
            ensureLoopRunning();
        }
    }

    window.__imberioAmbientGlowCleanup = cleanup;
    init();
})();

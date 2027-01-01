/**
 * @name Ambient Glow
 * @description Replaces cinema black bars on top, bottom, and sides with a real-time immersive ambient glow extending smoothly from the active video frame.
 * @version 1.0.0
 * @author iiMBdr
 * @default false
 * @changelog Initial release: real-time GPU-accelerated mirrored ambient glow for MPV & HTML5 video, dual mathematical + baked-in cinema bar detection, temporal smoothing, subtitle-safe blending, and sleek in-player acrylic controls.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/AmbientGlow.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioAmbientGlowCleanup === "function") {
        try { window.__imberioAmbientGlowCleanup(); } catch {}
    }

    const PLUGIN_FILENAME = "AmbientGlow.plugin.js";
    const STORAGE_KEY = "imberio_ambient_glow_prefs_v1";
    const STYLE_ID = "imberio-ambient-glow-style";
    const CANVAS_ID = "imberio-ambient-glow-canvas";
    const BTN_ID = "imberio-ambient-glow-btn";
    const POPOVER_ID = "imberio-ambient-glow-popover";
    const OSD_ID = "imberio-ambient-glow-osd";

    // Tiny GPU buffer dimensions — upscaled with bilinear GPU filtering for ultra-creamy 0.3% CPU glow
    const SW = 96;
    const SH = 54;
    const GW = 192;
    const GH = 108;
    const PAD = 24;
    const BW = GW + PAD * 2;
    const BH = GH + PAD * 2;
    const FRAME_INTERVAL_MS = 33; // ~30fps smooth ambient update
    const BAR_SCAN_INTERVAL_MS = 180;

    const PRESETS = {
        subtle: { intensity: 0.48, blur: 0.78, vibrance: 1.25, smoothness: 0.72, falloff: 0.58 },
        cinema: { intensity: 0.68, blur: 0.70, vibrance: 1.45, smoothness: 0.65, falloff: 0.48 },
        vivid: { intensity: 0.88, blur: 0.58, vibrance: 1.75, smoothness: 0.52, falloff: 0.34 },
        dreamy: { intensity: 0.74, blur: 0.94, vibrance: 1.55, smoothness: 0.84, falloff: 0.42 },
    };

    const DEFAULT_PREFS = {
        enabled: true,
        preset: "cinema",
        intensity: 0.68,
        blur: 0.70,
        vibrance: 1.45,
        smoothness: 0.65,
        falloff: 0.48,
        detectBakedBars: true,
        subtitleSafe: true,
        edgeAuraOnFullFrame: false,
        blendMode: "screen", // "screen" | "lighten" | "normal"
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
    let osdTimer = null;
    let domObserver = null;
    let btnSyncRaf = 0;

    // Playback & MPV metadata state
    let isPaused = false;
    let subActive = false;
    let mpvVideoParams = null;
    let mpvPanscan = 0;
    let mpvVideoZoom = 0;
    let mpvKeepAspect = true;
    const mpvUnsubs = [];
    const playerUnsubs = [];

    // Bar detection state (normalized [0..0.32] fractions of frame W/H)
    const curBars = { top: 0, bottom: 0, left: 0, right: 0 };
    const lockedBaked = { top: 0, bottom: 0, left: 0, right: 0 };
    const growStreak = { tb: 0, lr: 0, tbCand: 0, lrCand: 0 };
    const shrinkStreak = { tb: 0, lr: 0 };
    let visibilityAlpha = 0;
    let activeMountMode = ""; // "mpv" | "html5" | ""
    let activeSourceKind = "";

    // Offscreen GPU buffers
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

    const blurCanvas = document.createElement("canvas");
    blurCanvas.width = BW;
    blurCanvas.height = BH;
    const blurCtx = blurCanvas.getContext("2d", { alpha: false });

    let displayCanvas = null;
    let displayCtx = null;

    function clamp(v, lo, hi) {
        return Math.max(lo, Math.min(hi, v));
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

    const PLUGIN_BASE = "AmbientGlow";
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

    function savePrefs() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
        } catch {}
        try {
            const bridge = getScopedSettingsBridge();
            if (bridge) {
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
            #${POPOVER_ID} input[type="range"] {
                -webkit-appearance: none;
                appearance: none;
                width: 100%;
                height: 4px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.16);
                outline: none;
                cursor: pointer;
            }
            #${POPOVER_ID} input[type="range"]::-webkit-slider-thumb {
                -webkit-appearance: none;
                appearance: none;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: #c4b5fd;
                border: 2px solid #161229;
                box-shadow: 0 0 8px rgba(139, 92, 246, 0.65);
                cursor: pointer;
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
            ? prefs.blendMode === "lighten" ? "lighten" : "screen"
            : prefs.blendMode || "normal";
        if (canvas.style.mixBlendMode !== mode) {
            canvas.style.mixBlendMode = mode;
        }
    }

    function ensureDisplayCanvas(source) {
        if (!document.body) return null;
        ensureStyles();

        if (!displayCanvas || !displayCanvas.isConnected) {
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

        // MPV mode: use exact video-params aspect ratio when not zoomed/panscanned
        if (!mpvKeepAspect || Math.abs(mpvPanscan) > 0.005 || Math.abs(mpvVideoZoom) > 0.005) {
            return out;
        }
        if (!mpvVideoParams || typeof mpvVideoParams !== "object") return out;
        const viewW = source.w || window.innerWidth;
        const viewH = source.h || window.innerHeight;
        if (viewW <= 0 || viewH <= 0) return out;

        const paramAspect = Number(mpvVideoParams.aspect || mpvVideoParams["par-aspect"] || 0);
        const paramW = Number(mpvVideoParams.dw || mpvVideoParams.w || 0);
        const paramH = Number(mpvVideoParams.dh || mpvVideoParams.h || 0);
        const vidAspect = paramAspect > 0.2 ? paramAspect : paramW > 0 && paramH > 0 ? paramW / paramH : 0;
        if (vidAspect <= 0.2) return out;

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

        let data;
        try {
            data = sampleCtx.getImageData(0, 0, SW, SH).data;
        } catch {
            return;
        }

        // Guard against fade-to-black / pitch-black scenes: inspect central 50% luminance
        let brightCenterPx = 0;
        let maxLuma = 0;
        const cx0 = Math.floor(SW * 0.25);
        const cx1 = Math.ceil(SW * 0.75);
        const cy0 = Math.floor(SH * 0.28);
        const cy1 = Math.ceil(SH * 0.72);
        for (let y = cy0; y < cy1; y += 2) {
            for (let x = cx0; x < cx1; x += 2) {
                const idx = (y * SW + x) * 4;
                const peak = Math.max(data[idx], data[idx + 1], data[idx + 2]);
                if (peak > maxLuma) maxLuma = peak;
                if (peak > 24) brightCenterPx++;
            }
        }
        // Hold locked bar geometry during dark transitions / fades
        if (maxLuma < 28 || brightCenterPx < 8) return;

        const DARK_THRESH = 20;
        const maxScanY = Math.floor(SH * 0.31);
        const maxScanX = Math.floor(SW * 0.31);

        const isRowActiveVideo = (y) => {
            let totalNonBlack = 0;
            let outerNonBlack = 0;
            const xStart = 3;
            const xEnd = SW - 3;
            const span = xEnd - xStart;
            const outerLeftEnd = Math.floor(SW * 0.28);
            const outerRightStart = Math.ceil(SW * 0.72);
            const outerSpan = (outerLeftEnd - xStart) + (xEnd - outerRightStart);

            for (let x = xStart; x < xEnd; x++) {
                const idx = (y * SW + x) * 4;
                const peak = Math.max(data[idx], data[idx + 1], data[idx + 2]);
                if (peak > DARK_THRESH) {
                    totalNonBlack++;
                    if (x < outerLeftEnd || x >= outerRightStart) outerNonBlack++;
                }
            }
            // Immune to centered subtitles in bottom black bar (subtitles never light up outer corners)
            return outerNonBlack >= outerSpan * 0.14 || totalNonBlack >= span * 0.42;
        };

        const isColActiveVideo = (x) => {
            let nonBlack = 0;
            const yStart = Math.max(2, Math.floor(mathBars.top * SH) + 2);
            const yEnd = Math.min(SH - 2, Math.ceil((1 - mathBars.bottom) * SH) - 2);
            const span = Math.max(1, yEnd - yStart);
            for (let y = yStart; y < yEnd; y++) {
                const idx = (y * SW + x) * 4;
                if (Math.max(data[idx], data[idx + 1], data[idx + 2]) > DARK_THRESH) {
                    nonBlack++;
                }
            }
            return nonBlack >= span * 0.14;
        };

        let rawTop = 0;
        for (let y = 0; y < maxScanY; y++) {
            if (isRowActiveVideo(y)) break;
            rawTop = y + 1;
        }
        let rawBottom = 0;
        for (let y = SH - 1; y >= SH - maxScanY; y--) {
            if (isRowActiveVideo(y)) break;
            rawBottom = SH - y;
        }

        // Cinema letterbox bars are symmetric; rejects dark night skies above bright ground!
        let symTB = 0;
        if (rawTop >= 2 && rawBottom >= 2 && Math.abs(rawTop - rawBottom) <= 4) {
            symTB = Math.min(rawTop, rawBottom) / SH;
        }

        if (symTB < lockedBaked.top - 0.025) {
            shrinkStreak.tb++;
            growStreak.tb = 0;
            if (shrinkStreak.tb >= 2) {
                lockedBaked.top = symTB;
                lockedBaked.bottom = symTB;
                shrinkStreak.tb = 0;
            }
        } else if (symTB > Math.max(lockedBaked.top, mathBars.top) + 0.02) {
            shrinkStreak.tb = 0;
            if (Math.abs(symTB - growStreak.tbCand) <= 0.03) {
                growStreak.tb++;
            } else {
                growStreak.tbCand = symTB;
                growStreak.tb = 1;
            }
            if (growStreak.tb >= 5) {
                lockedBaked.top = symTB;
                lockedBaked.bottom = symTB;
                growStreak.tb = 0;
            }
        } else {
            shrinkStreak.tb = 0;
            growStreak.tb = 0;
        }

        // Pillarbox check (4:3 anime/classic TV or 16:9 on ultrawide monitor)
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
        let symLR = 0;
        if (rawLeft >= 3 && rawRight >= 3 && Math.abs(rawLeft - rawRight) <= 4) {
            symLR = Math.min(rawLeft, rawRight) / SW;
        }

        if (symLR < lockedBaked.left - 0.025) {
            shrinkStreak.lr++;
            growStreak.lr = 0;
            if (shrinkStreak.lr >= 2) {
                lockedBaked.left = symLR;
                lockedBaked.right = symLR;
                shrinkStreak.lr = 0;
            }
        } else if (symLR > Math.max(lockedBaked.left, mathBars.left) + 0.02) {
            shrinkStreak.lr = 0;
            if (Math.abs(symLR - growStreak.lrCand) <= 0.03) {
                growStreak.lr++;
            } else {
                growStreak.lrCand = symLR;
                growStreak.lr = 1;
            }
            if (growStreak.lr >= 5) {
                lockedBaked.left = symLR;
                lockedBaked.right = symLR;
                growStreak.lr = 0;
            }
        } else {
            shrinkStreak.lr = 0;
            growStreak.lr = 0;
        }
    }

    // -------------------- Cinema Ambient Glow Renderer --------------------
    function sampleSourceIntoBuffer(source) {
        if (!sampleCtx) return false;
        try {
            if (source.kind === "mpv") {
                sampleCtx.drawImage(source.el, 0, 0, source.w, source.h, 0, 0, SW, SH);
                return true;
            }
            // HTML5 <video>: place video inside 16:9 sample canvas using exact object-fit: contain geometry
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

        const barLerp = forceSnap || snapNextFrame ? 1 : 0.16;
        curBars.top += (targetTop - curBars.top) * barLerp;
        curBars.bottom += (targetBottom - curBars.bottom) * barLerp;
        curBars.left += (targetLeft - curBars.left) * barLerp;
        curBars.right += (targetRight - curBars.right) * barLerp;

        const hasLetterbox = curBars.top > 0.008 || curBars.bottom > 0.008;
        const hasPillarbox = curBars.left > 0.008 || curBars.right > 0.008;
        const shouldShow = hasLetterbox || hasPillarbox || prefs.edgeAuraOnFullFrame;

        const targetVis = shouldShow ? 1 : 0;
        visibilityAlpha += (targetVis - visibilityAlpha) * (forceSnap ? 1 : 0.14);

        if (visibilityAlpha < 0.008) {
            hideDisplayCanvas();
            return;
        }

        const canvas = ensureDisplayCanvas(source);
        if (!canvas || !displayCtx || !rawGlowCtx || !smoothCtx || !padCtx || !blurCtx) return;
        if (canvas.style.display !== "block") {
            canvas.style.display = "block";
        }

        // Effective visual bar depth (falls back to subtle 5.5% border aura ONLY if edgeAuraOnFullFrame is enabled)
        const effTop = hasLetterbox ? curBars.top : prefs.edgeAuraOnFullFrame && !hasPillarbox ? 0.055 : 0;
        const effBottom = hasLetterbox ? curBars.bottom : prefs.edgeAuraOnFullFrame && !hasPillarbox ? 0.055 : 0;
        const effLeft = hasPillarbox ? curBars.left : 0;
        const effRight = hasPillarbox ? curBars.right : 0;

        const actLeftS = curBars.left * SW;
        const actTopS = curBars.top * SH;
        const actWS = Math.max(4, (1 - curBars.left - curBars.right) * SW);
        const actHS = Math.max(4, (1 - curBars.top - curBars.bottom) * SH);

        // 1. Build edge-anchored mirrored extension into rawGlowCanvas
        rawGlowCtx.globalCompositeOperation = "source-over";
        rawGlowCtx.globalAlpha = 1;
        rawGlowCtx.drawImage(sampleCanvas, actLeftS, actTopS, actWS, actHS, 0, 0, GW, GH);

        const stripHS = Math.max(3, actHS * 0.20);
        const stripWS = Math.max(4, actWS * 0.20);
        const topPx = effTop * GH;
        const botPx = effBottom * GH;
        const leftPx = effLeft * GW;
        const rightPx = effRight * GW;
        const overlap = 5;

        if (topPx > 0.5) {
            // Mirror top edge strip seamlessly upward from active frame border
            rawGlowCtx.save();
            rawGlowCtx.translate(0, topPx + overlap);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS, actWS, stripHS,
                0, 0, GW, topPx + overlap
            );
            rawGlowCtx.restore();
        }

        if (botPx > 0.5) {
            // Mirror bottom edge strip seamlessly downward from active frame border
            rawGlowCtx.save();
            rawGlowCtx.translate(0, GH - botPx - overlap);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS + actHS - stripHS, actWS, stripHS,
                0, -(botPx + overlap), GW, botPx + overlap
            );
            rawGlowCtx.restore();
        }

        if (leftPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(leftPx + overlap, 0);
            rawGlowCtx.scale(-1, 1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS, actTopS, stripWS, actHS,
                0, 0, leftPx + overlap, GH
            );
            rawGlowCtx.restore();
        }

        if (rightPx > 0.5) {
            rawGlowCtx.save();
            rawGlowCtx.translate(GW - rightPx - overlap, 0);
            rawGlowCtx.scale(-1, 1);
            rawGlowCtx.drawImage(
                sampleCanvas,
                actLeftS + actWS - stripWS, actTopS, stripWS, actHS,
                -(rightPx + overlap), 0, rightPx + overlap, GH
            );
            rawGlowCtx.restore();
        }

        // 2. Exponential temporal smoothing (silky cinematic glow, zero strobe flicker!)
        const emaAlpha = forceSnap || snapNextFrame
            ? 1
            : clamp(0.42 - prefs.smoothness * 0.34, 0.06, 0.45);
        snapNextFrame = false;

        smoothCtx.globalCompositeOperation = "source-over";
        smoothCtx.globalAlpha = emaAlpha;
        smoothCtx.drawImage(rawGlowCanvas, 0, 0);
        smoothCtx.globalAlpha = 1;

        // 3. Edge-clamped padded GPU blur + vibrance boost (zero dark outer-edge vignette!)
        padCtx.drawImage(smoothCanvas, 0, 0, GW, GH, PAD, PAD, GW, GH);
        // Clamp edges outward into PAD border so Gaussian blur stays lush all the way to screen edge
        padCtx.drawImage(smoothCanvas, 0, 0, GW, 1, PAD, 0, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, GW, 1, PAD, PAD + GH, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, GH, 0, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, GH, PAD + GW, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, 1, 0, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, 1, PAD + GW, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, 1, 1, 0, PAD + GH, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, GH - 1, 1, 1, PAD + GW, PAD + GH, PAD, PAD);

        const blurPx = (6 + prefs.blur * 14).toFixed(1);
        const sat = prefs.vibrance.toFixed(2);
        // Soft brightness ceiling prevents blinding snow scenes & preserves subtitle contrast
        const bright = (0.78 + prefs.intensity * 0.24).toFixed(2);

        blurCtx.save();
        blurCtx.filter = `blur(${blurPx}px) saturate(${sat}) brightness(${bright})`;
        blurCtx.drawImage(padCanvas, 0, 0);
        blurCtx.restore();

        // 4. Composite final clean glow onto displayCanvas with natural falloff + feathered cutout
        displayCtx.globalCompositeOperation = "source-over";
        displayCtx.clearRect(0, 0, GW, GH);
        displayCtx.globalAlpha = clamp(prefs.intensity * visibilityAlpha, 0, 1);
        displayCtx.drawImage(blurCanvas, PAD, PAD, GW, GH, 0, 0, GW, GH);
        displayCtx.globalAlpha = 1;

        // Subtle organic falloff radiating outward from video edge toward screen bezel
        const outerMin = clamp(1 - prefs.falloff, 0.22, 0.95);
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

        // Exact flush cutout at video boundary: 0 dark gap outside & 0 bright screen-blend halo inside video!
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
            if (!hasLetterbox && !hasPillarbox) {
                displayCtx.shadowColor = "#000";
                displayCtx.shadowBlur = 6.0;
            }
            displayCtx.fillRect(cutLeft, cutTop, cutW, cutH);
            displayCtx.restore();
        }

        // Subtle subtitle contrast cushion ONLY when a subtitle line is actively shown inside bottom bar
        if (prefs.subtitleSafe && subActive && botPx > 3) {
            const cx = GW * 0.5;
            const cy = GH - botPx * 0.46;
            const rx = GW * 0.34;
            const ry = Math.max(5, botPx * 0.52);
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

        // Zero idle CPU while paused once transition finishes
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
        for (const evt of ["mousedown", "mouseup", "pointerdown", "pointerup", "click", "dblclick"]) {
            el.addEventListener(evt, (e) => e.stopPropagation());
        }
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

    function renderPopover() {
        let pop = document.getElementById(POPOVER_ID);
        if (!pop) {
            ensureStyles();
            pop = document.createElement("div");
            pop.id = POPOVER_ID;
            stopPlayerPropagation(pop);
            document.body.appendChild(pop);
        }

        const pct = (v) => `${Math.round(v * 100)}%`;
        pop.innerHTML = `
            <div class="ag-head">
                <div class="ag-title-wrap">
                    <span class="ag-title-dot${prefs.enabled ? "" : " is-off"}"></span>
                    <span>Ambient Glow</span>
                </div>
                <button type="button" class="ag-switch${prefs.enabled ? " is-on" : ""}" data-ag-toggle="enabled" aria-label="Toggle Ambient Glow"></button>
            </div>
            <div class="ag-presets">
                ${["subtle", "cinema", "vivid", "dreamy"]
                    .map(
                        (id) =>
                            `<button type="button" class="ag-preset-btn${prefs.preset === id ? " is-active" : ""}" data-ag-preset="${id}">${id[0].toUpperCase() + id.slice(1)}</button>`
                    )
                    .join("")}
            </div>
            <div class="ag-sliders">
                <div class="ag-slider-row">
                    <div class="ag-slider-head"><span>Intensity</span><span class="ag-slider-val" data-ag-val="intensity">${pct(prefs.intensity)}</span></div>
                    <input type="range" min="20" max="100" step="1" value="${Math.round(prefs.intensity * 100)}" data-ag-slider="intensity" />
                </div>
                <div class="ag-slider-row">
                    <div class="ag-slider-head"><span>Softness</span><span class="ag-slider-val" data-ag-val="blur">${pct(prefs.blur)}</span></div>
                    <input type="range" min="15" max="100" step="1" value="${Math.round(prefs.blur * 100)}" data-ag-slider="blur" />
                </div>
                <div class="ag-slider-row">
                    <div class="ag-slider-head"><span>Vibrance</span><span class="ag-slider-val" data-ag-val="vibrance">${pct(prefs.vibrance)}</span></div>
                    <input type="range" min="100" max="200" step="5" value="${Math.round(prefs.vibrance * 100)}" data-ag-slider="vibrance" />
                </div>
                <div class="ag-slider-row">
                    <div class="ag-slider-head"><span>Smoothness</span><span class="ag-slider-val" data-ag-val="smoothness">${pct(prefs.smoothness)}</span></div>
                    <input type="range" min="10" max="92" step="1" value="${Math.round(prefs.smoothness * 100)}" data-ag-slider="smoothness" />
                </div>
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
                savePrefs();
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
                savePrefs();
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

        pop.querySelectorAll("[data-ag-slider]").forEach((inp) => {
            inp.addEventListener("input", () => {
                const key = inp.getAttribute("data-ag-slider");
                if (!key) return;
                const num = Number(inp.value) / 100;
                prefs[key] = num;
                prefs.preset = "custom";
                const valEl = pop.querySelector(`[data-ag-val="${key}"]`);
                if (valEl) valEl.textContent = `${Math.round(num * 100)}%`;
                pop.querySelectorAll(".ag-preset-btn.is-active").forEach((n) => n.classList.remove("is-active"));
                savePrefs();
                if (prefs.enabled) renderSingleSnapshot();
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
        // O(1) fast-path: skip DOM queries while button is already mounted and loop state is settled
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
                        description: "Overall intensity, softness, vibrance, and motion smoothness of the cinema glow.",
                        defaultValue: prefs.preset === "custom" ? "cinema" : prefs.preset,
                        options: [
                            { label: "Cinema (Balanced)", value: "cinema" },
                            { label: "Subtle (Minimal)", value: "subtle" },
                            { label: "Vivid (Rich Ambilight)", value: "vivid" },
                            { label: "Dreamy (Ultra-Soft)", value: "dreamy" },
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
                if (!alive) return;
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
                    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch {}
                    if (displayCanvas) applyBlendStyle(displayCanvas);
                    ensurePlayerButton();
                    if (popoverOpen) renderPopover();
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
                    api.mpv.observe("video-params", (val) => {
                        mpvVideoParams = val && typeof val === "object" ? val : null;
                        snapNextFrame = true;
                        if (isPlayerRoute() && prefs.enabled) renderSingleSnapshot();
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

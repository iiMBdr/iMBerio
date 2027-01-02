/**
 * @name Ambient Glow
 * @description Replaces top and bottom aspect-ratio and letterboxed black bars with a clear, real-time GPU ambient extension flowing seamlessly from the active video frame.
 * @version 1.4.1
 * @author iiMBdr
 * @default false
 * @changelog Fixed Subtitle-safe blend mode, eliminated 60fps paused GPU stalls, synced paused aspect/HTML5 state, fixed slider drag leaks and custom preset persistence.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/AmbientGlow.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioAmbientGlowCleanup === "function") {
        try { window.__imberioAmbientGlowCleanup(); } catch {}
    }

    const PLUGIN_FILENAME = "AmbientGlow.plugin.js";
    const PLUGIN_BASE = "AmbientGlow";
    const STORAGE_KEY = "imberio_ambient_glow_prefs_v4";
    const STYLE_ID = "imberio-ambient-glow-style";
    const CANVAS_ID = "imberio-ambient-glow-canvas";
    const BTN_ID = "imberio-ambient-glow-btn";
    const POPOVER_ID = "imberio-ambient-glow-popover";
    const OSD_ID = "imberio-ambient-glow-osd";

    // GPU-resident offscreen buffers + tiny vertical-precision probe only for 16:9 hardcoded-matte streams
    const SW = 288;
    const SH = 162;
    const PW = 32;
    const PH = 270;
    const GW = 384;
    const GH = 216;
    const PAD = 28;
    const BW = GW + PAD * 2;
    const BH = GH + PAD * 2;
    const FRAME_INTERVAL_MS = 24; // ~42fps smoothly captures every 24/30fps film frame
    const STATS_SYNC_INTERVAL_MS = 1800;
    const MATTE_PROBE_FAST_MS = 180;
    const MATTE_PROBE_LOCKED_MS = 520;
    const MATTE_MIN_FRAC = 0.035;
    const MATTE_MAX_FRAC = 0.195;

    const PRESETS = {
        clear: { intensity: 1.00, blur: 0.00, vibrance: 1.00, smoothness: 0.00, falloff: 0.24 },
        cinema: { intensity: 0.86, blur: 0.26, vibrance: 1.24, smoothness: 0.30, falloff: 0.38 },
        vivid: { intensity: 0.95, blur: 0.24, vibrance: 1.50, smoothness: 0.26, falloff: 0.28 },
        dreamy: { intensity: 0.78, blur: 0.74, vibrance: 1.42, smoothness: 0.66, falloff: 0.48 },
    };

    const DEFAULT_PREFS = {
        enabled: true,
        preset: "clear",
        intensity: 1.00,
        blur: 0.00,
        vibrance: 1.00,
        smoothness: 0.00,
        falloff: 0.24,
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
    let lastStatsSyncAt = 0;
    let statsInFlight = false;
    let snapNextFrame = true;
    let hasSampledFrame = false;
    let popoverOpen = false;
    let isDraggingSlider = false;
    let activeDragCleanup = null;
    let suppressOnSavedUntil = 0;
    let lastBridgePreset = prefs.preset;
    let settingsSavedUnsub = null;
    let sliderPreviewRaf = 0;
    let osdTimer = null;
    let domObserver = null;
    let btnSyncRaf = 0;

    // Exact mathematical video metadata from MPV / HTML5 (NEVER color-based!)
    let isPaused = false;
    let subActive = false;
    let mpvVidAspect = 0;
    let mpvAspectOverride = 0;
    let mpvPanscan = 0;
    let mpvVideoZoom = 0;
    let mpvKeepAspect = true;
    let mpvOutW = 0;
    let mpvOutH = 0;
    let lastMediaPath = "";
    const mpvUnsubs = [];
    const playerUnsubs = [];
    let boundHtml5Video = null;

    // Smooth top/bottom letterbox fraction [0..0.34] — left/right are ALWAYS 0
    let curBarTB = 0;
    let visibilityAlpha = 0;
    let activeMountMode = ""; // "mpv" | "html5" | ""
    let activeSourceKind = "";
    let lastClipPath = "";

    // Zero-blink hardcoded-matte detector state (used ONLY when container aspect ratio is 16:9 / mathBarTB === 0)
    let lastMatteProbeAt = 0;
    let pausedProbeNonce = 0;
    let lastProbedPausedKey = "";
    let matteLockedBar = 0;
    let matteCandidateBar = 0;
    let matteCandidateHits = 0;
    let matteShrinkHits = 0;
    let matteGrowCandidate = 0;
    let matteGrowHits = 0;
    let seenFullFrameProof = false;
    let fullFrameProofHits = 0;

    // 100% GPU-accelerated offscreen canvases
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = SW;
    sampleCanvas.height = SH;
    const sampleCtx = sampleCanvas.getContext("2d", { alpha: false });

    // Dedicated tiny vertical-precision probe canvas (32x270 = 8.6K px, only read when mathBarTB === 0)
    const probeCanvas = document.createElement("canvas");
    probeCanvas.width = PW;
    probeCanvas.height = PH;
    const probeCtx = probeCanvas.getContext("2d", { alpha: false, willReadFrequently: true });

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

    function parseAspectRatioValue(raw) {
        if (typeof raw === "number") {
            return Number.isFinite(raw) && raw > 0.2 ? raw : 0;
        }
        if (typeof raw !== "string") return 0;
        const s = raw.trim().toLowerCase();
        if (!s || s === "no" || s === "-1" || s === "auto" || s === "default") return 0;
        if (s.includes(":")) {
            const [a, b] = s.split(":").map(Number);
            if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) return a / b;
            return 0;
        }
        const n = Number(s);
        return Number.isFinite(n) && n > 0.2 ? n : 0;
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
            const rawV4 = localStorage.getItem(STORAGE_KEY);
            if (rawV4) {
                const parsed = JSON.parse(rawV4);
                if (parsed && typeof parsed === "object") {
                    return { ...DEFAULT_PREFS, ...parsed };
                }
            }
            const legacyRaw =
                localStorage.getItem("imberio_ambient_glow_prefs_v3") ||
                localStorage.getItem("imberio_ambient_glow_prefs_v2");
            if (legacyRaw) {
                const parsed = JSON.parse(legacyRaw);
                if (parsed && typeof parsed === "object") {
                    const isUntouchedLegacyCinemaDefault =
                        parsed.preset === "cinema" &&
                        Math.abs(Number(parsed.intensity) - 0.86) < 0.005 &&
                        Math.abs(Number(parsed.blur) - 0.26) < 0.005 &&
                        Math.abs(Number(parsed.vibrance) - 1.24) < 0.005 &&
                        Math.abs(Number(parsed.smoothness) - 0.30) < 0.005;
                    if (isUntouchedLegacyCinemaDefault) {
                        return {
                            ...DEFAULT_PREFS,
                            enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_PREFS.enabled,
                            subtitleSafe: typeof parsed.subtitleSafe === "boolean" ? parsed.subtitleSafe : DEFAULT_PREFS.subtitleSafe,
                            edgeAuraOnFullFrame: typeof parsed.edgeAuraOnFullFrame === "boolean" ? parsed.edgeAuraOnFullFrame : DEFAULT_PREFS.edgeAuraOnFullFrame,
                            showPlayerButton: typeof parsed.showPlayerButton === "boolean" ? parsed.showPlayerButton : DEFAULT_PREFS.showPlayerButton,
                            shortcutEnabled: typeof parsed.shortcutEnabled === "boolean" ? parsed.shortcutEnabled : DEFAULT_PREFS.shortcutEnabled,
                        };
                    }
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

    function savePresetToBridge() {
        try {
            const bridge = getScopedSettingsBridge();
            if (bridge && (prefs.preset === "custom" || PRESETS[prefs.preset])) {
                suppressOnSavedUntil = Date.now() + 900;
                lastBridgePreset = prefs.preset;
                Promise.resolve(bridge.save("preset", prefs.preset)).catch(() => {});
            }
        } catch {}
    }

    function savePrefs(syncSettingsBridge = false) {
        savePrefsLocalOnly();
        if (!syncSettingsBridge) return;
        try {
            const bridge = getScopedSettingsBridge();
            if (bridge) {
                suppressOnSavedUntil = Date.now() + 900;
                if (prefs.preset === "custom" || (prefs.preset && PRESETS[prefs.preset])) {
                    lastBridgePreset = prefs.preset;
                    Promise.resolve(bridge.save("preset", prefs.preset)).catch(() => {});
                }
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

    function resetMatteDetectorState() {
        lastMatteProbeAt = 0;
        pausedProbeNonce++;
        lastProbedPausedKey = "";
        matteLockedBar = 0;
        matteCandidateBar = 0;
        matteCandidateHits = 0;
        matteShrinkHits = 0;
        matteGrowCandidate = 0;
        matteGrowHits = 0;
        seenFullFrameProof = false;
        fullFrameProofHits = 0;
    }

    function resetBarState() {
        curBarTB = 0;
        visibilityAlpha = 0;
        mpvVidAspect = 0;
        mpvOutW = 0;
        mpvOutH = 0;
        lastStatsSyncAt = 0;
        snapNextFrame = true;
        hasSampledFrame = false;
        resetMatteDetectorState();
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
                gap: 3px;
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
            ? (prefs.blendMode === "screen" ? "screen" : "lighten")
            : "normal";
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

    // -------------------- Pure Mathematical Aspect-Ratio Bar Engine (Top & Bottom Only) --------------------
    async function syncMpvPlaybackAspect(force = false) {
        if (!alive || statsInFlight || !isPlayerRoute()) return;
        const now = performance.now();
        if (!force && now - lastStatsSyncAt < STATS_SYNC_INTERVAL_MS) return;
        const api = typeof StremioEnhancedAPI !== "undefined" ? StremioEnhancedAPI : window.StremioEnhancedAPI;
        if (!api?.shell || typeof api.shell.getPlaybackStats !== "function") return;

        statsInFlight = true;
        lastStatsSyncAt = now;
        let shouldTriggerRender = false;
        try {
            const stats = await api.shell.getPlaybackStats();
            if (!alive || !stats || typeof stats !== "object") return;
            const p = typeof stats.path === "string" ? stats.path : "";
            if (p && lastMediaPath && p !== lastMediaPath) {
                resetMatteDetectorState();
                snapNextFrame = true;
                shouldTriggerRender = true;
            }
            if (p) lastMediaPath = p;

            const dw = Number(stats.dwidth || stats.width || 0);
            const dh = Number(stats.dheight || stats.height || 0);
            if (dw > 0 && dh > 0) {
                const nextAspect = dw / dh;
                if (Math.abs(nextAspect - mpvVidAspect) > 0.001) {
                    shouldTriggerRender = true;
                }
                mpvVidAspect = nextAspect;
            }
            const ow = Number(stats.outputWidth || 0);
            const oh = Number(stats.outputHeight || 0);
            if (ow > 0 && oh > 0) {
                if (ow !== mpvOutW || oh !== mpvOutH) {
                    shouldTriggerRender = true;
                }
                mpvOutW = ow;
                mpvOutH = oh;
            }
        } catch {
            // Ignore transient IPC errors
        } finally {
            statsInFlight = false;
        }

        if (alive && prefs.enabled && isPlayerRoute() && shouldTriggerRender) {
            snapNextFrame = true;
            renderSingleSnapshot();
            if (!isPaused) ensureLoopRunning();
        }
    }

    /**
     * Computes exact top & bottom letterbox bar fraction [0..0.34] purely from
     * video aspect ratio vs viewport aspect ratio (+ MPV zoom/panscan/aspect-override).
     * NEVER scans pixel colors and NEVER targets left/right sides!
     */
    function computeExactTopBottomBar(source) {
        if (source.kind === "html5") {
            const rect = source.el.getBoundingClientRect();
            const viewW = rect.width || window.innerWidth;
            const viewH = rect.height || window.innerHeight;
            if (viewW <= 0 || viewH <= 0) return 0;
            const viewAspect = viewW / viewH;
            const vidAspect = source.w / source.h;
            if (vidAspect <= viewAspect * 1.012) return 0;
            return clamp((1 - viewAspect / vidAspect) * 0.5, 0, 0.34);
        }

        if (!mpvKeepAspect) return 0;
        const vidAspect = mpvAspectOverride > 0.2 ? mpvAspectOverride : mpvVidAspect;
        if (vidAspect <= 0.2) return 0;

        const viewW = source.w || mpvOutW || window.innerWidth;
        const viewH = source.h || mpvOutH || window.innerHeight;
        if (viewW <= 0 || viewH <= 0) return 0;

        const viewAspect = viewW / viewH;
        // Only widescreen video taller-viewport letterboxing (top & bottom black bars)
        if (vidAspect <= viewAspect * 1.012) return 0;

        // Account accurately for MPV's panscan [0..1] and video-zoom (2^zoom)
        const baseActiveH = viewAspect / vidAspect;
        const panscanActiveH = baseActiveH + (1 - baseActiveH) * clamp(mpvPanscan, 0, 1);
        const zoomScale = Math.pow(2, clamp(mpvVideoZoom, -5, 5));
        const finalActiveH = clamp(panscanActiveH * zoomScale, 0.2, 1);
        const barFrac = (1 - finalActiveH) * 0.5;
        return barFrac > 0.006 ? clamp(barFrac, 0, 0.34) : 0;
    }

    // -------------------- Zero-Blink Hardcoded Top/Bottom Matte Detector (Fallback ONLY for 16:9 Matted Encodes) --------------------
    const PROBE_ALL_COLS = [1, 3, 5, 7, 9, 11, 14, 17, 20, 22, 24, 26, 28, 30];
    const PROBE_OUTER_COLS = [1, 3, 5, 7, 24, 26, 28, 30];

    function scanProbeRow(data, y, cols) {
        let maxLuma = 0;
        let maxCh = 0;
        let active9 = 0;
        const rowOff = y * PW * 4;
        for (let i = 0; i < cols.length; i++) {
            const idx = rowOff + cols[i] * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const luma = (77 * r + 150 * g + 29 * b) >> 8;
            const ch = r > g ? (r > b ? r : b) : (g > b ? g : b);
            if (luma > maxLuma) maxLuma = luma;
            if (ch > maxCh) maxCh = ch;
            if (luma >= 9) active9++;
        }
        return { maxLuma, maxCh, active9 };
    }

    function scanEdgeBand(data, yStart, yEnd, cols) {
        let peak = 0;
        let activeCols = 0;
        const lo = clamp(Math.min(yStart, yEnd), 0, PH - 1);
        const hi = clamp(Math.max(yStart, yEnd), 0, PH - 1);
        for (let i = 0; i < cols.length; i++) {
            const x = cols[i];
            let colMax = 0;
            for (let y = lo; y <= hi; y++) {
                const idx = (y * PW + x) * 4;
                const luma = (77 * data[idx] + 150 * data[idx + 1] + 29 * data[idx + 2]) >> 8;
                if (luma > colMax) colMax = luma;
            }
            if (colMax > peak) peak = colMax;
            if (colMax >= 9) activeCols++;
        }
        return { peak, activeCols };
    }

    function getPausedFrameKey(source) {
        if (source.kind === "html5") {
            const t = Number.isFinite(source.el.currentTime) ? Math.round(source.el.currentTime * 100) : 0;
            return `html5:${source.w}x${source.h}:${t}:${pausedProbeNonce}`;
        }
        return `mpv:${source.w}x${source.h}:${lastMediaPath}:${pausedProbeNonce}`;
    }

    function probeHardcodedTopBottomMatte(source, now, forceImmediate) {
        if (!probeCtx) return matteLockedBar;
        if (isPaused) {
            const pausedKey = getPausedFrameKey(source);
            if (pausedKey === lastProbedPausedKey) {
                return matteLockedBar;
            }
            lastProbedPausedKey = pausedKey;
        } else {
            lastProbedPausedKey = "";
            const interval =
                matteShrinkHits > 0
                    ? 110
                    : matteLockedBar > 0 || seenFullFrameProof
                        ? MATTE_PROBE_LOCKED_MS
                        : MATTE_PROBE_FAST_MS;
            if (!forceImmediate && lastMatteProbeAt > 0 && now - lastMatteProbeAt < interval) {
                return matteLockedBar;
            }
        }
        lastMatteProbeAt = now;

        let data;
        try {
            probeCtx.drawImage(source.el, 0, 0, source.w, source.h, 0, 0, PW, PH);
            data = probeCtx.getImageData(0, 0, PW, PH).data;
        } catch {
            return matteLockedBar;
        }

        const maxScanRow = Math.round(PH * 0.22);

        // 1. Check inner frame peak luminance so pitch-black / fade transitions NEVER alter locked state
        let innerPeak = 0;
        for (const frac of [0.30, 0.40, 0.50, 0.60, 0.70]) {
            const s = scanProbeRow(data, Math.round(PH * frac), PROBE_ALL_COLS);
            if (s.maxLuma > innerPeak) innerPeak = s.maxLuma;
        }
        if (innerPeak < 16) {
            return matteLockedBar;
        }

        // 2. Scan TOP matte across ALL 14 columns (top never has normal subtitles)
        let topRow = maxScanRow;
        for (let y = 0; y < maxScanRow; y++) {
            const s = scanProbeRow(data, y, PROBE_ALL_COLS);
            if (s.maxLuma > 10 || s.maxCh > 12) {
                topRow = y;
                break;
            }
        }

        // 3. Scan BOTTOM matte across BOTH all columns and outer-only columns (subtitle-immune)
        let botRowAll = maxScanRow;
        for (let d = 0; d < maxScanRow; d++) {
            const s = scanProbeRow(data, PH - 1 - d, PROBE_ALL_COLS);
            if (s.maxLuma > 10 || s.maxCh > 12) {
                botRowAll = d;
                break;
            }
        }
        let botRowOuter = maxScanRow;
        for (let d = 0; d < maxScanRow; d++) {
            const s = scanProbeRow(data, PH - 1 - d, PROBE_OUTER_COLS);
            if (s.maxLuma > 10 || s.maxCh > 12) {
                botRowOuter = d;
                break;
            }
        }

        // Choose subtitle-immune bottom row only when outer columns agree symmetrically with top
        let botRow = botRowAll;
        let botColsUsed = PROBE_ALL_COLS;
        if (Math.abs(topRow - botRowAll) > 6 && Math.abs(topRow - botRowOuter) <= 6 && botRowOuter >= botRowAll) {
            botRow = botRowOuter;
            botColsUsed = PROBE_OUTER_COLS;
        }

        // If both top & bottom hit maxScanRow, frame is too dark at borders -> hold previous lock
        if (topRow >= maxScanRow && botRow >= maxScanRow) {
            return matteLockedBar;
        }

        // 4. Hard full-frame proof / ratchet-down when real video pixels appear above locked matte line
        const topFrac = topRow / PH;
        const botFrac = botRow / PH;
        if (topFrac <= 0.02) {
            const topEdgeCheck = scanProbeRow(data, topRow, PROBE_ALL_COLS);
            if (topEdgeCheck.maxLuma >= 18) {
                fullFrameProofHits++;
                if (fullFrameProofHits >= 2) seenFullFrameProof = true;
                matteCandidateHits = 0;
                matteGrowHits = 0;
                if (matteLockedBar > 0) {
                    matteShrinkHits++;
                    if (matteShrinkHits >= 2) {
                        matteLockedBar = 0;
                        matteShrinkHits = 0;
                    }
                }
                return matteLockedBar;
            }
        }
        fullFrameProofHits = 0;

        if (matteLockedBar > 0 && topFrac < matteLockedBar - 0.018) {
            const check = scanProbeRow(data, topRow, PROBE_ALL_COLS);
            if (check.maxLuma >= 20) {
                matteShrinkHits++;
                if (matteShrinkHits >= 2) {
                    matteLockedBar = topFrac < MATTE_MIN_FRAC ? 0 : topFrac;
                    matteShrinkHits = 0;
                }
                return matteLockedBar;
            }
        }
        matteShrinkHits = 0;

        // 5. Evaluate symmetric cinema matte candidate
        // Offset +0.75 probe rows (~2px on 1080p) covers the half-black encoder feather edge so zero 1px black seam remains!
        const topEdgeFrac = (topRow + 0.75) / PH;
        const botEdgeFrac = (botRow + 0.75) / PH;
        const symFrac = Math.min(topEdgeFrac, botEdgeFrac);
        const symDiff = Math.abs(topFrac - botFrac);
        if (symFrac < MATTE_MIN_FRAC || symFrac > MATTE_MAX_FRAC || symDiff > 0.022) {
            matteCandidateHits = 0;
            matteGrowHits = 0;
            return matteLockedBar;
        }

        // Verify uniform pure-black matte interior (skipping 2 rows closest to transition edge)
        let topMatteMax = 0;
        for (let y = 1; y < topRow - 2; y += 2) {
            const s = scanProbeRow(data, y, PROBE_ALL_COLS);
            if (s.maxLuma > topMatteMax) topMatteMax = s.maxLuma;
        }
        let botMatteMax = 0;
        for (let d = 1; d < botRow - 2; d += 2) {
            const s = scanProbeRow(data, PH - 1 - d, botColsUsed);
            if (s.maxLuma > botMatteMax) botMatteMax = s.maxLuma;
        }
        if (topMatteMax > 8 || botMatteMax > 8) {
            matteCandidateHits = 0;
            matteGrowHits = 0;
            return matteLockedBar;
        }

        // Verify crisp horizontal step-edge right inside BOTH top and bottom boundaries
        const topEdge = scanEdgeBand(data, topRow, topRow + 3, PROBE_ALL_COLS);
        const botEdge = scanEdgeBand(data, PH - 1 - botRow - 3, PH - 1 - botRow, PROBE_ALL_COLS);
        const sharpStep =
            topEdge.peak >= 14 &&
            botEdge.peak >= 14 &&
            topEdge.activeCols >= 2 &&
            botEdge.activeCols >= 2 &&
            topEdge.peak - topMatteMax >= 10 &&
            botEdge.peak - botMatteMax >= 10;

        if (!sharpStep) {
            matteCandidateHits = 0;
            matteGrowHits = 0;
            return matteLockedBar;
        }

        // 6. Lock or smoothly refine without ever blinking
        if (matteLockedBar === 0) {
            const razorSharpPaused =
                (forceImmediate || isPaused) &&
                !seenFullFrameProof &&
                symDiff <= 0.015 &&
                topMatteMax <= 5 &&
                botMatteMax <= 5 &&
                topEdge.peak >= 16 &&
                botEdge.peak >= 16 &&
                topEdge.activeCols >= 3 &&
                botEdge.activeCols >= 3;

            if (razorSharpPaused) {
                matteLockedBar = symFrac;
                matteCandidateHits = 0;
                snapNextFrame = true;
                return matteLockedBar;
            }

            // Never accumulate multi-frame candidate hits on a frozen paused frame
            if (isPaused) {
                return matteLockedBar;
            }

            const neededHits = seenFullFrameProof ? 8 : 2;
            if (matteCandidateHits > 0 && Math.abs(symFrac - matteCandidateBar) <= 0.015) {
                matteCandidateHits++;
                matteCandidateBar = (matteCandidateBar * (matteCandidateHits - 1) + symFrac) / matteCandidateHits;
            } else {
                matteCandidateBar = symFrac;
                matteCandidateHits = 1;
            }
            if (matteCandidateHits >= neededHits) {
                matteLockedBar = matteCandidateBar;
                matteCandidateHits = 0;
            }
        } else if (Math.abs(symFrac - matteLockedBar) <= 0.015) {
            matteLockedBar = matteLockedBar * 0.85 + symFrac * 0.15;
            matteGrowHits = 0;
        } else if (!isPaused && symFrac > matteLockedBar + 0.015) {
            if (matteGrowHits > 0 && Math.abs(symFrac - matteGrowCandidate) <= 0.015) {
                matteGrowHits++;
            } else {
                matteGrowCandidate = symFrac;
                matteGrowHits = 1;
            }
            if (matteGrowHits >= 10) {
                matteLockedBar = matteGrowCandidate;
                matteGrowHits = 0;
            }
        }

        return matteLockedBar;
    }

    // -------------------- Clear Progressive Top & Bottom Extension Renderer --------------------
    function sampleSourceIntoBuffer(source, barTB) {
        if (!sampleCtx) return false;
        try {
            if (source.kind === "mpv") {
                sampleCtx.drawImage(source.el, 0, 0, source.w, source.h, 0, 0, SW, SH);
                return true;
            }
            sampleCtx.fillStyle = "#000";
            sampleCtx.fillRect(0, 0, SW, SH);
            const dy = barTB * SH;
            const dh = Math.max(1, (1 - barTB * 2) * SH);
            sampleCtx.drawImage(source.el, 0, 0, source.w, source.h, 0, dy, SW, dh);
            return true;
        } catch {
            return false;
        }
    }

    function renderAmbientFrame(now, forceSnap, options) {
        if (!alive || !prefs.enabled || !isPlayerRoute()) {
            hideDisplayCanvas();
            return;
        }

        const recompositeOnly = Boolean(options && options.recompositeOnly);
        const source = resolveVideoSource();
        if (!source) {
            hideDisplayCanvas();
            return;
        }

        if (source.kind === "html5") {
            attachHtml5VideoListeners(source.el);
        } else if (boundHtml5Video) {
            detachHtml5VideoListeners();
        }

        if (activeSourceKind !== source.kind) {
            activeSourceKind = source.kind;
            resetBarState();
        }

        if (!recompositeOnly) {
            if (source.kind === "mpv" && (mpvVidAspect <= 0.2 || now - lastStatsSyncAt >= STATS_SYNC_INTERVAL_MS)) {
                void syncMpvPlaybackAspect(mpvVidAspect <= 0.2);
            }

            const mathBarTB = computeExactTopBottomBar(source);
            let targetBarTB = mathBarTB;
            if (mathBarTB > 0.006) {
                if (matteLockedBar > 0) resetMatteDetectorState();
            } else {
                targetBarTB = probeHardcodedTopBottomMatte(source, now, forceSnap);
            }

            const barLerp = forceSnap || snapNextFrame ? 1 : 0.22;
            curBarTB += (targetBarTB - curBarTB) * barLerp;
        }

        const hasLetterbox = curBarTB > 0.006;
        const shouldShow = hasLetterbox || prefs.edgeAuraOnFullFrame;
        const targetVis = shouldShow ? 1 : 0;
        visibilityAlpha += (targetVis - visibilityAlpha) * (forceSnap ? 1 : 0.18);

        if (visibilityAlpha < 0.008) {
            hideDisplayCanvas();
            return;
        }

        if (!recompositeOnly || !hasSampledFrame) {
            const okSample = sampleSourceIntoBuffer(source, curBarTB);
            if (!okSample) return;
            hasSampledFrame = true;
        }

        const canvas = ensureDisplayCanvas(source);
        if (!canvas || !displayCtx || !rawGlowCtx || !smoothCtx || !padCtx || !nearBlurCtx || !farBlurCtx || !farMaskCtx) {
            return;
        }
        if (canvas.style.display !== "block") {
            canvas.style.display = "block";
        }

        const effBar = hasLetterbox ? curBarTB : prefs.edgeAuraOnFullFrame ? 0.055 : 0;
        const barPx = effBar * GH;

        // Trim 1.2px inward past edge anti-aliasing so zero black-bar pixels enter the mirror fold
        const trimY = hasLetterbox ? 1.2 : 0;
        const actTopS = curBarTB * SH + trimY;
        const actHS = Math.max(8, (1 - curBarTB * 2) * SH - trimY * 2);

        // 1:1 spatial scale mirrored edge strips (preserves real proportions of scenes & light!)
        const stripS = clamp(effBar * SH * 1.05, 6, actHS * 0.44);

        // 1. Build 1:1 top & bottom mirrored extension into rawGlowCanvas
        rawGlowCtx.globalCompositeOperation = "source-over";
        rawGlowCtx.globalAlpha = 1;
        rawGlowCtx.drawImage(
            sampleCanvas,
            0, actTopS, SW, actHS,
            0, barPx, GW, Math.max(4, GH - barPx * 2)
        );

        if (barPx > 0.5) {
            // Top bar mirrored cleanly upward from exact top edge of video
            rawGlowCtx.save();
            rawGlowCtx.translate(0, barPx);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(sampleCanvas, 0, actTopS, SW, stripS, 0, 0, GW, barPx);
            rawGlowCtx.restore();

            // Bottom bar mirrored cleanly downward from exact bottom edge of video
            rawGlowCtx.save();
            rawGlowCtx.translate(0, GH - barPx);
            rawGlowCtx.scale(1, -1);
            rawGlowCtx.drawImage(sampleCanvas, 0, actTopS + actHS - stripS, SW, stripS, 0, -barPx, GW, barPx);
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

        // 3. Edge-clamped padded buffer (zero dark outer-edge vignette!)
        padCtx.drawImage(smoothCanvas, 0, 0, GW, GH, PAD, PAD, GW, GH);
        padCtx.drawImage(smoothCanvas, 0, 0, GW, 1, PAD, 0, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, GW, 1, PAD, PAD + GH, GW, PAD);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, GH, 0, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, GH, PAD + GW, PAD, PAD, GH);
        padCtx.drawImage(smoothCanvas, 0, 0, 1, 1, 0, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, 0, 1, 1, PAD + GW, 0, PAD, PAD);
        padCtx.drawImage(smoothCanvas, 0, GH - 1, 1, 1, 0, PAD + GH, PAD, PAD);
        padCtx.drawImage(smoothCanvas, GW - 1, GH - 1, 1, 1, PAD + GW, PAD + GH, PAD, PAD);

        // 4. Dual-Depth Progressive Blur: clear near video border -> soft ambient outward!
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

        farMaskCtx.globalCompositeOperation = "source-over";
        farMaskCtx.clearRect(0, 0, GW, GH);
        farMaskCtx.drawImage(farBlurCanvas, PAD, PAD, GW, GH, 0, 0, GW, GH);
        farMaskCtx.globalCompositeOperation = "destination-in";
        const farMaxAlpha = clamp(0.42 + prefs.blur * 0.48, 0.35, 0.90);
        const dGrad = farMaskCtx.createLinearGradient(0, 0, 0, GH);
        dGrad.addColorStop(0, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
        dGrad.addColorStop(clamp(effBar, 0.01, 0.45), "rgba(255,255,255,0)");
        dGrad.addColorStop(clamp(1 - effBar, 0.55, 0.99), "rgba(255,255,255,0)");
        dGrad.addColorStop(1, `rgba(255,255,255,${farMaxAlpha.toFixed(3)})`);
        farMaskCtx.fillStyle = dGrad;
        farMaskCtx.fillRect(0, 0, GW, GH);
        farMaskCtx.globalCompositeOperation = "source-over";

        // 5. Final composite onto displayCanvas
        displayCtx.globalCompositeOperation = "source-over";
        displayCtx.clearRect(0, 0, GW, GH);
        displayCtx.globalAlpha = clamp(prefs.intensity * visibilityAlpha, 0, 1);
        displayCtx.drawImage(nearBlurCanvas, PAD, PAD, GW, GH, 0, 0, GW, GH);
        displayCtx.drawImage(farMaskCanvas, 0, 0);
        displayCtx.globalAlpha = 1;

        // Subtle organic cinema falloff toward top & bottom monitor edges
        const outerMin = clamp(1 - prefs.falloff, 0.30, 0.96);
        displayCtx.globalCompositeOperation = "destination-in";
        const vGrad = displayCtx.createLinearGradient(0, 0, 0, GH);
        vGrad.addColorStop(0, `rgba(255,255,255,${outerMin.toFixed(3)})`);
        vGrad.addColorStop(clamp(effBar, 0.01, 0.45), "rgba(255,255,255,1)");
        vGrad.addColorStop(clamp(1 - effBar, 0.55, 0.99), "rgba(255,255,255,1)");
        vGrad.addColorStop(1, `rgba(255,255,255,${outerMin.toFixed(3)})`);
        displayCtx.fillStyle = vGrad;
        displayCtx.fillRect(0, 0, GW, GH);

        // ZERO-SHADOW NATIVE-RESOLUTION TOP & BOTTOM CUTOUT (hardware clip-path, 0px drop shadow, 0px video invasion!)
        if (hasLetterbox) {
            const T = (effBar * 100).toFixed(3);
            const B = ((1 - effBar) * 100).toFixed(3);
            const nextClip = `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, 0% ${T}%, 100% ${T}%, 100% ${B}%, 0% ${B}%, 0% ${T}%)`;
            if (lastClipPath !== nextClip) {
                lastClipPath = nextClip;
                canvas.style.clipPath = nextClip;
            }
        } else {
            if (lastClipPath !== "") {
                lastClipPath = "";
                canvas.style.clipPath = "";
            }
            displayCtx.globalCompositeOperation = "destination-out";
            displayCtx.save();
            displayCtx.fillStyle = "#000";
            displayCtx.shadowColor = "#000";
            displayCtx.shadowBlur = 10.0;
            displayCtx.fillRect(-12, barPx, GW + 24, Math.max(0, GH - barPx * 2));
            displayCtx.restore();
        }

        // Subtle subtitle contrast cushion ONLY when a subtitle line is actively shown inside bottom bar
        if (prefs.subtitleSafe && subActive && barPx > 6) {
            displayCtx.globalCompositeOperation = "destination-out";
            const cx = GW * 0.5;
            const cy = GH - barPx * 0.46;
            const rx = GW * 0.34;
            const ry = Math.max(8, barPx * 0.52);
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

    function renderSingleSnapshot(options) {
        if (!alive || !prefs.enabled || !isPlayerRoute()) return;
        renderAmbientFrame(performance.now(), true, options);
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

        if (
            isPaused &&
            Math.abs(visibilityAlpha - (visibilityAlpha > 0.5 ? 1 : 0)) < 0.02
        ) {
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

    function abortActiveSliderDrag() {
        if (typeof activeDragCleanup === "function") {
            const fn = activeDragCleanup;
            activeDragCleanup = null;
            try { fn(); } catch {}
        }
        isDraggingSlider = false;
    }

    function scheduleSliderPreview() {
        if (!alive || sliderPreviewRaf) return;
        sliderPreviewRaf = requestAnimationFrame(() => {
            sliderPreviewRaf = 0;
            if (prefs.enabled && isPlayerRoute()) {
                renderSingleSnapshot({ recompositeOnly: true });
            }
        });
    }

    function closePopover() {
        abortActiveSliderDrag();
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
        abortActiveSliderDrag();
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

            const detachDragListeners = () => {
                dragging = false;
                isDraggingSlider = false;
                sliderEl.classList.remove("is-dragging");
                if (activePointerId !== null) {
                    try { sliderEl.releasePointerCapture(activePointerId); } catch {}
                    activePointerId = null;
                }
                window.removeEventListener("pointermove", onWindowMove, true);
                window.removeEventListener("pointerup", onWindowUp, true);
                window.removeEventListener("pointercancel", onWindowUp, true);
                window.removeEventListener("blur", onWindowUp);
                if (activeDragCleanup === detachDragListeners) {
                    activeDragCleanup = null;
                }
            };

            const onWindowMove = (ev) => {
                if (!dragging) return;
                if (activePointerId !== null && typeof ev.pointerId === "number" && ev.pointerId !== activePointerId) return;
                ev.preventDefault();
                ev.stopPropagation();
                updateFromClientX(ev.clientX);
            };
            const onWindowUp = (ev) => {
                if (!dragging) return;
                if (ev && activePointerId !== null && typeof ev.pointerId === "number" && ev.pointerId !== activePointerId) return;
                detachDragListeners();
                if (ev && typeof ev.clientX === "number") updateFromClientX(ev.clientX);
                savePrefsLocalOnly();
                savePresetToBridge();
            };

            const startDrag = (ev) => {
                if (ev.button !== undefined && ev.button !== 0) return;
                ev.preventDefault();
                ev.stopPropagation();
                abortActiveSliderDrag();
                dragging = true;
                isDraggingSlider = true;
                activeDragCleanup = detachDragListeners;
                sliderEl.classList.add("is-dragging");
                if (typeof ev.pointerId === "number") {
                    activePointerId = ev.pointerId;
                    try { sliderEl.setPointerCapture(ev.pointerId); } catch {}
                }
                updateFromClientX(ev.clientX);
                window.addEventListener("pointermove", onWindowMove, true);
                window.addEventListener("pointerup", onWindowUp, true);
                window.addEventListener("pointercancel", onWindowUp, true);
                window.addEventListener("blur", onWindowUp);
            };

            sliderEl.addEventListener("pointerdown", startDrag);
            sliderEl.addEventListener("keydown", (e) => {
                const cur = Math.round((prefs[key] || 0) * 100);
                if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                    e.preventDefault();
                    applySliderVal(cur + step);
                    savePrefsLocalOnly();
                    savePresetToBridge();
                } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                    e.preventDefault();
                    applySliderVal(cur - step);
                    savePrefsLocalOnly();
                    savePresetToBridge();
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
        savePrefs(false);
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
                        !el.hasAttribute("data-stremiosync-dock") &&
                        typeof el.className === "string" &&
                        el.className.includes("control-bar-button-") &&
                        !/disabled/i.test(el.className)
                ) ||
                children.find(
                    (el) =>
                        el.id !== "stremiosync-dock" &&
                        !el.hasAttribute("data-stremiosync-dock") &&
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
        if (existingBtn && existingBtn.isConnected && (!prefs.enabled || rafId || (isPaused && hasSampledFrame))) {
            return;
        }
        btnSyncRaf = requestAnimationFrame(() => {
            btnSyncRaf = 0;
            ensurePlayerButton();
            if (isPlayerRoute() && prefs.enabled) {
                if (isPaused) {
                    if (!hasSampledFrame) renderSingleSnapshot();
                } else {
                    ensureLoopRunning();
                }
            }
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
                        description: "Controls clarity vs softness of the top & bottom aspect-ratio glow.",
                        defaultValue: prefs.preset === "custom" ? "custom" : prefs.preset,
                        options: [
                            { label: "Clear (100% / 0% / 100% / 0% Default)", value: "clear" },
                            { label: "Cinema (Balanced Extension)", value: "cinema" },
                            { label: "Vivid (Rich Extension)", value: "vivid" },
                            { label: "Dreamy (Soft Diffused Glow)", value: "dreamy" },
                            { label: "Custom (Slider Values)", value: "custom" },
                        ],
                    },
                    {
                        key: "subtitleSafe",
                        type: "toggle",
                        label: "Subtitle-Safe Blending",
                        description: "Keeps subtitles crisp over bright bottom glow with zero seam on video edges.",
                        defaultValue: prefs.subtitleSafe,
                    },
                    {
                        key: "edgeAuraOnFullFrame",
                        type: "toggle",
                        label: "Subtle Edge Aura on Full 16:9",
                        description: "Adds a soft ambient rim even when a show fills 100% of the screen with no top/bottom bars.",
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
            ).then(async () => {
                if (!alive) return;
                try {
                    const currentBridgePreset = await bridge.get("preset");
                    if (typeof currentBridgePreset === "string") {
                        lastBridgePreset = currentBridgePreset;
                    }
                    if (prefs.preset === "custom" && currentBridgePreset !== "custom") {
                        savePresetToBridge();
                    }
                } catch {}
            }).catch(() => {});

            const unsubSaved = bridge.onSaved(async () => {
                if (!alive || isDraggingSlider || Date.now() < suppressOnSavedUntil) return;
                try {
                    const presetVal = await bridge.get("preset");
                    if (
                        typeof presetVal === "string" &&
                        PRESETS[presetVal] &&
                        presetVal !== prefs.preset &&
                        presetVal !== lastBridgePreset
                    ) {
                        const p = PRESETS[presetVal];
                        prefs.preset = presetVal;
                        prefs.intensity = p.intensity;
                        prefs.blur = p.blur;
                        prefs.vibrance = p.vibrance;
                        prefs.smoothness = p.smoothness;
                        prefs.falloff = p.falloff;
                    }
                    if (typeof presetVal === "string") {
                        lastBridgePreset = presetVal;
                    }
                    for (const key of ["subtitleSafe", "edgeAuraOnFullFrame", "showPlayerButton", "shortcutEnabled"]) {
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
            if (typeof unsubSaved === "function") {
                settingsSavedUnsub = unsubSaved;
            }
        } catch {}
    }

    // -------------------- HTML5 Fallback Video Event Hooks --------------------
    function onHtml5Play() {
        if (!alive) return;
        isPaused = false;
        lastProbedPausedKey = "";
        ensureLoopRunning();
    }

    function onHtml5Pause() {
        if (!alive) return;
        isPaused = true;
        pausedProbeNonce++;
        lastProbedPausedKey = "";
        renderSingleSnapshot();
    }

    function onHtml5Seeked() {
        if (!alive) return;
        pausedProbeNonce++;
        lastProbedPausedKey = "";
        snapNextFrame = true;
        renderSingleSnapshot();
        if (!isPaused) ensureLoopRunning();
    }

    function onHtml5LoadedData() {
        if (!alive) return;
        if (boundHtml5Video) isPaused = Boolean(boundHtml5Video.paused);
        pausedProbeNonce++;
        lastProbedPausedKey = "";
        snapNextFrame = true;
        renderSingleSnapshot();
        if (!isPaused) ensureLoopRunning();
    }

    function onHtml5Ended() {
        if (!alive) return;
        isPaused = true;
        subActive = false;
        resetBarState();
        hideDisplayCanvas();
        stopLoop();
    }

    function detachHtml5VideoListeners() {
        if (!boundHtml5Video) return;
        boundHtml5Video.removeEventListener("play", onHtml5Play);
        boundHtml5Video.removeEventListener("pause", onHtml5Pause);
        boundHtml5Video.removeEventListener("seeked", onHtml5Seeked);
        boundHtml5Video.removeEventListener("loadeddata", onHtml5LoadedData);
        boundHtml5Video.removeEventListener("ended", onHtml5Ended);
        boundHtml5Video = null;
    }

    function attachHtml5VideoListeners(videoEl) {
        if (boundHtml5Video === videoEl) return;
        detachHtml5VideoListeners();
        if (!(videoEl instanceof HTMLVideoElement)) return;
        boundHtml5Video = videoEl;
        isPaused = Boolean(videoEl.paused);
        videoEl.addEventListener("play", onHtml5Play);
        videoEl.addEventListener("pause", onHtml5Pause);
        videoEl.addEventListener("seeked", onHtml5Seeked);
        videoEl.addEventListener("loadeddata", onHtml5LoadedData);
        videoEl.addEventListener("ended", onHtml5Ended);
    }

    function syncInitialPausedState() {
        try {
            const api = typeof StremioEnhancedAPI !== "undefined" ? StremioEnhancedAPI : window.StremioEnhancedAPI;
            const st = api?.player?.getState?.();
            if (st && typeof st.paused === "boolean") {
                isPaused = st.paused;
                return;
            }
        } catch {}
        const src = resolveVideoSource();
        if (src && src.kind === "html5") {
            attachHtml5VideoListeners(src.el);
            isPaused = Boolean(src.el.paused);
        }
    }

    // -------------------- MPV & Player Event Hooks --------------------
    function applyVideoParamsObj(val) {
        if (!val || typeof val !== "object") return;
        const paramAspect = Number(val.aspect || val["par-aspect"] || 0);
        const dw = Number(val.dw || val.w || 0);
        const dh = Number(val.dh || val.h || 0);
        const nextAspect = paramAspect > 0.2 ? paramAspect : dw > 0 && dh > 0 ? dw / dh : 0;
        if (nextAspect > 0.2) {
            mpvVidAspect = nextAspect;
            snapNextFrame = true;
            if (isPlayerRoute() && prefs.enabled) renderSingleSnapshot();
        }
    }

    function setupPlayerHooks() {
        try {
            const api = typeof StremioEnhancedAPI !== "undefined" ? StremioEnhancedAPI : window.StremioEnhancedAPI;
            if (!api) return;

            // NOTE: Never observe "path" directly — mpvPlayerController treats a duplicate observe('path')
            // as a ShellVideo remount and resets observers. Read path & initial dwidth/dheight via getPlaybackStats()!
            if (api.mpv && typeof api.mpv.observe === "function") {
                mpvUnsubs.push(
                    api.mpv.observe("video-params", (val) => {
                        applyVideoParamsObj(val);
                    }),
                    api.mpv.observe("video-params/aspect", (val) => {
                        const a = parseAspectRatioValue(val);
                        if (a > 0.2) {
                            mpvVidAspect = a;
                            snapNextFrame = true;
                            if (isPlayerRoute() && prefs.enabled) renderSingleSnapshot();
                        }
                    }),
                    api.mpv.observe("video-aspect-override", (val) => {
                        mpvAspectOverride = parseAspectRatioValue(val);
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
                        lastProbedPausedKey = "";
                        void syncMpvPlaybackAspect(true);
                        ensureLoopRunning();
                    }),
                    api.player.on("pause", () => {
                        isPaused = true;
                        pausedProbeNonce++;
                        lastProbedPausedKey = "";
                        renderSingleSnapshot();
                    }),
                    api.player.on("seeked", () => {
                        pausedProbeNonce++;
                        lastProbedPausedKey = "";
                        snapNextFrame = true;
                        renderSingleSnapshot();
                        if (!isPaused) ensureLoopRunning();
                    }),
                    api.player.on("trackchange", () => {
                        pausedProbeNonce++;
                        lastProbedPausedKey = "";
                        void syncMpvPlaybackAspect(true);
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
            detachHtml5VideoListeners();
            resetBarState();
            document.getElementById(BTN_ID)?.remove();
        } else {
            resetBarState();
            syncInitialPausedState();
            ensurePlayerButton();
            void syncMpvPlaybackAspect(true);
            if (isPaused) {
                renderSingleSnapshot();
            } else {
                ensureLoopRunning();
            }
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
        abortActiveSliderDrag();
        stopLoop();
        detachHtml5VideoListeners();
        document.removeEventListener("DOMContentLoaded", init);
        if (typeof settingsSavedUnsub === "function") {
            try { settingsSavedUnsub(); } catch {}
            settingsSavedUnsub = null;
        }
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
        hasSampledFrame = false;
    }

    function init() {
        if (!alive) return;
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
            syncInitialPausedState();
            ensurePlayerButton();
            void syncMpvPlaybackAspect(true);
            if (isPaused) {
                renderSingleSnapshot();
            } else {
                ensureLoopRunning();
            }
        }
    }

    window.__imberioAmbientGlowCleanup = cleanup;
    init();
})();

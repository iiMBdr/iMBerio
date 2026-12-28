/**
 * @name Theme Studio
 * @description Complete visual & layout studio for iMBerio: customize every page & plugin — full app layouts, Meta Details & Streams layouts, TVTime Calendar full theming, every color token, poster & button shapes, brand logo tint, custom scrollbars, typography, and Shadow DOM plugin sync.
 * @version 3.1.0
 * @author iiMBdr
 * @default false
 * @changelog v3.1.0: Added full Meta Details & Streams layout/style customization (panel position/width, glass/solid/transparent panel, episode & stream card styles, Play/Resume button style, backdrop mood, global button shape), eliminated every hardcoded purple element across TVTime Calendar (Upcoming banners, Stats hero, My Shows, Lists, Detail modal, Status popover, and Details status dot), added dynamic Brand Logo tinting, and fixed the Theme Studio navbar button staying mounted across all routes including Calendar.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/ThemeStudio.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioThemeStudioCleanup === "function") {
        try { window.__imberioThemeStudioCleanup(); } catch {}
    }

    const STORAGE_KEY = "imberio_theme_studio_state_v3";
    const LEGACY_KEYS = ["imberio_theme_studio_state_v2", "imberio_theme_studio_state_v1"];
    const SAVED_KEY = "imberio_theme_studio_saved_v1";
    const LIVE_STYLE_ID = "imberio-theme-studio-live-css";
    const FONT_LINK_ID = "imberio-theme-studio-font-link";
    const BTN_WRAP_ID = "imberio-ts-nav-wrap";
    const BTN_STYLE_ID = "imberio-ts-nav-css";
    const DRAWER_HOST_ID = "imberio-ts-drawer-host";
    const SHADOW_STYLE_ATTR = "data-imberio-ts-shadow";

    const DEFAULT_LAYOUT = {
        layoutId: "default",       // "default" | "netflix" | "appletv" | "glass" | "oled" | "custom"
        navPosition: "left",       // "left" | "top" | "bottom" | "autohide"
        navLabels: "auto",         // "auto" | "show" | "icons"
        topBarStyle: "seamless",   // "seamless" | "glass" | "cinema" | "compact"
        searchStyle: "default",    // "default" | "expand" | "minimal"
        contentPadding: "balanced",// "edge" | "balanced" | "spacious"
        posterStyle: "default",    // "default" | "netflix" | "squircle" | "glass" | "flat"
        posterRadius: 12,          // 0..24 px
        posterHover: "subtle",     // "none" | "subtle" | "bold"
        posterTitles: "always",    // "always" | "hover" | "hidden"
        progressStyle: "default",  // "default" | "accent" | "crimson" | "thick"
        watchedBadge: "default",   // "default" | "accent" | "hidden"
    };

    const DEFAULT_PAGES = {
        // Meta Details & Streams page
        detailsLayout: "default",      // "default" | "wide" | "left" | "compact" | "minimal"
        detailsPanelStyle: "frosted",  // "frosted" | "solid" | "transparent" | "floating"
        detailsCardStyle: "classic",   // "classic" | "cards" | "compact"
        playBtnStyle: "action",        // "action" | "accent" | "white" | "glass"
        buttonShape: "pill",           // "pill" | "rounded" | "sharp"
        detailsBackdrop: "default",    // "default" | "vivid" | "moody"
        // TVTime Calendar page
        tvtcDensity: "standard",       // "compact" | "standard" | "cinematic"
        tvtcShowsGrid: "auto",         // "auto" | "dense" | "large"
        tvtcBtnStyle: "default",       // "default" | "accent" | "glass"
    };

    const DEFAULT_POLISH = {
        scrollbarStyle: "default", // "default" | "pill" | "accent" | "minimal" | "hidden"
        scrollbarWidth: 6,         // 3..12 px
        scrollbarAutoColor: true,
        scrollbarColor: "#7b5bf5",
        fontFamily: "default",     // "default" | "inter" | "system" | "poppins" | "outfit" | "space" | "mono"
        uiScale: 100,              // 90..110 %
        cardBorder: "subtle",      // "subtle" | "luminous" | "flat"
        logoStyle: "default",      // "default" | "tinted" | "mono" | "subtle"
        syncPlugins: true,
        themeTitleBar: true,
        themePlayerAccent: true,
    };

    const DEFAULT_THEME = {
        presetId: "default",
        bg: "#0c0b11",
        bg2: "#1a173e",
        surface: "#18152b",
        modalBg: "#0f0d20",
        accent: "#7b5bf5",
        secondary: "#22b365",
        notice: "#f6c700",
        text: "#f4f3ff",
        muted: "#b8b2cc",
        radius: 12,
        blur: 16,
        surfaceOpacity: 62,        // 20..96 %
        ambientGlow: false,
        glowIntensity: 24,         // 5..60 %
        ...DEFAULT_LAYOUT,
        ...DEFAULT_PAGES,
        ...DEFAULT_POLISH,
    };

    const LAYOUT_PRESETS = [
        {
            id: "default",
            name: "iMBerio Classic",
            badge: "Stock",
            desc: "Balanced left sidebar, clean top header, and native Stremio proportions.",
            layout: {
                ...DEFAULT_LAYOUT,
                ...DEFAULT_PAGES,
                scrollbarStyle: "default",
                cardBorder: "subtle",
                logoStyle: "default",
            },
            pairColorPreset: "default",
        },
        {
            id: "netflix",
            name: "Netflix Cinema",
            badge: "Top Nav",
            desc: "Top horizontal nav, edge-to-edge rows, sharp 6px cards, wide Details panel & cinema buttons.",
            layout: {
                layoutId: "netflix",
                navPosition: "top",
                navLabels: "show",
                topBarStyle: "cinema",
                searchStyle: "expand",
                contentPadding: "edge",
                posterStyle: "netflix",
                posterRadius: 6,
                posterHover: "bold",
                posterTitles: "hover",
                progressStyle: "crimson",
                watchedBadge: "default",
                detailsLayout: "wide",
                detailsPanelStyle: "solid",
                detailsCardStyle: "cards",
                playBtnStyle: "white",
                buttonShape: "sharp",
                detailsBackdrop: "vivid",
                tvtcDensity: "cinematic",
                tvtcShowsGrid: "auto",
                tvtcBtnStyle: "accent",
                scrollbarStyle: "minimal",
                cardBorder: "flat",
                logoStyle: "tinted",
            },
            pairColorPreset: "crimson",
        },
        {
            id: "appletv",
            name: "Apple TV+",
            badge: "Glass Dock",
            desc: "Floating frosted bottom dock, spacious editorial margins, luminous squircle posters & glass Details.",
            layout: {
                layoutId: "appletv",
                navPosition: "bottom",
                navLabels: "show",
                topBarStyle: "glass",
                searchStyle: "default",
                contentPadding: "spacious",
                posterStyle: "squircle",
                posterRadius: 18,
                posterHover: "subtle",
                posterTitles: "always",
                progressStyle: "accent",
                watchedBadge: "accent",
                detailsLayout: "minimal",
                detailsPanelStyle: "frosted",
                detailsCardStyle: "cards",
                playBtnStyle: "white",
                buttonShape: "pill",
                detailsBackdrop: "vivid",
                tvtcDensity: "standard",
                tvtcShowsGrid: "large",
                tvtcBtnStyle: "default",
                scrollbarStyle: "pill",
                cardBorder: "luminous",
                logoStyle: "mono",
            },
            pairColorPreset: "apple",
        },
        {
            id: "glass",
            name: "Minimal Glass",
            badge: "Auto-Hide",
            desc: "Auto-hide edge rail, expandable pill search, frosted liquid-glass Details & hidden scrollbar.",
            layout: {
                layoutId: "glass",
                navPosition: "autohide",
                navLabels: "auto",
                topBarStyle: "glass",
                searchStyle: "expand",
                contentPadding: "balanced",
                posterStyle: "glass",
                posterRadius: 16,
                posterHover: "subtle",
                posterTitles: "hover",
                progressStyle: "accent",
                watchedBadge: "accent",
                detailsLayout: "compact",
                detailsPanelStyle: "transparent",
                detailsCardStyle: "cards",
                playBtnStyle: "glass",
                buttonShape: "pill",
                detailsBackdrop: "vivid",
                tvtcDensity: "compact",
                tvtcShowsGrid: "auto",
                tvtcBtnStyle: "glass",
                scrollbarStyle: "hidden",
                cardBorder: "luminous",
                logoStyle: "mono",
            },
            pairColorPreset: "nord",
        },
        {
            id: "oled",
            name: "OLED Theater",
            badge: "Pure Art",
            desc: "Pure pitch-black canvas, auto-hide navigation, distraction-free artwork wall & dense Details.",
            layout: {
                layoutId: "oled",
                navPosition: "autohide",
                navLabels: "icons",
                topBarStyle: "cinema",
                searchStyle: "minimal",
                contentPadding: "edge",
                posterStyle: "netflix",
                posterRadius: 10,
                posterHover: "bold",
                posterTitles: "hidden",
                progressStyle: "accent",
                watchedBadge: "accent",
                detailsLayout: "wide",
                detailsPanelStyle: "solid",
                detailsCardStyle: "compact",
                playBtnStyle: "accent",
                buttonShape: "rounded",
                detailsBackdrop: "moody",
                tvtcDensity: "compact",
                tvtcShowsGrid: "dense",
                tvtcBtnStyle: "accent",
                scrollbarStyle: "minimal",
                cardBorder: "flat",
                logoStyle: "tinted",
            },
            pairColorPreset: "oled",
        },
        {
            id: "custom",
            name: "Custom Studio",
            badge: "Your Mix",
            desc: "Customize every single screen — Home, Details, Streams, Calendar, Nav, Colors, Scrollbar & Font.",
            layout: {
                layoutId: "custom",
            },
            pairColorPreset: null,
        },
    ];

    const COLOR_PRESETS = [
        {
            id: "default",
            name: "iMBerio Blueberry",
            tag: "Stock",
            bg: "#0c0b11",
            bg2: "#1a173e",
            surface: "#18152b",
            modalBg: "#0f0d20",
            accent: "#7b5bf5",
            secondary: "#22b365",
            notice: "#f6c700",
            text: "#f4f3ff",
            muted: "#b8b2cc",
            radius: 12,
            blur: 16,
            surfaceOpacity: 62,
            ambientGlow: false,
            glowIntensity: 20,
        },
        {
            id: "oled",
            name: "Pure OLED",
            tag: "Pitch Black",
            bg: "#000000",
            bg2: "#050508",
            surface: "#0e0e14",
            modalBg: "#0a0a0f",
            accent: "#8b5cf6",
            secondary: "#10b981",
            notice: "#fbbf24",
            text: "#ffffff",
            muted: "#8e8ea0",
            radius: 14,
            blur: 20,
            surfaceOpacity: 70,
            ambientGlow: true,
            glowIntensity: 18,
        },
        {
            id: "crimson",
            name: "Crimson Cinema",
            tag: "Netflix",
            bg: "#0a0a0a",
            bg2: "#16090b",
            surface: "#181416",
            modalBg: "#120e10",
            accent: "#e50914",
            secondary: "#f59e0b",
            notice: "#e50914",
            text: "#f8f8f8",
            muted: "#a39396",
            radius: 8,
            blur: 16,
            surfaceOpacity: 72,
            ambientGlow: true,
            glowIntensity: 20,
        },
        {
            id: "apple",
            name: "Apple Midnight",
            tag: "Apple TV+",
            bg: "#090a0f",
            bg2: "#141824",
            surface: "#1b1f2e",
            modalBg: "#131622",
            accent: "#0a84ff",
            secondary: "#30d158",
            notice: "#64d2ff",
            text: "#f5f7fa",
            muted: "#9aa4b8",
            radius: 16,
            blur: 24,
            surfaceOpacity: 56,
            ambientGlow: true,
            glowIntensity: 22,
        },
        {
            id: "nord",
            name: "Arctic Nord",
            tag: "Ice Blue",
            bg: "#0c1220",
            bg2: "#16243d",
            surface: "#162135",
            modalBg: "#101829",
            accent: "#38bdf8",
            secondary: "#34d399",
            notice: "#7dd3fc",
            text: "#f0f7ff",
            muted: "#869ab8",
            radius: 14,
            blur: 18,
            surfaceOpacity: 60,
            ambientGlow: true,
            glowIntensity: 24,
        },
        {
            id: "emerald",
            name: "Emerald Night",
            tag: "Forest",
            bg: "#050f0b",
            bg2: "#0d261d",
            surface: "#0f2019",
            modalBg: "#0a1611",
            accent: "#10b981",
            secondary: "#38bdf8",
            notice: "#34d399",
            text: "#ecfdf5",
            muted: "#7ca392",
            radius: 14,
            blur: 16,
            surfaceOpacity: 64,
            ambientGlow: true,
            glowIntensity: 22,
        },
        {
            id: "amber",
            name: "Sunset Amber",
            tag: "Warm",
            bg: "#110b07",
            bg2: "#26160c",
            surface: "#21150f",
            modalBg: "#180f0a",
            accent: "#f97316",
            secondary: "#facc15",
            notice: "#fbbf24",
            text: "#fff7ed",
            muted: "#b09280",
            radius: 14,
            blur: 16,
            surfaceOpacity: 66,
            ambientGlow: true,
            glowIntensity: 22,
        },
        {
            id: "sakura",
            name: "Sakura Rose",
            tag: "Plum",
            bg: "#120a15",
            bg2: "#291230",
            surface: "#211328",
            modalBg: "#180e1d",
            accent: "#ec4899",
            secondary: "#a855f7",
            notice: "#f472b6",
            text: "#fdf2f8",
            muted: "#b08cad",
            radius: 16,
            blur: 18,
            surfaceOpacity: 64,
            ambientGlow: true,
            glowIntensity: 24,
        },
        {
            id: "cyber",
            name: "Cyber Neon",
            tag: "Electric",
            bg: "#050814",
            bg2: "#101b38",
            surface: "#0e152b",
            modalBg: "#090e1f",
            accent: "#06b6d4",
            secondary: "#f43f5e",
            notice: "#22d3ee",
            text: "#ecfeff",
            muted: "#7c91b5",
            radius: 10,
            blur: 18,
            surfaceOpacity: 64,
            ambientGlow: true,
            glowIntensity: 26,
        },
        {
            id: "gold",
            name: "Royal Gold",
            tag: "Luxury",
            bg: "#0b0a08",
            bg2: "#1d1810",
            surface: "#1a1712",
            modalBg: "#13110d",
            accent: "#eab308",
            secondary: "#22c55e",
            notice: "#fde047",
            text: "#fefce8",
            muted: "#a69c84",
            radius: 12,
            blur: 18,
            surfaceOpacity: 68,
            ambientGlow: true,
            glowIntensity: 20,
        },
    ];

    const FONTS = [
        { id: "default", name: "Plus Jakarta Sans", css: '"Plus Jakarta Sans", PlusJakartaSans, "Segoe UI", system-ui, sans-serif', url: null },
        { id: "inter", name: "Inter", css: '"Inter", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" },
        { id: "system", name: "System UI / SF", css: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", "Segoe UI", sans-serif', url: null },
        { id: "outfit", name: "Outfit", css: '"Outfit", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" },
        { id: "poppins", name: "Poppins", css: '"Poppins", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap" },
        { id: "space", name: "Space Grotesk", css: '"Space Grotesk", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" },
        { id: "mono", name: "JetBrains Mono", css: '"JetBrains Mono", Consolas, monospace', url: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap" },
    ];

    const ICON_PALETTE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`;
    const ICON_CLOSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
    const ICON_MINIMIZE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>`;

    let alive = true;
    let drawerOpen = false;
    let drawerMinimized = false;
    let activeTab = "themes"; // "themes" | "layout" | "pages" | "colors" | "polish"
    let pairColorsOnLayout = true;
    let state = loadState();
    let savedThemes = loadSavedThemes();
    let statusFlash = "";
    let statusTimer = null;
    let bodyObserver = null;
    let syncRaf = null;
    let lastFontUrl = "";
    const observedShadows = new WeakSet();

    function loadState() {
        try {
            let raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                for (const k of LEGACY_KEYS) {
                    raw = localStorage.getItem(k);
                    if (raw) break;
                }
            }
            if (!raw) return { ...DEFAULT_THEME };
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object") return { ...DEFAULT_THEME };
            const merged = { ...DEFAULT_THEME, ...parsed };
            if (merged.topBarStyle === "transparent") merged.topBarStyle = "seamless";
            if (merged.topBarStyle === "minimal") merged.topBarStyle = "cinema";
            if (merged.contentPadding === "centered") merged.contentPadding = "spacious";
            if (merged.posterStyle === "sharp" || merged.posterStyle === "zoom") merged.posterStyle = "netflix";
            return merged;
        } catch {
            return { ...DEFAULT_THEME };
        }
    }

    function saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {}
    }

    function loadSavedThemes() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function persistSavedThemes() {
        try {
            localStorage.setItem(SAVED_KEY, JSON.stringify(savedThemes));
        } catch {}
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function parseHex(hex) {
        const clean = String(hex || "").replace("#", "").trim();
        const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
        const num = parseInt(full, 16);
        if (Number.isNaN(num)) return [123, 91, 245];
        return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }

    function hexToRgb(hex) {
        return parseHex(hex).join(", ");
    }

    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0, s = 0;
        const l = (max + min) / 2;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
                case g: h = ((b - r) / d + 2) * 60; break;
                case b: h = ((r - g) / d + 4) * 60; break;
            }
        }
        return [h, s, l];
    }

    function mixHex(hexA, hexB, weightB) {
        const [r1, g1, b1] = parseHex(hexA);
        const [r2, g2, b2] = parseHex(hexB);
        const w = Math.max(0, Math.min(1, weightB));
        const r = Math.round(r1 * (1 - w) + r2 * w);
        const g = Math.round(g1 * (1 - w) + g2 * w);
        const b = Math.round(b1 * (1 - w) + b2 * w);
        return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    }

    function getContrastFg(hex) {
        const [r, g, b] = parseHex(hex);
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.62 ? "#0c0b11" : "#ffffff";
    }

    function isPlayerRoute() {
        const clean = (location.hash || "").split("?")[0].toLowerCase();
        return clean === "#/player" || clean.startsWith("#/player/");
    }

    function syncRouteFlags() {
        document.documentElement.dataset.imberioTsPlayer = isPlayerRoute() ? "1" : "0";
        document.documentElement.dataset.imberioTsLayout = state.layoutId || "default";
        document.documentElement.dataset.imberioTsNav = state.navPosition || "left";
    }

    function getFontEntry() {
        return FONTS.find((f) => f.id === state.fontFamily) || FONTS[0];
    }

    function syncFontLink() {
        const font = getFontEntry();
        const url = font.url || "";
        if (url === lastFontUrl) return;
        lastFontUrl = url;
        const existing = document.getElementById(FONT_LINK_ID);
        if (!url) {
            if (existing) existing.remove();
            return;
        }
        const link = existing || document.createElement("link");
        link.id = FONT_LINK_ID;
        link.rel = "stylesheet";
        link.href = url;
        if (!existing) (document.head || document.documentElement).appendChild(link);
    }

    function isCompletelyDefault() {
        const keys = Object.keys(DEFAULT_THEME);
        for (const k of keys) {
            if (typeof DEFAULT_THEME[k] === "string") {
                if (String(state[k] ?? "").toLowerCase() !== String(DEFAULT_THEME[k]).toLowerCase()) return false;
            } else if (state[k] !== DEFAULT_THEME[k]) {
                return false;
            }
        }
        return true;
    }

    function isColorCustomized() {
        return !(
            state.bg.toLowerCase() === DEFAULT_THEME.bg &&
            state.bg2.toLowerCase() === DEFAULT_THEME.bg2 &&
            state.surface.toLowerCase() === DEFAULT_THEME.surface &&
            state.modalBg.toLowerCase() === DEFAULT_THEME.modalBg &&
            state.accent.toLowerCase() === DEFAULT_THEME.accent &&
            state.secondary.toLowerCase() === DEFAULT_THEME.secondary &&
            state.notice.toLowerCase() === DEFAULT_THEME.notice &&
            state.text.toLowerCase() === DEFAULT_THEME.text &&
            state.muted.toLowerCase() === DEFAULT_THEME.muted &&
            Number(state.radius) === DEFAULT_THEME.radius &&
            Number(state.blur) === DEFAULT_THEME.blur &&
            Number(state.surfaceOpacity) === DEFAULT_THEME.surfaceOpacity &&
            Boolean(state.ambientGlow) === DEFAULT_THEME.ambientGlow &&
            state.cardBorder === DEFAULT_THEME.cardBorder &&
            state.logoStyle === DEFAULT_THEME.logoStyle
        );
    }

    function computeTokens() {
        const bg = state.bg;
        const bg2 = state.bg2;
        const surface = state.surface;
        const modalBg = state.modalBg;
        const accent = state.accent;
        const accentLight = mixHex(accent, "#ffffff", 0.34);
        const accentHover = mixHex(accent, "#ffffff", 0.14);
        const accentDark = mixHex(accent, "#000000", 0.25);
        const secondary = state.secondary;
        const notice = state.notice;
        const text = state.text;
        const muted = state.muted;
        const bgRgb = hexToRgb(bg);
        const bg2Rgb = hexToRgb(bg2);
        const surfaceRgb = hexToRgb(surface);
        const modalRgb = hexToRgb(modalBg);
        const accentRgb = hexToRgb(accent);
        const secondaryRgb = hexToRgb(secondary);
        const noticeRgb = hexToRgb(notice);
        const textRgb = hexToRgb(text);
        const radius = Math.max(0, Math.min(24, Number(state.radius) || 12));
        const posterRadius = Math.max(0, Math.min(24, Number(state.posterRadius ?? radius)));
        const blur = Math.max(0, Math.min(30, Number(state.blur) || 16));
        const surfAlpha = Math.max(0.18, Math.min(0.96, (Number(state.surfaceOpacity) || 62) / 100));
        const glowAlpha = Math.max(0, Math.min(0.6, (Number(state.glowIntensity) || 22) / 100));
        const sbWidth = Math.max(3, Math.min(12, Number(state.scrollbarWidth) || 6));
        const sbHex = state.scrollbarAutoColor ? accent : (state.scrollbarColor || accent);
        const sbRgb = hexToRgb(sbHex);
        const accentFg = getContrastFg(accent);
        const actionFg = getContrastFg(secondary);
        const noticeFg = getContrastFg(notice);
        const scale = Math.max(90, Math.min(110, Number(state.uiScale) || 100)) / 100;
        const font = getFontEntry();
        const btnRadius =
            state.buttonShape === "sharp"
                ? "6px"
                : state.buttonShape === "rounded"
                  ? `${Math.max(8, radius)}px`
                  : "999px";
        const borderCss =
            state.cardBorder === "luminous"
                ? `1px solid rgba(255, 255, 255, 0.16)`
                : state.cardBorder === "flat"
                  ? `1px solid rgba(255, 255, 255, 0.04)`
                  : `1px solid rgba(255, 255, 255, 0.09)`;
        const borderHoverCss =
            state.cardBorder === "luminous"
                ? `rgba(${accentRgb}, 0.52)`
                : `rgba(255, 255, 255, 0.2)`;
        const [ah, as, al] = rgbToHsl(...parseHex(accent));
        const logoFilter =
            state.logoStyle === "mono"
                ? "grayscale(1) brightness(2.2)"
                : state.logoStyle === "subtle"
                  ? "grayscale(1) brightness(1.55) opacity(0.75)"
                  : state.logoStyle === "tinted"
                    ? as < 0.12
                        ? "grayscale(1) brightness(2.1)"
                        : `hue-rotate(${Math.round(ah - 252)}deg) saturate(${Math.max(0.8, Math.min(1.85, as / 0.85)).toFixed(2)}) brightness(${al > 0.62 ? "1.12" : "1.02"})`
                    : "";
        return {
            bg, bg2, surface, modalBg, accent, accentLight, accentHover, accentDark, secondary, notice, text, muted,
            bgRgb, bg2Rgb, surfaceRgb, modalRgb, accentRgb, secondaryRgb, noticeRgb, textRgb,
            radius, posterRadius, blur, surfAlpha, glowAlpha, sbWidth, sbHex, sbRgb,
            accentFg, actionFg, noticeFg, scale, font, btnRadius, borderCss, borderHoverCss, logoFilter,
        };
    }

    function buildScrollbarCSS(t, insideShadow = false) {
        const style = state.scrollbarStyle || "default";
        if (style === "default" && !isColorCustomized()) return "";

        if (style === "hidden") {
            return `
                ${insideShadow ? ":host, :host *" : "html, body, body *"} {
                    scrollbar-width: none !important;
                }
                ::-webkit-scrollbar, *::-webkit-scrollbar {
                    display: none !important;
                    width: 0 !important;
                    height: 0 !important;
                }
            `;
        }

        const w = style === "minimal" ? Math.min(4, t.sbWidth) : t.sbWidth;
        const thumbIdle =
            style === "accent"
                ? `rgba(${t.sbRgb}, 0.54)`
                : style === "minimal"
                  ? `rgba(${t.textRgb}, 0.18)`
                  : `rgba(${t.sbRgb}, 0.34)`;
        const thumbHover =
            style === "accent"
                ? `rgba(${t.sbRgb}, 0.92)`
                : `rgba(${t.sbRgb}, 0.8)`;
        const trackBg = style === "accent" ? `rgba(${t.surfaceRgb}, 0.35)` : `transparent`;

        const resetRule = insideShadow
            ? `:host, :host * { scrollbar-width: auto !important; scrollbar-color: auto !important; }`
            : `html:not(.imberio-route-modal-active),
               html:not(.imberio-route-modal-active) * {
                   scrollbar-width: auto !important;
                   scrollbar-color: auto !important;
               }`;

        const keepHiddenRule = insideShadow
            ? ""
            : `
            [class*="vertical-nav-bar-container-"],
            [class*="meta-row-container-"] [class*="meta-items-container-"],
            [data-imberio-bcs-custom="1"],
            [class*="day-selector-"],
            [class*="segmented-control-"] [class*="scroller-"],
            [class*="toasts-container-"] {
                scrollbar-width: none !important;
            }
            [class*="vertical-nav-bar-container-"]::-webkit-scrollbar,
            [class*="meta-row-container-"] [class*="meta-items-container-"]::-webkit-scrollbar,
            [data-imberio-bcs-custom="1"]::-webkit-scrollbar,
            [class*="day-selector-"]::-webkit-scrollbar,
            [class*="segmented-control-"] [class*="scroller-"]::-webkit-scrollbar,
            [class*="toasts-container-"]::-webkit-scrollbar {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
            }`;

        return `
            ${resetRule}
            ::-webkit-scrollbar {
                width: ${w}px !important;
                height: ${w}px !important;
            }
            ::-webkit-scrollbar-button {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
            }
            ::-webkit-scrollbar-track {
                background: ${trackBg} !important;
                border-radius: 999px !important;
            }
            ::-webkit-scrollbar-thumb {
                background: ${thumbIdle} !important;
                border-radius: 999px !important;
                border: ${w >= 7 ? "2px solid transparent" : "1px solid transparent"} !important;
                background-clip: content-box !important;
                transition: background-color 150ms ease !important;
            }
            ::-webkit-scrollbar-thumb:hover {
                background: ${thumbHover} !important;
                background-clip: content-box !important;
            }
            ::-webkit-scrollbar-corner {
                background: transparent !important;
            }
            ${keepHiddenRule}
        `;
    }

    function buildColorAndTokenCSS(t) {
        const bgGrad = state.ambientGlow
            ? `radial-gradient(920px 440px at 50% -6%, rgba(${t.accentRgb}, ${t.glowAlpha}), transparent 66%), linear-gradient(41deg, ${t.bg} 0%, ${t.bg2} 100%)`
            : `linear-gradient(41deg, ${t.bg} 0%, ${t.bg2} 100%)`;

        return `
            :root, html, body {
                --ts-bg: ${t.bg};
                --ts-bg2: ${t.bg2};
                --ts-surface: ${t.surface};
                --ts-modal: ${t.modalBg};
                --ts-accent: ${t.accent};
                --ts-accent-light: ${t.accentLight};
                --ts-accent-rgb: ${t.accentRgb};
                --ts-surface-rgb: ${t.surfaceRgb};
                --ts-bg-rgb: ${t.bgRgb};
                --ts-text: ${t.text};
                --ts-muted: ${t.muted};
                --ts-radius: ${t.radius}px;
                --ts-blur: ${t.blur}px;

                /* Official Stremio Web 5.1 theme variables (override inline <html> styles!) */
                --background-color-primary: ${t.bg} !important;
                --background-color-secondary: ${t.bg2} !important;
                --foreground-color-primary: ${t.text} !important;
                --foreground-color-secondary: ${t.muted} !important;
                --surface-background-color: rgba(${t.surfaceRgb}, ${Math.min(0.85, t.surfAlpha * 0.72).toFixed(2)}) !important;
                --overlay-background-color: rgba(${t.modalRgb}, ${Math.min(0.92, t.surfAlpha + 0.16).toFixed(2)}) !important;
                --modal-background-color: ${t.modalBg} !important;
                --modal-backdrop-color: rgba(${t.bgRgb}, 0.56) !important;
                --drop-shadow-color: rgba(0, 0, 0, 0.72) !important;
                --accent-background-color: ${t.accent} !important;
                --accent-foreground-color: ${t.accentFg} !important;
                --action-background-color: ${t.secondary} !important;
                --action-foreground-color: ${t.actionFg} !important;
                --notice-color: ${t.notice} !important;
                --notice-foreground-color: ${t.noticeFg} !important;
                --success-color: ${t.secondary} !important;
                --outer-glow: 0 12px 38px rgba(0, 0, 0, 0.55), 0 0 18px rgba(${t.accentRgb}, 0.24) !important;
                --border-radius: ${t.radius}px !important;
                --scroll-bar-size: ${t.sbWidth}px !important;

                /* Legacy Stremio v4 & plugin compatibility aliases */
                --primary-background-color: ${t.bg} !important;
                --secondary-background-color: ${t.surface} !important;
                --primary-accent-color: ${t.accent} !important;
                --accent-color: ${t.accent} !important;
                --secondary-accent-color: ${t.secondary} !important;
                --action-color: ${t.secondary} !important;
                --primary-foreground-color: ${t.text} !important;
                --secondary-foreground-color: ${t.muted} !important;
                --overlay-color: rgba(${t.surfaceRgb}, ${t.surfAlpha.toFixed(2)}) !important;
                ${t.scale !== 1 ? `--interface-scale: ${t.scale} !important;` : ""}
            }

            html {
                background-color: ${t.bg} !important;
                color: ${t.text} !important;
                ${state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : ""}
            }

            html body {
                background: ${bgGrad} !important;
                color: ${t.text} !important;
                ${state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : ""}
            }
            ${
                state.fontFamily !== "default"
                    ? `body, body button, body input, body select, body textarea { font-family: ${t.font.css} !important; }`
                    : ""
            }

            /* Brand Logo Tinting */
            ${
                t.logoFilter
                    ? `[class*="horizontal-nav-bar-container-"] [class*="logo-container-"] [class*="logo-"],
                       [class*="floating-nav-"] [class*="logo-"] {
                           filter: ${t.logoFilter} !important;
                       }`
                    : ""
            }

            /* Main app surfaces, cards, menus, modals, inputs, dropdowns */
            [class*="search-bar-container-"],
            [class*="select-input-container-"],
            [class*="multiselect-button-"],
            [class*="addon-container-"],
            [class*="episode-"] {
                border: ${t.borderCss} !important;
                backdrop-filter: blur(${t.blur}px) saturate(1.35) !important;
                -webkit-backdrop-filter: blur(${t.blur}px) saturate(1.35) !important;
            }

            [class*="menu-container-"],
            [class*="nav-menu-container-"],
            [class*="context-menu-"][class*="context-menu-"],
            [class*="modal-dialog-container-"],
            [class*="bottom-sheet-"] [class*="container-"] {
                background-color: rgba(${t.modalRgb}, 0.94) !important;
                border: ${t.borderCss} !important;
                border-radius: ${Math.max(8, t.radius)}px !important;
                backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.45) !important;
                -webkit-backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.45) !important;
            }

            /* Discover right preview panel */
            [class*="discover-content-"] [class*="preview-"] {
                background-color: rgba(${t.modalRgb}, ${Math.min(0.88, t.surfAlpha + 0.12).toFixed(2)}) !important;
                border: ${t.borderCss} !important;
                border-radius: ${Math.max(10, t.radius + 4)}px !important;
                backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.4) !important;
                -webkit-backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.4) !important;
            }

            /* Settings & Enhanced option cards */
            .enhanced-option,
            .enhanced-account-card,
            .enhanced-shader-card,
            .enhanced-link {
                background: rgba(${t.surfaceRgb}, ${Math.min(0.76, t.surfAlpha * 0.78).toFixed(2)}) !important;
                border: ${t.borderCss} !important;
                border-radius: ${t.radius}px !important;
            }
            .enhanced-profile-card.selected,
            .enhanced-shader-card.active {
                border-color: rgba(${t.accentRgb}, 0.65) !important;
                background: rgba(${t.accentRgb}, 0.16) !important;
            }

            .imberio-bell-dot {
                background: ${t.accent} !important;
                box-shadow: 0 0 0 2px ${t.bg}, 0 0 8px rgba(${t.accentRgb}, 0.78) !important;
            }

            /* Light-DOM plugins harmonization */
            ${
                state.syncPlugins
                    ? `
                /* TVTime Calendar status dot injected on Meta Details action bar */
                .tvtc-status-indicator.is-watching {
                    background: ${t.accent} !important;
                    box-shadow: 0 0 8px rgba(${t.accentRgb}, 0.8) !important;
                }
                .tvtc-status-indicator {
                    border-color: ${t.bg} !important;
                }
                /* StremioSync */
                #stremiosync-root {
                    --ss-modal: ${t.modalBg} !important;
                    --ss-accent: ${t.accent} !important;
                    --ss-accent-light: ${t.accentLight} !important;
                    --ss-surface: rgba(${t.surfaceRgb}, ${t.surfAlpha.toFixed(2)}) !important;
                    --ss-fg: ${t.text} !important;
                    --ss-radius: ${t.radius}px !important;
                    --ss-action: ${t.secondary} !important;
                }
                /* Addon Toggle */
                .imberio-at-sw.on {
                    background: ${t.accent} !important;
                    border-color: rgba(${t.accentRgb}, 0.75) !important;
                }
                /* Board Catalog Switcher arrows */
                .imberio-bcs-arrow,
                .imberio-bcs-scroll-btn {
                    background: rgba(${t.surfaceRgb}, 0.72) !important;
                    border: 1px solid rgba(255, 255, 255, 0.08) !important;
                    color: ${t.text} !important;
                }
                .imberio-bcs-arrow:hover:not(:disabled),
                .imberio-bcs-scroll-btn:hover:not(:disabled) {
                    background: rgba(${t.accentRgb}, 0.34) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
                /* Popup Panels 16:9 Cinema Floating Sheet & inner modals */
                html.imberio-route-modal-active .route-container:last-child {
                    background: rgba(${t.bgRgb}, 0.5) !important;
                }
                html.imberio-route-modal-active .route-container:last-child > .route-content {
                    background:
                        radial-gradient(640px 220px at 50% 0%, rgba(${t.accentRgb}, 0.24), transparent 72%),
                        ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.28) !important;
                    border-radius: ${Math.max(14, t.radius + 8)}px !important;
                }
                html.imberio-route-modal-active .route-container:last-child [class*="modal-dialog-container"] {
                    background:
                        radial-gradient(360px 140px at 50% 0%, rgba(${t.accentRgb}, 0.18), transparent 72%),
                        ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.28) !important;
                    border-radius: ${Math.max(12, t.radius + 4)}px !important;
                }
                #enhanced-wc-grid-popover {
                    background: ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.34) !important;
                    color: ${t.text} !important;
                }
                #enhanced-wc-grid-popover .enhanced-wc-card.is-selected {
                    background: rgba(${t.accentRgb}, 0.22) !important;
                    border-color: rgba(${t.accentRgb}, 0.7) !important;
                }
                `
                    : ""
            }

            /* Windows Title Bar tinting (respects win-adaptive light mode!) */
            ${
                state.themeTitleBar
                    ? `
                html:not([data-wc-style="win-adaptive"][data-wc-os-mode="light"]) #enhanced-win-titlebar-label {
                    color: rgba(${t.textRgb}, 0.82) !important;
                    ${state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : ""}
                }
                `
                    : ""
            }

            /* Optional Video Player accent tint (never touches video canvas or overlays) */
            ${
                state.themePlayerAccent
                    ? `
                [class*="player-container-"] [class*="seek-bar-container-"] [class*="track-after-"] {
                    background-color: ${t.accent} !important;
                }
                [class*="player-container-"] [class*="seek-bar-container-"] [class*="thumb-"] {
                    background-color: ${t.accent} !important;
                    box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.72) !important;
                }
                `
                    : ""
            }
        `;
    }

    function buildDetailsAndPagesCSS(t, ROUTE) {
        const chunks = [];

        // ====================================================================
        // A. META DETAILS & STREAMS PAGE (`details-LhyCt`)
        // ====================================================================
        // 1. Panel visual surface (frosted / solid / transparent / floating)
        let panelBg = `rgba(${t.modalRgb}, ${Math.min(0.86, t.surfAlpha + 0.1).toFixed(2)})`;
        let panelBlur = `blur(${Math.max(14, t.blur)}px) saturate(1.45)`;
        let panelBorder = t.borderCss;
        let panelShadow = `0 24px 64px rgba(0, 0, 0, 0.52)`;

        if (state.detailsPanelStyle === "solid") {
            panelBg = `rgba(${t.modalRgb}, 0.96)`;
            panelBlur = `blur(8px)`;
            panelBorder = `1px solid rgba(255, 255, 255, 0.08)`;
        } else if (state.detailsPanelStyle === "transparent") {
            panelBg = `rgba(${t.bgRgb}, 0.38)`;
            panelBlur = `blur(${Math.max(20, t.blur)}px) saturate(1.65)`;
            panelBorder = `1px solid rgba(255, 255, 255, 0.14)`;
        } else if (state.detailsPanelStyle === "floating") {
            panelBg = `linear-gradient(180deg, rgba(${t.bgRgb}, 0.56) 0%, rgba(${t.bgRgb}, 0.78) 100%)`;
            panelBlur = `blur(${Math.max(10, t.blur)}px)`;
            panelBorder = `1px solid transparent`;
            panelShadow = `none`;
        }

        chunks.push(`
            ${ROUTE} [class*="details-"] > [class*="content-"] > [class*="panel-"] {
                background: ${panelBg} !important;
                backdrop-filter: ${panelBlur} !important;
                -webkit-backdrop-filter: ${panelBlur} !important;
                border: ${panelBorder} !important;
                box-shadow: ${panelShadow} !important;
                border-radius: ${Math.max(10, t.radius + 6)}px !important;
            }
        `);

        // 2. Panel layout & position on desktop (>= 801px)
        const detailsHeroCol = `${ROUTE} [class*="details-"] > [class*="content-"] > [class*="hero-"]:not([class*="hero-art-"])`;
        const detailsPanelCol = `${ROUTE} [class*="details-"] > [class*="content-"] > [class*="panel-"]`;

        if (state.detailsLayout === "wide") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} {
                        width: min(33.5rem, 42vw) !important;
                    }
                    ${detailsHeroCol} {
                        width: calc(100% - min(33.5rem, 42vw) - 5.5rem) !important;
                    }
                }
            `);
        } else if (state.detailsLayout === "compact") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} {
                        width: 23.5rem !important;
                    }
                    ${detailsHeroCol} {
                        width: calc(100% - 23.5rem - 5.5rem) !important;
                    }
                }
            `);
        } else if (state.detailsLayout === "left") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} {
                        left: 2rem !important;
                        right: auto !important;
                        width: min(28.5rem, 38vw) !important;
                    }
                    ${detailsHeroCol} {
                        left: calc(min(28.5rem, 38vw) + 4.5rem) !important;
                        right: 2.5rem !important;
                        width: auto !important;
                        max-width: 52rem !important;
                    }
                }
            `);
        } else if (state.detailsLayout === "minimal") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} {
                        right: 2.5rem !important;
                        bottom: 2.5rem !important;
                        width: min(29rem, 38vw) !important;
                        border-radius: ${Math.max(18, t.radius + 8)}px !important;
                    }
                    ${detailsHeroCol} {
                        left: 3.5rem !important;
                        width: calc(100% - min(29rem, 38vw) - 6.5rem) !important;
                    }
                }
            `);
        }

        // 3. Play / Resume Primary CTA Button Style + Global Button Shape
        let playBg = "";
        let playFg = "";
        let playBorder = "";
        let playShadow = "";
        if (state.playBtnStyle === "accent") {
            playBg = t.accent;
            playFg = t.accentFg;
            playShadow = `0 10px 28px rgba(${t.accentRgb}, 0.42)`;
        } else if (state.playBtnStyle === "white") {
            playBg = "#ffffff";
            playFg = "#0c0b11";
            playShadow = `0 10px 28px rgba(0, 0, 0, 0.45)`;
        } else if (state.playBtnStyle === "glass") {
            playBg = `rgba(${t.accentRgb}, 0.22)`;
            playFg = "#ffffff";
            playBorder = `1px solid rgba(${t.accentRgb}, 0.65)`;
            playShadow = `0 10px 28px rgba(${t.accentRgb}, 0.26)`;
        }

        chunks.push(`
            ${ROUTE} [class*="play-button-"] {
                border-radius: ${t.btnRadius} !important;
                ${playBg ? `background-color: ${playBg} !important;` : ""}
                ${playFg ? `color: ${playFg} !important;` : ""}
                ${playBorder ? `border: ${playBorder} !important;` : ""}
                ${playShadow ? `box-shadow: ${playShadow} !important;` : ""}
                ${state.playBtnStyle === "glass" ? `backdrop-filter: blur(${t.blur}px) !important;` : ""}
            }
            ${
                playFg
                    ? `${ROUTE} [class*="play-button-"] [class*="separator-"] { background-color: ${playFg === "#0c0b11" ? "rgba(12,11,17,0.28)" : "rgba(255,255,255,0.34)"} !important; }`
                    : ""
            }
            /* Action bar buttons (Trailer, Library, Watched, Rate, Comments, Share), Genre/Cast pills & Season bar */
            ${ROUTE} [class*="actions-"] [class*="button-"],
            ${ROUTE} [class*="actions-"] [class*="group-"],
            ${ROUTE} [class*="links-"] [class*="pill-"],
            ${ROUTE} [class*="seasons-bar-"] [class*="step-"],
            ${ROUTE} [class*="seasons-bar-"] [class*="seasons-"] {
                border-radius: ${t.btnRadius} !important;
                border: ${t.borderCss} !important;
                backdrop-filter: blur(${Math.min(18, t.blur)}px) !important;
                -webkit-backdrop-filter: blur(${Math.min(18, t.blur)}px) !important;
            }
            ${ROUTE} [class*="actions-"] [class*="button-"]:hover,
            ${ROUTE} [class*="links-"] [class*="pill-"]:hover,
            ${ROUTE} [class*="seasons-bar-"] [class*="step-"]:hover {
                border-color: rgba(${t.accentRgb}, 0.5) !important;
                background-color: rgba(${t.accentRgb}, 0.16) !important;
            }
            /* Global button shape for Addons & Settings buttons too */
            ${
                state.buttonShape !== "pill"
                    ? `${ROUTE} [class*="install-button-container-"],
                       ${ROUTE} [class*="uninstall-button-container-"],
                       ${ROUTE} [class*="configure-button-container-"],
                       ${ROUTE} [class*="share-button-container-"],
                       .enhanced-button,
                       .enhanced-account-pill-btn {
                           border-radius: ${t.btnRadius} !important;
                       }`
                    : ""
            }
        `);

        // 4. Episode Rows (`.video-SuUTD`) & Stream Rows (`.stream-gtKed`) inside Details Panel
        const cardRad = `${Math.max(6, t.radius - 2)}px`;
        const streamItemSel = `${ROUTE} [class*="details-"] [class*="stream-"]:not([class*="stream-groups-"]):not([class*="streams-"])`;
        const episodeItemSel = `${ROUTE} [class*="details-"] [class*="row-"] [class*="video-"]`;
        if (state.detailsCardStyle === "cards") {
            chunks.push(`
                ${episodeItemSel},
                ${streamItemSel} {
                    background-color: rgba(${t.surfaceRgb}, 0.52) !important;
                    border: 1px solid rgba(255, 255, 255, 0.07) !important;
                    border-radius: ${cardRad} !important;
                    margin-bottom: 6px !important;
                    transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease !important;
                }
                ${episodeItemSel}:hover,
                ${streamItemSel}:hover {
                    background-color: rgba(${t.surfaceRgb}, 0.85) !important;
                    border-color: rgba(${t.accentRgb}, 0.48) !important;
                    transform: translateX(2px) !important;
                }
                ${episodeItemSel}[class*="selected-"],
                ${streamItemSel}[class*="last-used-"] {
                    background-color: rgba(${t.accentRgb}, 0.16) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
            `);
        } else if (state.detailsCardStyle === "compact") {
            chunks.push(`
                ${episodeItemSel} {
                    padding: 0.4rem 0.55rem !important;
                    gap: 0.75rem !important;
                    grid-template-columns: 6.8rem minmax(0, 1fr) !important;
                    border-radius: ${cardRad} !important;
                }
                ${streamItemSel} {
                    padding: 0.65rem 0.75rem !important;
                    gap: 0.75rem !important;
                    border-radius: ${cardRad} !important;
                }
                ${episodeItemSel}[class*="selected-"],
                ${streamItemSel}[class*="last-used-"] {
                    background-color: rgba(${t.accentRgb}, 0.14) !important;
                    box-shadow: inset 2.5px 0 0 ${t.accent} !important;
                }
            `);
        } else {
            chunks.push(`
                ${episodeItemSel},
                ${streamItemSel} {
                    border-radius: ${cardRad} !important;
                }
                ${episodeItemSel}[class*="selected-"],
                ${streamItemSel}[class*="last-used-"] {
                    box-shadow: inset 2.5px 0 0 ${t.accent} !important;
                }
            `);
        }

        // Episode thumbnail corners & Stream play circle accent match
        chunks.push(`
            ${episodeItemSel} [class*="thumbnail-"],
            ${detailsHeroCol} [class*="still-"] img {
                border-radius: ${Math.max(4, Math.min(14, t.posterRadius - 2))}px !important;
            }
            ${
                state.playBtnStyle === "accent"
                    ? `${streamItemSel}[class*="last-used-"] [class*="play-"],
                       ${streamItemSel}:hover [class*="play-"] {
                           background-color: ${t.accent} !important;
                           color: ${t.accentFg} !important;
                       }`
                    : ""
            }
        `);

        // 5. Details Backdrop Atmosphere (vivid / moody)
        if (state.detailsBackdrop === "vivid") {
            chunks.push(`
                ${ROUTE} [class*="details-"] [class*="hero-art-"] img {
                    filter: saturate(1.16) contrast(1.04) brightness(1.06) !important;
                }
            `);
        } else if (state.detailsBackdrop === "moody") {
            chunks.push(`
                ${ROUTE} [class*="details-"] [class*="hero-art-"] img {
                    filter: brightness(0.68) contrast(1.08) blur(2px) !important;
                    transform: scale(1.03) !important;
                }
            `);
        }

        return chunks.join("\n");
    }

    function buildLayoutCSS(t) {
        const chunks = [];
        const ROUTE = `:is(html:not(.imberio-route-modal-active):not([data-imberio-ts-player="1"]) .route-container:last-child, html.imberio-route-modal-active:not([data-imberio-ts-player="1"]) .route-container[data-imberio-rm-bg="1"])`;

        const fullWidth =
            state.navPosition === "top" ||
            state.navPosition === "bottom" ||
            state.navPosition === "autohide";

        // 1. TOP BAR HEIGHT & VISUAL FINISH
        const navHeight =
            state.topBarStyle === "compact"
                ? "4.25rem"
                : state.navPosition === "top"
                  ? "4.75rem"
                  : "5.5rem";

        if (state.topBarStyle !== "seamless" || state.navPosition === "top") {
            chunks.push(`
                ${ROUTE} {
                    --horizontal-nav-bar-size: ${navHeight} !important;
                }
            `);
        }

        if (state.topBarStyle === "glass") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] {
                    background: rgba(${t.surfaceRgb}, 0.52) !important;
                    backdrop-filter: blur(${Math.max(16, t.blur)}px) saturate(1.6) !important;
                    -webkit-backdrop-filter: blur(${Math.max(16, t.blur)}px) saturate(1.6) !important;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
                }
            `);
        } else if (state.topBarStyle === "cinema") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] {
                    background: linear-gradient(180deg, rgba(${t.bgRgb}, 0.92) 0%, rgba(${t.bgRgb}, 0.48) 65%, transparent 100%) !important;
                    border-bottom: 0 !important;
                }
            `);
        } else if (state.topBarStyle === "compact") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] {
                    background: rgba(${t.bgRgb}, 0.68) !important;
                    backdrop-filter: blur(${t.blur}px) !important;
                    -webkit-backdrop-filter: blur(${t.blur}px) !important;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.06) !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] [class*="logo-"] {
                    height: 2rem !important;
                    width: 2rem !important;
                }
            `);
        }

        // 2. SEARCH BAR STYLE
        if (state.searchStyle === "expand") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    --search-bar-size: 40px !important;
                    height: 40px !important;
                    width: 40px !important;
                    min-width: 40px !important;
                    border-radius: 999px !important;
                    background: rgba(${t.surfaceRgb}, 0.68) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    overflow: hidden !important;
                    justify-content: center !important;
                    transition: width 300ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, border-color 180ms ease !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:hover,
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within,
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:has(input:not(:placeholder-shown)) {
                    width: clamp(220px, 24vw, 340px) !important;
                    background: rgba(${t.modalRgb}, 0.88) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                    overflow: visible !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="search-input-"] {
                    width: 0 !important;
                    min-width: 0 !important;
                    flex: 0 0 0px !important;
                    padding: 0 !important;
                    opacity: 0 !important;
                    transition: opacity 160ms ease, padding 220ms ease !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:hover [class*="search-input-"],
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within [class*="search-input-"],
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:has(input:not(:placeholder-shown)) [class*="search-input-"] {
                    width: auto !important;
                    flex: 1 1 auto !important;
                    padding: 0 6px 0 16px !important;
                    opacity: 1 !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="submit-button-container-"] {
                    padding: 0 !important;
                    width: 40px !important;
                    height: 40px !important;
                    flex: 0 0 40px !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="submit-button-container-"] [class*="icon-"] {
                    width: 17px !important;
                    height: 17px !important;
                }
            `);
        } else if (state.searchStyle === "minimal") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    --search-bar-size: 40px !important;
                    height: 40px !important;
                    background: rgba(${t.surfaceRgb}, 0.34) !important;
                    border: 1px solid rgba(255, 255, 255, 0.06) !important;
                    border-radius: ${Math.max(10, t.radius)}px !important;
                    box-shadow: none !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within {
                    background: rgba(${t.surfaceRgb}, 0.68) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
            `);
        }

        // 3. NAVIGATION BAR POSITION
        const showLabels =
            state.navLabels === "show" ||
            (state.navLabels === "auto" && (state.navPosition === "top" || state.navPosition === "bottom"));
        const iconsOnly = state.navLabels === "icons";

        if (state.navPosition === "left") {
            chunks.push(`
                ${ROUTE} [class*="vertical-nav-bar-container-"] {
                    background: transparent !important;
                    gap: 8px !important;
                }
                ${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    border-radius: ${Math.max(10, t.radius)}px !important;
                    transition: background-color 160ms ease, transform 140ms ease !important;
                }
                ${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.16) !important;
                    box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.32) !important;
                }
                ${
                    iconsOnly
                        ? `${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { display: none !important; }
                           ${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"] { margin-bottom: 0 !important; }`
                        : state.navLabels === "show"
                          ? `${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { opacity: 0.72 !important; }
                             ${ROUTE} [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] { opacity: 1 !important; }`
                          : ""
                }
            `);
        } else if (state.navPosition === "top") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] {
                    width: 72px !important;
                    flex: 0 0 72px !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    margin-left: auto !important;
                    margin-right: 12px !important;
                    ${
                        state.searchStyle === "expand"
                            ? ""
                            : `width: clamp(180px, 21vw, 310px) !important; height: 40px !important; --search-bar-size: 40px !important;`
                    }
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"]:focus-within,
                ${ROUTE} [class*="horizontal-nav-bar-container-"]:has([class*="menu-container-"]) {
                    z-index: 12 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important;
                    top: calc(var(--safe-area-inset-top, 0px) + (${navHeight} - 42px) / 2) !important;
                    left: 74px !important;
                    right: auto !important;
                    bottom: auto !important;
                    width: auto !important;
                    max-width: calc(100vw - 490px) !important;
                    height: 42px !important;
                    min-height: 42px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: flex-start !important;
                    gap: 3px !important;
                    padding: 4px !important;
                    border-radius: 999px !important;
                    background: rgba(${t.surfaceRgb}, 0.62) !important;
                    backdrop-filter: blur(${Math.max(14, t.blur)}px) saturate(1.45) !important;
                    -webkit-backdrop-filter: blur(${Math.max(14, t.blur)}px) saturate(1.45) !important;
                    border: 1px solid rgba(255, 255, 255, 0.09) !important;
                    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.32) !important;
                    z-index: 4 !important;
                    overflow-x: auto !important;
                    overflow-y: hidden !important;
                    scrollbar-width: none !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: auto !important;
                    min-width: 34px !important;
                    height: 34px !important;
                    min-height: 34px !important;
                    max-height: 34px !important;
                    padding: ${showLabels ? "0 13px" : "0 10px"} !important;
                    margin: 0 !important;
                    border-radius: 999px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: center !important;
                    gap: 7px !important;
                    flex: 0 0 auto !important;
                    background: transparent !important;
                    transition: background-color 150ms ease, color 150ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"]:hover {
                    background: rgba(255, 255, 255, 0.09) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.45) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="logo-"] {
                    width: 17px !important;
                    height: 17px !important;
                    margin: 0 !important;
                    flex: 0 0 auto !important;
                    opacity: 0.62 !important;
                    color: ${t.text} !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="logo-"] {
                    color: ${t.accentLight} !important;
                    opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                    ${showLabels ? `display: inline-block !important; opacity: 0.74 !important;` : `display: none !important;`}
                    font-size: 12.5px !important;
                    font-weight: 600 !important;
                    line-height: 1 !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    max-height: none !important;
                    color: ${t.text} !important;
                    white-space: nowrap !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] {
                    color: #ffffff !important;
                    opacity: 1 !important;
                }
                @media (max-width: 1080px) {
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                        padding: 0 10px !important;
                    }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                        display: none !important;
                    }
                }
            `);
        } else if (state.navPosition === "bottom") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] {
                    width: 72px !important;
                    flex: 0 0 72px !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important;
                    top: auto !important;
                    left: 50% !important;
                    right: auto !important;
                    bottom: 20px !important;
                    transform: translateX(-50%) !important;
                    width: auto !important;
                    max-width: calc(100% - 32px) !important;
                    height: 54px !important;
                    min-height: 54px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: center !important;
                    gap: 4px !important;
                    padding: 6px !important;
                    border-radius: 999px !important;
                    background: rgba(${t.modalRgb}, 0.76) !important;
                    backdrop-filter: blur(${Math.max(22, t.blur)}px) saturate(1.75) !important;
                    -webkit-backdrop-filter: blur(${Math.max(22, t.blur)}px) saturate(1.75) !important;
                    border: 1px solid rgba(255, 255, 255, 0.14) !important;
                    box-shadow: 0 20px 52px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
                    z-index: 15 !important;
                    overflow: visible !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: auto !important;
                    min-width: 42px !important;
                    height: 42px !important;
                    min-height: 42px !important;
                    max-height: 42px !important;
                    padding: ${showLabels ? "0 16px" : "0 13px"} !important;
                    margin: 0 !important;
                    border-radius: 999px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: center !important;
                    gap: 8px !important;
                    flex: 0 0 auto !important;
                    background: transparent !important;
                    transition: background-color 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"]:hover {
                    background: rgba(255, 255, 255, 0.1) !important;
                    transform: translateY(-1px) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.28) !important;
                    box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.5) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="logo-"] {
                    width: 19px !important;
                    height: 19px !important;
                    margin: 0 !important;
                    flex: 0 0 auto !important;
                    opacity: 0.65 !important;
                    color: ${t.text} !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="icon-"] {
                    color: ${t.accentLight} !important;
                    opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                    ${showLabels ? `display: inline-block !important; opacity: 0.78 !important;` : `display: none !important;`}
                    font-size: 13px !important;
                    font-weight: 600 !important;
                    line-height: 1 !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    max-height: none !important;
                    color: ${t.text} !important;
                    white-space: nowrap !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] {
                    color: #ffffff !important;
                    opacity: 1 !important;
                }
                ${ROUTE} [class*="board-content-"],
                ${ROUTE} [class*="discover-content-"],
                ${ROUTE} [class*="library-content-"],
                ${ROUTE} [class*="search-content-"],
                ${ROUTE} [class*="calendar-"] [class*="content-"] {
                    padding-bottom: 94px !important;
                }
            `);
        } else if (state.navPosition === "autohide") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] {
                    width: 72px !important;
                    flex: 0 0 72px !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important;
                    top: 50% !important;
                    left: 0 !important;
                    bottom: auto !important;
                    right: auto !important;
                    width: 78px !important;
                    height: auto !important;
                    padding: 10px 16px 10px 8px !important;
                    gap: 6px !important;
                    border-radius: 22px !important;
                    background: transparent !important;
                    border: 1px solid transparent !important;
                    box-shadow: none !important;
                    backdrop-filter: none !important;
                    -webkit-backdrop-filter: none !important;
                    z-index: 20 !important;
                    overflow: visible !important;
                    transform: translate(calc(-100% + 16px), -50%) !important;
                    transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease, border-color 200ms ease, box-shadow 220ms ease, padding 220ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]::after {
                    content: "" !important;
                    position: absolute !important;
                    right: 10px !important;
                    top: 50% !important;
                    width: 3px !important;
                    height: 44px !important;
                    border-radius: 99px !important;
                    transform: translateY(-50%) !important;
                    background: rgba(${t.accentRgb}, 0.52) !important;
                    box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.65) !important;
                    opacity: 0.72 !important;
                    pointer-events: none !important;
                    transition: opacity 160ms ease, height 160ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: 56px !important;
                    height: 52px !important;
                    min-height: 52px !important;
                    margin: 0 !important;
                    border-radius: 14px !important;
                    opacity: 0 !important;
                    pointer-events: none !important;
                    transition: opacity 140ms ease, background-color 150ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"] {
                    width: 22px !important;
                    height: 22px !important;
                    margin-bottom: ${iconsOnly ? "0" : "4px"} !important;
                }
                ${
                    iconsOnly
                        ? `${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { display: none !important; }`
                        : `${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { font-size: 10.5px !important; opacity: 0.7 !important; }`
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover,
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within {
                    transform: translate(12px, -50%) !important;
                    padding: 10px 8px !important;
                    background: rgba(${t.modalRgb}, 0.84) !important;
                    backdrop-filter: blur(${Math.max(20, t.blur)}px) saturate(1.6) !important;
                    -webkit-backdrop-filter: blur(${Math.max(20, t.blur)}px) saturate(1.6) !important;
                    border-color: rgba(255, 255, 255, 0.12) !important;
                    box-shadow: 0 22px 54px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover::after,
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within::after {
                    opacity: 0 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover [class*="nav-tab-button-container-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within [class*="nav-tab-button-container-"] {
                    opacity: 1 !important;
                    pointer-events: auto !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.22) !important;
                    box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.42) !important;
                }
            `);
        }

        if (fullWidth) {
            chunks.push(`
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="nav-content-container-"] {
                    left: 0 !important;
                    right: 0 !important;
                    width: 100% !important;
                    max-width: 100% !important;
                }
                ${ROUTE} [class*="board-content-container-"][class*="with-spotlight-"] [class*="board-content-"] {
                    padding-left: 1rem !important;
                }
                ${ROUTE} [class*="board-content-container-"][class*="with-spotlight-"] [class*="board-spotlight-"] {
                    margin-left: -1rem !important;
                }
                ${ROUTE} #imberio-cw-spotlight-host {
                    margin-left: -1rem !important;
                    margin-right: -1rem !important;
                    width: calc(100% + 2rem) !important;
                }
            `);
        }

        // 4. CONTENT SPACING / ROW MARGINS
        const padX =
            state.contentPadding === "edge"
                ? "24px"
                : state.contentPadding === "spacious"
                  ? "56px"
                  : fullWidth
                    ? "34px"
                    : null;

        if (padX) {
            chunks.push(`
                ${ROUTE} [class*="board-content-"] [class*="meta-row-container-"] {
                    padding-left: ${padX} !important;
                    padding-right: ${padX} !important;
                }
                ${ROUTE} [class*="discover-content-"] [class*="catalog-container-"],
                ${ROUTE} [class*="library-content-"] [class*="meta-items-container-"] {
                    padding-left: ${padX} !important;
                    padding-right: ${padX} !important;
                }
            `);
        }

        // 5. POSTER SHAPE, CORNERS, HOVER LIFT, TITLES, PROGRESS BAR & BADGES
        const hoverScale =
            state.posterHover === "bold"
                ? "scale(1.065) translateY(-5px)"
                : state.posterHover === "subtle"
                  ? "scale(1.035) translateY(-2px)"
                  : "none";

        const posterIdleShadow =
            state.posterStyle === "squircle"
                ? `0 12px 28px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.14)`
                : state.posterStyle === "glass"
                  ? `0 10px 26px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.14)`
                  : state.posterStyle === "flat"
                    ? `none`
                    : `0 6px 18px rgba(0, 0, 0, 0.34)`;

        const posterHoverShadow =
            state.posterStyle === "netflix"
                ? `0 20px 40px rgba(0, 0, 0, 0.72), 0 0 0 2px rgba(${t.accentRgb}, 0.9)`
                : state.posterStyle === "squircle"
                  ? `0 22px 44px rgba(0, 0, 0, 0.62), 0 0 0 2px rgba(255, 255, 255, 0.32)`
                  : state.posterStyle === "glass"
                    ? `0 20px 42px rgba(0, 0, 0, 0.58), 0 0 0 2px rgba(${t.accentRgb}, 0.65)`
                    : state.posterStyle === "flat"
                      ? `0 0 0 2px rgba(${t.accentRgb}, 0.7)`
                      : `0 14px 30px rgba(0, 0, 0, 0.52), 0 0 0 2px rgba(${t.accentRgb}, 0.65)`;

        chunks.push(`
            [data-imberio-bcs-custom="1"] {
                padding-top: 8px !important;
                padding-bottom: 12px !important;
            }
            ${ROUTE} [class*="meta-item-container-"] [class*="poster-container-"] {
                border-radius: ${t.posterRadius}px !important;
                box-shadow: ${posterIdleShadow} !important;
                transition: transform 230ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 230ms ease !important;
            }
            ${
                state.posterHover !== "none"
                    ? `${ROUTE} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                            transform: ${hoverScale} !important;
                            box-shadow: ${posterHoverShadow} !important;
                            z-index: 4 !important;
                       }`
                    : `${ROUTE} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                            box-shadow: ${posterHoverShadow} !important;
                       }`
            }
        `);

        if (state.posterTitles === "hover") {
            chunks.push(`
                ${ROUTE} [class*="meta-item-container-"] [class*="title-bar-container-"] {
                    opacity: 0 !important;
                    transform: translateY(-4px) !important;
                    transition: opacity 180ms ease, transform 180ms ease !important;
                }
                ${ROUTE} [class*="meta-item-container-"]:hover [class*="title-bar-container-"] {
                    opacity: 1 !important;
                    transform: translateY(0) !important;
                }
            `);
        } else if (state.posterTitles === "hidden") {
            chunks.push(`
                ${ROUTE} [class*="meta-item-container-"] [class*="title-bar-container-"] {
                    display: none !important;
                }
            `);
        }

        if (state.progressStyle === "accent") {
            chunks.push(`
                ${ROUTE} [class*="progress-bar-layer-"] [class*="progress-bar-"]:not([class*="background"]) {
                    background: linear-gradient(90deg, ${t.accent}, ${t.accentLight}) !important;
                    box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.72) !important;
                }
            `);
        } else if (state.progressStyle === "crimson") {
            chunks.push(`
                ${ROUTE} [class*="progress-bar-layer-"] {
                    height: 4px !important;
                    border-radius: 2px !important;
                    left: 8px !important;
                    right: 8px !important;
                    bottom: 8px !important;
                }
                ${ROUTE} [class*="progress-bar-layer-"] [class*="progress-bar-"]:not([class*="background"]) {
                    background: #e50914 !important;
                }
            `);
        } else if (state.progressStyle === "thick") {
            chunks.push(`
                ${ROUTE} [class*="progress-bar-layer-"] {
                    height: 7px !important;
                    border-radius: 99px !important;
                }
                ${ROUTE} [class*="progress-bar-layer-"] [class*="progress-bar-"]:not([class*="background"]) {
                    background: linear-gradient(90deg, ${t.accent}, ${t.secondary}) !important;
                }
            `);
        }

        if (state.watchedBadge === "hidden") {
            chunks.push(`
                ${ROUTE} [class*="watched-icon-layer-"] {
                    display: none !important;
                }
            `);
        } else if (state.watchedBadge === "accent") {
            chunks.push(`
                ${ROUTE} [class*="watched-icon-layer-"] {
                    --notice-color: ${t.accent} !important;
                    --notice-foreground-color: ${t.accentFg} !important;
                }
            `);
        }

        // 6. META DETAILS, STREAMS & GLOBAL PAGES
        chunks.push(buildDetailsAndPagesCSS(t, ROUTE));

        return chunks.join("\n");
    }

    // ========================================================================
    // SHADOW DOM SYNC ENGINE (100% Coverage of ALL Plugins & Modals!)
    // ========================================================================
    function buildShadowCSSForHost(host, t) {
        const id = host.id || "";
        const sb = buildScrollbarCSS(t, true);
        const fontRule = state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : "";

        // 1. Continue Watching Spotlight
        if (id === "imberio-cw-spotlight-host") {
            const padX =
                state.contentPadding === "edge"
                    ? "36px"
                    : state.contentPadding === "spacious"
                      ? "72px"
                      : "56px";
            return `
                :host { ${fontRule} }
                .scrim-left {
                    background:
                        linear-gradient(180deg, rgba(${t.bgRgb}, 0.88) 0%, rgba(${t.bgRgb}, 0.5) 14%, rgba(${t.bgRgb}, 0.14) 28%, transparent 42%),
                        radial-gradient(ellipse 88% 82% at 52% 48%, transparent 44%, rgba(${t.bgRgb}, 0.44) 76%, rgba(${t.bgRgb}, 0.84) 100%),
                        radial-gradient(75% 90% at 14% 72%, rgba(${t.bgRgb}, 0.76) 0%, rgba(${t.bgRgb}, 0.36) 52%, transparent 82%) !important;
                }
                .content { padding-left: ${padX} !important; padding-right: ${padX} !important; }
                .btn-primary {
                    background: ${state.playBtnStyle === "white" ? "#ffffff" : t.accent} !important;
                    color: ${state.playBtnStyle === "white" ? "#0c0b11" : t.accentFg} !important;
                    box-shadow: 0 8px 26px rgba(${t.accentRgb}, 0.44) !important;
                    border-radius: ${t.btnRadius} !important;
                }
                .btn-primary:hover { background: ${state.playBtnStyle === "white" ? "#f0f0f5" : t.accentHover} !important; }
                .prog-fill {
                    background: linear-gradient(90deg, ${t.accent}, ${t.accentLight}) !important;
                    box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.65) !important;
                }
                .kicker-pill {
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    border-color: rgba(${t.accentRgb}, 0.48) !important;
                }
                .kicker-dot { background: ${t.accentLight} !important; }
            `;
        }

        // 2. Popup Panels floating header switcher
        if (id === "imberio-rm-header-host") {
            return `
                :host { ${fontRule} }
                .switcher {
                    background: rgba(${t.surfaceRgb}, 0.65) !important;
                    border-color: rgba(255, 255, 255, 0.1) !important;
                    border-radius: ${Math.max(10, t.radius)}px !important;
                    backdrop-filter: blur(${t.blur}px) !important;
                }
                .sw-btn.active {
                    background: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                    box-shadow: 0 4px 16px rgba(${t.accentRgb}, 0.42) !important;
                }
            `;
        }

        // 3. Plugins Modal & Embedded Plugins Page
        if (id === "imberio-plugins-modal-host" || id === "imberio-plugins-embedded-host") {
            return `
                :host { color: ${t.text} !important; ${fontRule} }
                .sheet {
                    background:
                        radial-gradient(620px 210px at 50% 0%, rgba(${t.accentRgb}, 0.24), transparent 72%),
                        ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.26) !important;
                    border-radius: ${Math.max(14, t.radius + 8)}px !important;
                }
                .sw-btn.active,
                .tab.active,
                .btn.primary,
                .toggle.on,
                .sw.on {
                    background: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                    border-color: rgba(${t.accentRgb}, 0.65) !important;
                }
                .btn.primary:hover:not(:disabled) { background: ${t.accentHover} !important; }
                .btn.install {
                    background: rgba(${t.accentRgb}, 0.18) !important;
                    border-color: rgba(${t.accentRgb}, 0.45) !important;
                    color: ${t.accentLight} !important;
                }
                .btn.install:hover:not(:disabled) {
                    background: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                }
                .search:focus { border-color: rgba(${t.accentRgb}, 0.65) !important; }
                .card, .plugin-card, .pcard {
                    background: rgba(${t.surfaceRgb}, 0.56) !important;
                    border-radius: ${t.radius}px !important;
                    border: ${t.borderCss} !important;
                }
                .card:hover, .plugin-card:hover, .pcard:hover {
                    border-color: ${t.borderHoverCss} !important;
                }
                ${sb}
            `;
        }

        // 4. TVTime Calendar — COMPLETE ZERO-PURPLE OVERHAUL + LAYOUT CONTROLS!
        if (id === "tvtc-host" || id === "tvtc-detail-modal-host" || id === "tvtc-status-popover-host") {
            const bannerPad =
                state.tvtcDensity === "compact"
                    ? "12px 18px"
                    : state.tvtcDensity === "cinematic"
                      ? "24px 28px"
                      : "18px 24px";
            const bannerMinH =
                state.tvtcDensity === "compact"
                    ? "104px"
                    : state.tvtcDensity === "cinematic"
                      ? "168px"
                      : "136px";
            const gridMinCol =
                state.tvtcShowsGrid === "dense"
                    ? "142px"
                    : state.tvtcShowsGrid === "large"
                      ? "205px"
                      : "168px";
            const btnSolidCSS =
                state.tvtcBtnStyle === "accent"
                    ? `.btn-solid { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; border-radius: ${t.btnRadius} !important; }
                       .btn-solid:hover { background: ${t.accentHover} !important; border-color: ${t.accentHover} !important; color: ${t.accentFg} !important; }`
                    : state.tvtcBtnStyle === "glass"
                      ? `.btn-solid { background: rgba(${t.accentRgb}, 0.22) !important; border-color: rgba(${t.accentRgb}, 0.52) !important; color: ${t.text} !important; backdrop-filter: blur(12px) !important; border-radius: ${t.btnRadius} !important; }
                         .btn-solid:hover { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; }`
                      : `.btn-solid { border-radius: ${t.btnRadius} !important; }`;

            return `
                :host {
                    ${fontRule}
                    color: ${t.text} !important;
                    --surface: ${t.surface} !important;
                    --surface-shell: rgba(${t.surfaceRgb}, 0.42) !important;
                    --surface-mini: rgba(${t.modalRgb}, 0.82) !important;
                    --surface-2: rgba(${t.surfaceRgb}, 0.5) !important;
                    --surface-hover: rgba(${t.surfaceRgb}, 0.92) !important;
                    --line: rgba(255, 255, 255, 0.08) !important;
                    --line-strong: rgba(255, 255, 255, 0.16) !important;
                    --text: ${t.text} !important;
                    --text-2: rgba(${t.textRgb}, 0.72) !important;
                    --text-3: rgba(${t.textRgb}, 0.48) !important;
                    --accent: ${t.accent} !important;
                    --accent-light: ${t.accentLight} !important;
                    --accent-soft: rgba(${t.accentRgb}, 0.18) !important;
                    --emerald: ${t.secondary} !important;
                    --emerald-soft: rgba(${t.secondaryRgb}, 0.16) !important;
                }
                ${state.fontFamily !== "default" ? `*, button, input, select, textarea { font-family: ${t.font.css} !important; }` : ""}
                .wrap {
                    ${state.navPosition === "bottom" ? "padding-bottom: 108px !important;" : ""}
                    ${state.contentPadding === "edge" ? "padding-left: 22px !important; padding-right: 22px !important;" : state.contentPadding === "spacious" ? "padding-left: 54px !important; padding-right: 54px !important;" : ""}
                }

                /* Tabs & Segmented Pills (By Episode / By Show / Series / Movies / Insights modes) */
                .tab.active::after {
                    background: ${t.accent} !important;
                    box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.65) !important;
                }
                .view-seg-btn.active,
                .seg-btn.active,
                .hi-mode-btn.active {
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    color: ${t.text} !important;
                    box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.5) !important;
                }
                .show-sort option { background: ${t.modalBg} !important; color: ${t.text} !important; }
                ${btnSolidCSS}

                /* Upcoming Episode Banners — eliminate ALL hardcoded #19172C & purple scrims! */
                .ep-banner {
                    background: ${t.surface} !important;
                    border-radius: ${Math.max(10, t.radius + 2)}px !important;
                    border: ${t.borderCss} !important;
                    min-height: ${bannerMinH} !important;
                    padding: ${bannerPad} !important;
                }
                .ep-banner.is-next {
                    min-height: calc(${bannerMinH} + 14px) !important;
                    border-color: rgba(${t.accentRgb}, 0.42) !important;
                }
                .ep-banner:hover,
                .ep-item-wrap:not(.is-open):hover .ep-banner {
                    border-color: rgba(${t.accentRgb}, 0.78) !important;
                    box-shadow: 0 0 0 1px rgba(${t.accentRgb}, 0.3), 0 12px 32px rgba(${t.accentRgb}, 0.18) !important;
                }
                .ep-banner-scrim {
                    background:
                        linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.74) 46%, rgba(${t.bgRgb}, 0.48) 78%, rgba(${t.bgRgb}, 0.86) 100%),
                        linear-gradient(0deg, rgba(${t.bgRgb}, 0.84) 0%, transparent 60%) !important;
                }
                .ep-banner.is-today .ep-banner-date-sub { color: ${t.accentLight} !important; }
                .ep-item-wrap.is-open {
                    background: ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.45) !important;
                    box-shadow: 0 30px 90px rgba(0, 0, 0, 0.72), 0 0 44px rgba(${t.accentRgb}, 0.14) !important;
                }
                .ep-open-backdrop::after,
                .dm-hero-bg::after {
                    background:
                        linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.62) 48%, rgba(${t.bgRgb}, 0.44) 76%, rgba(${t.bgRgb}, 0.86) 100%),
                        linear-gradient(180deg, rgba(${t.bgRgb}, 0.14) 0%, rgba(${t.bgRgb}, 0.68) 68%, ${t.modalBg} 100%) !important;
                }
                .ep-comment-lip {
                    border-color: rgba(${t.accentRgb}, 0.36) !important;
                    background:
                        radial-gradient(ellipse 46% 100% at 50% 100%, rgba(${t.accentRgb}, 0.2), transparent 72%),
                        linear-gradient(180deg, rgba(${t.bgRgb}, 0.96) 0%, rgba(${t.surfaceRgb}, 0.96) 100%) !important;
                }
                .ep-comment-lip::before, .ep-comment-lip::after {
                    background: linear-gradient(90deg, transparent, rgba(${t.accentRgb}, 0.36), transparent) !important;
                }
                .ep-comment-lip:hover {
                    border-color: rgba(${t.accentRgb}, 0.72) !important;
                    background:
                        radial-gradient(ellipse 52% 110% at 50% 100%, rgba(${t.accentRgb}, 0.34), transparent 72%),
                        linear-gradient(180deg, rgba(${t.bgRgb}, 0.96) 0%, rgba(${t.surfaceRgb}, 0.96) 100%) !important;
                }
                .ep-rating-pill, .dm-rating-pill, .show-group-count, .hi-code-chip {
                    background: rgba(${t.accentRgb}, 0.18) !important;
                    border-color: rgba(${t.accentRgb}, 0.38) !important;
                    color: ${t.accentLight} !important;
                }
                .show-group-scrim {
                    background: linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.76) 55%, rgba(${t.bgRgb}, 0.88) 100%) !important;
                }
                .show-group.is-expanded { border-color: rgba(${t.accentRgb}, 0.48) !important; }
                .show-group.is-expanded .show-group-chevron {
                    background: rgba(${t.accentRgb}, 0.26) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
                .circle-btn { background: rgba(${t.bgRgb}, 0.58) !important; }

                /* Stats Hero & Insights — eliminate #19172C & purple gradients! */
                .stats-hero {
                    border-radius: ${Math.max(12, t.radius + 4)}px !important;
                    border: ${t.borderCss} !important;
                    background:
                        radial-gradient(circle at 86% 18%, rgba(${t.accentRgb}, 0.14), transparent 54%),
                        radial-gradient(circle at 14% 86%, rgba(${t.secondaryRgb}, 0.08), transparent 54%),
                        ${t.surface} !important;
                }
                .hero-expand-handle { color: rgba(${t.accentRgb}, 0.65) !important; }
                .hero-expand-bar {
                    background: linear-gradient(90deg, rgba(${t.accentRgb}, 0.28), ${t.accentLight}, rgba(${t.accentRgb}, 0.28)) !important;
                }
                .hero-expand-handle:hover .hero-expand-bar {
                    background: linear-gradient(90deg, rgba(${t.accentRgb}, 0.6), ${t.accentLight}, rgba(${t.accentRgb}, 0.6)) !important;
                    box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.6) !important;
                }
                .hero-expand-handle:hover .hero-expand-chev { color: ${t.accentLight} !important; }
                .hero-insights-body { border-top-color: rgba(${t.accentRgb}, 0.18) !important; }
                .hi-card {
                    background: rgba(${t.modalRgb}, 0.62) !important;
                    border-radius: ${t.radius}px !important;
                    border: ${t.borderCss} !important;
                }
                .hi-prog-fill, .hi-origin-bar {
                    background: linear-gradient(90deg, ${t.accentDark}, ${t.accentLight}) !important;
                }
                .hi-link, .c-ext-link { color: ${t.accentLight} !important; }
                .hi-grave-row:hover {
                    background: rgba(${t.accentRgb}, 0.15) !important;
                    border-color: rgba(${t.accentRgb}, 0.36) !important;
                }
                .hi-resync-btn {
                    background: rgba(${t.accentRgb}, 0.16) !important;
                    border-color: rgba(${t.accentRgb}, 0.36) !important;
                    color: ${t.accentLight} !important;
                }
                .hi-resync-btn:hover { background: rgba(${t.accentRgb}, 0.3) !important; color: #fff !important; }
                .kpi-card, .panel, .clist-card {
                    border-radius: ${Math.max(10, t.radius + 2)}px !important;
                    border: ${t.borderCss} !important;
                }

                /* Lists & Tiers (+ Add button, Arrange Mode, Icon buttons) */
                .clist-add-btn {
                    background: rgba(${t.accentRgb}, 0.22) !important;
                    border-color: rgba(${t.accentRgb}, 0.5) !important;
                    color: ${t.accentLight} !important;
                    border-radius: ${t.btnRadius} !important;
                }
                .clist-add-btn:hover {
                    background: ${t.accent} !important;
                    border-color: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                }
                .clist-poster-wrap { border-radius: ${Math.max(4, Math.min(14, t.posterRadius - 2))}px !important; }
                .icon-sq:hover:not(:disabled) {
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
                .stats-sec-wrap.is-arranging {
                    border-color: rgba(${t.accentRgb}, 0.4) !important;
                    background: rgba(${t.accentRgb}, 0.08) !important;
                }
                .stats-sec-wrap.is-arranging:hover {
                    border-color: rgba(${t.accentRgb}, 0.7) !important;
                    background: rgba(${t.accentRgb}, 0.14) !important;
                }
                .stats-sec-wrap.is-dragging, .stats-sec-wrap.drag-over {
                    border-color: ${t.accentLight} !important;
                    background: rgba(${t.accentRgb}, 0.22) !important;
                }
                .stats-sec-rank {
                    background: rgba(${t.accentRgb}, 0.26) !important;
                    color: ${t.accentLight} !important;
                }
                .stats-sec-label { color: ${t.accentLight} !important; }

                /* My Shows Grid & Cards */
                .shows-grid {
                    grid-template-columns: repeat(auto-fill, minmax(${gridMinCol}, 1fr)) !important;
                }
                .show-card {
                    border-radius: ${Math.max(8, t.posterRadius)}px !important;
                    border: ${t.borderCss} !important;
                    background: ${t.surface} !important;
                }
                .show-card:hover {
                    border-color: rgba(${t.accentRgb}, 0.72) !important;
                    box-shadow: 0 10px 26px rgba(${t.accentRgb}, 0.18) !important;
                }
                .show-prog-fill.is-watching {
                    background: linear-gradient(90deg, ${t.accent}, ${t.accentLight}) !important;
                    box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.55) !important;
                }
                .show-stat-text.is-watching { color: ${t.accentLight} !important; }
                .show-next.today { border-color: rgba(${t.accentRgb}, 0.6) !important; }

                /* Detail Modal, Comments, Replies, Status Popover & Toast */
                .dm-sheet, .toast {
                    background: ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.32) !important;
                    border-radius: ${Math.max(12, t.radius + 4)}px !important;
                }
                .dm-close { background: rgba(${t.bgRgb}, 0.68) !important; }
                .dm-composer, .c-reply-box {
                    background: rgba(${t.surfaceRgb}, 0.78) !important;
                    border-color: rgba(${t.accentRgb}, 0.4) !important;
                }
                .dm-composer-url:focus, .c-reply-input:focus { border-color: rgba(${t.accentRgb}, 0.75) !important; }
                .c-card {
                    background: rgba(${t.surfaceRgb}, 0.62) !important;
                    border-radius: ${t.radius}px !important;
                    border: ${t.borderCss} !important;
                }
                .c-card:hover {
                    background: rgba(${t.surfaceRgb}, 0.88) !important;
                    border-color: rgba(${t.accentRgb}, 0.48) !important;
                }
                .c-avatar, .c-reply-avatar, .c-inline-spoiler {
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    color: ${t.accentLight} !important;
                }
                .c-inline-spoiler { color: transparent !important; }
                .c-inline-spoiler.revealed { background: rgba(${t.accentRgb}, 0.16) !important; color: ${t.text} !important; }
                .c-score, .c-spoiler-btn {
                    background: rgba(${t.accentRgb}, 0.18) !important;
                    border-color: rgba(${t.accentRgb}, 0.44) !important;
                    color: ${t.accentLight} !important;
                }
                .c-quote { background: rgba(${t.accentRgb}, 0.1) !important; border-left-color: ${t.accent} !important; }
                .c-act-btn:hover, .c-act-btn.active {
                    background: rgba(${t.accentRgb}, 0.2) !important;
                    border-color: rgba(${t.accentRgb}, 0.5) !important;
                    color: ${t.text} !important;
                }
                .sp-act:hover:not(:disabled), .sp-act.is-current {
                    background: rgba(${t.accentRgb}, 0.2) !important;
                    border-color: rgba(${t.accentRgb}, 0.5) !important;
                }
                .sp-act.primary {
                    background: ${t.accent} !important;
                    border-color: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                }
                .clist-strip::-webkit-scrollbar-thumb,
                .comments-grid::-webkit-scrollbar-thumb,
                .dm-body::-webkit-scrollbar-thumb,
                .hi-grave-list::-webkit-scrollbar-thumb {
                    background: rgba(${t.accentRgb}, 0.32) !important;
                }
                .clist-strip::-webkit-scrollbar-thumb:hover,
                .hi-grave-list::-webkit-scrollbar-thumb:hover,
                .c-body-scroll::-webkit-scrollbar-thumb:hover {
                    background: rgba(${t.accentRgb}, 0.65) !important;
                }
                ${sb}
            `;
        }

        // 5. Notifications Bell Popover
        if (id === "imberio-notif-popover-host") {
            return `
                :host { ${fontRule} }
                .panel {
                    background: ${t.modalBg} !important;
                    color: ${t.text} !important;
                    border-color: rgba(${t.accentRgb}, 0.24) !important;
                    border-radius: ${Math.max(12, t.radius + 2)}px !important;
                }
                .hd {
                    background: radial-gradient(120% 100% at 15% 0%, rgba(${t.accentRgb}, 0.26) 0%, transparent 72%) !important;
                }
                .unread-pill {
                    background: rgba(${t.accentRgb}, 0.28) !important;
                    color: ${t.accentLight} !important;
                }
                .read-all, .cta { color: ${t.accentLight} !important; }
                .tab.active::after { background: ${t.accent} !important; }
                .udot.purple { background: ${t.accent} !important; }
                ${sb}
            `;
        }

        // 6. App Update Drawer & Plugin Update Drawer
        if (id === "imberio-update-drawer-host" || id === "imberio-plugin-upd-drawer-host") {
            return `
                :host { ${fontRule} color: ${t.text} !important; }
                .drawer {
                    background:
                        radial-gradient(360px 140px at 18% 0%, rgba(${t.accentRgb}, 0.24), transparent 70%),
                        ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.28) !important;
                    border-radius: ${Math.max(12, t.radius + 4)}px !important;
                }
                .badge {
                    background: rgba(${t.accentRgb}, 0.2) !important;
                    border-color: rgba(${t.accentRgb}, 0.45) !important;
                    color: ${t.accentLight} !important;
                }
                .ver-pill {
                    background: rgba(${t.accentRgb}, 0.26) !important;
                    color: ${t.accentLight} !important;
                }
                .btn:not(.ghost):not(.secondary), .cta-btn {
                    background: ${t.accent} !important;
                    color: ${t.accentFg} !important;
                }
                ${sb}
            `;
        }

        // 7. Future-proof generic Shadow DOM sync
        return `
            :host {
                --background-color-primary: ${t.bg};
                --background-color-secondary: ${t.bg2};
                --modal-background-color: ${t.modalBg};
                --surface-background-color: rgba(${t.surfaceRgb}, 0.56);
                --accent-background-color: ${t.accent};
                --accent-color: ${t.accent};
                --primary-accent-color: ${t.accent};
                --foreground-color-primary: ${t.text};
                --foreground-color-secondary: ${t.muted};
                --border-radius: ${t.radius}px;
                ${fontRule}
            }
            ${sb}
        `;
    }

    function syncAllShadowRoots() {
        if (!alive) return;
        const shouldTheme = !isCompletelyDefault() && state.syncPlugins;
        const t = shouldTheme ? computeTokens() : null;

        const hosts = [];
        const knownIds = [
            "imberio-cw-spotlight-host",
            "imberio-rm-header-host",
            "imberio-plugins-modal-host",
            "imberio-plugins-embedded-host",
            "tvtc-host",
            "tvtc-detail-modal-host",
            "tvtc-status-popover-host",
            "imberio-notif-popover-host",
            "imberio-update-drawer-host",
            "imberio-plugin-upd-drawer-host",
        ];
        const seen = new Set();
        for (const kid of knownIds) {
            const el = document.getElementById(kid);
            if (el && el.shadowRoot) {
                hosts.push(el);
                seen.add(el);
            }
        }
        document.querySelectorAll("body > *, .route-content > *").forEach((el) => {
            if (!el || el.id === DRAWER_HOST_ID || seen.has(el) || !el.shadowRoot) return;
            hosts.push(el);
            seen.add(el);
        });

        for (const host of hosts) {
            const shadow = host.shadowRoot;
            if (!shadow) continue;
            const existing = shadow.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
            if (!shouldTheme) {
                if (existing) existing.remove();
                continue;
            }
            const css = buildShadowCSSForHost(host, t);
            if (existing) {
                if (existing.textContent !== css) existing.textContent = css;
            } else {
                const st = document.createElement("style");
                st.setAttribute(SHADOW_STYLE_ATTR, "1");
                st.textContent = css;
                shadow.appendChild(st);
            }
            if (!observedShadows.has(shadow)) {
                observedShadows.add(shadow);
                const so = new MutationObserver(() => {
                    if (!alive) return;
                    if (state.syncPlugins && !isCompletelyDefault() && !shadow.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`)) {
                        scheduleSync();
                    }
                });
                so.observe(shadow, { childList: true });
            }
        }
    }

    function applyLiveTheme() {
        syncRouteFlags();
        syncFontLink();

        const existing = document.getElementById(LIVE_STYLE_ID);
        if (isCompletelyDefault()) {
            if (existing) existing.remove();
            syncAllShadowRoots();
            return;
        }

        const style = existing || document.createElement("style");
        style.id = LIVE_STYLE_ID;
        if (!existing) (document.head || document.documentElement).appendChild(style);

        const t = computeTokens();
        const colorCSS =
            isColorCustomized() || state.fontFamily !== "default" || Number(state.uiScale) !== 100
                ? buildColorAndTokenCSS(t)
                : "";
        const scrollbarCSS = buildScrollbarCSS(t, false);
        const layoutCSS = buildLayoutCSS(t);

        style.textContent = `${colorCSS}\n${scrollbarCSS}\n${layoutCSS}`;
        syncAllShadowRoots();
    }

    function flashStatus(msg) {
        statusFlash = msg;
        if (statusTimer) clearTimeout(statusTimer);
        renderDrawer();
        statusTimer = setTimeout(() => {
            statusFlash = "";
            if (drawerOpen) renderDrawer();
        }, 2200);
    }

    function injectNavStyles() {
        if (document.getElementById(BTN_STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = BTN_STYLE_ID;
        st.textContent = `
            #${BTN_WRAP_ID} {
                position: relative;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
                margin-right: 2px;
            }
            .imberio-ts-btn {
                width: 34px;
                height: 34px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                background: transparent;
                color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                outline: none;
                transition: background-color 150ms ease, transform 120ms ease;
            }
            .imberio-ts-btn svg {
                opacity: 0.42;
                transition: opacity 150ms ease;
            }
            .imberio-ts-btn:hover,
            .imberio-ts-btn.open {
                background: rgba(255, 255, 255, 0.08);
            }
            .imberio-ts-btn:hover svg,
            .imberio-ts-btn.open svg {
                opacity: 0.92;
            }
            .imberio-ts-btn:active {
                transform: scale(0.94);
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function isElementVisible(el) {
        if (!el || !el.isConnected) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 16) return false;
        let cur = el;
        while (cur && cur !== document.documentElement) {
            const cs = window.getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.01) {
                return false;
            }
            cur = cur.parentElement;
        }
        return true;
    }

    function findVisibleNavbarAnchor() {
        const navbars = Array.from(document.querySelectorAll('[class*="horizontal-nav-bar"]'));
        for (let i = navbars.length - 1; i >= 0; i--) {
            const nav = navbars[i];
            if (!isElementVisible(nav)) continue;
            const btns =
                nav.querySelector('[class*="buttons-container"]') ||
                nav.querySelector('[class*="menu-button-container"]')?.parentElement;
            if (btns && isElementVisible(btns)) return btns;
            return nav;
        }
        return null;
    }

    function mountNavButton() {
        if (!alive) return;
        injectNavStyles();
        const anchor = findVisibleNavbarAnchor();
        if (!anchor) return;

        let wrap = document.getElementById(BTN_WRAP_ID);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.id = BTN_WRAP_ID;
            wrap.innerHTML = `<button type="button" class="imberio-ts-btn" id="imberio-ts-btn" title="Theme Studio (Alt+Shift+T)" aria-label="Theme Studio">${ICON_PALETTE}</button>`;
            wrap.querySelector("#imberio-ts-btn")?.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleDrawer();
            });
        }

        if (wrap.parentElement !== anchor) {
            const bell = anchor.querySelector("#imberio-notif-bell-wrap");
            if (bell) anchor.insertBefore(wrap, bell);
            else anchor.insertBefore(wrap, anchor.firstChild);
        }
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.toggle("open", drawerOpen);
    }

    function scheduleSync() {
        if (!alive || syncRaf !== null) return;
        syncRaf = requestAnimationFrame(() => {
            syncRaf = null;
            if (!alive) return;
            const anchor = findVisibleNavbarAnchor();
            const wrap = document.getElementById(BTN_WRAP_ID);
            if (anchor && (!wrap || wrap.parentElement !== anchor)) {
                mountNavButton();
            }
            if (state.syncPlugins && !isCompletelyDefault()) {
                syncAllShadowRoots();
            }
        });
    }

    function closeDrawer() {
        if (!drawerOpen) return;
        drawerOpen = false;
        drawerMinimized = false;
        document.getElementById(DRAWER_HOST_ID)?.remove();
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.remove("open");
    }

    function toggleDrawer() {
        if (drawerOpen) {
            if (drawerMinimized) {
                drawerMinimized = false;
                renderDrawer();
            } else {
                closeDrawer();
            }
        } else {
            drawerOpen = true;
            drawerMinimized = false;
            renderDrawer();
            const btn = document.getElementById("imberio-ts-btn");
            if (btn) btn.classList.add("open");
        }
    }

    function applyColorPreset(preset) {
        state = {
            ...state,
            presetId: preset.id,
            bg: preset.bg,
            bg2: preset.bg2,
            surface: preset.surface,
            modalBg: preset.modalBg,
            accent: preset.accent,
            secondary: preset.secondary,
            notice: preset.notice,
            text: preset.text,
            muted: preset.muted,
            radius: preset.radius,
            blur: preset.blur,
            surfaceOpacity: preset.surfaceOpacity,
            ambientGlow: preset.ambientGlow,
            glowIntensity: preset.glowIntensity,
        };
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function applyLayoutPreset(lp) {
        if (lp.id === "custom") {
            state = { ...state, layoutId: "custom" };
            activeTab = "layout";
            saveState();
            applyLiveTheme();
            renderDrawer();
            return;
        }
        let next = { ...state, ...lp.layout };
        if (pairColorsOnLayout && lp.pairColorPreset) {
            const cp = COLOR_PRESETS.find((p) => p.id === lp.pairColorPreset);
            if (cp) {
                next = {
                    ...next,
                    presetId: cp.id,
                    bg: cp.bg,
                    bg2: cp.bg2,
                    surface: cp.surface,
                    modalBg: cp.modalBg,
                    accent: cp.accent,
                    secondary: cp.secondary,
                    notice: cp.notice,
                    text: cp.text,
                    muted: cp.muted,
                    radius: cp.radius,
                    blur: cp.blur,
                    surfaceOpacity: cp.surfaceOpacity,
                    ambientGlow: cp.ambientGlow,
                    glowIntensity: cp.glowIntensity,
                };
            }
        }
        state = next;
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function updateField(field, value, markCustomLayout = false) {
        const next = { ...state, [field]: value };
        if (markCustomLayout) next.layoutId = "custom";
        if (["bg", "bg2", "surface", "modalBg", "accent", "secondary", "notice", "text", "muted"].includes(field)) {
            next.presetId = "custom";
        }
        state = next;
        saveState();
        applyLiveTheme();
    }

    function renderLayoutWireframe(id) {
        if (id === "netflix") {
            return `<div class="wf wf-netflix"><div class="wf-top"><span class="wf-dot"></span><span class="wf-bar"></span><span class="wf-bar sm"></span></div><div class="wf-hero"></div><div class="wf-row"><span class="wf-card"></span><span class="wf-card"></span><span class="wf-card"></span><span class="wf-card"></span></div></div>`;
        }
        if (id === "appletv") {
            return `<div class="wf wf-apple"><div class="wf-hero"></div><div class="wf-row"><span class="wf-card sq"></span><span class="wf-card sq"></span><span class="wf-card sq"></span></div><div class="wf-dock"><span></span><span class="on"></span><span></span><span></span></div></div>`;
        }
        if (id === "glass") {
            return `<div class="wf wf-glass"><div class="wf-edge"></div><div class="wf-top"><span class="wf-pill-s"></span></div><div class="wf-row"><span class="wf-card sq"></span><span class="wf-card sq"></span><span class="wf-card sq"></span></div></div>`;
        }
        if (id === "oled") {
            return `<div class="wf wf-oled"><div class="wf-edge"></div><div class="wf-row big"><span class="wf-card"></span><span class="wf-card"></span><span class="wf-card"></span><span class="wf-card"></span></div></div>`;
        }
        if (id === "custom") {
            return `<div class="wf wf-custom"><div class="wf-grid"><span></span><span></span><span></span><span></span></div></div>`;
        }
        return `<div class="wf wf-classic"><div class="wf-side"><span class="on"></span><span></span><span></span></div><div class="wf-main"><div class="wf-top"><span class="wf-bar"></span></div><div class="wf-row"><span class="wf-card"></span><span class="wf-card"></span><span class="wf-card"></span></div></div></div>`;
    }

    function segGroup(field, options, markCustomLayout = false) {
        const cur = state[field];
        return `<div class="seg" data-seg-field="${field}" data-seg-layout="${markCustomLayout ? "1" : "0"}">
            ${options
                .map(
                    (o) =>
                        `<button type="button" class="seg-btn ${cur === o.id ? "active" : ""}" data-seg-val="${escapeHtml(o.id)}">${escapeHtml(o.label)}</button>`
                )
                .join("")}
        </div>`;
    }

    function renderDrawer() {
        if (!drawerOpen) return;
        let host = document.getElementById(DRAWER_HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = DRAWER_HOST_ID;
            document.body.appendChild(host);
        }
        const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
        const prevScroll = shadow.querySelector(".body")?.scrollTop || 0;

        const accentRgb = hexToRgb(state.accent);
        const accentFg = getContrastFg(state.accent);

        if (drawerMinimized) {
            shadow.innerHTML = `
                <style>
                    :host { all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483006; font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif; }
                    .peek {
                        display: inline-flex; align-items: center; gap: 10px;
                        padding: 10px 16px; border-radius: 999px;
                        background: rgba(16, 14, 30, 0.92);
                        backdrop-filter: blur(18px);
                        border: 1px solid rgba(${accentRgb}, 0.45);
                        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.65);
                        color: #fff; font-size: 13px; font-weight: 700; cursor: pointer;
                    }
                    .dot { width: 10px; height: 10px; border-radius: 50%; background: ${escapeHtml(state.accent)}; box-shadow: 0 0 10px rgba(${accentRgb}, 0.8); }
                </style>
                <button type="button" class="peek" id="ts-restore"><span class="dot"></span>Theme Studio · Expand</button>
            `;
            shadow.getElementById("ts-restore")?.addEventListener("click", () => {
                drawerMinimized = false;
                renderDrawer();
            });
            return;
        }

        const layoutsHtml = LAYOUT_PRESETS.map((lp) => {
            const active = state.layoutId === lp.id;
            return `
                <button type="button" class="lcard ${active ? "active" : ""}" data-layout-preset="${lp.id}">
                    ${renderLayoutWireframe(lp.id)}
                    <div class="linfo">
                        <div class="lhead">
                            <span class="lname">${escapeHtml(lp.name)}</span>
                            <span class="lbadge">${escapeHtml(lp.badge)}</span>
                        </div>
                        <div class="ldesc">${escapeHtml(lp.desc)}</div>
                    </div>
                </button>
            `;
        }).join("");

        const colorPresetsHtml = COLOR_PRESETS.map((p) => {
            const active = state.presetId === p.id;
            return `
                <button type="button" class="pcard ${active ? "active" : ""}" data-color-preset="${p.id}">
                    <div class="swatches">
                        <span class="sw" style="background:${p.bg}"></span>
                        <span class="sw" style="background:${p.bg2}"></span>
                        <span class="sw" style="background:${p.accent}"></span>
                        <span class="sw" style="background:${p.secondary}"></span>
                    </div>
                    <div class="pname">${escapeHtml(p.name)}</div>
                    <div class="ptag">${escapeHtml(p.tag)}</div>
                </button>
            `;
        }).join("");

        const savedHtml = savedThemes.length
            ? `<div class="sec-label">Saved Setups</div>
               <div class="saved-list">
                ${savedThemes
                    .map(
                        (s, idx) => `
                        <div class="saved-row">
                            <button type="button" class="saved-apply" data-apply-saved="${idx}">
                                <span class="sdot" style="background:${escapeHtml(s.accent || "#7b5bf5")}"></span>
                                <span class="sname">${escapeHtml(s.name)}</span>
                                <span class="stag">${escapeHtml(s.layoutId || "custom")}</span>
                            </button>
                            <button type="button" class="saved-del" data-del-saved="${idx}" title="Delete">×</button>
                        </div>`
                    )
                    .join("")}
               </div>`
            : "";

        const colorInputs = [
            ["bg", "Background Primary"],
            ["bg2", "Background Gradient"],
            ["surface", "Cards & Surfaces"],
            ["modalBg", "Modals & Panels"],
            ["accent", "Primary Accent"],
            ["secondary", "Action & Toggles"],
            ["notice", "Watched / Notice"],
            ["text", "Primary Text"],
            ["muted", "Muted Text"],
        ];

        shadow.innerHTML = `
            <style>
                :host {
                    all: initial;
                    position: fixed;
                    inset: 0;
                    z-index: 2147483006;
                    pointer-events: none;
                    font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                    -webkit-font-smoothing: antialiased;
                }
                *, *::before, *::after { box-sizing: border-box; }
                @keyframes slideIn {
                    from { opacity: 0; transform: translateX(18px) scale(0.985); }
                    to { opacity: 1; transform: translateX(0) scale(1); }
                }
                .drawer {
                    position: fixed;
                    top: calc(var(--safe-area-inset-top, 32px) + 12px);
                    right: 16px;
                    bottom: 16px;
                    width: 416px;
                    max-width: calc(100vw - 24px);
                    border-radius: 20px;
                    background:
                        radial-gradient(360px 150px at 14% 0%, rgba(${accentRgb}, 0.24), transparent 72%),
                        rgba(14, 12, 26, 0.96);
                    backdrop-filter: blur(22px) saturate(1.4);
                    border: 1px solid rgba(255, 255, 255, 0.11);
                    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.74), 0 0 0 1px rgba(${accentRgb}, 0.14);
                    color: #f4f3ff;
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    pointer-events: auto;
                    animation: slideIn 170ms cubic-bezier(0.16, 1, 0.3, 1);
                }
                .hd {
                    padding: 15px 16px 11px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                }
                .hd-left { display: flex; align-items: center; gap: 10px; }
                .logo {
                    width: 34px; height: 34px; border-radius: 11px;
                    background: rgba(${accentRgb}, 0.2);
                    border: 1px solid rgba(${accentRgb}, 0.44);
                    color: ${escapeHtml(state.accent)};
                    display: flex; align-items: center; justify-content: center;
                }
                .title { font-size: 15px; font-weight: 700; color: #fff; line-height: 1.2; }
                .sub { font-size: 11px; color: rgba(255, 255, 255, 0.48); margin-top: 2px; }
                .hd-btns { display: flex; align-items: center; gap: 6px; }
                .icon-btn {
                    width: 28px; height: 28px; border-radius: 50%;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                    color: rgba(255, 255, 255, 0.72);
                    display: inline-flex; align-items: center; justify-content: center;
                    cursor: pointer; transition: background 0.14s, color 0.14s;
                }
                .icon-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
                .tabs {
                    display: grid;
                    grid-template-columns: repeat(5, 1fr);
                    gap: 3px;
                    margin: 0 14px 10px;
                    padding: 4px;
                    border-radius: 12px;
                    background: rgba(255, 255, 255, 0.045);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                }
                .tab {
                    border: 0; border-radius: 8px; padding: 7px 4px;
                    background: transparent; color: rgba(255, 255, 255, 0.56);
                    font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
                    transition: background 0.15s, color 0.15s;
                }
                .tab:hover { color: rgba(255, 255, 255, 0.9); }
                .tab.active {
                    background: ${escapeHtml(state.accent)};
                    color: ${accentFg};
                    box-shadow: 0 4px 14px rgba(${accentRgb}, 0.36);
                }
                .body {
                    flex: 1 1 auto;
                    overflow-y: auto;
                    padding: 2px 14px 16px;
                    scrollbar-width: auto;
                    scrollbar-color: auto;
                }
                .body::-webkit-scrollbar { width: 5px; }
                .body::-webkit-scrollbar-button { display: none; }
                .body::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); border-radius: 99px; }
                .sec-label {
                    font-size: 10.5px; font-weight: 700; letter-spacing: 0.07em;
                    text-transform: uppercase; color: rgba(255, 255, 255, 0.42);
                    margin: 14px 2px 7px;
                }
                .sec-label:first-child { margin-top: 4px; }

                /* Layout cards */
                .lgrid { display: flex; flex-direction: column; gap: 7px; }
                .lcard {
                    display: flex; align-items: center; gap: 11px;
                    padding: 9px 10px; border-radius: 13px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.075);
                    text-align: left; color: inherit; font: inherit; cursor: pointer;
                    transition: border-color 0.15s, background 0.15s;
                }
                .lcard:hover { background: rgba(255, 255, 255, 0.068); border-color: rgba(255, 255, 255, 0.18); }
                .lcard.active { background: rgba(${accentRgb}, 0.15); border-color: rgba(${accentRgb}, 0.72); }
                .wf {
                    width: 66px; height: 44px; flex: 0 0 66px; border-radius: 7px;
                    background: #0a0914; border: 1px solid rgba(255, 255, 255, 0.12);
                    padding: 4px; position: relative; overflow: hidden;
                    display: flex; flex-direction: column; gap: 3px;
                }
                .wf-classic { flex-direction: row; gap: 4px; }
                .wf-side { width: 10px; display: flex; flex-direction: column; gap: 3px; padding-top: 2px; align-items: center; }
                .wf-side span { width: 6px; height: 4px; border-radius: 2px; background: rgba(255,255,255,0.22); }
                .wf-side span.on { background: ${escapeHtml(state.accent)}; }
                .wf-main { flex: 1; display: flex; flex-direction: column; gap: 3px; }
                .wf-top { display: flex; align-items: center; gap: 3px; height: 6px; }
                .wf-dot { width: 5px; height: 5px; border-radius: 50%; background: #e50914; }
                .wf-bar { width: 18px; height: 3px; border-radius: 99px; background: rgba(255,255,255,0.34); }
                .wf-bar.sm { width: 11px; opacity: 0.55; }
                .wf-pill-s { width: 22px; height: 4px; border-radius: 99px; background: rgba(255,255,255,0.26); margin: 0 auto; }
                .wf-hero { height: 14px; border-radius: 3px; background: linear-gradient(120deg, rgba(${accentRgb}, 0.45), rgba(255,255,255,0.08)); }
                .wf-row { display: flex; gap: 3px; flex: 1; align-items: flex-end; }
                .wf-row.big { align-items: stretch; padding-left: 4px; }
                .wf-card { flex: 1; height: 12px; border-radius: 2px; background: rgba(255,255,255,0.18); }
                .wf-row.big .wf-card { height: auto; }
                .wf-card.sq { border-radius: 5px; }
                .wf-dock {
                    position: absolute; left: 50%; bottom: 3px; transform: translateX(-50%);
                    display: flex; gap: 3px; padding: 2px 5px; border-radius: 99px;
                    background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.22);
                }
                .wf-dock span { width: 5px; height: 3px; border-radius: 99px; background: rgba(255,255,255,0.5); }
                .wf-dock span.on { background: ${escapeHtml(state.accent)}; width: 8px; }
                .wf-edge {
                    position: absolute; left: 2px; top: 50%; transform: translateY(-50%);
                    width: 2px; height: 18px; border-radius: 99px; background: ${escapeHtml(state.accent)};
                }
                .wf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; width: 100%; height: 100%; }
                .wf-grid span { border-radius: 3px; background: rgba(${accentRgb}, 0.34); }
                .linfo { flex: 1; min-width: 0; }
                .lhead { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
                .lname { font-size: 12.5px; font-weight: 700; color: #fff; }
                .lbadge {
                    font-size: 9.5px; font-weight: 700; padding: 2px 6px; border-radius: 99px;
                    background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.68);
                }
                .lcard.active .lbadge { background: rgba(${accentRgb}, 0.3); color: #fff; }
                .ldesc { font-size: 11px; color: rgba(255, 255, 255, 0.54); line-height: 1.35; margin-top: 2px; }

                /* Color preset grid */
                .pgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
                .pcard {
                    padding: 9px 10px; border-radius: 12px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.075);
                    text-align: left; color: inherit; font: inherit; cursor: pointer;
                    transition: border-color 0.15s, background 0.15s;
                }
                .pcard:hover { background: rgba(255, 255, 255, 0.07); border-color: rgba(255, 255, 255, 0.18); }
                .pcard.active { background: rgba(${accentRgb}, 0.16); border-color: rgba(${accentRgb}, 0.72); }
                .swatches { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
                .sw { width: 15px; height: 15px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.22); }
                .pname { font-size: 12px; font-weight: 700; color: #fff; }
                .ptag { font-size: 10.5px; color: rgba(255, 255, 255, 0.46); margin-top: 1px; }

                /* Segmented controls */
                .ctrl-block { margin-bottom: 10px; }
                .ctrl-lbl { font-size: 11.5px; font-weight: 600; color: rgba(255, 255, 255, 0.8); margin: 0 0 5px 2px; display: flex; justify-content: space-between; }
                .seg {
                    display: flex; flex-wrap: wrap; gap: 4px;
                    padding: 3px; border-radius: 10px;
                    background: rgba(255, 255, 255, 0.04);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                }
                .seg-btn {
                    flex: 1 1 auto; min-width: 56px;
                    border: 0; border-radius: 7px; padding: 6px 8px;
                    background: transparent; color: rgba(255, 255, 255, 0.62);
                    font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
                    transition: background 0.14s, color 0.14s; white-space: nowrap;
                }
                .seg-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.06); }
                .seg-btn.active { background: ${escapeHtml(state.accent)}; color: ${accentFg}; }

                /* Color rows & sliders */
                .cgrid { display: flex; flex-direction: column; gap: 6px; }
                .crow {
                    display: flex; align-items: center; justify-content: space-between; gap: 10px;
                    padding: 7px 10px; border-radius: 11px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                }
                .clabel { font-size: 12px; font-weight: 600; color: rgba(255, 255, 255, 0.86); }
                .cright { display: flex; align-items: center; gap: 8px; }
                .chex {
                    font-family: ui-monospace, Consolas, monospace; font-size: 11px;
                    color: rgba(255, 255, 255, 0.55); text-transform: uppercase; width: 58px; text-align: right;
                }
                .cpick {
                    width: 28px; height: 24px; padding: 0; border-radius: 7px;
                    border: 1px solid rgba(255, 255, 255, 0.22); background: transparent; cursor: pointer;
                }
                .cpick::-webkit-color-swatch-wrapper { padding: 2px; }
                .cpick::-webkit-color-swatch { border: 0; border-radius: 4px; }
                .slider-row {
                    padding: 8px 10px; border-radius: 11px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    margin-bottom: 6px;
                }
                .slider-top { display: flex; justify-content: space-between; font-size: 11.5px; font-weight: 600; margin-bottom: 5px; }
                .slider-val { color: ${escapeHtml(state.accent)}; font-family: ui-monospace, Consolas, monospace; }
                input[type="range"] { width: 100%; accent-color: ${escapeHtml(state.accent)}; cursor: pointer; }

                /* Toggle switch */
                .toggle-row {
                    display: flex; align-items: center; justify-content: space-between; gap: 10px;
                    padding: 8px 10px; border-radius: 11px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    margin-bottom: 6px;
                }
                .toggle-info { min-width: 0; }
                .toggle-sub { font-size: 10.5px; color: rgba(255, 255, 255, 0.46); margin-top: 2px; }
                .switch {
                    position: relative; width: 38px; height: 22px; flex: 0 0 auto;
                    border-radius: 99px; border: 0; background: rgba(255, 255, 255, 0.16);
                    cursor: pointer; transition: background 0.16s;
                }
                .switch::after {
                    content: ""; position: absolute; top: 3px; left: 3px;
                    width: 16px; height: 16px; border-radius: 50%; background: #fff;
                    transition: transform 0.16s;
                }
                .switch.on { background: ${escapeHtml(state.accent)}; }
                .switch.on::after { transform: translateX(16px); }

                /* Saved list */
                .saved-list { display: flex; flex-direction: column; gap: 6px; }
                .saved-row { display: flex; align-items: center; gap: 6px; }
                .saved-apply {
                    flex: 1; display: flex; align-items: center; gap: 8px;
                    padding: 8px 10px; border-radius: 10px;
                    background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.08);
                    color: #fff; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; text-align: left;
                }
                .saved-apply:hover { background: rgba(255, 255, 255, 0.09); }
                .sdot { width: 10px; height: 10px; border-radius: 50%; flex: 0 0 auto; }
                .sname { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .stag {
                    font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: 99px;
                    background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.6); text-transform: capitalize;
                }
                .saved-del {
                    width: 30px; height: 32px; border-radius: 9px;
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(255, 255, 255, 0.04); color: rgba(255, 255, 255, 0.56);
                    font-size: 16px; cursor: pointer;
                }
                .saved-del:hover { background: rgba(239, 68, 68, 0.22); color: #fca5a5; }
                .save-row { display: flex; gap: 6px; margin-top: 8px; }
                .save-in {
                    flex: 1; height: 34px; padding: 0 10px; border-radius: 9px;
                    border: 1px solid rgba(255, 255, 255, 0.12);
                    background: rgba(255, 255, 255, 0.05); color: #fff; font: inherit; font-size: 12px; outline: none;
                }
                .save-in:focus { border-color: ${escapeHtml(state.accent)}; }

                /* Footer */
                .ft {
                    padding: 10px 14px 12px;
                    border-top: 1px solid rgba(255, 255, 255, 0.07);
                    display: flex; flex-direction: column; gap: 7px;
                    background: rgba(0, 0, 0, 0.2);
                }
                .ft-row { display: flex; gap: 6px; }
                .btn {
                    flex: 1; height: 32px; border-radius: 9px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.06); color: #f4f3ff;
                    font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
                    transition: background 0.14s, border-color 0.14s;
                }
                .btn:hover { background: rgba(255, 255, 255, 0.12); border-color: rgba(255, 255, 255, 0.2); }
                .btn.primary { background: ${escapeHtml(state.accent)}; border-color: transparent; color: ${accentFg}; }
                .btn.danger:hover { background: rgba(239, 68, 68, 0.22); border-color: rgba(239, 68, 68, 0.45); color: #fecaca; }
                .flash { font-size: 11px; font-weight: 600; color: #6ee7b7; text-align: center; }
            </style>
            <div class="drawer" id="ts-drawer">
                <div class="hd">
                    <div class="hd-left">
                        <div class="logo">${ICON_PALETTE}</div>
                        <div>
                            <div class="title">Theme Studio</div>
                            <div class="sub">v3.1 · Every Screen, Layout & Plugin</div>
                        </div>
                    </div>
                    <div class="hd-btns">
                        <button type="button" class="icon-btn" id="ts-min" title="Minimize to Peek">${ICON_MINIMIZE}</button>
                        <button type="button" class="icon-btn" id="ts-close" title="Close (Esc)">${ICON_CLOSE}</button>
                    </div>
                </div>
                <div class="tabs">
                    <button type="button" class="tab ${activeTab === "themes" ? "active" : ""}" data-tab="themes">Themes</button>
                    <button type="button" class="tab ${activeTab === "layout" ? "active" : ""}" data-tab="layout">Layout</button>
                    <button type="button" class="tab ${activeTab === "pages" ? "active" : ""}" data-tab="pages">Pages</button>
                    <button type="button" class="tab ${activeTab === "colors" ? "active" : ""}" data-tab="colors">Colors</button>
                    <button type="button" class="tab ${activeTab === "polish" ? "active" : ""}" data-tab="polish">Polish</button>
                </div>
                <div class="body">
                    ${
                        activeTab === "themes"
                            ? `
                            <div class="sec-label">Full-App Layout Themes</div>
                            <div class="toggle-row">
                                <div class="toggle-info">
                                    <div class="clabel">Pair Signature Colors</div>
                                    <div class="toggle-sub">Match palette automatically when picking a layout</div>
                                </div>
                                <button type="button" class="switch ${pairColorsOnLayout ? "on" : ""}" id="ts-pair-colors"></button>
                            </div>
                            <div class="lgrid">${layoutsHtml}</div>
                            <div class="sec-label">Curated Color Palettes</div>
                            <div class="pgrid">${colorPresetsHtml}</div>
                            ${savedHtml}
                            <div class="save-row">
                                <input type="text" class="save-in" id="ts-save-name" placeholder="Name your current setup..." maxlength="36" />
                                <button type="button" class="btn primary" id="ts-save-btn" style="flex:0 0 72px;">Save</button>
                            </div>
                        `
                            : activeTab === "layout"
                              ? `
                            <div class="sec-label">Navigation & Header</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Navigation Bar Position</span></div>
                                ${segGroup("navPosition", [
                                    { id: "left", label: "Left Rail" },
                                    { id: "top", label: "Top Bar" },
                                    { id: "bottom", label: "Glass Dock" },
                                    { id: "autohide", label: "Auto-Hide" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Nav Item Labels</span></div>
                                ${segGroup("navLabels", [
                                    { id: "auto", label: "Auto" },
                                    { id: "show", label: "Icons + Text" },
                                    { id: "icons", label: "Icons Only" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Top Header Finish</span></div>
                                ${segGroup("topBarStyle", [
                                    { id: "seamless", label: "Seamless" },
                                    { id: "glass", label: "Glass" },
                                    { id: "cinema", label: "Cinema" },
                                    { id: "compact", label: "Compact" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Search Bar Shape</span></div>
                                ${segGroup("searchStyle", [
                                    { id: "default", label: "Full Pill" },
                                    { id: "expand", label: "Compact Expand" },
                                    { id: "minimal", label: "Minimal" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Row Margins</span></div>
                                ${segGroup("contentPadding", [
                                    { id: "edge", label: "Edge" },
                                    { id: "balanced", label: "Balanced" },
                                    { id: "spacious", label: "Spacious" },
                                ], true)}
                            </div>

                            <div class="sec-label">Posters & Continue Watching</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Poster Card Style</span></div>
                                ${segGroup("posterStyle", [
                                    { id: "default", label: "Classic" },
                                    { id: "netflix", label: "Netflix" },
                                    { id: "squircle", label: "Apple" },
                                    { id: "glass", label: "Glass" },
                                    { id: "flat", label: "Flat" },
                                ], true)}
                            </div>
                            <div class="slider-row">
                                <div class="slider-top"><span>Poster Corner Radius</span><span class="slider-val" id="ts-prad-val">${state.posterRadius}px</span></div>
                                <input type="range" min="0" max="24" value="${state.posterRadius}" id="ts-prad" />
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Poster Hover Animation</span></div>
                                ${segGroup("posterHover", [
                                    { id: "none", label: "Off" },
                                    { id: "subtle", label: "Subtle Lift" },
                                    { id: "bold", label: "Bold Zoom" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Poster Titles</span></div>
                                ${segGroup("posterTitles", [
                                    { id: "always", label: "Always" },
                                    { id: "hover", label: "On Hover" },
                                    { id: "hidden", label: "Hidden" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Progress Bar Style</span></div>
                                ${segGroup("progressStyle", [
                                    { id: "default", label: "Classic" },
                                    { id: "accent", label: "Accent Glow" },
                                    { id: "crimson", label: "Netflix Red" },
                                    { id: "thick", label: "Gradient" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Watched Checkmark</span></div>
                                ${segGroup("watchedBadge", [
                                    { id: "default", label: "Notice Color" },
                                    { id: "accent", label: "Accent" },
                                    { id: "hidden", label: "Hidden" },
                                ], true)}
                            </div>
                        `
                              : activeTab === "pages"
                                ? `
                            <div class="sec-label">Show / Movie Details & Streams</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Episodes & Streams Panel Layout</span></div>
                                ${segGroup("detailsLayout", [
                                    { id: "default", label: "Right" },
                                    { id: "wide", label: "Wide Right" },
                                    { id: "left", label: "Left Flip" },
                                    { id: "compact", label: "Slim" },
                                    { id: "minimal", label: "Floating" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Details Panel Surface</span></div>
                                ${segGroup("detailsPanelStyle", [
                                    { id: "frosted", label: "Frosted Glass" },
                                    { id: "solid", label: "Deep Solid" },
                                    { id: "transparent", label: "Ultra Clear" },
                                    { id: "floating", label: "Borderless" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Episode & Stream Row Style</span></div>
                                ${segGroup("detailsCardStyle", [
                                    { id: "classic", label: "Classic" },
                                    { id: "cards", label: "Elevated Cards" },
                                    { id: "compact", label: "Dense Compact" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Play / Resume Button Style</span></div>
                                ${segGroup("playBtnStyle", [
                                    { id: "action", label: "Action" },
                                    { id: "accent", label: "Accent" },
                                    { id: "white", label: "Cinema White" },
                                    { id: "glass", label: "Glass" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Global Button & Pill Shape</span></div>
                                ${segGroup("buttonShape", [
                                    { id: "pill", label: "Full Pill" },
                                    { id: "rounded", label: "Rounded" },
                                    { id: "sharp", label: "Sharp" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Backdrop Artwork Mood</span></div>
                                ${segGroup("detailsBackdrop", [
                                    { id: "default", label: "Balanced" },
                                    { id: "vivid", label: "Vivid Rich" },
                                    { id: "moody", label: "Moody Dim" },
                                ], true)}
                            </div>

                            <div class="sec-label">TVTime Calendar & Stats</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Upcoming Banner Density</span></div>
                                ${segGroup("tvtcDensity", [
                                    { id: "compact", label: "Compact" },
                                    { id: "standard", label: "Standard" },
                                    { id: "cinematic", label: "Cinematic" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>My Shows Grid Size</span></div>
                                ${segGroup("tvtcShowsGrid", [
                                    { id: "dense", label: "Compact" },
                                    { id: "auto", label: "Balanced" },
                                    { id: "large", label: "Large Posters" },
                                ], true)}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Calendar Action Buttons</span></div>
                                ${segGroup("tvtcBtnStyle", [
                                    { id: "default", label: "Crisp White" },
                                    { id: "accent", label: "Theme Accent" },
                                    { id: "glass", label: "Frosted Glass" },
                                ], true)}
                            </div>
                        `
                                : activeTab === "colors"
                                  ? `
                            <div class="sec-label">Color Tokens</div>
                            <div class="cgrid">
                                ${colorInputs
                                    .map(
                                        ([field, label]) => `
                                    <div class="crow">
                                        <span class="clabel">${label}</span>
                                        <div class="cright">
                                            <span class="chex" data-hex="${field}">${escapeHtml(state[field])}</span>
                                            <input type="color" class="cpick" data-field="${field}" value="${escapeHtml(state[field])}" />
                                        </div>
                                    </div>`
                                    )
                                    .join("")}
                            </div>
                            <div class="sec-label">Atmosphere & Glass</div>
                            <div class="toggle-row">
                                <div class="toggle-info">
                                    <div class="clabel">Ambient Top Glow</div>
                                    <div class="toggle-sub">Soft radial accent sheen across the top backdrop</div>
                                </div>
                                <button type="button" class="switch ${state.ambientGlow ? "on" : ""}" id="ts-glow"></button>
                            </div>
                            ${
                                state.ambientGlow
                                    ? `<div class="slider-row">
                                        <div class="slider-top"><span>Glow Intensity</span><span class="slider-val" id="ts-glowi-val">${state.glowIntensity}%</span></div>
                                        <input type="range" min="5" max="60" value="${state.glowIntensity}" id="ts-glowi" />
                                       </div>`
                                    : ""
                            }
                            <div class="slider-row">
                                <div class="slider-top"><span>Glass Blur Strength</span><span class="slider-val" id="ts-blur-val">${state.blur}px</span></div>
                                <input type="range" min="0" max="30" value="${state.blur}" id="ts-blur" />
                            </div>
                            <div class="slider-row">
                                <div class="slider-top"><span>Surface Opacity</span><span class="slider-val" id="ts-op-val">${state.surfaceOpacity}%</span></div>
                                <input type="range" min="20" max="96" value="${state.surfaceOpacity}" id="ts-op" />
                            </div>
                        `
                                  : `
                            <div class="sec-label">Scrollbar</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Scrollbar Style</span></div>
                                ${segGroup("scrollbarStyle", [
                                    { id: "default", label: "Default" },
                                    { id: "pill", label: "Sleek Pill" },
                                    { id: "accent", label: "Accent Glow" },
                                    { id: "minimal", label: "Hairline" },
                                    { id: "hidden", label: "Hidden" },
                                ])}
                            </div>
                            ${
                                state.scrollbarStyle !== "hidden"
                                    ? `
                                <div class="slider-row">
                                    <div class="slider-top"><span>Scrollbar Width</span><span class="slider-val" id="ts-sbw-val">${state.scrollbarWidth}px</span></div>
                                    <input type="range" min="3" max="12" value="${state.scrollbarWidth}" id="ts-sbw" />
                                </div>
                                <div class="toggle-row">
                                    <div class="toggle-info">
                                        <div class="clabel">Match Accent Color</div>
                                        <div class="toggle-sub">Turn off to pick a dedicated scrollbar color</div>
                                    </div>
                                    <button type="button" class="switch ${state.scrollbarAutoColor ? "on" : ""}" id="ts-sb-auto"></button>
                                </div>
                                ${
                                    !state.scrollbarAutoColor
                                        ? `<div class="crow" style="margin-bottom:6px;">
                                            <span class="clabel">Scrollbar Color</span>
                                            <div class="cright">
                                                <span class="chex" data-hex="scrollbarColor">${escapeHtml(state.scrollbarColor)}</span>
                                                <input type="color" class="cpick" data-field="scrollbarColor" value="${escapeHtml(state.scrollbarColor)}" />
                                            </div>
                                           </div>`
                                        : ""
                                }
                            `
                                    : ""
                            }

                            <div class="sec-label">Typography, Logo & Borders</div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Font Family</span></div>
                                ${segGroup(
                                    "fontFamily",
                                    FONTS.map((f) => ({ id: f.id, label: f.name.split(" ")[0] }))
                                )}
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Top-Left Brand Logo</span></div>
                                ${segGroup("logoStyle", [
                                    { id: "default", label: "Original" },
                                    { id: "tinted", label: "Accent Tint" },
                                    { id: "mono", label: "Crisp White" },
                                    { id: "subtle", label: "Subtle" },
                                ])}
                            </div>
                            <div class="slider-row">
                                <div class="slider-top"><span>Global UI Roundness</span><span class="slider-val" id="ts-radius-val">${state.radius}px</span></div>
                                <input type="range" min="0" max="24" value="${state.radius}" id="ts-radius" />
                            </div>
                            <div class="slider-row">
                                <div class="slider-top"><span>Interface Scale</span><span class="slider-val" id="ts-scale-val">${state.uiScale}%</span></div>
                                <input type="range" min="90" max="110" step="2" value="${state.uiScale}" id="ts-scale" />
                            </div>
                            <div class="ctrl-block">
                                <div class="ctrl-lbl"><span>Card & Menu Borders</span></div>
                                ${segGroup("cardBorder", [
                                    { id: "subtle", label: "Subtle" },
                                    { id: "luminous", label: "Luminous Glass" },
                                    { id: "flat", label: "Flat" },
                                ])}
                            </div>

                            <div class="sec-label">App & Plugin Sync</div>
                            <div class="toggle-row">
                                <div class="toggle-info">
                                    <div class="clabel">Theme All Plugins & Modals</div>
                                    <div class="toggle-sub">Syncs TVTime Calendar, Popup Panels, Spotlight, StremioSync, Bell & Drawers</div>
                                </div>
                                <button type="button" class="switch ${state.syncPlugins ? "on" : ""}" id="ts-sync-plugins"></button>
                            </div>
                            <div class="toggle-row">
                                <div class="toggle-info">
                                    <div class="clabel">Theme Windows Title Bar</div>
                                    <div class="toggle-sub">Matches title bar text & font to your theme</div>
                                </div>
                                <button type="button" class="switch ${state.themeTitleBar ? "on" : ""}" id="ts-sync-tb"></button>
                            </div>
                            <div class="toggle-row">
                                <div class="toggle-info">
                                    <div class="clabel">Theme Video Player Accent</div>
                                    <div class="toggle-sub">Tints the seek bar & thumb without touching overlays</div>
                                </div>
                                <button type="button" class="switch ${state.themePlayerAccent ? "on" : ""}" id="ts-sync-player"></button>
                            </div>
                        `
                    }
                </div>
                <div class="ft">
                    ${statusFlash ? `<div class="flash">${escapeHtml(statusFlash)}</div>` : ""}
                    <div class="ft-row">
                        <button type="button" class="btn" id="ts-export">Export JSON</button>
                        <button type="button" class="btn" id="ts-import">Import JSON</button>
                        <button type="button" class="btn danger" id="ts-reset">Reset All</button>
                    </div>
                </div>
            </div>
        `;

        const bodyEl = shadow.querySelector(".body");
        if (bodyEl && prevScroll > 0) bodyEl.scrollTop = prevScroll;

        shadow.getElementById("ts-close")?.addEventListener("click", closeDrawer);
        shadow.getElementById("ts-min")?.addEventListener("click", () => {
            drawerMinimized = true;
            renderDrawer();
        });

        shadow.querySelectorAll("[data-tab]").forEach((btn) => {
            btn.addEventListener("click", () => {
                activeTab = btn.getAttribute("data-tab") || "themes";
                renderDrawer();
            });
        });

        shadow.getElementById("ts-pair-colors")?.addEventListener("click", () => {
            pairColorsOnLayout = !pairColorsOnLayout;
            renderDrawer();
        });

        shadow.querySelectorAll("[data-layout-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-layout-preset");
                const found = LAYOUT_PRESETS.find((x) => x.id === id);
                if (found) applyLayoutPreset(found);
            });
        });

        shadow.querySelectorAll("[data-color-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-color-preset");
                const found = COLOR_PRESETS.find((x) => x.id === id);
                if (found) applyColorPreset(found);
            });
        });

        shadow.querySelectorAll("[data-seg-field]").forEach((grp) => {
            const field = grp.getAttribute("data-seg-field");
            const markLayout = grp.getAttribute("data-seg-layout") === "1";
            grp.querySelectorAll("[data-seg-val]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const val = btn.getAttribute("data-seg-val");
                    if (!field || !val) return;
                    updateField(field, val, markLayout);
                    renderDrawer();
                });
            });
        });

        shadow.querySelectorAll(".cpick[data-field]").forEach((inp) => {
            inp.addEventListener("input", () => {
                const field = inp.getAttribute("data-field");
                if (!field) return;
                updateField(field, inp.value, false);
                const hexLbl = shadow.querySelector(`[data-hex="${field}"]`);
                if (hexLbl) hexLbl.textContent = inp.value;
            });
            inp.addEventListener("change", () => renderDrawer());
        });

        const bindSlider = (id, field, valId, suffix, markLayout = false) => {
            const el = shadow.getElementById(id);
            if (!el) return;
            el.addEventListener("input", () => {
                const v = Number(el.value);
                updateField(field, v, markLayout);
                const lbl = shadow.getElementById(valId);
                if (lbl) lbl.textContent = `${v}${suffix}`;
            });
        };
        bindSlider("ts-prad", "posterRadius", "ts-prad-val", "px", true);
        bindSlider("ts-radius", "radius", "ts-radius-val", "px", false);
        bindSlider("ts-blur", "blur", "ts-blur-val", "px", false);
        bindSlider("ts-op", "surfaceOpacity", "ts-op-val", "%", false);
        bindSlider("ts-glowi", "glowIntensity", "ts-glowi-val", "%", false);
        bindSlider("ts-sbw", "scrollbarWidth", "ts-sbw-val", "px", false);
        bindSlider("ts-scale", "uiScale", "ts-scale-val", "%", false);

        const bindSwitch = (id, field) => {
            shadow.getElementById(id)?.addEventListener("click", () => {
                updateField(field, !state[field], false);
                renderDrawer();
            });
        };
        bindSwitch("ts-glow", "ambientGlow");
        bindSwitch("ts-sb-auto", "scrollbarAutoColor");
        bindSwitch("ts-sync-plugins", "syncPlugins");
        bindSwitch("ts-sync-tb", "themeTitleBar");
        bindSwitch("ts-sync-player", "themePlayerAccent");

        shadow.getElementById("ts-save-btn")?.addEventListener("click", () => {
            const nameEl = shadow.getElementById("ts-save-name");
            const name = (nameEl?.value || "").trim() || `Custom ${savedThemes.length + 1}`;
            savedThemes.unshift({ name, ...state });
            savedThemes = savedThemes.slice(0, 16);
            persistSavedThemes();
            flashStatus(`Saved "${name}"`);
        });
        shadow.querySelectorAll("[data-apply-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const idx = Number(btn.getAttribute("data-apply-saved"));
                const item = savedThemes[idx];
                if (!item) return;
                const copy = { ...item };
                delete copy.name;
                state = { ...DEFAULT_THEME, ...copy };
                saveState();
                applyLiveTheme();
                flashStatus(`Applied "${item.name}"`);
            });
        });
        shadow.querySelectorAll("[data-del-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const idx = Number(btn.getAttribute("data-del-saved"));
                if (idx >= 0 && idx < savedThemes.length) {
                    savedThemes.splice(idx, 1);
                    persistSavedThemes();
                    renderDrawer();
                }
            });
        });

        shadow.getElementById("ts-export")?.addEventListener("click", async () => {
            const json = JSON.stringify(state, null, 2);
            try {
                await navigator.clipboard.writeText(json);
                flashStatus("Full setup JSON copied to clipboard!");
            } catch {
                window.prompt("Copy your Theme Studio JSON:", json);
            }
        });
        shadow.getElementById("ts-import")?.addEventListener("click", () => {
            const raw = window.prompt("Paste Theme Studio JSON:");
            if (!raw) return;
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== "object") throw new Error("Invalid");
                state = { ...DEFAULT_THEME, ...parsed };
                saveState();
                applyLiveTheme();
                flashStatus("Imported theme setup!");
            } catch {
                flashStatus("Invalid JSON format");
            }
        });
        shadow.getElementById("ts-reset")?.addEventListener("click", () => {
            state = { ...DEFAULT_THEME };
            saveState();
            applyLiveTheme();
            flashStatus("Reset everything to iMBerio Default");
        });
    }

    function onGlobalMouseDown(e) {
        if (!drawerOpen || drawerMinimized) return;
        const host = document.getElementById(DRAWER_HOST_ID);
        const btnWrap = document.getElementById(BTN_WRAP_ID);
        if (host && e.composedPath().includes(host)) return;
        if (btnWrap && e.composedPath().includes(btnWrap)) return;
        closeDrawer();
    }

    function onGlobalKeyDown(e) {
        if (e.key === "Escape" && drawerOpen) {
            e.preventDefault();
            e.stopPropagation();
            closeDrawer();
            return;
        }
        if (e.altKey && e.shiftKey && e.key.toLowerCase() === "t") {
            e.preventDefault();
            toggleDrawer();
        }
    }

    function onRouteChange() {
        syncRouteFlags();
        scheduleSync();
        setTimeout(scheduleSync, 120);
        setTimeout(scheduleSync, 380);
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === "ThemeStudio.plugin.js" && e.detail.loaded === false) {
            cleanup();
        }
    }

    function cleanup() {
        alive = false;
        if (statusTimer) clearTimeout(statusTimer);
        if (syncRaf !== null) cancelAnimationFrame(syncRaf);
        if (bodyObserver) bodyObserver.disconnect();
        window.removeEventListener("mousedown", onGlobalMouseDown, true);
        window.removeEventListener("keydown", onGlobalKeyDown);
        window.removeEventListener("hashchange", onRouteChange);
        window.removeEventListener("popstate", onRouteChange);
        window.removeEventListener("resize", scheduleSync);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        document.getElementById(LIVE_STYLE_ID)?.remove();
        document.getElementById(FONT_LINK_ID)?.remove();
        document.getElementById(BTN_WRAP_ID)?.remove();
        document.getElementById(BTN_STYLE_ID)?.remove();
        document.getElementById(DRAWER_HOST_ID)?.remove();
        document.querySelectorAll("body > *, .route-content > *").forEach((el) => {
            el?.shadowRoot?.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`)?.remove();
        });
        delete document.documentElement.dataset.imberioTsPlayer;
        delete document.documentElement.dataset.imberioTsLayout;
        delete document.documentElement.dataset.imberioTsNav;
    }

    window.__imberioThemeStudioCleanup = cleanup;

    applyLiveTheme();
    mountNavButton();

    window.addEventListener("mousedown", onGlobalMouseDown, true);
    window.addEventListener("keydown", onGlobalKeyDown);
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);
    window.addEventListener("resize", scheduleSync);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);

    bodyObserver = new MutationObserver(() => {
        if (!alive) return;
        scheduleSync();
    });

    if (document.body) {
        bodyObserver.observe(document.body, { childList: true, subtree: true });
    } else {
        document.addEventListener(
            "DOMContentLoaded",
            () => {
                if (!alive) return;
                applyLiveTheme();
                mountNavButton();
                bodyObserver.observe(document.body, { childList: true, subtree: true });
            },
            { once: true }
        );
    }
})();

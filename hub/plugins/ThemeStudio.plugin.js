/**
 * @name Theme Studio
 * @description Full-layout & color theme studio for iMBerio: switch complete app layouts (Default, Netflix, Apple TV+, or Custom Layout builder) plus 8 curated color presets, live color pickers, roundness/blur controls, and JSON export/import.
 * @version 2.0.0
 * @author iiMBdr
 * @default false
 * @changelog Major v2.0.0 update: added full-layout themes (Netflix Cinema Top Bar, Apple TV+ Floating Glass Dock, and Custom Layout builder with nav position, poster style, card titles, density & top bar controls) engineered for 100% compatibility with Popup Panels, Continue Watching Spotlight, Board Catalog Switcher, TVTime Calendar, StremioSync, and Player overlays.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/ThemeStudio.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioThemeStudioCleanup === "function") {
        try { window.__imberioThemeStudioCleanup(); } catch {}
    }

    const STORAGE_KEY = "imberio_theme_studio_state_v2";
    const LEGACY_KEY = "imberio_theme_studio_state_v1";
    const SAVED_KEY = "imberio_theme_studio_saved_v1";
    const LIVE_STYLE_ID = "imberio-theme-studio-live-css";
    const BTN_WRAP_ID = "imberio-ts-nav-wrap";
    const BTN_STYLE_ID = "imberio-ts-nav-css";
    const DRAWER_HOST_ID = "imberio-ts-drawer-host";

    const DEFAULT_LAYOUT = {
        layoutId: "default", // "default" | "netflix" | "appletv" | "custom"
        navPosition: "left", // "left" | "top" | "bottom" | "autohide"
        posterStyle: "default", // "default" | "sharp" | "squircle" | "zoom"
        posterTitles: "always", // "always" | "hover" | "hidden"
        contentPadding: "balanced", // "edge" | "balanced" | "centered"
        topBarStyle: "transparent", // "transparent" | "glass" | "minimal"
    };

    const DEFAULT_THEME = {
        presetId: "default",
        bg: "#0c0a1a",
        surface: "#151226",
        accent: "#7b5bf5",
        secondary: "#22b365",
        text: "#f4f3ff",
        muted: "#8c89a6",
        radius: 14,
        blur: 16,
        ambientGlow: false,
        ...DEFAULT_LAYOUT,
    };

    const LAYOUT_PRESETS = [
        {
            id: "default",
            name: "iMBerio Classic",
            badge: "Stock",
            desc: "Original left sidebar, clean top bar, and classic poster cards.",
            layout: {
                layoutId: "default",
                navPosition: "left",
                posterStyle: "default",
                posterTitles: "always",
                contentPadding: "balanced",
                topBarStyle: "transparent",
            },
            pairColorPreset: null,
        },
        {
            id: "netflix",
            name: "Netflix Cinema",
            badge: "Full Width",
            desc: "Top horizontal nav bar, edge-to-edge hero, sharp cards with dramatic hover zoom.",
            layout: {
                layoutId: "netflix",
                navPosition: "top",
                posterStyle: "sharp",
                posterTitles: "hover",
                contentPadding: "edge",
                topBarStyle: "minimal",
            },
            pairColorPreset: "crimson",
        },
        {
            id: "appletv",
            name: "Apple TV+",
            badge: "Floating Dock",
            desc: "Floating frosted-glass bottom dock, spacious squircle posters, and luminous borders.",
            layout: {
                layoutId: "appletv",
                navPosition: "bottom",
                posterStyle: "squircle",
                posterTitles: "always",
                contentPadding: "centered",
                topBarStyle: "glass",
            },
            pairColorPreset: "oled",
        },
        {
            id: "custom",
            name: "Custom Layout",
            badge: "Builder",
            desc: "Mix and match nav position, poster shape, titles, spacing, and top bar style.",
            layout: {
                layoutId: "custom",
            },
            pairColorPreset: null,
        },
    ];

    const COLOR_PRESETS = [
        {
            id: "default",
            name: "iMBerio Default",
            tag: "Stock",
            bg: "#0c0a1a",
            surface: "#151226",
            accent: "#7b5bf5",
            secondary: "#22b365",
            text: "#f4f3ff",
            muted: "#8c89a6",
            radius: 14,
            blur: 16,
            ambientGlow: false,
        },
        {
            id: "oled",
            name: "Pure OLED",
            tag: "Pitch Black",
            bg: "#000000",
            surface: "#0d0d12",
            accent: "#8b5cf6",
            secondary: "#10b981",
            text: "#ffffff",
            muted: "#888898",
            radius: 16,
            blur: 20,
            ambientGlow: true,
        },
        {
            id: "nord",
            name: "Midnight Nord",
            tag: "Arctic",
            bg: "#0d1321",
            surface: "#172033",
            accent: "#38bdf8",
            secondary: "#34d399",
            text: "#f0f7ff",
            muted: "#7f92b0",
            radius: 14,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "crimson",
            name: "Crimson Cinema",
            tag: "Netflix",
            bg: "#0b0709",
            surface: "#171014",
            accent: "#e50914",
            secondary: "#f59e0b",
            text: "#fff5f5",
            muted: "#9a7d84",
            radius: 8,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "emerald",
            name: "Emerald Night",
            tag: "Forest",
            bg: "#06100c",
            surface: "#0e1e17",
            accent: "#10b981",
            secondary: "#38bdf8",
            text: "#ecfdf5",
            muted: "#6e9887",
            radius: 14,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "amber",
            name: "Sunset Amber",
            tag: "Warm",
            bg: "#120c09",
            surface: "#201611",
            accent: "#f97316",
            secondary: "#facc15",
            text: "#fff7ed",
            muted: "#a68978",
            radius: 16,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "sakura",
            name: "Sakura Rose",
            tag: "Plum",
            bg: "#130b15",
            surface: "#211426",
            accent: "#ec4899",
            secondary: "#a855f7",
            text: "#fdf2f8",
            muted: "#a1809f",
            radius: 16,
            blur: 18,
            ambientGlow: true,
        },
        {
            id: "cyber",
            name: "Cyber Neon",
            tag: "Electric",
            bg: "#060916",
            surface: "#0f152b",
            accent: "#06b6d4",
            secondary: "#f43f5e",
            text: "#ecfeff",
            muted: "#7085a8",
            radius: 10,
            blur: 18,
            ambientGlow: true,
        },
    ];

    const ICON_PALETTE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`;
    const ICON_CLOSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;

    let alive = true;
    let drawerOpen = false;
    let activeTab = "layouts"; // "layouts" | "presets" | "customize"
    let pairColorsOnLayout = true;
    let state = loadState();
    let savedThemes = loadSavedThemes();
    let statusFlash = "";
    let statusTimer = null;
    let navObserver = null;

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
            if (!raw) return { ...DEFAULT_THEME };
            const parsed = JSON.parse(raw);
            return { ...DEFAULT_THEME, ...(parsed && typeof parsed === "object" ? parsed : {}) };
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

    function hexToRgb(hex) {
        const clean = String(hex || "").replace("#", "").trim();
        const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
        const num = parseInt(full, 16);
        if (Number.isNaN(num)) return "123, 91, 245";
        return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
    }

    function isPlayerRoute() {
        const clean = (location.hash || "").split("?")[0].toLowerCase();
        return clean === "#/player" || clean.startsWith("#/player/");
    }

    function syncRouteFlags() {
        const inPlayer = isPlayerRoute();
        document.documentElement.dataset.imberioTsPlayer = inPlayer ? "1" : "0";
        document.documentElement.dataset.imberioTsLayout = state.layoutId || "default";
    }

    function isColorDefault() {
        return (
            state.presetId === "default" &&
            state.bg.toLowerCase() === DEFAULT_THEME.bg &&
            state.surface.toLowerCase() === DEFAULT_THEME.surface &&
            state.accent.toLowerCase() === DEFAULT_THEME.accent &&
            state.secondary.toLowerCase() === DEFAULT_THEME.secondary &&
            state.text.toLowerCase() === DEFAULT_THEME.text &&
            state.muted.toLowerCase() === DEFAULT_THEME.muted &&
            Number(state.radius) === DEFAULT_THEME.radius &&
            !state.ambientGlow
        );
    }

    function isLayoutDefault() {
        return (
            state.layoutId === "default" &&
            state.navPosition === "left" &&
            state.posterStyle === "default" &&
            state.posterTitles === "always" &&
            state.contentPadding === "balanced" &&
            state.topBarStyle === "transparent"
        );
    }

    function buildLayoutCSS(accentRgb, surfaceRgb, bgRgb, radius, blur) {
        if (isLayoutDefault()) return "";

        const chunks = [];
        // Guard: NEVER alter Popup Panels active route or Video Player route
        const safeScope = `html:not(.imberio-route-modal-active):not([data-imberio-ts-player="1"])`;
        const fullWidthContent = state.navPosition === "top" || state.navPosition === "bottom" || state.navPosition === "autohide";

        // --------------------------------------------------------------------
        // 1. NAVIGATION POSITION (transforms Stremio's REAL vertical-nav-bar
        //    so ALL native & plugin nav links like TVTime Calendar keep working!)
        // --------------------------------------------------------------------
        if (state.navPosition === "top") {
            // Netflix-style horizontal top-left navigation bar
            chunks.push(`
                ${safeScope} [class*="vertical-nav-bar-container-"] {
                    position: fixed !important;
                    top: calc(var(--safe-area-inset-top, 0px) + 12px) !important;
                    left: 68px !important;
                    right: auto !important;
                    bottom: auto !important;
                    width: auto !important;
                    height: 40px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: flex-start !important;
                    gap: 4px !important;
                    padding: 4px 8px !important;
                    border-radius: 999px !important;
                    background: rgba(${surfaceRgb}, 0.62) !important;
                    backdrop-filter: blur(${blur}px) saturate(1.4) !important;
                    -webkit-backdrop-filter: blur(${blur}px) saturate(1.4) !important;
                    border: 1px solid rgba(255, 255, 255, 0.08) !important;
                    z-index: 35 !important;
                    overflow: visible !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] > a,
                ${safeScope} [class*="vertical-nav-bar-container-"] > button,
                ${safeScope} [class*="vertical-nav-bar-container-"] > div[role="button"] {
                    width: auto !important;
                    height: 32px !important;
                    min-width: 34px !important;
                    padding: 0 11px !important;
                    margin: 0 !important;
                    border-radius: 999px !important;
                    flex-direction: row !important;
                    gap: 6px !important;
                    transition: background-color 160ms ease, color 160ms ease !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] > a:hover,
                ${safeScope} [class*="vertical-nav-bar-container-"] > button:hover {
                    background: rgba(255, 255, 255, 0.09) !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] [class*="selected"] {
                    background: rgba(${accentRgb}, 0.22) !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] [class*="label-"] {
                    font-size: 12px !important;
                    font-weight: 600 !important;
                    white-space: nowrap !important;
                }
            `);
        } else if (state.navPosition === "bottom") {
            // Apple TV+ / visionOS floating frosted glass bottom dock
            chunks.push(`
                ${safeScope} [class*="vertical-nav-bar-container-"] {
                    position: fixed !important;
                    top: auto !important;
                    left: 50% !important;
                    right: auto !important;
                    bottom: 20px !important;
                    transform: translateX(-50%) !important;
                    width: auto !important;
                    height: 54px !important;
                    flex-direction: row !important;
                    align-items: center !important;
                    justify-content: center !important;
                    gap: 6px !important;
                    padding: 6px 10px !important;
                    border-radius: 999px !important;
                    background: rgba(${surfaceRgb}, 0.72) !important;
                    backdrop-filter: blur(${Math.max(blur, 22)}px) saturate(1.7) !important;
                    -webkit-backdrop-filter: blur(${Math.max(blur, 22)}px) saturate(1.7) !important;
                    border: 1px solid rgba(255, 255, 255, 0.14) !important;
                    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
                    z-index: 35 !important;
                    overflow: visible !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] > a,
                ${safeScope} [class*="vertical-nav-bar-container-"] > button,
                ${safeScope} [class*="vertical-nav-bar-container-"] > div[role="button"] {
                    width: auto !important;
                    min-width: 44px !important;
                    height: 42px !important;
                    padding: 0 14px !important;
                    margin: 0 !important;
                    border-radius: 999px !important;
                    flex-direction: row !important;
                    gap: 7px !important;
                    transition: background-color 180ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1) !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] > a:hover,
                ${safeScope} [class*="vertical-nav-bar-container-"] > button:hover {
                    background: rgba(255, 255, 255, 0.1) !important;
                    transform: translateY(-2px) !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] [class*="selected"] {
                    background: rgba(${accentRgb}, 0.26) !important;
                    box-shadow: inset 0 0 0 1px rgba(${accentRgb}, 0.45) !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"] [class*="label-"] {
                    font-size: 12px !important;
                    font-weight: 600 !important;
                    white-space: nowrap !important;
                }
                ${safeScope} [class*="board-content-"],
                ${safeScope} [class*="discover-content-"],
                ${safeScope} [class*="library-content-"] {
                    padding-bottom: 92px !important;
                }
            `);
        } else if (state.navPosition === "autohide") {
            // Compact sleek auto-hide left rail (peeks cleanly on hover)
            chunks.push(`
                ${safeScope} [class*="vertical-nav-bar-container-"] {
                    position: fixed !important;
                    top: var(--safe-area-inset-top, 0px) !important;
                    left: 0 !important;
                    bottom: 0 !important;
                    z-index: 35 !important;
                    opacity: 0.18 !important;
                    transform: translateX(-62%) !important;
                    background: rgba(${bgRgb}, 0.88) !important;
                    backdrop-filter: blur(${blur}px) !important;
                    border-right: 1px solid rgba(255, 255, 255, 0.08) !important;
                    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease !important;
                }
                ${safeScope} [class*="vertical-nav-bar-container-"]:hover {
                    opacity: 1 !important;
                    transform: translateX(0) !important;
                }
            `);
        }

        // Expand main content to full edge-to-edge width when sidebar is moved/hidden
        if (fullWidthContent) {
            chunks.push(`
                ${safeScope} [class*="nav-content-container-"] {
                    left: 0 !important;
                    width: 100% !important;
                    max-width: 100% !important;
                    padding-left: 0 !important;
                    margin-left: 0 !important;
                }
            `);
        }

        // --------------------------------------------------------------------
        // 2. CONTENT SPACING / MARGINS (never breaks BoardCatalogSwitcher widths)
        // --------------------------------------------------------------------
        if (state.contentPadding === "edge") {
            chunks.push(`
                ${safeScope} [class*="board-content-"] [class*="meta-row-container-"] {
                    padding-left: 36px !important;
                    padding-right: 36px !important;
                }
            `);
        } else if (state.contentPadding === "centered") {
            chunks.push(`
                ${safeScope} [class*="board-content-"] [class*="meta-row-container-"] {
                    padding-left: 56px !important;
                    padding-right: 56px !important;
                }
            `);
        }

        // --------------------------------------------------------------------
        // 3. POSTER CARD STYLE (sharp Netflix / squircle Apple TV+ / zoom)
        // --------------------------------------------------------------------
        if (state.posterStyle === "sharp") {
            chunks.push(`
                ${safeScope} [class*="meta-item-container-"] [class*="poster-container-"] {
                    border-radius: 6px !important;
                    transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 240ms ease !important;
                }
                ${safeScope} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                    transform: scale(1.06) translateY(-4px) !important;
                    box-shadow: 0 18px 36px rgba(0, 0, 0, 0.7), 0 0 0 2px rgba(${accentRgb}, 0.85) !important;
                    z-index: 4 !important;
                }
            `);
        } else if (state.posterStyle === "squircle") {
            chunks.push(`
                ${safeScope} [class*="meta-item-container-"] [class*="poster-container-"] {
                    border-radius: 18px !important;
                    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
                    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease !important;
                }
                ${safeScope} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                    transform: scale(1.045) translateY(-3px) !important;
                    box-shadow: 0 22px 44px rgba(0, 0, 0, 0.62), 0 0 0 2px rgba(255, 255, 255, 0.32) !important;
                }
            `);
        } else if (state.posterStyle === "zoom") {
            chunks.push(`
                ${safeScope} [class*="meta-item-container-"] [class*="poster-container-"] {
                    border-radius: ${Math.max(4, radius - 2)}px !important;
                    transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 240ms ease !important;
                }
                ${safeScope} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                    transform: scale(1.055) translateY(-4px) !important;
                    box-shadow: 0 16px 34px rgba(0, 0, 0, 0.6), 0 0 0 2px rgba(${accentRgb}, 0.72) !important;
                }
            `);
        }

        // --------------------------------------------------------------------
        // 4. POSTER TITLES (always / reveal on hover / hidden clean)
        // --------------------------------------------------------------------
        if (state.posterTitles === "hover") {
            chunks.push(`
                ${safeScope} [class*="meta-item-container-"] [class*="title-bar-container-"] {
                    opacity: 0 !important;
                    transform: translateY(-4px) !important;
                    transition: opacity 180ms ease, transform 180ms ease !important;
                }
                ${safeScope} [class*="meta-item-container-"]:hover [class*="title-bar-container-"] {
                    opacity: 1 !important;
                    transform: translateY(0) !important;
                }
            `);
        } else if (state.posterTitles === "hidden") {
            chunks.push(`
                ${safeScope} [class*="meta-item-container-"] [class*="title-bar-container-"] {
                    display: none !important;
                }
            `);
        }

        // --------------------------------------------------------------------
        // 5. TOP BAR STYLE (transparent / frosted glass / minimal)
        // --------------------------------------------------------------------
        if (state.topBarStyle === "glass") {
            chunks.push(`
                ${safeScope} [class*="horizontal-nav-bar-container-"] {
                    background: rgba(${surfaceRgb}, 0.56) !important;
                    backdrop-filter: blur(${Math.max(blur, 18)}px) saturate(1.5) !important;
                    -webkit-backdrop-filter: blur(${Math.max(blur, 18)}px) saturate(1.5) !important;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
                }
            `);
        } else if (state.topBarStyle === "minimal") {
            chunks.push(`
                ${safeScope} [class*="horizontal-nav-bar-container-"] {
                    background: linear-gradient(180deg, rgba(${bgRgb}, 0.88) 0%, transparent 100%) !important;
                    border-bottom: 0 !important;
                }
            `);
        }

        return chunks.join("\n");
    }

    function applyLiveTheme() {
        syncRouteFlags();
        const existing = document.getElementById(LIVE_STYLE_ID);
        if (isColorDefault() && isLayoutDefault()) {
            if (existing) existing.remove();
            return;
        }

        const style = existing || document.createElement("style");
        style.id = LIVE_STYLE_ID;
        if (!existing) (document.head || document.documentElement).appendChild(style);

        const bg = state.bg;
        const surface = state.surface;
        const accent = state.accent;
        const secondary = state.secondary;
        const text = state.text;
        const muted = state.muted;
        const accentRgb = hexToRgb(accent);
        const surfaceRgb = hexToRgb(surface);
        const bgRgb = hexToRgb(bg);
        const radius = Math.max(0, Math.min(24, Number(state.radius) || 14));
        const blur = Math.max(0, Math.min(28, Number(state.blur) || 16));

        const bgLayer = state.ambientGlow
            ? `radial-gradient(900px 420px at 50% -10%, rgba(${accentRgb}, 0.22), transparent 68%), ${bg}`
            : bg;

        const colorCSS = isColorDefault()
            ? ""
            : `
            :root, html, body {
                --primary-background-color: ${bg} !important;
                --secondary-background-color: ${surface} !important;
                --modal-background-color: ${surface} !important;
                --primary-accent-color: ${accent} !important;
                --accent-color: ${accent} !important;
                --secondary-accent-color: ${secondary} !important;
                --action-color: ${secondary} !important;
                --primary-foreground-color: ${text} !important;
                --foreground-color-primary: ${text} !important;
                --secondary-foreground-color: ${muted} !important;
                --overlay-color: rgba(${surfaceRgb}, 0.86) !important;
                --surface-background-color: rgba(${surfaceRgb}, 0.72) !important;
                --border-radius: ${radius}px !important;
            }

            html, body,
            [class*="routes-container"],
            [class*="board-container"],
            [class*="discover-container"],
            [class*="library-container"],
            [class*="calendar-container"],
            [class*="meta-details-container"],
            [class*="addons-container"],
            [class*="settings-container"] {
                background: ${bgLayer} !important;
                color: ${text} !important;
            }

            [class*="vertical-nav-bar"] {
                background-color: rgba(${bgRgb}, 0.92) !important;
            }
            [class*="vertical-nav-bar"] [class*="selected"],
            [class*="vertical-nav-bar"] a.active,
            [class*="vertical-nav-bar"] [class*="selected"] svg {
                color: ${accent} !important;
                fill: ${accent} !important;
            }

            [class*="search-bar-container"],
            [class*="select-input-container"],
            [class*="menu-container"],
            [class*="addon-container"],
            [class*="section-container"] [class*="option-container"] {
                background-color: rgba(${surfaceRgb}, 0.88) !important;
                border-radius: ${radius}px !important;
                backdrop-filter: blur(${blur}px) !important;
                -webkit-backdrop-filter: blur(${blur}px) !important;
            }

            [class*="toggle-container"][class*="checked"],
            [class*="button-container"][class*="primary"],
            [class*="install-button-container"] {
                background-color: ${accent} !important;
            }

            /* Harmonize Popup Panels 16:9 Cinema Floating Sheet with Theme Studio colors */
            html.imberio-route-modal-active .route-container:last-child > .route-content {
                background:
                    radial-gradient(620px 210px at 50% 0%, rgba(${accentRgb}, 0.24), transparent 72%),
                    ${surface} !important;
                border-color: rgba(${accentRgb}, 0.28) !important;
            }
        `;

        const layoutCSS = buildLayoutCSS(accentRgb, surfaceRgb, bgRgb, radius, blur);
        style.textContent = `${colorCSS}\n${layoutCSS}`;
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
                color: #636179;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                outline: none;
                transition: color 150ms ease, background-color 150ms ease, transform 120ms ease;
            }
            .imberio-ts-btn:hover,
            .imberio-ts-btn.open {
                color: #e9e6ff;
                background: rgba(255, 255, 255, 0.07);
            }
            .imberio-ts-btn:active {
                transform: scale(0.94);
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function findVisibleNavbarAnchor() {
        const navbars = Array.from(document.querySelectorAll('[class*="horizontal-nav-bar"]'));
        for (let i = navbars.length - 1; i >= 0; i--) {
            const nav = navbars[i];
            const rect = nav.getBoundingClientRect();
            if (rect.width < 80 || rect.height < 16) continue;
            const style = window.getComputedStyle(nav);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const btns =
                nav.querySelector('[class*="buttons-container"]') ||
                nav.querySelector('[class*="menu-button-container"]')?.parentElement;
            if (btns) return btns;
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
            wrap.innerHTML = `<button type="button" class="imberio-ts-btn" id="imberio-ts-btn" title="Theme Studio (Ctrl+Shift+T)" aria-label="Theme Studio">${ICON_PALETTE}</button>`;
            wrap.querySelector("#imberio-ts-btn")?.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleDrawer();
            });
        }

        if (wrap.parentElement !== anchor) {
            const bell = anchor.querySelector("#imberio-notif-bell-wrap");
            if (bell) {
                anchor.insertBefore(wrap, bell);
            } else {
                anchor.insertBefore(wrap, anchor.firstChild);
            }
        }
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.toggle("open", drawerOpen);
    }

    function closeDrawer() {
        if (!drawerOpen) return;
        drawerOpen = false;
        document.getElementById(DRAWER_HOST_ID)?.remove();
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.remove("open");
    }

    function toggleDrawer() {
        if (drawerOpen) closeDrawer();
        else {
            drawerOpen = true;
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
            surface: preset.surface,
            accent: preset.accent,
            secondary: preset.secondary,
            text: preset.text,
            muted: preset.muted,
            radius: preset.radius,
            blur: preset.blur,
            ambientGlow: Boolean(preset.ambientGlow),
        };
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function applyLayoutPreset(lp) {
        state = {
            ...state,
            ...lp.layout,
        };
        if (pairColorsOnLayout && lp.pairColorPreset) {
            const cp = COLOR_PRESETS.find((c) => c.id === lp.pairColorPreset);
            if (cp) {
                state = {
                    ...state,
                    presetId: cp.id,
                    bg: cp.bg,
                    surface: cp.surface,
                    accent: cp.accent,
                    secondary: cp.secondary,
                    text: cp.text,
                    muted: cp.muted,
                    radius: cp.radius,
                    blur: cp.blur,
                    ambientGlow: Boolean(cp.ambientGlow),
                };
            }
        } else if (lp.id === "default" && pairColorsOnLayout) {
            state = { ...DEFAULT_THEME };
        }
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function updateLayoutField(key, value) {
        state[key] = value;
        state.layoutId = "custom";
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function updateField(key, value) {
        state[key] = value;
        state.presetId = "custom";
        saveState();
        applyLiveTheme();
    }

    function renderLayoutWireframe(id) {
        if (id === "netflix") {
            return `<div class="wf wf-nf"><div class="wf-top"><i></i><i></i><i></i></div><div class="wf-hero"></div><div class="wf-row"><span></span><span></span><span></span><span></span></div></div>`;
        }
        if (id === "appletv") {
            return `<div class="wf wf-atv"><div class="wf-hero"></div><div class="wf-row"><span></span><span></span><span></span></div><div class="wf-dock"><i></i><i></i><i></i><i></i></div></div>`;
        }
        if (id === "custom") {
            return `<div class="wf wf-cus"><div class="wf-side"></div><div class="wf-main"><div class="wf-hero"></div><div class="wf-row"><span></span><span></span><span></span></div></div></div>`;
        }
        return `<div class="wf wf-def"><div class="wf-side"><i></i><i></i><i></i></div><div class="wf-main"><div class="wf-hero"></div><div class="wf-row"><span></span><span></span><span></span></div></div></div>`;
    }

    function segRow(key, label, options) {
        return `
            <div class="seg-group">
                <div class="seg-lbl">${label}</div>
                <div class="seg-pills">
                    ${options
                        .map(
                            ([val, text]) =>
                                `<button type="button" class="seg-pill${state[key] === val ? " on" : ""}" data-lkey="${key}" data-lval="${val}">${text}</button>`
                        )
                        .join("")}
                </div>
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

        const layoutCards = LAYOUT_PRESETS.map((lp) => {
            const isSel = state.layoutId === lp.id;
            return `
                <button type="button" class="layout-card${isSel ? " active" : ""}" data-layout="${escapeHtml(lp.id)}">
                    ${renderLayoutWireframe(lp.id)}
                    <div class="layout-info">
                        <div class="layout-top">
                            <span class="layout-name">${escapeHtml(lp.name)}</span>
                            <span class="layout-badge">${isSel ? "Active" : escapeHtml(lp.badge)}</span>
                        </div>
                        <div class="layout-desc">${escapeHtml(lp.desc)}</div>
                    </div>
                </button>`;
        }).join("");

        const customBuilderHtml = `
            <div class="sec-hd"><span>Custom Layout Controls</span><span>Live</span></div>
            <div class="c-group" style="padding:10px 12px;display:flex;flex-direction:column;gap:11px;">
                ${segRow("navPosition", "Navigation Bar", [
                    ["left", "Left Rail"],
                    ["top", "Top Bar"],
                    ["bottom", "Glass Dock"],
                    ["autohide", "Auto-Hide"],
                ])}
                ${segRow("posterStyle", "Poster Cards", [
                    ["default", "Classic"],
                    ["sharp", "Netflix"],
                    ["squircle", "Apple TV+"],
                    ["zoom", "Zoom"],
                ])}
                ${segRow("posterTitles", "Poster Titles", [
                    ["always", "Always"],
                    ["hover", "On Hover"],
                    ["hidden", "Hidden"],
                ])}
                ${segRow("contentPadding", "Row Width", [
                    ["edge", "Edge"],
                    ["balanced", "Balanced"],
                    ["centered", "Spacious"],
                ])}
                ${segRow("topBarStyle", "Top Navbar", [
                    ["transparent", "Blend"],
                    ["glass", "Glass"],
                    ["minimal", "Cinema"],
                ])}
            </div>`;

        const presetCards = COLOR_PRESETS.map((p) => {
            const isSel = state.presetId === p.id;
            return `
                <button type="button" class="preset-card${isSel ? " active" : ""}" data-preset="${escapeHtml(p.id)}">
                    <div class="swatch-bar">
                        <span style="background:${p.bg}"></span>
                        <span style="background:${p.surface}"></span>
                        <span style="background:${p.accent}"></span>
                        <span style="background:${p.secondary}"></span>
                    </div>
                    <div class="preset-meta">
                        <span class="preset-name">${escapeHtml(p.name)}</span>
                        <span class="preset-tag">${isSel ? "Active" : escapeHtml(p.tag)}</span>
                    </div>
                </button>`;
        }).join("");

        const savedCards = savedThemes.length
            ? `
            <div class="sec-hd"><span>My Saved Themes</span><span>${savedThemes.length}</span></div>
            <div class="saved-list">
                ${savedThemes
                    .map(
                        (t) => `
                    <div class="saved-row${state.presetId === t.id ? " active" : ""}">
                        <button type="button" class="saved-load" data-load-saved="${escapeHtml(t.id)}">
                            <span class="mini-dots">
                                <i style="background:${t.bg}"></i>
                                <i style="background:${t.accent}"></i>
                                <i style="background:${t.secondary}"></i>
                            </span>
                            <span class="saved-name">${escapeHtml(t.name)}</span>
                        </button>
                        <button type="button" class="saved-del" data-del-saved="${escapeHtml(t.id)}" title="Delete">✕</button>
                    </div>`
                    )
                    .join("")}
            </div>`
            : "";

        const colorRow = (key, label, sub) => `
            <div class="c-row">
                <div class="c-info">
                    <div class="c-label">${label}</div>
                    <div class="c-sub">${sub}</div>
                </div>
                <div class="c-ctrl">
                    <input type="text" class="hex-in" data-hex="${key}" value="${escapeHtml(state[key])}" maxlength="7" spellcheck="false" />
                    <label class="swatch-pick" style="background:${escapeHtml(state[key])}">
                        <input type="color" data-color="${key}" value="${escapeHtml(state[key])}" />
                    </label>
                </div>
            </div>`;

        shadow.innerHTML = `
            <style>
                :host {
                    all: initial;
                    position: fixed;
                    inset: 0;
                    z-index: 2147483003;
                    pointer-events: none;
                    font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                    -webkit-font-smoothing: antialiased;
                }
                *, *::before, *::after { box-sizing: border-box; }
                @keyframes tsIn {
                    from { opacity: 0; transform: translateX(14px) scale(0.985); }
                    to { opacity: 1; transform: translateX(0) scale(1); }
                }
                .drawer {
                    position: fixed;
                    top: 56px;
                    right: 20px;
                    width: min(410px, calc(100vw - 24px));
                    max-height: calc(100vh - 76px);
                    display: flex;
                    flex-direction: column;
                    border-radius: 20px;
                    background:
                        radial-gradient(340px 140px at 12% 0%, rgba(123, 91, 245, 0.24), transparent 72%),
                        rgba(16, 14, 32, 0.94);
                    backdrop-filter: blur(26px) saturate(1.4);
                    -webkit-backdrop-filter: blur(26px) saturate(1.4);
                    border: 1px solid rgba(167, 139, 250, 0.22);
                    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                    color: #f4f3ff;
                    overflow: hidden;
                    pointer-events: auto;
                    animation: tsIn 180ms cubic-bezier(0.16, 1, 0.3, 1);
                }
                .hd {
                    padding: 16px 18px 10px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                }
                .hd-left { display: flex; align-items: center; gap: 10px; }
                .hd-badge {
                    width: 34px;
                    height: 34px;
                    border-radius: 10px;
                    background: rgba(123, 91, 245, 0.22);
                    border: 1px solid rgba(167, 139, 250, 0.38);
                    color: #d8ccff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .hd-title { font-size: 15px; font-weight: 700; color: #fff; line-height: 1.2; }
                .hd-sub { font-size: 11px; color: rgba(255, 255, 255, 0.48); margin-top: 1px; }
                .close-btn {
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                    color: rgba(255, 255, 255, 0.7);
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    transition: background 140ms ease, color 140ms ease;
                }
                .close-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
                .tabs {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    padding: 0 14px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                }
                .tab {
                    border: 0;
                    border-bottom: 2px solid transparent;
                    margin-bottom: -1px;
                    padding: 9px 6px;
                    background: transparent;
                    color: rgba(255, 255, 255, 0.5);
                    font-size: 12.5px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: color 140ms ease, border-color 140ms ease;
                }
                .tab:hover { color: rgba(255, 255, 255, 0.88); }
                .tab.active { color: #fff; border-bottom-color: #7b5bf5; }
                .body {
                    flex: 1 1 auto;
                    min-height: 0;
                    overflow-y: auto;
                    padding: 14px 16px;
                    display: flex;
                    flex-direction: column;
                    gap: 12px;
                    scrollbar-width: none;
                }
                .body::-webkit-scrollbar { display: none; }
                .sec-hd {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    font-size: 10.5px;
                    font-weight: 800;
                    letter-spacing: 0.07em;
                    text-transform: uppercase;
                    color: rgba(255, 255, 255, 0.42);
                    margin-top: 2px;
                }

                /* Layout Cards + Wireframes */
                .layout-list { display: flex; flex-direction: column; gap: 9px; }
                .layout-card {
                    padding: 10px 11px;
                    border-radius: 14px;
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(255, 255, 255, 0.03);
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    text-align: left;
                    font-family: inherit;
                    color: inherit;
                    cursor: pointer;
                    transition: border-color 150ms ease, background 150ms ease, transform 140ms ease;
                }
                .layout-card:hover {
                    background: rgba(255, 255, 255, 0.06);
                    border-color: rgba(167, 139, 250, 0.42);
                }
                .layout-card.active {
                    background: rgba(123, 91, 245, 0.14);
                    border-color: rgba(167, 139, 250, 0.68);
                    box-shadow: 0 6px 20px rgba(123, 91, 245, 0.2);
                }
                .layout-info { flex: 1; min-width: 0; }
                .layout-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
                .layout-name { font-size: 13px; font-weight: 700; color: #fff; }
                .layout-badge {
                    padding: 2px 7px;
                    border-radius: 999px;
                    background: rgba(255, 255, 255, 0.08);
                    color: rgba(255, 255, 255, 0.65);
                    font-size: 10px;
                    font-weight: 700;
                }
                .layout-card.active .layout-badge {
                    background: rgba(123, 91, 245, 0.3);
                    color: #d8ccff;
                }
                .layout-desc { font-size: 11px; color: rgba(255, 255, 255, 0.52); line-height: 1.38; margin-top: 3px; }

                .wf {
                    width: 74px;
                    height: 48px;
                    border-radius: 8px;
                    background: #0b0918;
                    border: 1px solid rgba(255, 255, 255, 0.12);
                    padding: 4px;
                    flex: 0 0 auto;
                    display: flex;
                    gap: 4px;
                    position: relative;
                    overflow: hidden;
                }
                .wf-side {
                    width: 10px;
                    border-radius: 4px;
                    background: rgba(255, 255, 255, 0.1);
                    display: flex;
                    flex-direction: column;
                    gap: 3px;
                    padding: 3px 2px;
                }
                .wf-side i { height: 4px; border-radius: 2px; background: rgba(167, 139, 250, 0.6); display: block; }
                .wf-main { flex: 1; display: flex; flex-direction: column; gap: 4px; }
                .wf-hero { flex: 1.2; border-radius: 4px; background: linear-gradient(135deg, rgba(123, 91, 245, 0.42), rgba(255, 255, 255, 0.08)); }
                .wf-row { display: flex; gap: 3px; height: 14px; }
                .wf-row span { flex: 1; border-radius: 3px; background: rgba(255, 255, 255, 0.14); }
                .wf-nf { flex-direction: column; }
                .wf-nf .wf-top { display: flex; gap: 3px; height: 5px; }
                .wf-nf .wf-top i { width: 12px; border-radius: 99px; background: #e50914; display: block; }
                .wf-nf .wf-top i:not(:first-child) { background: rgba(255, 255, 255, 0.22); }
                .wf-nf .wf-hero { background: linear-gradient(135deg, rgba(229, 9, 20, 0.45), rgba(255, 255, 255, 0.06)); }
                .wf-atv { flex-direction: column; }
                .wf-atv .wf-row span { border-radius: 5px; }
                .wf-atv .wf-dock {
                    position: absolute;
                    bottom: 3px;
                    left: 50%;
                    transform: translateX(-50%);
                    display: flex;
                    gap: 3px;
                    padding: 2px 5px;
                    border-radius: 99px;
                    background: rgba(255, 255, 255, 0.22);
                    border: 1px solid rgba(255, 255, 255, 0.3);
                }
                .wf-atv .wf-dock i { width: 5px; height: 5px; border-radius: 50%; background: #fff; display: block; }

                .pair-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    padding: 8px 11px;
                    border-radius: 11px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    font-size: 11.5px;
                    color: rgba(255, 255, 255, 0.78);
                }
                .seg-group { display: flex; flex-direction: column; gap: 6px; }
                .seg-lbl { font-size: 11.5px; font-weight: 600; color: rgba(255, 255, 255, 0.85); }
                .seg-pills { display: flex; flex-wrap: wrap; gap: 5px; }
                .seg-pill {
                    flex: 1 1 auto;
                    height: 28px;
                    padding: 0 9px;
                    border-radius: 8px;
                    border: 1px solid rgba(255, 255, 255, 0.09);
                    background: rgba(255, 255, 255, 0.04);
                    color: rgba(255, 255, 255, 0.65);
                    font-size: 11px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: all 140ms ease;
                }
                .seg-pill:hover { color: #fff; background: rgba(255, 255, 255, 0.1); }
                .seg-pill.on {
                    background: #7b5bf5;
                    border-color: rgba(167, 139, 250, 0.6);
                    color: #fff;
                }

                /* Color Presets */
                .preset-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
                .preset-card {
                    padding: 10px;
                    border-radius: 13px;
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(255, 255, 255, 0.03);
                    text-align: left;
                    font-family: inherit;
                    color: inherit;
                    cursor: pointer;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    transition: border-color 150ms ease, background 150ms ease, transform 140ms ease;
                }
                .preset-card:hover {
                    background: rgba(255, 255, 255, 0.06);
                    border-color: rgba(167, 139, 250, 0.4);
                    transform: translateY(-1px);
                }
                .preset-card.active {
                    background: rgba(123, 91, 245, 0.14);
                    border-color: rgba(167, 139, 250, 0.65);
                    box-shadow: 0 6px 18px rgba(123, 91, 245, 0.2);
                }
                .swatch-bar {
                    display: grid;
                    grid-template-columns: 1.4fr 1.2fr 1fr 0.7fr;
                    height: 22px;
                    border-radius: 7px;
                    overflow: hidden;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                }
                .preset-meta { display: flex; flex-direction: column; gap: 1px; }
                .preset-name { font-size: 12.5px; font-weight: 700; color: #fff; }
                .preset-tag { font-size: 10.5px; color: rgba(255, 255, 255, 0.46); }
                .preset-card.active .preset-tag { color: #c7b8ff; font-weight: 600; }

                .saved-list { display: flex; flex-direction: column; gap: 6px; }
                .saved-row {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    padding: 6px 8px;
                    border-radius: 10px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                }
                .saved-row.active { border-color: rgba(167, 139, 250, 0.55); background: rgba(123, 91, 245, 0.12); }
                .saved-load {
                    flex: 1;
                    min-width: 0;
                    border: 0;
                    background: transparent;
                    color: #fff;
                    font-family: inherit;
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    cursor: pointer;
                    text-align: left;
                }
                .mini-dots { display: inline-flex; gap: 3px; }
                .mini-dots i { width: 11px; height: 11px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.2); display: block; }
                .saved-name { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .saved-del {
                    border: 0;
                    background: transparent;
                    color: rgba(255, 255, 255, 0.4);
                    cursor: pointer;
                    padding: 2px 6px;
                    border-radius: 6px;
                    font-size: 11px;
                }
                .saved-del:hover { color: #fca5a5; background: rgba(239, 68, 68, 0.16); }

                /* Customize controls */
                .c-group {
                    border-radius: 14px;
                    background: rgba(255, 255, 255, 0.03);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    overflow: hidden;
                }
                .c-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    padding: 10px 12px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.055);
                }
                .c-row:last-child { border-bottom: 0; }
                .c-info { min-width: 0; }
                .c-label { font-size: 12.5px; font-weight: 600; color: #fff; }
                .c-sub { font-size: 10.5px; color: rgba(255, 255, 255, 0.45); margin-top: 1px; }
                .c-ctrl { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
                .hex-in {
                    width: 72px;
                    height: 28px;
                    padding: 0 7px;
                    border-radius: 7px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(0, 0, 0, 0.32);
                    color: rgba(255, 255, 255, 0.88);
                    font-family: ui-monospace, Consolas, monospace;
                    font-size: 11.5px;
                    text-align: center;
                    outline: none;
                }
                .hex-in:focus { border-color: #7b5bf5; }
                .swatch-pick {
                    width: 28px;
                    height: 28px;
                    border-radius: 8px;
                    border: 1px solid rgba(255, 255, 255, 0.22);
                    cursor: pointer;
                    position: relative;
                    overflow: hidden;
                    display: block;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
                }
                .swatch-pick input[type="color"] {
                    position: absolute;
                    inset: -6px;
                    width: 42px;
                    height: 42px;
                    opacity: 0;
                    cursor: pointer;
                }
                .slider-row {
                    padding: 10px 12px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.055);
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                }
                .slider-row:last-child { border-bottom: 0; }
                .slider-top { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; color: #fff; }
                .slider-val { font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #c7b8ff; }
                input[type="range"] { width: 100%; accent-color: #7b5bf5; cursor: pointer; }
                .sw {
                    width: 38px;
                    height: 22px;
                    border-radius: 999px;
                    border: 0;
                    background: rgba(255, 255, 255, 0.15);
                    position: relative;
                    cursor: pointer;
                    flex: 0 0 auto;
                    transition: background 160ms ease;
                }
                .sw::after {
                    content: "";
                    position: absolute;
                    top: 3px;
                    left: 3px;
                    width: 16px;
                    height: 16px;
                    border-radius: 50%;
                    background: #fff;
                    transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
                }
                .sw.on { background: #7b5bf5; }
                .sw.on::after { transform: translateX(16px); }

                .save-box { display: flex; gap: 7px; }
                .save-in {
                    flex: 1;
                    height: 34px;
                    padding: 0 11px;
                    border-radius: 10px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(0, 0, 0, 0.3);
                    color: #fff;
                    font-size: 12px;
                    font-family: inherit;
                    outline: none;
                }
                .save-in:focus { border-color: #7b5bf5; }
                .save-btn {
                    height: 34px;
                    padding: 0 14px;
                    border-radius: 10px;
                    border: 0;
                    background: #7b5bf5;
                    color: #fff;
                    font-size: 12px;
                    font-weight: 700;
                    font-family: inherit;
                    cursor: pointer;
                }
                .save-btn:hover { filter: brightness(1.1); }

                .foot {
                    padding: 11px 16px 14px;
                    border-top: 1px solid rgba(255, 255, 255, 0.07);
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                }
                .foot-left { display: flex; gap: 6px; }
                .f-btn {
                    height: 30px;
                    padding: 0 11px;
                    border-radius: 8px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                    color: rgba(255, 255, 255, 0.82);
                    font-size: 11.5px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: background 140ms ease, color 140ms ease;
                }
                .f-btn:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
                .f-btn.reset:hover { background: rgba(239, 68, 68, 0.18); border-color: rgba(248, 113, 113, 0.4); color: #fca5a5; }
                .status {
                    font-size: 11px;
                    font-weight: 600;
                    color: #6ee7b7;
                    text-align: center;
                    padding: 0 16px 6px;
                }
            </style>
            <div class="drawer" id="ts-drawer">
                <div class="hd">
                    <div class="hd-left">
                        <div class="hd-badge">${ICON_PALETTE}</div>
                        <div>
                            <div class="hd-title">Theme Studio</div>
                            <div class="hd-sub">Layouts, presets &amp; live custom colors</div>
                        </div>
                    </div>
                    <button type="button" class="close-btn" id="ts-close" title="Close (Esc)">${ICON_CLOSE}</button>
                </div>
                <div class="tabs">
                    <button type="button" class="tab${activeTab === "layouts" ? " active" : ""}" data-tab="layouts">Layouts</button>
                    <button type="button" class="tab${activeTab === "presets" ? " active" : ""}" data-tab="presets">Colors</button>
                    <button type="button" class="tab${activeTab === "customize" ? " active" : ""}" data-tab="customize">Customize</button>
                </div>
                <div class="body">
                    ${
                        activeTab === "layouts"
                            ? `
                            <div class="sec-hd"><span>App Layouts</span><span>Plugin-Safe</span></div>
                            <div class="layout-list">${layoutCards}</div>
                            <div class="pair-row">
                                <span>Auto-pair signature colors with layout</span>
                                <button type="button" class="sw${pairColorsOnLayout ? " on" : ""}" id="ts-pair"></button>
                            </div>
                            ${customBuilderHtml}`
                            : activeTab === "presets"
                            ? `
                            <div class="sec-hd"><span>Curated Color Presets</span><span>${COLOR_PRESETS.length}</span></div>
                            <div class="preset-grid">${presetCards}</div>
                            ${savedCards}`
                            : `
                            <div class="sec-hd"><span>Colors</span><span>Live</span></div>
                            <div class="c-group">
                                ${colorRow("accent", "Accent Color", "Buttons, toggles, active glow")}
                                ${colorRow("secondary", "Secondary Accent", "Action & highlight badges")}
                                ${colorRow("bg", "Main Background", "App canvas & pages")}
                                ${colorRow("surface", "Surface & Cards", "Panels, popups & search bar")}
                                ${colorRow("text", "Primary Text", "Headings & titles")}
                                ${colorRow("muted", "Muted Text", "Subtitles & metadata")}
                            </div>
                            <div class="sec-hd"><span>Shape &amp; Atmosphere</span><span>Style</span></div>
                            <div class="c-group">
                                <div class="slider-row">
                                    <div class="slider-top"><span>Corner Roundness</span><span class="slider-val" id="ts-rad-val">${state.radius}px</span></div>
                                    <input type="range" id="ts-rad" min="0" max="24" value="${state.radius}" />
                                </div>
                                <div class="slider-row">
                                    <div class="slider-top"><span>Glass Blur</span><span class="slider-val" id="ts-blur-val">${state.blur}px</span></div>
                                    <input type="range" id="ts-blur" min="0" max="28" value="${state.blur}" />
                                </div>
                                <div class="c-row">
                                    <div class="c-info">
                                        <div class="c-label">Ambient Top Glow</div>
                                        <div class="c-sub">Soft accent aura at top of app</div>
                                    </div>
                                    <button type="button" class="sw${state.ambientGlow ? " on" : ""}" id="ts-glow"></button>
                                </div>
                            </div>
                            <div class="sec-hd"><span>Save Full Theme (Layout + Colors)</span><span>Local</span></div>
                            <div class="save-box">
                                <input type="text" class="save-in" id="ts-save-name" placeholder="Name your theme..." maxlength="24" />
                                <button type="button" class="save-btn" id="ts-save-btn">Save</button>
                            </div>`
                    }
                </div>
                ${statusFlash ? `<div class="status">${escapeHtml(statusFlash)}</div>` : ""}
                <div class="foot">
                    <div class="foot-left">
                        <button type="button" class="f-btn" id="ts-export" title="Copy theme JSON">Export</button>
                        <button type="button" class="f-btn" id="ts-import" title="Paste theme JSON">Import</button>
                    </div>
                    <button type="button" class="f-btn reset" id="ts-reset">Reset All</button>
                </div>
            </div>
        `;

        shadow.getElementById("ts-close")?.addEventListener("click", closeDrawer);

        shadow.querySelectorAll(".tab").forEach((t) => {
            t.addEventListener("click", () => {
                const next = t.getAttribute("data-tab");
                if (next === "layouts" || next === "presets" || next === "customize") {
                    activeTab = next;
                    renderDrawer();
                }
            });
        });

        shadow.querySelectorAll("[data-layout]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-layout");
                const found = LAYOUT_PRESETS.find((x) => x.id === id);
                if (found) applyLayoutPreset(found);
            });
        });

        shadow.getElementById("ts-pair")?.addEventListener("click", () => {
            pairColorsOnLayout = !pairColorsOnLayout;
            renderDrawer();
        });

        shadow.querySelectorAll("[data-lkey]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const key = btn.getAttribute("data-lkey");
                const val = btn.getAttribute("data-lval");
                if (key && val) updateLayoutField(key, val);
            });
        });

        shadow.querySelectorAll("[data-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-preset");
                const found = COLOR_PRESETS.find((x) => x.id === id);
                if (found) applyColorPreset(found);
            });
        });

        shadow.querySelectorAll("[data-load-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-load-saved");
                const found = savedThemes.find((x) => x.id === id);
                if (found) {
                    state = { ...DEFAULT_THEME, ...found, presetId: found.id };
                    saveState();
                    applyLiveTheme();
                    renderDrawer();
                }
            });
        });

        shadow.querySelectorAll("[data-del-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-del-saved");
                savedThemes = savedThemes.filter((x) => x.id !== id);
                persistSavedThemes();
                renderDrawer();
            });
        });

        shadow.querySelectorAll("[data-color]").forEach((inp) => {
            inp.addEventListener("input", () => {
                const key = inp.getAttribute("data-color");
                const val = inp.value;
                updateField(key, val);
                const swatch = inp.parentElement;
                if (swatch) swatch.style.background = val;
                const hex = shadow.querySelector(`[data-hex="${key}"]`);
                if (hex) hex.value = val;
            });
        });

        shadow.querySelectorAll("[data-hex]").forEach((inp) => {
            const stopKey = (e) => { if (e.key !== "Escape") e.stopPropagation(); };
            inp.addEventListener("keydown", stopKey);
            inp.addEventListener("input", () => {
                const key = inp.getAttribute("data-hex");
                const v = inp.value.trim();
                if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    updateField(key, v);
                    const picker = shadow.querySelector(`[data-color="${key}"]`);
                    if (picker) {
                        picker.value = v;
                        if (picker.parentElement) picker.parentElement.style.background = v;
                    }
                }
            });
        });

        const radIn = shadow.getElementById("ts-rad");
        radIn?.addEventListener("input", () => {
            const v = Number(radIn.value);
            updateField("radius", v);
            const lbl = shadow.getElementById("ts-rad-val");
            if (lbl) lbl.textContent = `${v}px`;
        });

        const blurIn = shadow.getElementById("ts-blur");
        blurIn?.addEventListener("input", () => {
            const v = Number(blurIn.value);
            updateField("blur", v);
            const lbl = shadow.getElementById("ts-blur-val");
            if (lbl) lbl.textContent = `${v}px`;
        });

        shadow.getElementById("ts-glow")?.addEventListener("click", () => {
            updateField("ambientGlow", !state.ambientGlow);
            renderDrawer();
        });

        const saveNameIn = shadow.getElementById("ts-save-name");
        if (saveNameIn) {
            saveNameIn.addEventListener("keydown", (e) => {
                if (e.key !== "Escape") e.stopPropagation();
                if (e.key === "Enter") shadow.getElementById("ts-save-btn")?.click();
            });
        }

        shadow.getElementById("ts-save-btn")?.addEventListener("click", () => {
            const name = (saveNameIn?.value || "").trim() || `Custom ${savedThemes.length + 1}`;
            const id = `saved-${Date.now()}`;
            savedThemes.unshift({ ...state, id, name });
            state.presetId = id;
            persistSavedThemes();
            saveState();
            activeTab = "presets";
            flashStatus(`Saved "${name}"`);
        });

        shadow.getElementById("ts-export")?.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(JSON.stringify(state));
                flashStatus("Theme + Layout JSON copied!");
            } catch {
                flashStatus("Could not copy to clipboard");
            }
        });

        shadow.getElementById("ts-import")?.addEventListener("click", async () => {
            try {
                const text = await navigator.clipboard.readText();
                const parsed = JSON.parse(text);
                if (parsed && parsed.bg && parsed.accent) {
                    state = { ...DEFAULT_THEME, ...parsed, presetId: "custom" };
                    saveState();
                    applyLiveTheme();
                    renderDrawer();
                    flashStatus("Imported theme & layout!");
                } else {
                    flashStatus("Clipboard does not contain a valid theme");
                }
            } catch {
                flashStatus("Copy a Theme Studio JSON first");
            }
        });

        shadow.getElementById("ts-reset")?.addEventListener("click", () => {
            state = { ...DEFAULT_THEME };
            saveState();
            applyLiveTheme();
            renderDrawer();
            flashStatus("Restored iMBerio Classic Default");
        });
    }

    function onKeyDown(e) {
        if (!alive) return;
        if (e.ctrlKey && e.shiftKey && (e.key === "T" || e.key === "t")) {
            e.preventDefault();
            e.stopPropagation();
            toggleDrawer();
            return;
        }
        if (e.key === "Escape" && drawerOpen) {
            e.stopPropagation();
            closeDrawer();
        }
    }

    function onMouseDown(e) {
        if (!drawerOpen) return;
        const target = e.target;
        const wrap = document.getElementById(BTN_WRAP_ID);
        const host = document.getElementById(DRAWER_HOST_ID);
        if (wrap && target && wrap.contains(target)) return;
        if (host && target && (host === target || host.contains(target))) return;
        closeDrawer();
    }

    function onHashChange() {
        syncRouteFlags();
        setTimeout(mountNavButton, 80);
    }

    window.__imberioThemeStudioCleanup = function () {
        alive = false;
        closeDrawer();
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (navObserver) { try { navObserver.disconnect(); } catch {} navObserver = null; }
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("hashchange", onHashChange);
        document.removeEventListener("mousedown", onMouseDown);
        document.getElementById(LIVE_STYLE_ID)?.remove();
        document.getElementById(BTN_STYLE_ID)?.remove();
        document.getElementById(BTN_WRAP_ID)?.remove();
        delete document.documentElement.dataset.imberioTsPlayer;
        delete document.documentElement.dataset.imberioTsLayout;
    };

    function boot() {
        applyLiveTheme();
        mountNavButton();
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("hashchange", onHashChange);
        document.addEventListener("mousedown", onMouseDown);
        navObserver = new MutationObserver(() => mountNavButton());
        if (document.body) {
            navObserver.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

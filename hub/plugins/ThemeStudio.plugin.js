/**
 * @name Theme Studio
 * @description Flagship full-app UI/UX overhaul studio for iMBerio: centered 3-column studio workspace with live interactive visual preview (Home, Details, Streams, Calendar Upcoming/Shows/Stats & Player + Before/After compare + Hold to Peek), 16 full-experience streaming OS themes, 28 curated color palettes, deep TVTime Calendar inner layout engine (Editorial Grid, Cinema Timeline, Bento Stats, Overlay Show Cards, Glass Pill Tabs), studio-grade Morph Animation engine (gliding active nav pills, Calendar morph tab bar, View Transitions & spring physics), Cinemeta Hero Billboard, 16:9 Continue Watching with logos, Netflix Hover Preview Cards, sculptural Top 10 ranks, Apple TV+ Bottom Episode Shelf & Max Cinema-Split Details.
 * @version 5.0.0
 * @author iiMBdr
 * @default false
 * @changelog Major v5.0.0 Studio Overhaul: redesigned centered 3-column Theme Studio with a live interactive 16:9 visual preview canvas (auto-follows the page you edit, pulses changed areas, includes Before/After split compare & Hold to Peek), clearly ordered 01-06 customization sections with plain-language descriptions, expanded library of 16 full-experience Streaming OS themes & 28 categorized color palettes, deep TVTime Calendar inner UI transformation (Editorial 2-Col Grid, Cinema Timeline, Bento Glass Stats, Overlay Show Cards, Glass Pill Tabs), and a global Morph Animation engine with gliding active nav/tab pills and View Transitions.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/ThemeStudio.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioThemeStudioCleanup === "function") {
        try { window.__imberioThemeStudioCleanup(); } catch {}
    }

    const PLUGIN_ID = "ThemeStudio.plugin.js";
    const STORAGE_KEY = "imberio_theme_studio_state_v5";
    const LEGACY_KEYS = [
        "imberio_theme_studio_state_v4",
        "imberio_theme_studio_state_v3",
        "imberio_theme_studio_state_v2",
        "imberio_theme_studio_state_v1",
    ];
    const SAVED_KEY = "imberio_theme_studio_saved_v1";
    const META_CACHE_KEY = "imberio_ts_cinemeta_cache_v1";

    const LIVE_STYLE_ID = "imberio-theme-studio-live-css";
    const FONT_LINK_ID = "imberio-theme-studio-font-link";
    const BTN_WRAP_ID = "imberio-ts-nav-wrap";
    const BTN_STYLE_ID = "imberio-ts-nav-css";
    const DRAWER_HOST_ID = "imberio-ts-drawer-host";
    const HERO_HOST_ID = "imberio-ts-hero-host";
    const HOVER_HOST_ID = "imberio-ts-hover-host";
    const SHADOW_STYLE_ATTR = "data-imberio-ts-shadow";
    const NAV_MORPH_ATTR = "data-imberio-ts-nav-morph";
    const TVTC_MORPH_ATTR = "data-imberio-ts-tvtc-morph";

    const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
    const HIT_TTL = 12 * 60 * 60 * 1000;
    const MISS_TTL = 2 * 60 * 60 * 1000;

    // ========================================================================
    // STATE SCHEMA (100% BACKWARD-COMPATIBLE WITH v4)
    // ========================================================================
    const DEFAULT_LAYOUT = {
        layoutId: "default",
        navPosition: "left",       // "left" | "left-labeled" | "top" | "bottom" | "autohide"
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

    const DEFAULT_UX = {
        billboardMode: "auto",     // "auto" | "cinemeta" | "hidden"
        billboardStyle: "netflix", // "netflix" | "appletv" | "max"
        billboardSource: "board",  // "board" | "trending-series" | "trending-movies" | "cw"
        cwCardMode: "portrait",    // "portrait" | "landscape" | "landscape-logo"
        hoverPreview: false,
        rankedRows: false,
    };

    const DEFAULT_PAGES = {
        detailsLayout: "default",      // "default" | "wide" | "left" | "compact" | "minimal" | "appletv-shelf" | "cinema-split"
        detailsPanelStyle: "frosted",  // "frosted" | "solid" | "transparent" | "floating"
        detailsCardStyle: "classic",   // "classic" | "cards" | "compact"
        playBtnStyle: "action",        // "action" | "accent" | "white" | "glass"
        buttonShape: "pill",           // "pill" | "rounded" | "sharp"
        detailsBackdrop: "default",    // "default" | "vivid" | "moody"
        // Deep TVTime Calendar Inner UI
        tvtcLayout: "standard",        // "standard" | "grid" | "timeline" | "minimal"
        tvtcTabStyle: "underline",     // "underline" | "pills" | "glass-bar"
        tvtcStatsStyle: "classic",     // "classic" | "bento" | "hero-glass"
        tvtcShowCardStyle: "classic",  // "classic" | "overlay" | "minimal"
        tvtcDensity: "standard",       // "compact" | "standard" | "cinematic"
        tvtcShowsGrid: "auto",         // "dense" | "auto" | "large"
        tvtcBtnStyle: "default",       // "default" | "accent" | "glass"
    };

    const DEFAULT_POLISH = {
        motionStyle: "morph",      // "morph" | "silky" | "snappy" | "off"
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
        surfaceOpacity: 62,
        ambientGlow: false,
        glowIntensity: 24,
        ...DEFAULT_LAYOUT,
        ...DEFAULT_UX,
        ...DEFAULT_PAGES,
        ...DEFAULT_POLISH,
    };

    // ========================================================================
    // 16 FULL-EXPERIENCE STREAMING OS THEMES + CUSTOM STUDIO
    // ========================================================================
    const LAYOUT_PRESETS = [
        {
            id: "default",
            name: "iMBerio Classic",
            badge: "Stock",
            desc: "Authentic iMBerio 5.1 layout: balanced left rail, portrait cards & native details.",
            layout: {
                ...DEFAULT_LAYOUT,
                ...DEFAULT_UX,
                ...DEFAULT_PAGES,
                motionStyle: "morph",
                scrollbarStyle: "default",
                cardBorder: "subtle",
                logoStyle: "default",
                fontFamily: "default",
            },
            pairColorPreset: "default",
        },
        {
            id: "netflix",
            name: "Netflix Cinema",
            badge: "Flagship",
            desc: "Top nav bar, Cinemeta billboard, Top 10 ranks, hover cards, crimson progress & 2-col Grid Calendar.",
            layout: {
                layoutId: "netflix", navPosition: "top", navLabels: "show", topBarStyle: "cinema", searchStyle: "expand",
                contentPadding: "edge", posterStyle: "netflix", posterRadius: 6, posterHover: "bold", posterTitles: "hover",
                progressStyle: "crimson", watchedBadge: "default",
                billboardMode: "cinemeta", billboardStyle: "netflix", billboardSource: "board", cwCardMode: "portrait",
                hoverPreview: true, rankedRows: true,
                detailsLayout: "wide", detailsPanelStyle: "solid", detailsCardStyle: "cards", playBtnStyle: "white",
                buttonShape: "sharp", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "underline", tvtcStatsStyle: "classic", tvtcShowCardStyle: "overlay",
                tvtcDensity: "cinematic", tvtcShowsGrid: "auto", tvtcBtnStyle: "accent",
                motionStyle: "morph", scrollbarStyle: "minimal", cardBorder: "flat", logoStyle: "tinted", fontFamily: "inter",
            },
            pairColorPreset: "crimson",
        },
        {
            id: "appletv",
            name: "Apple TV+ Studio",
            badge: "Editorial",
            desc: "Floating glass bottom dock, 16:9 CW with logos, bottom horizontal Episode shelf, squircles & Bento Calendar.",
            layout: {
                layoutId: "appletv", navPosition: "bottom", navLabels: "show", topBarStyle: "glass", searchStyle: "default",
                contentPadding: "spacious", posterStyle: "squircle", posterRadius: 18, posterHover: "subtle", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "appletv", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: false, rankedRows: false,
                detailsLayout: "appletv-shelf", detailsPanelStyle: "frosted", detailsCardStyle: "cards", playBtnStyle: "white",
                buttonShape: "pill", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "pills", tvtcStatsStyle: "bento", tvtcShowCardStyle: "overlay",
                tvtcDensity: "standard", tvtcShowsGrid: "large", tvtcBtnStyle: "default",
                motionStyle: "silky", scrollbarStyle: "pill", cardBorder: "luminous", logoStyle: "mono", fontFamily: "system",
            },
            pairColorPreset: "apple",
        },
        {
            id: "lumen",
            name: "Lumen Spatial",
            badge: "Glass OS",
            desc: "Labeled frosted glass sidebar, 16:9 CW with logos, Top 10 ranks, hover cards & Glass-Bar Bento Calendar.",
            layout: {
                layoutId: "lumen", navPosition: "left-labeled", navLabels: "show", topBarStyle: "glass", searchStyle: "expand",
                contentPadding: "balanced", posterStyle: "glass", posterRadius: 16, posterHover: "subtle", posterTitles: "hover",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "appletv", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: true,
                detailsLayout: "minimal", detailsPanelStyle: "transparent", detailsCardStyle: "cards", playBtnStyle: "glass",
                buttonShape: "pill", detailsBackdrop: "vivid",
                tvtcLayout: "standard", tvtcTabStyle: "glass-bar", tvtcStatsStyle: "bento", tvtcShowCardStyle: "overlay",
                tvtcDensity: "standard", tvtcShowsGrid: "auto", tvtcBtnStyle: "glass",
                motionStyle: "silky", scrollbarStyle: "hidden", cardBorder: "luminous", logoStyle: "mono", fontFamily: "inter",
            },
            pairColorPreset: "nord",
        },
        {
            id: "max",
            name: "Max Editorial",
            badge: "Theatrical",
            desc: "Full-bleed Cinema-Split right drawer on Details, theatrical Max billboard, Outfit type & Timeline Calendar.",
            layout: {
                layoutId: "max", navPosition: "left", navLabels: "auto", topBarStyle: "cinema", searchStyle: "minimal",
                contentPadding: "spacious", posterStyle: "glass", posterRadius: 10, posterHover: "bold", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "max", billboardSource: "board", cwCardMode: "landscape",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "cinema-split", detailsPanelStyle: "frosted", detailsCardStyle: "cards", playBtnStyle: "accent",
                buttonShape: "rounded", detailsBackdrop: "moody",
                tvtcLayout: "timeline", tvtcTabStyle: "underline", tvtcStatsStyle: "hero-glass", tvtcShowCardStyle: "classic",
                tvtcDensity: "cinematic", tvtcShowsGrid: "auto", tvtcBtnStyle: "accent",
                motionStyle: "morph", scrollbarStyle: "pill", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "outfit",
            },
            pairColorPreset: "max",
        },
        {
            id: "prime",
            name: "Prime Theater",
            badge: "Power Pro",
            desc: "Compact top pill nav, 16:9 CW with logos, hover preview cards, compact Streams & Minimal Pro Calendar.",
            layout: {
                layoutId: "prime", navPosition: "top", navLabels: "show", topBarStyle: "compact", searchStyle: "default",
                contentPadding: "edge", posterStyle: "netflix", posterRadius: 8, posterHover: "subtle", posterTitles: "hover",
                progressStyle: "thick", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "netflix", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "wide", detailsPanelStyle: "solid", detailsCardStyle: "compact", playBtnStyle: "accent",
                buttonShape: "rounded", detailsBackdrop: "default",
                tvtcLayout: "minimal", tvtcTabStyle: "pills", tvtcStatsStyle: "classic", tvtcShowCardStyle: "minimal",
                tvtcDensity: "compact", tvtcShowsGrid: "dense", tvtcBtnStyle: "accent",
                motionStyle: "snappy", scrollbarStyle: "minimal", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "inter",
            },
            pairColorPreset: "prime",
        },
        {
            id: "disney",
            name: "Disney+ Vault",
            badge: "Sapphire",
            desc: "Top pill nav, centered sapphire billboard, 16:9 CW + logos, squircle cards & 2-Col Bento Calendar.",
            layout: {
                layoutId: "disney", navPosition: "top", navLabels: "show", topBarStyle: "glass", searchStyle: "expand",
                contentPadding: "spacious", posterStyle: "squircle", posterRadius: 14, posterHover: "bold", posterTitles: "hover",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "appletv", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "wide", detailsPanelStyle: "frosted", detailsCardStyle: "cards", playBtnStyle: "accent",
                buttonShape: "rounded", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "pills", tvtcStatsStyle: "bento", tvtcShowCardStyle: "overlay",
                tvtcDensity: "standard", tvtcShowsGrid: "large", tvtcBtnStyle: "accent",
                motionStyle: "silky", scrollbarStyle: "pill", cardBorder: "luminous", logoStyle: "tinted", fontFamily: "poppins",
            },
            pairColorPreset: "disney",
        },
        {
            id: "crunchy",
            name: "Crunchyroll",
            badge: "Anime",
            desc: "Vibrant sunset orange, Top 10 ranked rows, bold zoom posters, Max Split Details & 2-Col Grid Calendar.",
            layout: {
                layoutId: "crunchy", navPosition: "top", navLabels: "show", topBarStyle: "cinema", searchStyle: "default",
                contentPadding: "edge", posterStyle: "netflix", posterRadius: 6, posterHover: "bold", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "netflix", billboardSource: "trending-series", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: true,
                detailsLayout: "cinema-split", detailsPanelStyle: "solid", detailsCardStyle: "cards", playBtnStyle: "accent",
                buttonShape: "sharp", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "underline", tvtcStatsStyle: "bento", tvtcShowCardStyle: "classic",
                tvtcDensity: "standard", tvtcShowsGrid: "auto", tvtcBtnStyle: "accent",
                motionStyle: "snappy", scrollbarStyle: "accent", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "outfit",
            },
            pairColorPreset: "crunchy",
        },
        {
            id: "plex",
            name: "Plex Media Hub",
            badge: "Amber Pro",
            desc: "Labeled glass sidebar, warm Plex amber glow, 16:9 CW, compact pro details & Cinema Timeline Calendar.",
            layout: {
                layoutId: "plex", navPosition: "left-labeled", navLabels: "show", topBarStyle: "compact", searchStyle: "default",
                contentPadding: "balanced", posterStyle: "default", posterRadius: 10, posterHover: "subtle", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "netflix", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "wide", detailsPanelStyle: "frosted", detailsCardStyle: "compact", playBtnStyle: "accent",
                buttonShape: "rounded", detailsBackdrop: "default",
                tvtcLayout: "timeline", tvtcTabStyle: "pills", tvtcStatsStyle: "bento", tvtcShowCardStyle: "classic",
                tvtcDensity: "compact", tvtcShowsGrid: "dense", tvtcBtnStyle: "accent",
                motionStyle: "morph", scrollbarStyle: "pill", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "inter",
            },
            pairColorPreset: "espresso",
        },
        {
            id: "oled",
            name: "OLED Gallery",
            badge: "Pure #000",
            desc: "Pitch-black #000000 canvas, auto-hide edge rail, hidden billboard, pure poster wall & Minimal Calendar.",
            layout: {
                layoutId: "oled", navPosition: "autohide", navLabels: "icons", topBarStyle: "cinema", searchStyle: "minimal",
                contentPadding: "edge", posterStyle: "netflix", posterRadius: 10, posterHover: "bold", posterTitles: "hidden",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "hidden", billboardStyle: "max", billboardSource: "board", cwCardMode: "portrait",
                hoverPreview: false, rankedRows: false,
                detailsLayout: "wide", detailsPanelStyle: "solid", detailsCardStyle: "compact", playBtnStyle: "accent",
                buttonShape: "rounded", detailsBackdrop: "moody",
                tvtcLayout: "minimal", tvtcTabStyle: "underline", tvtcStatsStyle: "classic", tvtcShowCardStyle: "minimal",
                tvtcDensity: "compact", tvtcShowsGrid: "dense", tvtcBtnStyle: "accent",
                motionStyle: "snappy", scrollbarStyle: "minimal", cardBorder: "flat", logoStyle: "tinted", fontFamily: "default",
            },
            pairColorPreset: "oled",
        },
        {
            id: "vision",
            name: "visionOS Glass",
            badge: "Spatial",
            desc: "Ultra-frosted floating dock, 20px squircles, Apple Bottom Shelf, silky spring morphs & Hero-Glass Calendar.",
            layout: {
                layoutId: "vision", navPosition: "bottom", navLabels: "show", topBarStyle: "glass", searchStyle: "expand",
                contentPadding: "spacious", posterStyle: "squircle", posterRadius: 20, posterHover: "subtle", posterTitles: "hover",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "appletv", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "appletv-shelf", detailsPanelStyle: "transparent", detailsCardStyle: "cards", playBtnStyle: "glass",
                buttonShape: "pill", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "glass-bar", tvtcStatsStyle: "hero-glass", tvtcShowCardStyle: "overlay",
                tvtcDensity: "cinematic", tvtcShowsGrid: "large", tvtcBtnStyle: "glass",
                motionStyle: "silky", scrollbarStyle: "hidden", cardBorder: "luminous", logoStyle: "mono", fontFamily: "system",
            },
            pairColorPreset: "platinum",
        },
        {
            id: "letterbox",
            name: "Letterboxd Noir",
            badge: "Critic",
            desc: "Film-critic slate & emerald accents, Left-Flip Details layout, crisp sharp posters & Timeline Calendar.",
            layout: {
                layoutId: "letterbox", navPosition: "top", navLabels: "show", topBarStyle: "compact", searchStyle: "minimal",
                contentPadding: "balanced", posterStyle: "flat", posterRadius: 4, posterHover: "subtle", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "max", billboardSource: "trending-movies", cwCardMode: "portrait",
                hoverPreview: true, rankedRows: true,
                detailsLayout: "left", detailsPanelStyle: "solid", detailsCardStyle: "compact", playBtnStyle: "accent",
                buttonShape: "sharp", detailsBackdrop: "moody",
                tvtcLayout: "timeline", tvtcTabStyle: "underline", tvtcStatsStyle: "classic", tvtcShowCardStyle: "classic",
                tvtcDensity: "compact", tvtcShowsGrid: "dense", tvtcBtnStyle: "accent",
                motionStyle: "snappy", scrollbarStyle: "minimal", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "inter",
            },
            pairColorPreset: "emerald",
        },
        {
            id: "mubi",
            name: "MUBI Arthouse",
            badge: "Cinema",
            desc: "Auto-hide gallery rail, sharp 2px brutalist cinema cards, Space Grotesk type, Split Details & Grid Calendar.",
            layout: {
                layoutId: "mubi", navPosition: "autohide", navLabels: "icons", topBarStyle: "cinema", searchStyle: "minimal",
                contentPadding: "spacious", posterStyle: "flat", posterRadius: 2, posterHover: "bold", posterTitles: "hover",
                progressStyle: "accent", watchedBadge: "hidden",
                billboardMode: "cinemeta", billboardStyle: "max", billboardSource: "trending-movies", cwCardMode: "landscape",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "cinema-split", detailsPanelStyle: "solid", detailsCardStyle: "cards", playBtnStyle: "white",
                buttonShape: "sharp", detailsBackdrop: "moody",
                tvtcLayout: "grid", tvtcTabStyle: "underline", tvtcStatsStyle: "hero-glass", tvtcShowCardStyle: "overlay",
                tvtcDensity: "cinematic", tvtcShowsGrid: "large", tvtcBtnStyle: "default",
                motionStyle: "morph", scrollbarStyle: "minimal", cardBorder: "flat", logoStyle: "mono", fontFamily: "space",
            },
            pairColorPreset: "max",
        },
        {
            id: "cyber",
            name: "Cyber Neon 2077",
            badge: "Synth",
            desc: "Labeled neon glass sidebar, electric magenta & cyan glow, Top 10 ranks, hover cards & Glass-Bar Calendar.",
            layout: {
                layoutId: "cyber", navPosition: "left-labeled", navLabels: "show", topBarStyle: "glass", searchStyle: "expand",
                contentPadding: "edge", posterStyle: "glass", posterRadius: 8, posterHover: "bold", posterTitles: "hover",
                progressStyle: "thick", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "netflix", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: true,
                detailsLayout: "wide", detailsPanelStyle: "frosted", detailsCardStyle: "cards", playBtnStyle: "accent",
                buttonShape: "sharp", detailsBackdrop: "vivid",
                tvtcLayout: "grid", tvtcTabStyle: "glass-bar", tvtcStatsStyle: "bento", tvtcShowCardStyle: "overlay",
                tvtcDensity: "standard", tvtcShowsGrid: "auto", tvtcBtnStyle: "accent",
                motionStyle: "morph", scrollbarStyle: "accent", cardBorder: "luminous", logoStyle: "tinted", fontFamily: "space",
            },
            pairColorPreset: "cyber",
        },
        {
            id: "royalgold",
            name: "Royal Gold VIP",
            badge: "Luxury",
            desc: "Obsidian & champagne gold dock, squircle posters, Apple Bottom Shelf & Bento Luxury Calendar.",
            layout: {
                layoutId: "royalgold", navPosition: "bottom", navLabels: "show", topBarStyle: "cinema", searchStyle: "expand",
                contentPadding: "spacious", posterStyle: "squircle", posterRadius: 16, posterHover: "subtle", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "max", billboardSource: "board", cwCardMode: "landscape-logo",
                hoverPreview: true, rankedRows: false,
                detailsLayout: "appletv-shelf", detailsPanelStyle: "frosted", detailsCardStyle: "cards", playBtnStyle: "accent",
                buttonShape: "pill", detailsBackdrop: "moody",
                tvtcLayout: "timeline", tvtcTabStyle: "pills", tvtcStatsStyle: "bento", tvtcShowCardStyle: "overlay",
                tvtcDensity: "cinematic", tvtcShowsGrid: "large", tvtcBtnStyle: "accent",
                motionStyle: "silky", scrollbarStyle: "accent", cardBorder: "luminous", logoStyle: "tinted", fontFamily: "outfit",
            },
            pairColorPreset: "gold",
        },
        {
            id: "matcha",
            name: "Matcha Zen",
            badge: "Calm",
            desc: "Labeled sage glass sidebar, organic calm matcha green, soft 16px curves & serene Hero-Glass Calendar.",
            layout: {
                layoutId: "matcha", navPosition: "left-labeled", navLabels: "show", topBarStyle: "glass", searchStyle: "minimal",
                contentPadding: "spacious", posterStyle: "squircle", posterRadius: 16, posterHover: "subtle", posterTitles: "always",
                progressStyle: "accent", watchedBadge: "accent",
                billboardMode: "cinemeta", billboardStyle: "appletv", billboardSource: "board", cwCardMode: "landscape",
                hoverPreview: false, rankedRows: false,
                detailsLayout: "minimal", detailsPanelStyle: "transparent", detailsCardStyle: "cards", playBtnStyle: "glass",
                buttonShape: "pill", detailsBackdrop: "default",
                tvtcLayout: "standard", tvtcTabStyle: "glass-bar", tvtcStatsStyle: "hero-glass", tvtcShowCardStyle: "minimal",
                tvtcDensity: "standard", tvtcShowsGrid: "auto", tvtcBtnStyle: "glass",
                motionStyle: "silky", scrollbarStyle: "pill", cardBorder: "subtle", logoStyle: "tinted", fontFamily: "poppins",
            },
            pairColorPreset: "matcha",
        },
        {
            id: "custom",
            name: "Custom Studio",
            badge: "Your Mix",
            desc: "Mix any nav bar, hero billboard, 16:9 CW, hover cards, Details, Calendar inner view, morph & colors.",
            layout: { layoutId: "custom" },
            pairColorPreset: null,
        },
    ];

    // ========================================================================
    // 28 CURATED COLOR PALETTES (6 GROUPS)
    // ========================================================================
    const COLOR_PRESETS = [
        // Cinema (7)
        { id: "default",  name: "iMBerio Blueberry", group: "Cinema", bg: "#0c0b11", bg2: "#1a173e", surface: "#18152b", modalBg: "#0f0d20", accent: "#7b5bf5", secondary: "#22b365", notice: "#f6c700", text: "#f4f3ff", muted: "#b8b2cc", radius: 12, blur: 16, surfaceOpacity: 62, ambientGlow: false, glowIntensity: 20 },
        { id: "crimson",  name: "Netflix Crimson",   group: "Cinema", bg: "#0a0a0a", bg2: "#16090b", surface: "#181416", modalBg: "#120e10", accent: "#e50914", secondary: "#f59e0b", notice: "#e50914", text: "#f8f8f8", muted: "#a39396", radius: 8,  blur: 16, surfaceOpacity: 72, ambientGlow: true,  glowIntensity: 20 },
        { id: "apple",    name: "Apple Midnight",    group: "Cinema", bg: "#090a0f", bg2: "#141824", surface: "#1b1f2e", modalBg: "#131622", accent: "#0a84ff", secondary: "#30d158", notice: "#64d2ff", text: "#f5f7fa", muted: "#9aa4b8", radius: 16, blur: 24, surfaceOpacity: 56, ambientGlow: true,  glowIntensity: 22 },
        { id: "max",      name: "Max Cobalt",        group: "Cinema", bg: "#070916", bg2: "#121a3d", surface: "#141a33", modalBg: "#0c1024", accent: "#3b82f6", secondary: "#eab308", notice: "#60a5fa", text: "#f5f8ff", muted: "#8f9ec2", radius: 10, blur: 20, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 26 },
        { id: "prime",    name: "Prime Slate",       group: "Cinema", bg: "#090e16", bg2: "#101e2e", surface: "#132030", modalBg: "#0d1622", accent: "#00a8e1", secondary: "#f59e0b", notice: "#38bdf8", text: "#f0f9ff", muted: "#8ca4bc", radius: 10, blur: 16, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 22 },
        { id: "disney",   name: "Disney Deep Blue",  group: "Cinema", bg: "#060b1c", bg2: "#0e1b42", surface: "#13224a", modalBg: "#0a132e", accent: "#00d4ff", secondary: "#3b82f6", notice: "#38bdf8", text: "#f0f7ff", muted: "#89a3cc", radius: 12, blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 24 },
        { id: "crunchy",  name: "Crunchy Sunset",    group: "Cinema", bg: "#0b0a0a", bg2: "#1c130d", surface: "#1e1714", modalBg: "#140f0d", accent: "#f47521", secondary: "#fbbf24", notice: "#fb923c", text: "#fff7ed", muted: "#b59b8c", radius: 8,  blur: 16, surfaceOpacity: 70, ambientGlow: true,  glowIntensity: 22 },

        // Luxury (7)
        { id: "gold",     name: "Royal Gold",        group: "Luxury", bg: "#0b0a08", bg2: "#1d1810", surface: "#1a1712", modalBg: "#13110d", accent: "#eab308", secondary: "#22c55e", notice: "#fde047", text: "#fefce8", muted: "#a69c84", radius: 14, blur: 18, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 20 },
        { id: "rose",     name: "Rose Champagne",    group: "Luxury", bg: "#120b0f", bg2: "#24131d", surface: "#24161f", modalBg: "#170e14", accent: "#f472b6", secondary: "#fb7185", notice: "#fbcfe8", text: "#fdf2f8", muted: "#b895a8", radius: 14, blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 22 },
        { id: "burgundy", name: "Velvet Burgundy",   group: "Luxury", bg: "#11070a", bg2: "#240d15", surface: "#251118", modalBg: "#180a0f", accent: "#e11d48", secondary: "#fb7185", notice: "#fda4af", text: "#fff1f2", muted: "#b38995", radius: 12, blur: 18, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 22 },
        { id: "emerald",  name: "Emerald Lounge",    group: "Luxury", bg: "#050f0b", bg2: "#0d261d", surface: "#0f2019", modalBg: "#0a1611", accent: "#10b981", secondary: "#38bdf8", notice: "#34d399", text: "#ecfdf5", muted: "#7ca392", radius: 14, blur: 16, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 22 },
        { id: "platinum", name: "Platinum Frost",    group: "Luxury", bg: "#0c0e14", bg2: "#171b26", surface: "#202534", modalBg: "#131722", accent: "#e2e8f0", secondary: "#38bdf8", notice: "#cbd5e1", text: "#f8fafc", muted: "#94a3b8", radius: 18, blur: 26, surfaceOpacity: 50, ambientGlow: true,  glowIntensity: 16 },
        { id: "espresso", name: "Espresso Amber",    group: "Luxury", bg: "#0e0c0a", bg2: "#1e1610", surface: "#231b15", modalBg: "#16110d", accent: "#e5a00d", secondary: "#f59e0b", notice: "#fcd34d", text: "#fefce8", muted: "#a89886", radius: 10, blur: 16, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 20 },
        { id: "amethyst", name: "Royal Amethyst",    group: "Luxury", bg: "#0c0717", bg2: "#1c1036", surface: "#1e1336", modalBg: "#120b24", accent: "#a855f7", secondary: "#38bdf8", notice: "#d8b4fe", text: "#faf5ff", muted: "#a391bd", radius: 14, blur: 20, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 24 },

        // Dev Classics (4)
        { id: "tokyo",    name: "Tokyo Night",       group: "Dev",    bg: "#161722", bg2: "#1f2335", surface: "#24283b", modalBg: "#1a1b26", accent: "#7aa2f7", secondary: "#9ece6a", notice: "#e0af68", text: "#c0caf5", muted: "#787c99", radius: 12, blur: 18, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 20 },
        { id: "mocha",    name: "Catppuccin Mocha",  group: "Dev",    bg: "#11111b", bg2: "#181825", surface: "#1e1e2e", modalBg: "#181825", accent: "#cba6f7", secondary: "#a6e3a1", notice: "#f9e2af", text: "#cdd6f4", muted: "#9399b2", radius: 14, blur: 18, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 20 },
        { id: "nord",     name: "Arctic Nord",       group: "Dev",    bg: "#0c1220", bg2: "#16243d", surface: "#162135", modalBg: "#101829", accent: "#38bdf8", secondary: "#34d399", notice: "#7dd3fc", text: "#f0f7ff", muted: "#869ab8", radius: 14, blur: 20, surfaceOpacity: 58, ambientGlow: true,  glowIntensity: 24 },
        { id: "dracula",  name: "Dracula Midnight",  group: "Dev",    bg: "#191a24", bg2: "#242636", surface: "#282a36", modalBg: "#1e1f29", accent: "#bd93f9", secondary: "#50fa7b", notice: "#f1fa8c", text: "#f8f8f2", muted: "#8b92b5", radius: 12, blur: 16, surfaceOpacity: 68, ambientGlow: true,  glowIntensity: 22 },

        // Neon (3)
        { id: "cyber",    name: "Cyber Magenta",     group: "Neon",   bg: "#090612", bg2: "#180b2b", surface: "#1d1033", modalBg: "#110921", accent: "#ff2e97", secondary: "#00f0ff", notice: "#facc15", text: "#fdf4ff", muted: "#a98bc4", radius: 8,  blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 30 },
        { id: "synth",    name: "Synthwave Sunset",  group: "Neon",   bg: "#120820", bg2: "#240f3d", surface: "#261242", modalBg: "#180b2b", accent: "#ff6b9d", secondary: "#facc15", notice: "#38bdf8", text: "#fff1f8", muted: "#b48ec2", radius: 12, blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 28 },
        { id: "matrix",   name: "Matrix Terminal",   group: "Neon",   bg: "#030a05", bg2: "#071a0d", surface: "#0b2112", modalBg: "#061209", accent: "#22c55e", secondary: "#4ade80", notice: "#86efac", text: "#ecfdf5", muted: "#6ea884", radius: 6,  blur: 14, surfaceOpacity: 70, ambientGlow: true,  glowIntensity: 24 },

        // Calm Nature (5)
        { id: "matcha",   name: "Matcha Forest",     group: "Calm",   bg: "#0a100d", bg2: "#13211a", surface: "#182920", modalBg: "#0f1914", accent: "#4ade80", secondary: "#a3e635", notice: "#bef264", text: "#f0fdf4", muted: "#88a894", radius: 16, blur: 18, surfaceOpacity: 62, ambientGlow: true,  glowIntensity: 20 },
        { id: "ocean",    name: "Ocean Abyss",       group: "Calm",   bg: "#050d14", bg2: "#0b1e2e", surface: "#10273b", modalBg: "#081521", accent: "#14b8a6", secondary: "#2dd4bf", notice: "#5eead4", text: "#f0fdfa", muted: "#7fa6b3", radius: 14, blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 22 },
        { id: "desert",   name: "Desert Dusk",       group: "Calm",   bg: "#140d0a", bg2: "#261811", surface: "#2b1c15", modalBg: "#1b110d", accent: "#fb923c", secondary: "#fbbf24", notice: "#fdba74", text: "#fff7ed", muted: "#b59684", radius: 14, blur: 16, surfaceOpacity: 66, ambientGlow: true,  glowIntensity: 22 },
        { id: "sakura",   name: "Sakura Night",      group: "Calm",   bg: "#120a15", bg2: "#291230", surface: "#211328", modalBg: "#180e1d", accent: "#ec4899", secondary: "#a855f7", notice: "#f472b6", text: "#fdf2f8", muted: "#b08cad", radius: 16, blur: 18, surfaceOpacity: 64, ambientGlow: true,  glowIntensity: 24 },
        { id: "arctic",   name: "Arctic Slate",      group: "Calm",   bg: "#0b1116", bg2: "#14202b", surface: "#1a2836", modalBg: "#0f1821", accent: "#38bdf8", secondary: "#818cf8", notice: "#7dd3fc", text: "#f0f9ff", muted: "#88a1b8", radius: 14, blur: 20, surfaceOpacity: 60, ambientGlow: true,  glowIntensity: 20 },

        // Pure OLED (2)
        { id: "oled",     name: "Pure OLED Violet",  group: "OLED",   bg: "#000000", bg2: "#050508", surface: "#0e0e14", modalBg: "#0a0a0f", accent: "#8b5cf6", secondary: "#10b981", notice: "#fbbf24", text: "#ffffff", muted: "#8e8ea0", radius: 14, blur: 20, surfaceOpacity: 70, ambientGlow: true,  glowIntensity: 18 },
        { id: "oledice",  name: "Pure OLED Ice",     group: "OLED",   bg: "#000000", bg2: "#040608", surface: "#0d1117", modalBg: "#07090d", accent: "#38bdf8", secondary: "#ffffff", notice: "#7dd3fc", text: "#ffffff", muted: "#8b98a8", radius: 14, blur: 20, surfaceOpacity: 70, ambientGlow: true,  glowIntensity: 18 },
    ];

    const FONTS = [
        { id: "default", name: "Plus Jakarta", css: '"Plus Jakarta Sans", PlusJakartaSans, "Segoe UI", system-ui, sans-serif', url: null },
        { id: "inter",   name: "Inter",        css: '"Inter", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" },
        { id: "system",  name: "SF / System",  css: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", "Segoe UI", sans-serif', url: null },
        { id: "outfit",  name: "Outfit",       css: '"Outfit", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" },
        { id: "poppins", name: "Poppins",      css: '"Poppins", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap" },
        { id: "space",   name: "Space Grotesk",css: '"Space Grotesk", "Segoe UI", system-ui, sans-serif', url: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" },
        { id: "mono",    name: "JetBrains Mono",css: '"JetBrains Mono", Consolas, monospace', url: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap" },
    ];

    const STUDIO_SECTIONS = [
        { id: "presets",  num: "01", title: "Themes & Palettes",   page: "home",        where: "Whole App",         desc: "Pick any of 16 complete Streaming OS themes or 28 color palettes — plus your saved custom setups." },
        { id: "nav",      num: "02", title: "Navigation & Header", page: "home",        where: "Sidebar & Top Bar", desc: "Choose where Home / Discover / Library / Calendar live, top header finish, search shape & buttons." },
        { id: "home",     num: "03", title: "Home & Posters",      page: "home",        where: "Home Board",        desc: "Customize the Cinemeta Hero Billboard, 16:9 Continue Watching art, Hover Preview Cards, Top 10 ranks & posters." },
        { id: "details",  num: "04", title: "Details & Streams",   page: "details",     where: "Show / Movie Page", desc: "Reshape Show Details (Apple Bottom Shelf, Max Full Split, Left Flip), Episode/Stream cards & Play CTA." },
        { id: "calendar", num: "05", title: "Calendar Deep UI",    page: "cal-up",      where: "TVTime Calendar",   desc: "Transform the inside of TVTime Calendar: Upcoming Grid/Timeline, Pill/Glass Tabs, Bento Stats & Overlay Show Cards." },
        { id: "polish",   num: "06", title: "Colors, Morph & Vibe",page: "player",      where: "Tokens & Motion",   desc: "Fine-tune colors, Morph spring animations, ambient glow, blur, scrollbars, fonts, logo & video player accent." },
    ];

    const PREVIEW_PAGES = [
        { id: "home",      label: "Home" },
        { id: "details",   label: "Details" },
        { id: "streams",   label: "Streams" },
        { id: "cal-up",    label: "Cal · Upcoming" },
        { id: "cal-shows", label: "Cal · Shows" },
        { id: "cal-stats", label: "Cal · Stats" },
        { id: "player",    label: "Player" },
    ];

    const ICON_PALETTE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`;
    const ICON_CLOSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
    const ICON_EYE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
    const ICON_SPLIT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/></svg>`;
    const ICON_PLAY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
    const ICON_INFO = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`;
    const ICON_PREV = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`;
    const ICON_NEXT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
    const ICON_PAUSE = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;

    // ========================================================================
    // RUNTIME STATE
    // ========================================================================
    let alive = true;
    let studioOpen = false;
    let studioPeeking = false;
    let activeSection = "presets"; // "presets" | "nav" | "home" | "details" | "calendar" | "polish"
    let previewPage = "home";      // "home" | "details" | "streams" | "cal-up" | "cal-shows" | "cal-stats" | "player"
    let previewCompare = false;
    let previewSplit = 50;
    let paletteFilter = "All";
    let themeSearch = "";
    let pairColorsOnLayout = true;
    let flashZone = "";
    let flashTimer = null;

    let state = loadState();
    let savedThemes = loadSavedThemes();
    let statusFlash = "";
    let statusTimer = null;
    let bodyObserver = null;
    let syncRaf = null;
    let lastFontUrl = "";
    const observedShadows = new WeakSet();
    const morphNavCache = new WeakMap();
    const morphTvtcCache = new WeakMap();

    // Cinemeta cache + concurrency queue
    let metaCache = loadMetaCache();
    const metaInFlight = new Map();
    let activeFetches = 0;
    const fetchQueue = [];
    let cacheSaveTimer = null;

    // Hero Billboard state
    let heroSlides = [];
    let heroIdx = 0;
    let heroPaused = false;
    let heroHovered = false;
    let heroRotateTimer = null;
    let heroBuilding = false;
    let heroSourceSig = "";

    // Hover Preview Card state
    let hoverOpenTimer = null;
    let hoverCloseTimer = null;
    let hoverActiveEl = null;
    let hoverOpen = false;

    function loadState() {
        try {
            let raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                for (const k of LEGACY_KEYS) {
                    const leg = localStorage.getItem(k);
                    if (leg) { raw = leg; break; }
                }
            }
            if (!raw) return { ...DEFAULT_THEME };
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object") return { ...DEFAULT_THEME };
            return { ...DEFAULT_THEME, ...parsed };
        } catch {
            return { ...DEFAULT_THEME };
        }
    }

    function saveState() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    }

    function loadSavedThemes() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.slice(0, 16) : [];
        } catch {
            return [];
        }
    }

    function persistSavedThemes() {
        try { localStorage.setItem(SAVED_KEY, JSON.stringify(savedThemes)); } catch {}
    }

    function loadMetaCache() {
        try {
            const raw = localStorage.getItem(META_CACHE_KEY);
            const obj = raw ? JSON.parse(raw) : {};
            return obj && typeof obj === "object" ? obj : {};
        } catch {
            return {};
        }
    }

    function scheduleCacheSave() {
        if (cacheSaveTimer) return;
        cacheSaveTimer = setTimeout(() => {
            cacheSaveTimer = null;
            try {
                const keys = Object.keys(metaCache);
                if (keys.length > 260) {
                    keys.sort((a, b) => (metaCache[a]?.ts || 0) - (metaCache[b]?.ts || 0));
                    keys.slice(0, keys.length - 220).forEach((k) => delete metaCache[k]);
                }
                localStorage.setItem(META_CACHE_KEY, JSON.stringify(metaCache));
            } catch {}
        }, 1200);
    }

    function queuedFetchJson(url) {
        return new Promise((resolve) => {
            const run = () => {
                activeFetches++;
                fetch(url)
                    .then((r) => (r.ok ? r.json() : null))
                    .catch(() => null)
                    .then((data) => {
                        activeFetches--;
                        resolve(data);
                        if (fetchQueue.length) fetchQueue.shift()();
                    });
            };
            if (activeFetches < 4) run();
            else fetchQueue.push(run);
        });
    }

    async function getCinemetaMeta(type, id) {
        if (!type || !id) return null;
        const cleanType = type === "movie" ? "movie" : "series";
        const key = `${cleanType}:${id}`;
        const cached = metaCache[key];
        const now = Date.now();
        if (cached && now - cached.ts < (cached.meta ? HIT_TTL : MISS_TTL)) {
            return cached.meta;
        }
        if (metaInFlight.has(key)) return metaInFlight.get(key);

        const p = (async () => {
            const data = await queuedFetchJson(`${CINEMETA_BASE}/meta/${cleanType}/${encodeURIComponent(id)}.json`);
            const m = data && data.meta ? data.meta : null;
            const imdb = /^tt\d+$/i.test(id) ? id : m?.imdb_id || "";
            const norm = m
                ? {
                      id,
                      type: cleanType,
                      name: m.name || id,
                      background: m.background || (imdb ? `https://images.metahub.space/background/large/${imdb}/img` : ""),
                      logo: m.logo || (imdb ? `https://images.metahub.space/logo/medium/${imdb}/img` : ""),
                      poster: m.poster || (imdb ? `https://images.metahub.space/poster/medium/${imdb}/img` : ""),
                      description: String(m.description || "").trim(),
                      imdbRating: m.imdbRating ? String(m.imdbRating) : "",
                      releaseInfo: String(m.releaseInfo || m.year || "").trim(),
                      runtime: String(m.runtime || "").trim(),
                      genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : [],
                  }
                : null;
            metaCache[key] = { ts: Date.now(), meta: norm };
            scheduleCacheSave();
            metaInFlight.delete(key);
            return norm;
        })();

        metaInFlight.set(key, p);
        return p;
    }

    function preloadImage(url) {
        return new Promise((resolve) => {
            if (!url || typeof Image === "undefined") { resolve(false); return; }
            const img = new Image();
            let done = false;
            const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
            const t = setTimeout(() => finish(false), 5500);
            img.onload = () => { clearTimeout(t); finish(img.naturalWidth > 120); };
            img.onerror = () => { clearTimeout(t); finish(false); };
            img.src = url;
        });
    }

    // ========================================================================
    // COLOR, CONTRAST & MOTION UTILITIES
    // ========================================================================
    function hexToRgb(hex) {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || "").trim());
        if (!m) return [123, 91, 245];
        return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    }

    function rgbToHex(r, g, b) {
        const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
        return `#${c(r)}${c(g)}${c(b)}`;
    }

    function mixHex(hexA, hexB, weightB) {
        const a = hexToRgb(hexA);
        const b = hexToRgb(hexB);
        const w = Math.max(0, Math.min(1, weightB));
        return rgbToHex(a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w);
    }

    function hexToRgbCsv(hex) {
        return hexToRgb(hex).join(", ");
    }

    function contrastOn(hex) {
        const [r, g, b] = hexToRgb(hex);
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.6 ? "#0c0b11" : "#ffffff";
    }

    function hexToHue(hex) {
        const [r0, g0, b0] = hexToRgb(hex);
        const r = r0 / 255, g = g0 / 255, b = b0 / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const d = max - min;
        if (d === 0) return 0;
        let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        h = Math.round(h * 60);
        return h < 0 ? h + 360 : h;
    }

    function escapeHtml(s) {
        return String(s ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function isPlayerRoute() {
        return /^#\/player(?:\/|\?|$)/i.test(location.hash || "");
    }

    function isBoardRoute() {
        const h = (location.hash || "#/").trim();
        return h === "" || h === "#" || h === "#/" || /^#\/\?/.test(h);
    }

    function isPopupRoute() {
        return /^#\/(settings|addons)(?:\/|\?|$)/i.test(location.hash || "");
    }

    function isCompletelyDefault() {
        for (const k of Object.keys(DEFAULT_THEME)) {
            if (state[k] !== DEFAULT_THEME[k]) return false;
        }
        return true;
    }

    function getFontDef() {
        return FONTS.find((f) => f.id === state.fontFamily) || FONTS[0];
    }

    function getMotionTokens() {
        const mode = state.motionStyle || "morph";
        if (mode === "off") {
            return { enabled: false, fast: "0ms", med: "0ms", slow: "0ms", ease: "linear", spring: "linear" };
        }
        if (mode === "snappy") {
            return { enabled: true, fast: "120ms", med: "190ms", slow: "260ms", ease: "cubic-bezier(0.2, 0, 0, 1)", spring: "cubic-bezier(0.22, 1, 0.36, 1)" };
        }
        if (mode === "silky") {
            return { enabled: true, fast: "220ms", med: "360ms", slow: "480ms", ease: "cubic-bezier(0.16, 1, 0.3, 1)", spring: "cubic-bezier(0.22, 1, 0.36, 1)" };
        }
        return { enabled: true, fast: "160ms", med: "270ms", slow: "380ms", ease: "cubic-bezier(0.22, 1, 0.36, 1)", spring: "cubic-bezier(0.16, 1, 0.3, 1)" };
    }

    function computeTokens(srcState = state) {
        const accentLight = mixHex(srcState.accent, "#ffffff", 0.34);
        const accentHover = mixHex(srcState.accent, "#ffffff", 0.14);
        const accentDark = mixHex(srcState.accent, "#000000", 0.28);
        const surfAlpha = Math.max(0.2, Math.min(0.96, Number(srcState.surfaceOpacity || 62) / 100));
        const glowAlpha = Math.max(0.05, Math.min(0.6, Number(srcState.glowIntensity || 24) / 100));
        const blur = Math.max(0, Math.min(30, Number(srcState.blur || 16)));
        const radius = Math.max(0, Math.min(24, Number(srcState.radius || 12)));
        const posterRadius = Math.max(0, Math.min(24, Number(srcState.posterRadius ?? 12)));
        const sbWidth = Math.max(3, Math.min(12, Number(srcState.scrollbarWidth || 6)));
        const sbHex = srcState.scrollbarAutoColor ? srcState.accent : srcState.scrollbarColor || srcState.accent;
        const scale = Math.max(0.9, Math.min(1.1, Number(srcState.uiScale || 100) / 100));
        const accentRgb = hexToRgbCsv(srcState.accent);

        const borderCss =
            srcState.cardBorder === "luminous"
                ? `1px solid rgba(${accentRgb}, 0.32)`
                : srcState.cardBorder === "flat"
                  ? `1px solid transparent`
                  : `1px solid rgba(255, 255, 255, 0.08)`;
        const borderHoverCss =
            srcState.cardBorder === "luminous"
                ? `rgba(${accentRgb}, 0.68)`
                : srcState.cardBorder === "flat"
                  ? `rgba(${accentRgb}, 0.42)`
                  : `rgba(${accentRgb}, 0.5)`;

        const btnRadius =
            srcState.buttonShape === "sharp" ? "6px" : srcState.buttonShape === "rounded" ? `${Math.max(8, radius)}px` : "999px";

        const logoHueDelta = hexToHue(srcState.accent) - 252;
        let logoFilter = "";
        if (srcState.logoStyle === "tinted") logoFilter = `hue-rotate(${logoHueDelta}deg) saturate(1.15) brightness(1.04)`;
        else if (srcState.logoStyle === "mono") logoFilter = `grayscale(1) brightness(1.9) contrast(1.05)`;
        else if (srcState.logoStyle === "subtle") logoFilter = `saturate(0.35) opacity(0.76)`;

        const font = FONTS.find((f) => f.id === srcState.fontFamily) || FONTS[0];
        const motion = getMotionTokens();

        return {
            bg: srcState.bg,
            bg2: srcState.bg2,
            surface: srcState.surface,
            modalBg: srcState.modalBg,
            accent: srcState.accent,
            secondary: srcState.secondary,
            notice: srcState.notice,
            text: srcState.text,
            muted: srcState.muted,
            bgRgb: hexToRgbCsv(srcState.bg),
            bg2Rgb: hexToRgbCsv(srcState.bg2),
            surfaceRgb: hexToRgbCsv(srcState.surface),
            modalRgb: hexToRgbCsv(srcState.modalBg),
            accentRgb,
            secondaryRgb: hexToRgbCsv(srcState.secondary),
            textRgb: hexToRgbCsv(srcState.text),
            sbRgb: hexToRgbCsv(sbHex),
            accentLight,
            accentHover,
            accentDark,
            accentFg: contrastOn(srcState.accent),
            actionFg: contrastOn(srcState.secondary),
            noticeFg: contrastOn(srcState.notice),
            surfAlpha,
            glowAlpha,
            blur,
            radius,
            posterRadius,
            sbWidth,
            scale,
            borderCss,
            borderHoverCss,
            btnRadius,
            logoFilter,
            font,
            motion,
        };
    }

    function syncFontLink() {
        const font = getFontDef();
        const existing = document.getElementById(FONT_LINK_ID);
        if (!font.url) {
            if (existing) existing.remove();
            lastFontUrl = "";
            return;
        }
        if (existing && lastFontUrl === font.url) return;
        const link = existing || document.createElement("link");
        link.id = FONT_LINK_ID;
        link.rel = "stylesheet";
        link.href = font.url;
        if (!existing) document.head.appendChild(link);
        lastFontUrl = font.url;
    }

    function syncRouteFlags() {
        if (!document.documentElement) return;
        document.documentElement.dataset.imberioTsPlayer = isPlayerRoute() ? "1" : "0";
        document.documentElement.dataset.imberioTsLayout = state.layoutId || "default";
        document.documentElement.dataset.imberioTsNav = state.navPosition || "left";
        document.documentElement.dataset.imberioTsMotion = state.motionStyle || "morph";
    }

    // ========================================================================
    // LAYER 1: GLOBAL TOKENS, MORPH MOTION & SCROLLBARS (STREMIO WEB 5.1)
    // ========================================================================
    function buildScrollbarCSS(t, insideShadow = false) {
        if (state.scrollbarStyle === "hidden") {
            return `
                * { scrollbar-width: none !important; }
                ::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
            `;
        }

        const w = state.scrollbarStyle === "minimal" ? Math.min(4, t.sbWidth) : t.sbWidth;
        const trackBg =
            state.scrollbarStyle === "accent"
                ? `rgba(${t.sbRgb}, 0.08)`
                : state.scrollbarStyle === "pill"
                  ? `rgba(${t.surfaceRgb}, 0.16)`
                  : `transparent`;
        const thumbIdle =
            state.scrollbarStyle === "accent"
                ? `rgba(${t.sbRgb}, 0.56)`
                : state.scrollbarStyle === "pill"
                  ? `rgba(${t.sbRgb}, 0.34)`
                  : state.scrollbarStyle === "minimal"
                    ? `rgba(${t.textRgb}, 0.22)`
                    : `rgba(${t.textRgb}, 0.2)`;
        const thumbHover =
            state.scrollbarStyle === "accent"
                ? `rgba(${t.sbRgb}, 0.92)`
                : `rgba(${t.sbRgb}, 0.72)`;

        const resetRule = insideShadow
            ? `*, :host { scrollbar-width: auto !important; scrollbar-color: auto !important; }`
            : `html:not(.imberio-route-modal-active),
               html:not(.imberio-route-modal-active) *,
               html.imberio-route-modal-active .route-container[data-imberio-rm-bg="1"] * {
                   scrollbar-width: auto !important;
                   scrollbar-color: auto !important;
               }`;

        const keepHiddenRule = insideShadow
            ? ""
            : `[class*="vertical-nav-bar-container-"],
               [class*="meta-row-container-"] [class*="meta-items-container-"],
               [data-imberio-bcs-custom="1"],
               [class*="day-selector-"],
               [class*="segmented-control-"] [class*="scroller-"],
               [class*="toasts-container-"] { scrollbar-width: none !important; }
               [class*="vertical-nav-bar-container-"]::-webkit-scrollbar,
               [class*="meta-row-container-"] [class*="meta-items-container-"]::-webkit-scrollbar,
               [data-imberio-bcs-custom="1"]::-webkit-scrollbar,
               [class*="day-selector-"]::-webkit-scrollbar,
               [class*="segmented-control-"] [class*="scroller-"]::-webkit-scrollbar,
               [class*="toasts-container-"]::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }`;

        return `
            ${resetRule}
            ::-webkit-scrollbar { width: ${w}px !important; height: ${w}px !important; }
            ::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
            ::-webkit-scrollbar-track { background: ${trackBg} !important; border-radius: 999px !important; }
            ::-webkit-scrollbar-thumb {
                background: ${thumbIdle} !important;
                border-radius: 999px !important;
                border: ${w >= 7 ? "2px solid transparent" : "1px solid transparent"} !important;
                background-clip: content-box !important;
                transition: background-color 150ms ease !important;
            }
            ::-webkit-scrollbar-thumb:hover { background: ${thumbHover} !important; background-clip: content-box !important; }
            ::-webkit-scrollbar-corner { background: transparent !important; }
            ${keepHiddenRule}
        `;
    }

    function buildMorphMotionCSS(t) {
        if (!t.motion.enabled) return "";
        const m = t.motion;
        return `
            /* Global Studio Morph Motion Engine (GPU-composited transform/opacity) */
            ::view-transition-old(root),
            ::view-transition-new(root) {
                animation-duration: ${m.med};
                animation-timing-function: ${m.spring};
            }

            @media (prefers-reduced-motion: no-preference) {
                @keyframes tsSurfacePop {
                    from { opacity: 0; transform: translateY(8px) scale(0.975); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }

                [class*="menu-container-"],
                [class*="nav-menu-container-"],
                [class*="context-menu-"][class*="context-menu-"],
                [class*="modal-dialog-container-"],
                [class*="bottom-sheet-"] [class*="container-"] {
                    animation: tsSurfacePop ${m.med} ${m.spring};
                    transform-origin: top center;
                }

                [class*="play-button-"],
                [class*="actions-"] [class*="button-"],
                [class*="links-"] [class*="pill-"],
                [class*="seasons-bar-"] [class*="step-"],
                [class*="install-button-container-"],
                [class*="uninstall-button-container-"],
                [class*="configure-button-container-"],
                [class*="share-button-container-"],
                .enhanced-button,
                .enhanced-account-pill-btn {
                    transition:
                        transform ${m.fast} ${m.spring},
                        background-color ${m.fast} ease,
                        border-color ${m.fast} ease,
                        box-shadow ${m.fast} ease,
                        filter ${m.fast} ease !important;
                }

                [class*="play-button-"]:hover,
                [class*="actions-"] [class*="button-"]:hover,
                [class*="links-"] [class*="pill-"]:hover {
                    transform: translateY(-1.5px) !important;
                }

                [class*="play-button-"]:active,
                [class*="actions-"] [class*="button-"]:active,
                [class*="links-"] [class*="pill-"]:active,
                [class*="seasons-bar-"] [class*="step-"]:active,
                .enhanced-button:active {
                    transform: scale(0.96) !important;
                }

                /* Gliding Morph Pill on Stremio Nav Bar */
                .ts-nav-morph-pill {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    pointer-events: none !important;
                    z-index: 0 !important;
                    background: linear-gradient(135deg, rgba(${t.accentRgb}, 0.28), rgba(${t.accentRgb}, 0.14)) !important;
                    border: 1px solid rgba(${t.accentRgb}, 0.48) !important;
                    box-shadow: 0 6px 20px rgba(${t.accentRgb}, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
                    transition:
                        transform ${m.med} ${m.spring},
                        width ${m.med} ${m.spring},
                        height ${m.med} ${m.spring},
                        border-radius ${m.med} ${m.spring},
                        opacity 180ms ease !important;
                    will-change: transform, width, height;
                }

                [class*="vertical-nav-bar-container-"][data-ts-morph-ready="1"] > [class*="nav-tab-button-container-"] {
                    position: relative !important;
                    z-index: 1 !important;
                }
                [class*="vertical-nav-bar-container-"][data-ts-morph-ready="1"] > [class*="nav-tab-button-container-"].selected {
                    background: transparent !important;
                    box-shadow: none !important;
                }
            }
        `;
    }

    function buildColorAndTokenCSS(t) {
        const bgGrad = state.ambientGlow
            ? `radial-gradient(920px 440px at 50% -6%, rgba(${t.accentRgb}, ${t.glowAlpha}), transparent 66%), linear-gradient(41deg in oklab, ${t.bg} 0%, ${t.bg2} 100%)`
            : `linear-gradient(41deg in oklab, ${t.bg} 0%, ${t.bg2} 100%)`;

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

                /* Official Stremio Web 5.1 CSS tokens */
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

                /* Legacy v4 & plugin compatibility aliases */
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

            ${
                t.logoFilter
                    ? `[class*="horizontal-nav-bar-container-"] [class*="logo-container-"] [class*="logo-"],
                       [class*="floating-nav-"] [class*="logo-"] { filter: ${t.logoFilter} !important; }`
                    : ""
            }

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

            [class*="discover-content-"] [class*="preview-"] {
                background-color: rgba(${t.modalRgb}, ${Math.min(0.88, t.surfAlpha + 0.12).toFixed(2)}) !important;
                border: ${t.borderCss} !important;
                border-radius: ${Math.max(10, t.radius + 4)}px !important;
                backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.4) !important;
                -webkit-backdrop-filter: blur(${Math.max(12, t.blur)}px) saturate(1.4) !important;
            }

            .enhanced-option,
            .enhanced-account-card,
            .enhanced-shader-card,
            .enhanced-link {
                background: rgba(${t.surfaceRgb}, ${Math.min(0.76, t.surfAlpha * 0.78).toFixed(2)}) !important;
                border: ${t.borderCss} !important;
                border-radius: ${t.radius}px !important;
                transition: border-color 180ms ease, background-color 180ms ease, transform 180ms ${t.motion.spring} !important;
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

            ${
                state.syncPlugins
                    ? `
                .tvtc-status-indicator.is-watching {
                    background: ${t.accent} !important;
                    box-shadow: 0 0 8px rgba(${t.accentRgb}, 0.8) !important;
                }
                .tvtc-status-indicator { border-color: ${t.bg} !important; }
                #stremiosync-root {
                    --ss-modal: ${t.modalBg} !important;
                    --ss-accent: ${t.accent} !important;
                    --ss-accent-light: ${t.accentLight} !important;
                    --ss-surface: rgba(${t.surfaceRgb}, ${t.surfAlpha.toFixed(2)}) !important;
                    --ss-fg: ${t.text} !important;
                    --ss-radius: ${t.radius}px !important;
                    --ss-action: ${t.secondary} !important;
                }
                .imberio-at-sw.on {
                    background: ${t.accent} !important;
                    border-color: rgba(${t.accentRgb}, 0.75) !important;
                }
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

            ${
                state.themeTitleBar
                    ? `html:not([data-wc-style="win-adaptive"][data-wc-os-mode="light"]) #enhanced-win-titlebar-label {
                           color: rgba(${t.textRgb}, 0.82) !important;
                           ${state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : ""}
                       }`
                    : ""
            }

            ${
                state.themePlayerAccent
                    ? `[class*="player-container-"] [class*="seek-bar-container-"] [class*="track-after-"] {
                           background-color: ${t.accent} !important;
                       }
                       [class*="player-container-"] [class*="seek-bar-container-"] [class*="thumb-"] {
                           background-color: ${t.accent} !important;
                           box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.72) !important;
                       }`
                    : ""
            }

            ${buildMorphMotionCSS(t)}
        `;
    }

    // ========================================================================
    // LAYER 2: META DETAILS, APPLE TV+ BOTTOM SHELF & MAX CINEMA-SPLIT
    // ========================================================================
    function buildDetailsAndPagesCSS(t, ROUTE) {
        const chunks = [];
        const detailsHeroCol = `${ROUTE} [class*="details-"] > [class*="content-"] > [class*="hero-"]:not([class*="hero-art-"])`;
        const detailsPanelCol = `${ROUTE} [class*="details-"] > [class*="content-"] > [class*="panel-"]`;
        const streamItemSel = `${ROUTE} [class*="details-"] [class*="stream-"]:not([class*="stream-groups-"]):not([class*="streams-"])`;
        const episodeItemSel = `${ROUTE} [class*="details-"] [class*="row-"] [class*="video-"]`;

        let panelBg = `rgba(${t.modalRgb}, ${Math.min(0.86, t.surfAlpha + 0.1).toFixed(2)})`;
        let panelBlur = `blur(${Math.max(14, t.blur)}px) saturate(1.45)`;
        let panelBorder = t.borderCss;
        let panelShadow = `0 24px 64px rgba(0, 0, 0, 0.52)`;

        if (state.detailsPanelStyle === "solid") {
            panelBg = `rgba(${t.modalRgb}, 0.96)`;
            panelBlur = `blur(8px)`;
            panelBorder = `1px solid rgba(255, 255, 255, 0.08)`;
        } else if (state.detailsPanelStyle === "transparent") {
            panelBg = `rgba(${t.bgRgb}, 0.36)`;
            panelBlur = `blur(${Math.max(22, t.blur)}px) saturate(1.7)`;
            panelBorder = `1px solid rgba(255, 255, 255, 0.14)`;
        } else if (state.detailsPanelStyle === "floating") {
            panelBg = `linear-gradient(180deg, rgba(${t.bgRgb}, 0.56) 0%, rgba(${t.bgRgb}, 0.8) 100%)`;
            panelBlur = `blur(${Math.max(10, t.blur)}px)`;
            panelBorder = `1px solid transparent`;
            panelShadow = `none`;
        }

        chunks.push(`
            ${detailsPanelCol} {
                background: ${panelBg} !important;
                backdrop-filter: ${panelBlur} !important;
                -webkit-backdrop-filter: ${panelBlur} !important;
                border: ${panelBorder} !important;
                box-shadow: ${panelShadow} !important;
                border-radius: ${Math.max(10, t.radius + 6)}px !important;
                transition: transform ${t.motion.med} ${t.motion.spring}, background-color ${t.motion.med} ease, border-color ${t.motion.med} ease !important;
            }
        `);

        if (state.detailsLayout === "wide") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} { width: min(33.5rem, 42vw) !important; }
                    ${detailsHeroCol} { width: calc(100% - min(33.5rem, 42vw) - 5.5rem) !important; }
                }
            `);
        } else if (state.detailsLayout === "compact") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} { width: 23.5rem !important; }
                    ${detailsHeroCol} { width: calc(100% - 23.5rem - 5.5rem) !important; }
                }
            `);
        } else if (state.detailsLayout === "left") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} { left: 2rem !important; right: auto !important; width: min(28.5rem, 38vw) !important; }
                    ${detailsHeroCol} { left: calc(min(28.5rem, 38vw) + 4.5rem) !important; right: 2.5rem !important; width: auto !important; max-width: 52rem !important; }
                }
            `);
        } else if (state.detailsLayout === "minimal") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} { right: 2.5rem !important; bottom: 2.5rem !important; width: min(29rem, 38vw) !important; border-radius: ${Math.max(18, t.radius + 8)}px !important; }
                    ${detailsHeroCol} { left: 3.5rem !important; width: calc(100% - min(29rem, 38vw) - 6.5rem) !important; }
                }
            `);
        } else if (state.detailsLayout === "cinema-split") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${detailsPanelCol} {
                        top: 0 !important; right: 0 !important; bottom: 0 !important; left: auto !important;
                        width: min(31.5rem, 40vw) !important; border-radius: 0 !important;
                        border-top: 0 !important; border-right: 0 !important; border-bottom: 0 !important;
                        padding-top: calc(var(--horizontal-nav-bar-size, 5.5rem) + var(--safe-area-inset-top, 0px)) !important;
                    }
                    ${detailsHeroCol} { left: 3.5rem !important; width: calc(100% - min(31.5rem, 40vw) - 5.5rem) !important; }
                }
            `);
        } else if (state.detailsLayout === "appletv-shelf") {
            chunks.push(`
                @media only screen and (min-width: 801px) {
                    ${ROUTE} [class*="details-"] > [class*="content-"]:has([class*="panel-"] [class*="video-"]) > [class*="hero-"]:not([class*="hero-art-"]) {
                        left: 3.5rem !important; right: 3.5rem !important; bottom: 18.25rem !important;
                        width: min(52rem, calc(100% - 7rem)) !important; max-width: 52rem !important;
                    }
                    ${detailsPanelCol}:has([class*="video-"]) {
                        top: auto !important; bottom: 1.4rem !important; left: 2.5rem !important; right: 2.5rem !important;
                        width: auto !important; height: 15.8rem !important; border-radius: ${Math.max(18, t.radius + 8)}px !important;
                    }
                    ${detailsPanelCol}:has([class*="video-"]) > [class*="header-"] { padding: 0.75rem 1.25rem 0.25rem !important; max-width: 24rem !important; }
                    ${detailsPanelCol}:has([class*="video-"]) [class*="body-"] {
                        flex-direction: row !important; align-items: stretch !important; gap: 0.75rem !important;
                        overflow-x: auto !important; overflow-y: hidden !important; padding: 0.5rem 1.25rem 0.85rem !important;
                        -webkit-mask-image: linear-gradient(90deg, transparent, #000 1.25rem, #000 calc(100% - 2rem), transparent) !important;
                        mask-image: linear-gradient(90deg, transparent, #000 1.25rem, #000 calc(100% - 2rem), transparent) !important;
                    }
                    ${detailsPanelCol}:has([class*="video-"]) [class*="row-"] { flex: 0 0 216px !important; width: 216px !important; }
                    ${detailsPanelCol}:has([class*="video-"]) [class*="row-"] [class*="video-"] {
                        display: flex !important; flex-direction: column !important; align-items: stretch !important;
                        gap: 0.5rem !important; padding: 0.45rem !important; height: 100% !important;
                    }
                    ${detailsPanelCol}:has([class*="video-"]) [class*="row-"] [class*="video-"] [class*="thumbnail-"] {
                        width: 100% !important; max-width: 100% !important; aspect-ratio: 16 / 9 !important;
                    }
                    ${detailsPanelCol}:not(:has([class*="video-"])) { width: min(31.5rem, 40vw) !important; }
                    ${ROUTE} [class*="details-"] > [class*="content-"]:not(:has([class*="panel-"] [class*="video-"])) > [class*="hero-"]:not([class*="hero-art-"]) {
                        width: calc(100% - min(31.5rem, 40vw) - 5.5rem) !important;
                    }
                }
            `);
        }

        let playBg = "", playFg = "", playBorder = "", playShadow = "";
        if (state.playBtnStyle === "accent") {
            playBg = t.accent; playFg = t.accentFg; playShadow = `0 10px 28px rgba(${t.accentRgb}, 0.42)`;
        } else if (state.playBtnStyle === "white") {
            playBg = "#ffffff"; playFg = "#0c0b11"; playShadow = `0 10px 28px rgba(0, 0, 0, 0.45)`;
        } else if (state.playBtnStyle === "glass") {
            playBg = `rgba(${t.accentRgb}, 0.22)`; playFg = "#ffffff";
            playBorder = `1px solid rgba(${t.accentRgb}, 0.65)`; playShadow = `0 10px 28px rgba(${t.accentRgb}, 0.26)`;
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
            ${
                state.buttonShape !== "pill"
                    ? `${ROUTE} [class*="install-button-container-"],
                       ${ROUTE} [class*="uninstall-button-container-"],
                       ${ROUTE} [class*="configure-button-container-"],
                       ${ROUTE} [class*="share-button-container-"],
                       .enhanced-button,
                       .enhanced-account-pill-btn { border-radius: ${t.btnRadius} !important; }`
                    : ""
            }
        `);

        const cardRad = `${Math.max(6, t.radius - 2)}px`;
        if (state.detailsCardStyle === "cards") {
            chunks.push(`
                ${episodeItemSel},
                ${streamItemSel} {
                    background-color: rgba(${t.surfaceRgb}, 0.52) !important;
                    border: 1px solid rgba(255, 255, 255, 0.07) !important;
                    border-radius: ${cardRad} !important;
                    margin-bottom: 6px !important;
                    transition: background-color ${t.motion.fast} ease, border-color ${t.motion.fast} ease, transform ${t.motion.fast} ${t.motion.spring} !important;
                }
                ${episodeItemSel}:hover,
                ${streamItemSel}:hover {
                    background-color: rgba(${t.surfaceRgb}, 0.85) !important;
                    border-color: rgba(${t.accentRgb}, 0.48) !important;
                    ${t.motion.enabled ? "transform: translateX(3px) !important;" : ""}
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
                    padding: 0.4rem 0.55rem !important; gap: 0.75rem !important;
                    grid-template-columns: 6.8rem minmax(0, 1fr) !important; border-radius: ${cardRad} !important;
                }
                ${streamItemSel} { padding: 0.65rem 0.75rem !important; gap: 0.75rem !important; border-radius: ${cardRad} !important; }
                ${episodeItemSel}[class*="selected-"],
                ${streamItemSel}[class*="last-used-"] {
                    background-color: rgba(${t.accentRgb}, 0.14) !important;
                    box-shadow: inset 2.5px 0 0 ${t.accent} !important;
                }
            `);
        } else {
            chunks.push(`
                ${episodeItemSel}, ${streamItemSel} { border-radius: ${cardRad} !important; }
                ${episodeItemSel}[class*="selected-"], ${streamItemSel}[class*="last-used-"] { box-shadow: inset 2.5px 0 0 ${t.accent} !important; }
            `);
        }

        chunks.push(`
            ${episodeItemSel} [class*="thumbnail-"],
            ${detailsHeroCol} [class*="still-"] img { border-radius: ${Math.max(4, Math.min(14, t.posterRadius - 2))}px !important; }
            ${
                state.playBtnStyle === "accent"
                    ? `${streamItemSel}[class*="last-used-"] [class*="play-"],
                       ${streamItemSel}:hover [class*="play-"] { background-color: ${t.accent} !important; color: ${t.accentFg} !important; }`
                    : ""
            }
        `);

        if (state.detailsBackdrop === "vivid") {
            chunks.push(`${ROUTE} [class*="details-"] [class*="hero-art-"] img { filter: saturate(1.16) contrast(1.04) brightness(1.06) !important; }`);
        } else if (state.detailsBackdrop === "moody") {
            chunks.push(`${ROUTE} [class*="details-"] [class*="hero-art-"] img { filter: brightness(0.66) contrast(1.08) blur(2px) !important; transform: scale(1.03) !important; }`);
        }

        return chunks.join("\n");
    }

    // ========================================================================
    // LAYER 2B: SHELL, NAVIGATION, POSTERS, 16:9 CW, RANKS & BILLBOARD CSS
    // ========================================================================
    function buildLayoutCSS(t) {
        const chunks = [];
        const ROUTE = `:is(html:not(.imberio-route-modal-active):not([data-imberio-ts-player="1"]) .route-container:last-child, html.imberio-route-modal-active:not([data-imberio-ts-player="1"]) .route-container[data-imberio-rm-bg="1"])`;

        const fullWidth =
            state.navPosition === "top" ||
            state.navPosition === "bottom" ||
            state.navPosition === "autohide";

        const navHeight =
            state.topBarStyle === "compact"
                ? "4.25rem"
                : state.navPosition === "top"
                  ? "4.75rem"
                  : "5.5rem";

        if (state.topBarStyle !== "seamless" || state.navPosition === "top") {
            chunks.push(`${ROUTE} { --horizontal-nav-bar-size: ${navHeight} !important; }`);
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
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] [class*="logo-"] { height: 2rem !important; width: 2rem !important; }
            `);
        }

        if (state.searchStyle === "expand") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    --search-bar-size: 40px !important; height: 40px !important; width: 40px !important; min-width: 40px !important;
                    border-radius: 999px !important; background: rgba(${t.surfaceRgb}, 0.68) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important; overflow: hidden !important; justify-content: center !important;
                    transition: width 300ms ${t.motion.spring}, background-color 180ms ease, border-color 180ms ease !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:hover,
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within,
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:has(input:not(:placeholder-shown)) {
                    width: clamp(220px, 24vw, 340px) !important; background: rgba(${t.modalRgb}, 0.88) !important;
                    border-color: rgba(${t.accentRgb}, 0.55) !important; overflow: visible !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="search-input-"] {
                    width: 0 !important; min-width: 0 !important; flex: 0 0 0px !important; padding: 0 !important; opacity: 0 !important;
                    transition: opacity 160ms ease, padding 220ms ease !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:hover [class*="search-input-"],
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within [class*="search-input-"],
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:has(input:not(:placeholder-shown)) [class*="search-input-"] {
                    width: auto !important; flex: 1 1 auto !important; padding: 0 6px 0 16px !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="submit-button-container-"] {
                    padding: 0 !important; width: 40px !important; height: 40px !important; flex: 0 0 40px !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] [class*="submit-button-container-"] [class*="icon-"] {
                    width: 17px !important; height: 17px !important;
                }
            `);
        } else if (state.searchStyle === "minimal") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    --search-bar-size: 40px !important; height: 40px !important;
                    background: rgba(${t.surfaceRgb}, 0.34) !important; border: 1px solid rgba(255, 255, 255, 0.06) !important;
                    border-radius: ${Math.max(10, t.radius)}px !important; box-shadow: none !important;
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]:focus-within {
                    background: rgba(${t.surfaceRgb}, 0.68) !important; border-color: rgba(${t.accentRgb}, 0.55) !important;
                }
            `);
        }

        const showLabels =
            state.navLabels === "show" ||
            (state.navLabels === "auto" && (state.navPosition === "top" || state.navPosition === "bottom" || state.navPosition === "left-labeled"));
        const iconsOnly = state.navLabels === "icons";

        if (state.navPosition === "left") {
            chunks.push(`
                ${ROUTE} [class*="vertical-nav-bar-container-"] { background: transparent !important; gap: 8px !important; position: relative !important; }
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
        } else if (state.navPosition === "left-labeled") {
            chunks.push(`
                ${ROUTE} [class*="main-nav-bars-container-"] { --vertical-nav-bar-size: 192px !important; }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] { width: 192px !important; justify-content: flex-start !important; padding-left: 26px !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    width: 192px !important; padding: 14px 12px !important; gap: 4px !important; align-items: stretch !important;
                    background: rgba(${t.modalRgb}, 0.56) !important;
                    backdrop-filter: blur(${Math.max(18, t.blur)}px) saturate(1.5) !important;
                    -webkit-backdrop-filter: blur(${Math.max(18, t.blur)}px) saturate(1.5) !important;
                    border-right: 1px solid rgba(255, 255, 255, 0.07) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: 100% !important; height: 44px !important; min-height: 44px !important; padding: 0 14px !important; margin: 0 !important;
                    border-radius: ${Math.max(10, t.radius)}px !important; flex-direction: row !important; align-items: center !important; justify-content: flex-start !important;
                    gap: 12px !important; transition: background-color 160ms ease, color 160ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="logo-"] {
                    width: 20px !important; height: 20px !important; margin: 0 !important; flex: 0 0 20px !important; opacity: 0.62 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                    display: inline-block !important; opacity: 0.72 !important; font-size: 13.5px !important; font-weight: 600 !important;
                    text-align: left !important; padding: 0 !important; max-height: none !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.2) !important; box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.42) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="icon-"] {
                    color: ${t.accentLight} !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] {
                    color: #ffffff !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="nav-content-container-"] { left: 192px !important; }
                @media (max-width: 1020px) {
                    ${ROUTE} [class*="main-nav-bars-container-"] { --vertical-nav-bar-size: 74px !important; }
                    ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] { width: 74px !important; justify-content: center !important; padding-left: 0 !important; }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] { width: 74px !important; align-items: center !important; }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] { width: 48px !important; justify-content: center !important; padding: 0 !important; }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { display: none !important; }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="nav-content-container-"] { left: 74px !important; }
                }
            `);
        } else if (state.navPosition === "top") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] { width: 72px !important; flex: 0 0 72px !important; }
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"] {
                    margin-left: auto !important; margin-right: 12px !important;
                    ${state.searchStyle === "expand" ? "" : `width: clamp(180px, 21vw, 310px) !important; height: 40px !important; --search-bar-size: 40px !important;`}
                }
                ${ROUTE} [class*="horizontal-nav-bar-container-"]:focus-within,
                ${ROUTE} [class*="horizontal-nav-bar-container-"]:has([class*="menu-container-"]) { z-index: 12 !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important; top: calc(var(--safe-area-inset-top, 0px) + (${navHeight} - 42px) / 2) !important;
                    left: 74px !important; right: auto !important; bottom: auto !important; width: auto !important;
                    max-width: calc(100vw - 490px) !important; height: 42px !important; min-height: 42px !important;
                    flex-direction: row !important; align-items: center !important; justify-content: flex-start !important;
                    gap: 3px !important; padding: 4px !important; border-radius: 999px !important;
                    background: rgba(${t.surfaceRgb}, 0.62) !important;
                    backdrop-filter: blur(${Math.max(14, t.blur)}px) saturate(1.45) !important;
                    -webkit-backdrop-filter: blur(${Math.max(14, t.blur)}px) saturate(1.45) !important;
                    border: 1px solid rgba(255, 255, 255, 0.09) !important;
                    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.32) !important; z-index: 4 !important;
                    overflow-y: hidden !important; scrollbar-width: none !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: auto !important; min-width: 34px !important; height: 34px !important; min-height: 34px !important; max-height: 34px !important;
                    padding: ${showLabels ? "0 13px" : "0 10px"} !important; margin: 0 !important; border-radius: 999px !important;
                    flex-direction: row !important; align-items: center !important; justify-content: center !important;
                    gap: 7px !important; flex: 0 0 auto !important; background: transparent !important;
                    transition: background-color 150ms ease, color 150ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"]:hover { background: rgba(255, 255, 255, 0.09) !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.24) !important; box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.45) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="logo-"] {
                    width: 17px !important; height: 17px !important; margin: 0 !important; flex: 0 0 auto !important; opacity: 0.62 !important; color: ${t.text} !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="icon-"] {
                    color: ${t.accentLight} !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                    ${showLabels ? `display: inline-block !important; opacity: 0.74 !important;` : `display: none !important;`}
                    font-size: 12.5px !important; font-weight: 600 !important; line-height: 1 !important; padding: 0 !important; margin: 0 !important; max-height: none !important; color: ${t.text} !important; white-space: nowrap !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] {
                    color: #ffffff !important; opacity: 1 !important;
                }
                @media (max-width: 1080px) {
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] { padding: 0 10px !important; }
                    ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { display: none !important; }
                }
            `);
        } else if (state.navPosition === "bottom") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] { width: 72px !important; flex: 0 0 72px !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important; top: auto !important; left: 50% !important; right: auto !important; bottom: 20px !important;
                    transform: translateX(-50%) !important; width: auto !important; max-width: calc(100% - 32px) !important;
                    height: 54px !important; min-height: 54px !important; flex-direction: row !important; align-items: center !important; justify-content: center !important;
                    gap: 4px !important; padding: 6px !important; border-radius: 999px !important;
                    background: rgba(${t.modalRgb}, 0.76) !important;
                    backdrop-filter: blur(${Math.max(22, t.blur)}px) saturate(1.75) !important;
                    -webkit-backdrop-filter: blur(${Math.max(22, t.blur)}px) saturate(1.75) !important;
                    border: 1px solid rgba(255, 255, 255, 0.14) !important;
                    box-shadow: 0 20px 52px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
                    z-index: 15 !important; overflow: visible !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: auto !important; min-width: 42px !important; height: 42px !important; min-height: 42px !important; max-height: 42px !important;
                    padding: ${showLabels ? "0 16px" : "0 13px"} !important; margin: 0 !important;
                    border-radius: 999px !important; flex-direction: row !important; align-items: center !important; justify-content: center !important;
                    gap: 8px !important; flex: 0 0 auto !important; background: transparent !important;
                    transition: background-color 160ms ease, transform 180ms ${t.motion.spring} !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"]:hover {
                    background: rgba(255, 255, 255, 0.1) !important; transform: translateY(-1px) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.28) !important; box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.5) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="logo-"] {
                    width: 19px !important; height: 19px !important; margin: 0 !important; flex: 0 0 auto !important; opacity: 0.65 !important; color: ${t.text} !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="icon-"] {
                    color: ${t.accentLight} !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] {
                    ${showLabels ? `display: inline-block !important; opacity: 0.78 !important;` : `display: none !important;`}
                    font-size: 13px !important; font-weight: 600 !important; line-height: 1 !important; padding: 0 !important; margin: 0 !important; max-height: none !important; color: ${t.text} !important; white-space: nowrap !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected [class*="label-"] {
                    color: #ffffff !important; opacity: 1 !important;
                }
                ${ROUTE} [class*="board-content-"],
                ${ROUTE} [class*="discover-content-"],
                ${ROUTE} [class*="library-content-"],
                ${ROUTE} [class*="search-content-"],
                ${ROUTE} [class*="calendar-"] [class*="content-"] { padding-bottom: 94px !important; }
            `);
        } else if (state.navPosition === "autohide") {
            chunks.push(`
                ${ROUTE} [class*="horizontal-nav-bar-container-"] [class*="logo-container-"] { width: 72px !important; flex: 0 0 72px !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] {
                    position: absolute !important; top: 50% !important; left: 0 !important; bottom: auto !important; right: auto !important;
                    width: 78px !important; height: auto !important; padding: 10px 16px 10px 8px !important; gap: 6px !important;
                    border-radius: 22px !important; background: transparent !important; border: 1px solid transparent !important;
                    box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
                    z-index: 20 !important; overflow: visible !important;
                    transform: translate(calc(-100% + 16px), -50%) !important;
                    transition: transform 240ms ${t.motion.spring}, background-color 200ms ease, border-color 200ms ease, box-shadow 220ms ease, padding 220ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]::after {
                    content: "" !important; position: absolute !important; right: 10px !important; top: 50% !important;
                    width: 3px !important; height: 44px !important; border-radius: 99px !important; transform: translateY(-50%) !important;
                    background: rgba(${t.accentRgb}, 0.52) !important; box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.65) !important;
                    opacity: 0.72 !important; pointer-events: none !important; transition: opacity 160ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] {
                    width: 56px !important; height: 52px !important; min-height: 52px !important; margin: 0 !important; border-radius: 14px !important;
                    opacity: 0 !important; pointer-events: none !important; transition: opacity 140ms ease, background-color 150ms ease !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="icon-"] {
                    width: 22px !important; height: 22px !important; margin-bottom: ${iconsOnly ? "0" : "4px"} !important;
                }
                ${
                    iconsOnly
                        ? `${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { display: none !important; }`
                        : `${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"] [class*="label-"] { font-size: 10.5px !important; opacity: 0.7 !important; }`
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover,
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within {
                    transform: translate(12px, -50%) !important; padding: 10px 8px !important;
                    background: rgba(${t.modalRgb}, 0.84) !important;
                    backdrop-filter: blur(${Math.max(20, t.blur)}px) saturate(1.6) !important;
                    -webkit-backdrop-filter: blur(${Math.max(20, t.blur)}px) saturate(1.6) !important;
                    border-color: rgba(255, 255, 255, 0.12) !important;
                    box-shadow: 0 22px 54px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover::after,
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within::after { opacity: 0 !important; }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:hover [class*="nav-tab-button-container-"],
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"]:focus-within [class*="nav-tab-button-container-"] {
                    opacity: 1 !important; pointer-events: auto !important;
                }
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="vertical-nav-bar-container-"] [class*="nav-tab-button-container-"].selected {
                    background: rgba(${t.accentRgb}, 0.22) !important; box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.42) !important;
                }
            `);
        }

        if (fullWidth) {
            chunks.push(`
                ${ROUTE} [class*="main-nav-bars-container-"] [class*="nav-content-container-"] {
                    left: 0 !important; right: 0 !important; width: 100% !important; max-width: 100% !important;
                }
                ${ROUTE} [class*="board-content-container-"][class*="with-spotlight-"] [class*="board-content-"] { padding-left: 1rem !important; }
                ${ROUTE} [class*="board-content-container-"][class*="with-spotlight-"] [class*="board-spotlight-"] { margin-left: -1rem !important; }
                ${ROUTE} #imberio-cw-spotlight-host,
                ${ROUTE} #${HERO_HOST_ID} { margin-left: -1rem !important; margin-right: -1rem !important; width: calc(100% + 2rem) !important; }
            `);
        } else {
            chunks.push(`${ROUTE} #${HERO_HOST_ID} { margin-left: -1rem !important; margin-right: -1rem !important; width: calc(100% + 2rem) !important; }`);
        }

        const padX = state.contentPadding === "edge" ? "24px" : state.contentPadding === "spacious" ? "56px" : fullWidth ? "34px" : null;
        if (padX) {
            chunks.push(`
                ${ROUTE} [class*="board-content-"] [class*="meta-row-container-"],
                ${ROUTE} [class*="discover-content-"] [class*="catalog-container-"],
                ${ROUTE} [class*="library-content-"] [class*="meta-items-container-"] {
                    padding-left: ${padX} !important; padding-right: ${padX} !important;
                }
            `);
        }

        if (state.billboardMode === "hidden" || state.billboardMode === "cinemeta") {
            chunks.push(`
                ${ROUTE} [class*="board-content-"] > [class*="board-spotlight-"],
                ${ROUTE} [class*="board-content-"] > [class*="spotlight-"]:not(#${HERO_HOST_ID}):not(#imberio-cw-spotlight-host) {
                    display: none !important;
                }
            `);
        }
        if (
            state.billboardMode === "hidden" ||
            (state.billboardMode === "cinemeta" &&
                (state.billboardSource === "trending-series" || state.billboardSource === "trending-movies"))
        ) {
            chunks.push(`${ROUTE} #imberio-cw-spotlight-host { display: none !important; }`);
        }

        // 16:9 LANDSCAPE CONTINUE WATCHING CARDS
        if (state.cwCardMode === "landscape" || state.cwCardMode === "landscape-logo") {
            chunks.push(`
                ${ROUTE} [class*="continue-watching-row-"] [class*="meta-items-container-"] {
                    display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important;
                    overflow-x: auto !important; overflow-y: visible !important; gap: 14px !important; padding: 6px 4px 12px !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="meta-item-container-"] {
                    flex: 0 0 clamp(276px, 24vw, 356px) !important; width: clamp(276px, 24vw, 356px) !important;
                    min-width: 260px !important; max-width: 360px !important; padding: 0.35rem !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="meta-item-container-"] [class*="poster-container-"] {
                    padding-top: 0 !important; padding-bottom: 0 !important; height: auto !important;
                    aspect-ratio: 16 / 9 !important; position: relative !important; overflow: hidden !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="poster-image-layer-"] { opacity: 0.01 !important; }
                ${ROUTE} [class*="continue-watching-row-"] .ts-cw-art {
                    position: absolute !important; inset: 0 !important; z-index: -2 !important;
                    background-size: cover !important; background-position: center 22% !important;
                    transition: transform 320ms ${t.motion.spring} !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="meta-item-container-"]:hover .ts-cw-art { transform: scale(1.05) !important; }
                ${ROUTE} [class*="continue-watching-row-"] .ts-cw-art::after {
                    content: "" !important; position: absolute !important; inset: 0 !important;
                    background: linear-gradient(180deg, rgba(${t.bgRgb}, 0.08) 0%, rgba(${t.bgRgb}, 0.25) 45%, rgba(${t.bgRgb}, 0.88) 100%) !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] .ts-cw-logo {
                    position: absolute !important; left: 14px !important; bottom: 24px !important;
                    max-width: 56% !important; max-height: 40% !important; width: auto !important; height: auto !important;
                    object-fit: contain !important; object-position: left bottom !important; z-index: 0 !important;
                    filter: drop-shadow(0 3px 12px rgba(0, 0, 0, 0.88)) !important; pointer-events: none !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="play-icon-layer-"] {
                    width: 3.1rem !important; height: 3.1rem !important; margin-left: -1.55rem !important; margin-top: -1.55rem !important;
                    opacity: 0 !important; transition: opacity 180ms ease, transform 180ms ease !important;
                }
                ${ROUTE} [class*="continue-watching-row-"] [class*="meta-item-container-"]:hover [class*="play-icon-layer-"] { opacity: 1 !important; }
            `);
        }

        // SCULPTURAL TOP 10 RANKED ROW NUMERALS
        if (state.rankedRows) {
            chunks.push(`
                ${ROUTE} .ts-rank-badge {
                    position: absolute !important; left: 6px !important; bottom: 2px !important; z-index: 2 !important;
                    font-family: ${t.font.css} !important; font-size: 56px !important; font-weight: 900 !important;
                    line-height: 0.84 !important; letter-spacing: -0.06em !important;
                    color: rgba(${t.bgRgb}, 0.78) !important; -webkit-text-stroke: 2px rgba(255, 255, 255, 0.9) !important;
                    text-shadow: 0 6px 22px rgba(0, 0, 0, 0.9), 0 0 18px rgba(${t.accentRgb}, 0.45) !important;
                    pointer-events: none !important; user-select: none !important;
                    transition: -webkit-text-stroke-color 180ms ease, transform 220ms ${t.motion.spring} !important;
                }
                ${ROUTE} [class*="meta-item-container-"]:hover .ts-rank-badge {
                    -webkit-text-stroke-color: ${t.accentLight} !important;
                    ${t.motion.enabled ? "transform: scale(1.06) !important;" : ""}
                }
            `);
        }

        // POSTERS, SQUIRCLES, HOVER, TITLES, PROGRESS & WATCHED BADGE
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
            [data-imberio-bcs-custom="1"] { padding-top: 8px !important; padding-bottom: 12px !important; }
            ${ROUTE} [class*="meta-item-container-"] [class*="poster-container-"] {
                border-radius: ${t.posterRadius}px !important;
                ${state.posterStyle === "squircle" ? "corner-shape: squircle;" : ""}
                box-shadow: ${posterIdleShadow} !important;
                transition: transform ${t.motion.med} ${t.motion.spring}, box-shadow ${t.motion.med} ease !important;
            }
            @media (prefers-reduced-motion: no-preference) {
                ${
                    state.posterHover !== "none"
                        ? `${ROUTE} [class*="meta-item-container-"]:hover [class*="poster-container-"] {
                                transform: ${hoverScale} !important; box-shadow: ${posterHoverShadow} !important; z-index: 4 !important;
                           }`
                        : `${ROUTE} [class*="meta-item-container-"]:hover [class*="poster-container-"] { box-shadow: ${posterHoverShadow} !important; }`
                }
            }
        `);

        if (state.posterTitles === "hover") {
            chunks.push(`
                ${ROUTE} [class*="meta-item-container-"] [class*="title-bar-container-"] {
                    opacity: 0 !important; transform: translateY(-4px) !important;
                    transition: opacity 180ms ease, transform 180ms ease !important;
                }
                ${ROUTE} [class*="meta-item-container-"]:hover [class*="title-bar-container-"] { opacity: 1 !important; transform: translateY(0) !important; }
            `);
        } else if (state.posterTitles === "hidden") {
            chunks.push(`${ROUTE} [class*="meta-item-container-"] [class*="title-bar-container-"] { display: none !important; }`);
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
                ${ROUTE} [class*="progress-bar-layer-"] { height: 4px !important; border-radius: 2px !important; left: 8px !important; right: 8px !important; bottom: 8px !important; }
                ${ROUTE} [class*="progress-bar-layer-"] [class*="progress-bar-"]:not([class*="background"]) { background: #e50914 !important; }
            `);
        } else if (state.progressStyle === "thick") {
            chunks.push(`
                ${ROUTE} [class*="progress-bar-layer-"] { height: 7px !important; border-radius: 99px !important; }
                ${ROUTE} [class*="progress-bar-layer-"] [class*="progress-bar-"]:not([class*="background"]) {
                    background: linear-gradient(90deg, ${t.accent}, ${t.secondary}) !important;
                }
            `);
        }

        if (state.watchedBadge === "hidden") {
            chunks.push(`${ROUTE} [class*="watched-icon-layer-"] { display: none !important; }`);
        } else if (state.watchedBadge === "accent") {
            chunks.push(`${ROUTE} [class*="watched-icon-layer-"] { --notice-color: ${t.accent} !important; --notice-foreground-color: ${t.accentFg} !important; }`);
        }

        chunks.push(buildDetailsAndPagesCSS(t, ROUTE));
        return chunks.join("\n");
    }

    // ========================================================================
    // LAYER 3: LIVE MORPH PILLS (STREMIO NAV BAR + TVTIME CALENDAR TABS)
    // ========================================================================
    function clearNavMorphPills() {
        document.querySelectorAll(`[${NAV_MORPH_ATTR}="1"]`).forEach((el) => el.remove());
        document.querySelectorAll('[data-ts-morph-ready="1"]').forEach((el) => el.removeAttribute("data-ts-morph-ready"));
    }

    function syncNavMorphPills() {
        if (!alive) return;
        const motion = getMotionTokens();
        if (!motion.enabled || isCompletelyDefault() || state.navPosition === "autohide") {
            clearNavMorphPills();
            return;
        }
        const bars = document.querySelectorAll('[class*="vertical-nav-bar-container-"]');
        bars.forEach((bar) => {
            const rect = bar.getBoundingClientRect();
            if (!rect || rect.width < 20 || rect.height < 20) return;
            const selected = bar.querySelector('[class*="nav-tab-button-container-"].selected');
            if (!selected) {
                const oldPill = bar.querySelector(`:scope > [${NAV_MORPH_ATTR}="1"]`);
                if (oldPill) oldPill.style.opacity = "0";
                return;
            }
            const sRect = selected.getBoundingClientRect();
            if (sRect.width < 8 || sRect.height < 8) return;

            let pill = bar.querySelector(`:scope > [${NAV_MORPH_ATTR}="1"]`);
            if (!pill) {
                pill = document.createElement("div");
                pill.className = "ts-nav-morph-pill";
                pill.setAttribute(NAV_MORPH_ATTR, "1");
                pill.setAttribute("aria-hidden", "true");
                bar.insertBefore(pill, bar.firstChild);
            }
            bar.setAttribute("data-ts-morph-ready", "1");

            const x = Math.round(sRect.left - rect.left + bar.scrollLeft);
            const y = Math.round(sRect.top - rect.top + bar.scrollTop);
            const w = Math.round(sRect.width);
            const h = Math.round(sRect.height);
            const rad = state.navPosition === "top" || state.navPosition === "bottom" ? "999px" : `${Math.max(10, Number(state.radius || 12))}px`;
            const key = `${x},${y},${w},${h},${rad}`;
            if (morphNavCache.get(bar) !== key) {
                morphNavCache.set(bar, key);
                pill.style.opacity = "1";
                pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
                pill.style.width = `${w}px`;
                pill.style.height = `${h}px`;
                pill.style.borderRadius = rad;
            }
        });
    }

    function syncTvtcTabMorphIndicator(shadow) {
        if (!shadow) return;
        const motion = getMotionTokens();
        const tabsBar = shadow.querySelector(".tabs");
        if (!tabsBar) return;
        const existing = tabsBar.querySelector(`:scope > [${TVTC_MORPH_ATTR}="1"]`);
        if (!motion.enabled || isCompletelyDefault() || !state.syncPlugins) {
            if (existing) existing.remove();
            tabsBar.removeAttribute("data-ts-tabs-morph");
            return;
        }
        const activeTabEl = tabsBar.querySelector(".tab.active");
        if (!activeTabEl) return;

        const bRect = tabsBar.getBoundingClientRect();
        const aRect = activeTabEl.getBoundingClientRect();
        if (!bRect.width || !aRect.width) return;

        let ind = existing;
        if (!ind) {
            ind = document.createElement("div");
            ind.className = "ts-tvtc-morph-ind";
            ind.setAttribute(TVTC_MORPH_ATTR, "1");
            ind.setAttribute("aria-hidden", "true");
            tabsBar.insertBefore(ind, tabsBar.firstChild);
        }
        tabsBar.setAttribute("data-ts-tabs-morph", "1");

        const isPill = state.tvtcTabStyle === "pills" || state.tvtcTabStyle === "glass-bar";
        const x = Math.round(aRect.left - bRect.left);
        const y = isPill ? Math.round(aRect.top - bRect.top) : Math.round(bRect.height - 2);
        const w = Math.round(aRect.width);
        const h = isPill ? Math.round(aRect.height) : 2;
        const key = `${x},${y},${w},${h},${state.tvtcTabStyle}`;
        if (morphTvtcCache.get(tabsBar) !== key) {
            morphTvtcCache.set(tabsBar, key);
            ind.style.transform = `translate3d(${x}px, ${y}px, 0)`;
            ind.style.width = `${w}px`;
            ind.style.height = `${h}px`;
        }
    }

    // ========================================================================
    // LAYER 4: INTERACTIVE UX ENGINES (BILLBOARD, 16:9 CW, RANKS, HOVER CARD)
    // ========================================================================
    function parseMetaFromEl(itemEl) {
        if (!itemEl) return null;
        const link = itemEl.tagName === "A" ? itemEl : itemEl.querySelector('a[href^="#/detail/"]');
        const href = link?.getAttribute("href") || "";
        const m = href.match(/^#\/detail\/(series|movie)\/([^/?#]+)/i);
        if (!m) return null;
        const type = m[1].toLowerCase();
        const id = decodeURIComponent(m[2]);
        const titleEl = itemEl.querySelector('[class*="title-label-"]') || itemEl.querySelector('[class*="title-"]');
        const imgEl = itemEl.querySelector('img[class*="poster-image-"]') || itemEl.querySelector("img");
        return {
            type,
            id,
            href,
            detailsHref: `#/detail/${type}/${encodeURIComponent(id)}`,
            name: (titleEl?.textContent || link?.getAttribute("title") || id).trim(),
            poster: imgEl?.currentSrc || imgEl?.src || (/^tt\d+$/i.test(id) ? `https://images.metahub.space/poster/medium/${id}/img` : ""),
        };
    }

    function findActiveBoardContent() {
        const list = Array.from(document.querySelectorAll('[class*="board-content-"]'));
        for (let i = list.length - 1; i >= 0; i--) {
            const el = list[i];
            if (!el || !el.isConnected) continue;
            const cs = window.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            const rect = el.getBoundingClientRect();
            if (rect.width > 200 && rect.height > 100) return el;
        }
        return null;
    }

    // --- 4A. CINEMETA ROTATING HERO BILLBOARD ---
    function stopHeroTimer() {
        if (heroRotateTimer) { clearInterval(heroRotateTimer); heroRotateTimer = null; }
    }

    function removeHeroBillboard() {
        stopHeroTimer();
        document.getElementById(HERO_HOST_ID)?.remove();
    }

    function renderHeroBillboard() {
        const host = document.getElementById(HERO_HOST_ID);
        if (!host || !host.shadowRoot) return;
        if (!heroSlides.length) { host.style.display = "none"; return; }

        host.style.display = "block";
        if (heroIdx >= heroSlides.length) heroIdx = 0;
        const slide = heroSlides[heroIdx];
        const t = computeTokens();
        const styleMode = state.billboardStyle || "netflix";
        const isApple = styleMode === "appletv";
        const isMax = styleMode === "max";
        const padX = state.contentPadding === "edge" ? "36px" : state.contentPadding === "spacious" ? "68px" : "52px";
        const heroH = isApple ? "clamp(480px, 62vh, 660px)" : isMax ? "clamp(490px, 60vh, 640px)" : "clamp(440px, 56vh, 600px)";

        const ctaBg = state.playBtnStyle === "white" || isApple ? "#ffffff" : state.playBtnStyle === "glass" ? `rgba(${t.accentRgb}, 0.28)` : t.accent;
        const ctaFg = state.playBtnStyle === "white" || isApple ? "#0c0b11" : state.playBtnStyle === "glass" ? "#ffffff" : t.accentFg;

        const shadow = host.shadowRoot;
        shadow.innerHTML = `
            <style>
                :host { all: initial; display: block; width: 100%; font-family: ${t.font.css}; color: ${t.text}; -webkit-font-smoothing: antialiased; }
                *, *::before, *::after { box-sizing: border-box; }
                .hero { position: relative; width: 100%; height: ${heroH}; overflow: hidden; display: flex; align-items: flex-end; user-select: none; background: transparent; }
                .art-stage {
                    position: absolute; inset: 0; pointer-events: none;
                    -webkit-mask-image: linear-gradient(180deg, rgba(0,0,0,0.45) 0%, #000 18%, #000 62%, rgba(0,0,0,0.45) 84%, transparent 100%);
                    mask-image: linear-gradient(180deg, rgba(0,0,0,0.45) 0%, #000 18%, #000 62%, rgba(0,0,0,0.45) 84%, transparent 100%);
                }
                .bg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 22%; transform: scale(1.01); }
                @media (prefers-reduced-motion: no-preference) {
                    .bg-img { animation: ${t.motion.enabled ? (isMax ? "kenBurns 14s ease-out forwards" : "heroFade 420ms ease-out") : "none"}; }
                }
                @keyframes heroFade { from { opacity: 0.25; transform: scale(1.035); } to { opacity: 1; transform: scale(1.01); } }
                @keyframes kenBurns { from { opacity: 0.25; transform: scale(1.07); } to { opacity: 1; transform: scale(1); } }
                .scrim {
                    position: absolute; inset: 0; pointer-events: none;
                    background: ${
                        isApple
                            ? `linear-gradient(180deg, rgba(${t.bgRgb}, 0.72) 0%, rgba(${t.bgRgb}, 0.12) 24%, rgba(${t.bgRgb}, 0.18) 54%, rgba(${t.bgRgb}, 0.94) 100%)`
                            : `linear-gradient(180deg, rgba(${t.bgRgb}, 0.82) 0%, rgba(${t.bgRgb}, 0.16) 24%, transparent 45%, rgba(${t.bgRgb}, 0.92) 100%),
                               linear-gradient(90deg, rgba(${t.bgRgb}, 0.92) 0%, rgba(${t.bgRgb}, 0.62) 34%, rgba(${t.bgRgb}, 0.14) 64%, transparent 100%)`
                    };
                }
                .content {
                    position: relative; z-index: 3; width: 100%; padding: 0 ${padX} ${isApple ? "52px" : "48px"};
                    display: flex; flex-direction: ${isApple ? "column" : "row"};
                    align-items: ${isApple ? "center" : "flex-end"}; justify-content: ${isApple ? "flex-end" : "space-between"};
                    text-align: ${isApple ? "center" : "left"}; gap: ${isApple ? "16px" : "28px"};
                }
                .info { max-width: ${isApple ? "640px" : "560px"}; display: flex; flex-direction: column; align-items: ${isApple ? "center" : "flex-start"}; gap: 12px; }
                @media (prefers-reduced-motion: no-preference) {
                    .info { animation: ${t.motion.enabled ? `riseIn ${t.motion.med} ${t.motion.spring}` : "none"}; }
                }
                @keyframes riseIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
                .kicker {
                    display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px; border-radius: 999px;
                    background: rgba(${t.accentRgb}, 0.2); border: 1px solid rgba(${t.accentRgb}, 0.45);
                    color: ${t.accentLight}; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; backdrop-filter: blur(10px);
                }
                .logo {
                    max-width: ${isApple ? "380px" : "340px"}; max-height: 92px; width: auto; height: auto;
                    object-fit: contain; object-position: ${isApple ? "center bottom" : "left bottom"};
                    filter: drop-shadow(0 6px 24px rgba(0, 0, 0, 0.72));
                }
                .title-fb { font-size: clamp(30px, 3.8vw, 48px); font-weight: 800; letter-spacing: -0.025em; line-height: 1.06; color: #fff; text-shadow: 0 4px 22px rgba(0, 0, 0, 0.72); }
                .meta { display: flex; align-items: center; justify-content: ${isApple ? "center" : "flex-start"}; gap: 10px; flex-wrap: wrap; font-size: 13.5px; font-weight: 600; color: rgba(${t.textRgb}, 0.88); }
                .imdb { display: inline-flex; align-items: center; gap: 5px; font-weight: 700; color: #fff; }
                .imdb-tag { padding: 1px 6px; border-radius: 4px; background: #f5c518; color: #111; font-size: 10.5px; font-weight: 900; }
                .genres { color: rgba(${t.textRgb}, 0.66); font-weight: 500; }
                .desc { font-size: 14px; line-height: 1.54; color: rgba(${t.textRgb}, 0.8); display: -webkit-box; -webkit-line-clamp: ${isApple ? "2" : "3"}; -webkit-box-orient: vertical; overflow: hidden; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.58); }
                .acts { display: flex; align-items: center; gap: 10px; margin-top: 4px; }
                .btn-cta {
                    height: 44px; padding: 0 26px; border-radius: ${t.btnRadius};
                    border: ${state.playBtnStyle === "glass" ? `1px solid rgba(${t.accentRgb}, 0.65)` : "0"};
                    background: ${ctaBg}; color: ${ctaFg}; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer;
                    display: inline-flex; align-items: center; gap: 9px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
                    transition: transform 160ms ${t.motion.spring}, filter 140ms ease;
                }
                .btn-cta:hover { filter: brightness(1.08); transform: translateY(-1.5px); }
                .btn-cta:active { transform: scale(0.96); }
                .btn-sec {
                    height: 44px; padding: 0 18px; border-radius: ${t.btnRadius}; border: 1px solid rgba(255, 255, 255, 0.18);
                    background: rgba(255, 255, 255, 0.1); backdrop-filter: blur(12px); color: #fff;
                    font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
                    transition: background 140ms ease, border-color 140ms ease, transform 150ms ${t.motion.spring};
                }
                .btn-sec:hover { background: rgba(255, 255, 255, 0.2); border-color: rgba(255, 255, 255, 0.34); transform: translateY(-1px); }
                .btn-sec:active { transform: scale(0.96); }
                .controls { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
                .cbtn {
                    width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.14);
                    background: rgba(${t.modalRgb}, 0.52); backdrop-filter: blur(10px); color: rgba(255, 255, 255, 0.86); cursor: pointer;
                    display: inline-flex; align-items: center; justify-content: center; transition: background 140ms ease, color 140ms ease, transform 150ms ease;
                }
                .cbtn:hover { background: rgba(${t.accentRgb}, 0.45); color: #fff; transform: scale(1.06); }
                .dots { display: inline-flex; align-items: center; gap: 5px; padding: 0 4px; }
                .dot { width: 16px; height: 4px; border-radius: 99px; border: 0; padding: 0; background: rgba(255, 255, 255, 0.26); cursor: pointer; transition: width 240ms ${t.motion.spring}, background-color 200ms ease; }
                .dot.active { width: 28px; background: ${t.accent}; box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.7); }
            </style>
            <div class="hero" id="ts-hero-root">
                <div class="art-stage">
                    ${slide.background ? `<img class="bg-img" src="${escapeHtml(slide.background)}" alt="" />` : ""}
                    <div class="scrim"></div>
                </div>
                <div class="content">
                    <div class="info">
                        ${slide.kicker ? `<div class="kicker">${escapeHtml(slide.kicker)}</div>` : ""}
                        ${
                            slide.logo
                                ? `<img class="logo" id="ts-hero-logo" src="${escapeHtml(slide.logo)}" alt="${escapeHtml(slide.name)}" />`
                                : `<div class="title-fb">${escapeHtml(slide.name)}</div>`
                        }
                        <div class="meta">
                            ${slide.releaseInfo ? `<span>${escapeHtml(slide.releaseInfo)}</span>` : ""}
                            ${slide.runtime ? `<span>${escapeHtml(slide.runtime)}</span>` : ""}
                            ${slide.imdbRating ? `<span class="imdb">${escapeHtml(slide.imdbRating)} <span class="imdb-tag">IMDb</span></span>` : ""}
                            ${slide.genres?.length ? `<span class="genres">${escapeHtml(slide.genres.join(" · "))}</span>` : ""}
                        </div>
                        ${slide.description ? `<div class="desc">${escapeHtml(slide.description)}</div>` : ""}
                        <div class="acts">
                            <button type="button" class="btn-cta" data-ts-play="1">${ICON_PLAY}<span>Watch Now</span></button>
                            <button type="button" class="btn-sec" data-ts-info="1">${ICON_INFO}<span>Details</span></button>
                        </div>
                    </div>
                    ${
                        heroSlides.length > 1
                            ? `<div class="controls">
                                <button type="button" class="cbtn" data-ts-prev="1" aria-label="Previous slide">${ICON_PREV}</button>
                                <div class="dots">
                                    ${heroSlides
                                        .map((s, i) => `<button type="button" class="dot ${i === heroIdx ? "active" : ""}" data-ts-dot="${i}" title="${escapeHtml(s.name)}" aria-label="${escapeHtml(s.name)}"></button>`)
                                        .join("")}
                                </div>
                                <button type="button" class="cbtn" data-ts-next="1" aria-label="Next slide">${ICON_NEXT}</button>
                                <button type="button" class="cbtn" data-ts-pause="1" aria-label="${heroPaused ? "Play rotation" : "Pause rotation"}" title="${heroPaused ? "Play rotation" : "Pause rotation"}">${heroPaused ? ICON_PLAY : ICON_PAUSE}</button>
                            </div>`
                            : ""
                    }
                </div>
            </div>
        `;

        const logoEl = shadow.getElementById("ts-hero-logo");
        if (logoEl) {
            logoEl.addEventListener("error", () => {
                const div = document.createElement("div");
                div.className = "title-fb";
                div.textContent = slide.name;
                logoEl.replaceWith(div);
            });
        }
        const root = shadow.getElementById("ts-hero-root");
        if (root) {
            root.addEventListener("mouseenter", () => { heroHovered = true; });
            root.addEventListener("mouseleave", () => { heroHovered = false; });
        }
        shadow.querySelector("[data-ts-play]")?.addEventListener("click", () => { location.hash = slide.href; });
        shadow.querySelector("[data-ts-info]")?.addEventListener("click", () => { location.hash = slide.detailsHref; });
        shadow.querySelector("[data-ts-prev]")?.addEventListener("click", () => { heroIdx = (heroIdx - 1 + heroSlides.length) % heroSlides.length; renderHeroBillboard(); });
        shadow.querySelector("[data-ts-next]")?.addEventListener("click", () => { heroIdx = (heroIdx + 1) % heroSlides.length; renderHeroBillboard(); });
        shadow.querySelector("[data-ts-pause]")?.addEventListener("click", () => { heroPaused = !heroPaused; renderHeroBillboard(); });
        shadow.querySelectorAll("[data-ts-dot]").forEach((d) => {
            d.addEventListener("click", () => {
                const i = Number(d.getAttribute("data-ts-dot"));
                if (Number.isFinite(i)) { heroIdx = i; renderHeroBillboard(); }
            });
        });
    }

    async function buildHeroSlides(board) {
        if (heroBuilding) return;
        heroBuilding = true;
        try {
            const source = state.billboardSource || "board";
            let picks = [];

            if (source === "trending-series" || source === "trending-movies") {
                const type = source === "trending-series" ? "series" : "movie";
                const resp = await fetch(`${CINEMETA_BASE}/catalog/${type}/top.json`);
                if (resp.ok) {
                    const data = await resp.json();
                    picks = (data?.metas || []).slice(0, 10).map((m, idx) => ({
                        type,
                        id: m.imdb_id || m.id,
                        href: `#/detail/${type}/${encodeURIComponent(m.imdb_id || m.id)}`,
                        detailsHref: `#/detail/${type}/${encodeURIComponent(m.imdb_id || m.id)}`,
                        name: m.name || m.id,
                        kicker: `Trending #${idx + 1} · ${type === "series" ? "Series" : "Movie"}`,
                    }));
                }
            } else {
                const rows = Array.from(board.querySelectorAll('[class*="board-row-"], [class*="meta-row-container-"]'));
                const targetRows =
                    source === "cw"
                        ? rows.filter((r) => /continue-watching-row-/i.test(r.className || ""))
                        : rows.filter((r) => !/continue-watching-row-/i.test(r.className || ""));
                const seen = new Set();
                for (const row of targetRows) {
                    const rowName = (row.querySelector('[class*="title-"]')?.textContent || "").trim().replace(/\s+/g, " ");
                    const items = Array.from(row.querySelectorAll('[class*="meta-item-container-"]')).slice(0, 4);
                    for (const it of items) {
                        const info = parseMetaFromEl(it);
                        if (!info || !info.id || seen.has(info.id)) continue;
                        seen.add(info.id);
                        picks.push({ ...info, kicker: rowName || "Featured" });
                        if (picks.length >= 10) break;
                    }
                    if (picks.length >= 10) break;
                }
            }

            if (!picks.length) { heroBuilding = false; return; }
            const metas = await Promise.all(picks.slice(0, 8).map((p) => getCinemetaMeta(p.type, p.id)));
            const candidates = [];
            metas.forEach((m, i) => {
                if (m && m.background) candidates.push({ ...picks[i], ...m, kicker: picks[i].kicker });
            });
            const okFlags = await Promise.all(candidates.map((c) => preloadImage(c.background)));
            const ready = candidates.filter((_, i) => okFlags[i]).slice(0, 6);
            if (ready.length && alive) {
                heroSlides = ready;
                heroIdx = 0;
                renderHeroBillboard();
                stopHeroTimer();
                heroRotateTimer = setInterval(() => {
                    if (!alive || heroPaused || heroHovered || !isBoardRoute() || heroSlides.length < 2) return;
                    heroIdx = (heroIdx + 1) % heroSlides.length;
                    renderHeroBillboard();
                }, 9000);
            }
        } catch {}
        heroBuilding = false;
    }

    function syncHeroBillboard() {
        if (!alive) return;
        const cwPluginActive = Boolean(document.getElementById("imberio-cw-spotlight-host"));
        if (state.billboardMode !== "cinemeta" || (cwPluginActive && state.billboardSource !== "trending-series" && state.billboardSource !== "trending-movies")) {
            removeHeroBillboard();
            return;
        }
        if (!isBoardRoute()) {
            if (isPopupRoute() && (window.__imberioPopupPanelsEnabled || document.documentElement.classList.contains("imberio-route-modal-active"))) return;
            removeHeroBillboard();
            return;
        }
        const board = findActiveBoardContent();
        if (!board) return;

        let host = document.getElementById(HERO_HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = HERO_HOST_ID;
            host.style.cssText = "display:block;width:100%;flex:0 0 auto;position:relative;z-index:2;margin-bottom:-14px;";
            host.attachShadow({ mode: "open" });
            board.insertBefore(host, board.firstChild);
        } else if (host.parentElement !== board) {
            board.insertBefore(host, board.firstChild);
        }

        const sig = `${state.billboardSource}`;
        if (sig !== heroSourceSig || !heroSlides.length) {
            heroSourceSig = sig;
            void buildHeroSlides(board);
        } else {
            renderHeroBillboard();
        }
    }

    // --- 4B. 16:9 LANDSCAPE CONTINUE WATCHING ---
    function clearContinueWatchingDecor() {
        document.querySelectorAll('[data-ts-cw-own="1"]').forEach((el) => el.remove());
    }

    function decorateContinueWatching() {
        if (!alive) return;
        if (state.cwCardMode !== "landscape" && state.cwCardMode !== "landscape-logo") {
            clearContinueWatchingDecor();
            return;
        }
        const wantLogo = state.cwCardMode === "landscape-logo";
        document.querySelectorAll('[class*="continue-watching-row-"] [class*="meta-item-container-"]').forEach((item) => {
            const poster = item.querySelector('[class*="poster-container-"]');
            if (!poster) return;
            const info = parseMetaFromEl(item);
            if (!info) return;

            let art = poster.querySelector(':scope > .ts-cw-art[data-ts-cw-own="1"]');
            if (art && art.dataset.tsId !== info.id) { art.remove(); art = null; }
            if (!art) {
                art = document.createElement("div");
                art.className = "ts-cw-art";
                art.setAttribute("data-ts-cw-own", "1");
                art.dataset.tsId = info.id;
                if (info.poster) art.style.backgroundImage = `url("${info.poster}")`;
                poster.appendChild(art);

                getCinemetaMeta(info.type, info.id).then((m) => {
                    if (!alive || !art.isConnected || art.dataset.tsId !== info.id) return;
                    const bgUrl = m?.background || (/^tt\d+$/i.test(info.id) ? `https://images.metahub.space/background/large/${info.id}/img` : "");
                    if (bgUrl) {
                        preloadImage(bgUrl).then((ok) => {
                            if (ok && art.isConnected && art.dataset.tsId === info.id) art.style.backgroundImage = `url("${bgUrl}")`;
                        });
                    }
                    if (wantLogo) {
                        const logoUrl = m?.logo || (/^tt\d+$/i.test(info.id) ? `https://images.metahub.space/logo/medium/${info.id}/img` : "");
                        if (logoUrl && !poster.querySelector(':scope > .ts-cw-logo[data-ts-cw-own="1"]')) {
                            const lg = document.createElement("img");
                            lg.className = "ts-cw-logo";
                            lg.setAttribute("data-ts-cw-own", "1");
                            lg.alt = "";
                            lg.src = logoUrl;
                            lg.addEventListener("error", () => lg.remove());
                            poster.appendChild(lg);
                        }
                    }
                });
            } else if (!wantLogo) {
                poster.querySelectorAll(':scope > .ts-cw-logo[data-ts-cw-own="1"]').forEach((l) => l.remove());
            } else if (wantLogo && !poster.querySelector(':scope > .ts-cw-logo[data-ts-cw-own="1"]')) {
                getCinemetaMeta(info.type, info.id).then((m) => {
                    if (!alive || !poster.isConnected || !wantLogo) return;
                    const logoUrl = m?.logo || (/^tt\d+$/i.test(info.id) ? `https://images.metahub.space/logo/medium/${info.id}/img` : "");
                    if (logoUrl && !poster.querySelector(':scope > .ts-cw-logo[data-ts-cw-own="1"]')) {
                        const lg = document.createElement("img");
                        lg.className = "ts-cw-logo";
                        lg.setAttribute("data-ts-cw-own", "1");
                        lg.alt = "";
                        lg.src = logoUrl;
                        lg.addEventListener("error", () => lg.remove());
                        poster.appendChild(lg);
                    }
                });
            }
        });
    }

    // --- 4C. SCULPTURAL TOP 10 RANKED ROW NUMERALS ---
    function clearRankDecor() {
        document.querySelectorAll('[data-ts-rank-own="1"]').forEach((el) => el.remove());
    }

    function decorateRankedRows() {
        if (!alive) return;
        if (!state.rankedRows || !isBoardRoute()) { clearRankDecor(); return; }
        const board = findActiveBoardContent();
        if (!board) return;
        board.querySelectorAll('[class*="board-row-"], [class*="meta-row-container-"]').forEach((row) => {
            if (/continue-watching-row-/i.test(row.className || "")) return;
            const title = (row.querySelector('[class*="title-"]')?.textContent || "").trim();
            if (!/\b(popular|top|featured|trending)\b/i.test(title)) {
                row.querySelectorAll('[data-ts-rank-own="1"]').forEach((el) => el.remove());
                return;
            }
            const items = Array.from(row.querySelectorAll('[class*="meta-item-container-"]')).filter((el) => {
                if (el.getAttribute("data-imberio-bcs-orig") === "1") return false;
                return window.getComputedStyle(el).display !== "none";
            });
            items.slice(0, 10).forEach((item, idx) => {
                const poster = item.querySelector('[class*="poster-container-"]');
                if (!poster) return;
                let badge = poster.querySelector(':scope > .ts-rank-badge[data-ts-rank-own="1"]');
                if (!badge) {
                    badge = document.createElement("span");
                    badge.className = "ts-rank-badge";
                    badge.setAttribute("data-ts-rank-own", "1");
                    badge.setAttribute("aria-hidden", "true");
                    poster.appendChild(badge);
                }
                const label = String(idx + 1);
                if (badge.textContent !== label) badge.textContent = label;
            });
        });
    }

    // --- 4D. NETFLIX-STYLE INTERACTIVE HOVER PREVIEW CARD ---
    function hideHoverPreview() {
        if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
        if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
        hoverOpen = false;
        hoverActiveEl = null;
        document.getElementById(HOVER_HOST_ID)?.remove();
    }

    function renderHoverPreview(rect, info, meta) {
        if (!alive || !state.hoverPreview || !hoverActiveEl) return;
        const t = computeTokens();
        const cardW = 312, estH = 310, safeTop = 44;
        const left = Math.max(14, Math.min(window.innerWidth - cardW - 14, Math.round(rect.left + rect.width / 2 - cardW / 2)));
        const top = Math.max(safeTop, Math.min(window.innerHeight - estH - 14, Math.round(rect.top - 20)));

        let host = document.getElementById(HOVER_HOST_ID);
        if (!host) { host = document.createElement("div"); host.id = HOVER_HOST_ID; document.body.appendChild(host); }
        const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
        const bgUrl = meta?.background || info.poster;
        const logoUrl = meta?.logo || "";
        const title = meta?.name || info.name;

        shadow.innerHTML = `
            <style>
                :host { all: initial; position: fixed; inset: 0; z-index: 2147482800; pointer-events: none; font-family: ${t.font.css}; color: ${t.text}; -webkit-font-smoothing: antialiased; }
                *, *::before, *::after { box-sizing: border-box; }
                @keyframes popCard { from { opacity: 0; transform: scale(0.91) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }
                .card {
                    position: fixed; left: ${left}px; top: ${top}px; width: ${cardW}px;
                    border-radius: ${Math.max(12, t.radius + 2)}px; background: rgba(${t.modalRgb}, 0.96);
                    backdrop-filter: blur(${Math.max(18, t.blur)}px) saturate(1.5);
                    border: 1px solid rgba(${t.accentRgb}, 0.38);
                    box-shadow: 0 28px 68px rgba(0, 0, 0, 0.8), 0 0 24px rgba(${t.accentRgb}, 0.18);
                    overflow: hidden; pointer-events: auto;
                }
                @media (prefers-reduced-motion: no-preference) {
                    .card { animation: ${t.motion.enabled ? `popCard ${t.motion.fast} ${t.motion.spring}` : "none"}; }
                }
                .media { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: ${t.bg}; }
                .media img.bg { width: 100%; height: 100%; object-fit: cover; object-position: center 22%; display: block; }
                .media::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 28%, rgba(${t.modalRgb}, 0.96) 100%); }
                .mlogo { position: absolute; left: 14px; bottom: 10px; z-index: 2; max-width: 62%; max-height: 46px; object-fit: contain; object-position: left bottom; filter: drop-shadow(0 3px 10px rgba(0, 0, 0, 0.85)); }
                .mtitle { position: absolute; left: 14px; right: 14px; bottom: 10px; z-index: 2; font-size: 16px; font-weight: 800; color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,0.85); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .body { padding: 10px 14px 14px; display: flex; flex-direction: column; gap: 8px; }
                .acts { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
                .acts-l { display: flex; align-items: center; gap: 7px; }
                .play { height: 32px; padding: 0 15px; border-radius: ${t.btnRadius}; border: 0; background: ${t.accent}; color: ${t.accentFg}; font: inherit; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; transition: transform 140ms ease, filter 140ms ease; }
                .play:hover { filter: brightness(1.1); transform: translateY(-1px); }
                .det { height: 32px; padding: 0 12px; border-radius: ${t.btnRadius}; border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.07); color: ${t.text}; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
                .det:hover { background: rgba(255, 255, 255, 0.16); }
                .imdb { font-size: 12px; font-weight: 700; color: #fff; display: inline-flex; align-items: center; gap: 4px; }
                .imdb b { padding: 1px 5px; border-radius: 4px; background: #f5c518; color: #111; font-size: 10px; font-weight: 900; }
                .meta { font-size: 11.5px; color: rgba(${t.textRgb}, 0.65); display: flex; gap: 8px; flex-wrap: wrap; }
                .chips { display: flex; gap: 5px; flex-wrap: wrap; }
                .chip { font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 99px; background: rgba(${t.accentRgb}, 0.16); border: 1px solid rgba(${t.accentRgb}, 0.34); color: ${t.accentLight}; }
                .desc { font-size: 12px; line-height: 1.45; color: rgba(${t.textRgb}, 0.78); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
            </style>
            <div class="card" id="ts-hc-card">
                <div class="media">
                    ${bgUrl ? `<img class="bg" src="${escapeHtml(bgUrl)}" alt="" />` : ""}
                    ${logoUrl ? `<img class="mlogo" id="ts-hc-logo" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(title)}" />` : `<div class="mtitle">${escapeHtml(title)}</div>`}
                </div>
                <div class="body">
                    <div class="acts">
                        <div class="acts-l">
                            <button type="button" class="play" data-hc-open="1">${ICON_PLAY}<span>Watch</span></button>
                            <button type="button" class="det" data-hc-det="1">Details</button>
                        </div>
                        ${meta?.imdbRating ? `<span class="imdb">${escapeHtml(meta.imdbRating)} <b>IMDb</b></span>` : ""}
                    </div>
                    <div class="meta">
                        ${meta?.releaseInfo ? `<span>${escapeHtml(meta.releaseInfo)}</span>` : ""}
                        ${meta?.runtime ? `<span>· ${escapeHtml(meta.runtime)}</span>` : ""}
                        <span>· ${info.type === "series" ? "Series" : "Movie"}</span>
                    </div>
                    ${meta?.genres?.length ? `<div class="chips">${meta.genres.map((g) => `<span class="chip">${escapeHtml(g)}</span>`).join("")}</div>` : ""}
                    ${meta?.description ? `<div class="desc">${escapeHtml(meta.description)}</div>` : ""}
                </div>
            </div>
        `;

        const logoImg = shadow.getElementById("ts-hc-logo");
        if (logoImg) {
            logoImg.addEventListener("error", () => {
                const div = document.createElement("div");
                div.className = "mtitle";
                div.textContent = title;
                logoImg.replaceWith(div);
            });
        }
        const card = shadow.getElementById("ts-hc-card");
        card?.addEventListener("mouseenter", () => { if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; } });
        card?.addEventListener("mouseleave", () => { hoverCloseTimer = setTimeout(hideHoverPreview, 100); });
        shadow.querySelector("[data-hc-open]")?.addEventListener("click", () => { const target = info.href; hideHoverPreview(); location.hash = target; });
        shadow.querySelector("[data-hc-det]")?.addEventListener("click", () => { const target = info.detailsHref; hideHoverPreview(); location.hash = target; });
        hoverOpen = true;
    }

    function onGlobalMouseOver(e) {
        if (!alive || !state.hoverPreview || studioOpen || isPlayerRoute()) return;
        if (document.documentElement.classList.contains("imberio-route-modal-active")) return;
        const item = e.target?.closest?.('[class*="meta-item-container-"]');
        if (!item) return;
        if (item === hoverActiveEl) { if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; } return; }
        const info = parseMetaFromEl(item);
        if (!info || !info.id) return;

        if (hoverOpenTimer) clearTimeout(hoverOpenTimer);
        if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
        hoverActiveEl = item;
        const delay = hoverOpen ? 120 : 380;

        hoverOpenTimer = setTimeout(async () => {
            hoverOpenTimer = null;
            if (!alive || hoverActiveEl !== item || !item.isConnected) return;
            const rect = item.getBoundingClientRect();
            if (rect.width < 40 || rect.height < 40) return;
            const cached = metaCache[`${info.type}:${info.id}`]?.meta || null;
            renderHoverPreview(rect, info, cached);
            if (!cached) {
                const fresh = await getCinemetaMeta(info.type, info.id);
                if (alive && hoverActiveEl === item && hoverOpen && fresh) {
                    renderHoverPreview(item.getBoundingClientRect(), info, fresh);
                }
            }
        }, delay);
    }

    function onGlobalMouseOut(e) {
        if (!hoverActiveEl) return;
        const fromItem = e.target?.closest?.('[class*="meta-item-container-"]');
        if (!fromItem || fromItem !== hoverActiveEl) return;
        const toEl = e.relatedTarget;
        if (toEl && (fromItem.contains(toEl) || toEl.id === HOVER_HOST_ID || toEl.closest?.(`#${HOVER_HOST_ID}`))) return;
        if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
        hoverCloseTimer = setTimeout(hideHoverPreview, 120);
    }

    // ========================================================================
    // LAYER 5: DEEP SHADOW DOM SYNC (FULL TVTIME CALENDAR INNER OVERHAUL!)
    // ========================================================================
    function buildCalendarInnerLayoutCSS(t) {
        const m = t.motion;
        const chunks = [];

        // 1. Tabs & Nav Bar Morph Styles
        if (state.tvtcTabStyle === "pills") {
            chunks.push(`
                .nav-bar { border-bottom-color: rgba(255, 255, 255, 0.06) !important; padding-bottom: 10px !important; }
                .tabs {
                    position: relative !important; gap: 6px !important; padding: 4px !important; border-radius: 999px !important;
                    background: rgba(${t.surfaceRgb}, 0.56) !important; border: 1px solid rgba(255, 255, 255, 0.08) !important;
                }
                .tab { position: relative !important; z-index: 1 !important; padding: 7px 15px !important; border-radius: 999px !important; transition: color ${m.fast} ease !important; }
                .tab.active::after { display: none !important; }
                .tabs:not([data-ts-tabs-morph="1"]) .tab.active { background: ${t.accent} !important; color: ${t.accentFg} !important; }
                .tabs:not([data-ts-tabs-morph="1"]) .tab.active .tab-num { color: ${t.accentFg} !important; opacity: 0.85 !important; }
                .tabs[data-ts-tabs-morph="1"] .tab.active { color: ${t.accentFg} !important; }
                .tabs[data-ts-tabs-morph="1"] .tab.active .tab-num { color: ${t.accentFg} !important; opacity: 0.85 !important; }
                .ts-tvtc-morph-ind {
                    position: absolute !important; top: 0 !important; left: 0 !important; z-index: 0 !important;
                    border-radius: 999px !important; background: ${t.accent} !important;
                    box-shadow: 0 6px 20px rgba(${t.accentRgb}, 0.42) !important; pointer-events: none !important;
                    transition: transform ${m.med} ${m.spring}, width ${m.med} ${m.spring}, height ${m.med} ${m.spring} !important;
                }
            `);
        } else if (state.tvtcTabStyle === "glass-bar") {
            chunks.push(`
                .nav-bar {
                    background: rgba(${t.modalRgb}, 0.64) !important;
                    backdrop-filter: blur(${Math.max(16, t.blur)}px) saturate(1.5) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    border-radius: ${Math.max(14, t.radius + 4)}px !important;
                    padding: 8px 14px !important; margin-bottom: 24px !important;
                    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.08) !important;
                }
                .nav-controls { padding-bottom: 0 !important; }
                .tabs { position: relative !important; gap: 4px !important; }
                .tab { position: relative !important; z-index: 1 !important; padding: 8px 14px !important; border-radius: ${Math.max(10, t.radius)}px !important; }
                .tab.active::after { display: none !important; }
                .tabs:not([data-ts-tabs-morph="1"]) .tab.active { background: rgba(${t.accentRgb}, 0.24) !important; }
                .ts-tvtc-morph-ind {
                    position: absolute !important; top: 0 !important; left: 0 !important; z-index: 0 !important;
                    border-radius: ${Math.max(10, t.radius)}px !important;
                    background: rgba(${t.accentRgb}, 0.24) !important;
                    border: 1px solid rgba(${t.accentRgb}, 0.5) !important;
                    box-shadow: 0 4px 16px rgba(${t.accentRgb}, 0.26) !important; pointer-events: none !important;
                    transition: transform ${m.med} ${m.spring}, width ${m.med} ${m.spring}, height ${m.med} ${m.spring} !important;
                }
            `);
        } else {
            chunks.push(`
                .tabs { position: relative !important; }
                .tabs[data-ts-tabs-morph="1"] .tab.active::after { opacity: 0 !important; }
                .ts-tvtc-morph-ind {
                    position: absolute !important; top: 0 !important; left: 0 !important; z-index: 2 !important;
                    border-radius: 99px !important; background: ${t.accent} !important;
                    box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.8) !important; pointer-events: none !important;
                    transition: transform ${m.med} ${m.spring}, width ${m.med} ${m.spring} !important;
                }
            `);
        }

        // 2. Upcoming & Recently Aired Inner Layout Modes
        if (state.tvtcLayout === "grid") {
            chunks.push(`
                .banner-list {
                    display: grid !important;
                    grid-template-columns: repeat(auto-fill, minmax(460px, 1fr)) !important;
                    gap: 16px !important;
                    align-items: start !important;
                }
                .banner-list .ep-item-wrap.is-open { grid-column: 1 / -1 !important; }
                @media (max-width: 1040px) { .banner-list { grid-template-columns: 1fr !important; } }
                .ep-banner-show { font-size: 19px !important; }
            `);
        } else if (state.tvtcLayout === "timeline") {
            chunks.push(`
                .banner-list {
                    position: relative !important;
                    padding-left: 28px !important;
                    gap: 16px !important;
                }
                .banner-list::before {
                    content: "" !important; position: absolute !important; left: 9px !important; top: 18px !important; bottom: 18px !important;
                    width: 2px !important; border-radius: 99px !important;
                    background: linear-gradient(180deg, ${t.accent} 0%, rgba(${t.accentRgb}, 0.35) 55%, rgba(255, 255, 255, 0.08) 100%) !important;
                }
                .banner-list .ep-item-wrap { position: relative !important; }
                .banner-list .ep-item-wrap::before {
                    content: "" !important; position: absolute !important; left: -24px !important; top: 50% !important;
                    width: 10px !important; height: 10px !important; border-radius: 50% !important;
                    transform: translateY(-50%) !important; background: ${t.bg} !important;
                    border: 2.5px solid ${t.accent} !important; box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.65) !important; z-index: 4 !important;
                }
                .banner-list .ep-item-wrap:first-child::before {
                    background: ${t.accent} !important; width: 12px !important; height: 12px !important; left: -25px !important;
                }
            `);
        } else if (state.tvtcLayout === "minimal") {
            chunks.push(`
                .banner-list { gap: 9px !important; }
                .ep-banner {
                    background: rgba(${t.surfaceRgb}, 0.54) !important;
                    backdrop-filter: blur(${Math.max(12, t.blur)}px) !important;
                    box-shadow: none !important;
                }
                .ep-banner-art { opacity: 0.22 !important; }
                .ep-banner-poster { width: 52px !important; height: 76px !important; }
                .ep-banner-show { font-size: 17px !important; }
            `);
        }

        // 3. Stats & Bento Inner Layout Modes
        if (state.tvtcStatsStyle === "bento") {
            chunks.push(`
                .stats-hero, .kpi-card, .panel, .clist-card, .hi-card {
                    background: rgba(${t.surfaceRgb}, 0.52) !important;
                    backdrop-filter: blur(${Math.max(18, t.blur)}px) saturate(1.5) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
                    border-radius: ${Math.max(16, t.radius + 6)}px !important;
                    transition: transform ${m.med} ${m.spring}, border-color ${m.fast} ease, box-shadow ${m.med} ease !important;
                }
                .kpi-card:hover, .panel:hover, .clist-card:hover {
                    ${m.enabled ? "transform: translateY(-2px) !important;" : ""}
                    border-color: rgba(${t.accentRgb}, 0.5) !important;
                }
                .stats-hero {
                    background:
                        radial-gradient(circle at 86% 14%, rgba(${t.accentRgb}, 0.24), transparent 52%),
                        radial-gradient(circle at 12% 88%, rgba(${t.secondaryRgb}, 0.14), transparent 52%),
                        rgba(${t.modalRgb}, 0.72) !important;
                }
            `);
        } else if (state.tvtcStatsStyle === "hero-glass") {
            chunks.push(`
                .stats-hero, .kpi-card, .panel, .clist-card, .hi-card {
                    background: rgba(${t.bgRgb}, 0.42) !important;
                    backdrop-filter: blur(${Math.max(22, t.blur)}px) saturate(1.65) !important;
                    border: 1px solid rgba(${t.accentRgb}, 0.22) !important;
                    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08) !important;
                }
            `);
        }

        // 4. My Shows Card Architecture (Overlay Glass Posters vs Minimal vs Classic)
        if (state.tvtcShowCardStyle === "overlay") {
            chunks.push(`
                .show-card {
                    position: relative !important;
                    border-radius: ${Math.max(12, t.posterRadius)}px !important;
                    ${state.posterStyle === "squircle" ? "corner-shape: squircle;" : ""}
                    overflow: hidden !important;
                }
                .show-poster-wrap { aspect-ratio: 2 / 3.1 !important; }
                .show-poster-wrap::after {
                    content: "" !important; position: absolute !important; inset: 0 !important;
                    background: linear-gradient(180deg, transparent 36%, rgba(${t.bgRgb}, 0.72) 72%, rgba(${t.bgRgb}, 0.96) 100%) !important;
                    pointer-events: none !important;
                }
                .show-next { bottom: auto !important; top: 8px !important; }
                .show-body {
                    position: absolute !important; left: 0 !important; right: 0 !important; bottom: 0 !important; z-index: 3 !important;
                    background: transparent !important; padding: 10px 11px 11px !important;
                }
                .show-prog-track { position: relative !important; z-index: 4 !important; }
                .show-card:hover .show-poster { ${m.enabled ? "transform: scale(1.05) !important;" : ""} transition: transform ${m.med} ${m.spring} !important; }
            `);
        } else if (state.tvtcShowCardStyle === "minimal") {
            chunks.push(`
                .show-card {
                    background: transparent !important; border-color: transparent !important; box-shadow: none !important;
                }
                .show-poster-wrap {
                    border-radius: ${Math.max(8, t.posterRadius)}px !important;
                    border: ${t.borderCss} !important;
                    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.42) !important;
                }
                .show-body { padding: 8px 3px 4px !important; }
            `);
        }

        // 5. Morph physics inside Calendar
        if (m.enabled) {
            chunks.push(`
                .btn, .btn-open, .circle-btn, .view-seg-btn, .seg-btn, .clist-add-btn, .show-card, .ep-banner, .c-card, .clist-item {
                    transition: transform ${m.fast} ${m.spring}, background-color ${m.fast} ease, border-color ${m.fast} ease, box-shadow ${m.med} ease, color ${m.fast} ease !important;
                }
                .btn:active, .btn-open:active, .circle-btn:active, .clist-add-btn:active { transform: scale(0.96) !important; }
                .show-card:hover { transform: translateY(-4px) scale(1.015) !important; }
                .clist-item:hover { transform: translateY(-3px) !important; }
            `);
        }

        return chunks.join("\n");
    }

    function buildShadowCSSForHost(host, t) {
        const id = host.id || "";
        const sb = buildScrollbarCSS(t, true);
        const fontRule = state.fontFamily !== "default" ? `font-family: ${t.font.css} !important;` : "";

        if (id === "imberio-cw-spotlight-host") {
            const padX = state.contentPadding === "edge" ? "36px" : state.contentPadding === "spacious" ? "72px" : "56px";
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
                .prog-fill { background: linear-gradient(90deg, ${t.accent}, ${t.accentLight}) !important; box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.65) !important; }
                .kicker-pill { background: rgba(${t.accentRgb}, 0.24) !important; border-color: rgba(${t.accentRgb}, 0.48) !important; }
                .kicker-dot { background: ${t.accentLight} !important; }
            `;
        }

        if (id === "imberio-rm-header-host") {
            return `
                :host { ${fontRule} }
                .switcher {
                    background: rgba(${t.surfaceRgb}, 0.65) !important; border-color: rgba(255, 255, 255, 0.1) !important;
                    border-radius: ${Math.max(10, t.radius)}px !important; backdrop-filter: blur(${t.blur}px) !important;
                }
                .sw-btn { transition: background-color 180ms ease, color 180ms ease, transform 150ms ${t.motion.spring} !important; }
                .sw-btn.active { background: ${t.accent} !important; color: ${t.accentFg} !important; box-shadow: 0 4px 16px rgba(${t.accentRgb}, 0.42) !important; }
            `;
        }

        if (id === "imberio-plugins-modal-host" || id === "imberio-plugins-embedded-host") {
            return `
                :host { color: ${t.text} !important; ${fontRule} }
                .sheet {
                    background: radial-gradient(620px 210px at 50% 0%, rgba(${t.accentRgb}, 0.24), transparent 72%), ${t.modalBg} !important;
                    border-color: rgba(${t.accentRgb}, 0.26) !important; border-radius: ${Math.max(14, t.radius + 8)}px !important;
                }
                .sw-btn.active, .tab.active, .btn.primary, .toggle.on, .sw.on {
                    background: ${t.accent} !important; color: ${t.accentFg} !important; border-color: rgba(${t.accentRgb}, 0.65) !important;
                }
                .btn.primary:hover:not(:disabled) { background: ${t.accentHover} !important; }
                .btn.install { background: rgba(${t.accentRgb}, 0.18) !important; border-color: rgba(${t.accentRgb}, 0.45) !important; color: ${t.accentLight} !important; }
                .btn.install:hover:not(:disabled) { background: ${t.accent} !important; color: ${t.accentFg} !important; }
                .search:focus { border-color: rgba(${t.accentRgb}, 0.65) !important; }
                .card, .plugin-card, .pcard {
                    background: rgba(${t.surfaceRgb}, 0.56) !important; border-radius: ${t.radius}px !important; border: ${t.borderCss} !important;
                    transition: transform ${t.motion.fast} ${t.motion.spring}, border-color 160ms ease !important;
                }
                .card:hover, .plugin-card:hover, .pcard:hover {
                    border-color: ${t.borderHoverCss} !important;
                    ${t.motion.enabled ? "transform: translateY(-2px) !important;" : ""}
                }
                ${sb}
            `;
        }

        if (id === "tvtc-host" || id === "tvtc-detail-modal-host" || id === "tvtc-status-popover-host") {
            const bannerPad = state.tvtcDensity === "compact" ? "12px 18px" : state.tvtcDensity === "cinematic" ? "24px 28px" : "18px 24px";
            const bannerMinH = state.tvtcDensity === "compact" ? "104px" : state.tvtcDensity === "cinematic" ? "168px" : "136px";
            const gridMinCol = state.tvtcShowsGrid === "dense" ? "142px" : state.tvtcShowsGrid === "large" ? "205px" : "168px";
            const btnSolidCSS =
                state.tvtcBtnStyle === "accent"
                    ? `.btn-solid, .btn-open { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; border-radius: ${t.btnRadius} !important; }
                       .btn-solid:hover, .btn-open:hover { background: ${t.accentHover} !important; border-color: ${t.accentHover} !important; color: ${t.accentFg} !important; }`
                    : state.tvtcBtnStyle === "glass"
                      ? `.btn-solid, .btn-open { background: rgba(${t.accentRgb}, 0.22) !important; border-color: rgba(${t.accentRgb}, 0.52) !important; color: ${t.text} !important; backdrop-filter: blur(12px) !important; border-radius: ${t.btnRadius} !important; }
                         .btn-solid:hover, .btn-open:hover { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; }`
                      : `.btn-solid, .btn-open { border-radius: ${t.btnRadius} !important; }`;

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
                .tab.active::after { background: ${t.accent} !important; box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.65) !important; }
                .view-seg-btn.active, .seg-btn.active, .hi-mode-btn.active {
                    background: rgba(${t.accentRgb}, 0.24) !important; color: ${t.text} !important; box-shadow: inset 0 0 0 1px rgba(${t.accentRgb}, 0.5) !important;
                }
                .show-sort option { background: ${t.modalBg} !important; color: ${t.text} !important; }
                ${btnSolidCSS}
                .ep-banner {
                    background: ${t.surface} !important; border-radius: ${Math.max(10, t.radius + 2)}px !important;
                    border: ${t.borderCss} !important; min-height: ${bannerMinH} !important; padding: ${bannerPad} !important;
                }
                .ep-banner.is-next { min-height: calc(${bannerMinH} + 14px) !important; border-color: rgba(${t.accentRgb}, 0.42) !important; }
                .ep-banner:hover, .ep-item-wrap:not(.is-open):hover .ep-banner {
                    border-color: rgba(${t.accentRgb}, 0.78) !important;
                    box-shadow: 0 0 0 1px rgba(${t.accentRgb}, 0.3), 0 12px 32px rgba(${t.accentRgb}, 0.18) !important;
                }
                .ep-banner-scrim {
                    background:
                        linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.74) 46%, rgba(${t.bgRgb}, 0.48) 78%, rgba(${t.bgRgb}, 0.86) 100%),
                        linear-gradient(0deg, rgba(${t.bgRgb}, 0.84) 0%, transparent 60%) !important;
                }
                .ep-banner.is-today .ep-banner-date-sub { color: ${t.accentLight} !important; }
                .ep-item-wrap.is-open { background: ${t.modalBg} !important; border-color: rgba(${t.accentRgb}, 0.45) !important; box-shadow: 0 30px 90px rgba(0,0,0,0.72), 0 0 44px rgba(${t.accentRgb}, 0.14) !important; }
                .ep-open-backdrop::after, .dm-hero-bg::after {
                    background:
                        linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.62) 48%, rgba(${t.bgRgb}, 0.44) 76%, rgba(${t.bgRgb}, 0.86) 100%),
                        linear-gradient(180deg, rgba(${t.bgRgb}, 0.14) 0%, rgba(${t.bgRgb}, 0.68) 68%, ${t.modalBg} 100%) !important;
                }
                .ep-comment-lip {
                    border-color: rgba(${t.accentRgb}, 0.36) !important;
                    background: radial-gradient(ellipse 46% 100% at 50% 100%, rgba(${t.accentRgb}, 0.2), transparent 72%), linear-gradient(180deg, rgba(${t.bgRgb}, 0.96) 0%, rgba(${t.surfaceRgb}, 0.96) 100%) !important;
                }
                .ep-comment-lip::before, .ep-comment-lip::after { background: linear-gradient(90deg, transparent, rgba(${t.accentRgb}, 0.36), transparent) !important; }
                .ep-comment-lip:hover { border-color: rgba(${t.accentRgb}, 0.72) !important; }
                .ep-rating-pill, .dm-rating-pill, .show-group-count, .hi-code-chip {
                    background: rgba(${t.accentRgb}, 0.18) !important; border-color: rgba(${t.accentRgb}, 0.38) !important; color: ${t.accentLight} !important;
                }
                .show-group-scrim { background: linear-gradient(90deg, rgba(${t.bgRgb}, 0.94) 0%, rgba(${t.bgRgb}, 0.76) 55%, rgba(${t.bgRgb}, 0.88) 100%) !important; }
                .show-group.is-expanded { border-color: rgba(${t.accentRgb}, 0.48) !important; }
                .show-group.is-expanded .show-group-chevron { background: rgba(${t.accentRgb}, 0.26) !important; border-color: rgba(${t.accentRgb}, 0.55) !important; }
                .circle-btn { background: rgba(${t.bgRgb}, 0.58) !important; }
                .stats-hero {
                    border-radius: ${Math.max(12, t.radius + 4)}px !important; border: ${t.borderCss} !important;
                    background: radial-gradient(circle at 86% 18%, rgba(${t.accentRgb}, 0.14), transparent 54%), radial-gradient(circle at 14% 86%, rgba(${t.secondaryRgb}, 0.08), transparent 54%), ${t.surface} !important;
                }
                .hero-expand-handle { color: rgba(${t.accentRgb}, 0.65) !important; }
                .hero-expand-bar { background: linear-gradient(90deg, rgba(${t.accentRgb}, 0.28), ${t.accentLight}, rgba(${t.accentRgb}, 0.28)) !important; }
                .hero-expand-handle:hover .hero-expand-bar { background: linear-gradient(90deg, rgba(${t.accentRgb}, 0.6), ${t.accentLight}, rgba(${t.accentRgb}, 0.6)) !important; box-shadow: 0 0 12px rgba(${t.accentRgb}, 0.6) !important; }
                .hero-expand-handle:hover .hero-expand-chev { color: ${t.accentLight} !important; }
                .hero-insights-body { border-top-color: rgba(${t.accentRgb}, 0.18) !important; }
                .hi-card { background: rgba(${t.modalRgb}, 0.62) !important; border-radius: ${t.radius}px !important; border: ${t.borderCss} !important; }
                .hi-prog-fill, .hi-origin-bar { background: linear-gradient(90deg, ${t.accentDark}, ${t.accentLight}) !important; }
                .hi-link, .c-ext-link { color: ${t.accentLight} !important; }
                .hi-grave-row:hover { background: rgba(${t.accentRgb}, 0.15) !important; border-color: rgba(${t.accentRgb}, 0.36) !important; }
                .hi-resync-btn { background: rgba(${t.accentRgb}, 0.16) !important; border-color: rgba(${t.accentRgb}, 0.36) !important; color: ${t.accentLight} !important; }
                .hi-resync-btn:hover { background: rgba(${t.accentRgb}, 0.3) !important; color: #fff !important; }
                .kpi-card, .panel, .clist-card { border-radius: ${Math.max(10, t.radius + 2)}px !important; border: ${t.borderCss} !important; }
                .clist-card.is-drop-target { border-color: rgba(${t.accentRgb}, 0.72) !important; background: rgba(${t.accentRgb}, 0.14) !important; box-shadow: 0 0 0 1px rgba(${t.accentRgb}, 0.35), 0 12px 32px rgba(0, 0, 0, 0.45) !important; }
                .clist-drag-ghost .clist-poster-wrap { box-shadow: 0 0 22px rgba(${t.accentRgb}, 0.45) !important; }
                .clist-drop-caret { background: linear-gradient(180deg, ${t.accentLight}, ${t.accent}) !important; box-shadow: 0 0 14px rgba(${t.accentRgb}, 0.9) !important; }
                .picker-card:hover { border-color: rgba(${t.accentRgb}, 0.55) !important; }
                .picker-filter-select:hover, .picker-filter-select:focus { border-color: rgba(${t.accentRgb}, 0.65) !important; }
                .picker-filter-select option { background: ${t.modalBg} !important; color: ${t.text} !important; }
                .picker-load-more-btn { border-color: rgba(${t.accentRgb}, 0.45) !important; background: rgba(${t.accentRgb}, 0.18) !important; color: ${t.accentLight} !important; }
                .picker-load-more-btn:hover:not(:disabled) { background: rgba(${t.accentRgb}, 0.32) !important; border-color: rgba(${t.accentRgb}, 0.72) !important; }
                .profile-spotlight-av { background: ${t.bg} !important; }
                .profile-spotlight-av.is-clickable:hover { border-color: rgba(${t.accentRgb}, 0.65) !important; box-shadow: 0 14px 34px rgba(0, 0, 0, 0.58), 0 0 22px rgba(${t.accentRgb}, 0.28) !important; }
                .profile-spotlight-fallback { background: linear-gradient(135deg, rgba(${t.accentRgb}, 0.58), rgba(${t.secondaryRgb}, 0.38)) !important; }
                .clist-add-btn { background: rgba(${t.accentRgb}, 0.22) !important; border-color: rgba(${t.accentRgb}, 0.5) !important; color: ${t.accentLight} !important; border-radius: ${t.btnRadius} !important; }
                .clist-add-btn:hover { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; }
                .clist-poster-wrap { border-radius: ${Math.max(4, Math.min(14, t.posterRadius - 2))}px !important; }
                .icon-sq:hover:not(:disabled) { background: rgba(${t.accentRgb}, 0.24) !important; border-color: rgba(${t.accentRgb}, 0.55) !important; }
                .stats-sec-wrap.is-arranging { border-color: rgba(${t.accentRgb}, 0.4) !important; background: rgba(${t.accentRgb}, 0.08) !important; }
                .stats-sec-wrap.is-dragging, .stats-sec-wrap.drag-over { border-color: ${t.accentLight} !important; background: rgba(${t.accentRgb}, 0.22) !important; }
                .stats-sec-rank { background: rgba(${t.accentRgb}, 0.26) !important; color: ${t.accentLight} !important; }
                .stats-sec-label { color: ${t.accentLight} !important; }
                .shows-grid { grid-template-columns: repeat(auto-fill, minmax(${gridMinCol}, 1fr)) !important; }
                .show-card { border-radius: ${Math.max(8, t.posterRadius)}px !important; border: ${t.borderCss} !important; background: ${t.surface} !important; }
                .show-card:hover { border-color: rgba(${t.accentRgb}, 0.72) !important; box-shadow: 0 10px 26px rgba(${t.accentRgb}, 0.18) !important; }
                .show-prog-fill.is-watching { background: linear-gradient(90deg, ${t.accent}, ${t.accentLight}) !important; box-shadow: 0 0 10px rgba(${t.accentRgb}, 0.55) !important; }
                .show-stat-text.is-watching { color: ${t.accentLight} !important; }
                .show-next.today { border-color: rgba(${t.accentRgb}, 0.6) !important; }
                .dm-sheet, .toast { background: ${t.modalBg} !important; border-color: rgba(${t.accentRgb}, 0.32) !important; border-radius: ${Math.max(12, t.radius + 4)}px !important; }
                .dm-close { background: rgba(${t.bgRgb}, 0.68) !important; }
                .dm-composer, .c-reply-box { background: rgba(${t.surfaceRgb}, 0.78) !important; border-color: rgba(${t.accentRgb}, 0.4) !important; }
                .dm-composer-url:focus, .c-reply-input:focus { border-color: rgba(${t.accentRgb}, 0.75) !important; }
                .c-card { background: rgba(${t.surfaceRgb}, 0.62) !important; border-radius: ${t.radius}px !important; border: ${t.borderCss} !important; }
                .c-card:hover { background: rgba(${t.surfaceRgb}, 0.88) !important; border-color: rgba(${t.accentRgb}, 0.48) !important; }
                .c-avatar, .c-reply-avatar, .c-inline-spoiler { background: rgba(${t.accentRgb}, 0.24) !important; color: ${t.accentLight} !important; }
                .c-inline-spoiler { color: transparent !important; }
                .c-inline-spoiler.revealed { background: rgba(${t.accentRgb}, 0.16) !important; color: ${t.text} !important; }
                .c-score, .c-spoiler-btn { background: rgba(${t.accentRgb}, 0.18) !important; border-color: rgba(${t.accentRgb}, 0.44) !important; color: ${t.accentLight} !important; }
                .c-quote { background: rgba(${t.accentRgb}, 0.1) !important; border-left-color: ${t.accent} !important; }
                .c-act-btn:hover, .c-act-btn.active, .sp-act:hover:not(:disabled), .sp-act.is-current {
                    background: rgba(${t.accentRgb}, 0.2) !important; border-color: rgba(${t.accentRgb}, 0.5) !important; color: ${t.text} !important;
                }
                .sp-act.primary { background: ${t.accent} !important; border-color: ${t.accent} !important; color: ${t.accentFg} !important; }
                .clist-strip::-webkit-scrollbar-thumb, .comments-grid::-webkit-scrollbar-thumb, .dm-body::-webkit-scrollbar-thumb, .hi-grave-list::-webkit-scrollbar-thumb { background: rgba(${t.accentRgb}, 0.32) !important; }
                .clist-strip::-webkit-scrollbar-thumb:hover, .hi-grave-list::-webkit-scrollbar-thumb:hover, .c-body-scroll::-webkit-scrollbar-thumb:hover { background: rgba(${t.accentRgb}, 0.65) !important; }
                ${id === "tvtc-host" ? buildCalendarInnerLayoutCSS(t) : ""}
                ${sb}
            `;
        }

        if (id === "imberio-notif-popover-host") {
            return `
                :host { ${fontRule} }
                .panel { background: ${t.modalBg} !important; color: ${t.text} !important; border-color: rgba(${t.accentRgb}, 0.24) !important; border-radius: ${Math.max(12, t.radius + 2)}px !important; }
                .hd { background: radial-gradient(120% 100% at 15% 0%, rgba(${t.accentRgb}, 0.26) 0%, transparent 72%) !important; }
                .unread-pill { background: rgba(${t.accentRgb}, 0.28) !important; color: ${t.accentLight} !important; }
                .read-all, .cta { color: ${t.accentLight} !important; }
                .tab.active::after { background: ${t.accent} !important; }
                .udot.purple { background: ${t.accent} !important; }
                ${sb}
            `;
        }

        if (id === "imberio-update-drawer-host" || id === "imberio-plugin-upd-drawer-host") {
            return `
                :host { ${fontRule} color: ${t.text} !important; }
                .drawer { background: radial-gradient(360px 140px at 18% 0%, rgba(${t.accentRgb}, 0.24), transparent 70%), ${t.modalBg} !important; border-color: rgba(${t.accentRgb}, 0.28) !important; border-radius: ${Math.max(12, t.radius + 4)}px !important; }
                .badge { background: rgba(${t.accentRgb}, 0.2) !important; border-color: rgba(${t.accentRgb}, 0.45) !important; color: ${t.accentLight} !important; }
                .ver-pill { background: rgba(${t.accentRgb}, 0.26) !important; color: ${t.accentLight} !important; }
                .btn:not(.ghost):not(.secondary), .cta-btn { background: ${t.accent} !important; color: ${t.accentFg} !important; }
                ${sb}
            `;
        }

        return `
            :host {
                --background-color-primary: ${t.bg}; --background-color-secondary: ${t.bg2};
                --modal-background-color: ${t.modalBg}; --surface-background-color: rgba(${t.surfaceRgb}, 0.56);
                --accent-background-color: ${t.accent}; --accent-color: ${t.accent}; --primary-accent-color: ${t.accent};
                --foreground-color-primary: ${t.text}; --foreground-color-secondary: ${t.muted}; --border-radius: ${t.radius}px;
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
            if (el && el.shadowRoot) { hosts.push(el); seen.add(el); }
        }
        document.querySelectorAll("body > *, .route-content > *").forEach((el) => {
            if (!el || el.id === DRAWER_HOST_ID || el.id === HERO_HOST_ID || el.id === HOVER_HOST_ID || seen.has(el) || !el.shadowRoot) return;
            hosts.push(el); seen.add(el);
        });

        for (const host of hosts) {
            const shadow = host.shadowRoot;
            if (!shadow) continue;
            const existing = shadow.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
            if (!shouldTheme) {
                if (existing) existing.remove();
                if (host.id === "tvtc-host") syncTvtcTabMorphIndicator(shadow);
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
            if (host.id === "tvtc-host") syncTvtcTabMorphIndicator(shadow);
            if (!observedShadows.has(shadow)) {
                observedShadows.add(shadow);
                const so = new MutationObserver((muts) => {
                    if (!alive) return;
                    if (state.syncPlugins && !isCompletelyDefault()) {
                        if (!shadow.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`)) {
                            scheduleSync();
                            return;
                        }
                        if (host.id === "tvtc-host") {
                            const onlyOwn = muts.every((m) => m.target?.hasAttribute?.(TVTC_MORPH_ATTR) || (m.addedNodes.length === 1 && m.addedNodes[0]?.hasAttribute?.(TVTC_MORPH_ATTR)));
                            if (!onlyOwn) requestAnimationFrame(() => syncTvtcTabMorphIndicator(shadow));
                        }
                    }
                });
                so.observe(shadow, { childList: true, subtree: host.id === "tvtc-host" });
            }
        }
    }

    function applyLiveTheme(useViewTransition = false) {
        const doApply = () => {
            syncRouteFlags();
            syncFontLink();

            const existing = document.getElementById(LIVE_STYLE_ID);
            if (isCompletelyDefault()) {
                if (existing) existing.remove();
                removeHeroBillboard();
                clearContinueWatchingDecor();
                clearRankDecor();
                clearNavMorphPills();
                hideHoverPreview();
                syncAllShadowRoots();
                return;
            }

            const t = computeTokens();
            const css = [buildColorAndTokenCSS(t), buildLayoutCSS(t), buildScrollbarCSS(t, false)].join("\n");
            let el = existing;
            if (!el) {
                el = document.createElement("style");
                el.id = LIVE_STYLE_ID;
                document.head.appendChild(el);
            }
            if (el.textContent !== css) el.textContent = css;

            syncAllShadowRoots();
            syncHeroBillboard();
            decorateContinueWatching();
            decorateRankedRows();
            if (!state.hoverPreview) hideHoverPreview();
            requestAnimationFrame(() => syncNavMorphPills());
        };

        const prefersReduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (useViewTransition && getMotionTokens().enabled && !prefersReduced && typeof document.startViewTransition === "function") {
            try { document.startViewTransition(doApply); return; } catch {}
        }
        doApply();
    }

    function scheduleSync() {
        if (!alive || syncRaf !== null) return;
        syncRaf = requestAnimationFrame(() => {
            syncRaf = null;
            if (!alive) return;
            syncRouteFlags();
            mountNavButton();
            if (!isCompletelyDefault()) {
                syncAllShadowRoots();
                syncHeroBillboard();
                decorateContinueWatching();
                decorateRankedRows();
                syncNavMorphPills();
            } else {
                clearNavMorphPills();
            }
        });
    }

    // ========================================================================
    // NAVBAR PALETTE BUTTON (PERSISTS ACROSS ALL ROUTES INCLUDING CALENDAR)
    // ========================================================================
    function ensureButtonStyle() {
        if (document.getElementById(BTN_STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = BTN_STYLE_ID;
        st.textContent = `
            #${BTN_WRAP_ID} { position: relative; display: inline-flex; align-items: center; margin-right: 4px; flex: 0 0 auto; z-index: 2; }
            #${BTN_WRAP_ID} .imberio-ts-btn {
                width: 36px; height: 36px; border-radius: 999px; border: 0; background: transparent;
                color: rgba(255, 255, 255, 0.78); display: inline-flex; align-items: center; justify-content: center;
                cursor: pointer; transition: background 160ms ease, color 160ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            #${BTN_WRAP_ID} .imberio-ts-btn:hover { background: rgba(255, 255, 255, 0.11); color: #ffffff; transform: scale(1.06); }
            #${BTN_WRAP_ID} .imberio-ts-btn:active { transform: scale(0.94); }
            #${BTN_WRAP_ID} .imberio-ts-btn.active { background: rgba(123, 91, 245, 0.24); color: #ffffff; }
        `;
        document.head.appendChild(st);
    }

    function isElementVisiblyRendered(el) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
            const cs = window.getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
            cur = cur.parentElement;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 10 && rect.height > 10;
    }

    function findVisibleNavbarAnchor() {
        const candidates = Array.from(
            document.querySelectorAll('[class*="horizontal-nav-bar-container-"] [class*="buttons-container-"], [class*="nav-bar-"] [class*="buttons-container-"]')
        );
        for (let i = candidates.length - 1; i >= 0; i--) {
            const c = candidates[i];
            if (!c || !c.isConnected) continue;
            if (c.closest('html.imberio-route-modal-active .route-container:last-child')) continue;
            if (isElementVisiblyRendered(c)) return c;
        }
        return null;
    }

    function mountNavButton() {
        if (!alive || isPlayerRoute()) return;
        ensureButtonStyle();
        const anchor = findVisibleNavbarAnchor();
        if (!anchor) return;

        let wrap = document.getElementById(BTN_WRAP_ID);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.id = BTN_WRAP_ID;
            wrap.innerHTML = `<button type="button" class="imberio-ts-btn" title="Theme Studio (Alt+Shift+T)" aria-label="Theme Studio">${ICON_PALETTE}</button>`;
            wrap.querySelector("button").addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation(); toggleStudio();
            });
        }
        if (wrap.parentElement !== anchor) {
            const bell = anchor.querySelector("#imberio-notif-bell-wrap");
            if (bell) anchor.insertBefore(wrap, bell);
            else anchor.insertBefore(wrap, anchor.firstChild);
        }
        const btn = wrap.querySelector("button");
        if (btn) btn.classList.toggle("active", studioOpen);
    }

    // ========================================================================
    // OPTION 3: CENTERED 3-COLUMN STUDIO WITH LIVE 16:9 VISUAL PREVIEW CANVAS
    // ========================================================================
    function triggerZoneFlash(zone) {
        flashZone = zone || "";
        if (flashTimer) clearTimeout(flashTimer);
        if (!flashZone) return;
        flashTimer = setTimeout(() => { flashZone = ""; }, 900);
    }

    function flashStatus(msg) {
        statusFlash = msg;
        if (statusTimer) clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { statusFlash = ""; renderStudio(); }, 2200);
        renderStudio();
    }

    function updateField(field, value, opts = {}) {
        state[field] = value;
        if (opts.markLayout && state.layoutId !== "custom") state.layoutId = "custom";
        if (["bg", "bg2", "surface", "modalBg", "accent", "secondary", "notice", "text", "muted"].includes(field)) {
            state.presetId = "custom";
        }
        if (opts.page) previewPage = opts.page;
        if (opts.flash) triggerZoneFlash(opts.flash);
        saveState();
        applyLiveTheme(false);
    }

    function applyLayoutPreset(lp) {
        if (!lp) return;
        if (lp.id === "default") {
            state = { ...DEFAULT_THEME };
        } else {
            state = { ...state, ...lp.layout, layoutId: lp.id };
            if (pairColorsOnLayout && lp.pairColorPreset) {
                const cp = COLOR_PRESETS.find((c) => c.id === lp.pairColorPreset);
                if (cp) {
                    state = {
                        ...state,
                        presetId: cp.id, bg: cp.bg, bg2: cp.bg2, surface: cp.surface, modalBg: cp.modalBg,
                        accent: cp.accent, secondary: cp.secondary, notice: cp.notice, text: cp.text, muted: cp.muted,
                        radius: cp.radius, blur: cp.blur, surfaceOpacity: cp.surfaceOpacity,
                        ambientGlow: cp.ambientGlow, glowIntensity: cp.glowIntensity,
                    };
                }
            }
        }
        heroSourceSig = "";
        triggerZoneFlash("all");
        saveState();
        applyLiveTheme(true);
        flashStatus(`Applied "${lp.name}"`);
    }

    function applyColorPreset(cp) {
        if (!cp) return;
        state = {
            ...state,
            presetId: cp.id, bg: cp.bg, bg2: cp.bg2, surface: cp.surface, modalBg: cp.modalBg,
            accent: cp.accent, secondary: cp.secondary, notice: cp.notice, text: cp.text, muted: cp.muted,
            radius: cp.radius, blur: cp.blur, surfaceOpacity: cp.surfaceOpacity,
            ambientGlow: cp.ambientGlow, glowIntensity: cp.glowIntensity,
        };
        triggerZoneFlash("accent");
        saveState();
        applyLiveTheme(true);
        flashStatus(`Palette: ${cp.name}`);
    }

    function ensureStudioHost() {
        let host = document.getElementById(DRAWER_HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = DRAWER_HOST_ID;
            host.style.cssText = "position:fixed;inset:0;z-index:2147483100;pointer-events:none;";
            const sr = host.attachShadow({ mode: "open" });
            const stopInputKey = (e) => {
                const el = e.target;
                if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
                    if (e.key !== "Escape") e.stopPropagation();
                }
            };
            sr.addEventListener("keydown", stopInputKey);
            sr.addEventListener("keyup", stopInputKey);
            sr.addEventListener("keypress", stopInputKey);
            document.body.appendChild(host);
        }
        return host;
    }

    function openStudio() {
        hideHoverPreview();
        studioOpen = true;
        studioPeeking = false;
        mountNavButton();
        renderStudio();
    }

    function closeStudio() {
        studioOpen = false;
        studioPeeking = false;
        document.getElementById(DRAWER_HOST_ID)?.remove();
        mountNavButton();
    }

    function toggleStudio() {
        if (studioOpen) closeStudio();
        else openStudio();
    }

    // --- LIVE 16:9 VISUAL MINIATURE SCREEN RENDERER (7 PAGES!) ---
    function renderMiniPreviewHtml(page, srcState, zoneHighlight = "") {
        const t = computeTokens(srcState);
        const nav = srcState.navPosition;
        const det = srcState.detailsLayout;
        const cw = srcState.cwCardMode;
        const cta = srcState.playBtnStyle;
        const bill = srcState.billboardMode;
        const billStyle = srcState.billboardStyle;
        const ranked = srcState.rankedRows;
        const dCard = srcState.detailsCardStyle;
        const calLayout = srcState.tvtcLayout;
        const calTab = srcState.tvtcTabStyle;
        const calStats = srcState.tvtcStatsStyle;
        const calShowCard = srcState.tvtcShowCardStyle;
        const calDens = srcState.tvtcDensity;
        const calBtn = srcState.tvtcBtnStyle;
        const fl = zoneHighlight;

        const ctaBg = cta === "white" ? "#ffffff" : cta === "accent" ? t.accent : cta === "glass" ? `rgba(${t.accentRgb}, 0.28)` : t.secondary;
        const ctaFg = cta === "white" ? "#0c0b11" : cta === "accent" ? t.accentFg : cta === "glass" ? "#ffffff" : t.actionFg;
        const ctaBorder = cta === "glass" ? `1px solid rgba(${t.accentRgb}, 0.65)` : "none";

        const calBtnBg = calBtn === "accent" ? t.accent : calBtn === "glass" ? `rgba(${t.accentRgb}, 0.26)` : "#f4f4f8";
        const calBtnFg = calBtn === "accent" ? t.accentFg : calBtn === "glass" ? "#ffffff" : "#0b0e14";

        const bgStyle = srcState.ambientGlow
            ? `background:radial-gradient(280px 140px at 50% -10%, rgba(${t.accentRgb}, ${Math.min(0.45, t.glowAlpha + 0.08)}), transparent 70%), linear-gradient(155deg, ${t.bg}, ${t.bg2});`
            : `background:linear-gradient(155deg, ${t.bg}, ${t.bg2});`;

        const navBar = () => {
            const z = fl === "nav" ? "pv-flash" : "";
            if (nav === "top") {
                return `<div class="pv-nav-top ${z}" style="background:rgba(${t.surfaceRgb},0.78);border-color:rgba(255,255,255,0.12);">
                    <span class="pv-nt active" style="background:rgba(${t.accentRgb},0.32);border-color:rgba(${t.accentRgb},0.55);color:#fff;">Home</span>
                    <span class="pv-nt">Discover</span><span class="pv-nt">Library</span><span class="pv-nt">Calendar</span>
                </div>`;
            }
            if (nav === "bottom") {
                return `<div class="pv-nav-dock ${z}" style="background:rgba(${t.modalRgb},0.84);border-color:rgba(255,255,255,0.16);">
                    <span class="pv-nt active" style="background:rgba(${t.accentRgb},0.34);border-color:rgba(${t.accentRgb},0.55);color:#fff;">Home</span>
                    <span class="pv-nt">Discover</span><span class="pv-nt">Library</span><span class="pv-nt">Calendar</span>
                </div>`;
            }
            if (nav === "left-labeled") {
                return `<div class="pv-nav-lglass ${z}" style="background:rgba(${t.modalRgb},0.76);border-right:1px solid rgba(255,255,255,0.09);">
                    <div class="pv-logo" style="background:${t.accent};"></div>
                    <div class="pv-li active" style="background:rgba(${t.accentRgb},0.28);border-color:rgba(${t.accentRgb},0.5);color:#fff;">Home</div>
                    <div class="pv-li">Discover</div><div class="pv-li">Library</div><div class="pv-li">Calendar</div>
                </div>`;
            }
            if (nav === "autohide") {
                return `<div class="pv-nav-edge ${z}" style="background:${t.accent};box-shadow:0 0 10px ${t.accent};"></div>`;
            }
            return `<div class="pv-nav-left ${z}" style="background:rgba(${t.bgRgb},0.75);border-right:1px solid rgba(255,255,255,0.08);">
                <div class="pv-logo" style="background:${t.accent};"></div>
                <div class="pv-ld active" style="background:rgba(${t.accentRgb},0.34);border:1px solid ${t.accent};"></div>
                <div class="pv-ld"></div><div class="pv-ld"></div><div class="pv-ld"></div>
            </div>`;
        };

        const padL = nav === "left-labeled" ? "74px" : nav === "left" ? "34px" : "14px";
        const padB = nav === "bottom" ? "34px" : "10px";

        // 1. HOME BOARD
        if (page === "home") {
            const isLand = cw === "landscape" || cw === "landscape-logo";
            const isAppleB = billStyle === "appletv";
            return `
                <div class="pv-scr" style="${bgStyle} color:${t.text}; font-family:${t.font.css};">
                    ${navBar()}
                    <div class="pv-pad" style="padding:8px 12px ${padB} ${padL};">
                        <div class="pv-tophead ${fl === "header" ? "pv-flash" : ""}">
                            <div class="pv-search ${srcState.searchStyle === "expand" ? "is-dot" : ""}" style="background:rgba(${t.surfaceRgb},0.7);border-radius:${srcState.searchStyle === "minimal" ? `${t.radius}px` : "99px"};">
                                ${srcState.searchStyle === "expand" ? "⌕" : "⌕ Search..."}
                            </div>
                            <div class="pv-av" style="border-color:${t.accent};"></div>
                        </div>
                        ${bill !== "hidden" ? `
                            <div class="pv-hero pv-art-bg ${fl === "billboard" ? "pv-flash" : ""}" style="border-radius:${Math.min(12, t.radius)}px;text-align:${isAppleB ? "center" : "left"};align-items:${isAppleB ? "center" : "flex-start"};">
                                <div class="pv-hero-scrim" style="background:linear-gradient(90deg, rgba(${t.bgRgb},0.94) 0%, rgba(${t.bgRgb},0.34) 68%, transparent 100%), linear-gradient(0deg, ${t.bg} 0%, transparent 65%);"></div>
                                <div class="pv-hero-in" style="align-items:${isAppleB ? "center" : "flex-start"};">
                                    <span class="pv-kicker" style="background:rgba(${t.accentRgb},0.28);color:${t.accentLight};border:1px solid rgba(${t.accentRgb},0.48);">${bill === "cinemeta" ? "CINEMETA HERO · 8.7 IMDb" : "SPOTLIGHT"}</span>
                                    <div class="pv-htitle">SEVERANCE</div>
                                    <div class="pv-hbtns">
                                        <span class="pv-cta" style="background:${ctaBg};color:${ctaFg};border:${ctaBorder};border-radius:${t.btnRadius};">▶ Watch</span>
                                        <span class="pv-secb" style="border-radius:${t.btnRadius};">Details</span>
                                    </div>
                                </div>
                            </div>
                        ` : ""}
                        <div class="pv-rtitle">Continue Watching</div>
                        <div class="pv-row ${fl === "cw" ? "pv-flash" : ""}">
                            ${isLand ? `
                                <div class="pv-cwl pv-art2" style="border-radius:${Math.min(14, t.posterRadius)}px;">
                                    <div class="pv-cwl-g">${cw === "landscape-logo" ? `<div class="pv-cwlogo">WHITE COLLAR</div>` : ""}<div class="pv-pbar"><span style="width:68%;background:${srcState.progressStyle === "crimson" ? "#e50914" : t.accent};"></span></div></div>
                                </div>
                                <div class="pv-cwl pv-art5" style="border-radius:${Math.min(14, t.posterRadius)}px;">
                                    <div class="pv-cwl-g">${cw === "landscape-logo" ? `<div class="pv-cwlogo">SILO · S2</div>` : ""}<div class="pv-pbar"><span style="width:45%;background:${srcState.progressStyle === "crimson" ? "#e50914" : t.accent};"></span></div></div>
                                </div>
                            ` : `
                                <div class="pv-card pv-art2" style="border-radius:${Math.min(14, t.posterRadius)}px;"><div class="pv-pbar"><span style="width:68%;background:${srcState.progressStyle === "crimson" ? "#e50914" : t.accent};"></span></div></div>
                                <div class="pv-card pv-art5" style="border-radius:${Math.min(14, t.posterRadius)}px;"><div class="pv-pbar"><span style="width:45%;background:${srcState.progressStyle === "crimson" ? "#e50914" : t.accent};"></span></div></div>
                            `}
                        </div>
                        <div class="pv-rtitle">Popular · Series</div>
                        <div class="pv-row ${fl === "posters" || fl === "ranked" ? "pv-flash" : ""}">
                            ${["pv-art1", "pv-art3", "pv-art4", "pv-art6", "pv-art2", "pv-art5"].map((cls, i) => `
                                <div class="pv-card ${cls}" style="border-radius:${Math.min(14, t.posterRadius)}px;">
                                    ${i === 0 && srcState.watchedBadge !== "hidden" ? `<span class="pv-wchk" style="background:${srcState.watchedBadge === "accent" ? t.accent : t.notice};color:${srcState.watchedBadge === "accent" ? t.accentFg : t.noticeFg};">✓</span>` : ""}
                                    ${ranked ? `<span class="pv-rk" style="color:${t.bg};">${i + 1}</span>` : ""}
                                </div>
                            `).join("")}
                        </div>
                    </div>
                </div>
            `;
        }

        // 2. SHOW DETAILS PAGE
        if (page === "details") {
            const isShelf = det === "appletv-shelf";
            const isSplit = det === "cinema-split";
            const isLeft = det === "left";
            const isMin = det === "minimal";
            const panelW = det === "wide" ? "43%" : isSplit ? "40%" : det === "compact" ? "31%" : "36%";
            const panelBg = srcState.detailsPanelStyle === "solid" ? `rgba(${t.modalRgb}, 0.96)` : srcState.detailsPanelStyle === "transparent" ? `rgba(${t.bgRgb}, 0.42)` : `rgba(${t.modalRgb}, 0.82)`;
            const epStyle = dCard === "cards"
                ? `background:rgba(${t.surfaceRgb}, 0.65); border:1px solid rgba(255,255,255,0.09); padding:4px; border-radius:${Math.max(4, t.radius - 4)}px;`
                : dCard === "compact"
                  ? `padding:2px 4px; border-left:2px solid ${t.accent};`
                  : `padding:3px 4px; border-bottom:1px solid rgba(255,255,255,0.06);`;

            const panelHtml = isShelf
                ? `<div class="pv-dshelf ${fl === "details" ? "pv-flash" : ""}" style="background:${panelBg};border:${t.borderCss};border-radius:${Math.max(10, t.radius)}px;">
                    <div class="pv-dsh-hd"><span>Season 2 · Horizontal Apple Shelf</span><span style="color:${t.accentLight};">◀ ▶</span></div>
                    <div class="pv-dsh-row">
                        ${["E4 · By the Book", "E5 · Unfinished", "E6 · Company Man", "E7 · Point Blank"].map((ep, i) => `
                            <div class="pv-dsh-card" style="${i === 2 ? `background:rgba(${t.accentRgb},0.22);border:1px solid ${t.accent};` : "background:rgba(255,255,255,0.05);"}border-radius:${Math.max(4, t.radius - 4)}px;">
                                <div class="pv-dsh-th pv-art${(i % 5) + 1}"></div>
                                <div class="pv-dsh-lbl">${ep}</div>
                            </div>
                        `).join("")}
                    </div>
                </div>`
                : `<div class="pv-dpanel ${fl === "details" ? "pv-flash" : ""}" style="width:${panelW};background:${panelBg};border:${t.borderCss};${isSplit ? "top:0;bottom:0;right:0;border-radius:0;" : isLeft ? `top:12px;bottom:12px;left:12px;border-radius:${Math.max(8, t.radius)}px;` : isMin ? `top:16px;bottom:16px;right:16px;border-radius:${Math.max(12, t.radius + 2)}px;` : `top:12px;bottom:12px;right:12px;border-radius:${Math.max(8, t.radius)}px;`}">
                    <div class="pv-dp-hd"><span>Season 2</span><span>▾</span></div>
                    ${["4. By the Book", "5. Unfinished Business", "6. Company Man", "7. Point Blank", "8. Forging Bonds"].map((ep, i) => `
                        <div class="pv-dep" style="${epStyle} ${i === 2 ? `box-shadow:inset 2px 0 0 ${t.accent};background:rgba(${t.accentRgb},0.18);` : ""}">
                            <div class="pv-dth pv-art${(i % 5) + 1}"></div>
                            <div class="pv-dtxt"><div class="pv-dt">${ep}</div><div class="pv-ds">44 min</div></div>
                        </div>
                    `).join("")}
                </div>`;

            const heroPos = isShelf
                ? "left:16px;right:16px;bottom:98px;"
                : isLeft
                  ? `left:calc(${panelW} + 26px);right:16px;bottom:18px;`
                  : `left:16px;right:calc(${panelW} + 26px);bottom:18px;`;

            return `
                <div class="pv-scr pv-art-bg" style="color:${t.text};font-family:${t.font.css};">
                    <div class="pv-hero-scrim" style="background:linear-gradient(90deg, rgba(${t.bgRgb},0.94) 0%, rgba(${t.bgRgb},0.35) 56%, rgba(${t.bgRgb},0.78) 100%), linear-gradient(0deg, ${t.bg} 0%, transparent 56%);"></div>
                    <div class="pv-dhero" style="${heroPos}">
                        <div class="pv-dtitle">WHITE COLLAR</div>
                        <div class="pv-dmeta"><span>2009–2014</span><span>·</span><span>45m</span><span class="pv-imdb">8.2 IMDb</span></div>
                        <div class="pv-ddesc">A charming con artist teams up with an FBI agent to solve high-stakes white-collar crimes.</div>
                        <div class="pv-hbtns">
                            <span class="pv-cta ${fl === "cta" ? "pv-flash" : ""}" style="background:${ctaBg};color:${ctaFg};border:${ctaBorder};border-radius:${t.btnRadius};">▶ Resume S2 E6</span>
                            <span class="pv-secb" style="border-radius:${t.btnRadius};">Trailer</span>
                        </div>
                    </div>
                    ${panelHtml}
                </div>
            `;
        }

        // 3. STREAMS PAGE
        if (page === "streams") {
            const isSplit = det === "cinema-split";
            const isLeft = det === "left";
            const panelW = det === "wide" ? "46%" : "42%";
            const panelBg = srcState.detailsPanelStyle === "solid" ? `rgba(${t.modalRgb}, 0.96)` : `rgba(${t.modalRgb}, 0.84)`;
            return `
                <div class="pv-scr pv-art-bg" style="color:${t.text};font-family:${t.font.css};">
                    <div class="pv-hero-scrim" style="background:linear-gradient(90deg, ${t.bg} 0%, rgba(${t.bgRgb},0.46) 56%, ${t.bg} 100%);"></div>
                    <div class="pv-dhero" style="${isLeft ? `left:calc(${panelW} + 24px);bottom:20px;` : "left:16px;bottom:20px;"}">
                        <div class="pv-still pv-art2" style="border-radius:${Math.min(10, t.posterRadius)}px;"></div>
                        <div class="pv-dtitle" style="font-size:13px;">Company Man</div>
                        <div class="pv-dmeta"><span>S2 E6 · 44 min left</span></div>
                        <span class="pv-cta" style="margin-top:4px;background:${ctaBg};color:${ctaFg};border:${ctaBorder};border-radius:${t.btnRadius};">▶ Resume</span>
                    </div>
                    <div class="pv-dpanel ${fl === "details" ? "pv-flash" : ""}" style="width:${panelW};background:${panelBg};border:${t.borderCss};${isSplit ? "top:0;bottom:0;right:0;border-radius:0;" : isLeft ? `top:12px;bottom:12px;left:12px;border-radius:${Math.max(8, t.radius)}px;` : `top:12px;bottom:12px;right:12px;border-radius:${Math.max(8, t.radius)}px;`}">
                        <div class="pv-dp-hd"><span>TORRENTIO RD · Streams</span></div>
                        ${[
                            { q: "[RD+] 4K HDR10+ Atmos", m: "12.4 GB · TorrentGalaxy", u: true },
                            { q: "[RD+] 1080p BluRay", m: "2.2 GB · Rutracker", u: false },
                            { q: "[RD+] 1080p WEB-DL", m: "1.4 GB · Rutor", u: false },
                        ].map((s) => `
                            <div class="pv-str" style="border-radius:${Math.max(5, t.radius - 3)}px;background:${s.u ? `rgba(${t.accentRgb},0.2)` : `rgba(${t.surfaceRgb},0.55)`};border:1px solid ${s.u ? t.accent : "rgba(255,255,255,0.08)"};">
                                <div><div class="pv-dt">${s.q}</div><div class="pv-ds">${s.m}</div></div>
                                <span class="pv-splay" style="background:${s.u ? t.accent : "rgba(255,255,255,0.14)"};color:${s.u ? t.accentFg : "#fff"};">▶</span>
                            </div>
                        `).join("")}
                    </div>
                </div>
            `;
        }

        // 4. CALENDAR · UPCOMING
        if (page === "cal-up") {
            const bH = calDens === "compact" ? "34px" : calDens === "cinematic" ? "52px" : "42px";
            const tabsStyle =
                calTab === "glass-bar"
                    ? `background:rgba(${t.modalRgb},0.72);border:1px solid rgba(255,255,255,0.12);border-radius:${Math.max(10, t.radius)}px;padding:4px 8px;`
                    : calTab === "pills"
                      ? `background:rgba(${t.surfaceRgb},0.6);border-radius:99px;padding:3px;`
                      : `border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:4px;`;
            const activeTabStyle =
                calTab === "pills"
                    ? `background:${t.accent};color:${t.accentFg};border-radius:99px;padding:2px 8px;`
                    : calTab === "glass-bar"
                      ? `background:rgba(${t.accentRgb},0.28);border:1px solid rgba(${t.accentRgb},0.5);border-radius:6px;padding:2px 8px;color:#fff;`
                      : `border-bottom:2px solid ${t.accent};color:#fff;padding-bottom:3px;`;

            const listClass = calLayout === "grid" ? "pv-cal-grid" : calLayout === "timeline" ? "pv-cal-tl" : "pv-cal-list";

            return `
                <div class="pv-scr" style="${bgStyle} color:${t.text};font-family:${t.font.css};">
                    ${navBar()}
                    <div class="pv-pad" style="padding:10px 14px ${padB} ${padL};">
                        <div class="pv-cal-hd">
                            <div><div class="pv-ctitle">Upcoming Calendar</div><div class="pv-csub">102 titles · 44 upcoming episodes</div></div>
                            <span class="pv-cpill" style="background:rgba(${t.surfaceRgb},0.75);border:${t.borderCss};">@MBdr</span>
                        </div>
                        <div class="pv-ctabs ${fl === "cal-tabs" ? "pv-flash" : ""}" style="${tabsStyle}">
                            <span class="pv-ctab" style="${activeTabStyle}">Upcoming 44</span>
                            <span class="pv-ctab">My Shows 102</span>
                            <span class="pv-ctab">Stats</span>
                        </div>
                        <div class="${listClass} ${fl === "cal-up" ? "pv-flash" : ""}" style="--tl-acc:${t.accent};">
                            ${[
                                { s: "Black Clover", e: "S02 E14 · In 2 days", a: "pv-art1" },
                                { s: "Harry Potter", e: "S01 E03 · In 6 days", a: "pv-art5" },
                                { s: "Dexter: Resurrection", e: "S02 E10 · Next week", a: "pv-art3" },
                                { s: "Silo", e: "S04 E02 · In 2 weeks", a: "pv-art4" },
                            ].map((it) => `
                                <div class="pv-cban" style="height:${bH};border-radius:${Math.max(7, t.radius - 1)}px;background:${calLayout === "minimal" ? `rgba(${t.surfaceRgb},0.55)` : t.surface};border:${t.borderCss};">
                                    <div class="pv-cban-art ${it.a}" style="opacity:${calLayout === "minimal" ? "0.18" : "0.32"};"></div>
                                    <div class="pv-cban-in">
                                        <div><div class="pv-dt">${it.s}</div><div class="pv-ds">${it.e}</div></div>
                                        <span class="pv-cbtn" style="background:${calBtnBg};color:${calBtnFg};border-radius:${t.btnRadius};">▶ Open</span>
                                    </div>
                                </div>
                            `).join("")}
                        </div>
                    </div>
                </div>
            `;
        }

        // 5. CALENDAR · MY SHOWS
        if (page === "cal-shows") {
            const cols = srcState.tvtcShowsGrid === "dense" ? 6 : srcState.tvtcShowsGrid === "large" ? 4 : 5;
            const isOverlay = calShowCard === "overlay";
            const isMin = calShowCard === "minimal";
            return `
                <div class="pv-scr" style="${bgStyle} color:${t.text};font-family:${t.font.css};">
                    ${navBar()}
                    <div class="pv-pad" style="padding:10px 14px ${padB} ${padL};">
                        <div class="pv-cal-hd"><div class="pv-ctitle">My Shows · 102</div><span class="pv-cpill" style="background:rgba(${t.accentRgb},0.22);color:${t.accentLight};">Series (87)</span></div>
                        <div class="pv-sgrid ${fl === "cal-shows" ? "pv-flash" : ""}" style="grid-template-columns:repeat(${cols}, minmax(0,1fr));">
                            ${[
                                { n: "Black Clover", p: 96, st: "w", a: "pv-art1" },
                                { n: "Harry Potter", p: 100, st: "d", a: "pv-art5" },
                                { n: "Silo", p: 100, st: "d", a: "pv-art4" },
                                { n: "Dexter", p: 72, st: "w", a: "pv-art3" },
                                { n: "Barry", p: 45, st: "x", a: "pv-art2" },
                                { n: "Castle", p: 100, st: "d", a: "pv-art6" },
                            ].slice(0, cols).map((sh) => `
                                <div class="pv-scard ${isOverlay ? "is-ov" : ""}" style="border-radius:${Math.max(6, Math.min(14, t.posterRadius))}px;background:${isMin ? "transparent" : t.surface};border:${isMin ? "none" : t.borderCss};">
                                    <div class="pv-spost ${sh.a}" style="border-radius:${isMin ? `${Math.max(6, Math.min(14, t.posterRadius))}px` : "0"};">
                                        ${isOverlay ? `<div class="pv-sov-g" style="background:linear-gradient(180deg, transparent 35%, rgba(${t.bgRgb},0.95) 100%);"><div class="pv-dt">${sh.n}</div><div class="pv-ds">${sh.p}%</div></div>` : ""}
                                    </div>
                                    <div class="pv-sprog"><span style="width:${sh.p}%;background:${sh.st === "d" ? t.secondary : sh.st === "x" ? "#f43f5e" : t.accent};"></span></div>
                                    ${!isOverlay ? `<div class="pv-sbody"><div class="pv-dt">${sh.n}</div><div class="pv-ds">${sh.p}%</div></div>` : ""}
                                </div>
                            `).join("")}
                        </div>
                    </div>
                </div>
            `;
        }

        // 6. CALENDAR · STATS & TIERS
        if (page === "cal-stats") {
            const cardBg = calStats === "bento" ? `rgba(${t.surfaceRgb}, 0.56)` : calStats === "hero-glass" ? `rgba(${t.bgRgb}, 0.44)` : t.surface;
            const cardRad = calStats === "bento" ? `${Math.max(12, t.radius + 4)}px` : `${Math.max(8, t.radius)}px`;
            const cardShadow = calStats === "bento" ? "inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 20px rgba(0,0,0,0.35)" : "none";
            return `
                <div class="pv-scr" style="${bgStyle} color:${t.text};font-family:${t.font.css};">
                    ${navBar()}
                    <div class="pv-pad" style="padding:10px 14px ${padB} ${padL};">
                        <div class="pv-shero ${fl === "cal-stats" ? "pv-flash" : ""}" style="background:radial-gradient(circle at 86% 18%, rgba(${t.accentRgb},0.22), transparent 54%), ${cardBg};border:${t.borderCss};border-radius:${cardRad};box-shadow:${cardShadow};">
                            <div class="pv-ds">TOTAL WATCH TIME · @MBDR</div>
                            <div class="pv-sbig">5<small>MO</small> 22<small>D</small> 23<small>H</small></div>
                            <div class="pv-sbar"><span style="width:94%;background:${t.accent};"></span><span style="width:6%;background:${t.secondary};"></span></div>
                        </div>
                        <div class="pv-kpigrid ${fl === "cal-stats" ? "pv-flash" : ""}">
                            ${[
                                { l: "Episodes", v: "5,556" },
                                { l: "Tracked", v: "103" },
                                { l: "Movies", v: "15" },
                                { l: "Streak", v: "4d" },
                            ].map((k) => `
                                <div class="pv-kpi" style="background:${cardBg};border:${t.borderCss};border-radius:${cardRad};box-shadow:${cardShadow};">
                                    <div class="pv-ds">${k.l}</div><div class="pv-kv">${k.v}</div>
                                </div>
                            `).join("")}
                        </div>
                        <div class="pv-tier" style="background:${cardBg};border:${t.borderCss};border-radius:${cardRad};">
                            <span class="pv-tbadge" style="background:${t.accent};color:${t.accentFg};">S</span>
                            <div class="pv-trow">
                                ${["pv-art1", "pv-art2", "pv-art3", "pv-art4", "pv-art5"].map((a) => `<span class="pv-tp ${a}" style="border-radius:${Math.min(8, t.posterRadius)}px;"></span>`).join("")}
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        // 7. VIDEO PLAYER
        return `
            <div class="pv-scr pv-art-bg" style="color:${t.text};font-family:${t.font.css};display:flex;flex-direction:column;justify-content:space-between;padding:12px 16px;">
                <div style="display:flex;justify-content:space-between;font-size:10px;opacity:0.85;">
                    <span>← White Collar · S2 E6 Company Man</span><span>4K HDR10+</span>
                </div>
                <div class="pv-pbar-box ${fl === "player" || fl === "accent" ? "pv-flash" : ""}" style="border-radius:${Math.max(8, t.radius)}px;">
                    <div class="pv-seek"><div class="pv-seek-fill" style="width:64%;background:${srcState.themePlayerAccent ? t.accent : "#7b5bf5"};"><span class="pv-seek-dot" style="background:${srcState.themePlayerAccent ? t.accent : "#7b5bf5"};box-shadow:0 0 12px ${srcState.themePlayerAccent ? t.accent : "#7b5bf5"};"></span></div></div>
                    <div style="display:flex;justify-content:space-between;font-size:9.5px;opacity:0.82;margin-top:6px;">
                        <span>▶  27:14 / 44:00</span><span>Subtitles · Audio · 1.0×</span>
                    </div>
                </div>
            </div>
        `;
    }

    function renderStudio() {
        if (!studioOpen) return;
        const host = ensureStudioHost();
        const shadow = host.shadowRoot;
        const prevInspScroll = shadow.querySelector(".insp-scroll")?.scrollTop || 0;
        const prevSideScroll = shadow.querySelector(".side-scroll")?.scrollTop || 0;

        const t = computeTokens();
        const curSec = STUDIO_SECTIONS.find((s) => s.id === activeSection) || STUDIO_SECTIONS[0];

        const seg = (field, options, opts = {}) => {
            const markLayout = opts.markLayout ? "1" : "0";
            const pageAttr = opts.page ? ` data-seg-page="${opts.page}"` : "";
            const flashAttr = opts.flash ? ` data-seg-flash="${opts.flash}"` : "";
            return `<div class="seg" data-seg-field="${field}" data-seg-layout="${markLayout}"${pageAttr}${flashAttr}>${options
                .map((o) => `<button type="button" class="sbtn ${state[field] === o.id ? "active" : ""}" data-seg-val="${o.id}">${escapeHtml(o.label)}</button>`)
                .join("")}</div>`;
        };

        const ctrlBlock = (title, hint, innerHtml) => `
            <div class="cblock">
                <div class="ctitle">${escapeHtml(title)}</div>
                ${hint ? `<div class="chint">${escapeHtml(hint)}</div>` : ""}
                ${innerHtml}
            </div>
        `;

        const toggleRow = (id, title, sub, checked) => `
            <div class="trow">
                <div class="tinfo">
                    <div class="ctitle">${escapeHtml(title)}</div>
                    <div class="chint">${escapeHtml(sub)}</div>
                </div>
                <button type="button" class="sw ${checked ? "on" : ""}" id="${id}" aria-pressed="${checked ? "true" : "false"}"></button>
            </div>
        `;

        const sliderBlock = (id, valId, title, hint, min, max, step, val, suffix) => `
            <div class="cblock">
                <div class="sltop"><span class="ctitle">${escapeHtml(title)}</span><span class="slval" id="${valId}">${val}${suffix}</span></div>
                ${hint ? `<div class="chint">${escapeHtml(hint)}</div>` : ""}
                <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" id="${id}" />
            </div>
        `;

        // Build Column 3 Inspector HTML per Ordered Section (01 -> 06)
        let inspectorHtml = "";
        if (activeSection === "presets") {
            const q = themeSearch.trim().toLowerCase();
            const filteredThemes = LAYOUT_PRESETS.filter((lp) => !q || lp.name.toLowerCase().includes(q) || lp.desc.toLowerCase().includes(q) || lp.badge.toLowerCase().includes(q));
            const groups = ["All", "Cinema", "Luxury", "Dev", "Neon", "Calm", "OLED"];
            const filteredPalettes = COLOR_PRESETS.filter((cp) => (paletteFilter === "All" || cp.group === paletteFilter) && (!q || cp.name.toLowerCase().includes(q) || cp.group.toLowerCase().includes(q)));

            inspectorHtml = `
                <input type="search" class="search-in" id="ts-search" value="${escapeHtml(themeSearch)}" placeholder="Search 16 OS themes or 28 color palettes..." />
                ${toggleRow("ts-pair-colors", "Pair Signature Colors", "Automatically match each OS theme's official color palette when clicked.", pairColorsOnLayout)}
                <div class="sec-h"><span>Streaming OS Themes (${filteredThemes.length})</span><span class="sec-sub">Full UI/UX layouts</span></div>
                <div class="lgrid">
                    ${filteredThemes
                        .map((lp) => {
                            const cp = COLOR_PRESETS.find((c) => c.id === lp.pairColorPreset);
                            const sw = cp ? cp.accent : t.accent;
                            const bg = cp ? cp.bg : t.bg;
                            return `<button type="button" class="lcard ${state.layoutId === lp.id ? "active" : ""}" data-layout-preset="${lp.id}">
                                <div class="ltop"><span class="ldot" style="background:${sw};box-shadow:0 0 8px ${sw};"></span><span class="lname">${escapeHtml(lp.name)}</span><span class="lbadge">${escapeHtml(lp.badge)}</span></div>
                                <div class="ldesc">${escapeHtml(lp.desc)}</div>
                                <div class="lbar" style="background:linear-gradient(90deg, ${bg}, ${sw});"></div>
                            </button>`;
                        })
                        .join("")}
                </div>

                <div class="sec-h"><span>Curated Color Palettes (${filteredPalettes.length})</span></div>
                <div class="fchips">
                    ${groups.map((g) => `<button type="button" class="fchip ${paletteFilter === g ? "active" : ""}" data-pal-group="${g}">${g}</button>`).join("")}
                </div>
                <div class="pgrid">
                    ${filteredPalettes
                        .map((p) => `<button type="button" class="pcard ${state.presetId === p.id ? "active" : ""}" data-color-preset="${p.id}">
                            <div class="psw"><span style="background:${p.bg}"></span><span style="background:${p.surface}"></span><span style="background:${p.accent}"></span><span style="background:${p.secondary}"></span></div>
                            <div class="pname">${escapeHtml(p.name)}</div>
                            <div class="ptag">${escapeHtml(p.group)}</div>
                        </button>`)
                        .join("")}
                </div>

                <div class="sec-h"><span>My Saved Setups (${savedThemes.length}/16)</span></div>
                ${
                    savedThemes.length
                        ? `<div class="slist">${savedThemes
                              .map((sv, idx) => `<div class="sitem"><button type="button" class="sapply" data-apply-saved="${idx}"><span class="sdot" style="background:${escapeHtml(sv.accent || "#7b5bf5")}"></span><span>${escapeHtml(sv.name || `Setup ${idx + 1}`)}</span></button><button type="button" class="sdel" data-del-saved="${idx}" title="Delete">${ICON_CLOSE}</button></div>`)
                              .join("")}</div>`
                        : `<div class="empty-note">Save your custom theme mixes here to switch anytime.</div>`
                }
                <div class="save-row">
                    <input type="text" class="save-in" id="ts-save-name" placeholder="Name your current setup..." maxlength="36" />
                    <button type="button" class="btn primary" id="ts-save-btn" style="flex:0 0 72px;">Save</button>
                </div>
            `;
        } else if (activeSection === "nav") {
            inspectorHtml = `
                ${ctrlBlock("Navigation Bar Position", "Moves Home, Discover, Library & Calendar anywhere around the app.", seg("navPosition", [
                    { id: "left", label: "Left Rail" },
                    { id: "left-labeled", label: "Labeled Glass" },
                    { id: "top", label: "Top Bar" },
                    { id: "bottom", label: "Glass Dock" },
                    { id: "autohide", label: "Auto-Hide" },
                ], { markLayout: true, page: "home", flash: "nav" }))}

                ${ctrlBlock("Navigation Labels", "Show both icons & text names, or icons only for ultra-minimal look.", seg("navLabels", [
                    { id: "auto", label: "Auto" },
                    { id: "show", label: "Icons + Text" },
                    { id: "icons", label: "Icons Only" },
                ], { markLayout: true, page: "home", flash: "nav" }))}

                ${ctrlBlock("Top Header Finish", "Controls the backdrop behind the logo, search bar & profile icons.", seg("topBarStyle", [
                    { id: "seamless", label: "Seamless" },
                    { id: "glass", label: "Frosted Glass" },
                    { id: "cinema", label: "Cinema Fade" },
                    { id: "compact", label: "Compact" },
                ], { markLayout: true, page: "home", flash: "header" }))}

                ${ctrlBlock("Search Bar Shape", "Full search pill, or a clean icon that expands smoothly when hovered.", seg("searchStyle", [
                    { id: "default", label: "Full Pill" },
                    { id: "expand", label: "Compact Expand" },
                    { id: "minimal", label: "Minimal Box" },
                ], { markLayout: true, page: "home", flash: "header" }))}

                ${ctrlBlock("Global Button & Pill Shape", "Applies to Play/Resume, Install, Calendar buttons & pills everywhere.", seg("buttonShape", [
                    { id: "pill", label: "Full Pill" },
                    { id: "rounded", label: "Rounded" },
                    { id: "sharp", label: "Sharp Cinema" },
                ], { markLayout: true, flash: "cta" }))}

                ${ctrlBlock("Content Row Margins", "Side breathing room on Home, Discover, Library & Calendar pages.", seg("contentPadding", [
                    { id: "edge", label: "Edge Wide" },
                    { id: "balanced", label: "Balanced" },
                    { id: "spacious", label: "Spacious" },
                ], { markLayout: true, page: "home", flash: "posters" }))}
            `;
        } else if (activeSection === "home") {
            inspectorHtml = `
                ${ctrlBlock("Home Hero Billboard", "Big rotating cinema banner at the top of Home with HD art & logos.", seg("billboardMode", [
                    { id: "auto", label: "Native / CW" },
                    { id: "cinemeta", label: "Cinemeta Hero" },
                    { id: "hidden", label: "Hidden" },
                ], { markLayout: true, page: "home", flash: "billboard" }))}

                ${state.billboardMode === "cinemeta" ? `
                    ${ctrlBlock("Billboard Layout Style", "Netflix left-aligned, Apple TV+ centered, or Max slow Ken Burns.", seg("billboardStyle", [
                        { id: "netflix", label: "Netflix" },
                        { id: "appletv", label: "Apple TV+" },
                        { id: "max", label: "Max Cinema" },
                    ], { markLayout: true, page: "home", flash: "billboard" }))}
                    ${ctrlBlock("Billboard Feed Source", "Choose which shows/movies appear in your rotating hero banner.", seg("billboardSource", [
                        { id: "board", label: "Home Board" },
                        { id: "trending-series", label: "Top Series" },
                        { id: "trending-movies", label: "Top Movies" },
                        { id: "cw", label: "Continue Watching" },
                    ], { markLayout: true, page: "home", flash: "billboard" }))}
                ` : ""}

                ${ctrlBlock("Continue Watching Card Shape", "Turn tall portrait Continue Watching tiles into 16:9 widescreen art + logos.", seg("cwCardMode", [
                    { id: "portrait", label: "2:3 Portrait" },
                    { id: "landscape", label: "16:9 Art" },
                    { id: "landscape-logo", label: "16:9 + Logo" },
                ], { markLayout: true, page: "home", flash: "cw" }))}

                ${toggleRow("ts-hover-prev", "Netflix Hover Preview Cards", "Hold over any poster (380ms) for 16:9 backdrop, IMDb score, genres & Watch button.", state.hoverPreview)}
                ${toggleRow("ts-ranked", "Sculptural Top 10 Row Numbers", "Adds bold 1–10 numerals on Popular, Top & Featured Home rows.", state.rankedRows)}

                ${ctrlBlock("Poster Card Style", "Visual finish & hover rim around movie/series posters across the app.", seg("posterStyle", [
                    { id: "default", label: "Classic" },
                    { id: "netflix", label: "Netflix" },
                    { id: "squircle", label: "Apple Squircle" },
                    { id: "glass", label: "Glass" },
                    { id: "flat", label: "Flat" },
                ], { markLayout: true, page: "home", flash: "posters" }))}

                ${sliderBlock("ts-prad", "ts-prad-val", "Poster Corner Roundness", "Sharp cinema corners (2-6px) vs smooth Apple curves (16-20px).", 0, 24, 1, state.posterRadius, "px")}

                ${ctrlBlock("Poster Hover Lift", "How posters animate when your mouse glides across them.", seg("posterHover", [
                    { id: "none", label: "Off" },
                    { id: "subtle", label: "Subtle Lift" },
                    { id: "bold", label: "Bold Zoom" },
                ], { markLayout: true, page: "home", flash: "posters" }))}

                ${ctrlBlock("Poster Titles", "Show titles always, reveal only on hover, or pure art-wall hidden.", seg("posterTitles", [
                    { id: "always", label: "Always" },
                    { id: "hover", label: "On Hover" },
                    { id: "hidden", label: "Hidden" },
                ], { markLayout: true, page: "home", flash: "posters" }))}

                ${ctrlBlock("Watch Progress Bar", "Bar style on partially watched shows & Continue Watching cards.", seg("progressStyle", [
                    { id: "default", label: "Classic" },
                    { id: "accent", label: "Accent Glow" },
                    { id: "crimson", label: "Netflix Red" },
                    { id: "thick", label: "Gradient" },
                ], { markLayout: true, page: "home", flash: "cw" }))}

                ${ctrlBlock("Watched Checkmark Badge", "The check badge on watched posters.", seg("watchedBadge", [
                    { id: "default", label: "Notice Gold" },
                    { id: "accent", label: "Theme Accent" },
                    { id: "hidden", label: "Hidden" },
                ], { markLayout: true, page: "home", flash: "posters" }))}
            `;
        } else if (activeSection === "details") {
            inspectorHtml = `
                ${ctrlBlock("Episodes & Streams Layout", "Completely rearranges the Show/Movie Details page — watch the preview morph!", seg("detailsLayout", [
                    { id: "default", label: "Right" },
                    { id: "wide", label: "Wide" },
                    { id: "appletv-shelf", label: "Apple Shelf" },
                    { id: "cinema-split", label: "Max Split" },
                    { id: "left", label: "Left Flip" },
                    { id: "minimal", label: "Floating" },
                    { id: "compact", label: "Slim" },
                ], { markLayout: true, page: "details", flash: "details" }))}

                ${ctrlBlock("Panel Glass Surface", "Controls opacity & frost blur behind Episodes and Streams lists.", seg("detailsPanelStyle", [
                    { id: "frosted", label: "Frosted" },
                    { id: "solid", label: "Solid Dark" },
                    { id: "transparent", label: "Ultra Clear" },
                    { id: "floating", label: "Borderless" },
                ], { markLayout: true, page: "details", flash: "details" }))}

                ${ctrlBlock("Episode & Stream Row Style", "Switch between classic list rows, elevated cards, or dense compact rows.", seg("detailsCardStyle", [
                    { id: "classic", label: "Classic" },
                    { id: "cards", label: "Elevated Cards" },
                    { id: "compact", label: "Compact" },
                ], { markLayout: true, page: "streams", flash: "details" }))}

                ${ctrlBlock("Play / Resume Button Color", "Changes the primary watch button on Details, Streams & Hero Billboard.", seg("playBtnStyle", [
                    { id: "action", label: "Action" },
                    { id: "accent", label: "Theme Accent" },
                    { id: "white", label: "Cinema White" },
                    { id: "glass", label: "Frosted Glass" },
                ], { markLayout: true, page: "details", flash: "cta" }))}

                ${ctrlBlock("Full-Screen Backdrop Mood", "Adjusts saturation & brightness of the full-screen show artwork.", seg("detailsBackdrop", [
                    { id: "default", label: "Balanced" },
                    { id: "vivid", label: "Vivid Rich" },
                    { id: "moody", label: "Moody Dim" },
                ], { markLayout: true, page: "details", flash: "details" }))}
            `;
        } else if (activeSection === "calendar") {
            inspectorHtml = `
                ${ctrlBlock("Upcoming Schedule Architecture", "Transforms the inside of TVTime Calendar Upcoming & Recently Aired!", seg("tvtcLayout", [
                    { id: "standard", label: "Cinema List" },
                    { id: "grid", label: "2-Col Grid" },
                    { id: "timeline", label: "Timeline" },
                    { id: "minimal", label: "Minimal Pro" },
                ], { markLayout: true, page: "cal-up", flash: "cal-up" }))}

                ${ctrlBlock("Calendar Tab Bar Style", "Morphs Upcoming / My Shows / Stats tabs into glowing pills or a glass capsule.", seg("tvtcTabStyle", [
                    { id: "underline", label: "Morph Line" },
                    { id: "pills", label: "Glow Pills" },
                    { id: "glass-bar", label: "Glass Capsule" },
                ], { markLayout: true, page: "cal-up", flash: "cal-tabs" }))}

                ${ctrlBlock("Upcoming Banner Height", "Sets the vertical breathing room of every episode banner.", seg("tvtcDensity", [
                    { id: "compact", label: "Compact" },
                    { id: "standard", label: "Standard" },
                    { id: "cinematic", label: "Cinematic Tall" },
                ], { markLayout: true, page: "cal-up", flash: "cal-up" }))}

                ${ctrlBlock("My Shows Card Design", "Reshapes show cards in My Shows: full-bleed Overlay Glass, Minimal, or Classic.", seg("tvtcShowCardStyle", [
                    { id: "classic", label: "Classic Card" },
                    { id: "overlay", label: "Glass Overlay" },
                    { id: "minimal", label: "Frameless" },
                ], { markLayout: true, page: "cal-shows", flash: "cal-shows" }))}

                ${ctrlBlock("My Shows Grid Size", "How many posters fit per row inside My Shows.", seg("tvtcShowsGrid", [
                    { id: "dense", label: "Compact" },
                    { id: "auto", label: "Balanced" },
                    { id: "large", label: "Large" },
                ], { markLayout: true, page: "cal-shows", flash: "cal-shows" }))}

                ${ctrlBlock("Stats & Tier Lists Surface", "Transforms the Watch Time Hero, KPI boxes & Tier List cards inside Stats.", seg("tvtcStatsStyle", [
                    { id: "classic", label: "Classic" },
                    { id: "bento", label: "Apple Bento" },
                    { id: "hero-glass", label: "Ultra Glass" },
                ], { markLayout: true, page: "cal-stats", flash: "cal-stats" }))}

                ${ctrlBlock("Calendar Action Buttons", "Style for 'Open in Stremio' & primary Calendar buttons.", seg("tvtcBtnStyle", [
                    { id: "default", label: "Crisp White" },
                    { id: "accent", label: "Theme Accent" },
                    { id: "glass", label: "Frosted Glass" },
                ], { markLayout: true, page: "cal-up", flash: "cal-up" }))}

                ${toggleRow("ts-sync-plugins", "Sync All Plugins & Modals", "Applies your theme across TVTime Calendar, Popup Panels, Spotlight, Bell & StremioSync.", state.syncPlugins)}
            `;
        } else {
            // Section 06: Colors, Morph & Vibe
            const colorInputs = [
                ["accent", "Primary Accent"],
                ["secondary", "Action / Success"],
                ["bg", "Canvas Primary"],
                ["bg2", "Canvas Gradient"],
                ["surface", "Card Surface"],
                ["modalBg", "Modal & Sheet"],
                ["notice", "Badges / Watched"],
                ["text", "Primary Text"],
                ["muted", "Muted Text"],
            ];
            inspectorHtml = `
                ${ctrlBlock("Morph Animation Engine", "Gliding active nav/tab pills, spring hovers & View Transitions across iMBerio.", seg("motionStyle", [
                    { id: "morph", label: "Studio Morph" },
                    { id: "silky", label: "Silky Spring" },
                    { id: "snappy", label: "Snappy Pro" },
                    { id: "off", label: "Off / Static" },
                ], { flash: "nav" }))}

                <div class="sec-h"><span>Fine-Tune Colors (oklab Engine)</span></div>
                <div class="cgrid">
                    ${colorInputs
                        .map(([f, lbl]) => `<div class="crow"><span class="clbl">${lbl}</span><div class="cr"><span class="chex" data-hex="${f}">${escapeHtml(state[f])}</span><input type="color" class="cpick" data-field="${f}" value="${escapeHtml(state[f])}" /></div></div>`)
                        .join("")}
                </div>

                ${toggleRow("ts-glow", "Ambient Top Glow", "Soft radial accent glow across the top backdrop of iMBerio.", state.ambientGlow)}
                ${state.ambientGlow ? sliderBlock("ts-glowi", "ts-glowi-val", "Glow Intensity", "", 5, 60, 1, state.glowIntensity, "%") : ""}
                ${sliderBlock("ts-blur", "ts-blur-val", "Glass Blur Strength", "Controls backdrop-filter blur on panels, navbars & popovers.", 0, 30, 1, state.blur, "px")}
                ${sliderBlock("ts-op", "ts-op-val", "Surface Opacity", "Lower = more see-through glass, higher = deeper solid surfaces.", 20, 96, 1, state.surfaceOpacity, "%")}

                ${ctrlBlock("Scrollbar Style", "Replaces Chromium's default scrollbars across every page & plugin.", seg("scrollbarStyle", [
                    { id: "default", label: "Default" },
                    { id: "pill", label: "Sleek Pill" },
                    { id: "accent", label: "Accent Glow" },
                    { id: "minimal", label: "Hairline" },
                    { id: "hidden", label: "Hidden" },
                ]))}
                ${state.scrollbarStyle !== "hidden" ? sliderBlock("ts-sbw", "ts-sbw-val", "Scrollbar Width", "", 3, 12, 1, state.scrollbarWidth, "px") : ""}
                ${state.scrollbarStyle !== "hidden" ? toggleRow("ts-sb-auto", "Scrollbar Matches Accent", "Turn off to pick a dedicated scrollbar color.", state.scrollbarAutoColor) : ""}
                ${state.scrollbarStyle !== "hidden" && !state.scrollbarAutoColor ? `<div class="crow" style="margin-bottom:8px;"><span class="clbl">Scrollbar Color</span><div class="cr"><span class="chex" data-hex="scrollbarColor">${escapeHtml(state.scrollbarColor)}</span><input type="color" class="cpick" data-field="scrollbarColor" value="${escapeHtml(state.scrollbarColor)}" /></div></div>` : ""}

                ${ctrlBlock("Typography Font Family", "Global interface font applied cleanly across Stremio & all plugins.", seg("fontFamily", FONTS.map((f) => ({ id: f.id, label: f.name.split(" ")[0] }))))}
                ${ctrlBlock("Top-Left Brand Logo", "Keep original purple logo, tint to your accent, or crisp white.", seg("logoStyle", [
                    { id: "default", label: "Original" },
                    { id: "tinted", label: "Accent Tint" },
                    { id: "mono", label: "Crisp White" },
                    { id: "subtle", label: "Subtle" },
                ], { page: "home", flash: "header" }))}

                ${sliderBlock("ts-radius", "ts-radius-val", "Global UI Roundness", "Roundness of cards, panels, modals & dropdowns.", 0, 24, 1, state.radius, "px")}
                ${sliderBlock("ts-scale", "ts-scale-val", "Interface Scale", "Subtle zoom across the whole iMBerio UI.", 90, 110, 2, state.uiScale, "%")}

                ${ctrlBlock("Card & Menu Borders", "Subtle neutral rim, luminous accent glass rim, or flat borderless.", seg("cardBorder", [
                    { id: "subtle", label: "Subtle" },
                    { id: "luminous", label: "Luminous Glass" },
                    { id: "flat", label: "Flat" },
                ]))}

                ${toggleRow("ts-sync-tb", "Theme Windows Title Bar", "Matches top window bar text & font to your theme.", state.themeTitleBar)}
                ${toggleRow("ts-sync-player", "Theme Video Player Seekbar", "Tints the video seek bar & thumb to your accent color.", state.themePlayerAccent)}
            `;
        }

        const previewHtml = previewCompare
            ? `
                <div class="cmp-wrap">
                    <div class="cmp-layer">${renderMiniPreviewHtml(previewPage, DEFAULT_THEME, "")}<span class="cmp-tag left">Default iMBerio</span></div>
                    <div class="cmp-layer cmp-after" style="clip-path:inset(0 0 0 ${previewSplit}%);">${renderMiniPreviewHtml(previewPage, state, flashZone)}<span class="cmp-tag right" style="background:${t.accent};color:${t.accentFg};">Your Theme</span></div>
                    <div class="cmp-line" style="left:${previewSplit}%;"></div>
                    <input type="range" id="ts-cmp-range" min="5" max="95" value="${previewSplit}" class="cmp-range" aria-label="Before and after split" />
                </div>
            `
            : renderMiniPreviewHtml(previewPage, state, flashZone);

        const activeOsObj = LAYOUT_PRESETS.find((x) => x.id === state.layoutId);
        const activeThemeLabel = activeOsObj ? activeOsObj.name : "Custom Studio";

        shadow.innerHTML = `
            <style>
                :host { all: initial; font-family: ${t.font.css}; color: #f4f3ff; -webkit-font-smoothing: antialiased; }
                *, *::before, *::after { box-sizing: border-box; }
                @keyframes studioIn { from { opacity: 0; transform: scale(0.955) translateY(10px); } to { opacity: 1; transform: scale(1) translateY(0); } }
                @keyframes pvPulse { 0% { box-shadow: 0 0 0 0 rgba(${t.accentRgb}, 0.9); } 75% { box-shadow: 0 0 0 8px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
                @keyframes pvFade { from { opacity: 0.45; transform: scale(0.985); } to { opacity: 1; transform: scale(1); } }

                .backdrop {
                    position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px;
                    background: ${studioPeeking ? "transparent" : `rgba(${t.bgRgb}, 0.56)`};
                    backdrop-filter: ${studioPeeking ? "none" : "blur(10px)"};
                    pointer-events: auto;
                    transition: background 180ms ease, backdrop-filter 180ms ease;
                }
                .sheet {
                    width: min(1240px, 95vw); height: min(740px, 88vh);
                    display: flex; flex-direction: column; overflow: hidden;
                    border-radius: 22px;
                    background:
                        radial-gradient(680px 240px at 50% 0%, rgba(${t.accentRgb}, 0.2), transparent 72%),
                        rgba(14, 13, 26, 0.95);
                    backdrop-filter: blur(28px) saturate(1.5);
                    border: 1px solid rgba(${t.accentRgb}, 0.3);
                    box-shadow: 0 36px 100px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.1);
                    opacity: ${studioPeeking ? "0.06" : "1"};
                    transform: ${studioPeeking ? "scale(0.985)" : "scale(1)"};
                    transition: opacity 160ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
                    animation: studioIn 240ms cubic-bezier(0.16, 1, 0.3, 1);
                }

                /* TOP HEADER */
                .hd {
                    display: flex; align-items: center; justify-content: space-between; gap: 12px;
                    padding: 12px 18px; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(0, 0, 0, 0.22); flex-shrink: 0;
                }
                .hd-l { display: flex; align-items: center; gap: 11px; min-width: 0; }
                .hd-logo {
                    width: 34px; height: 34px; border-radius: 10px;
                    background: linear-gradient(135deg, ${t.accent}, rgba(${t.accentRgb}, 0.45));
                    color: ${t.accentFg}; display: flex; align-items: center; justify-content: center;
                    box-shadow: 0 6px 20px rgba(${t.accentRgb}, 0.42); flex-shrink: 0;
                }
                .hd-title { font-size: 14.5px; font-weight: 800; letter-spacing: -0.015em; display: flex; align-items: center; gap: 8px; }
                .hd-pill { font-size: 10.5px; font-weight: 700; padding: 2px 9px; border-radius: 99px; background: rgba(${t.accentRgb}, 0.22); border: 1px solid rgba(${t.accentRgb}, 0.42); color: ${t.accentLight}; }
                .hd-sub { font-size: 11px; color: rgba(244, 243, 255, 0.54); margin-top: 1px; }
                .hd-r { display: flex; align-items: center; gap: 7px; flex-shrink: 0; }
                .hbtn {
                    height: 32px; padding: 0 12px; border-radius: 9px; border: 1px solid rgba(255, 255, 255, 0.12);
                    background: rgba(255, 255, 255, 0.06); color: #f4f3ff; font: inherit; font-size: 11.5px; font-weight: 600;
                    display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
                    transition: background 140ms ease, border-color 140ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
                }
                .hbtn:hover { background: rgba(255, 255, 255, 0.14); border-color: rgba(255, 255, 255, 0.24); }
                .hbtn:active { transform: scale(0.96); }
                .hbtn.peek { background: rgba(${t.accentRgb}, 0.2); border-color: rgba(${t.accentRgb}, 0.46); color: #fff; }
                .hbtn.danger:hover { background: rgba(239, 68, 68, 0.22); border-color: rgba(239, 68, 68, 0.48); color: #fecaca; }
                .hbtn.icon { width: 32px; padding: 0; justify-content: center; }

                /* 3-COLUMN WORKSPACE */
                .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 222px minmax(0, 1.25fr) minmax(320px, 0.95fr); }
                @media (max-width: 980px) { .cols { grid-template-columns: 185px minmax(0, 1fr) 300px; } }

                /* COL 1: ORDERED SIDEBAR (01 -> 06) */
                .col-side {
                    border-right: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(0, 0, 0, 0.18); display: flex; flex-direction: column; min-height: 0;
                }
                .side-scroll { flex: 1; overflow-y: auto; padding: 12px 10px; display: flex; flex-direction: column; gap: 4px; }
                .side-kicker { font-size: 9.5px; font-weight: 800; letter-spacing: 0.09em; text-transform: uppercase; color: rgba(244, 243, 255, 0.42); padding: 2px 10px 6px; }
                .snav {
                    text-align: left; width: 100%; padding: 10px 10px; border-radius: 12px;
                    border: 1px solid transparent; background: transparent; color: rgba(244, 243, 255, 0.72);
                    cursor: pointer; display: flex; flex-direction: column; gap: 3px; font: inherit;
                    transition: background 180ms ease, border-color 180ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms ease;
                }
                .snav:hover { background: rgba(255, 255, 255, 0.06); color: #fff; transform: translateX(2px); }
                .snav.active {
                    background: linear-gradient(135deg, rgba(${t.accentRgb}, 0.24), rgba(${t.accentRgb}, 0.1));
                    border-color: rgba(${t.accentRgb}, 0.55); color: #fff;
                    box-shadow: 0 6px 18px rgba(${t.accentRgb}, 0.18);
                }
                .snav-top { display: flex; align-items: center; gap: 8px; }
                .snum {
                    font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 6px;
                    background: rgba(255, 255, 255, 0.08); color: rgba(244, 243, 255, 0.74);
                    font-variant-numeric: tabular-nums; transition: background 180ms ease, color 180ms ease;
                }
                .snav.active .snum { background: ${t.accent}; color: ${t.accentFg}; }
                .stitle { font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .swhere { font-size: 10.5px; color: rgba(244, 243, 255, 0.46); padding-left: 31px; }
                .side-ft { padding: 10px; border-top: 1px solid rgba(255, 255, 255, 0.07); display: flex; gap: 6px; }
                .side-ft .hbtn { flex: 1; justify-content: center; height: 29px; font-size: 11px; padding: 0 8px; }

                /* COL 2: LIVE 16:9 VISUAL PREVIEW STAGE */
                .col-prev {
                    border-right: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(0, 0, 0, 0.24);
                    padding: 16px 18px; display: flex; flex-direction: column; justify-content: center; gap: 12px; min-width: 0;
                }
                .pv-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
                .pv-lbl { display: inline-flex; align-items: center; gap: 7px; font-size: 11px; font-weight: 700; color: rgba(244, 243, 255, 0.85); }
                .pv-live-dot { width: 7px; height: 7px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px #34d399; }
                .pv-pills { display: flex; flex-wrap: wrap; gap: 5px; }
                .pv-pill {
                    height: 25px; padding: 0 10px; border-radius: 99px; border: 1px solid rgba(255, 255, 255, 0.09);
                    background: rgba(255, 255, 255, 0.05); color: rgba(244, 243, 255, 0.72);
                    font: inherit; font-size: 10.5px; font-weight: 700; cursor: pointer;
                    transition: background 180ms ease, color 180ms ease, border-color 180ms ease, transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
                }
                .pv-pill:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
                .pv-pill.active { background: ${t.accent}; border-color: transparent; color: ${t.accentFg}; box-shadow: 0 4px 14px rgba(${t.accentRgb}, 0.42); }
                .pv-cmp-btn {
                    height: 25px; padding: 0 9px; border-radius: 99px; border: 1px solid rgba(255, 255, 255, 0.12);
                    background: ${previewCompare ? "#f59e0b" : "rgba(255, 255, 255, 0.06)"};
                    color: ${previewCompare ? "#0b0d14" : "rgba(244, 243, 255, 0.8)"};
                    font: inherit; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
                }
                .pv-stage {
                    width: 100%; aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden;
                    border: 1px solid rgba(255, 255, 255, 0.15);
                    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.62); position: relative;
                    animation: pvFade 180ms ease;
                }
                .pv-note {
                    display: flex; align-items: center; justify-content: space-between; gap: 8px;
                    font-size: 11px; color: rgba(244, 243, 255, 0.56); padding: 0 2px;
                }
                .pv-status { color: #6ee7b7; font-weight: 700; }

                /* COMPARE SPLIT */
                .cmp-wrap { position: relative; width: 100%; height: 100%; }
                .cmp-layer { position: absolute; inset: 0; }
                .cmp-tag { position: absolute; top: 8px; z-index: 20; font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 6px; pointer-events: none; }
                .cmp-tag.left { left: 8px; background: rgba(0,0,0,0.72); color: #fff; }
                .cmp-tag.right { right: 8px; }
                .cmp-line { position: absolute; top: 0; bottom: 0; width: 2px; background: #fff; box-shadow: 0 0 10px rgba(0,0,0,0.7); z-index: 22; pointer-events: none; }
                .cmp-range { position: absolute; left: 5%; right: 5%; bottom: 8px; width: 90%; z-index: 25; accent-color: ${t.accent}; cursor: ew-resize; }

                /* MINIATURE SCREEN STYLES */
                .pv-scr { position: relative; width: 100%; height: 100%; overflow: hidden; user-select: none; }
                .pv-pad { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 5px; }
                .pv-flash { outline: 2px solid ${t.accentLight} !important; outline-offset: 2px; animation: pvPulse 850ms ease-out; }
                .pv-art-bg { background: radial-gradient(circle at 72% 28%, rgba(255,196,118,0.34), transparent 44%), radial-gradient(circle at 26% 74%, rgba(99,102,241,0.34), transparent 52%), linear-gradient(135deg, #1b223a 0%, #2d1b42 48%, #101728 100%); }
                .pv-art1 { background: linear-gradient(155deg, #3b1d5e, #c026d3 48%, #1e1b4b); }
                .pv-art2 { background: linear-gradient(155deg, #0f172a, #0284c7 52%, #0c4a6e); }
                .pv-art3 { background: linear-gradient(155deg, #450a0a, #dc2626 48%, #1f1118); }
                .pv-art4 { background: linear-gradient(155deg, #064e3b, #10b981 52%, #0f172a); }
                .pv-art5 { background: linear-gradient(155deg, #451a03, #f59e0b 52%, #1c1917); }
                .pv-art6 { background: linear-gradient(155deg, #1e1b4b, #6366f1 50%, #09090b); }
                .pv-nav-left { position: absolute; top: 0; bottom: 0; left: 0; width: 26px; padding: 8px 0; display: flex; flex-direction: column; align-items: center; gap: 7px; z-index: 6; }
                .pv-nav-lglass { position: absolute; top: 0; bottom: 0; left: 0; width: 66px; padding: 8px 6px; display: flex; flex-direction: column; gap: 4px; z-index: 6; backdrop-filter: blur(10px); }
                .pv-nav-top { position: absolute; top: 7px; left: 16px; display: flex; gap: 3px; padding: 3px; border-radius: 99px; border: 1px solid; z-index: 8; backdrop-filter: blur(10px); }
                .pv-nav-dock { position: absolute; bottom: 8px; left: 50%; transform: translateX(-50%); display: flex; gap: 4px; padding: 4px 6px; border-radius: 99px; border: 1px solid; z-index: 9; backdrop-filter: blur(12px); box-shadow: 0 10px 26px rgba(0,0,0,0.65); }
                .pv-nav-edge { position: absolute; left: 4px; top: 50%; transform: translateY(-50%); width: 3px; height: 38px; border-radius: 99px; z-index: 8; }
                .pv-logo { width: 13px; height: 13px; border-radius: 4px; margin-bottom: 4px; }
                .pv-ld { width: 13px; height: 13px; border-radius: 4px; background: rgba(255,255,255,0.14); }
                .pv-li { font-size: 8px; font-weight: 700; padding: 3px 6px; border-radius: 5px; color: rgba(255,255,255,0.65); border: 1px solid transparent; }
                .pv-nt { font-size: 8px; font-weight: 700; padding: 2px 7px; border-radius: 99px; color: rgba(255,255,255,0.68); border: 1px solid transparent; }
                .pv-tophead { display: flex; align-items: center; justify-content: flex-end; gap: 6px; height: 20px; }
                .pv-search { height: 17px; padding: 0 10px; font-size: 8px; color: rgba(255,255,255,0.65); display: inline-flex; align-items: center; border: 1px solid rgba(255,255,255,0.1); }
                .pv-search.is-dot { width: 18px; padding: 0; justify-content: center; }
                .pv-av { width: 17px; height: 17px; border-radius: 50%; background: rgba(255,255,255,0.2); border: 1.5px solid; }
                .pv-hero { position: relative; flex: 1; min-height: 82px; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; padding: 10px 12px; border: 1px solid rgba(255,255,255,0.1); }
                .pv-hero-scrim { position: absolute; inset: 0; pointer-events: none; }
                .pv-hero-in { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 4px; }
                .pv-kicker { font-size: 7.5px; font-weight: 800; padding: 1.5px 6px; border-radius: 99px; width: fit-content; letter-spacing: 0.04em; }
                .pv-htitle { font-size: 14px; font-weight: 900; letter-spacing: -0.02em; line-height: 1; }
                .pv-hbtns { display: flex; gap: 5px; align-items: center; }
                .pv-cta { font-size: 8.5px; font-weight: 800; padding: 3px 9px; display: inline-flex; align-items: center; }
                .pv-secb { font-size: 8px; font-weight: 600; padding: 3px 7px; background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.15); }
                .pv-rtitle { font-size: 8.5px; font-weight: 800; opacity: 0.85; }
                .pv-row { display: flex; gap: 6px; align-items: flex-end; }
                .pv-card { width: 42px; height: 58px; position: relative; overflow: hidden; border: 1px solid rgba(255,255,255,0.12); flex-shrink: 0; }
                .pv-cwl { width: 96px; height: 52px; position: relative; overflow: hidden; border: 1px solid rgba(255,255,255,0.14); flex-shrink: 0; }
                .pv-cwl-g { position: absolute; inset: 0; background: linear-gradient(180deg, transparent 25%, rgba(0,0,0,0.88) 100%); display: flex; flex-direction: column; justify-content: flex-end; padding: 5px; gap: 3px; }
                .pv-cwlogo { font-size: 7.5px; font-weight: 900; letter-spacing: 0.02em; }
                .pv-pbar { position: absolute; left: 4px; right: 4px; bottom: 4px; height: 3px; border-radius: 99px; background: rgba(255,255,255,0.22); overflow: hidden; }
                .pv-cwl-g .pv-pbar { position: static; }
                .pv-pbar span { display: block; height: 100%; border-radius: 99px; }
                .pv-wchk { position: absolute; top: 3px; left: 3px; width: 11px; height: 11px; border-radius: 50%; font-size: 7px; font-weight: 900; display: flex; align-items: center; justify-content: center; }
                .pv-rk { position: absolute; left: 2px; bottom: -2px; font-size: 20px; font-weight: 900; line-height: 0.88; -webkit-text-stroke: 1.2px #fff; }
                .pv-dhero { position: absolute; z-index: 3; display: flex; flex-direction: column; gap: 4px; }
                .pv-dtitle { font-size: 16px; font-weight: 900; letter-spacing: -0.02em; }
                .pv-dmeta { display: flex; gap: 5px; font-size: 8px; opacity: 0.82; align-items: center; }
                .pv-imdb { background: #f5c518; color: #111; font-weight: 900; padding: 0.5px 4px; border-radius: 3px; font-size: 7.5px; }
                .pv-ddesc { font-size: 8px; opacity: 0.72; max-width: 210px; line-height: 1.35; }
                .pv-dpanel { position: absolute; z-index: 4; padding: 8px; display: flex; flex-direction: column; gap: 5px; backdrop-filter: blur(12px); overflow: hidden; }
                .pv-dp-hd { display: flex; justify-content: space-between; font-size: 8.5px; font-weight: 800; opacity: 0.88; padding-bottom: 2px; }
                .pv-dep { display: flex; align-items: center; gap: 6px; }
                .pv-dth { width: 32px; height: 20px; border-radius: 3px; flex-shrink: 0; }
                .pv-dtxt { min-width: 0; }
                .pv-dt { font-size: 8px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .pv-ds { font-size: 7px; opacity: 0.58; }
                .pv-dshelf { position: absolute; left: 12px; right: 12px; bottom: 10px; height: 80px; z-index: 4; padding: 7px 10px; backdrop-filter: blur(12px); display: flex; flex-direction: column; gap: 5px; }
                .pv-dsh-hd { display: flex; justify-content: space-between; font-size: 8px; font-weight: 800; opacity: 0.86; }
                .pv-dsh-row { display: flex; gap: 7px; overflow: hidden; flex: 1; }
                .pv-dsh-card { flex: 1; min-width: 0; padding: 4px; display: flex; flex-direction: column; gap: 3px; }
                .pv-dsh-th { flex: 1; border-radius: 4px; }
                .pv-dsh-lbl { font-size: 7px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .pv-still { width: 78px; height: 44px; border: 1px solid rgba(255,255,255,0.16); margin-bottom: 3px; }
                .pv-str { padding: 6px 7px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
                .pv-splay { width: 17px; height: 17px; border-radius: 50%; font-size: 7px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
                .pv-cal-hd { display: flex; align-items: center; justify-content: space-between; }
                .pv-ctitle { font-size: 12px; font-weight: 800; }
                .pv-csub { font-size: 7.5px; opacity: 0.56; }
                .pv-cpill { font-size: 8px; font-weight: 700; padding: 2px 7px; border-radius: 99px; }
                .pv-ctabs { display: flex; gap: 8px; align-items: center; width: fit-content; }
                .pv-ctab { font-size: 8px; font-weight: 700; opacity: 0.65; }
                .pv-cal-list { display: flex; flex-direction: column; gap: 5px; }
                .pv-cal-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
                .pv-cal-tl { display: flex; flex-direction: column; gap: 6px; padding-left: 14px; position: relative; }
                .pv-cal-tl::before { content: ""; position: absolute; left: 4px; top: 8px; bottom: 8px; width: 2px; background: var(--tl-acc); border-radius: 99px; opacity: 0.65; }
                .pv-cban { position: relative; overflow: hidden; flex-shrink: 0; }
                .pv-cban-art { position: absolute; inset: 0; }
                .pv-cban-in { position: relative; z-index: 2; height: 100%; padding: 0 9px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
                .pv-cbtn { font-size: 7.5px; font-weight: 800; padding: 3px 7px; white-space: nowrap; }
                .pv-sgrid { display: grid; gap: 7px; margin-top: 4px; }
                .pv-scard { overflow: hidden; display: flex; flex-direction: column; position: relative; }
                .pv-spost { aspect-ratio: 2 / 3; position: relative; }
                .pv-scard.is-ov .pv-spost { aspect-ratio: 2 / 3.2; }
                .pv-sov-g { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; padding: 5px; }
                .pv-sprog { height: 3px; background: rgba(255,255,255,0.12); }
                .pv-sprog span { display: block; height: 100%; }
                .pv-sbody { padding: 4px 5px; }
                .pv-shero { padding: 10px 12px; display: flex; flex-direction: column; gap: 5px; }
                .pv-sbig { font-size: 16px; font-weight: 900; letter-spacing: -0.02em; }
                .pv-sbig small { font-size: 8px; opacity: 0.6; margin-left: 1px; margin-right: 5px; }
                .pv-sbar { height: 5px; border-radius: 99px; overflow: hidden; display: flex; gap: 1px; background: rgba(255,255,255,0.1); }
                .pv-kpigrid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-top: 2px; }
                .pv-kpi { padding: 7px 8px; }
                .pv-kv { font-size: 12px; font-weight: 900; margin-top: 2px; }
                .pv-tier { margin-top: 2px; padding: 7px 8px; display: flex; align-items: center; gap: 8px; }
                .pv-tbadge { width: 20px; height: 20px; border-radius: 6px; font-size: 10px; font-weight: 900; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
                .pv-trow { display: flex; gap: 5px; }
                .pv-tp { width: 24px; height: 34px; display: block; border: 1px solid rgba(255,255,255,0.12); }
                .pv-pbar-box { background: rgba(0,0,0,0.56); backdrop-filter: blur(8px); padding: 9px 11px; border: 1px solid rgba(255,255,255,0.12); }
                .pv-seek { height: 5px; border-radius: 99px; background: rgba(255,255,255,0.2); }
                .pv-seek-fill { height: 100%; border-radius: 99px; position: relative; }
                .pv-seek-dot { width: 11px; height: 11px; border-radius: 50%; position: absolute; right: -5px; top: -3px; border: 2px solid #fff; }

                /* COL 3: EXPLAINED INSPECTOR */
                .col-insp { display: flex; flex-direction: column; min-height: 0; background: rgba(0, 0, 0, 0.12); }
                .scope-card {
                    margin: 12px 14px 4px; padding: 10px 12px; border-radius: 12px;
                    background: linear-gradient(135deg, rgba(${t.accentRgb}, 0.16), rgba(255, 255, 255, 0.03));
                    border: 1px solid rgba(${t.accentRgb}, 0.34); flex-shrink: 0;
                }
                .scope-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
                .scope-title { font-size: 12.5px; font-weight: 800; color: #fff; }
                .scope-badge { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 99px; background: rgba(255, 255, 255, 0.1); color: rgba(244, 243, 255, 0.88); }
                .scope-desc { font-size: 11px; color: rgba(244, 243, 255, 0.66); margin-top: 4px; line-height: 1.4; }

                .insp-scroll { flex: 1; overflow-y: auto; padding: 10px 14px 16px; display: flex; flex-direction: column; gap: 2px; }
                .insp-scroll::-webkit-scrollbar, .side-scroll::-webkit-scrollbar { width: 5px; }
                .insp-scroll::-webkit-scrollbar-thumb, .side-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 99px; }

                .sec-h { display: flex; align-items: center; justify-content: space-between; font-size: 10px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(244,243,255,0.48); margin: 12px 0 6px; }
                .sec-sub { font-weight: 600; text-transform: none; letter-spacing: 0; }
                .cblock { margin-bottom: 11px; }
                .ctitle { font-size: 12px; font-weight: 700; color: rgba(244, 243, 255, 0.94); }
                .chint { font-size: 10.5px; color: rgba(244, 243, 255, 0.5); margin: 2px 0 6px; line-height: 1.38; }

                .seg { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; border-radius: 10px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.07); }
                .sbtn {
                    flex: 1 1 auto; min-width: 64px; height: 27px; padding: 0 9px; border-radius: 7px; border: 0;
                    background: transparent; color: rgba(244, 243, 255, 0.68); font: inherit; font-size: 11px; font-weight: 600;
                    cursor: pointer; white-space: nowrap;
                    transition: background 180ms ease, color 160ms ease, transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 180ms ease;
                }
                .sbtn:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
                .sbtn:active { transform: scale(0.95); }
                .sbtn.active { background: ${t.accent}; color: ${t.accentFg}; box-shadow: 0 4px 12px rgba(${t.accentRgb}, 0.42); }

                .search-in {
                    width: 100%; height: 33px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.12);
                    background: rgba(255, 255, 255, 0.05); color: #fff; padding: 0 11px; font: inherit; font-size: 11.5px; outline: none; margin-bottom: 8px;
                }
                .search-in:focus { border-color: ${t.accent}; }

                .lgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
                .lcard {
                    text-align: left; padding: 9px 10px 8px; border-radius: 11px;
                    border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(255, 255, 255, 0.035);
                    color: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 4px; position: relative; overflow: hidden;
                    transition: border-color 160ms ease, background 160ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
                }
                .lcard:hover { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.22); transform: translateY(-1px); }
                .lcard.active { border-color: ${t.accent}; background: rgba(${t.accentRgb}, 0.18); box-shadow: 0 0 0 1px ${t.accent}; }
                .ltop { display: flex; align-items: center; gap: 5px; }
                .ldot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
                .lname { font-size: 11.5px; font-weight: 700; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .lbadge { font-size: 8.5px; font-weight: 700; text-transform: uppercase; padding: 1px 5px; border-radius: 99px; background: rgba(255, 255, 255, 0.09); color: rgba(244, 243, 255, 0.72); flex-shrink: 0; }
                .ldesc { font-size: 10px; line-height: 1.35; color: rgba(244, 243, 255, 0.56); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
                .lbar { height: 2.5px; width: 100%; border-radius: 99px; opacity: 0.75; margin-top: 2px; }

                .fchips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 7px; }
                .fchip {
                    height: 23px; padding: 0 8px; border-radius: 99px; border: 1px solid rgba(255,255,255,0.09);
                    background: rgba(255,255,255,0.04); color: rgba(244,243,255,0.68); font: inherit; font-size: 10px; font-weight: 700; cursor: pointer;
                }
                .fchip.active { background: ${t.accent}; border-color: transparent; color: ${t.accentFg}; }

                .pgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
                .pcard {
                    text-align: left; padding: 7px 8px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(255, 255, 255, 0.035); color: inherit; cursor: pointer;
                    transition: border-color 140ms ease, background 140ms ease, transform 140ms ease;
                }
                .pcard:hover { background: rgba(255, 255, 255, 0.08); transform: translateY(-1px); }
                .pcard.active { border-color: ${t.accent}; background: rgba(${t.accentRgb}, 0.18); box-shadow: 0 0 0 1px ${t.accent}; }
                .psw { display: flex; gap: 3px; height: 11px; margin-bottom: 5px; }
                .psw span { flex: 1; border-radius: 3px; border: 1px solid rgba(255, 255, 255, 0.12); }
                .pname { font-size: 11px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .ptag { font-size: 9.5px; color: rgba(244, 243, 255, 0.48); }

                .trow { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.07); margin-bottom: 8px; }
                .tinfo { min-width: 0; }
                .tinfo .chint { margin: 2px 0 0; }
                .sw { width: 38px; height: 22px; border-radius: 99px; border: 0; background: rgba(255, 255, 255, 0.16); position: relative; cursor: pointer; flex: 0 0 38px; transition: background 180ms ease; }
                .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1); }
                .sw.on { background: ${t.accent}; }
                .sw.on::after { transform: translateX(16px); }

                .sltop { display: flex; justify-content: space-between; align-items: center; }
                .slval { font-size: 11px; font-weight: 700; color: ${t.accentLight}; font-variant-numeric: tabular-nums; }
                input[type="range"] { width: 100%; accent-color: ${t.accent}; cursor: pointer; margin-top: 2px; }

                .cgrid { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
                .crow { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; border-radius: 9px; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.07); }
                .clbl { font-size: 11.5px; font-weight: 600; color: rgba(244, 243, 255, 0.88); }
                .cr { display: flex; align-items: center; gap: 7px; }
                .chex { font-family: ui-monospace, Consolas, monospace; font-size: 10.5px; color: rgba(244, 243, 255, 0.56); }
                .cpick { width: 26px; height: 22px; padding: 0; border: 1px solid rgba(255, 255, 255, 0.22); border-radius: 6px; background: transparent; cursor: pointer; }
                .cpick::-webkit-color-swatch-wrapper { padding: 1px; }
                .cpick::-webkit-color-swatch { border: 0; border-radius: 4px; }

                .slist { display: flex; flex-direction: column; gap: 5px; margin-bottom: 8px; }
                .sitem { display: flex; align-items: center; gap: 5px; }
                .sapply { flex: 1; display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 9px; border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(255, 255, 255, 0.04); color: #f4f3ff; font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; text-align: left; }
                .sapply:hover { background: rgba(255, 255, 255, 0.1); }
                .sdot { width: 10px; height: 10px; border-radius: 50%; flex: 0 0 10px; }
                .sdel { width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(255, 255, 255, 0.04); color: rgba(244, 243, 255, 0.6); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
                .sdel:hover { background: rgba(239, 68, 68, 0.22); color: #fecaca; }
                .empty-note { font-size: 11px; color: rgba(244, 243, 255, 0.45); margin-bottom: 7px; }
                .save-row { display: flex; gap: 6px; margin-top: 4px; }
                .save-in { flex: 1; height: 32px; border-radius: 9px; border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.05); color: #fff; padding: 0 10px; font: inherit; font-size: 11.5px; outline: none; }
                .save-in:focus { border-color: ${t.accent}; }
                .btn { height: 32px; border-radius: 9px; border: 0; font: inherit; font-size: 11.5px; font-weight: 700; cursor: pointer; }
                .btn.primary { background: ${t.accent}; color: ${t.accentFg}; }
            </style>

            <div class="backdrop" id="ts-backdrop">
                <div class="sheet" id="ts-sheet">
                    <!-- TOP HEADER -->
                    <div class="hd">
                        <div class="hd-l">
                            <div class="hd-logo">${ICON_PALETTE}</div>
                            <div>
                                <div class="hd-title">
                                    <span>Theme Studio</span>
                                    <span class="hd-pill">${escapeHtml(activeThemeLabel)}</span>
                                </div>
                                <div class="hd-sub">v5.0 · 16 Streaming OS Themes · 28 Palettes · Deep Calendar & Morph Engine</div>
                            </div>
                        </div>
                        <div class="hd-r">
                            <button type="button" class="hbtn peek" id="ts-peek" title="Hold to hide Studio and see real iMBerio live">${ICON_EYE}<span>Hold to Peek</span></button>
                            <button type="button" class="hbtn danger" id="ts-reset" title="Reset everything back to default iMBerio">Reset</button>
                            <button type="button" class="hbtn icon" id="ts-close" title="Close (Esc)">${ICON_CLOSE}</button>
                        </div>
                    </div>

                    <!-- 3-COLUMN BODY -->
                    <div class="cols">
                        <!-- COL 1: ORDERED SIDEBAR (01 -> 06) -->
                        <div class="col-side">
                            <div class="side-scroll">
                                <div class="side-kicker">Step-by-Step Order</div>
                                ${STUDIO_SECTIONS.map((s) => `
                                    <button type="button" class="snav ${activeSection === s.id ? "active" : ""}" data-sec="${s.id}">
                                        <div class="snav-top">
                                            <span class="snum">${s.num}</span>
                                            <span class="stitle">${escapeHtml(s.title)}</span>
                                        </div>
                                        <div class="swhere">${escapeHtml(s.where)}</div>
                                    </button>
                                `).join("")}
                            </div>
                            <div class="side-ft">
                                <button type="button" class="hbtn" id="ts-export">Export</button>
                                <button type="button" class="hbtn" id="ts-import">Import</button>
                            </div>
                        </div>

                        <!-- COL 2: CENTER LIVE 16:9 VISUAL PREVIEW -->
                        <div class="col-prev">
                            <div class="pv-bar">
                                <div class="pv-lbl"><span class="pv-live-dot"></span><span>Live Visual Preview</span></div>
                                <button type="button" class="pv-cmp-btn" id="ts-cmp-toggle">${ICON_SPLIT}<span>${previewCompare ? "Comparing" : "Before / After"}</span></button>
                            </div>
                            <div class="pv-pills">
                                ${PREVIEW_PAGES.map((p) => `<button type="button" class="pv-pill ${previewPage === p.id ? "active" : ""}" data-pv-page="${p.id}">${escapeHtml(p.label)}</button>`).join("")}
                            </div>
                            <div class="pv-stage" id="ts-pv-stage">${previewHtml}</div>
                            <div class="pv-note">
                                <span>Auto-switches to the exact screen you edit & pulses changed areas.</span>
                                ${statusFlash ? `<span class="pv-status">${escapeHtml(statusFlash)}</span>` : ""}
                            </div>
                        </div>

                        <!-- COL 3: CLEARLY-EXPLAINED INSPECTOR -->
                        <div class="col-insp">
                            <div class="scope-card">
                                <div class="scope-top">
                                    <span class="scope-title">${curSec.num} · ${escapeHtml(curSec.title)}</span>
                                    <span class="scope-badge">Affects: ${escapeHtml(curSec.where)}</span>
                                </div>
                                <div class="scope-desc">${escapeHtml(curSec.desc)}</div>
                            </div>
                            <div class="insp-scroll">${inspectorHtml}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const inspEl = shadow.querySelector(".insp-scroll");
        if (inspEl && prevInspScroll > 0) inspEl.scrollTop = prevInspScroll;
        const sideEl = shadow.querySelector(".side-scroll");
        if (sideEl && prevSideScroll > 0) sideEl.scrollTop = prevSideScroll;

        // Bindings
        shadow.getElementById("ts-backdrop")?.addEventListener("mousedown", (e) => {
            if (e.target.id === "ts-backdrop") closeStudio();
        });
        shadow.getElementById("ts-close")?.addEventListener("click", closeStudio);

        const peekBtn = shadow.getElementById("ts-peek");
        if (peekBtn) {
            const startPeek = (e) => {
                e.preventDefault();
                studioPeeking = true;
                const sh = shadow.getElementById("ts-sheet");
                const bd = shadow.getElementById("ts-backdrop");
                if (sh) { sh.style.opacity = "0.06"; sh.style.transform = "scale(0.985)"; }
                if (bd) { bd.style.background = "transparent"; bd.style.backdropFilter = "none"; }
                const endPeek = () => {
                    studioPeeking = false;
                    if (sh) { sh.style.opacity = "1"; sh.style.transform = "scale(1)"; }
                    if (bd) { bd.style.background = `rgba(${t.bgRgb}, 0.56)`; bd.style.backdropFilter = "blur(10px)"; }
                };
                window.addEventListener("mouseup", endPeek, { once: true });
                window.addEventListener("touchend", endPeek, { once: true });
            };
            peekBtn.addEventListener("mousedown", startPeek);
            peekBtn.addEventListener("touchstart", startPeek);
        }

        shadow.querySelectorAll("[data-sec]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const secId = btn.getAttribute("data-sec");
                if (!secId) return;
                activeSection = secId;
                const secObj = STUDIO_SECTIONS.find((s) => s.id === secId);
                if (secObj) previewPage = secObj.page;
                renderStudio();
            });
        });

        shadow.querySelectorAll("[data-pv-page]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const p = btn.getAttribute("data-pv-page");
                if (p) { previewPage = p; renderStudio(); }
            });
        });

        shadow.getElementById("ts-cmp-toggle")?.addEventListener("click", () => {
            previewCompare = !previewCompare;
            renderStudio();
        });

        shadow.getElementById("ts-cmp-range")?.addEventListener("input", (e) => {
            previewSplit = Number(e.target.value);
            const after = shadow.querySelector(".cmp-after");
            const line = shadow.querySelector(".cmp-line");
            if (after) after.style.clipPath = `inset(0 0 0 ${previewSplit}%)`;
            if (line) line.style.left = `${previewSplit}%`;
        });

        const searchEl = shadow.getElementById("ts-search");
        if (searchEl) {
            searchEl.addEventListener("input", (e) => {
                themeSearch = e.target.value;
                const pos = e.target.selectionStart;
                renderStudio();
                const nextIn = shadow.getElementById("ts-search");
                if (nextIn) { nextIn.focus(); try { nextIn.setSelectionRange(pos, pos); } catch {} }
            });
        }

        shadow.getElementById("ts-pair-colors")?.addEventListener("click", () => { pairColorsOnLayout = !pairColorsOnLayout; renderStudio(); });
        shadow.querySelectorAll("[data-pal-group]").forEach((btn) => {
            btn.addEventListener("click", () => { paletteFilter = btn.getAttribute("data-pal-group") || "All"; renderStudio(); });
        });
        shadow.querySelectorAll("[data-layout-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const found = LAYOUT_PRESETS.find((x) => x.id === btn.getAttribute("data-layout-preset"));
                if (found) applyLayoutPreset(found);
            });
        });
        shadow.querySelectorAll("[data-color-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const found = COLOR_PRESETS.find((x) => x.id === btn.getAttribute("data-color-preset"));
                if (found) applyColorPreset(found);
            });
        });

        shadow.querySelectorAll("[data-seg-field]").forEach((grp) => {
            const field = grp.getAttribute("data-seg-field");
            const markLayout = grp.getAttribute("data-seg-layout") === "1";
            const page = grp.getAttribute("data-seg-page") || "";
            const flash = grp.getAttribute("data-seg-flash") || "";
            grp.querySelectorAll("[data-seg-val]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const val = btn.getAttribute("data-seg-val");
                    if (!field || !val) return;
                    if (field === "billboardSource") heroSourceSig = "";
                    updateField(field, val, { markLayout, page, flash });
                    renderStudio();
                });
            });
        });

        shadow.querySelectorAll(".cpick[data-field]").forEach((inp) => {
            inp.addEventListener("input", () => {
                const field = inp.getAttribute("data-field");
                if (!field) return;
                updateField(field, inp.value, { flash: "accent" });
                const hexLbl = shadow.querySelector(`[data-hex="${field}"]`);
                if (hexLbl) hexLbl.textContent = inp.value;
                const stage = shadow.getElementById("ts-pv-stage");
                if (stage && !previewCompare) stage.innerHTML = renderMiniPreviewHtml(previewPage, state, "");
            });
            inp.addEventListener("change", () => renderStudio());
        });

        const bindSlider = (id, field, valId, suffix, markLayout = false) => {
            const el = shadow.getElementById(id);
            if (!el) return;
            el.addEventListener("input", () => {
                const v = Number(el.value);
                updateField(field, v, { markLayout });
                const lbl = shadow.getElementById(valId);
                if (lbl) lbl.textContent = `${v}${suffix}`;
                const stage = shadow.getElementById("ts-pv-stage");
                if (stage && !previewCompare) stage.innerHTML = renderMiniPreviewHtml(previewPage, state, "");
            });
        };
        bindSlider("ts-prad", "posterRadius", "ts-prad-val", "px", true);
        bindSlider("ts-radius", "radius", "ts-radius-val", "px", false);
        bindSlider("ts-blur", "blur", "ts-blur-val", "px", false);
        bindSlider("ts-op", "surfaceOpacity", "ts-op-val", "%", false);
        bindSlider("ts-glowi", "glowIntensity", "ts-glowi-val", "%", false);
        bindSlider("ts-sbw", "scrollbarWidth", "ts-sbw-val", "px", false);
        bindSlider("ts-scale", "uiScale", "ts-scale-val", "%", false);

        const bindSwitch = (id, field, opts = {}) => {
            shadow.getElementById(id)?.addEventListener("click", () => {
                updateField(field, !state[field], opts);
                renderStudio();
            });
        };
        bindSwitch("ts-hover-prev", "hoverPreview", { markLayout: true, page: "home", flash: "posters" });
        bindSwitch("ts-ranked", "rankedRows", { markLayout: true, page: "home", flash: "ranked" });
        bindSwitch("ts-glow", "ambientGlow", { flash: "accent" });
        bindSwitch("ts-sb-auto", "scrollbarAutoColor");
        bindSwitch("ts-sync-plugins", "syncPlugins", { page: "cal-up", flash: "cal-up" });
        bindSwitch("ts-sync-tb", "themeTitleBar");
        bindSwitch("ts-sync-player", "themePlayerAccent", { page: "player", flash: "player" });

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
                saveState(); applyLiveTheme(true);
                flashStatus(`Applied "${item.name}"`);
            });
        });
        shadow.querySelectorAll("[data-del-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const idx = Number(btn.getAttribute("data-del-saved"));
                if (idx >= 0 && idx < savedThemes.length) { savedThemes.splice(idx, 1); persistSavedThemes(); renderStudio(); }
            });
        });
        shadow.getElementById("ts-export")?.addEventListener("click", async () => {
            const json = JSON.stringify(state, null, 2);
            try { await navigator.clipboard.writeText(json); flashStatus("Theme JSON copied!"); }
            catch { window.prompt("Copy your Theme Studio JSON:", json); }
        });
        shadow.getElementById("ts-import")?.addEventListener("click", () => {
            const raw = window.prompt("Paste Theme Studio JSON:");
            if (!raw) return;
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== "object") throw new Error("Invalid");
                state = { ...DEFAULT_THEME, ...parsed };
                saveState(); applyLiveTheme(true);
                flashStatus("Imported theme setup!");
            } catch { flashStatus("Invalid JSON format"); }
        });
        shadow.getElementById("ts-reset")?.addEventListener("click", () => {
            state = { ...DEFAULT_THEME };
            saveState(); applyLiveTheme(true);
            flashStatus("Reset to Default iMBerio");
        });
    }

    // ========================================================================
    // GLOBAL LISTENERS & CLEAN TEARDOWN
    // ========================================================================
    function onGlobalKeyDown(e) {
        if (e.key === "Escape") {
            if (hoverOpen) { hideHoverPreview(); return; }
            if (studioOpen) { e.preventDefault(); e.stopPropagation(); closeStudio(); return; }
        }
        if (e.altKey && e.shiftKey && e.key.toLowerCase() === "t") {
            e.preventDefault(); toggleStudio();
        }
    }

    function onGlobalScroll() {
        if (hoverOpen || hoverOpenTimer) hideHoverPreview();
    }

    function onRouteChange() {
        hideHoverPreview();
        syncRouteFlags();
        scheduleSync();
        setTimeout(scheduleSync, 140);
        setTimeout(scheduleSync, 420);
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === PLUGIN_ID && e.detail.loaded === false) cleanup();
    }

    function cleanup() {
        alive = false;
        if (statusTimer) clearTimeout(statusTimer);
        if (flashTimer) clearTimeout(flashTimer);
        if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
        if (syncRaf !== null) cancelAnimationFrame(syncRaf);
        if (bodyObserver) bodyObserver.disconnect();
        stopHeroTimer();
        hideHoverPreview();
        clearContinueWatchingDecor();
        clearRankDecor();
        clearNavMorphPills();
        removeHeroBillboard();

        window.removeEventListener("keydown", onGlobalKeyDown);
        window.removeEventListener("hashchange", onRouteChange);
        window.removeEventListener("popstate", onRouteChange);
        window.removeEventListener("resize", scheduleSync);
        window.removeEventListener("scroll", onGlobalScroll, true);
        window.removeEventListener("wheel", onGlobalScroll, true);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        document.removeEventListener("mouseover", onGlobalMouseOver, true);
        document.removeEventListener("mouseout", onGlobalMouseOut, true);

        document.getElementById(LIVE_STYLE_ID)?.remove();
        document.getElementById(FONT_LINK_ID)?.remove();
        document.getElementById(BTN_WRAP_ID)?.remove();
        document.getElementById(BTN_STYLE_ID)?.remove();
        document.getElementById(DRAWER_HOST_ID)?.remove();

        document.querySelectorAll("body > *, .route-content > *").forEach((el) => {
            el?.shadowRoot?.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`)?.remove();
            el?.shadowRoot?.querySelector(`[${TVTC_MORPH_ATTR}="1"]`)?.remove();
        });
        delete document.documentElement.dataset.imberioTsPlayer;
        delete document.documentElement.dataset.imberioTsLayout;
        delete document.documentElement.dataset.imberioTsNav;
        delete document.documentElement.dataset.imberioTsMotion;
    }

    window.__imberioThemeStudioCleanup = cleanup;

    applyLiveTheme(false);
    mountNavButton();

    window.addEventListener("keydown", onGlobalKeyDown);
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);
    window.addEventListener("resize", scheduleSync);
    window.addEventListener("scroll", onGlobalScroll, true);
    window.addEventListener("wheel", onGlobalScroll, true);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);
    document.addEventListener("mouseover", onGlobalMouseOver, true);
    document.addEventListener("mouseout", onGlobalMouseOut, true);

    bodyObserver = new MutationObserver((mutations) => {
        if (!alive) return;
        let external = false;
        for (let i = 0; i < mutations.length; i++) {
            const t = mutations[i].target;
            if (!t || !t.closest) { external = true; break; }
            if (
                t.id === HERO_HOST_ID ||
                t.id === HOVER_HOST_ID ||
                t.id === DRAWER_HOST_ID ||
                t.id === BTN_WRAP_ID ||
                t.closest?.(`#${HERO_HOST_ID}, #${HOVER_HOST_ID}, #${DRAWER_HOST_ID}, [data-ts-cw-own="1"], [data-ts-rank-own="1"], [${NAV_MORPH_ATTR}="1"]`)
            ) {
                continue;
            }
            external = true;
            break;
        }
        if (external) scheduleSync();
    });

    if (document.body) {
        bodyObserver.observe(document.body, { childList: true, subtree: true });
    } else {
        document.addEventListener(
            "DOMContentLoaded",
            () => {
                if (!alive) return;
                applyLiveTheme(false);
                mountNavButton();
                bodyObserver.observe(document.body, { childList: true, subtree: true });
            },
            { once: true }
        );
    }
})();

/**
 * @name Discover Series Filters
 * @description Adds Ended and Ongoing filters to Discover's catalog dropdown plus a native Seasons count filter dropdown (1–10+ Seasons) for Series and Anime.
 * @version 1.0.1
 * @author iiMBdr
 * @default true
 * @changelog Fixed infinite listbox re-render loop that broke clicking/scrolling the Seasons dropdown, hid Trakt Recommendations from Discover's second dropdown, and auto-switched New/2026 to Genre when filtering multi-season shows.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/DiscoverSeriesFilters.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioDiscoverSeriesFiltersCleanup === "function") {
        try { window.__imberioDiscoverSeriesFiltersCleanup(); } catch {}
    }

    const TRAKT_API = "https://api.trakt.tv";
    const DEFAULT_TRAKT_CLIENT_ID = "d399c7f81878e196127c3ff0c18da513328bd730e2cf335d4234a546950c9107";
    const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
    const CACHE_KEY = "imberio_dsf_meta_cache_v1";
    const STYLE_ID = "imberio-dsf-style";

    const SEASON_OPTIONS = [
        { value: "", label: "All Seasons", shortLabel: "Seasons" },
        { value: "1", label: "1 Season", shortLabel: "1 Season" },
        { value: "2", label: "2 Seasons", shortLabel: "2 Seasons" },
        { value: "3", label: "3 Seasons", shortLabel: "3 Seasons" },
        { value: "4", label: "4 Seasons", shortLabel: "4 Seasons" },
        { value: "5", label: "5 Seasons", shortLabel: "5 Seasons" },
        { value: "6", label: "6 Seasons", shortLabel: "6 Seasons" },
        { value: "7", label: "7 Seasons", shortLabel: "7 Seasons" },
        { value: "8", label: "8 Seasons", shortLabel: "8 Seasons" },
        { value: "9", label: "9 Seasons", shortLabel: "9 Seasons" },
        { value: "10+", label: "10+ Seasons", shortLabel: "10+ Seasons" },
    ];

    const STATUS_OPTIONS = [
        { value: "ended", label: "Ended" },
        { value: "ongoing", label: "Ongoing" },
    ];

    const GENRE_TO_TRAKT_SLUG = {
        action: "action",
        adventure: "adventure",
        animation: "animation",
        anime: "anime",
        biography: "biography",
        comedy: "comedy",
        crime: "crime",
        documentary: "documentary",
        drama: "drama",
        family: "family",
        fantasy: "fantasy",
        history: "history",
        horror: "horror",
        music: "music",
        musical: "musical",
        mystery: "mystery",
        news: "news",
        reality: "reality",
        "reality-tv": "reality",
        romance: "romance",
        "sci-fi": "science-fiction",
        "science fiction": "science-fiction",
        "sci-fi & fantasy": "science-fiction",
        sport: "sporting-event",
        sports: "sporting-event",
        superhero: "superhero",
        suspense: "suspense",
        talk: "talk-show",
        "talk-show": "talk-show",
        thriller: "thriller",
        war: "war",
        western: "western",
    };

    const TARGET_PAGE_MATCHES = 28;
    const META_BATCH_SIZE = 12;
    const MAX_TRAKT_PAGES_PER_LOAD = 4;
    const MAX_CINEMETA_SKIPS_PER_LOAD = 8;

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let fetchGen = 0;
    let internalNavUntil = 0;

    const state = {
        statusFilter: null, // null | "ended" | "ongoing"
        seasonFilter: "", // "" | "1".."9" | "10+"
        seasonsOpen: false,
        userPickedExtraAfterStatus: false,
        lastRouteKey: "",
        lastType: "",
        lastCatalogKey: "",
        lastExtraVal: "",
        items: [],
        seenIds: new Set(),
        selectedIndex: 0,
        loading: false,
        loadingMore: false,
        hasMore: true,
        traktPage: 1,
        cinemetaSkip: 0,
        scannedCount: 0,
        error: "",
        nativeLabel2: "",
    };

    let cachedClasses = null;
    let metaCache = loadMetaCache();
    let metaCacheDirty = false;
    let cacheSaveTimer = null;

    function loadMetaCache() {
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed === "object") return parsed;
        } catch {}
        return {};
    }

    function scheduleMetaCacheSave() {
        if (!metaCacheDirty || cacheSaveTimer) return;
        cacheSaveTimer = setTimeout(() => {
            cacheSaveTimer = null;
            metaCacheDirty = false;
            try {
                const keys = Object.keys(metaCache);
                if (keys.length > 900) {
                    keys.sort((a, b) => (metaCache[a]?.ts || 0) - (metaCache[b]?.ts || 0));
                    for (let i = 0; i < keys.length - 800; i++) {
                        delete metaCache[keys[i]];
                    }
                }
                localStorage.setItem(CACHE_KEY, JSON.stringify(metaCache));
            } catch {}
        }, 1200);
    }

    function getTraktClientId() {
        try {
            const raw = localStorage.getItem("tvtc_trakt_v1");
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed.clientId === "string" && parsed.clientId.trim().length > 10) {
                return parsed.clientId.trim();
            }
        } catch {}
        return DEFAULT_TRAKT_CLIENT_ID;
    }

    function getStremioCoreTransport() {
        if (window.services?.core?.transport && typeof window.services.core.transport.dispatch === "function") {
            return window.services.core.transport;
        }
        if (window.core && typeof window.core.dispatch === "function") {
            return window.core;
        }
        return null;
    }

    function readLocalLibraryItem(id) {
        let best = null;
        let bestT = -1;
        for (const key of ["library", "library_recent"]) {
            try {
                const raw = localStorage.getItem(key);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                const item = parsed && parsed.items && parsed.items[id];
                if (!item || typeof item !== "object") continue;
                const t = item._mtime ? Date.parse(item._mtime) : 0;
                const safeT = Number.isFinite(t) ? t : 0;
                if (!best || safeT >= bestT) {
                    best = item;
                    bestT = safeT;
                }
            } catch {}
        }
        return best;
    }

    function isSeriesInLibrary(id) {
        const it = readLocalLibraryItem(id);
        return Boolean(it && !it.temp && !it.removed);
    }

    function isSeriesWatched(id) {
        const it = readLocalLibraryItem(id);
        if (it && !it.removed && it.state && Number(it.state.flaggedWatched || 0) > 0) return true;
        try {
            const tp = window.TVTimeCalendarTraktDatePicker;
            if (tp && typeof tp.isConnected === "function" && tp.isConnected() && typeof tp.isTitleWatched === "function") {
                return Boolean(tp.isTitleWatched(id, "series"));
            }
        } catch {}
        return false;
    }

    function escapeHtml(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // -------------------- Dynamic Native Class Extraction (Zero Hardcoded Hashes) --------------------
    function extractNativeClasses(routeRoot) {
        const cls = cachedClasses || {
            multiselect: "",
            selectInput: "",
            activeMenu: "",
            button: "",
            btnContainer: "",
            buttonOpen: "",
            text: "",
            icon: "",
            dropdown: "",
            dropdownOpen: "",
            option: "",
            optionLabel: "",
            optionDot: "",
            metaItems: "",
            metaItem: "",
            posterShape: "",
            metaLink: "",
            posterContainer: "",
            posterImgLayer: "",
            posterImg: "",
            watchedLayer: "",
            watchedBadge: "",
            watchedIcon: "",
            titleBar: "",
            titleLabel: "",
        };

        // 1. Extract from live Discover dropdowns & cards (always fill in any still-missing keys!)
        if (routeRoot) {
            const firstMenu = routeRoot.querySelector('[class*="multiselect-menu-"]:not([data-imberio-dsf-seasons])');
            if (firstMenu) {
                for (const tok of firstMenu.classList) {
                    if (/^multiselect-menu-/.test(tok)) cls.multiselect = tok;
                    else if (/^select-input-/.test(tok)) cls.selectInput = tok;
                    else if (/^active-/.test(tok)) cls.activeMenu = tok;
                }
                const btn = firstMenu.querySelector('[role="button"]');
                if (btn) {
                    for (const tok of btn.classList) {
                        if (/^button-container-/.test(tok)) cls.btnContainer = tok;
                        else if (/^button-/.test(tok)) cls.button = tok;
                        else if (/^open-/.test(tok)) cls.buttonOpen = tok;
                    }
                    const txt = btn.querySelector('[class*="text-"]');
                    if (txt) cls.text = Array.from(txt.classList).find((t) => /^text-/.test(t)) || cls.text;
                    const svg = btn.querySelector("svg");
                    if (svg) cls.icon = Array.from(svg.classList).find((t) => /^icon-/.test(t)) || cls.icon;
                }
            }

            // If any native listbox is currently open, read its exact option/label/dot classes directly
            const openListbox = routeRoot.querySelector(
                '[class*="multiselect-menu-"]:not([data-imberio-dsf-seasons]) [role="listbox"]'
            );
            if (openListbox) {
                for (const tok of openListbox.classList) {
                    if (/^dropdown-/.test(tok)) cls.dropdown = tok;
                    else if (/^open-/.test(tok)) cls.dropdownOpen = tok;
                }
                const sampleOpt = openListbox.querySelector('[role="option"]:not([data-dsf-status])');
                if (sampleOpt) {
                    const optTok = Array.from(sampleOpt.classList).find((t) => /^option-/.test(t));
                    if (optTok) cls.option = optTok;
                    const lbl = sampleOpt.querySelector('[class*="label-"]');
                    if (lbl) {
                        const lblTok = Array.from(lbl.classList).find((t) => /^label-/.test(t));
                        if (lblTok) cls.optionLabel = lblTok;
                    }
                }
                const sampleDot = openListbox.querySelector('[role="option"]:not([data-dsf-status]) [class*="icon-"]');
                if (sampleDot) {
                    const dotTok = Array.from(sampleDot.classList).find((t) => /^icon-/.test(t));
                    if (dotTok) cls.optionDot = dotTok;
                }
            }

            const nativeGrid = routeRoot.querySelector('[class*="meta-items-container-"]:not([data-imberio-dsf-grid])');
            if (nativeGrid) {
                if (!cls.metaItems) cls.metaItems = nativeGrid.className;
                const card = nativeGrid.querySelector('[class*="meta-item-container-"]');
                if (card) {
                    for (const tok of card.classList) {
                        if (/^meta-item-container-/.test(tok)) cls.metaItem = tok;
                        else if (/^poster-shape-poster-/.test(tok)) cls.posterShape = tok;
                    }
                    const link = card.querySelector('a[class*="meta-item-link-"]');
                    if (link) cls.metaLink = link.className;
                    const pc = card.querySelector('[class*="poster-container-"]');
                    if (pc) cls.posterContainer = pc.className;
                    const pil = card.querySelector('[class*="poster-image-layer-"]');
                    if (pil) cls.posterImgLayer = pil.className;
                    const pi = card.querySelector('img[class*="poster-image-"]');
                    if (pi) cls.posterImg = pi.className;
                    const tb = card.querySelector('[class*="title-bar-container-"]');
                    if (tb) cls.titleBar = tb.className;
                    const tl = card.querySelector('[class*="title-label-"]');
                    if (tl) cls.titleLabel = tl.className;
                    const wl = card.querySelector('[class*="watched-icon-layer-"]');
                    if (wl) {
                        for (const tok of wl.classList) {
                            if (/^watched-icon-layer-/.test(tok)) cls.watchedLayer = tok;
                            else if (/^watched-badge-/.test(tok)) cls.watchedBadge = tok;
                        }
                        const wi = wl.querySelector("svg");
                        if (wi) cls.watchedIcon = wi.getAttribute("class") || cls.watchedIcon;
                    }
                }
            }
        }

        // 2. Scan live stylesheets for hashed dropdown/active/open/option/card classes
        const needsSheetScan =
            !cls.activeMenu ||
            !cls.buttonOpen ||
            !cls.dropdown ||
            !cls.dropdownOpen ||
            !cls.option ||
            !cls.optionLabel ||
            !cls.optionDot ||
            !cls.metaItems ||
            !cls.metaItem ||
            !cls.posterContainer ||
            !cls.watchedLayer ||
            !cls.watchedIcon;

        if (needsSheetScan) {
            for (const sheet of Array.from(document.styleSheets || [])) {
                let rules;
                try {
                    rules = sheet.cssRules;
                } catch {
                    continue;
                }
                if (!rules) continue;
                for (const rule of Array.from(rules)) {
                    const sel = rule.selectorText || "";
                    if (!sel) continue;
                    if (!cls.activeMenu && sel.includes(".multiselect-menu-")) {
                        const m = sel.match(/\.multiselect-menu-[A-Za-z0-9_-]+\.(active-[A-Za-z0-9_-]+)/);
                        if (m) cls.activeMenu = m[1];
                    }
                    if (!cls.buttonOpen && cls.icon && sel.includes(`.${cls.icon}.open-`)) {
                        const m = sel.match(/\.(open-[A-Za-z0-9_-]+)/);
                        if (m) cls.buttonOpen = m[1];
                    }
                    if ((!cls.dropdown || !cls.dropdownOpen) && /\.dropdown-[A-Za-z0-9_-]+\.open-[A-Za-z0-9_-]+/.test(sel)) {
                        const m = sel.match(/\.(dropdown-[A-Za-z0-9_-]+)\.(open-[A-Za-z0-9_-]+)/);
                        if (m) {
                            cls.dropdown = m[1];
                            cls.dropdownOpen = m[2];
                        }
                    }
                    // Exclude .segmented-control-* which also uses .option-* .label-*!
                    if (
                        !cls.optionLabel &&
                        !sel.includes("segmented-control-") &&
                        /^\.option-[A-Za-z0-9_-]+(?:,\s*\.option-[A-Za-z0-9_-]+)?\s+\.label-[A-Za-z0-9_-]+$/.test(sel.trim())
                    ) {
                        const m = sel.match(/\.(option-[A-Za-z0-9_-]+)\s+\.(label-[A-Za-z0-9_-]+)/);
                        if (m) {
                            cls.option = m[1];
                            cls.optionLabel = m[2];
                        }
                    }
                    if (!cls.optionDot && cls.option && sel.includes(`.${cls.option} .icon-`)) {
                        const m = sel.match(/\.(icon-[A-Za-z0-9_-]+)/);
                        if (m) cls.optionDot = m[1];
                    }
                    if (!cls.watchedLayer && /\.watched-icon-layer-[A-Za-z0-9_-]+/.test(sel)) {
                        const m = sel.match(/\.(watched-icon-layer-[A-Za-z0-9_-]+)/);
                        if (m) cls.watchedLayer = m[1];
                    }
                    if (!cls.watchedBadge && /\.watched-badge-[A-Za-z0-9_-]+/.test(sel)) {
                        const m = sel.match(/\.(watched-badge-[A-Za-z0-9_-]+)/);
                        if (m) cls.watchedBadge = m[1];
                    }
                    if (!cls.watchedIcon && cls.watchedLayer && sel.includes(`.${cls.watchedLayer} .icon-`)) {
                        const m = sel.match(/\.(icon-[A-Za-z0-9_-]+)/);
                        if (m) cls.watchedIcon = m[1];
                    }
                    if (!cls.metaItems && /\.discover-container-[^\s]+\s+.*\.meta-items-container-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(meta-items-container-[A-Za-z0-9_-]+)/);
                        if (m) cls.metaItems = m[1];
                    }
                    if (!cls.metaItem && /\.meta-item-container-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(meta-item-container-[A-Za-z0-9_-]+)/);
                        if (m) cls.metaItem = m[1];
                    }
                    if (!cls.posterShape && /\.poster-shape-poster-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(poster-shape-poster-[A-Za-z0-9_-]+)/);
                        if (m) cls.posterShape = m[1];
                    }
                    if (!cls.metaLink && /\.meta-item-link-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(meta-item-link-[A-Za-z0-9_-]+)/);
                        if (m) cls.metaLink = m[1];
                    }
                    if (!cls.posterContainer && /\.poster-container-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(poster-container-[A-Za-z0-9_-]+)/);
                        if (m) cls.posterContainer = m[1];
                    }
                    if (!cls.posterImgLayer && /\.poster-image-layer-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(poster-image-layer-[A-Za-z0-9_-]+)/);
                        if (m) cls.posterImgLayer = m[1];
                    }
                    if (!cls.posterImg && /\.poster-image-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(poster-image-[A-Za-z0-9_-]+)/);
                        if (m) cls.posterImg = m[1];
                    }
                    if (!cls.titleBar && /\.title-bar-container-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(title-bar-container-[A-Za-z0-9_-]+)/);
                        if (m) cls.titleBar = m[1];
                    }
                    if (!cls.titleLabel && /\.title-label-([A-Za-z0-9_-]+)/.test(sel)) {
                        const m = sel.match(/\.(title-label-[A-Za-z0-9_-]+)/);
                        if (m) cls.titleLabel = m[1];
                    }
                }
            }
        }

        cachedClasses = cls;
        return cls;
    }

    function ensureStyle() {
        if (document.getElementById(STYLE_ID) || !document.head) return;
        const st = document.createElement("style");
        st.id = STYLE_ID;
        st.textContent = `
            /* Override Stremio's :nth-child(n+4) hide rule specifically for our Seasons dropdown */
            [class*="discover-container-"] [class*="selectable-inputs-container-"] [data-imberio-dsf-seasons="1"] {
                display: block !important;
                flex: 0 1 15rem !important;
                min-width: 9.5rem !important;
                margin-left: 1.5rem !important;
            }
            [data-imberio-dsf-seasons="1"] [role="listbox"] {
                z-index: 25;
                min-width: max(100%, 10.75rem);
            }
            [data-imberio-dsf-seasons="1"] [role="option"] {
                white-space: nowrap;
            }
            /* Prevent Stremio's overflow filter button from appearing when only our 4th dropdown was added */
            [class*="discover-container-"] [class*="selectable-inputs-container-"][data-dsf-native-count="3"] [class*="filter-container-"] [class*="filter-button-"] {
                display: none !important;
            }
            [data-imberio-dsf-hidden="1"] {
                display: none !important;
            }
            [data-imberio-dsf-status-bar="1"] {
                grid-column: 1 / -1;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 0.75rem;
                padding: 1.25rem 0.5rem 2rem;
                color: color-mix(in srgb, var(--foreground-color-primary, #fff) 72%, transparent);
                font-size: 0.9rem;
                font-weight: 500;
            }
            [data-imberio-dsf-status-bar="1"] .dsf-spinner {
                width: 1rem;
                height: 1rem;
                border-radius: 50%;
                border: 2px solid color-mix(in srgb, var(--foreground-color-primary, #fff) 22%, transparent);
                border-top-color: var(--accent-background-color, #7b5bf5);
                animation: dsfSpin 0.75s linear infinite;
            }
            @keyframes dsfSpin {
                to { transform: rotate(360deg); }
            }
            [data-imberio-dsf-status-bar="1"] .dsf-btn {
                padding: 0.55rem 1.25rem;
                border-radius: 2.75rem;
                border: 1px solid color-mix(in srgb, var(--foreground-color-primary, #fff) 16%, transparent);
                background: var(--surface-background-color, rgba(255, 255, 255, 0.08));
                color: var(--foreground-color-primary, #fff);
                font-family: inherit;
                font-size: 0.875rem;
                font-weight: 600;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease;
            }
            [data-imberio-dsf-status-bar="1"] .dsf-btn:hover {
                background: color-mix(in srgb, var(--accent-background-color, #7b5bf5) 28%, transparent);
                border-color: var(--accent-background-color, #7b5bf5);
            }
            [data-imberio-dsf-preview="1"] .dsf-title-fallback {
                font-size: 2rem;
                font-weight: 800;
                line-height: 1.15;
                color: var(--foreground-color-primary, #fff);
                margin-bottom: 0.5rem;
            }
            [data-imberio-dsf-preview="1"] .dsf-fact-pill {
                color: var(--accent-foreground-color, #fff);
                background: color-mix(in srgb, var(--accent-background-color, #7b5bf5) 26%, transparent);
                border: 1px solid color-mix(in srgb, var(--accent-background-color, #7b5bf5) 45%, transparent);
                padding: 0.1rem 0.55rem;
                border-radius: 999px;
                font-size: 0.82rem;
                font-weight: 600;
            }
        `;
        document.head.appendChild(st);
    }

    // -------------------- Route & Eligibility Helpers --------------------
    function parseDiscoverRoute() {
        const hash = String(window.location.hash || "");
        if (!/^#\/discover(\/|\?|$)/i.test(hash)) return null;
        const [pathPart, queryPart] = hash.split("?");
        const segs = pathPart.replace(/^#\/discover\/?/i, "").split("/").filter(Boolean);
        let transportUrl = "";
        let type = "";
        let catalogId = "";
        try {
            if (segs[0]) transportUrl = decodeURIComponent(segs[0]);
            if (segs[1]) type = decodeURIComponent(segs[1]);
            if (segs[2]) catalogId = decodeURIComponent(segs[2]);
        } catch {
            transportUrl = segs[0] || "";
            type = segs[1] || "";
            catalogId = segs[2] || "";
        }
        const params = new URLSearchParams(queryPart || "");
        const genre = params.get("genre") || "";
        return { hash, transportUrl, type: type.toLowerCase(), catalogId, genre };
    }

    function getActiveDiscoverRoot() {
        const roots = Array.from(document.querySelectorAll('[class*="discover-container-"]'));
        for (let i = roots.length - 1; i >= 0; i--) {
            const st = window.getComputedStyle(roots[i]);
            if (st.display !== "none" && st.visibility !== "hidden") return roots[i];
        }
        return null;
    }

    function getNativeDropdowns(routeRoot) {
        if (!routeRoot) return [];
        const container = routeRoot.querySelector('[class*="selectable-inputs-container-"]');
        if (!container) return [];
        return Array.from(container.querySelectorAll('[class*="multiselect-menu-"]:not([data-imberio-dsf-seasons])'));
    }

    function isEligibleSeriesOrAnime(route, nativeMenus) {
        if (!route) return false;
        const firstBtnText = (nativeMenus[0]?.querySelector('[role="button"] [class*="text-"]')?.textContent || "").trim();
        if (route.type === "series" || route.type === "anime") return true;
        if (route.type && route.type !== "series" && route.type !== "anime") {
            return /^(series|tv\s*shows?|anime)$/i.test(firstBtnText);
        }
        return /^(series|tv\s*shows?|anime)$/i.test(firstBtnText);
    }

    function isAnimeContext(route, nativeMenus) {
        if (route?.type === "anime") return true;
        const firstBtnText = (nativeMenus[0]?.querySelector('[role="button"] [class*="text-"]')?.textContent || "").trim();
        if (/^anime$/i.test(firstBtnText)) return true;
        if (/^anime$/i.test(route?.genre || "")) return true;
        const thirdBtnText = (nativeMenus[2]?.querySelector('[role="button"] [class*="text-"]')?.textContent || "").trim();
        if (/^anime$/i.test(thirdBtnText)) return true;
        return false;
    }

    function hasActiveFilter() {
        return Boolean(state.statusFilter || state.seasonFilter);
    }

    function matchesSeasonFilter(seasonCount, filterVal) {
        if (!filterVal) return true;
        if (!Number.isFinite(seasonCount) || seasonCount <= 0) return false;
        if (filterVal === "10+") return seasonCount >= 10;
        const target = Number(filterVal);
        return Number.isFinite(target) && seasonCount === target;
    }

    function matchesStatusFilter(metaStatus, traktStatus, filterVal) {
        if (!filterVal) return true;
        const ms = String(metaStatus || "").trim().toLowerCase();
        const ts = String(traktStatus || "").trim().toLowerCase();
        if (filterVal === "ended") {
            if (ms === "ended" || ms === "canceled" || ms === "cancelled") return true;
            if (ms === "continuing" || ms === "returning series") return false;
            return ts === "ended" || ts === "canceled" || ts === "cancelled";
        }
        if (filterVal === "ongoing") {
            if (ms === "ended" || ms === "canceled" || ms === "cancelled") return false;
            if (ms === "continuing" || ms === "returning series" || ms === "in production") return true;
            return ts === "returning series" || ts === "continuing" || ts === "in production";
        }
        return true;
    }

    // -------------------- Season & Metadata Fetcher (Cinemeta + Trakt) --------------------
    async function fetchCinemetaSeriesMeta(imdb) {
        if (!imdb) return null;
        const key = String(imdb).toLowerCase();
        const cached = metaCache[key];
        const now = Date.now();
        if (cached && cached.m) {
            const ttl = cached.st === "ended" ? 7 * 86400_000 : 24 * 3600_000;
            if (now - (cached.ts || 0) < ttl) {
                return cached;
            }
        }
        try {
            const res = await fetch(`${CINEMETA_BASE}/meta/series/${encodeURIComponent(imdb)}.json`, {
                signal: AbortSignal.timeout(7000),
            });
            if (!res.ok) return null;
            const json = await res.json();
            const m = json?.meta;
            if (!m || !m.id) return null;

            const seasonSet = new Set();
            const vids = Array.isArray(m.videos) ? m.videos : [];
            for (let i = 0; i < vids.length; i++) {
                const v = vids[i];
                const sNum = Number(v?.season ?? 0);
                if (sNum <= 0) continue;
                if (v.released) {
                    const relMs = Date.parse(v.released);
                    if (!Number.isNaN(relMs) && relMs > now) continue;
                }
                seasonSet.add(sNum);
            }
            const statusNorm = String(m.status || "").trim().toLowerCase();
            const compact = {
                s: seasonSet.size,
                st: statusNorm === "ended" || statusNorm === "canceled" ? "ended" : statusNorm === "continuing" ? "ongoing" : statusNorm,
                ts: now,
                m: {
                    id: m.id,
                    name: m.name || imdb,
                    poster: m.poster || `https://images.metahub.space/poster/small/${m.id}/img`,
                    logo: m.logo || `https://images.metahub.space/logo/medium/${m.id}/img`,
                    releaseInfo: String(m.releaseInfo || m.year || ""),
                    runtime: String(m.runtime || ""),
                    imdbRating: String(m.imdbRating || ""),
                    description: String(m.description || ""),
                    genres: Array.isArray(m.genres) ? m.genres.slice(0, 6) : [],
                    cast: Array.isArray(m.cast) ? m.cast.slice(0, 6) : [],
                    status: String(m.status || ""),
                    trailerYt: Array.isArray(m.trailers) && m.trailers[0]?.source ? String(m.trailers[0].source) : "",
                },
            };
            metaCache[key] = compact;
            metaCacheDirty = true;
            scheduleMetaCacheSave();
            return compact;
        } catch {
            return null;
        }
    }

    function passesEpisodePreFilter(airedEps, seasonFilter, isAnime) {
        if (!seasonFilter || !Number.isFinite(airedEps) || airedEps <= 0) return true;
        if (isAnime) {
            // Anime season counts vary wildly (12-ep cours vs 100+ ep single seasons)
            if (seasonFilter === "10+") return airedEps >= 30;
            const n = Number(seasonFilter);
            if (Number.isFinite(n) && n >= 2) return airedEps >= n * 2;
            return true;
        }
        if (seasonFilter === "10+") return airedEps >= 30;
        const n = Number(seasonFilter);
        if (!Number.isFinite(n)) return true;
        if (n === 1) return airedEps <= 120;
        if (n >= 2 && airedEps < n * 2) return false;
        return true;
    }

    async function fetchTraktCandidates(statusFilter, page, opts) {
        const cid = getTraktClientId();
        const statusParam = statusFilter === "ended" ? "ended,canceled" : "returning%20series,in%20production";
        const params = [`statuses=${statusParam}`, "extended=full", "limit=100", `page=${page}`];

        if (opts.isAnime) {
            params.push("genres=anime");
        } else if (opts.genreSlug) {
            params.push(`genres=${encodeURIComponent(opts.genreSlug)}`);
        }
        if (opts.yearFilter) {
            params.push(`years=${encodeURIComponent(opts.yearFilter)}`);
        }

        const url = `${TRAKT_API}/shows/watched/all?${params.join("&")}`;
        try {
            const res = await fetch(url, {
                headers: {
                    "Content-Type": "application/json",
                    "trakt-api-version": "2",
                    "trakt-api-key": cid,
                },
                signal: AbortSignal.timeout(9000),
            });
            if (!res.ok) return { ok: false, items: [], pageCount: 0 };
            const pageCount = Number(res.headers.get("x-pagination-page-count") || 1);
            const data = await res.json();
            const list = [];
            for (const row of Array.isArray(data) ? data : []) {
                const show = row?.show || row;
                const imdb = show?.ids?.imdb;
                if (!imdb || !/^tt\d+$/i.test(imdb)) continue;
                list.push({
                    imdb: imdb.toLowerCase(),
                    title: String(show.title || imdb),
                    year: show.year ? String(show.year) : "",
                    traktStatus: String(show.status || ""),
                    airedEpisodes: Number(show.aired_episodes || 0),
                    rating: typeof show.rating === "number" ? show.rating.toFixed(1) : "",
                    runtime: show.runtime ? `${show.runtime} min` : "",
                    overview: String(show.overview || ""),
                    genres: Array.isArray(show.genres) ? show.genres : [],
                });
            }
            return { ok: true, items: list, pageCount };
        } catch {
            return { ok: false, items: [], pageCount: 0 };
        }
    }

    async function fetchAddonCatalogCandidates(route, skip) {
        const base = (route.transportUrl || `${CINEMETA_BASE}/manifest.json`).replace(/\/manifest\.json$/i, "");
        const type = route.type || "series";
        const catalogId = route.catalogId || "top";
        const extraParts = [];
        if (route.genre) extraParts.push(`genre=${encodeURIComponent(route.genre)}`);
        if (skip > 0) extraParts.push(`skip=${skip}`);
        const extraStr = extraParts.length ? `/${extraParts.join("&")}` : "";
        const url = `${base}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}${extraStr}.json`;
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
            if (!res.ok) return { ok: false, items: [], hasMore: false };
            const data = await res.json();
            const metas = Array.isArray(data?.metas) ? data.metas : [];
            const items = metas
                .filter((m) => m && m.id)
                .map((m) => ({
                    imdb: String(m.id),
                    title: String(m.name || m.id),
                    year: String(m.releaseInfo || m.year || ""),
                    traktStatus: String(m.status || ""),
                    airedEpisodes: 0,
                    rating: String(m.imdbRating || ""),
                    runtime: String(m.runtime || ""),
                    overview: String(m.description || ""),
                    genres: Array.isArray(m.genres) ? m.genres : [],
                    poster: String(m.poster || ""),
                }));
            return { ok: true, items, hasMore: metas.length >= 20 };
        } catch {
            return { ok: false, items: [], hasMore: false };
        }
    }

    function resolveQueryExtras(route, nativeMenus) {
        const isAnime = isAnimeContext(route, nativeMenus);
        const rawExtra = String(route?.genre || "").trim();
        let genreSlug = "";
        let yearFilter = "";
        if (rawExtra) {
            if (/^\d{4}(-\d{4})?$/.test(rawExtra)) {
                if (state.userPickedExtraAfterStatus) {
                    yearFilter = rawExtra;
                }
            } else if (!/^(all|none|select)$/i.test(rawExtra)) {
                const lower = rawExtra.toLowerCase();
                genreSlug = GENRE_TO_TRAKT_SLUG[lower] || lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
            }
        }
        return { isAnime, genreSlug, yearFilter };
    }

    async function loadFilteredBatch(reset) {
        const routeRoot = getActiveDiscoverRoot();
        const route = parseDiscoverRoute();
        if (!routeRoot || !route || !hasActiveFilter()) return;

        const nativeMenus = getNativeDropdowns(routeRoot);
        const myGen = reset ? ++fetchGen : fetchGen;

        if (reset) {
            state.items = [];
            state.seenIds = new Set();
            state.selectedIndex = 0;
            state.traktPage = 1;
            state.cinemetaSkip = 0;
            state.scannedCount = 0;
            state.hasMore = true;
            state.error = "";
            state.loading = true;
            state.loadingMore = false;
        } else {
            if (state.loading || state.loadingMore || !state.hasMore) return;
            state.loadingMore = true;
        }

        renderFilteredUI(routeRoot);

        const targetCount = state.items.length + TARGET_PAGE_MATCHES;
        const extras = resolveQueryExtras(route, nativeMenus);
        let pagesFetchedThisBatch = 0;

        try {
            if (state.statusFilter) {
                // Trakt server-side Ended / Ongoing + exact Cinemeta season verification
                let useCinemetaFallback = false;
                while (state.items.length < targetCount && state.hasMore && pagesFetchedThisBatch < MAX_TRAKT_PAGES_PER_LOAD) {
                    if (myGen !== fetchGen || !alive) return;
                    pagesFetchedThisBatch++;
                    const traktRes = await fetchTraktCandidates(state.statusFilter, state.traktPage, extras);
                    if (myGen !== fetchGen || !alive) return;

                    if (!traktRes.ok) {
                        useCinemetaFallback = true;
                        break;
                    }
                    state.traktPage++;
                    if (state.traktPage > traktRes.pageCount || traktRes.items.length === 0) {
                        state.hasMore = false;
                    }

                    const filteredCandidates = traktRes.items.filter((c) => {
                        if (state.seenIds.has(c.imdb)) return false;
                        return passesEpisodePreFilter(c.airedEpisodes, state.seasonFilter, extras.isAnime);
                    });

                    // Process in parallel Cinemeta batches & stream matches immediately!
                    for (let i = 0; i < filteredCandidates.length; i += META_BATCH_SIZE) {
                        if (myGen !== fetchGen || !alive) return;
                        if (state.items.length >= targetCount) break;
                        const chunk = filteredCandidates.slice(i, i + META_BATCH_SIZE);
                        const results = await Promise.all(
                            chunk.map(async (cand) => {
                                const cm = await fetchCinemetaSeriesMeta(cand.imdb);
                                return { cand, cm };
                            })
                        );
                        if (myGen !== fetchGen || !alive) return;

                        let added = 0;
                        for (const { cand, cm } of results) {
                            state.scannedCount++;
                            if (state.seenIds.has(cand.imdb)) continue;
                            const seasonsCount = cm ? cm.s : 0;
                            const metaStatus = cm ? cm.m.status : "";
                            if (!matchesStatusFilter(metaStatus, cand.traktStatus, state.statusFilter)) continue;
                            if (state.seasonFilter && !matchesSeasonFilter(seasonsCount, state.seasonFilter)) continue;
                            // Skip shows missing Cinemeta poster/meta entirely if seasonFilter is active
                            const m = cm?.m || {
                                id: cand.imdb,
                                name: cand.title,
                                poster: `https://images.metahub.space/poster/small/${cand.imdb}/img`,
                                logo: `https://images.metahub.space/logo/medium/${cand.imdb}/img`,
                                releaseInfo: cand.year,
                                runtime: cand.runtime,
                                imdbRating: cand.rating,
                                description: cand.overview,
                                genres: cand.genres,
                                cast: [],
                                status: cand.traktStatus,
                                trailerYt: "",
                            };
                            state.seenIds.add(cand.imdb);
                            state.items.push({
                                id: m.id,
                                name: m.name,
                                poster: m.poster,
                                logo: m.logo,
                                releaseInfo: m.releaseInfo || cand.year,
                                runtime: m.runtime || cand.runtime,
                                imdbRating: m.imdbRating || cand.rating,
                                description: m.description || cand.overview,
                                genres: m.genres?.length ? m.genres : cand.genres,
                                cast: m.cast || [],
                                status: state.statusFilter === "ended" ? "Ended" : "Ongoing",
                                seasonsCount,
                                trailerYt: m.trailerYt || "",
                            });
                            added++;
                        }
                        if (added > 0) {
                            renderFilteredUI(getActiveDiscoverRoot());
                        }
                    }
                }

                // Fallback to Cinemeta catalog if Trakt was unreachable
                if (useCinemetaFallback && state.items.length < targetCount) {
                    const fallbackRoute = {
                        transportUrl: `${CINEMETA_BASE}/manifest.json`,
                        type: "series",
                        catalogId: "top",
                        genre: extras.isAnime ? "Animation" : route.genre && !/^\d{4}$/.test(route.genre) ? route.genre : "",
                    };
                    await scanAddonCatalogPages(fallbackRoute, targetCount, myGen);
                }
            } else {
                // Season filter ONLY on native Discover catalog (e.g. Popular + 3 Seasons, New + 2 Seasons)
                await scanAddonCatalogPages(route, targetCount, myGen);
            }
        } catch (err) {
            if (myGen === fetchGen) {
                state.error = err?.message || "Failed to load filtered series";
            }
        } finally {
            if (myGen === fetchGen && alive) {
                state.loading = false;
                state.loadingMore = false;
                renderFilteredUI(getActiveDiscoverRoot());
            }
        }
    }

    async function scanAddonCatalogPages(route, targetCount, myGen) {
        let skipsFetched = 0;
        while (state.items.length < targetCount && state.hasMore && skipsFetched < MAX_CINEMETA_SKIPS_PER_LOAD) {
            if (myGen !== fetchGen || !alive) return;
            skipsFetched++;
            const catRes = await fetchAddonCatalogCandidates(route, state.cinemetaSkip);
            if (myGen !== fetchGen || !alive) return;
            if (!catRes.ok || catRes.items.length === 0) {
                state.hasMore = false;
                break;
            }
            state.cinemetaSkip += catRes.items.length;
            if (!catRes.hasMore) state.hasMore = false;

            const unseen = catRes.items.filter((c) => !state.seenIds.has(c.imdb));
            for (let i = 0; i < unseen.length; i += META_BATCH_SIZE) {
                if (myGen !== fetchGen || !alive) return;
                if (state.items.length >= targetCount) break;
                const chunk = unseen.slice(i, i + META_BATCH_SIZE);
                const results = await Promise.all(
                    chunk.map(async (cand) => {
                        const cm = /^tt\d+$/i.test(cand.imdb) ? await fetchCinemetaSeriesMeta(cand.imdb) : null;
                        return { cand, cm };
                    })
                );
                if (myGen !== fetchGen || !alive) return;

                let added = 0;
                for (const { cand, cm } of results) {
                    state.scannedCount++;
                    if (state.seenIds.has(cand.imdb)) continue;
                    const seasonsCount = cm ? cm.s : 0;
                    const metaStatus = cm ? cm.m.status : cand.traktStatus;
                    if (state.statusFilter && !matchesStatusFilter(metaStatus, cand.traktStatus, state.statusFilter)) continue;
                    if (state.seasonFilter && !matchesSeasonFilter(seasonsCount, state.seasonFilter)) continue;

                    const m = cm?.m;
                    state.seenIds.add(cand.imdb);
                    state.items.push({
                        id: m?.id || cand.imdb,
                        name: m?.name || cand.title,
                        poster: m?.poster || cand.poster || `https://images.metahub.space/poster/small/${cand.imdb}/img`,
                        logo: m?.logo || `https://images.metahub.space/logo/medium/${cand.imdb}/img`,
                        releaseInfo: m?.releaseInfo || cand.year,
                        runtime: m?.runtime || cand.runtime,
                        imdbRating: m?.imdbRating || cand.rating,
                        description: m?.description || cand.overview,
                        genres: m?.genres?.length ? m.genres : cand.genres,
                        cast: m?.cast || [],
                        status: m?.status || cand.traktStatus || "",
                        seasonsCount,
                        trailerYt: m?.trailerYt || "",
                    });
                    added++;
                }
                if (added > 0) {
                    renderFilteredUI(getActiveDiscoverRoot());
                }
            }
        }
    }

    // -------------------- Native 4th Dropdown ("Seasons") --------------------
    function getSeasonButtonLabel() {
        const opt = SEASON_OPTIONS.find((o) => o.value === state.seasonFilter);
        return opt ? opt.shortLabel : "Seasons";
    }

    function closeSeasonsDropdown() {
        if (!state.seasonsOpen) return;
        state.seasonsOpen = false;
        const el = document.querySelector('[data-imberio-dsf-seasons="1"]');
        if (el) syncSeasonsDropdownElement(el, getActiveDiscoverRoot());
    }

    function closeOpenNativeDropdowns(routeRoot) {
        if (!routeRoot) return;
        const openNativeBtns = routeRoot.querySelectorAll(
            '[class*="multiselect-menu-"]:not([data-imberio-dsf-seasons]) [role="button"][aria-expanded="true"]'
        );
        openNativeBtns.forEach((btn) => {
            if (btn instanceof HTMLElement) btn.click();
        });
    }

    function syncSeasonsDropdownElement(el, routeRoot) {
        const cls = extractNativeClasses(routeRoot);
        if (cls.activeMenu) {
            const hasAct = el.classList.contains(cls.activeMenu);
            if (hasAct !== state.seasonsOpen) el.classList.toggle(cls.activeMenu, state.seasonsOpen);
        }

        const btn = el.querySelector('[role="button"]');
        if (btn) {
            const exp = state.seasonsOpen ? "true" : "false";
            if (btn.getAttribute("aria-expanded") !== exp) btn.setAttribute("aria-expanded", exp);
            if (cls.buttonOpen && btn.classList.contains(cls.buttonOpen) !== state.seasonsOpen) {
                btn.classList.toggle(cls.buttonOpen, state.seasonsOpen);
            }
            const txt = btn.querySelector('[class*="text-"]');
            const wantedLbl = getSeasonButtonLabel();
            if (txt && txt.textContent !== wantedLbl) txt.textContent = wantedLbl;
            const svg = btn.querySelector("svg");
            if (svg && cls.buttonOpen && svg.classList.contains(cls.buttonOpen) !== state.seasonsOpen) {
                svg.classList.toggle(cls.buttonOpen, state.seasonsOpen);
            }
        }

        let listbox = el.querySelector('[role="listbox"]');
        if (state.seasonsOpen) {
            const lbClass = [cls.dropdown, cls.dropdownOpen].filter(Boolean).join(" ");
            const optClass = [cls.option, cls.btnContainer].filter(Boolean).join(" ");
            const lblClass = cls.optionLabel || "";
            const dotClass = cls.optionDot || "";
            const renderKey = `${state.seasonFilter}|${optClass}|${lblClass}|${dotClass}`;

            if (!listbox) {
                listbox = document.createElement("div");
                listbox.setAttribute("role", "listbox");
                listbox.className = lbClass;
                el.appendChild(listbox);
            } else if (listbox.className !== lbClass) {
                listbox.className = lbClass;
            }

            // Only rebuild option DOM when filter/classes actually change (never wipe mid-click or mid-scroll!)
            if (listbox.dataset.dsfRenderKey !== renderKey) {
                listbox.dataset.dsfRenderKey = renderKey;
                listbox.innerHTML = SEASON_OPTIONS.map((opt) => {
                    const selected = opt.value === state.seasonFilter;
                    return `<div tabindex="0" role="option" aria-selected="${selected ? "true" : "false"}" data-dsf-season="${escapeHtml(opt.value)}" class="${escapeHtml(optClass)}"><div class="${escapeHtml(lblClass)}">${escapeHtml(opt.label)}</div>${selected && dotClass ? `<div class="${escapeHtml(dotClass)}"></div>` : ""}</div>`;
                }).join("");
            }
        } else if (listbox) {
            listbox.remove();
        }
    }

    function mountOrUpdateSeasonsDropdown(routeRoot, nativeMenus, eligible) {
        const existing = routeRoot.querySelector('[data-imberio-dsf-seasons="1"]');
        const container = routeRoot.querySelector('[class*="selectable-inputs-container-"]');
        if (container) {
            container.setAttribute("data-dsf-native-count", String(nativeMenus.length));
        }

        if (!eligible || nativeMenus.length < 2) {
            if (existing) existing.remove();
            state.seasonsOpen = false;
            return;
        }

        const cls = extractNativeClasses(routeRoot);
        const anchorMenu = nativeMenus[nativeMenus.length - 1];
        const parent = anchorMenu.parentElement;
        if (!parent) return;

        let el = existing;
        if (!el) {
            el = document.createElement("div");
            el.setAttribute("data-imberio-dsf-seasons", "1");
            el.className = [cls.multiselect, cls.selectInput].filter(Boolean).join(" ");

            const btn = document.createElement("div");
            btn.setAttribute("tabindex", "0");
            btn.setAttribute("aria-haspopup", "listbox");
            btn.setAttribute("aria-expanded", "false");
            btn.setAttribute("role", "button");
            btn.className = [cls.button, cls.btnContainer].filter(Boolean).join(" ");

            const txt = document.createElement("div");
            txt.className = cls.text || "";
            txt.textContent = getSeasonButtonLabel();
            btn.appendChild(txt);

            const nativeSvg = nativeMenus[0]?.querySelector("svg");
            if (nativeSvg) {
                const caret = nativeSvg.cloneNode(true);
                if (cls.buttonOpen && caret.classList) caret.classList.remove(cls.buttonOpen);
                btn.appendChild(caret);
            }
            el.appendChild(btn);

            const toggleOpen = (e) => {
                e.preventDefault();
                e.stopPropagation();
                const nextOpen = !state.seasonsOpen;
                if (nextOpen) closeOpenNativeDropdowns(getActiveDiscoverRoot());
                state.seasonsOpen = nextOpen;
                syncSeasonsDropdownElement(el, getActiveDiscoverRoot());
            };

            btn.addEventListener("click", toggleOpen);
            btn.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    toggleOpen(e);
                } else if (e.key === "ArrowDown" && !state.seasonsOpen) {
                    toggleOpen(e);
                } else if (e.key === "Escape" && state.seasonsOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeSeasonsDropdown();
                }
            });

            el.addEventListener("click", (e) => {
                const t = e.target instanceof Element ? e.target : null;
                const optEl = t?.closest("[data-dsf-season]");
                if (!optEl) return;
                e.preventDefault();
                e.stopPropagation();
                const nextVal = optEl.getAttribute("data-dsf-season") || "";
                state.seasonFilter = nextVal;
                state.seasonsOpen = false;
                syncSeasonsDropdownElement(el, getActiveDiscoverRoot());

                // If picking 2+ Seasons while on the "New -> 2026" year catalog, switch underlying catalog to "top"
                // so multi-season series actually match instead of filtering only current-year premieres.
                if (nextVal && nextVal !== "1") {
                    const curRoute = parseDiscoverRoute();
                    if (curRoute && curRoute.catalogId === "year" && curRoute.transportUrl) {
                        internalNavUntil = Date.now() + 900;
                        window.location.hash = `#/discover/${encodeURIComponent(curRoute.transportUrl)}/${encodeURIComponent(curRoute.type || "series")}/top`;
                    }
                }
                applyFilterStateChange();
            });

            el.addEventListener("keydown", (e) => {
                if (!state.seasonsOpen) return;
                const t = e.target instanceof Element ? e.target : null;
                const optEl = t?.closest("[data-dsf-season]");
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    closeSeasonsDropdown();
                    btn.focus();
                } else if ((e.key === "Enter" || e.key === " ") && optEl) {
                    e.preventDefault();
                    e.stopPropagation();
                    optEl.click();
                    btn.focus();
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const opts = Array.from(el.querySelectorAll("[data-dsf-season]"));
                    if (!opts.length) return;
                    const idx = optEl ? opts.indexOf(optEl) : -1;
                    const nextIdx = e.key === "ArrowDown" ? (idx + 1) % opts.length : (idx - 1 + opts.length) % opts.length;
                    opts[nextIdx]?.focus();
                }
            });
        }

        if (el.parentElement !== parent || el.previousElementSibling !== anchorMenu) {
            anchorMenu.insertAdjacentElement("afterend", el);
        }
        syncSeasonsDropdownElement(el, routeRoot);
    }

    // -------------------- Native 2nd Dropdown Injection ("Ended" & "Ongoing") --------------------
    function syncSecondDropdownLabel(nativeMenus) {
        const m2 = nativeMenus[1];
        if (!m2) return;
        const txtEl = m2.querySelector('[role="button"] [class*="text-"]');
        if (!txtEl) return;

        const curText = (txtEl.textContent || "").trim();
        if (!state.statusFilter) {
            if (curText !== "Ended" && curText !== "Ongoing") {
                state.nativeLabel2 = curText;
            } else if (state.nativeLabel2) {
                txtEl.textContent = state.nativeLabel2;
            }
            return;
        }
        if (curText && curText !== "Ended" && curText !== "Ongoing") {
            state.nativeLabel2 = curText;
        }
        const wanted = state.statusFilter === "ended" ? "Ended" : "Ongoing";
        if (txtEl.textContent !== wanted) {
            txtEl.textContent = wanted;
        }
    }

    function injectStatusOptionsIntoSecondDropdown(routeRoot, nativeMenus, eligible) {
        const m2 = nativeMenus[1];
        if (!m2) return;
        const listbox = m2.querySelector('[role="listbox"]');
        if (!listbox) return;

        // Always hide "Trakt Recommendations" from the 2nd Discover dropdown without mutating React's tree
        const allNativeOpts = Array.from(listbox.querySelectorAll('[role="option"]:not([data-dsf-status])'));
        for (const opt of allNativeOpts) {
            const labelTxt = (opt.textContent || "").trim();
            if (/^trakt\s+recommendations?$/i.test(labelTxt)) {
                opt.setAttribute("data-imberio-dsf-hidden", "1");
            }
        }

        const existingCustom = listbox.querySelectorAll("[data-dsf-status]");
        if (!eligible) {
            existingCustom.forEach((n) => n.remove());
            return;
        }

        const cls = extractNativeClasses(routeRoot);
        const sampleOpt = allNativeOpts.find((o) => o.getAttribute("data-imberio-dsf-hidden") !== "1") || allNativeOpts[0];
        const optClass = sampleOpt
            ? sampleOpt.className.replace(/\bundefined\b/g, "").trim()
            : [cls.option, cls.btnContainer].filter(Boolean).join(" ");
        const lblClass = sampleOpt?.querySelector('[class*="label-"]')?.className || cls.optionLabel || "";
        const dotClass =
            listbox.querySelector('[role="option"]:not([data-dsf-status]) [class*="icon-"]')?.className ||
            cls.optionDot ||
            "";

        // Visually adjust native selected indicator when Ended/Ongoing is active
        const nativeOpts = allNativeOpts.filter((o) => o.getAttribute("data-imberio-dsf-hidden") !== "1");
        for (const opt of nativeOpts) {
            if (state.statusFilter) {
                const dot = opt.querySelector('[class*="icon-"]');
                if (dot) dot.style.display = "none";
            } else {
                const dot = opt.querySelector('[class*="icon-"]');
                if (dot) dot.style.display = "";
            }
            if (!opt.dataset.dsfNativeBound) {
                opt.dataset.dsfNativeBound = "1";
                opt.addEventListener(
                    "click",
                    () => {
                        if (state.statusFilter) {
                            state.statusFilter = null;
                            state.userPickedExtraAfterStatus = false;
                            // Re-sync after Stremio handles the native catalog selection
                            setTimeout(() => applyFilterStateChange(), 120);
                        }
                    },
                    true
                );
            }
        }

        if (existingCustom.length === STATUS_OPTIONS.length) {
            existingCustom.forEach((node) => {
                const val = node.getAttribute("data-dsf-status");
                const isSel = state.statusFilter === val;
                node.setAttribute("aria-selected", isSel ? "true" : "false");
                const existingDot = node.querySelector("[data-dsf-dot]");
                if (isSel && !existingDot && dotClass) {
                    const d = document.createElement("div");
                    d.className = dotClass;
                    d.setAttribute("data-dsf-dot", "1");
                    node.appendChild(d);
                } else if (!isSel && existingDot) {
                    existingDot.remove();
                }
            });
            return;
        }

        existingCustom.forEach((n) => n.remove());

        // Insert right after "Popular" / "New" (index 2) if available so they are visible without scrolling
        const insertBeforeNode = nativeOpts.length > 2 ? nativeOpts[2] : null;
        for (const item of STATUS_OPTIONS) {
            const opt = document.createElement("div");
            opt.setAttribute("tabindex", "0");
            opt.setAttribute("role", "option");
            opt.setAttribute("data-dsf-status", item.value);
            const isSel = state.statusFilter === item.value;
            opt.setAttribute("aria-selected", isSel ? "true" : "false");
            opt.className = optClass;

            const lbl = document.createElement("div");
            lbl.className = lblClass;
            lbl.textContent = item.label;
            opt.appendChild(lbl);

            if (isSel && dotClass) {
                const dot = document.createElement("div");
                dot.className = dotClass;
                dot.setAttribute("data-dsf-dot", "1");
                opt.appendChild(dot);
            }

            const pickStatus = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
                state.statusFilter = item.value;
                state.userPickedExtraAfterStatus = false;
                // Close native 2nd dropdown cleanly via its own button
                const m2Btn = m2.querySelector('[role="button"]');
                if (m2Btn instanceof HTMLElement) m2Btn.click();

                // If currently on the "year" catalog (e.g. New -> 2026), switch underlying catalog to "top"
                // so the 3rd dropdown switches cleanly to Genre ("Select genre" / Action / Drama / Crime / ...)
                const curRoute = parseDiscoverRoute();
                if (curRoute && curRoute.catalogId === "year" && curRoute.transportUrl) {
                    internalNavUntil = Date.now() + 900;
                    const topHash = `#/discover/${encodeURIComponent(curRoute.transportUrl)}/${encodeURIComponent(curRoute.type || "series")}/top`;
                    window.location.hash = topHash;
                }
                syncSecondDropdownLabel(getNativeDropdowns(getActiveDiscoverRoot()));
                applyFilterStateChange();
            };

            opt.addEventListener("click", pickStatus, true);
            opt.addEventListener(
                "keydown",
                (e) => {
                    if (e.key === "Enter" || e.key === " ") pickStatus(e);
                },
                true
            );

            if (insertBeforeNode && insertBeforeNode.parentElement === listbox) {
                listbox.insertBefore(opt, insertBeforeNode);
            } else {
                listbox.appendChild(opt);
            }
        }
    }

    // -------------------- Filtered Grid & Native MetaPreview Rendering --------------------
    function clearFilteredUI(routeRoot) {
        if (!routeRoot) return;
        const customGrid = routeRoot.querySelector('[data-imberio-dsf-grid="1"]');
        if (customGrid) customGrid.remove();
        const customPreview = routeRoot.querySelector('[data-imberio-dsf-preview="1"]');
        if (customPreview) customPreview.remove();
        routeRoot.querySelectorAll('[data-imberio-dsf-hidden="1"]').forEach((el) => {
            el.removeAttribute("data-imberio-dsf-hidden");
        });
    }

    function applyFilterStateChange() {
        const routeRoot = getActiveDiscoverRoot();
        if (!routeRoot) return;
        const nativeMenus = getNativeDropdowns(routeRoot);
        syncSecondDropdownLabel(nativeMenus);

        if (!hasActiveFilter()) {
            fetchGen++;
            state.loading = false;
            state.loadingMore = false;
            clearFilteredUI(routeRoot);
            return;
        }
        void loadFilteredBatch(true);
    }

    function renderFilteredUI(routeRoot) {
        if (!routeRoot || !hasActiveFilter()) return;
        const cls = extractNativeClasses(routeRoot);
        const nativeGrid = routeRoot.querySelector('[class*="meta-items-container-"]:not([data-imberio-dsf-grid])');
        const catalogContainer =
            nativeGrid?.parentElement || routeRoot.querySelector('[class*="catalog-container-"]');
        if (!catalogContainer) return;

        if (nativeGrid) nativeGrid.setAttribute("data-imberio-dsf-hidden", "1");
        // Also hide any native empty/loading message containers inside catalogContainer while filtering
        Array.from(catalogContainer.children).forEach((ch) => {
            if (
                ch.matches('[class*="selectable-inputs-container-"]') ||
                ch.hasAttribute("data-imberio-dsf-grid") ||
                ch === nativeGrid
            ) {
                return;
            }
            if (ch.matches('[class*="message-container-"], [class*="meta-items-container-"]')) {
                ch.setAttribute("data-imberio-dsf-hidden", "1");
            }
        });

        let grid = catalogContainer.querySelector('[data-imberio-dsf-grid="1"]');
        if (!grid) {
            grid = document.createElement("div");
            grid.setAttribute("data-imberio-dsf-grid", "1");
            grid.className = (cls.metaItems || "").replace(/\banimation-fade-in\b/g, "").trim();
            catalogContainer.appendChild(grid);

            grid.addEventListener("scroll", () => {
                if (state.loading || state.loadingMore || !state.hasMore) return;
                if (grid.scrollHeight - grid.scrollTop - grid.clientHeight < 420) {
                    void loadFilteredBatch(false);
                }
            });

            grid.addEventListener("click", (e) => {
                const t = e.target instanceof Element ? e.target : null;
                if (t?.closest("[data-dsf-load-more]")) {
                    e.preventDefault();
                    e.stopPropagation();
                    void loadFilteredBatch(false);
                    return;
                }
                const cardEl = t?.closest("[data-dsf-idx]");
                if (!cardEl) return;
                // Left-click selects card for right-side MetaPreview; ctrl/meta/double-click opens details
                if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                const idx = Number(cardEl.getAttribute("data-dsf-idx"));
                if (Number.isFinite(idx) && idx >= 0 && idx < state.items.length) {
                    if (state.selectedIndex === idx) {
                        const it = state.items[idx];
                        if (it) window.location.hash = `#/detail/series/${encodeURIComponent(it.id)}`;
                        return;
                    }
                    state.selectedIndex = idx;
                    grid.querySelectorAll("[data-dsf-idx].selected").forEach((n) => n.classList.remove("selected"));
                    cardEl.classList.add("selected");
                    renderFilteredPreview(routeRoot);
                }
            });

            grid.addEventListener("dblclick", (e) => {
                const t = e.target instanceof Element ? e.target : null;
                const cardEl = t?.closest("[data-dsf-idx]");
                if (!cardEl) return;
                const idx = Number(cardEl.getAttribute("data-dsf-idx"));
                const it = state.items[idx];
                if (it) {
                    e.preventDefault();
                    window.location.hash = `#/detail/series/${encodeURIComponent(it.id)}`;
                }
            });
        }

        const prevScrollTop = grid.scrollTop;
        const itemCls = [cls.metaItem, cls.posterShape].filter(Boolean).join(" ");
        const linkCls = cls.metaLink || cls.btnContainer || "";
        const watchedCls = [cls.watchedLayer, cls.watchedBadge].filter(Boolean).join(" ");

        const cardsHtml = state.items
            .map((it, idx) => {
                const selected = idx === state.selectedIndex ? " selected" : "";
                const watched = isSeriesWatched(it.id);
                const watchedHtml =
                    watched && watchedCls
                        ? `<div class="${escapeHtml(watchedCls)}"><svg class="${escapeHtml(cls.watchedIcon || "")}" viewBox="0 0 512 512"><path d="M421 128 197 384l-96-96" style="stroke: currentcolor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 60; fill: none;"></path></svg></div>`
                        : "";
                return `<div class="${escapeHtml(itemCls)}${selected}" data-dsf-idx="${idx}"><a tabindex="0" title="${escapeHtml(it.name)}" data-index="${idx}" class="${escapeHtml(linkCls)}" href="#/detail/series/${encodeURIComponent(it.id)}"><div class="${escapeHtml(cls.posterContainer)}"><div class="${escapeHtml(cls.posterImgLayer)}"><img class="${escapeHtml(cls.posterImg)}" src="${escapeHtml(it.poster)}" alt=" " loading="lazy"></div>${watchedHtml}</div><div class="${escapeHtml(cls.titleBar)}"><div class="${escapeHtml(cls.titleLabel)}">${escapeHtml(it.name)}</div></div></a></div>`;
            })
            .join("");

        const filterParts = [];
        if (state.statusFilter) filterParts.push(state.statusFilter === "ended" ? "Ended" : "Ongoing");
        if (state.seasonFilter) filterParts.push(getSeasonButtonLabel());
        const filterSummary = filterParts.join(" · ");

        let footerHtml = "";
        if (state.loading || state.loadingMore) {
            const countTxt = state.items.length > 0 ? ` (${state.items.length} found)` : "";
            footerHtml = `<div data-imberio-dsf-status-bar="1"><div class="dsf-spinner"></div><span>Filtering ${escapeHtml(filterSummary)}…${countTxt}</span></div>`;
        } else if (state.error) {
            footerHtml = `<div data-imberio-dsf-status-bar="1"><span>${escapeHtml(state.error)}</span><button type="button" class="dsf-btn" data-dsf-load-more="1">Retry</button></div>`;
        } else if (state.items.length === 0) {
            footerHtml = `<div data-imberio-dsf-status-bar="1"><span>No matching series found for ${escapeHtml(filterSummary)}.</span>${state.hasMore ? `<button type="button" class="dsf-btn" data-dsf-load-more="1">Scan more</button>` : ""}</div>`;
        } else if (state.hasMore) {
            footerHtml = `<div data-imberio-dsf-status-bar="1"><button type="button" class="dsf-btn" data-dsf-load-more="1">Load more (${state.items.length} shown)</button></div>`;
        }

        grid.innerHTML = cardsHtml + footerHtml;
        if (prevScrollTop > 0) grid.scrollTop = prevScrollTop;

        renderFilteredPreview(routeRoot);
    }

    function renderFilteredPreview(routeRoot) {
        if (!routeRoot || !hasActiveFilter()) return;
        const nativePreview = routeRoot.querySelector('[class*="meta-preview-"]:not([data-imberio-dsf-preview])');
        const contentHost = nativePreview?.parentElement || routeRoot.querySelector('[class*="discover-content-"]');
        if (!contentHost) return;

        if (nativePreview) nativePreview.setAttribute("data-imberio-dsf-hidden", "1");

        const item = state.items[state.selectedIndex] || state.items[0] || null;
        let preview = contentHost.querySelector('[data-imberio-dsf-preview="1"]');
        if (!item) {
            if (preview) preview.remove();
            return;
        }

        // Capture exact live MetaPreview classes from native preview element
        const pArtCls = nativePreview?.querySelector('[class*="art-"]')?.className || "";
        const pImgCls = nativePreview?.querySelector('[class*="image-"]')?.className || "";
        const pBodyCls = nativePreview?.querySelector('[class*="body-"]')?.className || "";
        const pLogoCls = nativePreview?.querySelector('[class*="logo-"]')?.className || "";
        const pFactsCls = nativePreview?.querySelector('[class*="facts-"]')?.className || "";
        const pFactCls = nativePreview?.querySelector('[class*="fact-"]')?.className || "";
        const pDescCls = nativePreview?.querySelector('[class*="description-"]')?.className || "";
        const pLinksCls = nativePreview?.querySelector('[class*="links-"]')?.className || "";
        const pLabelCls = nativePreview?.querySelector('[class*="label-"]')?.className || "";
        const pPillsCls = nativePreview?.querySelector('[class*="pills-"]')?.className || "";
        const pPillCls = nativePreview?.querySelector('[class*="pill-"]')?.className || "";
        const pActionsCls = nativePreview?.querySelector('[class*="actions-"]')?.className || "";

        if (!preview) {
            preview = document.createElement("div");
            preview.setAttribute("data-imberio-dsf-preview", "1");
            preview.className = nativePreview ? nativePreview.className : "";
            contentHost.appendChild(preview);
        }

        const inLib = isSeriesInLibrary(item.id);
        const watched = isSeriesWatched(item.id);
        const detailHref = `#/detail/series/${encodeURIComponent(item.id)}`;

        const factsParts = [];
        if (item.releaseInfo) factsParts.push(`<div class="${escapeHtml(pFactCls)}">${escapeHtml(item.releaseInfo)}</div>`);
        if (item.seasonsCount > 0) {
            const sLabel = item.seasonsCount === 1 ? "1 Season" : `${item.seasonsCount} Seasons`;
            factsParts.push(`<div class="${escapeHtml(pFactCls)} dsf-fact-pill">${escapeHtml(sLabel)}</div>`);
        }
        if (item.status) {
            factsParts.push(`<div class="${escapeHtml(pFactCls)} dsf-fact-pill">${escapeHtml(item.status)}</div>`);
        }
        if (item.runtime) factsParts.push(`<div class="${escapeHtml(pFactCls)}">${escapeHtml(item.runtime)}</div>`);
        if (item.imdbRating) factsParts.push(`<div class="${escapeHtml(pFactCls)}">★ ${escapeHtml(item.imdbRating)}</div>`);

        const genresHtml = item.genres?.length
            ? `<div class="${escapeHtml(pLinksCls)}"><div class="${escapeHtml(pLabelCls)}">Genres</div><div class="${escapeHtml(pPillsCls)}">${item.genres
                  .slice(0, 5)
                  .map((g) => `<a tabindex="0" title="${escapeHtml(g)}" class="${escapeHtml(pPillCls)}" href="#/discover/${encodeURIComponent(`${CINEMETA_BASE}/manifest.json`)}/series/top?genre=${encodeURIComponent(g)}">${escapeHtml(g)}</a>`)
                  .join("")}</div></div>`
            : "";

        const castHtml = item.cast?.length
            ? `<div class="${escapeHtml(pLinksCls)}"><div class="${escapeHtml(pLabelCls)}">Cast</div><div class="${escapeHtml(pPillsCls)}">${item.cast
                  .slice(0, 5)
                  .map((c) => `<a tabindex="0" title="${escapeHtml(c)}" class="${escapeHtml(pPillCls)}" href="#/search?search=${encodeURIComponent(c)}">${escapeHtml(c)}</a>`)
                  .join("")}</div></div>`
            : "";

        // Clone exact native action buttons (Library toggle, Eye watched toggle, Show CTA) so 100% of CSS & TVTimeCalendar interception works natively!
        const nativeActions = nativePreview?.querySelector('[class*="actions-"]');
        let actionsEl = null;
        if (nativeActions) {
            actionsEl = nativeActions.cloneNode(true);
            // Update Trailer button (hide if no trailer)
            const trailerBtn = actionsEl.querySelector('a[aria-label="Trailer"], a[title="Trailer"]');
            if (trailerBtn) trailerBtn.remove();

            // Wire Library & Watched ToggleButtons
            const group = actionsEl.querySelector('[role="group"]');
            if (group) {
                const toggles = Array.from(group.querySelectorAll('[aria-pressed]'));
                const libBtn = toggles[0];
                const eyeBtn = toggles[1];
                if (libBtn) {
                    const onCls = Array.from(libBtn.classList).find((c) => /^on-/.test(c)) || "on-AlDQy";
                    libBtn.setAttribute("aria-pressed", inLib ? "true" : "false");
                    libBtn.setAttribute("aria-label", inLib ? "Remove from Library" : "Add to Library");
                    libBtn.classList.toggle(onCls, inLib);
                    libBtn.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const core = getStremioCoreTransport();
                        if (!core) return;
                        const currentlyInLib = libBtn.getAttribute("aria-pressed") === "true";
                        if (currentlyInLib) {
                            core.dispatch({ action: "Ctx", args: { action: "RemoveFromLibrary", args: item.id } });
                        } else {
                            core.dispatch({
                                action: "Ctx",
                                args: {
                                    action: "AddToLibrary",
                                    args: {
                                        id: item.id,
                                        type: "series",
                                        name: item.name,
                                        poster: item.poster || null,
                                        posterShape: "poster",
                                    },
                                },
                            });
                        }
                        const nextInLib = !currentlyInLib;
                        libBtn.setAttribute("aria-pressed", nextInLib ? "true" : "false");
                        libBtn.setAttribute("aria-label", nextInLib ? "Remove from Library" : "Add to Library");
                        libBtn.classList.toggle(onCls, nextInLib);
                    });
                }
                if (eyeBtn) {
                    const onCls = Array.from(eyeBtn.classList).find((c) => /^on-/.test(c)) || "on-AlDQy";
                    eyeBtn.setAttribute("aria-pressed", watched ? "true" : "false");
                    eyeBtn.setAttribute("aria-label", watched ? "Mark as unwatched" : "Mark as watched");
                    eyeBtn.classList.toggle(onCls, watched);
                    // Fallback click handler only runs if TVTimeCalendar is not connected to intercept it
                    eyeBtn.addEventListener("click", (e) => {
                        if (e.defaultPrevented) return;
                        e.preventDefault();
                        const core = getStremioCoreTransport();
                        if (!core) return;
                        const nextW = eyeBtn.getAttribute("aria-pressed") !== "true";
                        core.dispatch({
                            action: "Ctx",
                            args: {
                                action: "MetaItemMarkAsWatched",
                                args: {
                                    meta_item: { id: item.id, type: "series", name: item.name, poster: item.poster || null, posterShape: "poster" },
                                    is_watched: nextW,
                                },
                            },
                        });
                        eyeBtn.setAttribute("aria-pressed", nextW ? "true" : "false");
                        eyeBtn.classList.toggle(onCls, nextW);
                    });
                }
            }

            // Update "Show" primary CTA link
            const showLink = actionsEl.querySelector('a[href*="#/detail/"], a[href*="#/metadetails/"], a[title="Show"]');
            if (showLink) {
                showLink.setAttribute("href", detailHref);
            }
        }

        preview.innerHTML = `
            <div class="${escapeHtml(pArtCls)}" aria-hidden="true">
                <img class="${escapeHtml(pImgCls)}" src="${escapeHtml(item.poster)}" alt="" loading="lazy">
            </div>
            <div class="${escapeHtml(pBodyCls)}">
                <img title="${escapeHtml(item.name)}" class="${escapeHtml(pLogoCls)}" src="${escapeHtml(item.logo)}" alt="${escapeHtml(item.name)}" loading="lazy" data-dsf-logo="1">
                <div class="dsf-title-fallback" style="display:none">${escapeHtml(item.name)}</div>
                <div class="${escapeHtml(pFactsCls)}">${factsParts.join("")}</div>
                <p class="${escapeHtml(pDescCls)}">${escapeHtml(item.description || "No overview available.")}</p>
                ${genresHtml}
                ${castHtml}
            </div>
        `;

        const logoImg = preview.querySelector('[data-dsf-logo="1"]');
        if (logoImg) {
            logoImg.addEventListener("error", () => {
                logoImg.style.display = "none";
                const fb = preview.querySelector(".dsf-title-fallback");
                if (fb instanceof HTMLElement) fb.style.display = "block";
            });
        }

        if (actionsEl) {
            preview.appendChild(actionsEl);
        } else {
            const fallbackAct = document.createElement("div");
            fallbackAct.className = pActionsCls;
            fallbackAct.innerHTML = `<a tabindex="0" title="Show" class="button-container" href="${escapeHtml(detailHref)}">Show</a>`;
            preview.appendChild(fallbackAct);
        }
    }

    // -------------------- Main Sync Loop --------------------
    function syncDiscoverUI() {
        if (!alive) return;
        ensureStyle();

        const route = parseDiscoverRoute();
        const routeRoot = getActiveDiscoverRoot();
        if (!route || !routeRoot) {
            state.seasonsOpen = false;
            return;
        }

        const nativeMenus = getNativeDropdowns(routeRoot);
        if (nativeMenus.length < 2) return;

        const eligible = isEligibleSeriesOrAnime(route, nativeMenus);
        const typeKey = route.type || (nativeMenus[0]?.querySelector('[class*="text-"]')?.textContent || "").trim().toLowerCase();
        const catalogKey = `${route.transportUrl}|${route.type}|${route.catalogId}`;
        const extraVal = route.genre || "";

        if (!eligible) {
            if (hasActiveFilter()) {
                fetchGen++;
                state.statusFilter = null;
                state.seasonFilter = "";
                state.userPickedExtraAfterStatus = false;
                state.loading = false;
                state.loadingMore = false;
            }
            mountOrUpdateSeasonsDropdown(routeRoot, nativeMenus, false);
            injectStatusOptionsIntoSecondDropdown(routeRoot, nativeMenus, false);
            clearFilteredUI(routeRoot);
            state.lastType = typeKey;
            state.lastCatalogKey = catalogKey;
            state.lastExtraVal = extraVal;
            return;
        }

        // Detect route changes (type switch, native catalog switch, or genre/year switch)
        const typeChanged = Boolean(state.lastType && state.lastType !== typeKey);
        const catalogChanged = Boolean(state.lastCatalogKey && state.lastCatalogKey !== catalogKey);
        const extraChanged = Boolean(state.lastRouteKey && state.lastExtraVal !== extraVal);

        state.lastType = typeKey;
        state.lastCatalogKey = catalogKey;
        state.lastExtraVal = extraVal;
        state.lastRouteKey = route.hash;

        if (typeChanged) {
            state.statusFilter = null;
            state.seasonFilter = "";
            state.userPickedExtraAfterStatus = false;
            clearFilteredUI(routeRoot);
        } else if (Date.now() < internalNavUntil) {
            // Preserve active statusFilter & seasonFilter during our automatic year->top genre-bar switch
        } else if (catalogChanged && !extraChanged) {
            // User switched 2nd dropdown natively (e.g. New -> Popular)
            state.statusFilter = null;
            state.userPickedExtraAfterStatus = false;
            if (hasActiveFilter()) {
                void loadFilteredBatch(true);
            } else {
                clearFilteredUI(routeRoot);
            }
        } else if (extraChanged) {
            // User picked a Genre or Year in 3rd dropdown
            if (state.statusFilter) state.userPickedExtraAfterStatus = true;
            if (hasActiveFilter()) {
                void loadFilteredBatch(true);
            }
        }

        mountOrUpdateSeasonsDropdown(routeRoot, nativeMenus, true);
        syncSecondDropdownLabel(nativeMenus);
        injectStatusOptionsIntoSecondDropdown(routeRoot, nativeMenus, true);

        if (hasActiveFilter()) {
            const hasCustomGrid = Boolean(routeRoot.querySelector('[data-imberio-dsf-grid="1"]'));
            if (!hasCustomGrid && !state.loading) {
                void loadFilteredBatch(true);
            } else {
                const nativeGrid = routeRoot.querySelector('[class*="meta-items-container-"]:not([data-imberio-dsf-grid])');
                if (nativeGrid && nativeGrid.getAttribute("data-imberio-dsf-hidden") !== "1") {
                    renderFilteredUI(routeRoot);
                }
            }
        }
    }

    function scheduleSync() {
        if (!alive || syncTimer) return;
        syncTimer = setTimeout(() => {
            syncTimer = null;
            syncDiscoverUI();
        }, 45);
    }

    function onDocumentMouseDown(e) {
        if (!state.seasonsOpen) return;
        const t = e.target instanceof Element ? e.target : null;
        if (t?.closest('[data-imberio-dsf-seasons="1"]')) return;
        closeSeasonsDropdown();
    }

    function onDocumentKeyDown(e) {
        if (e.key === "Escape" && state.seasonsOpen) {
            e.preventDefault();
            e.stopPropagation();
            closeSeasonsDropdown();
        }
    }

    function onHashChange() {
        closeSeasonsDropdown();
        scheduleSync();
    }

    function init() {
        if (!document.body) {
            document.addEventListener("DOMContentLoaded", init, { once: true });
            return;
        }
        observer = new MutationObserver((mutations) => {
            if (!/^#\/discover(\/|\?|$)/i.test(window.location.hash || "")) return;
            // Ignore mutations originating solely inside our own injected controls/grid/preview
            const hasExternalMutation = mutations.some((m) => {
                const t = m.target instanceof Element ? m.target : m.target?.parentElement;
                return !t || !t.closest('[data-imberio-dsf-seasons="1"], [data-imberio-dsf-grid="1"], [data-imberio-dsf-preview="1"]');
            });
            if (hasExternalMutation) scheduleSync();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        document.addEventListener("mousedown", onDocumentMouseDown, true);
        document.addEventListener("keydown", onDocumentKeyDown, true);
        window.addEventListener("hashchange", onHashChange);
        syncDiscoverUI();
    }

    window.__imberioDiscoverSeriesFiltersCleanup = () => {
        alive = false;
        fetchGen++;
        if (observer) observer.disconnect();
        if (syncTimer) clearTimeout(syncTimer);
        if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
        document.removeEventListener("mousedown", onDocumentMouseDown, true);
        document.removeEventListener("keydown", onDocumentKeyDown, true);
        window.removeEventListener("hashchange", onHashChange);
        document.querySelectorAll('[data-imberio-dsf-seasons="1"]').forEach((n) => n.remove());
        document.querySelectorAll("[data-dsf-status]").forEach((n) => n.remove());
        const root = getActiveDiscoverRoot();
        if (root) {
            clearFilteredUI(root);
            const nativeMenus = getNativeDropdowns(root);
            if (nativeMenus[1] && state.nativeLabel2) {
                const txt = nativeMenus[1].querySelector('[role="button"] [class*="text-"]');
                if (txt) txt.textContent = state.nativeLabel2;
            }
        }
        document.getElementById(STYLE_ID)?.remove();
    };

    init();
})();

/**
 * @name Discover Smart Filters
 * @description Adds modern smart filter pills right into Stremio Discover: filter Series by Status (Ended / Ongoing), Era or Custom Year Range (New / Classic), Exact Seasons Count (1 Season mini-series up to custom Min–Max), and Min IMDb Rating — always sorted from highest rating to lowest. Adapts automatically for Movies.
 * @version 1.0.0
 * @author iiMBdr
 * @default false
 * @changelog Initial release of Discover Smart Filters with Status (Ended/Ongoing), Era/Year Range, Seasons Range (with cached Cinemeta meta lookup), Min Rating, and automatic Highest-to-Lowest IMDb sorting.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/DiscoverSmartFilters.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioDiscoverSmartFiltersCleanup === "function") {
        try {
            window.__imberioDiscoverSmartFiltersCleanup();
        } catch {}
    }

    const STYLE_ID = "imberio-dsf-css";
    const BAR_ATTR = "data-imberio-dsf-bar";
    const GRID_ATTR = "data-imberio-dsf-grid";
    const HIDDEN_ORIG_ATTR = "data-imberio-dsf-orig-hidden";
    const META_CACHE_KEY = "imberio_dsf_meta_cache_v1";
    const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
    const CURRENT_YEAR = new Date().getFullYear();

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let activeSearchSeq = 0;

    // Session catalog cache (key -> { ts, metas })
    const catalogCache = new Map();
    // Persistent series meta cache (ttId -> { ts, seasons, status, rating, startYear, endYear })
    let metaCache = loadMetaCache();

    // Active filter state
    const filters = {
        status: "all", // "all" | "ended" | "ongoing"
        era: "all", // "all" | "new" | "recent" | "mid" | "classic" | "custom"
        yearFrom: "",
        yearTo: "",
        seasons: "any", // "any" | "1" | "1-2" | "2-3" | "4+" | "custom"
        seasonsMin: "",
        seasonsMax: "",
        minRating: 0, // 0 | 7 | 7.5 | 8 | 8.5
        sort: "rating", // "rating" | "newest"
    };

    let openPopover = null; // "status" | "era" | "seasons" | "rating" | null
    let lastContextKey = "";
    let lastRenderedResults = [];
    let progressText = "";

    // =========================================================================
    // PERSISTENT META CACHE (SEASONS + EXACT STATUS)
    // =========================================================================
    function loadMetaCache() {
        try {
            const raw = localStorage.getItem(META_CACHE_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }

    let metaCacheSaveTimer = null;
    function scheduleSaveMetaCache() {
        if (metaCacheSaveTimer) return;
        metaCacheSaveTimer = setTimeout(() => {
            metaCacheSaveTimer = null;
            try {
                // Keep cache bounded to 1200 most recent entries
                const entries = Object.entries(metaCache);
                if (entries.length > 1200) {
                    entries.sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
                    metaCache = Object.fromEntries(entries.slice(0, 1200));
                }
                localStorage.setItem(META_CACHE_KEY, JSON.stringify(metaCache));
            } catch {}
        }, 500);
    }

    function getCachedMeta(id) {
        const entry = metaCache[id];
        if (!entry || !entry.ts) return null;
        const ttl = entry.status === "ended" ? 7 * 24 * 3600 * 1000 : 24 * 3600 * 1000;
        if (Date.now() - entry.ts > ttl) return null;
        return entry;
    }

    // =========================================================================
    // ROUTE & FILTER HELPERS
    // =========================================================================
    function isDiscoverRoute() {
        const h = (location.hash || "").split("?")[0].toLowerCase();
        return h === "#/discover" || h.startsWith("#/discover/");
    }

    function parseDiscoverContext() {
        const rawHash = location.hash || "";
        const [pathPart, queryPart] = rawHash.split("?");
        const parts = pathPart.replace(/^#\/discover\/?/i, "").split("/").filter(Boolean);
        let type = "series";
        let catalogId = "";
        let genre = "";

        if (parts.length >= 2) {
            const maybeType = decodeURIComponent(parts[1] || "").toLowerCase();
            if (maybeType === "movie" || maybeType === "series") type = maybeType;
        }
        if (parts.length >= 3) {
            catalogId = decodeURIComponent(parts[2] || "");
        }
        if (queryPart) {
            const params = new URLSearchParams(queryPart);
            const g = params.get("genre") || "";
            // Ignore pure year values (e.g. "2026" from New catalog) as a genre filter
            if (g && !/^\d{4}$/.test(g.trim())) {
                genre = g.trim();
            }
        }
        return { type, catalogId, genre };
    }

    function hasActiveFilters(type) {
        if (filters.era !== "all") return true;
        if (filters.minRating > 0) return true;
        if (type === "series") {
            if (filters.status !== "all") return true;
            if (filters.seasons !== "any") return true;
        }
        return false;
    }

    function resetFilters() {
        filters.status = "all";
        filters.era = "all";
        filters.yearFrom = "";
        filters.yearTo = "";
        filters.seasons = "any";
        filters.seasonsMin = "";
        filters.seasonsMax = "";
        filters.minRating = 0;
        filters.sort = "rating";
        openPopover = null;
    }

    function parseYears(releaseInfo) {
        const str = String(releaseInfo || "").trim();
        const matches = str.match(/\d{4}/g);
        if (!matches || !matches.length) return { startYear: 0, endYear: 0, hasTrailingDash: false };
        const startYear = Number(matches[0]) || 0;
        const endYear = matches.length > 1 ? Number(matches[1]) || 0 : 0;
        const hasTrailingDash = /[–-]\s*$/.test(str);
        return { startYear, endYear, hasTrailingDash };
    }

    function resolveItemStatus(item, cached) {
        if (cached && cached.status && cached.status !== "unknown") return cached.status;
        const raw = String(item.status || "").trim().toLowerCase();
        if (raw === "ended" || raw === "canceled" || raw === "cancelled") return "ended";
        if (raw === "continuing" || raw === "returning series" || raw === "in production") return "ongoing";
        const { startYear, endYear, hasTrailingDash } = parseYears(item.releaseInfo || item.year);
        if (hasTrailingDash) return "ongoing";
        if (endYear > 0) return "ended";
        if (startYear > 0 && startYear < CURRENT_YEAR) return "ended";
        return "unknown";
    }

    function getEffectiveYearRange() {
        if (filters.era === "new") return [CURRENT_YEAR - 2, CURRENT_YEAR + 1];
        if (filters.era === "recent") return [2020, CURRENT_YEAR + 1];
        if (filters.era === "mid") return [2015, 2019];
        if (filters.era === "classic") return [1900, 2014];
        if (filters.era === "custom") {
            const from = Number(filters.yearFrom) || 1900;
            const to = Number(filters.yearTo) || CURRENT_YEAR + 1;
            return [Math.min(from, to), Math.max(from, to)];
        }
        return null;
    }

    function getEffectiveSeasonRange() {
        if (filters.seasons === "1") return [1, 1];
        if (filters.seasons === "1-2") return [1, 2];
        if (filters.seasons === "2-3") return [2, 3];
        if (filters.seasons === "4+") return [4, 999];
        if (filters.seasons === "custom") {
            const min = Math.max(1, Number(filters.seasonsMin) || 1);
            const max = Number(filters.seasonsMax) || 999;
            return [Math.min(min, max), Math.max(min, max)];
        }
        return null;
    }

    function parseRating(val) {
        const n = parseFloat(String(val || "").replace(",", "."));
        return Number.isFinite(n) ? n : 0;
    }

    // =========================================================================
    // CINEMETA FETCH & PARALLEL SEASON RESOLVER
    // =========================================================================
    async function fetchCatalogUrl(url) {
        const hit = catalogCache.get(url);
        if (hit && Date.now() - hit.ts < 15 * 60 * 1000) return hit.metas;
        try {
            const res = await fetch(url);
            if (!res.ok) return [];
            const data = await res.json();
            const metas = Array.isArray(data?.metas) ? data.metas : [];
            catalogCache.set(url, { ts: Date.now(), metas });
            return metas;
        } catch {
            return [];
        }
    }

    async function fetchCandidatePool(type, genre) {
        const urls = [];
        const gEnc = genre ? `genre=${encodeURIComponent(genre)}` : "";

        // 1. Highest rated (imdbRating) + Popular (top)
        const baseCatalogs = ["imdbRating", "top"];
        for (const catId of baseCatalogs) {
            for (const skip of [0, 50, 100, 150]) {
                const extras = [];
                if (gEnc) extras.push(gEnc);
                if (skip > 0) extras.push(`skip=${skip}`);
                const extraPath = extras.length ? `/${extras.join("&")}` : "";
                urls.push(`${CINEMETA_BASE}/catalog/${type}/${catId}${extraPath}.json`);
            }
        }

        // 2. Also pull recent year catalogs when looking for New / Recent / Custom recent years
        const yrRange = getEffectiveYearRange();
        if (!genre && (!yrRange || yrRange[1] >= CURRENT_YEAR - 3)) {
            const yearsToPull = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2];
            for (const y of yearsToPull) {
                if (!yrRange || (y >= yrRange[0] && y <= yrRange[1])) {
                    urls.push(`${CINEMETA_BASE}/catalog/${type}/year/genre=${y}.json`);
                    urls.push(`${CINEMETA_BASE}/catalog/${type}/year/genre=${y}&skip=50.json`);
                }
            }
        }

        const batches = await Promise.all(urls.map(fetchCatalogUrl));
        const byId = new Map();
        for (const list of batches) {
            for (const item of list) {
                if (!item || !item.id || byId.has(item.id)) continue;
                byId.set(item.id, item);
            }
        }
        return Array.from(byId.values());
    }

    async function fetchSeriesMetaInfo(id) {
        const cached = getCachedMeta(id);
        if (cached) return cached;
        try {
            const res = await fetch(`${CINEMETA_BASE}/meta/series/${encodeURIComponent(id)}.json`);
            if (!res.ok) return null;
            const data = await res.json();
            const m = data?.meta;
            if (!m) return null;

            const videos = Array.isArray(m.videos) ? m.videos : [];
            const seasonSet = new Set();
            for (const v of videos) {
                const s = Number(v?.season);
                if (Number.isFinite(s) && s > 0) seasonSet.add(s);
            }
            const rawStatus = String(m.status || "").trim().toLowerCase();
            const { startYear, endYear, hasTrailingDash } = parseYears(m.releaseInfo || m.year);
            let status = "unknown";
            if (rawStatus === "ended" || rawStatus === "canceled" || rawStatus === "cancelled") status = "ended";
            else if (rawStatus === "continuing" || rawStatus === "returning series") status = "ongoing";
            else if (hasTrailingDash) status = "ongoing";
            else if (endYear > 0) status = "ended";

            const entry = {
                ts: Date.now(),
                seasons: seasonSet.size || (videos.length > 0 ? 1 : 0),
                status,
                rating: parseRating(m.imdbRating),
                startYear,
                endYear,
            };
            metaCache[id] = entry;
            scheduleSaveMetaCache();
            return entry;
        } catch {
            return null;
        }
    }

    function matchesQuickFilters(item, type, genre) {
        const cached = type === "series" ? getCachedMeta(item.id) : null;
        const rating = Math.max(parseRating(item.imdbRating), cached?.rating || 0);
        if (filters.minRating > 0 && rating < filters.minRating) return false;

        // Genre match (if native Genre pill is set)
        if (genre) {
            const genres = Array.isArray(item.genres) ? item.genres.map((g) => String(g).toLowerCase()) : [];
            if (genres.length && !genres.includes(genre.toLowerCase())) return false;
        }

        // Era / Year range match
        const yrRange = getEffectiveYearRange();
        if (yrRange) {
            const { startYear } = parseYears(item.releaseInfo || item.year);
            const yr = startYear || cached?.startYear || 0;
            if (!yr || yr < yrRange[0] || yr > yrRange[1]) return false;
        }

        // Series status match
        if (type === "series" && filters.status !== "all") {
            const st = resolveItemStatus(item, cached);
            if (st !== filters.status) return false;
        }

        return true;
    }

    function sortItems(items) {
        return items.sort((a, b) => {
            if (filters.sort === "newest") {
                const ya = parseYears(a.releaseInfo || a.year).startYear;
                const yb = parseYears(b.releaseInfo || b.year).startYear;
                if (yb !== ya) return yb - ya;
            }
            const ra = Math.max(parseRating(a.imdbRating), a.__meta?.rating || 0);
            const rb = Math.max(parseRating(b.imdbRating), b.__meta?.rating || 0);
            if (rb !== ra) return rb - ra;
            const ya = parseYears(a.releaseInfo || a.year).startYear;
            const yb = parseYears(b.releaseInfo || b.year).startYear;
            return yb - ya;
        });
    }

    async function runSmartQuery(root) {
        const ctx = parseDiscoverContext();
        const active = hasActiveFilters(ctx.type);
        const origGrid = findNativeGrid(root);

        if (!active) {
            restoreNativeGrid(root, origGrid);
            return;
        }

        const seq = ++activeSearchSeq;
        progressText = "Loading top rated titles...";
        lastRenderedResults = [];
        renderSmartGrid(root, origGrid, ctx, [], true);

        const pool = await fetchCandidatePool(ctx.type, ctx.genre);
        if (!alive || seq !== activeSearchSeq) return;

        // First-pass quick filter & Highest-to-Lowest Rating sort
        const quickMatches = pool
            .filter((item) => matchesQuickFilters(item, ctx.type, ctx.genre))
            .map((item) => ({
                ...item,
                __meta: ctx.type === "series" ? getCachedMeta(item.id) : null,
            }));

        sortItems(quickMatches);

        const seasonRange = ctx.type === "series" ? getEffectiveSeasonRange() : null;
        if (!seasonRange) {
            progressText = "";
            lastRenderedResults = quickMatches;
            renderSmartGrid(root, origGrid, ctx, quickMatches, false);
            return;
        }

        // Seasons filter is active: check top 120 highest-rated candidates with 6 concurrent workers
        const [minS, maxS] = seasonRange;
        const candidates = quickMatches.slice(0, 120);
        const matched = [];
        let checked = 0;
        let nextIdx = 0;
        let lastPaint = 0;

        const paintProgress = (force = false) => {
            const now = Date.now();
            if (!force && now - lastPaint < 160) return;
            lastPaint = now;
            sortItems(matched);
            progressText = checked < candidates.length ? `Checking seasons ${checked}/${candidates.length}...` : "";
            lastRenderedResults = [...matched];
            renderSmartGrid(root, origGrid, ctx, lastRenderedResults, checked < candidates.length);
        };

        async function worker() {
            while (nextIdx < candidates.length && alive && seq === activeSearchSeq) {
                const idx = nextIdx++;
                const item = candidates[idx];
                const meta = await fetchSeriesMetaInfo(item.id);
                checked++;
                if (meta && meta.seasons >= minS && meta.seasons <= maxS) {
                    // Re-verify status against exact meta status if status filter is active
                    if (filters.status === "all" || meta.status === filters.status || meta.status === "unknown") {
                        matched.push({ ...item, __meta: meta });
                    }
                }
                paintProgress(false);
            }
        }

        const workers = Array.from({ length: Math.min(6, candidates.length || 1) }, () => worker());
        await Promise.all(workers);

        if (!alive || seq !== activeSearchSeq) return;
        progressText = "";
        paintProgress(true);
    }

    // =========================================================================
    // DOM & STYLING (STREMIO 5.1 HASH-SAFE, THEME-AWARE)
    // =========================================================================
    function escapeHtml(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function injectStyles() {
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement("style");
            style.id = STYLE_ID;
            (document.head || document.documentElement).appendChild(style);
        }
        style.textContent = `
            [${HIDDEN_ORIG_ATTR}="1"] {
                display: none !important;
            }
            .imberio-dsf-bar {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                flex-wrap: wrap;
                position: relative;
                margin-left: 6px;
                z-index: 40;
            }
            .imberio-dsf-pill-wrap {
                position: relative;
                display: inline-flex;
            }
            .imberio-dsf-pill {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                height: 40px;
                padding: 0 15px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.08);
                background: var(--surface-background-color, rgba(255, 255, 255, 0.06));
                color: var(--foreground-color-primary, #f5f6fa);
                font-size: 13.5px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                white-space: nowrap;
                outline: none;
                transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;
            }
            .imberio-dsf-pill:hover {
                background: color-mix(in oklab, var(--surface-background-color, rgba(255, 255, 255, 0.1)) 80%, #ffffff 10%);
                border-color: rgba(255, 255, 255, 0.18);
            }
            .imberio-dsf-pill.active {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 24%, rgba(255, 255, 255, 0.06));
                border-color: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 62%, transparent);
                color: #ffffff;
            }
            .imberio-dsf-pill svg {
                width: 12px;
                height: 12px;
                opacity: 0.7;
                flex: none;
            }
            .imberio-dsf-clear {
                height: 36px;
                padding: 0 13px;
                border-radius: 999px;
                border: 1px solid color-mix(in oklab, var(--danger-color, #ef4444) 40%, transparent);
                background: color-mix(in oklab, var(--danger-color, #ef4444) 14%, transparent);
                color: #fca5a5;
                font-size: 12.5px;
                font-weight: 650;
                font-family: inherit;
                cursor: pointer;
                transition: background-color 140ms ease;
            }
            .imberio-dsf-clear:hover {
                background: color-mix(in oklab, var(--danger-color, #ef4444) 26%, transparent);
            }

            /* Dropdown Popover */
            .imberio-dsf-pop {
                position: absolute;
                top: calc(100% + 8px);
                left: 0;
                min-width: 230px;
                padding: 8px;
                border-radius: 16px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: color-mix(in oklab, var(--modal-background-color, #141521) 96%, #000000);
                box-shadow: 0 8px 28px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                backdrop-filter: blur(16px);
                z-index: 9999;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .imberio-dsf-opt {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                width: 100%;
                padding: 9px 12px;
                border-radius: 10px;
                border: 0;
                background: transparent;
                color: var(--foreground-color-primary, #f5f6fa);
                font-size: 13px;
                font-weight: 600;
                font-family: inherit;
                text-align: left;
                cursor: pointer;
                transition: background-color 120ms ease;
            }
            .imberio-dsf-opt:hover { background: rgba(255, 255, 255, 0.08); }
            .imberio-dsf-opt.selected {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 26%, transparent);
                color: #ffffff;
            }
            .imberio-dsf-opt small {
                font-size: 11px;
                font-weight: 500;
                opacity: 0.6;
            }
            .imberio-dsf-divider {
                height: 1px;
                background: rgba(255, 255, 255, 0.08);
                margin: 4px 2px;
            }
            .imberio-dsf-custom {
                display: flex;
                flex-direction: column;
                gap: 6px;
                padding: 6px 4px 2px;
            }
            .imberio-dsf-custom-label {
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.55));
                padding: 0 4px;
            }
            .imberio-dsf-range-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .imberio-dsf-num {
                width: 78px;
                height: 32px;
                padding: 0 9px;
                border-radius: 9px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(0, 0, 0, 0.32);
                color: #ffffff;
                font-size: 12.5px;
                font-family: inherit;
                outline: none;
            }
            .imberio-dsf-num:focus {
                border-color: var(--accent-background-color, #7b5bf5);
            }
            .imberio-dsf-apply {
                height: 32px;
                padding: 0 12px;
                border-radius: 9px;
                border: 0;
                background: var(--accent-background-color, #7b5bf5);
                color: #ffffff;
                font-size: 12px;
                font-weight: 700;
                font-family: inherit;
                cursor: pointer;
            }

            /* Smart Results Container */
            .imberio-dsf-results {
                display: flex;
                flex-direction: column;
                gap: 14px;
                padding: 6px 24px 36px;
                overflow-y: auto;
                flex: 1 1 auto;
                min-height: 0;
            }
            .imberio-dsf-summary {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                flex-wrap: wrap;
                font-size: 13px;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.65));
            }
            .imberio-dsf-summary strong {
                color: var(--foreground-color-primary, #ffffff);
                font-weight: 700;
            }
            .imberio-dsf-grid {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
                gap: 18px 16px;
            }
            .imberio-dsf-card {
                display: flex;
                flex-direction: column;
                gap: 8px;
                text-decoration: none;
                color: inherit;
                cursor: pointer;
                outline: none;
            }
            .imberio-dsf-poster {
                position: relative;
                width: 100%;
                aspect-ratio: 2 / 3;
                border-radius: var(--border-radius, 12px);
                overflow: hidden;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.07);
                transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1), border-color 180ms ease, box-shadow 200ms ease;
            }
            .imberio-dsf-card:hover .imberio-dsf-poster {
                transform: translateY(-4px) scale(1.02);
                border-color: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 65%, transparent);
                box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55);
            }
            .imberio-dsf-poster img {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
            }
            .imberio-dsf-badge-rating {
                position: absolute;
                top: 8px;
                right: 8px;
                padding: 3px 7px;
                border-radius: 8px;
                background: rgba(10, 11, 18, 0.82);
                backdrop-filter: blur(8px);
                border: 1px solid rgba(250, 204, 21, 0.35);
                color: #fde047;
                font-size: 11.5px;
                font-weight: 750;
                line-height: 1.1;
            }
            .imberio-dsf-badge-meta {
                position: absolute;
                top: 8px;
                left: 8px;
                padding: 3px 7px;
                border-radius: 8px;
                background: rgba(10, 11, 18, 0.82);
                backdrop-filter: blur(8px);
                border: 1px solid rgba(255, 255, 255, 0.14);
                color: #f5f6fa;
                font-size: 10.5px;
                font-weight: 700;
                line-height: 1.1;
            }
            .imberio-dsf-badge-meta.ended {
                border-color: rgba(74, 222, 128, 0.4);
                color: #86efac;
            }
            .imberio-dsf-card-title {
                font-size: 13.5px;
                font-weight: 650;
                line-height: 1.3;
                color: var(--foreground-color-primary, #f5f6fa);
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
            }
            .imberio-dsf-card-sub {
                font-size: 11.5px;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.55));
            }
            .imberio-dsf-empty {
                padding: 48px 20px;
                text-align: center;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.6));
                font-size: 14px;
            }
        `;
    }

    function findActiveDiscoverRoot() {
        const routes = document.querySelectorAll(".route-container");
        return routes.length ? routes[routes.length - 1] : document;
    }

    function findNativeGrid(root) {
        return (
            root.querySelector('[class*="catalog-container-"] [class*="meta-items-container-"]') ||
            root.querySelector('[class*="discover-content-"] [class*="meta-items-container-"]')
        );
    }

    function restoreNativeGrid(root, origGrid) {
        root.querySelectorAll(`[${GRID_ATTR}]`).forEach((el) => el.remove());
        if (origGrid) origGrid.removeAttribute(HIDDEN_ORIG_ATTR);
        root.querySelectorAll(`[${HIDDEN_ORIG_ATTR}]`).forEach((el) => el.removeAttribute(HIDDEN_ORIG_ATTR));
    }

    function renderSmartGrid(root, origGrid, ctx, items, isLoading) {
        const catalogContainer =
            root.querySelector('[class*="catalog-container-"]') ||
            origGrid?.parentElement;
        if (!catalogContainer) return;

        if (origGrid) origGrid.setAttribute(HIDDEN_ORIG_ATTR, "1");

        let wrap = catalogContainer.querySelector(`[${GRID_ATTR}]`);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "imberio-dsf-results";
            wrap.setAttribute(GRID_ATTR, "1");
            catalogContainer.appendChild(wrap);
        }

        const activeTags = [];
        if (ctx.type === "series" && filters.status !== "all") {
            activeTags.push(filters.status === "ended" ? "Ended" : "Ongoing");
        }
        if (filters.era !== "all") activeTags.push(getEraLabel());
        if (ctx.type === "series" && filters.seasons !== "any") activeTags.push(getSeasonsLabel());
        if (filters.minRating > 0) activeTags.push(`IMDb ${filters.minRating}+`);
        if (ctx.genre) activeTags.push(ctx.genre);
        activeTags.push(filters.sort === "rating" ? "Highest Rated ↓" : "Newest ↓");

        const cardsHtml = items.length
            ? items
                  .map((item) => {
                      const rating = Math.max(parseRating(item.imdbRating), item.__meta?.rating || 0);
                      const status = ctx.type === "series" ? resolveItemStatus(item, item.__meta) : "";
                      const seasons = item.__meta?.seasons || 0;
                      const metaBadge =
                          ctx.type === "series"
                              ? [
                                    status === "ended" ? "Ended" : status === "ongoing" ? "Ongoing" : "",
                                    seasons > 0 ? `${seasons}S` : "",
                                ]
                                    .filter(Boolean)
                                    .join(" · ")
                              : "";
                      const poster =
                          item.poster || `https://images.metahub.space/poster/medium/${encodeURIComponent(item.id)}/img`;
                      const yearText = String(item.releaseInfo || item.year || "").trim();
                      const href = `#/detail/${encodeURIComponent(ctx.type)}/${encodeURIComponent(item.id)}`;

                      return `
                        <a class="imberio-dsf-card" href="${escapeHtml(href)}">
                            <div class="imberio-dsf-poster">
                                <img src="${escapeHtml(poster)}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.style.opacity='0.15'">
                                ${metaBadge ? `<span class="imberio-dsf-badge-meta ${status === "ended" ? "ended" : ""}">${escapeHtml(metaBadge)}</span>` : ""}
                                ${rating > 0 ? `<span class="imberio-dsf-badge-rating">★ ${rating.toFixed(1)}</span>` : ""}
                            </div>
                            <div class="imberio-dsf-card-title">${escapeHtml(item.name)}</div>
                            ${yearText ? `<div class="imberio-dsf-card-sub">${escapeHtml(yearText)}</div>` : ""}
                        </a>
                    `;
                  })
                  .join("")
            : `<div class="imberio-dsf-empty">${isLoading ? escapeHtml(progressText || "Searching Cinemeta...") : "No titles match these exact filters. Try widening the year or seasons range."}</div>`;

        wrap.innerHTML = `
            <div class="imberio-dsf-summary">
                <span><strong>${items.length}</strong> ${ctx.type === "series" ? "series" : "movies"} · ${escapeHtml(activeTags.join(" · "))}</span>
                ${progressText ? `<span>${escapeHtml(progressText)}</span>` : ""}
            </div>
            ${items.length ? `<div class="imberio-dsf-grid">${cardsHtml}</div>` : cardsHtml}
        `;
    }

    // =========================================================================
    // FILTER PILLS BAR UI
    // =========================================================================
    const CHEV_DOWN = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>`;

    function getStatusLabel() {
        if (filters.status === "ended") return "Ended";
        if (filters.status === "ongoing") return "Ongoing";
        return "Status";
    }

    function getEraLabel() {
        if (filters.era === "new") return `New (${CURRENT_YEAR - 2}–${CURRENT_YEAR})`;
        if (filters.era === "recent") return "2020–Now";
        if (filters.era === "mid") return "2015–2019";
        if (filters.era === "classic") return "Classic (<2015)";
        if (filters.era === "custom") return `${filters.yearFrom || "..."}–${filters.yearTo || "..."}`;
        return "Year";
    }

    function getSeasonsLabel() {
        if (filters.seasons === "1") return "1 Season";
        if (filters.seasons === "1-2") return "1–2 Seasons";
        if (filters.seasons === "2-3") return "2–3 Seasons";
        if (filters.seasons === "4+") return "4+ Seasons";
        if (filters.seasons === "custom") return `${filters.seasonsMin || "1"}–${filters.seasonsMax || "+"} Seasons`;
        return "Seasons";
    }

    function getRatingLabel() {
        const base = filters.minRating > 0 ? `★ ${filters.minRating}+` : "Top Rated";
        return filters.sort === "newest" ? `${base} · Newest` : `${base} ↓`;
    }

    function buildPopoverHtml(which) {
        if (which === "status") {
            return `
                <div class="imberio-dsf-pop" data-pop="status">
                    <button type="button" class="imberio-dsf-opt ${filters.status === "all" ? "selected" : ""}" data-set="status:all">All Statuses</button>
                    <button type="button" class="imberio-dsf-opt ${filters.status === "ended" ? "selected" : ""}" data-set="status:ended">Ended / Finished <small>Complete</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.status === "ongoing" ? "selected" : ""}" data-set="status:ongoing">Ongoing <small>Airing</small></button>
                </div>
            `;
        }
        if (which === "era") {
            return `
                <div class="imberio-dsf-pop" data-pop="era">
                    <button type="button" class="imberio-dsf-opt ${filters.era === "all" ? "selected" : ""}" data-set="era:all">All Years</button>
                    <button type="button" class="imberio-dsf-opt ${filters.era === "new" ? "selected" : ""}" data-set="era:new">New <small>${CURRENT_YEAR - 2}–${CURRENT_YEAR}</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.era === "recent" ? "selected" : ""}" data-set="era:recent">Recent <small>2020–${CURRENT_YEAR}</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.era === "mid" ? "selected" : ""}" data-set="era:mid">2015–2019</button>
                    <button type="button" class="imberio-dsf-opt ${filters.era === "classic" ? "selected" : ""}" data-set="era:classic">Classic <small>Before 2015</small></button>
                    <div class="imberio-dsf-divider"></div>
                    <div class="imberio-dsf-custom">
                        <span class="imberio-dsf-custom-label">Custom Year Range</span>
                        <div class="imberio-dsf-range-row">
                            <input type="number" class="imberio-dsf-num" id="dsf-yr-from" placeholder="From" min="1950" max="${CURRENT_YEAR + 1}" value="${escapeHtml(filters.yearFrom)}">
                            <span>–</span>
                            <input type="number" class="imberio-dsf-num" id="dsf-yr-to" placeholder="To" min="1950" max="${CURRENT_YEAR + 1}" value="${escapeHtml(filters.yearTo)}">
                            <button type="button" class="imberio-dsf-apply" data-apply-custom="era">Go</button>
                        </div>
                    </div>
                </div>
            `;
        }
        if (which === "seasons") {
            return `
                <div class="imberio-dsf-pop" data-pop="seasons">
                    <button type="button" class="imberio-dsf-opt ${filters.seasons === "any" ? "selected" : ""}" data-set="seasons:any">Any Seasons</button>
                    <button type="button" class="imberio-dsf-opt ${filters.seasons === "1" ? "selected" : ""}" data-set="seasons:1">1 Season <small>Mini-Series</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.seasons === "1-2" ? "selected" : ""}" data-set="seasons:1-2">1–2 Seasons <small>Short</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.seasons === "2-3" ? "selected" : ""}" data-set="seasons:2-3">2–3 Seasons</button>
                    <button type="button" class="imberio-dsf-opt ${filters.seasons === "4+" ? "selected" : ""}" data-set="seasons:4+">4+ Seasons <small>Long</small></button>
                    <div class="imberio-dsf-divider"></div>
                    <div class="imberio-dsf-custom">
                        <span class="imberio-dsf-custom-label">Custom Seasons</span>
                        <div class="imberio-dsf-range-row">
                            <input type="number" class="imberio-dsf-num" id="dsf-s-min" placeholder="Min" min="1" max="50" value="${escapeHtml(filters.seasonsMin)}">
                            <span>–</span>
                            <input type="number" class="imberio-dsf-num" id="dsf-s-max" placeholder="Max" min="1" max="50" value="${escapeHtml(filters.seasonsMax)}">
                            <button type="button" class="imberio-dsf-apply" data-apply-custom="seasons">Go</button>
                        </div>
                    </div>
                </div>
            `;
        }
        if (which === "rating") {
            return `
                <div class="imberio-dsf-pop" data-pop="rating">
                    <span class="imberio-dsf-custom-label" style="padding:4px 8px;">Minimum IMDb Rating</span>
                    <button type="button" class="imberio-dsf-opt ${filters.minRating === 0 ? "selected" : ""}" data-set="rating:0">Any Rating <small>Sorted High → Low</small></button>
                    <button type="button" class="imberio-dsf-opt ${filters.minRating === 7 ? "selected" : ""}" data-set="rating:7">★ 7.0+</button>
                    <button type="button" class="imberio-dsf-opt ${filters.minRating === 7.5 ? "selected" : ""}" data-set="rating:7.5">★ 7.5+</button>
                    <button type="button" class="imberio-dsf-opt ${filters.minRating === 8 ? "selected" : ""}" data-set="rating:8">★ 8.0+</button>
                    <button type="button" class="imberio-dsf-opt ${filters.minRating === 8.5 ? "selected" : ""}" data-set="rating:8.5">★ 8.5+</button>
                    <div class="imberio-dsf-divider"></div>
                    <span class="imberio-dsf-custom-label" style="padding:4px 8px;">Sort Order</span>
                    <button type="button" class="imberio-dsf-opt ${filters.sort === "rating" ? "selected" : ""}" data-set="sort:rating">Highest Rated First ↓</button>
                    <button type="button" class="imberio-dsf-opt ${filters.sort === "newest" ? "selected" : ""}" data-set="sort:newest">Newest First ↓</button>
                </div>
            `;
        }
        return "";
    }

    function renderFilterBar(bar, ctx) {
        const isSeries = ctx.type === "series";
        const active = hasActiveFilters(ctx.type);

        bar.innerHTML = `
            ${
                isSeries
                    ? `
                <div class="imberio-dsf-pill-wrap">
                    <button type="button" class="imberio-dsf-pill ${filters.status !== "all" ? "active" : ""}" data-open-pop="status">
                        <span>${escapeHtml(getStatusLabel())}</span>${CHEV_DOWN}
                    </button>
                    ${openPopover === "status" ? buildPopoverHtml("status") : ""}
                </div>
            `
                    : ""
            }
            <div class="imberio-dsf-pill-wrap">
                <button type="button" class="imberio-dsf-pill ${filters.era !== "all" ? "active" : ""}" data-open-pop="era">
                    <span>${escapeHtml(getEraLabel())}</span>${CHEV_DOWN}
                </button>
                ${openPopover === "era" ? buildPopoverHtml("era") : ""}
            </div>
            ${
                isSeries
                    ? `
                <div class="imberio-dsf-pill-wrap">
                    <button type="button" class="imberio-dsf-pill ${filters.seasons !== "any" ? "active" : ""}" data-open-pop="seasons">
                        <span>${escapeHtml(getSeasonsLabel())}</span>${CHEV_DOWN}
                    </button>
                    ${openPopover === "seasons" ? buildPopoverHtml("seasons") : ""}
                </div>
            `
                    : ""
            }
            <div class="imberio-dsf-pill-wrap">
                <button type="button" class="imberio-dsf-pill ${filters.minRating > 0 ? "active" : ""}" data-open-pop="rating">
                    <span>${escapeHtml(getRatingLabel())}</span>${CHEV_DOWN}
                </button>
                ${openPopover === "rating" ? buildPopoverHtml("rating") : ""}
            </div>
            ${active ? `<button type="button" class="imberio-dsf-clear" data-clear-filters>Clear</button>` : ""}
        `;
    }

    function onBarClick(e) {
        const btn = e.target.closest("button");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();

        const root = findActiveDiscoverRoot();
        const bar = root?.querySelector(`[${BAR_ATTR}]`);
        const ctx = parseDiscoverContext();

        const popKey = btn.getAttribute("data-open-pop");
        if (popKey) {
            openPopover = openPopover === popKey ? null : popKey;
            if (bar) renderFilterBar(bar, ctx);
            return;
        }

        if (btn.hasAttribute("data-clear-filters")) {
            resetFilters();
            if (bar) renderFilterBar(bar, ctx);
            void runSmartQuery(root);
            return;
        }

        const setVal = btn.getAttribute("data-set");
        if (setVal) {
            const [key, val] = setVal.split(":");
            if (key === "status") filters.status = val;
            else if (key === "era") filters.era = val;
            else if (key === "seasons") filters.seasons = val;
            else if (key === "rating") filters.minRating = Number(val) || 0;
            else if (key === "sort") filters.sort = val;
            openPopover = null;
            if (bar) renderFilterBar(bar, ctx);
            void runSmartQuery(root);
            return;
        }

        const customKind = btn.getAttribute("data-apply-custom");
        if (customKind === "era") {
            const fromEl = bar?.querySelector("#dsf-yr-from");
            const toEl = bar?.querySelector("#dsf-yr-to");
            filters.yearFrom = (fromEl?.value || "").trim();
            filters.yearTo = (toEl?.value || "").trim();
            filters.era = filters.yearFrom || filters.yearTo ? "custom" : "all";
            openPopover = null;
            if (bar) renderFilterBar(bar, ctx);
            void runSmartQuery(root);
            return;
        }
        if (customKind === "seasons") {
            const minEl = bar?.querySelector("#dsf-s-min");
            const maxEl = bar?.querySelector("#dsf-s-max");
            filters.seasonsMin = (minEl?.value || "").trim();
            filters.seasonsMax = (maxEl?.value || "").trim();
            filters.seasons = filters.seasonsMin || filters.seasonsMax ? "custom" : "any";
            openPopover = null;
            if (bar) renderFilterBar(bar, ctx);
            void runSmartQuery(root);
        }
    }

    function syncDiscoverUI() {
        if (!alive) return;
        injectStyles();
        if (!isDiscoverRoute()) return;

        const root = findActiveDiscoverRoot();
        if (!root) return;

        const inputsRow =
            root.querySelector('[class*="selectable-inputs-container-"] [class*="selectable-inputs-"]') ||
            root.querySelector('[class*="selectable-inputs-container-"]');
        if (!inputsRow) return;

        const ctx = parseDiscoverContext();
        let bar = inputsRow.querySelector(`[${BAR_ATTR}]`);
        if (!bar) {
            bar = document.createElement("div");
            bar.className = "imberio-dsf-bar";
            bar.setAttribute(BAR_ATTR, "1");
            bar.addEventListener("click", onBarClick);
            inputsRow.appendChild(bar);
            renderFilterBar(bar, ctx);
        }

        const ctxKey = `${ctx.type}|${ctx.genre}`;
        if (ctxKey !== lastContextKey) {
            lastContextKey = ctxKey;
            openPopover = null;
            renderFilterBar(bar, ctx);
            if (hasActiveFilters(ctx.type)) {
                void runSmartQuery(root);
            } else {
                restoreNativeGrid(root, findNativeGrid(root));
            }
        }
    }

    function scheduleSync(delay = 80) {
        if (!alive) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            syncTimer = null;
            syncDiscoverUI();
        }, delay);
    }

    function onDocClick(e) {
        if (!openPopover) return;
        if (e.target instanceof Element && e.target.closest(`[${BAR_ATTR}]`)) return;
        openPopover = null;
        const root = findActiveDiscoverRoot();
        const bar = root?.querySelector(`[${BAR_ATTR}]`);
        if (bar) renderFilterBar(bar, parseDiscoverContext());
    }

    function onDocKeyDown(e) {
        if (e.key === "Escape" && openPopover) {
            openPopover = null;
            const root = findActiveDiscoverRoot();
            const bar = root?.querySelector(`[${BAR_ATTR}]`);
            if (bar) renderFilterBar(bar, parseDiscoverContext());
        }
    }

    function onRouteChange() {
        openPopover = null;
        if (isDiscoverRoute()) {
            scheduleSync(60);
            setTimeout(() => scheduleSync(60), 260);
        }
    }

    window.__imberioDiscoverSmartFiltersCleanup = function () {
        alive = false;
        activeSearchSeq++;
        if (syncTimer) {
            clearTimeout(syncTimer);
            syncTimer = null;
        }
        if (metaCacheSaveTimer) {
            clearTimeout(metaCacheSaveTimer);
            metaCacheSaveTimer = null;
        }
        if (observer) {
            try {
                observer.disconnect();
            } catch {}
            observer = null;
        }
        window.removeEventListener("hashchange", onRouteChange);
        document.removeEventListener("click", onDocClick, true);
        document.removeEventListener("keydown", onDocKeyDown, true);
        document.getElementById(STYLE_ID)?.remove();
        document.querySelectorAll(`[${BAR_ATTR}]`).forEach((el) => el.remove());
        document.querySelectorAll(`[${GRID_ATTR}]`).forEach((el) => el.remove());
        document.querySelectorAll(`[${HIDDEN_ORIG_ATTR}]`).forEach((el) => el.removeAttribute(HIDDEN_ORIG_ATTR));
    };

    function boot() {
        injectStyles();
        window.addEventListener("hashchange", onRouteChange);
        document.addEventListener("click", onDocClick, true);
        document.addEventListener("keydown", onDocKeyDown, true);
        observer = new MutationObserver(() => {
            if (isDiscoverRoute()) scheduleSync(90);
        });
        if (document.body) {
            observer.observe(document.body, { childList: true, subtree: true });
        }
        onRouteChange();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

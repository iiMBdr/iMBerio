/**
 * @name Discover Smart Filters
 * @description Adds native Stremio-styled Status (Ended / Ongoing) and Seasons (1, 2, 3, 4+, or Min–Max) filter dropdowns to Discover for Series, respecting Stremio's selected Year/Genre and automatically sorting results from highest IMDb rating to lowest.
 * @version 1.1.1
 * @author iiMBdr
 * @default false
 * @changelog Fixed poster cards squishing vertically on large result lists, fixed spacing between Status and Seasons pills right next to native Stremio pills, removed year text from poster cards, and fixed top summary bar clipping.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/DiscoverSmartFilters.plugin.js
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
    const PORTAL_ID = "imberio-dsf-portal";
    const GRID_ATTR = "data-imberio-dsf-grid";
    const HIDDEN_ORIG_ATTR = "data-imberio-dsf-orig-hidden";
    const META_CACHE_KEY = "imberio_dsf_meta_cache_v1";
    const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
    const CURRENT_YEAR = new Date().getFullYear();

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let activeSearchSeq = 0;

    const catalogCache = new Map();
    let metaCache = loadMetaCache();

    const filters = {
        status: "all", // "all" | "ended" | "ongoing"
        seasons: "any", // "any" | "1" | "2" | "3" | "4+" | "custom"
        seasonsMin: "",
        seasonsMax: "",
    };

    let openMenuKey = null; // "status" | "seasons" | null
    let lastContextKey = "";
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
                const entries = Object.entries(metaCache);
                if (entries.length > 1400) {
                    entries.sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
                    metaCache = Object.fromEntries(entries.slice(0, 1400));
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
        let year = "";

        if (parts.length >= 2) {
            const maybeType = decodeURIComponent(parts[1] || "").toLowerCase();
            if (maybeType === "movie" || maybeType === "series") type = maybeType;
        }
        if (parts.length >= 3) {
            catalogId = decodeURIComponent(parts[2] || "");
        }
        if (queryPart) {
            const params = new URLSearchParams(queryPart);
            const g = (params.get("genre") || "").trim();
            if (g) {
                if (/^\d{4}$/.test(g)) year = g;
                else genre = g;
            }
        }
        return { type, catalogId, genre, year };
    }

    function hasActiveFilters(type) {
        if (type !== "series") return false;
        return filters.status !== "all" || filters.seasons !== "any";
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

    function getEffectiveSeasonRange() {
        if (filters.seasons === "1") return [1, 1];
        if (filters.seasons === "2") return [2, 2];
        if (filters.seasons === "3") return [3, 3];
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

    async function fetchCandidatePool(ctx) {
        const urls = [];

        if (ctx.year) {
            // Pull multiple pages from Stremio's selected Year catalog
            for (const skip of [0, 50, 100, 150, 200]) {
                const extra = skip > 0 ? `genre=${ctx.year}&skip=${skip}` : `genre=${ctx.year}`;
                urls.push(`${CINEMETA_BASE}/catalog/series/year/${extra}.json`);
            }
            // Also cross-pull top/imdbRating so top-rated shows of that year are never missed
            urls.push(`${CINEMETA_BASE}/catalog/series/imdbRating.json`);
            urls.push(`${CINEMETA_BASE}/catalog/series/top.json`);
        } else {
            const gEnc = ctx.genre ? `genre=${encodeURIComponent(ctx.genre)}` : "";
            for (const catId of ["imdbRating", "top"]) {
                for (const skip of [0, 50, 100, 150]) {
                    const extras = [];
                    if (gEnc) extras.push(gEnc);
                    if (skip > 0) extras.push(`skip=${skip}`);
                    const extraPath = extras.length ? `/${extras.join("&")}` : "";
                    urls.push(`${CINEMETA_BASE}/catalog/series/${catId}${extraPath}.json`);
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

    function matchesQuickFilters(item, ctx) {
        const cached = getCachedMeta(item.id);

        if (ctx.year) {
            const targetY = Number(ctx.year);
            const { startYear } = parseYears(item.releaseInfo || item.year);
            const yr = startYear || cached?.startYear || 0;
            if (yr !== targetY) return false;
        }

        if (ctx.genre) {
            const genres = Array.isArray(item.genres) ? item.genres.map((g) => String(g).toLowerCase()) : [];
            if (genres.length && !genres.includes(ctx.genre.toLowerCase())) return false;
        }

        if (filters.status !== "all") {
            const st = resolveItemStatus(item, cached);
            if (st !== filters.status) return false;
        }

        return true;
    }

    function sortByHighestRating(items) {
        return items.sort((a, b) => {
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
        const origGrid = findNativeGrid(root);

        if (!hasActiveFilters(ctx.type)) {
            restoreNativeGrid(root, origGrid);
            return;
        }

        const seq = ++activeSearchSeq;
        progressText = "Loading top rated series...";
        renderSmartGrid(root, origGrid, ctx, [], true);

        const pool = await fetchCandidatePool(ctx);
        if (!alive || seq !== activeSearchSeq) return;

        const quickMatches = pool
            .filter((item) => matchesQuickFilters(item, ctx))
            .map((item) => ({ ...item, __meta: getCachedMeta(item.id) }));

        sortByHighestRating(quickMatches);

        const seasonRange = getEffectiveSeasonRange();
        if (!seasonRange) {
            progressText = "";
            renderSmartGrid(root, origGrid, ctx, quickMatches, false);
            return;
        }

        const [minS, maxS] = seasonRange;
        const candidates = quickMatches.slice(0, 120);
        const matched = [];
        let checked = 0;
        let nextIdx = 0;
        let lastPaint = 0;

        const paint = (force = false) => {
            const now = Date.now();
            if (!force && now - lastPaint < 160) return;
            lastPaint = now;
            sortByHighestRating(matched);
            progressText = checked < candidates.length ? `Checking seasons ${checked}/${candidates.length}...` : "";
            renderSmartGrid(root, origGrid, ctx, [...matched], checked < candidates.length);
        };

        async function worker() {
            while (nextIdx < candidates.length && alive && seq === activeSearchSeq) {
                const idx = nextIdx++;
                const item = candidates[idx];
                const meta = await fetchSeriesMetaInfo(item.id);
                checked++;
                if (meta && meta.seasons >= minS && meta.seasons <= maxS) {
                    if (filters.status === "all" || meta.status === filters.status || meta.status === "unknown") {
                        matched.push({ ...item, __meta: meta });
                    }
                }
                paint(false);
            }
        }

        const workers = Array.from({ length: Math.min(6, candidates.length || 1) }, () => worker());
        await Promise.all(workers);

        if (!alive || seq !== activeSearchSeq) return;
        progressText = "";
        paint(true);
    }

    // =========================================================================
    // STYLES & 1:1 NATIVE PILL MATCHING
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
                gap: var(--dsf-pill-gap, 16px);
                flex: 0 0 auto;
            }
            .imberio-dsf-pill {
                display: inline-flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
                height: var(--dsf-pill-h, 48px);
                min-width: var(--dsf-pill-w, 180px);
                padding: 0 var(--dsf-pill-px, 20px);
                border-radius: var(--dsf-pill-r, 999px);
                border: none;
                background: var(--dsf-pill-bg, var(--surface-background-color, rgba(255, 255, 255, 0.08)));
                color: var(--dsf-pill-fg, var(--foreground-color-primary, rgba(255, 255, 255, 0.88)));
                font-size: var(--dsf-pill-fs, 15px);
                font-weight: var(--dsf-pill-fw, 500);
                font-family: inherit;
                cursor: pointer;
                white-space: nowrap;
                flex: 0 0 auto;
                outline: none;
                transition: background-color 150ms ease, box-shadow 150ms ease, color 150ms ease;
            }
            .imberio-dsf-pill:hover {
                filter: brightness(1.12);
                color: #ffffff;
            }
            .imberio-dsf-pill.active {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 26%, var(--dsf-pill-bg, #201e33));
                box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent-background-color, #7b5bf5) 58%, transparent);
                color: #ffffff;
            }
            .imberio-dsf-caret {
                width: 12px;
                height: 12px;
                fill: currentColor;
                opacity: 0.7;
                flex: none;
                transition: transform 150ms ease;
            }
            .imberio-dsf-pill.open .imberio-dsf-caret {
                transform: rotate(180deg);
            }

            /* Fixed Portal Dropdown (Never clipped by overflow:hidden) */
            #${PORTAL_ID} {
                position: fixed;
                min-width: 210px;
                padding: 8px;
                border-radius: 16px;
                background: color-mix(in oklab, var(--modal-background-color, #181629) 96%, #000000);
                border: 1px solid rgba(255, 255, 255, 0.09);
                box-shadow: 0 18px 46px rgba(0, 0, 0, 0.65);
                backdrop-filter: blur(18px);
                z-index: 2147483000;
                display: flex;
                flex-direction: column;
                gap: 3px;
                font-family: inherit;
                animation: imberioDsfPop 130ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            @keyframes imberioDsfPop {
                from { opacity: 0; transform: translateY(-4px) scale(0.98); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            #${PORTAL_ID} .imberio-dsf-opt {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                width: 100%;
                padding: 10px 14px;
                border-radius: 11px;
                border: 0;
                background: transparent;
                color: var(--foreground-color-primary, rgba(255, 255, 255, 0.88));
                font-size: 14px;
                font-weight: 500;
                font-family: inherit;
                text-align: left;
                cursor: pointer;
                transition: background-color 120ms ease;
            }
            #${PORTAL_ID} .imberio-dsf-opt:hover {
                background: rgba(255, 255, 255, 0.08);
                color: #ffffff;
            }
            #${PORTAL_ID} .imberio-dsf-opt.selected {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 28%, transparent);
                color: #ffffff;
                font-weight: 600;
            }
            #${PORTAL_ID} .imberio-dsf-opt small {
                font-size: 11.5px;
                opacity: 0.5;
            }
            #${PORTAL_ID} .imberio-dsf-sep {
                height: 1px;
                background: rgba(255, 255, 255, 0.08);
                margin: 5px 6px;
            }
            #${PORTAL_ID} .imberio-dsf-custom {
                padding: 6px 8px 4px;
                display: flex;
                flex-direction: column;
                gap: 7px;
            }
            #${PORTAL_ID} .imberio-dsf-custom-label {
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.05em;
                text-transform: uppercase;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.48));
            }
            #${PORTAL_ID} .imberio-dsf-range-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            #${PORTAL_ID} .imberio-dsf-num {
                width: 66px;
                height: 34px;
                padding: 0 10px;
                border-radius: 9px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(0, 0, 0, 0.32);
                color: #ffffff;
                font-size: 13px;
                font-family: inherit;
                outline: none;
            }
            #${PORTAL_ID} .imberio-dsf-num:focus {
                border-color: var(--accent-background-color, #7b5bf5);
            }
            #${PORTAL_ID} .imberio-dsf-apply {
                height: 34px;
                padding: 0 14px;
                border-radius: 9px;
                border: 0;
                background: var(--accent-background-color, #7b5bf5);
                color: #ffffff;
                font-size: 12.5px;
                font-weight: 700;
                font-family: inherit;
                cursor: pointer;
            }

            /* Results Grid — block scroll container so flex never squishes cards */
            .imberio-dsf-results {
                display: block !important;
                padding: 12px 24px 48px !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                flex: 1 1 0 !important;
                min-height: 0 !important;
                width: 100% !important;
                box-sizing: border-box !important;
            }
            .imberio-dsf-summary {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                flex-wrap: wrap;
                margin-bottom: 16px;
                font-size: 13px;
                line-height: 1.4;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.62));
            }
            .imberio-dsf-summary strong { color: var(--foreground-color-primary, #ffffff); }
            .imberio-dsf-grid {
                display: grid !important;
                grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)) !important;
                grid-auto-rows: max-content !important;
                align-items: start !important;
                gap: 20px 16px !important;
                width: 100% !important;
                height: auto !important;
            }
            .imberio-dsf-card {
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                text-decoration: none;
                color: inherit;
                cursor: pointer;
                min-width: 0;
            }
            .imberio-dsf-poster {
                position: relative;
                width: 100% !important;
                aspect-ratio: 2 / 3 !important;
                height: auto !important;
                flex: 0 0 auto !important;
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
                position: absolute;
                inset: 0;
                width: 100% !important;
                height: 100% !important;
                object-fit: cover !important;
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
                z-index: 2;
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
                z-index: 2;
            }
            .imberio-dsf-badge-meta.ended {
                border-color: rgba(74, 222, 128, 0.42);
                color: #86efac;
            }
            .imberio-dsf-card-title {
                font-size: 13.5px;
                font-weight: 600;
                line-height: 1.3;
                color: var(--foreground-color-primary, #f5f6fa);
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
            }
            .imberio-dsf-empty {
                padding: 48px 20px;
                text-align: center;
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.6));
                font-size: 14px;
            }
        `;
    }

    function syncNativePillMetrics(inputsRow, bar) {
        const nativePill = inputsRow.querySelector('[class*="select-input-"]:not(.imberio-dsf-pill)');
        if (!nativePill) return;
        const cs = window.getComputedStyle(nativePill);
        const rect = nativePill.getBoundingClientRect();
        if (rect.height >= 32) bar.style.setProperty("--dsf-pill-h", `${Math.round(rect.height)}px`);
        if (rect.width >= 100) bar.style.setProperty("--dsf-pill-w", `${Math.min(200, Math.round(rect.width))}px`);
        if (cs.borderRadius) bar.style.setProperty("--dsf-pill-r", cs.borderRadius);
        if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") {
            bar.style.setProperty("--dsf-pill-bg", cs.backgroundColor);
        }
        if (cs.color) bar.style.setProperty("--dsf-pill-fg", cs.color);
        if (cs.fontSize) bar.style.setProperty("--dsf-pill-fs", cs.fontSize);
        if (cs.fontWeight) bar.style.setProperty("--dsf-pill-fw", cs.fontWeight);
        if (cs.paddingLeft && cs.paddingLeft !== "0px") bar.style.setProperty("--dsf-pill-px", cs.paddingLeft);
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
        const catalogContainer = root.querySelector('[class*="catalog-container-"]') || origGrid?.parentElement;
        if (!catalogContainer) return;

        if (origGrid) origGrid.setAttribute(HIDDEN_ORIG_ATTR, "1");

        let wrap = catalogContainer.querySelector(`[${GRID_ATTR}]`);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "imberio-dsf-results";
            wrap.setAttribute(GRID_ATTR, "1");
            catalogContainer.appendChild(wrap);
        }

        const tags = [];
        if (ctx.year) tags.push(ctx.year);
        if (ctx.genre) tags.push(ctx.genre);
        if (filters.status !== "all") tags.push(filters.status === "ended" ? "Ended" : "Ongoing");
        if (filters.seasons !== "any") tags.push(getSeasonsLabel());
        tags.push("IMDb Rating ↓");

        const cardsHtml = items.length
            ? items
                  .map((item) => {
                      const rating = Math.max(parseRating(item.imdbRating), item.__meta?.rating || 0);
                      const status = resolveItemStatus(item, item.__meta);
                      const seasons = item.__meta?.seasons || 0;
                      const metaBadge = [
                          status === "ended" ? "Ended" : status === "ongoing" ? "Ongoing" : "",
                          seasons > 0 ? `${seasons}S` : "",
                      ]
                          .filter(Boolean)
                          .join(" · ");
                      const poster =
                          item.poster || `https://images.metahub.space/poster/medium/${encodeURIComponent(item.id)}/img`;
                      const href = `#/detail/series/${encodeURIComponent(item.id)}`;

                      return `
                        <a class="imberio-dsf-card" href="${escapeHtml(href)}">
                            <div class="imberio-dsf-poster">
                                <img src="${escapeHtml(poster)}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.style.opacity='0.15'">
                                ${metaBadge ? `<span class="imberio-dsf-badge-meta ${status === "ended" ? "ended" : ""}">${escapeHtml(metaBadge)}</span>` : ""}
                                ${rating > 0 ? `<span class="imberio-dsf-badge-rating">★ ${rating.toFixed(1)}</span>` : ""}
                            </div>
                            <div class="imberio-dsf-card-title">${escapeHtml(item.name)}</div>
                        </a>
                    `;
                  })
                  .join("")
            : `<div class="imberio-dsf-empty">${isLoading ? escapeHtml(progressText || "Searching Cinemeta...") : "No series match these filters."}</div>`;

        wrap.innerHTML = `
            <div class="imberio-dsf-summary">
                <span><strong>${items.length}</strong> series · ${escapeHtml(tags.join(" · "))}</span>
                ${progressText ? `<span>${escapeHtml(progressText)}</span>` : ""}
            </div>
            ${items.length ? `<div class="imberio-dsf-grid">${cardsHtml}</div>` : cardsHtml}
        `;
    }

    // =========================================================================
    // PILLS & FIXED PORTAL DROPDOWN
    // =========================================================================
    const CARET = `<svg class="imberio-dsf-caret" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>`;

    function getStatusLabel() {
        return filters.status === "ended" ? "Ended" : filters.status === "ongoing" ? "Ongoing" : "Status";
    }

    function getSeasonsLabel() {
        if (filters.seasons === "1") return "1 Season";
        if (filters.seasons === "2") return "2 Seasons";
        if (filters.seasons === "3") return "3 Seasons";
        if (filters.seasons === "4+") return "4+ Seasons";
        if (filters.seasons === "custom") return `${filters.seasonsMin || 1}–${filters.seasonsMax || "+"} Seasons`;
        return "Seasons";
    }

    function closePortal() {
        document.getElementById(PORTAL_ID)?.remove();
        openMenuKey = null;
        const root = findActiveDiscoverRoot();
        const bar = root?.querySelector(`[${BAR_ATTR}]`);
        if (bar) renderBarButtons(bar, parseDiscoverContext());
    }

    function renderBarButtons(bar, ctx) {
        if (ctx.type !== "series") {
            bar.innerHTML = "";
            return;
        }
        bar.innerHTML = `
            <button type="button" class="imberio-dsf-pill ${filters.status !== "all" ? "active" : ""} ${openMenuKey === "status" ? "open" : ""}" data-dsf-menu="status">
                <span>${escapeHtml(getStatusLabel())}</span>${CARET}
            </button>
            <button type="button" class="imberio-dsf-pill ${filters.seasons !== "any" ? "active" : ""} ${openMenuKey === "seasons" ? "open" : ""}" data-dsf-menu="seasons">
                <span>${escapeHtml(getSeasonsLabel())}</span>${CARET}
            </button>
        `;
    }

    function openPortalFor(key, bar) {
        const wasSame = openMenuKey === key;
        document.getElementById(PORTAL_ID)?.remove();
        if (wasSame) {
            openMenuKey = null;
            renderBarButtons(bar, parseDiscoverContext());
            return;
        }

        openMenuKey = key;
        renderBarButtons(bar, parseDiscoverContext());

        // Measure the LIVE button right after render so it NEVER reads 0,0!
        const liveBtn = bar.querySelector(`[data-dsf-menu="${key}"]`);
        if (!liveBtn) return;
        const rect = liveBtn.getBoundingClientRect();

        const portal = document.createElement("div");
        portal.id = PORTAL_ID;

        const minW = Math.max(210, Math.round(rect.width));
        const left = Math.max(12, Math.min(rect.left, window.innerWidth - minW - 14));
        const top = Math.min(rect.bottom + 8, window.innerHeight - 280);
        portal.style.left = `${left}px`;
        portal.style.top = `${Math.max(12, top)}px`;
        portal.style.minWidth = `${minW}px`;

        if (key === "status") {
            portal.innerHTML = `
                <button type="button" class="imberio-dsf-opt ${filters.status === "all" ? "selected" : ""}" data-dsf-set="status:all"><span>All</span></button>
                <button type="button" class="imberio-dsf-opt ${filters.status === "ended" ? "selected" : ""}" data-dsf-set="status:ended"><span>Ended</span><small>Finished</small></button>
                <button type="button" class="imberio-dsf-opt ${filters.status === "ongoing" ? "selected" : ""}" data-dsf-set="status:ongoing"><span>Ongoing</span><small>Airing</small></button>
            `;
        } else if (key === "seasons") {
            portal.innerHTML = `
                <button type="button" class="imberio-dsf-opt ${filters.seasons === "any" ? "selected" : ""}" data-dsf-set="seasons:any"><span>Any Seasons</span></button>
                <button type="button" class="imberio-dsf-opt ${filters.seasons === "1" ? "selected" : ""}" data-dsf-set="seasons:1"><span>1 Season</span><small>Mini-Series</small></button>
                <button type="button" class="imberio-dsf-opt ${filters.seasons === "2" ? "selected" : ""}" data-dsf-set="seasons:2"><span>2 Seasons</span></button>
                <button type="button" class="imberio-dsf-opt ${filters.seasons === "3" ? "selected" : ""}" data-dsf-set="seasons:3"><span>3 Seasons</span></button>
                <button type="button" class="imberio-dsf-opt ${filters.seasons === "4+" ? "selected" : ""}" data-dsf-set="seasons:4+"><span>4+ Seasons</span></button>
                <div class="imberio-dsf-sep"></div>
                <div class="imberio-dsf-custom">
                    <span class="imberio-dsf-custom-label">Custom Range (Min – Max)</span>
                    <div class="imberio-dsf-range-row">
                        <input type="number" class="imberio-dsf-num" id="imberio-dsf-smin" placeholder="Min" min="1" max="50" value="${escapeHtml(filters.seasonsMin)}">
                        <span style="opacity:.5">–</span>
                        <input type="number" class="imberio-dsf-num" id="imberio-dsf-smax" placeholder="Max" min="1" max="50" value="${escapeHtml(filters.seasonsMax)}">
                        <button type="button" class="imberio-dsf-apply" data-dsf-apply-seasons>Apply</button>
                    </div>
                </div>
            `;
        }

        portal.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const opt = ev.target.closest("[data-dsf-set]");
            if (opt) {
                const [k, v] = opt.getAttribute("data-dsf-set").split(":");
                if (k === "status") filters.status = v;
                else if (k === "seasons") filters.seasons = v;
                closePortal();
                void runSmartQuery(findActiveDiscoverRoot());
                return;
            }
            if (ev.target.closest("[data-dsf-apply-seasons]")) {
                const minEl = portal.querySelector("#imberio-dsf-smin");
                const maxEl = portal.querySelector("#imberio-dsf-smax");
                filters.seasonsMin = (minEl?.value || "").trim();
                filters.seasonsMax = (maxEl?.value || "").trim();
                filters.seasons = filters.seasonsMin || filters.seasonsMax ? "custom" : "any";
                closePortal();
                void runSmartQuery(findActiveDiscoverRoot());
            }
        });

        document.body.appendChild(portal);
    }

    function onBarClick(e) {
        const btn = e.target.closest("[data-dsf-menu]");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const bar = btn.closest(`[${BAR_ATTR}]`);
        if (bar) openPortalFor(btn.getAttribute("data-dsf-menu"), bar);
    }

    function syncDiscoverUI() {
        if (!alive) return;
        injectStyles();
        if (!isDiscoverRoute()) {
            if (openMenuKey) closePortal();
            return;
        }

        const root = findActiveDiscoverRoot();
        if (!root) return;

        const inputsRow =
            root.querySelector('[class*="selectable-inputs-container-"] [class*="selectable-inputs-"]') ||
            root.querySelector('[class*="selectable-inputs-container-"]');
        if (!inputsRow) return;

        const nativePills = Array.from(inputsRow.querySelectorAll('[class*="select-input-"]:not(.imberio-dsf-pill)'));
        const lastNative = nativePills.length ? nativePills[nativePills.length - 1] : null;
        const targetParent = lastNative?.parentElement || inputsRow;

        const ctx = parseDiscoverContext();
        let bar = root.querySelector(`[${BAR_ATTR}]`);
        if (!bar) {
            bar = document.createElement("div");
            bar.className = "imberio-dsf-bar";
            bar.setAttribute(BAR_ATTR, "1");
            bar.addEventListener("click", onBarClick);
            if (lastNative && lastNative.nextSibling) {
                targetParent.insertBefore(bar, lastNative.nextSibling);
            } else {
                targetParent.appendChild(bar);
            }
            syncNativePillMetrics(inputsRow, bar);
            renderBarButtons(bar, ctx);
        } else {
            if (bar.parentElement !== targetParent) {
                if (lastNative && lastNative.nextSibling) targetParent.insertBefore(bar, lastNative.nextSibling);
                else targetParent.appendChild(bar);
            }
            syncNativePillMetrics(inputsRow, bar);
        }

        const ctxKey = `${ctx.type}|${ctx.year}|${ctx.genre}`;
        if (ctxKey !== lastContextKey) {
            lastContextKey = ctxKey;
            if (openMenuKey) closePortal();
            renderBarButtons(bar, ctx);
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
        if (!openMenuKey) return;
        const target = e.target;
        if (target instanceof Element) {
            if (target.closest(`#${PORTAL_ID}`) || target.closest(`[${BAR_ATTR}]`)) return;
        }
        closePortal();
    }

    function onDocKeyDown(e) {
        if (e.key === "Escape" && openMenuKey) {
            closePortal();
        }
    }

    function onRouteChange() {
        if (openMenuKey) closePortal();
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
        document.getElementById(PORTAL_ID)?.remove();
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

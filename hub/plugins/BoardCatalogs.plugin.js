/**
 * @name Board Catalogs
 * @description Officially customize your Stremio Home Board and Spotlight catalogs: swap Popular for New (Series & Movie), enable up to 6 native Cinemeta rows, add official catalog packs (Streaming Catalogs, Anime Kitsu, or any custom addon), toggle individual rows on/off, reorder rows, and sync natively to your Stremio account.
 * @version 1.1.3
 * @author iiMBdr
 * @icon https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/icons/board-catalogs.png
 * @default false
 * @changelog Preserved third-party Discover-only catalogs on Apply & Sync, fixed Ctrl+R Spotlight inversion via boot CSS, improved drag-and-drop with edge auto-scroll & keyboard support, live updates behind PopupPanels, and clean unload on disable.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/beta/hub/plugins/BoardCatalogs.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioBoardCatalogsCleanup === "function") {
        try { window.__imberioBoardCatalogsCleanup(); } catch {}
    }

    const PLUGIN_ID = "BoardCatalogs.plugin.js";
    const CINEMETA_URL = "https://v3-cinemeta.strem.io/manifest.json";
    const CINEMETA_ID = "com.linvo.cinemeta";
    const STREMIO_API = "https://api.strem.io/api";
    const ORIGINALS_KEY = "imberio_board_catalogs_originals_v1";
    const ORDER_KEY = "imberio_board_catalogs_order_v1";

    const HOST_ID = "imberio-bc-modal-host";
    const ROW_ID = "imberio-bc-settings-row";
    const PICKER_BTN_ID = "imberio-bc-picker-manage-btn";
    const STYLE_ID = "imberio-bc-inline-css";
    const ORDER_STYLE_ID = "imberio-bc-order-css";

    const CURRENT_YEAR = new Date().getFullYear();
    const CINEMETA_DEFS = [
        { key: "series:year", type: "series", id: "year", defaultName: "New", label: "New - Series", desc: `Latest ${CURRENT_YEAR} series directly from official Cinemeta` },
        { key: "movie:year", type: "movie", id: "year", defaultName: "New", label: "New - Movie", desc: `Latest ${CURRENT_YEAR} movies directly from official Cinemeta` },
        { key: "series:top", type: "series", id: "top", defaultName: "Popular", label: "Popular - Series", desc: "Most popular series on Stremio (Search stays safe if hidden)" },
        { key: "movie:top", type: "movie", id: "top", defaultName: "Popular", label: "Popular - Movie", desc: "Most popular movies on Stremio (Search stays safe if hidden)" },
        { key: "series:imdbRating", type: "series", id: "imdbRating", defaultName: "Featured", label: "Featured - Series", desc: "Top IMDb-rated & featured series from Cinemeta" },
        { key: "movie:imdbRating", type: "movie", id: "imdbRating", defaultName: "Featured", label: "Featured - Movie", desc: "Top IMDb-rated & featured movies from Cinemeta" },
    ];

    const CURATED_PACKS = [
        {
            id: "pw.ers.netflix-catalog",
            name: "Streaming Catalogs",
            transportUrl: "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json",
            description: "Official top rows from Netflix, HBO Max, Disney+, Prime Video & Apple TV+ (toggle each platform individually).",
            badge: "10 rows",
        },
        {
            id: "community.anime.kitsu",
            name: "Anime Kitsu",
            transportUrl: "https://anime-kitsu.strem.fun/manifest.json",
            description: "Trending Anime, Top Airing, Most Popular & Highest Rated Anime rows with full HD artwork.",
            badge: "4 rows",
        },
    ];

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let officialCinemetaManifestCache = null;
    let domReadyHandler = null;
    let draftLoadSeq = 0;
    let activeDragCancel = null;
    const rowCountTimers = [];

    // Modal state
    let modalOpen = false;
    let modalTab = "rows"; // "rows" | "add"
    let modalBusy = false;
    let modalStatus = null; // { type: "ok" | "err" | "info", text: string }
    let pendingConfirm = null; // { text: string, run: () => void }
    let draftAddons = []; // Working copy of addon groups for UI editing
    let dirty = false;
    let groupOrderDirty = false;
    let autoSyncSpotlight = true;
    let customUrlInput = "";
    let backdropDown = false;

    // ========================================================================
    // STREMIO CORE & OFFICIAL API HELPERS
    // ========================================================================
    function getCore() {
        const live = window.core || (window.services && window.services.core) || window.__permanentCore;
        if (!live) return null;
        return {
            getState: typeof live.getState === "function" ? live.getState.bind(live) : null,
            dispatch: typeof live.dispatch === "function" ? live.dispatch.bind(live) : null,
        };
    }

    function deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function normalizeUrl(url) {
        return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
    }

    function isCinemetaAddon(addon) {
        if (!addon) return false;
        const id = addon.manifest?.id || "";
        const url = normalizeUrl(addon.transportUrl);
        return id === CINEMETA_ID || url.includes("v3-cinemeta.strem.io");
    }

    function isSystemCatalog(cat) {
        if (!cat) return false;
        const id = String(cat.id || "");
        if (id === "last-videos" || id === "calendar-videos" || id.endsWith("-last-videos")) return true;
        const extras = Array.isArray(cat.extra) ? cat.extra : [];
        if (extras.some((e) => e && (e.name === "lastVideosIds" || e.name === "calendarVideosIds"))) return true;
        return false;
    }

    function isSearchOnlyCatalog(cat) {
        if (!cat) return false;
        const extras = Array.isArray(cat.extra) ? cat.extra : [];
        if (extras.length === 1 && extras[0]?.name === "search" && extras[0]?.isRequired) return true;
        if (Array.isArray(cat.extraRequired) && cat.extraRequired.length === 1 && cat.extraRequired[0] === "search" && extras.length <= 1) return true;
        return false;
    }

    function isBoardCatalog(cat) {
        if (!cat || isSystemCatalog(cat)) return false;
        if (Array.isArray(cat.extraRequired) && cat.extraRequired.length > 0) return false;
        const extras = Array.isArray(cat.extra) ? cat.extra : [];
        for (let i = 0; i < extras.length; i++) {
            if (extras[i] && extras[i].isRequired === true) return false;
        }
        return true;
    }

    function loadOriginalsCache() {
        try {
            const raw = localStorage.getItem(ORIGINALS_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }

    function saveOriginalsCache(map) {
        try {
            localStorage.setItem(ORIGINALS_KEY, JSON.stringify(map));
        } catch {}
    }

    function rememberAddonCatalogs(transportUrl, catalogs) {
        if (!transportUrl || !Array.isArray(catalogs) || !catalogs.length) return;
        const key = normalizeUrl(transportUrl);
        const cache = loadOriginalsCache();
        const existing = Array.isArray(cache[key]) ? cache[key] : [];
        const byId = new Map();
        for (const c of existing) {
            if (c && c.type && c.id) byId.set(`${c.type}:${c.id}`, c);
        }
        for (const c of catalogs) {
            if (c && c.type && c.id && !isSystemCatalog(c)) {
                const k = `${c.type}:${c.id}`;
                if (!byId.has(k)) byId.set(k, deepClone(c));
            }
        }
        cache[key] = Array.from(byId.values());
        saveOriginalsCache(cache);
    }

    async function fetchOfficialCinemetaManifest() {
        if (officialCinemetaManifestCache) return deepClone(officialCinemetaManifestCache);
        try {
            const res = await fetch(CINEMETA_URL, { cache: "no-store" });
            if (res.ok) {
                const json = await res.json();
                if (json && json.id === CINEMETA_ID && Array.isArray(json.catalogs)) {
                    officialCinemetaManifestCache = json;
                    return deepClone(json);
                }
            }
        } catch {}
        return null;
    }

    async function getCtx() {
        const core = getCore();
        if (!core || !core.getState) return null;
        try {
            return await core.getState("ctx");
        } catch {
            return null;
        }
    }

    async function fetchCloudAddons(authKey) {
        if (!authKey) return null;
        try {
            const res = await fetch(`${STREMIO_API}/addonCollectionGet`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "AddonCollectionGet",
                    authKey,
                    update: false,
                }),
            });
            const data = await res.json();
            if (res.ok && data && data.result && Array.isArray(data.result.addons)) {
                return data.result.addons;
            }
        } catch {}
        return null;
    }

    async function getActiveBoardCount() {
        const ctx = await getCtx();
        const addons = ctx?.profile?.addons;
        if (!Array.isArray(addons)) return 0;
        let count = 0;
        for (const addon of addons) {
            const cats = Array.isArray(addon?.manifest?.catalogs) ? addon.manifest.catalogs : [];
            for (const c of cats) {
                if (isBoardCatalog(c)) count++;
            }
        }
        return count;
    }

    // ========================================================================
    // BUILD WORKING DRAFT FROM LIVE STREMIO ADDONS
    // ========================================================================
    function makeCinemetaCatalogEntry(def, baseManifest, enabledOnBoard) {
        const baseCats = Array.isArray(baseManifest?.catalogs) ? baseManifest.catalogs : [];
        const tmpl = baseCats.find((c) => c && c.type === def.type && c.id === def.id);

        const base = tmpl
            ? deepClone(tmpl)
            : {
                  type: def.type,
                  id: def.id,
                  name: def.defaultName,
                  extra: [{ name: "skip" }],
                  extraSupported: ["skip"],
                  extraRequired: [],
              };

        base.type = def.type;
        base.id = def.id;
        base.name = base.name || def.defaultName;

        if (enabledOnBoard) {
            // Ensure NO extra is required so Stremio Core exposes this catalog natively on Board & Spotlight!
            const rawExtras = Array.isArray(base.extra) ? base.extra : [];
            const cleanExtras = rawExtras.map((ex) => {
                const copy = { ...ex };
                delete copy.isRequired;
                return copy;
            });
            if (!cleanExtras.some((e) => e.name === "skip")) {
                cleanExtras.push({ name: "skip" });
            }
            if (def.id === "top" && !cleanExtras.some((e) => e.name === "search")) {
                cleanExtras.push({ name: "search" });
            }
            base.extra = cleanExtras;
            base.extraSupported = Array.from(new Set(cleanExtras.map((e) => e.name)));
            base.extraRequired = [];
            return base;
        }

        // Disabled from Board & Spotlight:
        // Require `genre` so it stays hidden from Home Board & Spotlight while STILL appearing in Discover!
        const rawExtras = Array.isArray(base.extra) ? base.extra : [];
        let hasGenre = false;
        const nextExtras = rawExtras
            .filter((ex) => ex && ex.name !== "search")
            .map((ex) => {
                if (ex.name === "genre") {
                    hasGenre = true;
                    return { ...ex, isRequired: true };
                }
                return { ...ex };
            });
        if (!hasGenre) {
            nextExtras.unshift({
                name: "genre",
                options: Array.isArray(base.genres) && base.genres.length ? base.genres : ["Action", "Comedy", "Drama", "Sci-Fi", "Thriller"],
                isRequired: true,
            });
        }
        if (!nextExtras.some((e) => e.name === "skip")) {
            nextExtras.push({ name: "skip" });
        }
        base.extra = nextExtras;
        base.extraSupported = Array.from(new Set(nextExtras.map((e) => e.name)));
        base.extraRequired = ["genre"];
        return base;
    }

    function makeCinemetaSearchOnlyEntry(def) {
        return {
            type: def.type,
            id: def.id,
            name: def.defaultName,
            extra: [{ name: "search", isRequired: true }],
            extraSupported: ["search"],
            extraRequired: ["search"],
        };
    }

    function buildGroupsFromAddons(liveAddons, officialCinemeta) {
        const originals = loadOriginalsCache();
        const groups = [];

        for (let i = 0; i < liveAddons.length; i++) {
            const addon = liveAddons[i];
            if (!addon || !addon.manifest) continue;
            const cats = Array.isArray(addon.manifest.catalogs) ? addon.manifest.catalogs : [];

            if (isCinemetaAddon(addon)) {
                const baseManifest = officialCinemeta || addon.manifest;
                // Preserve exact current order of enabled catalogs from the user's Cinemeta manifest
                const activeKeys = [];
                const activeSet = new Set();
                for (const c of cats) {
                    if (!c || isSystemCatalog(c)) continue;
                    const k = `${c.type}:${c.id}`;
                    if (isBoardCatalog(c) && CINEMETA_DEFS.some((d) => d.key === k) && !activeSet.has(k)) {
                        activeSet.add(k);
                        activeKeys.push(k);
                    }
                }

                // Order: currently active rows first (in user's exact order), then remaining Cinemeta rows
                const orderedRows = [];
                for (const k of activeKeys) {
                    const def = CINEMETA_DEFS.find((d) => d.key === k);
                    if (def) {
                        orderedRows.push({
                            key: def.key,
                            type: def.type,
                            id: def.id,
                            label: def.label,
                            desc: def.desc,
                            enabled: true,
                        });
                    }
                }
                for (const def of CINEMETA_DEFS) {
                    if (!activeSet.has(def.key)) {
                        orderedRows.push({
                            key: def.key,
                            type: def.type,
                            id: def.id,
                            label: def.label,
                            desc: def.desc,
                            enabled: false,
                        });
                    }
                }

                groups.push({
                    isCinemeta: true,
                    addonDirty: false,
                    addonIndex: i,
                    transportUrl: addon.transportUrl,
                    addonId: addon.manifest.id,
                    addonName: addon.manifest.name || "Cinemeta",
                    logo: addon.manifest.logo || "",
                    baseManifest,
                    rows: orderedRows,
                });
                continue;
            }

            // Non-Cinemeta catalog addons:
            // Only remember & manage originally Board-eligible catalogs — NEVER touch Discover-only catalogs!
            rememberAddonCatalogs(addon.transportUrl, cats);
            const cachedList = Array.isArray(originals[normalizeUrl(addon.transportUrl)])
                ? originals[normalizeUrl(addon.transportUrl)]
                : [];

            const activeOrder = [];
            const allBoardDefsMap = new Map();
            const liveDiscoverOnlyKeys = new Set();

            for (const c of cats) {
                if (!c || !c.type || !c.id || isSystemCatalog(c) || isSearchOnlyCatalog(c)) continue;
                const k = `${c.type}:${c.id}`;
                if (isBoardCatalog(c)) {
                    if (!allBoardDefsMap.has(k)) {
                        allBoardDefsMap.set(k, deepClone(c));
                        activeOrder.push(k);
                    }
                } else {
                    liveDiscoverOnlyKeys.add(k);
                }
            }
            for (const c of cachedList) {
                if (!c || !c.type || !c.id || isSystemCatalog(c) || isSearchOnlyCatalog(c)) continue;
                // Only include cached catalogs that were ORIGINALLY Board catalogs (never Discover-only genre-required catalogs)
                if (!isBoardCatalog(c)) continue;
                const k = `${c.type}:${c.id}`;
                if (!allBoardDefsMap.has(k) && !liveDiscoverOnlyKeys.has(k)) {
                    allBoardDefsMap.set(k, deepClone(c));
                }
            }

            if (allBoardDefsMap.size === 0) continue;

            const rows = [];
            const seen = new Set();
            for (const k of activeOrder) {
                const c = allBoardDefsMap.get(k);
                if (!c || seen.has(k)) continue;
                seen.add(k);
                const typeTitle = c.type.charAt(0).toUpperCase() + c.type.slice(1);
                rows.push({
                    key: k,
                    type: c.type,
                    id: c.id,
                    label: `${(c.name || c.id).replace(/\s+/g, " ").trim()} - ${typeTitle}`,
                    desc: `${addon.manifest.name || "Addon"} catalog`,
                    enabled: true,
                    rawCatalog: c,
                });
            }
            for (const [k, c] of allBoardDefsMap.entries()) {
                if (seen.has(k)) continue;
                seen.add(k);
                const typeTitle = c.type.charAt(0).toUpperCase() + c.type.slice(1);
                rows.push({
                    key: k,
                    type: c.type,
                    id: c.id,
                    label: `${(c.name || c.id).replace(/\s+/g, " ").trim()} - ${typeTitle}`,
                    desc: `${addon.manifest.name || "Addon"} catalog`,
                    enabled: false,
                    rawCatalog: c,
                });
            }

            groups.push({
                isCinemeta: false,
                addonDirty: false,
                addonIndex: i,
                transportUrl: addon.transportUrl,
                addonId: addon.manifest.id,
                addonName: addon.manifest.name || "Catalog Addon",
                logo: addon.manifest.logo || "",
                rows,
            });
        }

        return groups;
    }

    async function fetchLiveGroupsSnapshot() {
        const ctx = await getCtx();
        if (!alive) return null;
        const authKey = ctx?.profile?.auth?.key || null;
        const [officialCinemeta, cloudAddons] = await Promise.all([
            fetchOfficialCinemetaManifest(),
            fetchCloudAddons(authKey),
        ]);
        if (!alive) return null;

        const liveAddons = Array.isArray(cloudAddons) && cloudAddons.length
            ? cloudAddons
            : Array.isArray(ctx?.profile?.addons)
                ? ctx.profile.addons
                : [];
        return {
            fromCloud: Boolean(Array.isArray(cloudAddons) && cloudAddons.length),
            groups: buildGroupsFromAddons(liveAddons, officialCinemeta),
        };
    }

    async function loadDraftState() {
        const mySeq = ++draftLoadSeq;
        const snap = await fetchLiveGroupsSnapshot();
        if (!alive || !snap || mySeq !== draftLoadSeq) return;
        draftAddons = snap.groups;
        dirty = false;
        groupOrderDirty = false;
        pendingConfirm = null;
    }

    // ========================================================================
    // APPLY & SYNC OFFICIALLY TO STREMIO ACCOUNT + CORE
    // ========================================================================
    function buildUpdatedAddonManifest(origAddon, group) {
        const nextManifest = deepClone(origAddon.manifest);

        if (group.isCinemeta) {
            const baseManifest = group.baseManifest || origAddon.manifest;
            const systemCats = (Array.isArray(baseManifest.catalogs) ? baseManifest.catalogs : [])
                .filter((c) => isSystemCatalog(c))
                .map((c) => deepClone(c));

            const nextCats = [];
            // Enabled rows first in the user's exact chosen order
            for (const row of group.rows) {
                if (!row.enabled) continue;
                const def = CINEMETA_DEFS.find((d) => d.key === row.key);
                if (def) nextCats.push(makeCinemetaCatalogEntry(def, baseManifest, true));
            }
            // Disabled rows kept safely with isRequired (Discover keeps Popular/Featured/New, AND Search stays 100% functional for `top`!)
            for (const row of group.rows) {
                if (row.enabled) continue;
                const def = CINEMETA_DEFS.find((d) => d.key === row.key);
                if (def) {
                    nextCats.push(makeCinemetaCatalogEntry(def, baseManifest, false));
                    if (def.id === "top") {
                        nextCats.push(makeCinemetaSearchOnlyEntry(def));
                    }
                }
            }
            // Always preserve system catalogs (last-videos, calendar-videos)
            for (const sc of systemCats) nextCats.push(sc);

            nextManifest.catalogs = nextCats;
            return nextManifest;
        }

        // Non-Cinemeta catalog addon:
        // Keep enabled Board rows in exact order, AND preserve ALL Discover-only (!isBoardCatalog),
        // system, search-only, and untouched catalogs intact!
        const origCats = Array.isArray(origAddon.manifest?.catalogs) ? origAddon.manifest.catalogs : [];
        const managedKeys = new Set(group.rows.map((r) => r.key));
        const enabledKeys = new Set();

        const nextCats = [];
        for (const row of group.rows) {
            if (!row.enabled) continue;
            enabledKeys.add(row.key);
            const c = deepClone(row.rawCatalog);
            if (Array.isArray(c.extra)) {
                c.extra = c.extra.map((ex) => {
                    const copy = { ...ex };
                    delete copy.isRequired;
                    return copy;
                });
            }
            c.extraRequired = [];
            nextCats.push(c);
        }

        for (const c of origCats) {
            if (!c) continue;
            const k = `${c.type}:${c.id}`;
            if (isSystemCatalog(c) || isSearchOnlyCatalog(c)) {
                nextCats.push(deepClone(c));
            } else if (!isBoardCatalog(c)) {
                // Preserve Discover-only (genre-required / extra-required) catalogs untouched!
                if (!enabledKeys.has(k)) {
                    nextCats.push(deepClone(c));
                }
            } else if (!managedKeys.has(k)) {
                // Preserve any board catalog not managed in draft
                nextCats.push(deepClone(c));
            }
        }

        nextManifest.catalogs = nextCats;
        return nextManifest;
    }

    async function syncUpdatedCollection(mutatorFn, spotlightMode = "auto") {
        const core = getCore();
        if (!core || !core.getState || !core.dispatch) {
            throw new Error("Stremio Core is not ready yet. Please try again in a moment.");
        }

        const ctx = await core.getState("ctx");
        if (!alive) return { cloudSynced: false, guestMode: true, nextAddons: [] };
        const authKey = ctx?.profile?.auth?.key || null;

        // Always start from freshest cloud collection when signed in so we NEVER drop or corrupt any other addon
        const cloudAddons = await fetchCloudAddons(authKey);
        if (!alive) return { cloudSynced: false, guestMode: !authKey, nextAddons: [] };
        const baseAddons = Array.isArray(cloudAddons) && cloudAddons.length
            ? deepClone(cloudAddons)
            : Array.isArray(ctx?.profile?.addons)
                ? ctx.profile.addons.map((a) => ({
                      transportUrl: a.transportUrl,
                      transportName: a.transportName || "",
                      manifest: deepClone(a.manifest),
                      flags: a.flags ? deepClone(a.flags) : {},
                  }))
                : [];

        if (!baseAddons.length) {
            throw new Error("Could not read your Stremio addon collection.");
        }

        const nextAddons = await mutatorFn(deepClone(baseAddons));
        if (!alive) return { cloudSynced: false, guestMode: !authKey, nextAddons: [] };

        let cloudSynced = false;
        const guestMode = !authKey;
        if (authKey) {
            const resp = await fetch(`${STREMIO_API}/addonCollectionSet`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "AddonCollectionSet",
                    authKey,
                    addons: nextAddons,
                }),
            });
            const data = await resp.json().catch(() => null);
            if (!resp.ok || (data && data.error) || !data?.result?.success) {
                throw new Error(data?.error?.message || `Stremio cloud sync failed (HTTP ${resp.status})`);
            }
            cloudSynced = true;
            core.dispatch({ action: "Ctx", args: { action: "PullAddonsFromAPI" } });
        } else {
            // Guest / offline fallback via official Ctx InstallAddon / UninstallAddon / UpgradeAddon
            const baseByUrl = new Map(baseAddons.map((a) => [normalizeUrl(a.transportUrl), a]));
            const nextByUrl = new Map(nextAddons.map((a) => [normalizeUrl(a.transportUrl), a]));

            for (const [u, prev] of baseByUrl.entries()) {
                if (!nextByUrl.has(u)) {
                    core.dispatch({
                        action: "Ctx",
                        args: {
                            action: "UninstallAddon",
                            args: {
                                transportUrl: prev.transportUrl,
                                manifest: prev.manifest,
                                flags: prev.flags || {},
                            },
                        },
                    });
                }
            }
            for (const [u, next] of nextByUrl.entries()) {
                const prev = baseByUrl.get(u);
                if (!prev) {
                    core.dispatch({
                        action: "Ctx",
                        args: {
                            action: "InstallAddon",
                            args: {
                                transportUrl: next.transportUrl,
                                manifest: next.manifest,
                                flags: next.flags || {},
                            },
                        },
                    });
                } else if (JSON.stringify(prev.manifest) !== JSON.stringify(next.manifest)) {
                    core.dispatch({
                        action: "Ctx",
                        args: {
                            action: "UpgradeAddon",
                            args: {
                                transportUrl: next.transportUrl,
                                manifest: next.manifest,
                                flags: next.flags || {},
                            },
                        },
                    });
                }
            }
        }

        // Update Stremio's Spotlight catalogs selection if requested or if a pinned Spotlight catalog was hidden
        try {
            const settings = ctx?.profile?.settings;
            const spot = settings?.boardSpotlight;
            if (settings && spot && Array.isArray(spot.catalogs)) {
                const activeBoardSet = new Set();
                for (const addon of nextAddons) {
                    const base = String(addon.transportUrl || "").replace(/\/manifest\.json$/i, "");
                    const cats = Array.isArray(addon?.manifest?.catalogs) ? addon.manifest.catalogs : [];
                    for (const c of cats) {
                        if (isBoardCatalog(c)) {
                            activeBoardSet.add(`${normalizeUrl(base)}|${c.type}|${c.id}`);
                        }
                    }
                }

                const existingPicks = spot.catalogs;
                const hasInvalidPick = existingPicks.some((req) => {
                    const base = normalizeUrl(req?.base || "");
                    const type = req?.path?.type || "";
                    const id = req?.path?.id || "";
                    return !activeBoardSet.has(`${base}|${type}|${id}`);
                });

                if (spotlightMode === "reset" || (autoSyncSpotlight && hasInvalidPick)) {
                    // Resetting catalogs to [] tells Stremio Core to auto-use the top Board catalogs (e.g. New - Series & New - Movie)
                    core.dispatch({
                        action: "Ctx",
                        args: {
                            action: "UpdateSettings",
                            args: {
                                ...settings,
                                boardSpotlight: {
                                    ...spot,
                                    catalogs: [],
                                },
                            },
                        },
                    });
                }
            }
        } catch {}

        // Give Core a brief moment to ingest PullAddonsFromAPI
        await new Promise((r) => setTimeout(r, 420));
        return { cloudSynced, guestMode, nextAddons };
    }

    async function applyDraftChanges(spotlightMode = "auto") {
        if (!alive) return;
        pendingConfirm = null;
        modalBusy = true;
        modalStatus = { type: "info", text: "Syncing with your Stremio account..." };
        renderModal();

        const intendedOrderSnapshot = buildOrderEntriesFromGroups(draftAddons);

        try {
            const groupByUrl = new Map();
            const groupOrder = [];
            for (const g of draftAddons) {
                const k = normalizeUrl(g.transportUrl);
                groupByUrl.set(k, g);
                groupOrder.push(k);
            }

            const { cloudSynced, guestMode } = await syncUpdatedCollection(async (baseAddons) => {
                // 1. Update ONLY catalog addons the user actually modified (`addonDirty`)
                const updated = baseAddons.map((addon) => {
                    const g = groupByUrl.get(normalizeUrl(addon.transportUrl));
                    if (!g || !g.addonDirty) return addon;
                    return {
                        ...addon,
                        manifest: buildUpdatedAddonManifest(addon, g),
                    };
                });

                // 2. Reorder catalog addon slots only when group order was changed
                if (groupOrderDirty) {
                    const catalogIndices = [];
                    const catalogMap = new Map();
                    for (let i = 0; i < updated.length; i++) {
                        const k = normalizeUrl(updated[i].transportUrl);
                        if (groupByUrl.has(k)) {
                            catalogIndices.push(i);
                            catalogMap.set(k, updated[i]);
                        }
                    }
                    const orderedCatalogAddons = [];
                    for (const k of groupOrder) {
                        if (catalogMap.has(k)) {
                            orderedCatalogAddons.push(catalogMap.get(k));
                            catalogMap.delete(k);
                        }
                    }
                    for (const leftover of catalogMap.values()) orderedCatalogAddons.push(leftover);

                    for (let j = 0; j < catalogIndices.length && j < orderedCatalogAddons.length; j++) {
                        updated[catalogIndices[j]] = orderedCatalogAddons[j];
                    }
                }
                return updated;
            }, spotlightMode);

            if (!alive) return;
            await loadDraftState();
            if (!alive) return;

            if (guestMode) {
                // Guest mode cannot persist addon-slot order in Stremio Core, so preserve user's visual row order locally
                saveBoardRowOrderEntries(intendedOrderSnapshot);
            } else {
                saveBoardRowOrderFromDraft();
            }
            applyBoardRowOrderNow();

            const totalActive = countDraftActiveRows();
            modalStatus = {
                type: "ok",
                text: cloudSynced
                    ? `Synced to Stremio Cloud — ${totalActive} active row${totalActive === 1 ? "" : "s"} on Board & Spotlight.`
                    : `Applied locally (Guest mode — sign in to sync row order across devices; ${totalActive} active row${totalActive === 1 ? "" : "s"}).`,
            };
            refreshSettingsRowCountAfterSync(totalActive);
        } catch (err) {
            if (!alive) return;
            modalStatus = { type: "err", text: err?.message || "Failed to sync catalogs." };
        } finally {
            if (!alive) return;
            modalBusy = false;
            renderModal();
        }
    }

    async function installCatalogAddon(manifestUrl, packName) {
        if (!alive) return;
        const cleanUrl = String(manifestUrl || "").trim();
        if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
            modalStatus = { type: "err", text: "Please enter a valid http(s)://.../manifest.json URL." };
            renderModal();
            return;
        }

        pendingConfirm = null;
        modalBusy = true;
        modalStatus = { type: "info", text: `Fetching ${packName || "catalog addon"} manifest...` };
        renderModal();

        try {
            const res = await fetch(cleanUrl, { cache: "no-store" });
            if (!alive) return;
            if (!res.ok) throw new Error(`Manifest returned HTTP ${res.status}`);
            const manifest = await res.json();
            if (!alive) return;
            if (!manifest || !manifest.id || !manifest.name) {
                throw new Error("Invalid Stremio addon manifest.");
            }
            if (!Array.isArray(manifest.catalogs) || !manifest.catalogs.length) {
                throw new Error(`"${manifest.name}" does not provide any catalogs.`);
            }

            rememberAddonCatalogs(cleanUrl, manifest.catalogs);

            const { cloudSynced } = await syncUpdatedCollection(async (baseAddons) => {
                const existsIdx = baseAddons.findIndex(
                    (a) =>
                        normalizeUrl(a.transportUrl) === normalizeUrl(cleanUrl) ||
                        (a.manifest && a.manifest.id === manifest.id)
                );
                const entry = {
                    transportUrl: cleanUrl,
                    transportName: "",
                    manifest,
                    flags: { official: false, protected: false },
                };
                if (existsIdx >= 0) {
                    baseAddons[existsIdx] = entry;
                } else {
                    baseAddons.push(entry);
                }
                return baseAddons;
            }, "keep");

            if (!alive) return;
            customUrlInput = "";
            await loadDraftState();
            if (!alive) return;
            saveBoardRowOrderFromDraft();
            applyBoardRowOrderNow();
            modalTab = "rows";
            modalStatus = {
                type: "ok",
                text: `Added ${manifest.name} (${manifest.catalogs.filter(isBoardCatalog).length} rows)${cloudSynced ? " and synced to Stremio Cloud" : " locally (Guest mode)"}. Toggle any row below.`,
            };
            refreshSettingsRowCountAfterSync(countDraftActiveRows());
        } catch (err) {
            if (!alive) return;
            modalStatus = { type: "err", text: err?.message || "Could not install catalog addon." };
        } finally {
            if (!alive) return;
            modalBusy = false;
            renderModal();
        }
    }

    async function removeCatalogAddon(transportUrl, addonName) {
        if (!alive) return;
        pendingConfirm = null;
        modalBusy = true;
        modalStatus = { type: "info", text: `Removing ${addonName}...` };
        renderModal();

        try {
            const { cloudSynced } = await syncUpdatedCollection(async (baseAddons) => {
                return baseAddons.filter((a) => normalizeUrl(a.transportUrl) !== normalizeUrl(transportUrl));
            }, "auto");
            if (!alive) return;
            await loadDraftState();
            if (!alive) return;
            saveBoardRowOrderFromDraft();
            applyBoardRowOrderNow();
            modalStatus = {
                type: "ok",
                text: cloudSynced
                    ? `Removed ${addonName} from your Stremio account.`
                    : `Removed ${addonName} locally (Guest mode).`,
            };
            refreshSettingsRowCountAfterSync(countDraftActiveRows());
        } catch (err) {
            if (!alive) return;
            modalStatus = { type: "err", text: err?.message || "Failed to remove addon." };
        } finally {
            if (!alive) return;
            modalBusy = false;
            renderModal();
        }
    }

    async function restoreOfficialCinemeta() {
        if (!alive) return;
        pendingConfirm = null;
        modalBusy = true;
        modalStatus = { type: "info", text: "Restoring official Cinemeta factory manifest..." };
        renderModal();

        try {
            officialCinemetaManifestCache = null;
            const fresh = await fetchOfficialCinemetaManifest();
            if (!alive) return;
            if (!fresh) throw new Error("Could not reach v3-cinemeta.strem.io.");

            const { cloudSynced } = await syncUpdatedCollection(async (baseAddons) => {
                return baseAddons.map((a) => (isCinemetaAddon(a) ? { ...a, manifest: fresh } : a));
            }, "reset");

            if (!alive) return;
            try { localStorage.removeItem(ORDER_KEY); } catch {}
            clearBoardRowOrderStyles();
            await loadDraftState();
            if (!alive) return;
            modalStatus = {
                type: "ok",
                text: cloudSynced
                    ? "Restored official factory Cinemeta manifest."
                    : "Restored official factory Cinemeta manifest locally (Guest mode).",
            };
            refreshSettingsRowCountAfterSync(countDraftActiveRows());
        } catch (err) {
            if (!alive) return;
            modalStatus = { type: "err", text: err?.message || "Failed to restore Cinemeta." };
        } finally {
            if (!alive) return;
            modalBusy = false;
            renderModal();
        }
    }

    function runWithDirtyGuard(actionLabel, fn) {
        if (dirty) {
            pendingConfirm = {
                text: `You have unsaved row changes. ${actionLabel} will discard them — continue?`,
                run: fn,
            };
            renderModal();
            return;
        }
        fn();
    }

    function applyCinemetaPreset(presetKey) {
        const cm = draftAddons.find((g) => g.isCinemeta);
        if (!cm) return;

        let enabledKeys = [];
        if (presetKey === "new-only") {
            enabledKeys = ["series:year", "movie:year"];
        } else if (presetKey === "new-popular") {
            enabledKeys = ["series:year", "movie:year", "series:top", "movie:top"];
        } else if (presetKey === "all-6") {
            enabledKeys = ["series:year", "movie:year", "series:top", "movie:top", "series:imdbRating", "movie:imdbRating"];
        }

        const enabledSet = new Set(enabledKeys);
        const nextRows = [];
        for (const k of enabledKeys) {
            const existing = cm.rows.find((r) => r.key === k);
            if (existing) nextRows.push({ ...existing, enabled: true });
        }
        for (const r of cm.rows) {
            if (!enabledSet.has(r.key)) {
                nextRows.push({ ...r, enabled: false });
            }
        }
        cm.rows = nextRows;
        cm.addonDirty = true;
        dirty = true;
        pendingConfirm = null;
        modalStatus = {
            type: "info",
            text: `Preset staged (${enabledKeys.length} Cinemeta rows). Click "Apply & Sync" to save officially to Stremio.`,
        };
        renderModal();
    }

    function countDraftActiveRows() {
        let n = 0;
        for (const g of draftAddons) {
            for (const r of g.rows) {
                if (r.enabled) n++;
            }
        }
        return n;
    }

    // ========================================================================
    // SHADOW DOM MODAL UI (STREMIO BLUEBERRY GLASS — POPUPPANELS COMPATIBLE)
    // ========================================================================
    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function getModalCss() {
        return `
            :host {
                all: initial;
                position: fixed;
                inset: 0;
                z-index: 2147483000;
                font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                color: #f4f4f8;
                -webkit-font-smoothing: antialiased;
            }
            *, *::before, *::after { box-sizing: border-box; }
            .backdrop {
                position: fixed;
                inset: 0;
                background: rgba(6, 5, 14, 0.62);
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 24px;
                animation: bcFade 180ms ease-out;
            }
            @keyframes bcFade { from { opacity: 0; } to { opacity: 1; } }
            @keyframes bcPop { from { opacity: 0; transform: translateY(14px) scale(0.975); } to { opacity: 1; transform: translateY(0) scale(1); } }
            .dialog {
                width: min(760px, 90vw);
                max-height: min(760px, 84vh);
                display: flex;
                flex-direction: column;
                border-radius: 22px;
                background:
                    radial-gradient(460px 160px at 50% 0%, rgba(123, 91, 245, 0.2), transparent 72%),
                    #131125;
                border: 1px solid rgba(167, 139, 250, 0.22);
                box-shadow: 0 32px 90px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
                overflow: hidden;
                animation: bcPop 220ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            .hd {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 14px;
                padding: 20px 24px 16px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            }
            .hd-left { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
            .title { font-size: 18px; font-weight: 700; color: #ffffff; letter-spacing: -0.01em; }
            .sub { font-size: 12.5px; color: rgba(255, 255, 255, 0.56); }
            .close-btn {
                width: 34px; height: 34px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.09);
                background: rgba(255, 255, 255, 0.05); color: rgba(255, 255, 255, 0.72);
                display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
                transition: background 140ms ease, color 140ms ease;
                flex: none;
            }
            .close-btn:hover { background: rgba(255, 255, 255, 0.12); color: #ffffff; }

            .toolbar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 12px 24px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.06);
                flex-wrap: wrap;
            }
            .tabs {
                display: inline-flex; gap: 4px; padding: 3px; border-radius: 11px;
                background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.08);
            }
            .tab {
                border: 0; border-radius: 8px; padding: 6px 14px; background: transparent;
                color: rgba(255, 255, 255, 0.62); font-size: 12.5px; font-weight: 600; font-family: inherit;
                cursor: pointer; transition: background 140ms ease, color 140ms ease;
                display: inline-flex; align-items: center; gap: 6px;
            }
            .tab:hover:not(.active) { color: #fff; background: rgba(255, 255, 255, 0.06); }
            .tab.active { background: #7b5bf5; color: #fff; box-shadow: 0 3px 12px rgba(123, 91, 245, 0.36); }
            .pill-cnt {
                font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
                background: rgba(255, 255, 255, 0.16); color: #fff;
            }

            .presets { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
            .preset-btn {
                border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.05);
                color: rgba(255, 255, 255, 0.84); font-size: 11.5px; font-weight: 600; font-family: inherit;
                padding: 5px 10px; border-radius: 999px; cursor: pointer;
                transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
            }
            .preset-btn:hover:not(:disabled) { background: rgba(123, 91, 245, 0.22); border-color: rgba(167, 139, 250, 0.45); color: #fff; }
            .preset-btn.accent { background: rgba(123, 91, 245, 0.2); border-color: rgba(167, 139, 250, 0.45); color: #ede9fe; }
            .preset-btn:disabled { opacity: 0.45; cursor: not-allowed; }

            .status-bar {
                margin: 12px 24px 0;
                padding: 10px 14px;
                border-radius: 12px;
                font-size: 12.5px;
                font-weight: 500;
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .status-bar.ok { background: rgba(34, 197, 94, 0.14); border: 1px solid rgba(34, 197, 94, 0.34); color: #bbf7d0; }
            .status-bar.err { background: rgba(239, 68, 68, 0.14); border: 1px solid rgba(239, 68, 68, 0.34); color: #fecaca; }
            .status-bar.info { background: rgba(123, 91, 245, 0.16); border: 1px solid rgba(167, 139, 250, 0.34); color: #ddd6fe; }
            .status-bar.warn {
                background: rgba(245, 158, 11, 0.15);
                border: 1px solid rgba(251, 191, 36, 0.42);
                color: #fde68a;
                justify-content: space-between;
                flex-wrap: wrap;
            }
            .confirm-acts { display: inline-flex; align-items: center; gap: 6px; flex: none; }

            .body {
                flex: 1 1 auto;
                min-height: 0;
                overflow-y: auto;
                padding: 16px 24px 20px;
                display: flex;
                flex-direction: column;
                gap: 18px;
                scrollbar-width: none;
            }
            .body::-webkit-scrollbar { display: none; }

            .group {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .group-hd {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 0 2px;
            }
            .group-title-wrap { display: flex; align-items: center; gap: 8px; }
            .group-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: rgba(255, 255, 255, 0.65); }
            .group-badge {
                font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
                background: rgba(123, 91, 245, 0.18); color: #c4b5fd;
            }
            .group-acts { display: flex; align-items: center; gap: 6px; }
            .mini-btn {
                border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.045);
                color: rgba(255, 255, 255, 0.72); border-radius: 8px; padding: 4px 8px;
                font-size: 11.5px; font-weight: 600; font-family: inherit; cursor: pointer;
                transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
            }
            .mini-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.11); color: #fff; }
            .mini-btn.danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.18); border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }
            .mini-btn:disabled { opacity: 0.35; cursor: not-allowed; }

            .row-list { display: flex; flex-direction: column; gap: 7px; position: relative; }
            .row-card {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 11px 14px;
                border-radius: 13px;
                background: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.075);
                transition: border-color 150ms ease, background 150ms ease, opacity 150ms ease, box-shadow 150ms ease;
                cursor: grab;
                user-select: none;
                touch-action: none;
            }
            .row-card:active { cursor: grabbing; }
            .row-card.on {
                background: rgba(123, 91, 245, 0.09);
                border-color: rgba(167, 139, 250, 0.28);
            }
            .row-card.off { opacity: 0.62; }
            .row-card:hover { opacity: 1; border-color: rgba(167, 139, 250, 0.38); }
            .row-card:focus-visible {
                opacity: 1;
                outline: 2px solid #a78bfa;
                outline-offset: 2px;
                border-color: rgba(167, 139, 250, 0.65);
            }
            .row-card.bc-placeholder {
                opacity: 0.25 !important;
                background: rgba(123, 91, 245, 0.08) !important;
                border: 1.5px dashed rgba(167, 139, 250, 0.6) !important;
                box-shadow: none !important;
            }
            .row-card.bc-drag-ghost {
                position: fixed !important;
                z-index: 2147483600 !important;
                pointer-events: none !important;
                opacity: 0.98 !important;
                background: #1b1736 !important;
                border: 1.5px solid rgba(167, 139, 250, 0.85) !important;
                box-shadow: 0 20px 48px rgba(0, 0, 0, 0.68), 0 0 24px rgba(123, 91, 245, 0.42) !important;
                transform: scale(1.025);
                transition: box-shadow 160ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1) !important;
                will-change: transform, top;
            }

            .drag-handle {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 18px;
                height: 24px;
                color: rgba(255, 255, 255, 0.34);
                flex: none;
                cursor: grab;
                transition: color 140ms ease;
            }
            .row-card:hover .drag-handle { color: rgba(196, 181, 253, 0.85); }

            .row-left { display: flex; align-items: center; gap: 11px; min-width: 0; flex: 1; }
            .dot {
                width: 8px; height: 8px; border-radius: 50%; flex: none;
                background: rgba(255, 255, 255, 0.22);
            }
            .dot.on { background: #34d399; box-shadow: 0 0 8px rgba(52, 211, 153, 0.55); }
            .row-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
            .row-name-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
            .row-name { font-size: 13.5px; font-weight: 600; color: #ffffff; }
            .type-tag {
                font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
                padding: 2px 6px; border-radius: 6px;
                background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.7);
            }
            .type-tag.series { background: rgba(123, 91, 245, 0.24); color: #d8b4fe; }
            .type-tag.movie { background: rgba(56, 189, 248, 0.18); color: #bae6fd; }
            .type-tag.anime { background: rgba(244, 114, 182, 0.2); color: #fbcfe8; }
            .row-desc { font-size: 11.5px; color: rgba(255, 255, 255, 0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

            .row-right { display: flex; align-items: center; gap: 8px; flex: none; }
            .order-btns { display: inline-flex; gap: 3px; }
            .ord-btn {
                width: 26px; height: 26px; border-radius: 7px;
                border: 1px solid rgba(255, 255, 255, 0.09); background: rgba(255, 255, 255, 0.04);
                color: rgba(255, 255, 255, 0.72); display: inline-flex; align-items: center; justify-content: center;
                cursor: pointer; padding: 0; font-size: 12px;
                transition: background 120ms ease, color 120ms ease;
            }
            .ord-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.14); color: #fff; }
            .ord-btn:disabled { opacity: 0.28; cursor: not-allowed; }

            .sw {
                position: relative; width: 42px; height: 24px; border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.12);
                cursor: pointer; padding: 0; transition: background 160ms ease, border-color 160ms ease;
                flex: none;
            }
            .sw::after {
                content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px;
                border-radius: 50%; background: #fff; box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
                transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            .sw.on { background: #7b5bf5; border-color: rgba(167, 139, 250, 0.55); }
            .sw.on::after { transform: translateX(18px); }
            .sw:disabled { opacity: 0.45; cursor: wait; }

            /* Add Packs tab */
            .pack-card {
                display: flex; align-items: center; justify-content: space-between; gap: 14px;
                padding: 14px 16px; border-radius: 14px;
                background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.08);
            }
            .pack-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
            .pack-title-row { display: flex; align-items: center; gap: 8px; }
            .pack-title { font-size: 14px; font-weight: 700; color: #fff; }
            .pack-desc { font-size: 12px; color: rgba(255, 255, 255, 0.58); line-height: 1.45; }

            .custom-box {
                display: flex; flex-direction: column; gap: 8px;
                padding: 14px 16px; border-radius: 14px;
                background: rgba(255, 255, 255, 0.03); border: 1px dashed rgba(255, 255, 255, 0.14);
            }
            .custom-row { display: flex; gap: 8px; }
            .url-input {
                flex: 1; min-width: 0; height: 38px; padding: 0 12px; border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(0, 0, 0, 0.25);
                color: #fff; font-size: 13px; font-family: inherit; outline: none;
            }
            .url-input:focus { border-color: #7b5bf5; }
            .url-input::placeholder { color: rgba(255, 255, 255, 0.36); }

            .ft {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 14px 24px 18px;
                border-top: 1px solid rgba(255, 255, 255, 0.07);
                background: rgba(0, 0, 0, 0.16);
                flex-wrap: wrap;
            }
            .ft-check {
                display: inline-flex; align-items: center; gap: 8px;
                font-size: 12px; color: rgba(255, 255, 255, 0.72); cursor: pointer; user-select: none;
            }
            .ft-check input { accent-color: #7b5bf5; width: 15px; height: 15px; cursor: pointer; }
            .ft-acts { display: flex; align-items: center; gap: 8px; }

            .btn {
                border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.06);
                color: #fff; font-size: 13px; font-weight: 600; font-family: inherit;
                padding: 8px 16px; border-radius: 10px; cursor: pointer;
                transition: background 140ms ease, border-color 140ms ease, opacity 140ms ease;
                display: inline-flex; align-items: center; gap: 6px;
            }
            .btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); }
            .btn.primary {
                background: #7b5bf5; border-color: rgba(167, 139, 250, 0.55);
                box-shadow: 0 6px 20px rgba(123, 91, 245, 0.35);
            }
            .btn.primary:hover:not(:disabled) { background: #8a6df8; }
            .btn:disabled { opacity: 0.45; cursor: not-allowed; }
        `;
    }

    function renderRowsTabHtml() {
        if (!draftAddons.length) {
            return `<div style="text-align:center;padding:36px 12px;color:rgba(255,255,255,0.55);font-size:13px;">Loading your Stremio catalogs...</div>`;
        }

        return draftAddons
            .map((g, gIdx) => {
                const activeCount = g.rows.filter((r) => r.enabled).length;
                const rowsHtml = g.rows
                    .map((r, rIdx) => {
                        const typeCls = r.type === "series" ? "series" : r.type === "movie" ? "movie" : r.type === "anime" ? "anime" : "";
                        return `
                            <div class="row-card ${r.enabled ? "on" : "off"}" tabindex="0" aria-label="${escapeHtml(r.label)} — press Up or Down arrows to reorder" data-bc-drag-row="1" data-bc-gi="${gIdx}" data-bc-ri="${rIdx}" data-bc-key="${escapeHtml(r.key)}">
                                <div class="row-left">
                                    <span class="drag-handle" title="Drag or use ↑ / ↓ arrow keys to reorder">
                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                            <circle cx="5.5" cy="3.5" r="1.3"/><circle cx="10.5" cy="3.5" r="1.3"/>
                                            <circle cx="5.5" cy="8" r="1.3"/><circle cx="10.5" cy="8" r="1.3"/>
                                            <circle cx="5.5" cy="12.5" r="1.3"/><circle cx="10.5" cy="12.5" r="1.3"/>
                                        </svg>
                                    </span>
                                    <span class="dot ${r.enabled ? "on" : ""}"></span>
                                    <div class="row-info">
                                        <div class="row-name-line">
                                            <span class="row-name">${escapeHtml(r.label)}</span>
                                            <span class="type-tag ${typeCls}">${escapeHtml(r.type)}</span>
                                        </div>
                                        <div class="row-desc">${escapeHtml(r.desc)}</div>
                                    </div>
                                </div>
                                <div class="row-right">
                                    ${
                                        g.rows.length > 1
                                            ? `<div class="order-btns">
                                                   <button type="button" class="ord-btn" data-bc-move-row="${gIdx}:${rIdx}:-1" ${rIdx === 0 || modalBusy ? "disabled" : ""} title="Move row up" aria-label="Move ${escapeHtml(r.label)} up">↑</button>
                                                   <button type="button" class="ord-btn" data-bc-move-row="${gIdx}:${rIdx}:1" ${rIdx === g.rows.length - 1 || modalBusy ? "disabled" : ""} title="Move row down" aria-label="Move ${escapeHtml(r.label)} down">↓</button>
                                               </div>`
                                            : ""
                                    }
                                    <button type="button" class="sw ${r.enabled ? "on" : ""}" data-bc-toggle-row="${gIdx}:${rIdx}" ${modalBusy ? "disabled" : ""} title="${r.enabled ? "Hide from Board & Spotlight" : "Show on Board & Spotlight"}" aria-label="${r.enabled ? "Hide" : "Show"} ${escapeHtml(r.label)}"></button>
                                </div>
                            </div>
                        `;
                    })
                    .join("");

                return `
                    <div class="group">
                        <div class="group-hd">
                            <div class="group-title-wrap">
                                <span class="group-title">${escapeHtml(g.addonName)}</span>
                                <span class="group-badge">${activeCount} / ${g.rows.length} active</span>
                            </div>
                            <div class="group-acts">
                                ${
                                    draftAddons.length > 1
                                        ? `<button type="button" class="mini-btn" data-bc-move-group="${gIdx}:-1" ${gIdx === 0 || modalBusy ? "disabled" : ""} title="Move addon up">↑</button>
                                           <button type="button" class="mini-btn" data-bc-move-group="${gIdx}:1" ${gIdx === draftAddons.length - 1 || modalBusy ? "disabled" : ""} title="Move addon down">↓</button>`
                                        : ""
                                }
                                ${
                                    g.isCinemeta
                                        ? `<button type="button" class="mini-btn" data-bc-reset-cinemeta="1" ${modalBusy ? "disabled" : ""}>Reset Factory</button>`
                                        : `<button type="button" class="mini-btn danger" data-bc-remove-addon="${escapeHtml(g.transportUrl)}" data-bc-remove-name="${escapeHtml(g.addonName)}" ${modalBusy ? "disabled" : ""}>Remove</button>`
                                }
                            </div>
                        </div>
                        <div class="row-list">${rowsHtml}</div>
                    </div>
                `;
            })
            .join("");
    }

    function renderAddTabHtml() {
        const installedIds = new Set(draftAddons.map((g) => g.addonId));
        const installedUrls = new Set(draftAddons.map((g) => normalizeUrl(g.transportUrl)));

        const packsHtml = CURATED_PACKS.map((p) => {
            const isInstalled = installedIds.has(p.id) || installedUrls.has(normalizeUrl(p.transportUrl));
            return `
                <div class="pack-card">
                    <div class="pack-meta">
                        <div class="pack-title-row">
                            <span class="pack-title">${escapeHtml(p.name)}</span>
                            <span class="group-badge">${escapeHtml(p.badge)}</span>
                        </div>
                        <div class="pack-desc">${escapeHtml(p.description)}</div>
                    </div>
                    <button type="button" class="btn ${isInstalled ? "" : "primary"}" data-bc-install-pack="${escapeHtml(p.transportUrl)}" data-bc-pack-name="${escapeHtml(p.name)}" ${modalBusy ? "disabled" : ""}>
                        ${isInstalled ? "Re-sync" : "+ Add Pack"}
                    </button>
                </div>
            `;
        }).join("");

        return `
            <div class="group">
                <div class="group-hd">
                    <div class="group-title-wrap">
                        <span class="group-title">Official Catalog Packs</span>
                        <span class="group-badge">Works on Board + Spotlight</span>
                    </div>
                </div>
                ${packsHtml}
            </div>
            <div class="custom-box">
                <div class="pack-title" style="font-size:13px;">Add Any Official Stremio Catalog Addon</div>
                <div class="pack-desc">Paste a manifest.json URL (TMDB, Trakt Lists, MDBList, CyberFlix, etc.) to add its rows to Board & Spotlight.</div>
                <div class="custom-row">
                    <input id="bc-custom-url" class="url-input" type="url" placeholder="https://.../manifest.json" value="${escapeHtml(customUrlInput)}" ${modalBusy ? "disabled" : ""} />
                    <button type="button" class="btn primary" data-bc-install-custom="1" ${modalBusy ? "disabled" : ""}>Add</button>
                </div>
            </div>
        `;
    }

    function ensureModalHost() {
        let host = document.getElementById(HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = HOST_ID;
            // role="dialog" + aria-modal="true" tells PopupPanels v2.5.3 to automatically tuck the top switcher bar behind us!
            host.setAttribute("role", "dialog");
            host.setAttribute("aria-modal", "true");
            host.setAttribute("aria-label", "Board & Spotlight Catalogs");
            document.body.appendChild(host);
        }
        return host.shadowRoot || host.attachShadow({ mode: "open" });
    }

    function renderModal(focusRowSelector) {
        if (!alive || !modalOpen) {
            if (activeDragCancel) activeDragCancel(false);
            document.getElementById(HOST_ID)?.remove();
            return;
        }
        if (activeDragCancel) activeDragCancel(false);
        const shadow = ensureModalHost();
        const activeCount = countDraftActiveRows();

        const confirmHtml = pendingConfirm
            ? `<div class="status-bar warn">
                   <span>${escapeHtml(pendingConfirm.text)}</span>
                   <div class="confirm-acts">
                       <button type="button" class="mini-btn" data-bc-confirm-cancel="1">Cancel</button>
                       <button type="button" class="mini-btn danger" data-bc-confirm-proceed="1">Discard &amp; Continue</button>
                   </div>
               </div>`
            : "";

        const statusHtml = modalStatus
            ? `<div class="status-bar ${modalStatus.type}">${escapeHtml(modalStatus.text)}</div>`
            : "";

        shadow.innerHTML = `
            <style>${getModalCss()}</style>
            <div class="backdrop" id="bc-backdrop">
                <div class="dialog" id="bc-dialog">
                    <div class="hd">
                        <div class="hd-left">
                            <div class="title">Board & Spotlight Catalogs</div>
                            <div class="sub">Official Stremio catalogs synced directly to your account — works natively on Home Board & Spotlight</div>
                        </div>
                        <button type="button" class="close-btn" data-bc-close="1" title="Close">✕</button>
                    </div>
                    <div class="toolbar">
                        <div class="tabs">
                            <button type="button" class="tab ${modalTab === "rows" ? "active" : ""}" data-bc-tab="rows">
                                My Board Rows <span class="pill-cnt">${activeCount}</span>
                            </button>
                            <button type="button" class="tab ${modalTab === "add" ? "active" : ""}" data-bc-tab="add">
                                + Add More Rows
                            </button>
                        </div>
                        ${
                            modalTab === "rows"
                                ? `<div class="presets">
                                       <button type="button" class="preset-btn accent" data-bc-preset="new-only" ${modalBusy ? "disabled" : ""}>New Only (2)</button>
                                       <button type="button" class="preset-btn" data-bc-preset="new-popular" ${modalBusy ? "disabled" : ""}>New + Popular (4)</button>
                                       <button type="button" class="preset-btn" data-bc-preset="all-6" ${modalBusy ? "disabled" : ""}>All Cinemeta (6)</button>
                                   </div>`
                                : ""
                        }
                    </div>
                    ${confirmHtml}
                    ${statusHtml}
                    <div class="body" id="bc-body">
                        ${modalTab === "rows" ? renderRowsTabHtml() : renderAddTabHtml()}
                    </div>
                    <div class="ft">
                        <label class="ft-check">
                            <input type="checkbox" id="bc-sync-spotlight" ${autoSyncSpotlight ? "checked" : ""} />
                            <span>Auto-update Spotlight if a pinned catalog is hidden</span>
                        </label>
                        <div class="ft-acts">
                            <button type="button" class="btn" data-bc-close="1">Close</button>
                            ${
                                modalTab === "rows"
                                    ? `<button type="button" class="btn primary" data-bc-apply="1" ${modalBusy || !dirty ? "disabled" : ""}>
                                           ${modalBusy ? "Syncing..." : dirty ? "Apply & Sync" : "Synced"}
                                       </button>`
                                    : ""
                            }
                        </div>
                    </div>
                </div>
            </div>
        `;

        bindModalEvents(shadow);
        if (focusRowSelector) {
            const toFocus = shadow.querySelector(focusRowSelector);
            if (toFocus && typeof toFocus.focus === "function") toFocus.focus();
        }
    }

    function bindModalEvents(shadow) {
        const backdrop = shadow.getElementById("bc-backdrop");
        if (backdrop) {
            backdrop.addEventListener("mousedown", (e) => {
                backdropDown = e.target === backdrop;
            });
            backdrop.addEventListener("click", (e) => {
                if (e.target === backdrop && backdropDown && !modalBusy) {
                    closeModal();
                }
                backdropDown = false;
            });
        }

        const syncCb = shadow.getElementById("bc-sync-spotlight");
        if (syncCb) {
            syncCb.addEventListener("change", () => {
                autoSyncSpotlight = Boolean(syncCb.checked);
            });
        }

        const urlInput = shadow.getElementById("bc-custom-url");
        if (urlInput) {
            urlInput.addEventListener("input", () => {
                customUrlInput = urlInput.value;
            });
            urlInput.addEventListener("keydown", (e) => {
                if (e.key !== "Escape") e.stopPropagation();
                if (e.key === "Enter" && !modalBusy) {
                    e.preventDefault();
                    void installCatalogAddon(customUrlInput, "custom catalog addon");
                }
            });
        }

        const dialog = shadow.getElementById("bc-dialog");
        const bodyEl = shadow.getElementById("bc-body");

        // Accessible keyboard reorder when a row card is focused (ArrowUp / ArrowDown)
        dialog?.addEventListener("keydown", (e) => {
            if (modalBusy || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
            const target = e.target;
            if (!(target instanceof HTMLElement) || !target.matches('[data-bc-drag-row="1"]')) return;
            const gi = Number(target.getAttribute("data-bc-gi"));
            const ri = Number(target.getAttribute("data-bc-ri"));
            const dir = e.key === "ArrowUp" ? -1 : 1;
            const group = draftAddons[gi];
            const rows = group?.rows;
            const ni = ri + dir;
            if (!rows || ni < 0 || ni >= rows.length) return;
            e.preventDefault();
            e.stopPropagation();
            const movedKey = rows[ri].key;
            const [item] = rows.splice(ri, 1);
            rows.splice(ni, 0, item);
            group.addonDirty = true;
            dirty = true;
            pendingConfirm = null;
            modalStatus = null;
            renderModal(`[data-bc-drag-row="1"][data-bc-gi="${gi}"][data-bc-key="${CSS.escape(movedKey)}"]`);
        });

        // Smooth FLIP Pointer-Events Drag & Drop for catalog rows with edge auto-scroll & Escape cancel
        dialog?.addEventListener("pointerdown", (e) => {
            if (modalBusy || e.button !== 0) return;
            const target = e.target;
            if (!target || typeof target.closest !== "function") return;
            if (target.closest("button, input, a, .sw")) return;

            const card = target.closest('[data-bc-drag-row="1"]');
            if (!card) return;
            const list = card.parentElement;
            if (!list) return;

            const gi = Number(card.getAttribute("data-bc-gi"));
            const group = draftAddons[gi];
            if (!group || group.rows.length < 2) return;

            const startX = e.clientX;
            const startY = e.clientY;
            let lastClientY = startY;
            let dragging = false;
            let ghost = null;
            let originRect = null;
            const initialIdx = Array.from(list.children).indexOf(card);
            const initialRowsSnapshot = group.rows.slice();
            let currentIdx = initialIdx;
            let movedOrder = false;
            let autoScrollRaf = 0;
            let finishTimer = null;

            const syncRowDomIndices = () => {
                const updatedChildren = Array.from(list.children);
                const len = updatedChildren.length;
                updatedChildren.forEach((el, idx) => {
                    el.setAttribute("data-bc-ri", String(idx));
                    const sw = el.querySelector("[data-bc-toggle-row]");
                    if (sw) sw.setAttribute("data-bc-toggle-row", `${gi}:${idx}`);
                    const upBtn = el.querySelector('[data-bc-move-row$=":-1"]');
                    if (upBtn) {
                        upBtn.setAttribute("data-bc-move-row", `${gi}:${idx}:-1`);
                        upBtn.disabled = idx === 0 || modalBusy;
                    }
                    const dnBtn = el.querySelector('[data-bc-move-row$=":1"]');
                    if (dnBtn) {
                        dnBtn.setAttribute("data-bc-move-row", `${gi}:${idx}:1`);
                        dnBtn.disabled = idx === len - 1 || modalBusy;
                    }
                });
            };

            const clearFlipStyles = (el) => {
                if (el._bcFlipTimer) {
                    clearTimeout(el._bcFlipTimer);
                    el._bcFlipTimer = null;
                }
                el.style.transition = "";
                el.style.transform = "";
            };

            const animateSwap = (nextIdx) => {
                const siblings = Array.from(list.children);
                const beforeRects = new Map();
                for (const el of siblings) {
                    if (el !== card) beforeRects.set(el, el.getBoundingClientRect());
                }

                // Move in data array
                const [item] = group.rows.splice(currentIdx, 1);
                group.rows.splice(nextIdx, 0, item);

                // Move in DOM
                const refNode = nextIdx > currentIdx ? siblings[nextIdx].nextSibling : siblings[nextIdx];
                list.insertBefore(card, refNode);
                currentIdx = nextIdx;
                movedOrder = currentIdx !== initialIdx;

                syncRowDomIndices();

                // FLIP animate displaced siblings smoothly and clear inline styles cleanly afterwards
                const updatedChildren = Array.from(list.children);
                for (const el of updatedChildren) {
                    if (el === card) continue;
                    const before = beforeRects.get(el);
                    if (!before) continue;
                    const after = el.getBoundingClientRect();
                    const dy = before.top - after.top;
                    if (Math.abs(dy) > 0.5) {
                        if (el._bcFlipTimer) {
                            clearTimeout(el._bcFlipTimer);
                            el._bcFlipTimer = null;
                        }
                        el.style.transition = "none";
                        el.style.transform = `translate3d(0, ${dy}px, 0)`;
                        void el.offsetHeight;
                        el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
                        el.style.transform = "translate3d(0, 0, 0)";
                        const onEnd = (ev) => {
                            if (ev && ev.propertyName && ev.propertyName !== "transform") return;
                            clearFlipStyles(el);
                        };
                        el.addEventListener("transitionend", onEnd, { once: true });
                        el._bcFlipTimer = setTimeout(() => {
                            el.removeEventListener("transitionend", onEnd);
                            clearFlipStyles(el);
                        }, 240);
                    }
                }
            };

            const evaluateSwapAtPointer = () => {
                if (!ghost || !originRect) return;
                const dy = lastClientY - startY;
                ghost.style.top = `${originRect.top + dy}px`;
                const ghostMidY = originRect.top + dy + originRect.height / 2;
                const siblings = Array.from(list.children);
                for (let idx = 0; idx < siblings.length; idx++) {
                    if (idx === currentIdx) continue;
                    const r = siblings[idx].getBoundingClientRect();
                    const mid = r.top + r.height / 2;
                    if (idx < currentIdx && ghostMidY < mid) {
                        animateSwap(idx);
                        break;
                    }
                    if (idx > currentIdx && ghostMidY > mid) {
                        animateSwap(idx);
                        break;
                    }
                }
            };

            const stopAutoScroll = () => {
                if (autoScrollRaf) {
                    cancelAnimationFrame(autoScrollRaf);
                    autoScrollRaf = 0;
                }
            };

            const stepAutoScroll = () => {
                autoScrollRaf = 0;
                if (!dragging || !bodyEl || !alive) return;
                const rect = bodyEl.getBoundingClientRect();
                const edgeZone = 54;
                let delta = 0;
                if (lastClientY < rect.top + edgeZone && bodyEl.scrollTop > 0) {
                    const ratio = Math.min(1, (rect.top + edgeZone - lastClientY) / edgeZone);
                    delta = -Math.ceil(4 + ratio * 12);
                } else if (
                    lastClientY > rect.bottom - edgeZone &&
                    bodyEl.scrollTop + bodyEl.clientHeight < bodyEl.scrollHeight
                ) {
                    const ratio = Math.min(1, (lastClientY - (rect.bottom - edgeZone)) / edgeZone);
                    delta = Math.ceil(4 + ratio * 12);
                }
                if (delta !== 0) {
                    bodyEl.scrollTop += delta;
                    evaluateSwapAtPointer();
                    autoScrollRaf = requestAnimationFrame(stepAutoScroll);
                }
            };

            const detachListeners = () => {
                stopAutoScroll();
                if (finishTimer) {
                    clearTimeout(finishTimer);
                    finishTimer = null;
                }
                window.removeEventListener("pointermove", onPointerMove, true);
                window.removeEventListener("pointerup", finishDrag, true);
                window.removeEventListener("pointercancel", cancelDragImmediate, true);
                if (activeDragCancel === cancelDrag) activeDragCancel = null;
            };

            const cancelDrag = (restoreOrder = true) => {
                const wasDragging = dragging;
                dragging = false;
                detachListeners();
                ghost?.remove();
                ghost = null;
                card.classList.remove("bc-placeholder");
                Array.from(list.children).forEach(clearFlipStyles);
                if (restoreOrder && wasDragging && movedOrder) {
                    group.rows = initialRowsSnapshot;
                    const byKey = new Map(
                        Array.from(list.children).map((el) => [el.getAttribute("data-bc-key"), el])
                    );
                    for (const row of group.rows) {
                        const node = byKey.get(row.key);
                        if (node) list.appendChild(node);
                    }
                    syncRowDomIndices();
                }
            };

            const cancelDragImmediate = () => cancelDrag(false);

            const startDrag = () => {
                dragging = true;
                originRect = card.getBoundingClientRect();
                ghost = card.cloneNode(true);
                ghost.classList.add("bc-drag-ghost");
                ghost.style.left = `${originRect.left}px`;
                ghost.style.top = `${originRect.top}px`;
                ghost.style.width = `${originRect.width}px`;
                ghost.style.height = `${originRect.height}px`;
                shadow.appendChild(ghost);
                card.classList.add("bc-placeholder");
            };

            const onPointerMove = (ev) => {
                lastClientY = ev.clientY;
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                if (!dragging) {
                    if (Math.hypot(dx, dy) < 5) return;
                    startDrag();
                }
                ev.preventDefault();
                evaluateSwapAtPointer();
                if (!autoScrollRaf && bodyEl) {
                    const rect = bodyEl.getBoundingClientRect();
                    if (lastClientY < rect.top + 54 || lastClientY > rect.bottom - 54) {
                        autoScrollRaf = requestAnimationFrame(stepAutoScroll);
                    }
                }
            };

            const finishDrag = () => {
                const wasDragging = dragging;
                dragging = false;
                detachListeners();
                if (!wasDragging) return;

                // Mark dirty & enable Apply button IMMEDIATELY (zero 185ms race window!)
                if (movedOrder) {
                    group.addonDirty = true;
                    dirty = true;
                    pendingConfirm = null;
                    modalStatus = null;
                    const applyBtn = shadow.querySelector("[data-bc-apply]");
                    if (applyBtn) {
                        applyBtn.disabled = false;
                        applyBtn.textContent = "Apply & Sync";
                    }
                }

                const finalRect = card.getBoundingClientRect();
                if (ghost) {
                    const settledGhost = ghost;
                    ghost = null;
                    settledGhost.style.transition = "top 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 180ms ease, box-shadow 180ms ease";
                    settledGhost.style.top = `${finalRect.top}px`;
                    settledGhost.style.transform = "scale(1)";
                    settledGhost.style.boxShadow = "0 4px 12px rgba(0,0,0,0.3)";
                    finishTimer = setTimeout(() => {
                        finishTimer = null;
                        settledGhost.remove();
                        card.classList.remove("bc-placeholder");
                    }, 185);
                } else {
                    card.classList.remove("bc-placeholder");
                }
            };

            activeDragCancel = cancelDrag;
            window.addEventListener("pointermove", onPointerMove, true);
            window.addEventListener("pointerup", finishDrag, true);
            window.addEventListener("pointercancel", cancelDragImmediate, true);
        });

        dialog?.addEventListener("click", (e) => {
            const target = e.target;
            if (!target || typeof target.closest !== "function") return;

            if (target.closest("[data-bc-confirm-cancel]")) {
                pendingConfirm = null;
                renderModal();
                return;
            }
            if (target.closest("[data-bc-confirm-proceed]") && !modalBusy) {
                const action = pendingConfirm?.run;
                pendingConfirm = null;
                if (typeof action === "function") action();
                return;
            }

            if (target.closest("[data-bc-close]")) {
                if (!modalBusy) closeModal();
                return;
            }

            const tabBtn = target.closest("[data-bc-tab]");
            if (tabBtn) {
                const next = tabBtn.getAttribute("data-bc-tab");
                if (next && next !== modalTab) {
                    modalTab = next;
                    renderModal();
                }
                return;
            }

            const presetBtn = target.closest("[data-bc-preset]");
            if (presetBtn && !modalBusy) {
                applyCinemetaPreset(presetBtn.getAttribute("data-bc-preset"));
                return;
            }

            const toggleBtn = target.closest("[data-bc-toggle-row]");
            if (toggleBtn && !modalBusy) {
                const [gi, ri] = toggleBtn.getAttribute("data-bc-toggle-row").split(":").map(Number);
                const group = draftAddons[gi];
                const row = group?.rows?.[ri];
                if (row) {
                    row.enabled = !row.enabled;
                    group.addonDirty = true;
                    dirty = true;
                    pendingConfirm = null;
                    modalStatus = null;
                    renderModal();
                }
                return;
            }

            const moveRowBtn = target.closest("[data-bc-move-row]");
            if (moveRowBtn && !modalBusy) {
                const [gi, ri, dir] = moveRowBtn.getAttribute("data-bc-move-row").split(":").map(Number);
                const group = draftAddons[gi];
                const rows = group?.rows;
                const ni = ri + dir;
                if (rows && ni >= 0 && ni < rows.length) {
                    const [item] = rows.splice(ri, 1);
                    rows.splice(ni, 0, item);
                    group.addonDirty = true;
                    dirty = true;
                    pendingConfirm = null;
                    modalStatus = null;
                    renderModal();
                }
                return;
            }

            const moveGroupBtn = target.closest("[data-bc-move-group]");
            if (moveGroupBtn && !modalBusy) {
                const [gi, dir] = moveGroupBtn.getAttribute("data-bc-move-group").split(":").map(Number);
                const ni = gi + dir;
                if (ni >= 0 && ni < draftAddons.length) {
                    const [item] = draftAddons.splice(gi, 1);
                    draftAddons.splice(ni, 0, item);
                    groupOrderDirty = true;
                    dirty = true;
                    pendingConfirm = null;
                    modalStatus = null;
                    renderModal();
                }
                return;
            }

            if (target.closest("[data-bc-apply]") && !modalBusy && dirty) {
                void applyDraftChanges("auto");
                return;
            }

            if (target.closest("[data-bc-reset-cinemeta]") && !modalBusy) {
                runWithDirtyGuard("Reset Factory", () => { void restoreOfficialCinemeta(); });
                return;
            }

            const packBtn = target.closest("[data-bc-install-pack]");
            if (packBtn && !modalBusy) {
                const packUrl = packBtn.getAttribute("data-bc-install-pack");
                const packName = packBtn.getAttribute("data-bc-pack-name");
                runWithDirtyGuard(`Installing ${packName || "pack"}`, () => {
                    void installCatalogAddon(packUrl, packName);
                });
                return;
            }

            if (target.closest("[data-bc-install-custom]") && !modalBusy) {
                runWithDirtyGuard("Installing custom addon", () => {
                    void installCatalogAddon(customUrlInput, "custom catalog addon");
                });
                return;
            }

            const remBtn = target.closest("[data-bc-remove-addon]");
            if (remBtn && !modalBusy) {
                const remUrl = remBtn.getAttribute("data-bc-remove-addon");
                const remName = remBtn.getAttribute("data-bc-remove-name");
                runWithDirtyGuard(`Removing ${remName || "addon"}`, () => {
                    void removeCatalogAddon(remUrl, remName);
                });
            }
        });
    }

    async function openModal(initialTab = "rows") {
        if (!alive) return;
        modalOpen = true;
        modalTab = initialTab;
        modalStatus = null;
        pendingConfirm = null;
        modalBusy = true;
        renderModal();
        try {
            await loadDraftState();
        } catch (err) {
            if (!alive) return;
            modalStatus = { type: "err", text: err?.message || "Failed to load Stremio catalogs." };
        } finally {
            if (!alive) return;
            modalBusy = false;
            renderModal();
        }
    }

    function closeModal() {
        if (activeDragCancel) activeDragCancel(false);
        modalOpen = false;
        modalStatus = null;
        pendingConfirm = null;
        document.getElementById(HOST_ID)?.remove();
    }

    // ========================================================================
    // NATIVE SETTINGS -> INTERFACE -> BOARD + SPOTLIGHT PICKER INTEGRATION
    // ========================================================================
    function ensureInlineStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = STYLE_ID;
        st.textContent = `
            #${ROW_ID} {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 1rem;
                padding: 0.9rem 1.25rem;
                border-top: 1px solid rgba(255, 255, 255, 0.06);
                cursor: pointer;
                transition: background-color 140ms ease;
            }
            #${ROW_ID}:hover {
                background: rgba(255, 255, 255, 0.035);
            }
            #${ROW_ID} .bc-row-left {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }
            #${ROW_ID} .bc-row-title {
                color: var(--foreground-color-primary, #fff);
                font-size: 0.98rem;
                font-weight: 500;
            }
            #${ROW_ID} .bc-row-desc {
                color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.55));
                font-size: 0.8rem;
            }
            #${ROW_ID} .bc-row-pill {
                display: inline-flex;
                align-items: center;
                gap: 0.55rem;
                padding: 0.5rem 0.9rem;
                border-radius: 999px;
                background: var(--surface-background-color, rgba(255, 255, 255, 0.07));
                color: var(--foreground-color-primary, #fff);
                font-size: 0.88rem;
                font-weight: 500;
                flex: none;
                transition: background-color 140ms ease;
            }
            #${ROW_ID}:hover .bc-row-pill {
                background: rgba(123, 91, 245, 0.28);
            }
            #${PICKER_BTN_ID} {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                height: 2.5rem;
                padding: 0 0.95rem;
                border-radius: 999px;
                border: 1px solid rgba(167, 139, 250, 0.36);
                background: rgba(123, 91, 245, 0.2);
                color: #ede9fe;
                font-size: 0.86rem;
                font-weight: 600;
                cursor: pointer;
                flex: none;
                transition: background-color 140ms ease, border-color 140ms ease;
            }
            #${PICKER_BTN_ID}:hover {
                background: rgba(123, 91, 245, 0.35);
                border-color: rgba(167, 139, 250, 0.65);
                color: #ffffff;
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    async function updateSettingsRowCount(knownCount) {
        if (!alive) return;
        const countEl = document.getElementById("imberio-bc-row-count");
        if (!countEl) return;
        if (typeof knownCount === "number" && Number.isFinite(knownCount)) {
            countEl.textContent = knownCount > 0 ? `${knownCount} rows` : "Customize";
            return;
        }
        const n = await getActiveBoardCount();
        if (!alive) return;
        const liveEl = document.getElementById("imberio-bc-row-count");
        if (liveEl) liveEl.textContent = n > 0 ? `${n} rows` : "Customize";
    }

    function refreshSettingsRowCountAfterSync(expectedCount) {
        void updateSettingsRowCount(expectedCount);
        for (const delay of [900, 2200]) {
            const tid = setTimeout(() => {
                const idx = rowCountTimers.indexOf(tid);
                if (idx >= 0) rowCountTimers.splice(idx, 1);
                if (!alive) return;
                void updateSettingsRowCount();
                applyBoardRowOrderNow();
            }, delay);
            rowCountTimers.push(tid);
        }
    }

    function injectIntoSettingsBoard() {
        if (!alive) return;
        const hash = (location.hash || "").toLowerCase();
        if (!hash.startsWith("#/settings")) return;

        ensureInlineStyles();

        // 1. Inject native row inside Settings -> Interface -> Board card (directly below Spotlight rows toggle)
        const spotRow =
            document.querySelector('[data-row="spotlightRows"]') ||
            document.querySelector('[data-row="spotlightCatalogs"]') ||
            document.querySelector('[data-row="spotlight"]');

        if (spotRow && spotRow.parentElement && !document.getElementById(ROW_ID)) {
            const row = document.createElement("div");
            row.id = ROW_ID;
            row.setAttribute("role", "button");
            row.setAttribute("tabindex", "0");
            row.innerHTML = `
                <div class="bc-row-left">
                    <span class="bc-row-title">Board & Spotlight rows</span>
                    <span class="bc-row-desc">Switch Popular → New, reorder, or add more official catalog rows</span>
                </div>
                <div class="bc-row-pill">
                    <span id="imberio-bc-row-count">Customize</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </div>
            `;
            row.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                void openModal("rows");
            });
            row.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void openModal("rows");
                }
            });
            spotRow.parentElement.appendChild(row);
            void updateSettingsRowCount();
        }

        // 2. Also inject a sleek "+ Manage rows" pill cleanly into Stremio's native Spotlight catalogs modal header!
        if (!document.getElementById(PICKER_BTN_ID)) {
            const modalPanel = Array.from(document.querySelectorAll('.modals-container [class*="panel-"], .modals-container [class*="modal-dialog-container"]'))
                .find((el) => /spotlight catalogs/i.test(el.textContent || ""));
            if (modalPanel) {
                const header = modalPanel.querySelector('[class*="header-"]');
                const resetBtn = Array.from(modalPanel.querySelectorAll('button, [role="button"], [class*="reset-"]'))
                    .find((el) => (el.textContent || "").trim().toLowerCase() === "use default");
                const targetParent = header || resetBtn?.parentElement;
                if (targetParent) {
                    const manageBtn = document.createElement("button");
                    manageBtn.type = "button";
                    manageBtn.id = PICKER_BTN_ID;
                    manageBtn.textContent = "+ Manage rows";
                    manageBtn.title = "Switch Popular to New or add more official Board & Spotlight catalog rows";
                    manageBtn.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void openModal("rows");
                    });
                    if (header) {
                        header.appendChild(manageBtn);
                    } else if (resetBtn) {
                        targetParent.insertBefore(manageBtn, resetBtn);
                    }
                }
            }
        }
    }

    // ========================================================================
    // EXACT HOME BOARD ROW ORDER ENFORCEMENT
    // ========================================================================
    function normalizeRowTitle(str) {
        return String(str || "")
            .toLowerCase()
            .replace(/[–—-]/g, "-")
            .replace(/\s+/g, " ")
            .trim();
    }

    function makeStableRowKey(transportUrl, type, id) {
        const cleanBase = normalizeUrl(String(transportUrl || "").replace(/\/manifest\.json$/i, ""));
        return `${cleanBase}|${String(type || "").toLowerCase()}|${String(id || "")}`;
    }

    function buildOrderEntriesFromGroups(groups) {
        const entries = [];
        for (const g of groups || []) {
            for (const r of g.rows || []) {
                if (r.enabled && r.type && r.id) {
                    entries.push({
                        key: makeStableRowKey(g.transportUrl, r.type, r.id),
                        label: normalizeRowTitle(r.label),
                    });
                }
            }
        }
        return entries;
    }

    function saveBoardRowOrderEntries(entries) {
        try {
            localStorage.setItem(ORDER_KEY, JSON.stringify(entries || []));
        } catch {}
    }

    function saveBoardRowOrderFromDraft() {
        saveBoardRowOrderEntries(buildOrderEntriesFromGroups(draftAddons));
    }

    function getSavedBoardRowOrder() {
        try {
            const raw = localStorage.getItem(ORDER_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length) {
                    return parsed
                        .map((item) => {
                            if (typeof item === "string") {
                                return { key: "", label: normalizeRowTitle(item) };
                            }
                            if (item && typeof item === "object") {
                                return {
                                    key: String(item.key || ""),
                                    label: normalizeRowTitle(item.label || ""),
                                };
                            }
                            return null;
                        })
                        .filter(Boolean);
                }
            }
        } catch {}
        return [];
    }

    function ensureBoardOrderStyle() {
        const savedOrder = getSavedBoardRowOrder();
        const existing = document.getElementById(ORDER_STYLE_ID);
        if (!savedOrder.length) {
            if (existing) existing.remove();
            return;
        }
        if (existing) return;
        const target = document.head || document.documentElement;
        if (!target) return;
        const st = document.createElement("style");
        st.id = ORDER_STYLE_ID;
        st.textContent = `
            [class*="board-content-"]:not([class*="board-content-container-"]) {
                display: flex !important;
                flex-direction: column !important;
            }
            [class*="board-content-"]:not([class*="board-content-container-"]) > [class*="board-spotlight-"],
            [class*="board-content-"]:not([class*="board-content-container-"]) > [class*="spotlight-"],
            #imberio-cw-spotlight-host {
                order: -200 !important;
                flex-shrink: 0 !important;
            }
            [class*="board-content-"]:not([class*="board-content-container-"]) > [class*="continue-watching-row-"],
            [class*="board-content-"]:not([class*="board-content-container-"]) > [class*="continue-watching-"] {
                order: -100 !important;
                flex-shrink: 0 !important;
            }
            [class*="board-content-"]:not([class*="board-content-container-"]) > [class*="board-row-"]:not([class*="continue-watching-"]) {
                order: 500;
                flex-shrink: 0 !important;
            }
        `;
        target.appendChild(st);
    }

    function clearBoardRowOrderStyles(scopeRoot) {
        const root = scopeRoot || document;
        root.querySelectorAll('[data-imberio-bc-flex="1"]').forEach((el) => {
            if (el instanceof HTMLElement) {
                el.style.removeProperty("display");
                el.style.removeProperty("flex-direction");
            }
            el.removeAttribute("data-imberio-bc-flex");
        });
        root.querySelectorAll('[data-imberio-bc-order="1"]').forEach((el) => {
            if (el instanceof HTMLElement) {
                el.style.removeProperty("order");
            }
            el.removeAttribute("data-imberio-bc-order");
        });
    }

    function findTargetBoardContainer() {
        const hash = (location.hash || "").split("?")[0].toLowerCase();
        const isBoard = hash === "" || hash === "#" || hash === "#/" || hash === "#/board";
        const isPopupBehind =
            (hash === "#/settings" || hash.startsWith("#/settings/") || hash === "#/addons" || hash.startsWith("#/addons/")) &&
            (document.documentElement.classList.contains("imberio-route-modal-active") ||
                Boolean(document.querySelector('.route-container[data-imberio-rm-bg="1"]')));

        if (isPopupBehind) {
            const bgRoute = document.querySelector('.route-container[data-imberio-rm-bg="1"]');
            if (bgRoute && bgRoute.querySelector('[class*="board-row-"]')) {
                return bgRoute;
            }
            return null;
        }
        if (!isBoard) return null;

        const routeContainers = Array.from(document.querySelectorAll(".route-container"));
        for (let i = routeContainers.length - 1; i >= 0; i--) {
            const rc = routeContainers[i];
            if (!rc || !rc.isConnected) continue;
            const cs = window.getComputedStyle(rc);
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            if (rc.querySelector('[class*="board-row-"]')) return rc;
        }

        const boardContents = Array.from(document.querySelectorAll('[class*="board-content-"]'));
        for (let i = boardContents.length - 1; i >= 0; i--) {
            const bc = boardContents[i];
            if (!bc || !bc.isConnected) continue;
            const cs = window.getComputedStyle(bc);
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            if (bc.querySelector('[class*="board-row-"]')) return bc;
        }
        return null;
    }

    function extractBoardRowStableKey(row) {
        const seeAll = row.querySelector('a[href^="#/discover/"]');
        if (!seeAll) return "";
        const href = seeAll.getAttribute("href") || "";
        const path = href.split("?")[0];
        const segs = path.replace(/^#\/discover\/?/i, "").split("/").filter(Boolean);
        if (segs.length < 3) return "";
        try {
            const transportUrl = decodeURIComponent(segs[0]);
            const type = decodeURIComponent(segs[1]);
            const catId = decodeURIComponent(segs[2]);
            return makeStableRowKey(transportUrl, type, catId);
        } catch {
            return makeStableRowKey(segs[0], segs[1], segs[2]);
        }
    }

    function applyBoardRowOrderNow() {
        if (!alive) return;
        const boardScope = findTargetBoardContainer();
        if (!boardScope) return;

        const savedOrder = getSavedBoardRowOrder();
        if (!savedOrder.length) {
            clearBoardRowOrderStyles(boardScope);
            return;
        }

        const boardRows = Array.from(boardScope.querySelectorAll('[class*="board-row-"]'));
        if (!boardRows.length) return;

        const setOrder = (el, val) => {
            if (!(el instanceof HTMLElement)) return;
            el.style.order = String(val);
            el.setAttribute("data-imberio-bc-order", "1");
        };

        const parent = boardRows[0].parentElement;
        if (parent instanceof HTMLElement) {
            const cs = window.getComputedStyle(parent);
            if (cs.display !== "flex" || cs.flexDirection !== "column") {
                parent.style.setProperty("display", "flex", "important");
                parent.style.setProperty("flex-direction", "column", "important");
                parent.setAttribute("data-imberio-bc-flex", "1");
            }
            const children = Array.from(parent.children);
            const firstCatalogChildIdx = children.findIndex((ch) => {
                const cls = typeof ch.className === "string" ? ch.className : "";
                return /board-row-/i.test(cls) && !/continue-watching-/i.test(cls);
            });

            // Keep Spotlight (-200) & Continue Watching (-100) pinned above catalog rows,
            // and keep trailing non-board-row elements (footers/loaders) AFTER rows instead of jumping to order:0!
            children.forEach((child, childIdx) => {
                if (!(child instanceof HTMLElement)) return;
                const cls = typeof child.className === "string" ? child.className : "";
                if (child.id === "imberio-cw-spotlight-host" || /spotlight-/i.test(cls)) {
                    setOrder(child, -200);
                } else if (/continue-watching-/i.test(cls)) {
                    setOrder(child, -100);
                } else if (!/board-row-/i.test(cls)) {
                    if (firstCatalogChildIdx !== -1 && childIdx < firstCatalogChildIdx) {
                        setOrder(child, -50 + childIdx);
                    } else {
                        setOrder(child, 1000 + childIdx);
                    }
                }
            });
        }

        boardRows.forEach((row, naturalIdx) => {
            if (!(row instanceof HTMLElement)) return;
            const cls = typeof row.className === "string" ? row.className : "";
            if (/continue-watching-/i.test(cls)) {
                setOrder(row, -100);
                return;
            }

            const stableKey = extractBoardRowStableKey(row);
            const titleEl = row.querySelector('[class*="title-"]');
            const titleNorm = normalizeRowTitle(titleEl ? titleEl.textContent : "");

            let matchIdx = -1;
            if (stableKey) {
                matchIdx = savedOrder.findIndex((entry) => entry.key && entry.key === stableKey);
            }
            if (matchIdx === -1 && titleNorm) {
                matchIdx = savedOrder.findIndex((entry) => entry.label === titleNorm);
            }
            if (matchIdx === -1 && titleNorm) {
                const stripped = titleNorm.replace(/\s*-\s*/g, " ");
                matchIdx = savedOrder.findIndex((entry) => entry.label.replace(/\s*-\s*/g, " ") === stripped);
            }
            setOrder(row, matchIdx >= 0 ? matchIdx + 1 : 500 + naturalIdx);
        });
    }

    async function syncInitialOrderFromCloud() {
        try {
            const snap = await fetchLiveGroupsSnapshot();
            if (!alive || !snap || !snap.groups.length) return;
            // Never overwrite edits if the user already opened the modal or made edits!
            if (modalOpen || dirty) return;

            const cloudEntries = buildOrderEntriesFromGroups(snap.groups);
            if (!cloudEntries.length) return;

            const saved = getSavedBoardRowOrder();
            const isLegacyFormat = saved.some((e) => !e.key);
            const savedKeySet = new Set(saved.map((e) => e.key).filter(Boolean));
            const cloudKeySet = new Set(cloudEntries.map((e) => e.key));

            let isStale = !saved.length || isLegacyFormat || savedKeySet.size !== cloudKeySet.size;
            if (!isStale) {
                for (const k of cloudKeySet) {
                    if (!savedKeySet.has(k)) {
                        isStale = true;
                        break;
                    }
                }
            }

            if (isStale) {
                saveBoardRowOrderEntries(cloudEntries);
                applyBoardRowOrderNow();
            }
        } catch {}
    }

    function scheduleSync(delay = 60) {
        if (!alive) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            syncTimer = null;
            if (!alive) return;
            injectIntoSettingsBoard();
            applyBoardRowOrderNow();
        }, delay);
    }

    function onKeyDownCapture(e) {
        if (!alive || !modalOpen) return;
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            if (activeDragCancel) {
                activeDragCancel(true);
                return;
            }
            if (pendingConfirm) {
                pendingConfirm = null;
                renderModal();
                return;
            }
            if (!modalBusy) closeModal();
        }
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === PLUGIN_ID && e.detail.loaded === false) {
            cleanup();
        }
    }

    function cleanup() {
        alive = false;
        draftLoadSeq++;
        if (activeDragCancel) activeDragCancel(false);
        if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
        while (rowCountTimers.length) {
            clearTimeout(rowCountTimers.pop());
        }
        if (observer) { try { observer.disconnect(); } catch {} observer = null; }
        if (domReadyHandler) {
            document.removeEventListener("DOMContentLoaded", domReadyHandler);
            domReadyHandler = null;
        }
        window.removeEventListener("hashchange", onHashChange);
        window.removeEventListener("keydown", onKeyDownCapture, true);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        clearBoardRowOrderStyles(document);
        document.getElementById(HOST_ID)?.remove();
        document.getElementById(ROW_ID)?.remove();
        document.getElementById(PICKER_BTN_ID)?.remove();
        document.getElementById(STYLE_ID)?.remove();
        document.getElementById(ORDER_STYLE_ID)?.remove();
        delete window.__imberioBoardCatalogsCleanup;
    }

    function onHashChange() {
        applyBoardRowOrderNow();
        scheduleSync(80);
    }

    window.__imberioBoardCatalogsCleanup = cleanup;
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("keydown", onKeyDownCapture, true);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);
    ensureBoardOrderStyle();

    observer = new MutationObserver(() => {
        if (!alive) return;
        const h = (location.hash || "").split("?")[0].toLowerCase();
        if (h === "" || h === "#" || h === "#/" || h === "#/board") {
            applyBoardRowOrderNow();
        } else if (h.startsWith("#/settings") || h.startsWith("#/addons")) {
            scheduleSync(60);
        }
    });

    function startObserver() {
        if (!alive || !document.body || !observer) return;
        ensureBoardOrderStyle();
        observer.observe(document.body, { childList: true, subtree: true });
        void syncInitialOrderFromCloud();
        applyBoardRowOrderNow();
        scheduleSync(120);
    }

    if (document.body) {
        startObserver();
    } else {
        domReadyHandler = () => {
            domReadyHandler = null;
            startObserver();
        };
        document.addEventListener("DOMContentLoaded", domReadyHandler, { once: true });
    }
})();

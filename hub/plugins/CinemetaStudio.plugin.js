/**
 * @name Cinemeta Studio
 * @description Simple, modern, adaptive studio for Cinemeta and every installed Stremio addon: controls automatically adapt to each addon's capabilities (Cinemeta presets, Catalogs & Genres, Stream/Subtitle types, Addon Priority, Raw JSON, and Auto-Backups) — synced live to your Stremio account.
 * @version 1.1.0
 * @author iiMBdr
 * @default false
 * @changelog Complete simple & modern UI redesign with 3 clean tabs (Controls, Order, Safety), collapsible Raw JSON drawer, and smart addon-aware controls that adapt dynamically to Cinemeta, Catalog, Metadata, Stream, and Subtitle addons.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/CinemetaStudio.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioCinemetaStudioCleanup === "function") {
        try {
            window.__imberioCinemetaStudioCleanup();
        } catch {}
    }

    const STYLE_ID = "imberio-cinemeta-studio-light-css";
    const HOST_ID = "imberio-cinemeta-studio-host";
    const BTN_ATTR = "data-imberio-cs-btn";
    const BACKUPS_KEY = "imberio_cinemeta_studio_backups_v1";
    const OFFICIAL_CACHE_KEY = "imberio_cinemeta_studio_official_manifest_v1";
    const CINEMETA_ID = "com.linvo.cinemeta";
    const CINEMETA_URL = "https://v3-cinemeta.strem.io/manifest.json";
    const STREMIO_API = "https://api.strem.io/api/";
    const MAX_BACKUPS = 10;

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let hostEl = null;
    let shadowRoot = null;
    let dialogEl = null;

    const state = {
        open: false,
        loading: false,
        saving: false,
        activeTab: "controls", // "controls" | "order" | "safety"
        showRawJson: false,
        showAdvanced: false,
        dirty: false,
        statusMsg: "",
        statusKind: "info",
        addons: [],
        originalAddons: [],
        selectedAddonIndex: 0,
        officialManifest: null,
        fetchedManifests: {}, // transportUrl -> live manifest cache for restoring removed catalogs
        expandedGenresKey: null,
        rawJsonText: "",
        rawJsonError: "",
        backups: [],
        confirmReset: false,
    };

    // =========================================================================
    // STREMIO CORE & API BRIDGE
    // =========================================================================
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

    function isCinemetaAddon(addon) {
        if (!addon || typeof addon !== "object") return false;
        const id = String(addon.manifest?.id || "").toLowerCase();
        const url = String(addon.transportUrl || "").toLowerCase();
        return id === CINEMETA_ID || url.includes("cinemeta.strem.io");
    }

    function getResourceNames(manifest) {
        const list = Array.isArray(manifest?.resources) ? manifest.resources : [];
        return list.map((r) => (typeof r === "string" ? r : r && r.name)).filter(Boolean);
    }

    function hasResource(manifest, resName) {
        return getResourceNames(manifest).includes(resName);
    }

    function toggleResource(manifest, resName, enabled) {
        if (!Array.isArray(manifest.resources)) manifest.resources = [];
        const exists = hasResource(manifest, resName);
        if (enabled && !exists) {
            manifest.resources.push(resName);
        } else if (!enabled && exists) {
            manifest.resources = manifest.resources.filter((r) =>
                typeof r === "string" ? r !== resName : !r || r.name !== resName
            );
        }
    }

    function classifyAddon(addon) {
        if (!addon) return { kind: "other", label: "Addon", badges: [] };
        const m = addon.manifest || {};
        const res = new Set(getResourceNames(m));
        const cats = Array.isArray(m.catalogs) ? m.catalogs : [];
        const isCine = isCinemetaAddon(addon);
        const badges = [];

        if (isCine) badges.push({ text: "Official Core", tone: "accent" });
        if (res.has("catalog") || cats.length > 0) badges.push({ text: "Catalogs", tone: "neutral" });
        if (res.has("meta")) badges.push({ text: "Metadata", tone: "neutral" });
        if (res.has("stream")) badges.push({ text: "Streams", tone: "ok" });
        if (res.has("subtitles")) badges.push({ text: "Subtitles", tone: "neutral" });
        if (addon.flags?.protected) badges.push({ text: "Protected", tone: "warn" });

        let kind = "other";
        let label = "Addon";
        if (isCine) {
            kind = "cinemeta";
            label = "Cinemeta";
        } else if (res.has("stream") && cats.length === 0 && !res.has("meta")) {
            kind = "stream";
            label = "Stream Addon";
        } else if (res.has("subtitles") && cats.length === 0 && !res.has("stream")) {
            kind = "subtitles";
            label = "Subtitles Addon";
        } else if (res.has("catalog") || cats.length > 0 || res.has("meta")) {
            kind = "catalog";
            label = res.has("meta") ? "Metadata & Catalogs" : "Catalog Addon";
        }

        return {
            kind,
            label,
            isCine,
            hasCatalogs: cats.length > 0 || res.has("catalog"),
            hasMeta: res.has("meta"),
            hasStream: res.has("stream"),
            hasSubtitles: res.has("subtitles"),
            hasAddonCatalog: res.has("addon_catalog"),
            configurable: Boolean(m.behaviorHints?.configurable),
            badges,
        };
    }

    function hasAlternativeMetaAddon(addons) {
        return addons.some((a) => a && !isCinemetaAddon(a) && hasResource(a.manifest, "meta"));
    }

    async function getAuthAndAddons() {
        let authKey = "";
        let addons = [];
        const core = getCore();
        if (core && core.getState) {
            try {
                const ctx = await core.getState("ctx");
                if (ctx && ctx.profile) {
                    if (ctx.profile.auth?.key) authKey = String(ctx.profile.auth.key);
                    if (Array.isArray(ctx.profile.addons)) addons = deepClone(ctx.profile.addons);
                }
            } catch {}
        }
        if (!authKey || !addons.length) {
            try {
                const raw = localStorage.getItem("profile");
                const parsed = raw ? JSON.parse(raw) : null;
                if (parsed) {
                    if (!authKey && parsed.auth?.key) authKey = String(parsed.auth.key);
                    if (!addons.length && Array.isArray(parsed.addons)) addons = deepClone(parsed.addons);
                }
            } catch {}
        }
        return { authKey, addons };
    }

    async function fetchCloudAddons(authKey) {
        const res = await fetch(`${STREMIO_API}addonCollectionGet`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "AddonCollectionGet", authKey, update: false }),
        });
        if (!res.ok) throw new Error(`Stremio API HTTP ${res.status}`);
        const data = await res.json();
        if (data?.error) throw new Error(data.error.message || JSON.stringify(data.error));
        const list = Array.isArray(data?.result?.addons)
            ? data.result.addons
            : Array.isArray(data?.result)
              ? data.result
              : null;
        if (!list) throw new Error("Unexpected response from addonCollectionGet");
        return deepClone(list);
    }

    async function pushCloudAddons(authKey, addons) {
        const res = await fetch(`${STREMIO_API}addonCollectionSet`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "AddonCollectionSet", authKey, addons }),
        });
        if (!res.ok) throw new Error(`Stremio API HTTP ${res.status}`);
        const data = await res.json();
        if (data?.error) throw new Error(data.error.message || JSON.stringify(data.error));
        if (data?.result?.success === false) {
            throw new Error(data?.result?.error || "Stremio rejected addon collection update");
        }
        const core = getCore();
        if (core && core.dispatch) {
            try {
                core.dispatch({ action: "Ctx", args: { action: "PullAddonsFromAPI" } });
            } catch {}
        }
        return data;
    }

    async function fetchOfficialCinemetaManifest(forceRefresh = false) {
        if (!forceRefresh && state.officialManifest) return deepClone(state.officialManifest);
        if (!forceRefresh) {
            try {
                const cachedRaw = localStorage.getItem(OFFICIAL_CACHE_KEY);
                if (cachedRaw) {
                    const cached = JSON.parse(cachedRaw);
                    if (cached?.ts && Date.now() - cached.ts < 12 * 3600 * 1000 && cached.manifest?.id === CINEMETA_ID) {
                        state.officialManifest = cached.manifest;
                        return deepClone(cached.manifest);
                    }
                }
            } catch {}
        }
        const res = await fetch(CINEMETA_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = await res.json();
        if (!manifest || manifest.id !== CINEMETA_ID) throw new Error("Invalid official Cinemeta manifest");
        state.officialManifest = manifest;
        try {
            localStorage.setItem(OFFICIAL_CACHE_KEY, JSON.stringify({ ts: Date.now(), manifest }));
        } catch {}
        return deepClone(manifest);
    }

    async function fetchAddonLiveManifest(transportUrl) {
        if (!transportUrl) throw new Error("Missing addon URL");
        if (transportUrl === CINEMETA_URL) return fetchOfficialCinemetaManifest(true);
        const res = await fetch(transportUrl, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = await res.json();
        if (!manifest || typeof manifest.id !== "string") throw new Error("Invalid manifest JSON");
        state.fetchedManifests[transportUrl] = manifest;
        return deepClone(manifest);
    }

    function showToast(message, type = "info") {
        try {
            if (window.__STREMIO_TOAST_BRIDGE__ && typeof window.__STREMIO_TOAST_BRIDGE__.show === "function") {
                window.__STREMIO_TOAST_BRIDGE__.show({
                    type: type === "error" ? "error" : type === "success" ? "success" : "info",
                    title: "Cinemeta Studio",
                    message: String(message),
                    timeout: 3400,
                });
            }
        } catch {}
    }

    // =========================================================================
    // BACKUPS
    // =========================================================================
    function loadBackups() {
        try {
            const raw = localStorage.getItem(BACKUPS_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.filter((b) => b && Array.isArray(b.addons)) : [];
        } catch {
            return [];
        }
    }

    function saveBackups(list) {
        const trimmed = list.slice(0, MAX_BACKUPS);
        state.backups = trimmed;
        try {
            localStorage.setItem(BACKUPS_KEY, JSON.stringify(trimmed));
        } catch {}
    }

    function createBackup(label, addons) {
        const list = loadBackups();
        const entry = {
            id: `bk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            ts: Date.now(),
            label: label || "Snapshot",
            count: Array.isArray(addons) ? addons.length : 0,
            addons: deepClone(addons),
        };
        list.unshift(entry);
        saveBackups(list);
        return entry;
    }

    // =========================================================================
    // VALIDATION & CATALOG ENGINE
    // =========================================================================
    function validateAddonDescriptor(desc) {
        const errors = [];
        if (!desc || typeof desc !== "object" || Array.isArray(desc)) return ["Descriptor must be a JSON object."];
        if (typeof desc.transportUrl !== "string" || !/^https?:\/\//i.test(desc.transportUrl.trim())) {
            errors.push("transportUrl must be a valid http(s) URL.");
        }
        const m = desc.manifest;
        if (!m || typeof m !== "object" || Array.isArray(m)) return [...errors, "manifest must be a JSON object."];
        if (typeof m.id !== "string" || !m.id.trim()) errors.push("manifest.id is required.");
        if (typeof m.name !== "string" || !m.name.trim()) errors.push("manifest.name is required.");
        if (typeof m.version !== "string" || !/^\d+\.\d+\.\d+/.test(m.version.trim())) {
            errors.push("manifest.version must be valid semver (e.g. 3.0.14).");
        }
        if (!Array.isArray(m.resources)) errors.push("manifest.resources must be an array.");
        if (!Array.isArray(m.types)) errors.push("manifest.types must be an array.");
        if (!Array.isArray(m.catalogs)) {
            errors.push("manifest.catalogs must be an array.");
        } else {
            const seen = new Set();
            for (let i = 0; i < m.catalogs.length; i++) {
                const c = m.catalogs[i];
                if (!c || typeof c !== "object" || !c.id || !c.type) {
                    errors.push(`catalogs[${i}] needs valid id and type.`);
                    continue;
                }
                const key = `${c.type}:${c.id}`;
                if (seen.has(key)) errors.push(`Duplicate catalog (${c.type} / ${c.id}).`);
                seen.add(key);
            }
        }
        return errors;
    }

    function isSystemCatalog(cat) {
        if (!cat) return false;
        if (cat.id === "last-videos" || cat.id === "calendar-videos") return true;
        const extras = Array.isArray(cat.extra) ? cat.extra : [];
        return extras.some((e) => e && (e.name === "lastVideosIds" || e.name === "calendarVideosIds"));
    }

    function getCatalogExtras(cat) {
        if (Array.isArray(cat.extra)) return cat.extra;
        const supported = Array.isArray(cat.extraSupported) ? cat.extraSupported : [];
        const required = new Set(Array.isArray(cat.extraRequired) ? cat.extraRequired : []);
        return supported.map((name) => {
            const prop = { name };
            if (required.has(name)) prop.isRequired = true;
            if (name === "genre" && Array.isArray(cat.genres) && cat.genres.length) {
                prop.options = [...cat.genres];
            }
            return prop;
        });
    }

    function syncShortExtraFields(cat) {
        const extras = Array.isArray(cat.extra) ? cat.extra : [];
        cat.extraSupported = extras.map((e) => e.name).filter(Boolean);
        const reqs = extras.filter((e) => e && e.isRequired).map((e) => e.name);
        if (reqs.length) cat.extraRequired = reqs;
        else delete cat.extraRequired;

        const genreExtra = extras.find((e) => e && e.name === "genre");
        if (genreExtra && Array.isArray(genreExtra.options) && genreExtra.options.length) {
            cat.genres = [...genreExtra.options];
        } else if (!genreExtra) {
            delete cat.genres;
        }
    }

    function getCatalogVisibilityMode(cat) {
        if (isSystemCatalog(cat)) return "system";
        const extras = getCatalogExtras(cat);
        const searchProp = extras.find((e) => e && e.name === "search");
        const genreProp = extras.find((e) => e && e.name === "genre");
        const hasReq = extras.some((e) => e && e.isRequired);
        if (searchProp && searchProp.isRequired && (!genreProp || !genreProp.options?.length)) return "search_only";
        if (hasReq) return "discover_only";
        return "home_discover";
    }

    function catalogHasSearch(cat) {
        return getCatalogExtras(cat).some((e) => e && e.name === "search");
    }

    function catalogHasGenreOptions(cat) {
        const gp = getCatalogExtras(cat).find((e) => e && e.name === "genre");
        return Boolean(gp && Array.isArray(gp.options) && gp.options.length > 0);
    }

    function findTemplateCatalog(addon, type, id) {
        const refManifest = isCinemetaAddon(addon)
            ? state.officialManifest
            : state.fetchedManifests[addon?.transportUrl];
        const cats = refManifest?.catalogs;
        if (!Array.isArray(cats)) return null;
        const found = cats.find((c) => c.type === type && c.id === id);
        return found ? deepClone(found) : null;
    }

    function setCatalogVisibilityMode(addon, cat, mode) {
        if (isSystemCatalog(cat)) return;
        const tpl = findTemplateCatalog(addon, cat.type, cat.id);
        let extras = deepClone(getCatalogExtras(cat));

        if (mode === "search_only") {
            cat.extra = [{ name: "search", isRequired: true }];
            syncShortExtraFields(cat);
            return;
        }

        if (!extras.some((e) => e.name === "genre") && tpl && Array.isArray(tpl.extra)) {
            const offGenre = tpl.extra.find((e) => e.name === "genre");
            if (offGenre) extras.unshift(deepClone(offGenre));
        }
        if (!extras.some((e) => e.name === "skip")) {
            extras.push({ name: "skip" });
        }

        extras.forEach((e) => {
            if (e.name === "search") delete e.isRequired;
        });

        const genreProp = extras.find((e) => e.name === "genre");
        if (mode === "discover_only") {
            if (genreProp && Array.isArray(genreProp.options) && genreProp.options.length > 0) {
                genreProp.isRequired = true;
            }
            extras = extras.filter((e) => e.name !== "search");
        } else if (mode === "home_discover") {
            extras.forEach((e) => {
                delete e.isRequired;
            });
        }

        cat.extra = extras;
        syncShortExtraFields(cat);
    }

    function setCatalogSearchEnabled(addon, cat, enabled) {
        if (isSystemCatalog(cat)) return;
        let extras = deepClone(getCatalogExtras(cat));
        const has = extras.some((e) => e.name === "search");
        if (enabled && !has) {
            const genreProp = extras.find((e) => e.name === "genre");
            if (genreProp && genreProp.isRequired) delete genreProp.isRequired;
            const skipIdx = extras.findIndex((e) => e.name === "skip");
            if (skipIdx >= 0) extras.splice(skipIdx, 0, { name: "search" });
            else extras.push({ name: "search" });
        } else if (!enabled && has) {
            extras = extras.filter((e) => e.name !== "search");
            if (!extras.length) {
                const tpl = findTemplateCatalog(addon, cat.type, cat.id);
                if (tpl && Array.isArray(tpl.extra)) {
                    extras = deepClone(tpl.extra).filter((e) => e.name !== "search");
                }
            }
        }
        cat.extra = extras;
        syncShortExtraFields(cat);
    }

    function getSelectedAddon() {
        return state.addons[state.selectedAddonIndex] || null;
    }

    function syncRawJsonFromSelected() {
        const addon = getSelectedAddon();
        state.rawJsonText = addon ? JSON.stringify(addon, null, 2) : "{}";
        state.rawJsonError = "";
    }

    function markDirty() {
        state.dirty = true;
        state.confirmReset = false;
        syncRawJsonFromSelected();
    }

    function setStatus(msg, kind = "info") {
        state.statusMsg = msg;
        state.statusKind = kind;
    }

    // =========================================================================
    // CINEMETA 1-CLICK PRESETS
    // =========================================================================
    async function applyCinemetaPreset(presetId) {
        const addon = getSelectedAddon();
        if (!addon || !isCinemetaAddon(addon)) return;

        let official = state.officialManifest;
        if (!official) {
            try {
                official = await fetchOfficialCinemetaManifest();
            } catch (err) {
                setStatus(`Could not load official Cinemeta: ${err.message}`, "error");
                render();
                return;
            }
        }

        const fresh = deepClone(official);
        if (presetId === "factory") {
            addon.manifest = fresh;
            addon.flags = { official: true, protected: true };
            setStatus("Restored Official Cinemeta defaults. Click Save & Sync.", "info");
        } else if (presetId === "clean_home") {
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs
                .filter((c) => c.id !== "imdbRating")
                .map((c) => {
                    if (c.id === "top") setCatalogVisibilityMode(addon, c, "search_only");
                    return c;
                });
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("Clean Home applied — Popular & Featured hidden from Home, Search & Meta kept.", "success");
        } else if (presetId === "new_on_home") {
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs.map((c) => {
                if (c.id === "year") setCatalogVisibilityMode(addon, c, "home_discover");
                return c;
            });
            const yearCats = addon.manifest.catalogs.filter((c) => c.id === "year");
            const otherCats = addon.manifest.catalogs.filter((c) => c.id !== "year");
            addon.manifest.catalogs = [...yearCats, ...otherCats];
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("New Movies & Series promoted to Home Board!", "success");
        } else if (presetId === "search_only") {
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs
                .filter((c) => c.id === "top" || isSystemCatalog(c))
                .map((c) => {
                    if (c.id === "top") setCatalogVisibilityMode(addon, c, "search_only");
                    return c;
                });
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("Search-Only applied — Home & Discover cleaned up.", "success");
        } else if (presetId === "minimal_aio") {
            const hasAlt = hasAlternativeMetaAddon(state.addons);
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs.filter((c) => isSystemCatalog(c));
            if (hasAlt) toggleResource(addon.manifest, "meta", false);
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus(
                hasAlt
                    ? "Minimal Cinemeta applied for your alternative metadata addon."
                    : "Catalogs & Search removed (Meta kept ON because no TMDB/AIOMetadata addon was found).",
                hasAlt ? "success" : "warn"
            );
        }

        markDirty();
        render();
    }

    // =========================================================================
    // LIGHT DOM: INJECT BUTTON ON ADDONS PAGE
    // =========================================================================
    function isAddonsRoute() {
        const clean = (location.hash || "").split("?")[0].toLowerCase();
        return clean === "#/addons" || clean.startsWith("#/addons/");
    }

    function injectLightStyles() {
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement("style");
            style.id = STYLE_ID;
            (document.head || document.documentElement).appendChild(style);
        }
        style.textContent = `
            .imberio-cs-card-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
                height: 40px;
                padding: 0 16px;
                border-radius: 999px;
                border: 1px solid color-mix(in oklab, var(--accent-background-color, #7b5bf5) 45%, rgba(255, 255, 255, 0.16));
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 18%, rgba(255, 255, 255, 0.05));
                color: var(--foreground-color-primary, #ffffff);
                font-size: 13px;
                font-weight: 650;
                font-family: inherit;
                cursor: pointer;
                flex: 0 0 auto;
                align-self: center;
                outline: none;
                transition: transform 140ms cubic-bezier(0.16, 1, 0.3, 1), background-color 160ms ease, border-color 160ms ease;
            }
            .imberio-cs-card-btn:hover {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 32%, rgba(255, 255, 255, 0.1));
                border-color: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 70%, rgba(255, 255, 255, 0.25));
                transform: translateY(-1px);
            }
            .imberio-cs-card-btn:active { transform: translateY(0) scale(0.98); }
            .imberio-cs-card-btn.subtle {
                width: 38px;
                height: 38px;
                padding: 0;
                border-color: rgba(255, 255, 255, 0.12);
                background: rgba(255, 255, 255, 0.05);
                color: rgba(255, 255, 255, 0.78);
            }
            .imberio-cs-card-btn.subtle:hover {
                background: rgba(255, 255, 255, 0.12);
                color: #ffffff;
                border-color: rgba(255, 255, 255, 0.25);
            }
            .imberio-cs-card-btn svg { width: 15px; height: 15px; flex: none; }
        `;
    }

    function findActiveAddonsRoot() {
        const routes = document.querySelectorAll(".route-container");
        return routes.length ? routes[routes.length - 1] : document;
    }

    function findInstalledCards(root) {
        const allButtons = Array.from(root.querySelectorAll("button, [role='button'], [class*='uninstall-button']"));
        const uninstallBtns = allButtons.filter((btn) => {
            if (btn.closest("[data-imberio-at-disabled-card]")) return false;
            return (btn.textContent || "").trim().toLowerCase() === "uninstall";
        });
        const cards = [];
        const seen = new Set();
        for (const btn of uninstallBtns) {
            const card =
                btn.closest('[class*="addon-container"]') ||
                btn.closest('[class*="addon-item"]') ||
                btn.parentElement?.parentElement;
            if (!card || seen.has(card)) continue;
            seen.add(card);
            cards.push({ card, uninstallBtn: btn });
        }
        return cards;
    }

    function getCardTitleAndVersion(card) {
        const nameEl = card.querySelector('[class*="name-container"], [class*="title-container"], [class*="name"]');
        const verEl = card.querySelector('[class*="version-container"], [class*="version"]');
        const name = (nameEl?.textContent || "").trim();
        const ver = (verEl?.textContent || "").replace(/^v\.?\s*/i, "").trim();
        return { name, ver };
    }

    const SLIDERS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

    async function syncAddonsPageButtons() {
        if (!alive) return;
        injectLightStyles();
        if (!isAddonsRoute()) return;

        const root = findActiveAddonsRoot();
        if (!root) return;

        const { addons: installed } = await getAuthAndAddons();
        if (!installed.length) return;

        const cardEntries = findInstalledCards(root);
        const usedIdx = new Set();

        for (const { card, uninstallBtn } of cardEntries) {
            const { name, ver } = getCardTitleAndVersion(card);
            let matchIdx = -1;
            for (let i = 0; i < installed.length; i++) {
                if (usedIdx.has(i)) continue;
                const a = installed[i];
                const aName = (a.manifest?.name || "").trim();
                const aVer = (a.manifest?.version || "").trim();
                if (aName && name && aName.toLowerCase() === name.toLowerCase() && (!ver || !aVer || aVer === ver)) {
                    matchIdx = i;
                    break;
                }
            }
            if (matchIdx === -1) continue;
            usedIdx.add(matchIdx);

            const addon = installed[matchIdx];
            const isCine = isCinemetaAddon(addon);
            const actionRow = uninstallBtn.parentElement;
            if (!actionRow) continue;

            let btn = actionRow.querySelector(`[${BTN_ATTR}]`);
            if (!btn) {
                btn = document.createElement("button");
                btn.type = "button";
                btn.className = isCine ? "imberio-cs-card-btn" : "imberio-cs-card-btn subtle";
                btn.setAttribute(BTN_ATTR, addon.transportUrl || String(matchIdx));
                btn.title = isCine ? "Open Cinemeta Studio" : `Customize ${addon.manifest?.name || "Addon"}`;
                btn.setAttribute("aria-label", btn.title);
                btn.innerHTML = isCine ? `${SLIDERS_SVG}<span>Studio</span>` : SLIDERS_SVG;
                btn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void openStudioModal(btn.getAttribute(BTN_ATTR));
                });
                actionRow.insertBefore(btn, uninstallBtn);
            } else {
                btn.setAttribute(BTN_ATTR, addon.transportUrl || String(matchIdx));
            }
        }
    }

    function scheduleSync(delay = 80) {
        if (!alive) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            syncTimer = null;
            void syncAddonsPageButtons();
        }, delay);
    }

    // =========================================================================
    // SHADOW DOM MODAL
    // =========================================================================
    function escapeHtml(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function ensureModalHost() {
        if (hostEl && hostEl.isConnected && shadowRoot && dialogEl) return;

        document.getElementById(HOST_ID)?.remove();
        hostEl = document.createElement("div");
        hostEl.id = HOST_ID;
        hostEl.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000;";
        document.body.appendChild(hostEl);

        shadowRoot = hostEl.attachShadow({ mode: "open" });

        const style = document.createElement("style");
        style.textContent = `
            :host {
                --_bg: var(--modal-background-color, #101118);
                --_fg: var(--foreground-color-primary, #f5f6fa);
                --_muted: var(--foreground-color-secondary, rgba(245, 246, 250, 0.58));
                --_accent: var(--accent-background-color, #7b5bf5);
                --_ok: var(--action-background-color, #22c55e);
                --_danger: var(--danger-color, #ef4444);
                --_warn: var(--warning-color, #f59e0b);
                --_line: rgba(255, 255, 255, 0.08);
                --_card: rgba(255, 255, 255, 0.032);
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
                color: var(--_fg);
            }
            * { box-sizing: border-box; }
            button, input, select, textarea { font: inherit; color: inherit; }

            dialog.cs-dialog {
                pointer-events: auto;
                margin: auto;
                padding: 0;
                width: min(860px, calc(100vw - 44px));
                height: min(720px, calc(100vh - 56px));
                max-width: none;
                max-height: none;
                border-radius: 22px;
                border: 1px solid color-mix(in oklab, var(--_fg) 12%, transparent);
                background: color-mix(in oklab, var(--_bg) 96%, #000000);
                color: var(--_fg);
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45), 0 28px 72px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.1);
                overflow: hidden;
                overscroll-behavior: contain;
                opacity: 0;
                transform: translateY(10px) scale(0.985);
                transition: opacity 220ms cubic-bezier(0.16, 1, 0.3, 1), transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            dialog.cs-dialog[open] {
                display: flex;
                flex-direction: column;
                opacity: 1;
                transform: translateY(0) scale(1);
            }
            dialog.cs-dialog::backdrop {
                background: rgba(5, 6, 12, 0.68);
                backdrop-filter: blur(12px);
                overflow: hidden;
                overscroll-behavior: contain;
            }
            @media (prefers-reduced-motion: reduce) {
                dialog.cs-dialog { transition: none; transform: none; }
            }

            /* Minimal Modern Header */
            .cs-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 14px;
                padding: 18px 22px 14px;
                border-bottom: 1px solid var(--_line);
                flex: 0 0 auto;
            }
            .cs-head-left {
                display: flex;
                align-items: center;
                gap: 12px;
                min-width: 0;
            }
            .cs-addon-avatar {
                width: 40px;
                height: 40px;
                border-radius: 12px;
                background: color-mix(in oklab, var(--_accent) 18%, rgba(255, 255, 255, 0.05));
                border: 1px solid color-mix(in oklab, var(--_accent) 40%, transparent);
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                flex: 0 0 auto;
            }
            .cs-addon-avatar img { width: 100%; height: 100%; object-fit: contain; }
            .cs-addon-avatar svg { width: 19px; height: 19px; }
            .cs-addon-picker {
                appearance: none;
                -webkit-appearance: none;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid var(--_line);
                border-radius: 11px;
                padding: 6px 32px 6px 12px;
                font-size: 15px;
                font-weight: 700;
                letter-spacing: -0.015em;
                cursor: pointer;
                outline: none;
                max-width: 280px;
                background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.6)' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
                background-repeat: no-repeat;
                background-position: right 10px center;
                transition: border-color 140ms ease, background-color 140ms ease;
            }
            .cs-addon-picker:hover { background-color: rgba(255, 255, 255, 0.09); border-color: rgba(255, 255, 255, 0.18); }
            .cs-addon-picker option { background: #14151f; color: #f5f6fa; font-weight: 500; }
            .cs-meta-line {
                display: flex;
                align-items: center;
                gap: 6px;
                margin-top: 5px;
                flex-wrap: wrap;
            }

            /* Segmented top nav */
            .cs-nav-wrap {
                display: flex;
                align-items: center;
                gap: 10px;
                flex: 0 0 auto;
            }
            .cs-seg {
                display: inline-flex;
                align-items: center;
                padding: 3px;
                border-radius: 12px;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid var(--_line);
                gap: 2px;
            }
            .cs-seg-btn {
                height: 30px;
                padding: 0 13px;
                border-radius: 9px;
                border: 0;
                background: transparent;
                color: var(--_muted);
                font-size: 12.5px;
                font-weight: 650;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 150ms ease, color 150ms ease;
            }
            .cs-seg-btn:hover { color: var(--_fg); }
            .cs-seg-btn.active {
                background: color-mix(in oklab, var(--_accent) 28%, rgba(255, 255, 255, 0.1));
                color: #ffffff;
            }
            .cs-seg.compact .cs-seg-btn {
                height: 26px;
                padding: 0 9px;
                font-size: 11.5px;
                border-radius: 7px;
            }

            .cs-close-btn {
                width: 34px;
                height: 34px;
                border-radius: 10px;
                border: 1px solid var(--_line);
                background: rgba(255, 255, 255, 0.04);
                color: var(--_muted);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                font-size: 18px;
                line-height: 1;
            }
            .cs-close-btn:hover { background: rgba(255, 255, 255, 0.12); color: var(--_fg); }

            /* Pills */
            .cs-pill {
                display: inline-flex;
                align-items: center;
                padding: 2px 8px;
                border-radius: 999px;
                font-size: 10.5px;
                font-weight: 700;
                letter-spacing: 0.02em;
                background: rgba(255, 255, 255, 0.07);
                color: var(--_muted);
            }
            .cs-pill.accent {
                background: color-mix(in oklab, var(--_accent) 22%, transparent);
                color: var(--_fg);
            }
            .cs-pill.ok {
                background: color-mix(in oklab, var(--_ok) 18%, transparent);
                color: #86efac;
            }
            .cs-pill.warn {
                background: color-mix(in oklab, var(--_warn) 18%, transparent);
                color: #fcd34d;
            }

            /* Body */
            .cs-body {
                flex: 1 1 auto;
                overflow-y: auto;
                padding: 20px 22px 24px;
                overscroll-behavior: contain;
            }
            .cs-body::-webkit-scrollbar { width: 7px; }
            .cs-body::-webkit-scrollbar-track { background: transparent; }
            .cs-body::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.14); border-radius: 999px; }

            /* Sections */
            .cs-sec { margin-bottom: 22px; }
            .cs-sec:last-child { margin-bottom: 0; }
            .cs-sec-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 10px;
            }
            .cs-sec-title {
                margin: 0;
                font-size: 12px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.07em;
                color: var(--_muted);
            }
            .cs-hint { font-size: 12px; color: var(--_muted); }

            /* Preset pills */
            .cs-presets {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
                gap: 8px;
            }
            .cs-preset {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 3px;
                padding: 11px 13px;
                border-radius: 14px;
                border: 1px solid var(--_line);
                background: var(--_card);
                text-align: left;
                cursor: pointer;
                transition: transform 140ms cubic-bezier(0.16, 1, 0.3, 1), border-color 140ms ease, background-color 140ms ease;
            }
            .cs-preset:hover {
                transform: translateY(-1px);
                background: color-mix(in oklab, var(--_accent) 14%, rgba(255, 255, 255, 0.04));
                border-color: color-mix(in oklab, var(--_accent) 52%, transparent);
            }
            .cs-preset strong { font-size: 13px; font-weight: 700; }
            .cs-preset span { font-size: 11.5px; color: var(--_muted); line-height: 1.35; }

            /* Clean card group */
            .cs-card-group {
                border-radius: 15px;
                border: 1px solid var(--_line);
                background: var(--_card);
                overflow: hidden;
            }
            .cs-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 14px;
                padding: 12px 15px;
                border-bottom: 1px solid var(--_line);
            }
            .cs-item:last-child { border-bottom: 0; }
            .cs-item-info { min-width: 0; flex: 1; }
            .cs-item-title {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 13.5px;
                font-weight: 650;
            }
            .cs-item-sub {
                margin-top: 2px;
                font-size: 12px;
                color: var(--_muted);
                line-height: 1.35;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* Toggle switch */
            .cs-sw {
                position: relative;
                width: 42px;
                height: 24px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.12);
                cursor: pointer;
                flex: 0 0 auto;
                padding: 0;
                transition: background-color 180ms ease, border-color 180ms ease;
            }
            .cs-sw::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: #ffffff;
                box-shadow: 0 2px 5px rgba(0, 0, 0, 0.32);
                transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            .cs-sw.on {
                background: var(--_accent);
                border-color: color-mix(in oklab, var(--_accent) 70%, #ffffff);
            }
            .cs-sw.on::after { transform: translateX(18px); }

            /* Clickable filter/type chips */
            .cs-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 7px;
            }
            .cs-toggle-chip {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                height: 32px;
                padding: 0 13px;
                border-radius: 999px;
                border: 1px solid var(--_line);
                background: rgba(255, 255, 255, 0.04);
                color: var(--_muted);
                font-size: 12.5px;
                font-weight: 650;
                cursor: pointer;
                transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
            }
            .cs-toggle-chip:hover { color: var(--_fg); border-color: rgba(255, 255, 255, 0.2); }
            .cs-toggle-chip.on {
                background: color-mix(in oklab, var(--_accent) 24%, transparent);
                border-color: color-mix(in oklab, var(--_accent) 60%, transparent);
                color: #ffffff;
            }

            /* Catalog rows */
            .cs-cat-list { display: flex; flex-direction: column; gap: 8px; }
            .cs-cat {
                border-radius: 14px;
                border: 1px solid var(--_line);
                background: var(--_card);
                overflow: hidden;
            }
            .cs-cat-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 10px 13px;
                flex-wrap: wrap;
            }
            .cs-cat-left {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 190px;
                flex: 1;
            }
            .cs-cat-input {
                height: 30px;
                min-width: 110px;
                max-width: 185px;
                padding: 0 9px;
                border-radius: 8px;
                border: 1px solid transparent;
                background: rgba(255, 255, 255, 0.04);
                font-size: 13px;
                font-weight: 650;
                outline: none;
                transition: border-color 140ms ease, background-color 140ms ease;
            }
            .cs-cat-input:hover, .cs-cat-input:focus {
                background: rgba(0, 0, 0, 0.3);
                border-color: color-mix(in oklab, var(--_accent) 60%, transparent);
            }
            .cs-cat-right {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
            }
            .cs-cat-genres {
                padding: 11px 13px;
                border-top: 1px solid var(--_line);
                background: rgba(0, 0, 0, 0.22);
            }
            .cs-chip-tag {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 3px 9px;
                border-radius: 999px;
                border: 1px solid var(--_line);
                background: rgba(255, 255, 255, 0.05);
                font-size: 11.5px;
            }
            .cs-chip-tag button {
                border: 0;
                background: transparent;
                color: var(--_muted);
                cursor: pointer;
                padding: 0;
                line-height: 1;
            }
            .cs-chip-tag button:hover { color: #fca5a5; }

            /* Inputs & Buttons */
            .cs-input {
                height: 34px;
                width: 100%;
                padding: 0 11px;
                border-radius: 10px;
                border: 1px solid var(--_line);
                background: rgba(0, 0, 0, 0.28);
                font-size: 13px;
                outline: none;
            }
            .cs-input:focus { border-color: color-mix(in oklab, var(--_accent) 70%, #ffffff); }
            .cs-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
            .cs-field { display: flex; flex-direction: column; gap: 5px; }
            .cs-field label { font-size: 11.5px; font-weight: 650; color: var(--_muted); }

            .cs-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                height: 34px;
                padding: 0 13px;
                border-radius: 10px;
                border: 1px solid var(--_line);
                background: rgba(255, 255, 255, 0.06);
                color: var(--_fg);
                font-size: 12.5px;
                font-weight: 650;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 140ms ease, border-color 140ms ease;
            }
            .cs-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); border-color: rgba(255, 255, 255, 0.2); }
            .cs-btn:disabled { opacity: 0.4; cursor: not-allowed; }
            .cs-btn.primary {
                background: var(--_accent);
                border-color: color-mix(in oklab, var(--_accent) 75%, #ffffff);
                color: #ffffff;
            }
            .cs-btn.primary:hover:not(:disabled) { filter: brightness(1.08); }
            .cs-btn.danger {
                background: color-mix(in oklab, var(--_danger) 15%, transparent);
                border-color: color-mix(in oklab, var(--_danger) 42%, transparent);
                color: #fca5a5;
            }
            .cs-btn.sm { height: 28px; padding: 0 10px; font-size: 11.5px; border-radius: 8px; }
            .cs-btn.ico { width: 28px; height: 28px; padding: 0; border-radius: 8px; }

            /* Alert */
            .cs-alert {
                padding: 10px 13px;
                border-radius: 12px;
                font-size: 12px;
                line-height: 1.45;
                margin-bottom: 14px;
                border: 1px solid var(--_line);
                background: rgba(255, 255, 255, 0.035);
                color: var(--_muted);
            }
            .cs-alert.warn {
                background: color-mix(in oklab, var(--_warn) 12%, transparent);
                border-color: color-mix(in oklab, var(--_warn) 38%, transparent);
                color: #fde68a;
            }
            .cs-alert.error {
                background: color-mix(in oklab, var(--_danger) 14%, transparent);
                border-color: color-mix(in oklab, var(--_danger) 42%, transparent);
                color: #fecaca;
            }

            /* Raw JSON drawer */
            .cs-json-area {
                width: 100%;
                min-height: 280px;
                padding: 12px;
                border-radius: 12px;
                border: 1px solid var(--_line);
                background: rgba(0, 0, 0, 0.38);
                color: #e2e8f0;
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-size: 12px;
                line-height: 1.5;
                resize: vertical;
                outline: none;
            }

            /* Restore strip */
            .cs-restore-strip {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
                margin-top: 10px;
                padding: 10px 12px;
                border-radius: 12px;
                border: 1px dashed rgba(255, 255, 255, 0.14);
            }

            /* Order number */
            .cs-idx {
                width: 24px;
                height: 24px;
                border-radius: 7px;
                background: rgba(255, 255, 255, 0.07);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                font-size: 11.5px;
                font-weight: 700;
                color: var(--_muted);
                flex: 0 0 auto;
            }

            /* Footer */
            .cs-foot {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 13px 22px;
                border-top: 1px solid var(--_line);
                background: rgba(0, 0, 0, 0.18);
                flex: 0 0 auto;
                flex-wrap: wrap;
            }
            .cs-foot-status {
                font-size: 12px;
                color: var(--_muted);
                min-width: 0;
                flex: 1;
            }
            .cs-foot-status.success { color: #86efac; }
            .cs-foot-status.error { color: #fca5a5; }
            .cs-foot-status.warn { color: #fcd34d; }
            .cs-foot-actions { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
        `;

        dialogEl = document.createElement("dialog");
        dialogEl.className = "cs-dialog";
        dialogEl.setAttribute("closedby", "any");
        dialogEl.setAttribute("aria-labelledby", "cs-dialog-title");

        if (!("closedBy" in HTMLDialogElement.prototype)) {
            let pressedOutside = false;
            const isOutside = (e) => {
                const r = dialogEl.getBoundingClientRect();
                return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
            };
            dialogEl.addEventListener("pointerdown", (e) => {
                pressedOutside = isOutside(e);
            });
            dialogEl.addEventListener("pointerup", (e) => {
                if (pressedOutside && isOutside(e)) dialogEl.close();
            });
        }

        dialogEl.addEventListener("close", () => {
            state.open = false;
            if (hostEl) {
                hostEl.removeAttribute("role");
                hostEl.removeAttribute("aria-modal");
            }
        });

        dialogEl.addEventListener("click", onDialogClick);
        dialogEl.addEventListener("change", onDialogChange);
        dialogEl.addEventListener("input", onDialogInput);

        shadowRoot.append(style, dialogEl);
    }

    async function openStudioModal(targetTransportUrl) {
        ensureModalHost();
        state.loading = true;
        state.saving = false;
        state.dirty = false;
        state.activeTab = "controls";
        state.showRawJson = false;
        state.showAdvanced = false;
        state.confirmReset = false;
        state.expandedGenresKey = null;
        state.backups = loadBackups();
        setStatus("Loading your Stremio addons...", "info");
        state.open = true;

        hostEl.setAttribute("role", "dialog");
        hostEl.setAttribute("aria-modal", "true");
        if (!dialogEl.open) dialogEl.showModal();
        render();

        try {
            const { authKey, addons: localAddons } = await getAuthAndAddons();
            let addons = localAddons;
            if (authKey) {
                try {
                    addons = await fetchCloudAddons(authKey);
                } catch {}
            }
            if (!addons.length) throw new Error("No installed addons found. Sign in to Stremio first.");

            state.addons = deepClone(addons);
            state.originalAddons = deepClone(addons);

            let idx = targetTransportUrl ? state.addons.findIndex((a) => a.transportUrl === targetTransportUrl) : -1;
            if (idx === -1) idx = state.addons.findIndex((a) => isCinemetaAddon(a));
            state.selectedAddonIndex = idx >= 0 ? idx : 0;
            syncRawJsonFromSelected();

            fetchOfficialCinemetaManifest()
                .then(() => {
                    if (state.open) render();
                })
                .catch(() => {});

            setStatus(
                authKey
                    ? "Ready — changes sync live across all your Stremio devices."
                    : "Guest mode — sign in to save changes to your account.",
                authKey ? "info" : "warn"
            );
        } catch (err) {
            setStatus(err.message || "Failed to load addons.", "error");
        } finally {
            state.loading = false;
            render();
        }
    }

    async function saveAndSyncCollection() {
        if (state.saving) return;
        const { authKey } = await getAuthAndAddons();
        if (!authKey) {
            setStatus("Sign in to your Stremio account to save & sync.", "error");
            render();
            return;
        }

        for (let i = 0; i < state.addons.length; i++) {
            const errs = validateAddonDescriptor(state.addons[i]);
            if (errs.length) {
                const name = state.addons[i]?.manifest?.name || `Addon #${i + 1}`;
                setStatus(`${name}: ${errs[0]}`, "error");
                render();
                return;
            }
        }

        state.saving = true;
        setStatus("Saving backup & syncing to Stremio...", "info");
        render();

        try {
            if (!loadBackups().length || state.dirty) {
                createBackup("Auto-Backup before Save", state.originalAddons);
            }
            await pushCloudAddons(authKey, state.addons);
            state.originalAddons = deepClone(state.addons);
            state.dirty = false;
            setStatus("Saved & synced live!", "success");
            showToast("Addon changes saved and synced!", "success");
            scheduleSync(350);
        } catch (err) {
            setStatus(`Save failed: ${err.message || err}`, "error");
            showToast(`Save failed: ${err.message || err}`, "error");
        } finally {
            state.saving = false;
            render();
        }
    }

    // =========================================================================
    // ADAPTIVE RENDERERS (CLEAN, SIMPLE, MODERN)
    // =========================================================================
    function renderCatalogsSection(addon, info) {
        const catalogs = Array.isArray(addon.manifest?.catalogs) ? addon.manifest.catalogs : [];
        const refManifest = info.isCine ? state.officialManifest : state.fetchedManifests[addon.transportUrl];
        const refCatalogs = Array.isArray(refManifest?.catalogs) ? refManifest.catalogs : [];
        const presentKeys = new Set(catalogs.map((c) => `${c.type}:${c.id}`));
        const missingRef = refCatalogs.filter((c) => !presentKeys.has(`${c.type}:${c.id}`));

        return `
            <div class="cs-sec">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Catalogs (${catalogs.length})</h2>
                    <div class="cs-cat-right">
                        ${
                            !info.isCine
                                ? `<button type="button" class="cs-btn sm" data-action="fetch-live-manifest">Refresh Official List</button>`
                                : ""
                        }
                    </div>
                </div>
                ${
                    catalogs.length
                        ? `
                    <div class="cs-cat-list">
                        ${catalogs
                            .map((cat, idx) => {
                                const sys = isSystemCatalog(cat);
                                const mode = getCatalogVisibilityMode(cat);
                                const searchOn = catalogHasSearch(cat);
                                const hasGenres = catalogHasGenreOptions(cat);
                                const key = `${cat.type}:${cat.id}`;
                                const gp = getCatalogExtras(cat).find((e) => e && e.name === "genre");
                                const genres = Array.isArray(gp?.options) ? gp.options : Array.isArray(cat.genres) ? cat.genres : [];
                                const expanded = state.expandedGenresKey === key;

                                return `
                                    <div class="cs-cat">
                                        <div class="cs-cat-row">
                                            <div class="cs-cat-left">
                                                <span class="cs-pill ${cat.type === "movie" ? "accent" : "ok"}">${escapeHtml(cat.type)}</span>
                                                <input type="text" class="cs-cat-input" value="${escapeHtml(cat.name || cat.id)}" data-cat-rename="${idx}" aria-label="Catalog name" title="Click to rename">
                                                ${sys ? `<span class="cs-pill warn">System</span>` : ""}
                                            </div>
                                            <div class="cs-cat-right">
                                                ${
                                                    !sys
                                                        ? `
                                                    <div class="cs-seg compact" role="group" aria-label="Visibility">
                                                        <button type="button" class="cs-seg-btn ${mode === "home_discover" ? "active" : ""}" data-cat-mode-btn="${idx}:home_discover" title="Show on Home & Discover">Home</button>
                                                        ${
                                                            hasGenres
                                                                ? `<button type="button" class="cs-seg-btn ${mode === "discover_only" ? "active" : ""}" data-cat-mode-btn="${idx}:discover_only" title="Hide from Home, keep in Discover">Discover</button>`
                                                                : ""
                                                        }
                                                        <button type="button" class="cs-seg-btn ${mode === "search_only" ? "active" : ""}" data-cat-mode-btn="${idx}:search_only" title="Hide from Home & Discover, use for Search only">Search Only</button>
                                                    </div>
                                                    <button type="button" class="cs-btn sm ${searchOn ? "primary" : ""}" data-cat-search="${idx}" title="Toggle Global Search for this catalog">Search</button>
                                                    ${
                                                        hasGenres || genres.length
                                                            ? `<button type="button" class="cs-btn sm" data-cat-genres-toggle="${escapeHtml(key)}">Genres (${genres.length})</button>`
                                                            : ""
                                                    }
                                                `
                                                        : `<span class="cs-hint">${cat.id === "last-videos" ? "Notifications" : "Calendar"}</span>`
                                                }
                                                <button type="button" class="cs-btn ico" data-cat-move="${idx}:up" ${idx === 0 ? "disabled" : ""} title="Move up">&#8593;</button>
                                                <button type="button" class="cs-btn ico" data-cat-move="${idx}:down" ${idx === catalogs.length - 1 ? "disabled" : ""} title="Move down">&#8595;</button>
                                                <button type="button" class="cs-btn ico danger" data-cat-del="${idx}" title="Remove catalog">&times;</button>
                                            </div>
                                        </div>
                                        ${
                                            expanded && !sys
                                                ? `
                                            <div class="cs-cat-genres">
                                                <div class="cs-chips" style="margin-bottom:8px;">
                                                    ${genres
                                                        .map(
                                                            (g, gi) =>
                                                                `<span class="cs-chip-tag">${escapeHtml(g)}<button type="button" data-genre-del="${idx}:${gi}" aria-label="Remove">&times;</button></span>`
                                                        )
                                                        .join("")}
                                                </div>
                                                <div style="display:flex;gap:6px;">
                                                    <input type="text" class="cs-input" style="height:28px;flex:1;" id="cs-new-genre-${idx}" placeholder="Add genre or year...">
                                                    <button type="button" class="cs-btn sm" data-genre-add="${idx}">Add</button>
                                                    ${info.isCine ? `<button type="button" class="cs-btn sm" data-genre-reset="${idx}">Reset</button>` : ""}
                                                </div>
                                            </div>
                                        `
                                                : ""
                                        }
                                    </div>
                                `;
                            })
                            .join("")}
                    </div>
                `
                        : `<div class="cs-alert">All catalogs are hidden for this addon.</div>`
                }
                ${
                    missingRef.length
                        ? `
                    <div class="cs-restore-strip">
                        <span class="cs-hint">Restore:</span>
                        ${missingRef
                            .map(
                                (c) =>
                                    `<button type="button" class="cs-btn sm" data-cat-restore="${escapeHtml(c.type)}:${escapeHtml(c.id)}">+ ${escapeHtml(c.name || c.id)} (${escapeHtml(c.type)})</button>`
                            )
                            .join("")}
                    </div>
                `
                        : ""
                }
            </div>
        `;
    }

    function renderAdaptiveControls(addon) {
        const info = classifyAddon(addon);
        const m = addon.manifest || {};
        const isProtected = Boolean(addon.flags?.protected);
        const hasAltMeta = hasAlternativeMetaAddon(state.addons);
        const types = Array.isArray(m.types) ? m.types : [];
        const commonTypes = Array.from(new Set([...types, "movie", "series", "anime", "tv"]));
        const pos = state.selectedAddonIndex + 1;
        const configUrl = info.configurable
            ? String(addon.transportUrl || "").replace(/\/manifest\.json(\?.*)?$/i, "/configure")
            : "";

        // 1. Cinemeta-only 1-Click Presets
        const presetsHtml = info.isCine
            ? `
                <div class="cs-sec">
                    <div class="cs-sec-head">
                        <h2 class="cs-sec-title">Quick Presets</h2>
                        <button type="button" class="cs-btn sm" data-preset="factory">Reset Default</button>
                    </div>
                    <div class="cs-presets">
                        <button type="button" class="cs-preset" data-preset="clean_home">
                            <strong>Clean Home</strong>
                            <span>Hide Popular &amp; Featured from Home, keep Search</span>
                        </button>
                        <button type="button" class="cs-preset" data-preset="new_on_home">
                            <strong>New on Home</strong>
                            <span>Put New Movies &amp; Series on Home Board</span>
                        </button>
                        <button type="button" class="cs-preset" data-preset="search_only">
                            <strong>Search Only</strong>
                            <span>No Home or Discover rows, Search + Meta only</span>
                        </button>
                        <button type="button" class="cs-preset" data-preset="minimal_aio">
                            <strong>For TMDB / AIO</strong>
                            <span>Strip Cinemeta catalogs${hasAltMeta ? " & meta" : " safely"}</span>
                        </button>
                    </div>
                </div>
            `
            : "";

        // 2. Adaptive Essentials Card (ONLY controls relevant to THIS addon!)
        const essentialItems = [];

        if (info.isCine || isProtected) {
            essentialItems.push(`
                <div class="cs-item">
                    <div class="cs-item-info">
                        <div class="cs-item-title">Unlock Protection <span class="cs-pill ${isProtected ? "warn" : "ok"}">${isProtected ? "Locked" : "Unlocked"}</span></div>
                        <div class="cs-item-sub">Allows Uninstall, Addon Toggle, and full control</div>
                    </div>
                    <button type="button" class="cs-sw ${!isProtected ? "on" : ""}" data-toggle="unlocked" aria-label="Unlock protection"></button>
                </div>
            `);
        }

        if (info.isCine || info.hasMeta) {
            essentialItems.push(`
                <div class="cs-item">
                    <div class="cs-item-info">
                        <div class="cs-item-title">Metadata Provider ${hasAltMeta && info.isCine ? `<span class="cs-pill ok">Alt Meta Found</span>` : ""}</div>
                        <div class="cs-item-sub">Supplies posters, descriptions &amp; episode lists</div>
                    </div>
                    <button type="button" class="cs-sw ${hasResource(m, "meta") ? "on" : ""}" data-toggle="res:meta" aria-label="Toggle metadata"></button>
                </div>
            `);
        }

        if (info.isCine) {
            essentialItems.push(`
                <div class="cs-item">
                    <div class="cs-item-info">
                        <div class="cs-item-title">New Episode Notifications</div>
                        <div class="cs-item-sub">Show badges when new episodes air</div>
                    </div>
                    <button type="button" class="cs-sw ${Boolean(m.behaviorHints?.newEpisodeNotifications) ? "on" : ""}" data-toggle="newEpNotif" aria-label="Toggle notifications"></button>
                </div>
            `);
        }

        // For non-Cinemeta addons: show quick priority + configure link right here!
        if (!info.isCine) {
            essentialItems.push(`
                <div class="cs-item">
                    <div class="cs-item-info">
                        <div class="cs-item-title">Addon Name</div>
                        <div class="cs-item-sub">Customize how it appears in your Stremio list</div>
                    </div>
                    <input type="text" class="cs-input" style="max-width:240px;" data-field="manifest.name" value="${escapeHtml(m.name || "")}">
                </div>
            `);

            essentialItems.push(`
                <div class="cs-item">
                    <div class="cs-item-info">
                        <div class="cs-item-title">Priority Position <span class="cs-pill accent">#${pos} of ${state.addons.length}</span></div>
                        <div class="cs-item-sub">${info.kind === "stream" ? "Higher addons show streams first" : info.kind === "subtitles" ? "Higher addons load subtitles first" : "Higher addons appear first on Home & Discover"}</div>
                    </div>
                    <div class="cs-cat-right">
                        <button type="button" class="cs-btn sm" data-order-move="${state.selectedAddonIndex}:top" ${state.selectedAddonIndex === 0 ? "disabled" : ""}>Top</button>
                        <button type="button" class="cs-btn ico" data-order-move="${state.selectedAddonIndex}:up" ${state.selectedAddonIndex === 0 ? "disabled" : ""}>&#8593;</button>
                        <button type="button" class="cs-btn ico" data-order-move="${state.selectedAddonIndex}:down" ${state.selectedAddonIndex === state.addons.length - 1 ? "disabled" : ""}>&#8595;</button>
                        ${configUrl ? `<a class="cs-btn sm primary" href="${escapeHtml(configUrl)}" target="_blank" rel="noopener" style="text-decoration:none;">Configure ↗</a>` : ""}
                    </div>
                </div>
            `);
        }

        // 3. Supported Types chips (especially useful for Stream / Subtitle / Catalog addons)
        const typesSectionHtml =
            !info.isCine || state.showAdvanced
                ? `
                <div class="cs-sec">
                    <div class="cs-sec-head">
                        <h2 class="cs-sec-title">Supported Media Types</h2>
                        <span class="cs-hint">Click to enable or disable</span>
                    </div>
                    <div class="cs-chips">
                        ${commonTypes
                            .map((t) => {
                                const on = types.includes(t);
                                return `<button type="button" class="cs-toggle-chip ${on ? "on" : ""}" data-type-toggle="${escapeHtml(t)}">${escapeHtml(t.charAt(0).toUpperCase() + t.slice(1))}</button>`;
                            })
                            .join("")}
                    </div>
                </div>
            `
                : "";

        // 4. Catalogs section — ONLY shown if this addon actually has catalogs (or is Cinemeta)
        const catalogsHtml = info.hasCatalogs || info.isCine ? renderCatalogsSection(addon, info) : "";

        // 5. Optional warning if Cinemeta meta disabled with no replacement
        const metaWarnHtml =
            info.isCine && !hasResource(m, "meta") && !hasAltMeta
                ? `<div class="cs-alert warn">Cinemeta Metadata is OFF and no replacement (TMDB / AIOMetadata) is installed. Install one first so posters &amp; Continue Watching stay working.</div>`
                : "";

        // 6. Collapsible Advanced & Raw JSON (hidden by default for clean simplicity!)
        const advancedHtml = `
            <div class="cs-sec">
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="cs-btn sm" data-action="toggle-advanced">${state.showAdvanced ? "Hide" : "Show"} Identity &amp; Resources</button>
                    <button type="button" class="cs-btn sm ${state.showRawJson ? "primary" : ""}" data-action="toggle-json">&lt;/&gt; Raw Manifest JSON</button>
                </div>
                ${
                    state.showAdvanced
                        ? `
                    <div class="cs-card-group" style="margin-top:10px;padding:14px;">
                        <div class="cs-grid-2">
                            <div class="cs-field">
                                <label>Display Name</label>
                                <input class="cs-input" type="text" data-field="manifest.name" value="${escapeHtml(m.name || "")}">
                            </div>
                            <div class="cs-field">
                                <label>ID Prefixes (comma-separated)</label>
                                <input class="cs-input" type="text" data-field="manifest.idPrefixes" value="${escapeHtml((m.idPrefixes || []).join(", "))}" placeholder="tt">
                            </div>
                            <div class="cs-field" style="grid-column:1 / -1;">
                                <label>Description</label>
                                <input class="cs-input" type="text" data-field="manifest.description" value="${escapeHtml(m.description || "")}">
                            </div>
                        </div>
                        <div style="margin-top:12px;">
                            <div class="cs-hint" style="margin-bottom:6px;">Active Resources:</div>
                            <div class="cs-chips">
                                ${["catalog", "meta", "stream", "subtitles", "addon_catalog"]
                                    .map((r) => {
                                        const on = hasResource(m, r);
                                        return `<button type="button" class="cs-toggle-chip ${on ? "on" : ""}" data-toggle="res:${r}">${r}</button>`;
                                    })
                                    .join("")}
                            </div>
                        </div>
                    </div>
                `
                        : ""
                }
                ${
                    state.showRawJson
                        ? `
                    <div style="margin-top:10px;">
                        ${state.rawJsonError ? `<div class="cs-alert error">${escapeHtml(state.rawJsonError)}</div>` : ""}
                        <textarea class="cs-json-area" id="cs-raw-json" spellcheck="false">${escapeHtml(state.rawJsonText)}</textarea>
                        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
                            <button type="button" class="cs-btn sm" data-json-action="format">Format</button>
                            <button type="button" class="cs-btn sm primary" data-json-action="apply">Apply JSON</button>
                        </div>
                    </div>
                `
                        : ""
                }
            </div>
        `;

        return `
            ${presetsHtml}
            ${metaWarnHtml}
            ${
                essentialItems.length
                    ? `<div class="cs-sec"><div class="cs-card-group">${essentialItems.join("")}</div></div>`
                    : ""
            }
            ${typesSectionHtml}
            ${catalogsHtml}
            ${advancedHtml}
        `;
    }

    function renderOrderTab() {
        return `
            <div class="cs-sec">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Addon Priority (${state.addons.length})</h2>
                    <span class="cs-hint">Click any addon to edit its controls</span>
                </div>
                <div class="cs-card-group">
                    ${state.addons
                        .map((a, idx) => {
                            const info = classifyAddon(a);
                            const active = idx === state.selectedAddonIndex;
                            return `
                                <div class="cs-item" style="${active ? "background:color-mix(in oklab, var(--_accent) 10%, transparent);" : ""}">
                                    <span class="cs-idx">${idx + 1}</span>
                                    <div class="cs-item-info" style="cursor:pointer;" data-order-edit="${idx}">
                                        <div class="cs-item-title">
                                            ${escapeHtml(a.manifest?.name || "Addon")}
                                            ${info.badges.slice(0, 3).map((b) => `<span class="cs-pill ${b.tone}">${escapeHtml(b.text)}</span>`).join("")}
                                        </div>
                                        <div class="cs-item-sub">${escapeHtml(info.label)} · v${escapeHtml(a.manifest?.version || "?")}</div>
                                    </div>
                                    <div class="cs-cat-right">
                                        <button type="button" class="cs-btn sm" data-order-edit="${idx}">Edit</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:up" ${idx === 0 ? "disabled" : ""} title="Move up">&#8593;</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:down" ${idx === state.addons.length - 1 ? "disabled" : ""} title="Move down">&#8595;</button>
                                        <button type="button" class="cs-btn ico danger" data-order-del="${idx}" title="Remove">&times;</button>
                                    </div>
                                </div>
                            `;
                        })
                        .join("")}
                </div>
            </div>
        `;
    }

    function renderSafetyTab() {
        const backups = state.backups;
        return `
            <div class="cs-sec">
                <div class="cs-sec-head"><h2 class="cs-sec-title">Factory Reset &amp; Backup</h2></div>
                <div class="cs-card-group">
                    <div class="cs-item">
                        <div class="cs-item-info">
                            <div class="cs-item-title">Reset Cinemeta to Official Default</div>
                            <div class="cs-item-sub">Restores stock Cinemeta from v3-cinemeta.strem.io (even if deleted)</div>
                        </div>
                        <button type="button" class="cs-btn sm ${state.confirmReset ? "danger" : ""}" data-backup-action="reset-cinemeta">
                            ${state.confirmReset ? "Confirm Reset" : "Reset Cinemeta"}
                        </button>
                    </div>
                    <div class="cs-item">
                        <div class="cs-item-info">
                            <div class="cs-item-title">Backup File</div>
                            <div class="cs-item-sub">Save a snapshot or export/import your full addon collection</div>
                        </div>
                        <div class="cs-cat-right">
                            <button type="button" class="cs-btn sm" data-backup-action="create">Snapshot</button>
                            <button type="button" class="cs-btn sm" data-backup-action="export">Export</button>
                            <button type="button" class="cs-btn sm" data-backup-action="import">Import</button>
                        </div>
                    </div>
                </div>
            </div>

            <div class="cs-sec">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Saved Snapshots (${backups.length})</h2>
                    <span class="cs-hint">Auto-saved before every sync</span>
                </div>
                ${
                    backups.length
                        ? `
                    <div class="cs-card-group">
                        ${backups
                            .map(
                                (b) => `
                            <div class="cs-item">
                                <div class="cs-item-info">
                                    <div class="cs-item-title">${escapeHtml(b.label)} <span class="cs-pill">${b.count} addons</span></div>
                                    <div class="cs-item-sub">${escapeHtml(new Date(b.ts).toLocaleString())}</div>
                                </div>
                                <div class="cs-cat-right">
                                    <button type="button" class="cs-btn sm primary" data-backup-restore="${escapeHtml(b.id)}">Restore</button>
                                    <button type="button" class="cs-btn ico danger" data-backup-del="${escapeHtml(b.id)}" title="Delete">&times;</button>
                                </div>
                            </div>
                        `
                            )
                            .join("")}
                    </div>
                `
                        : `<div class="cs-alert">No snapshots yet. One is saved automatically before your first sync.</div>`
                }
            </div>
        `;
    }

    function render() {
        if (!dialogEl) return;
        const addon = getSelectedAddon();
        const info = classifyAddon(addon);
        const logo = addon?.manifest?.logo || "";

        let bodyHtml = "";
        if (state.loading) bodyHtml = `<div class="cs-alert">Loading your Stremio addons...</div>`;
        else if (!addon) bodyHtml = `<div class="cs-alert error">No addons found. Sign in to Stremio first.</div>`;
        else if (state.activeTab === "controls") bodyHtml = renderAdaptiveControls(addon);
        else if (state.activeTab === "order") bodyHtml = renderOrderTab();
        else bodyHtml = renderSafetyTab();

        const optionsHtml = state.addons
            .map((a, idx) => {
                const tag = isCinemetaAddon(a) ? " ★" : "";
                return `<option value="${idx}" ${idx === state.selectedAddonIndex ? "selected" : ""}>${escapeHtml(a.manifest?.name || `Addon #${idx + 1}`)}${tag}</option>`;
            })
            .join("");

        dialogEl.innerHTML = `
            <div class="cs-head">
                <div class="cs-head-left">
                    <div class="cs-addon-avatar">
                        ${logo ? `<img src="${escapeHtml(logo)}" alt="" onerror="this.remove()">` : SLIDERS_SVG}
                    </div>
                    <div style="min-width:0;">
                        <select id="cs-dialog-title" class="cs-addon-picker" data-select-addon aria-label="Switch addon to customize">
                            ${optionsHtml}
                        </select>
                        <div class="cs-meta-line">
                            ${info.badges.map((b) => `<span class="cs-pill ${b.tone}">${escapeHtml(b.text)}</span>`).join("")}
                            ${state.dirty ? `<span class="cs-pill warn">Unsaved</span>` : ""}
                        </div>
                    </div>
                </div>
                <div class="cs-nav-wrap">
                    <div class="cs-seg" role="tablist">
                        <button type="button" role="tab" class="cs-seg-btn ${state.activeTab === "controls" ? "active" : ""}" data-tab="controls">Controls</button>
                        <button type="button" role="tab" class="cs-seg-btn ${state.activeTab === "order" ? "active" : ""}" data-tab="order">Order</button>
                        <button type="button" role="tab" class="cs-seg-btn ${state.activeTab === "safety" ? "active" : ""}" data-tab="safety">Safety</button>
                    </div>
                    <button type="button" class="cs-close-btn" data-action="close" aria-label="Close" title="Close (Esc)">&times;</button>
                </div>
            </div>

            <div class="cs-body">${bodyHtml}</div>

            <div class="cs-foot">
                <div class="cs-foot-status ${escapeHtml(state.statusKind)}">${escapeHtml(state.statusMsg)}</div>
                <div class="cs-foot-actions">
                    <button type="button" class="cs-btn" data-action="close">Close</button>
                    <button type="button" class="cs-btn primary" data-action="save" ${state.loading || state.saving ? "disabled" : ""}>
                        ${state.saving ? "Syncing..." : "Save & Sync"}
                    </button>
                </div>
            </div>
        `;
    }

    // =========================================================================
    // DIALOG EVENT HANDLERS
    // =========================================================================
    async function onDialogClick(e) {
        const orderRow = e.target.closest("[data-order-edit]");
        const target = e.target.closest("button");

        if (!target && orderRow) {
            state.selectedAddonIndex = Number(orderRow.getAttribute("data-order-edit")) || 0;
            state.activeTab = "controls";
            state.expandedGenresKey = null;
            state.showRawJson = false;
            syncRawJsonFromSelected();
            render();
            return;
        }
        if (!target) return;

        const action = target.getAttribute("data-action");
        if (action === "close") {
            dialogEl.close();
            return;
        }
        if (action === "save") {
            await saveAndSyncCollection();
            return;
        }
        if (action === "toggle-advanced") {
            state.showAdvanced = !state.showAdvanced;
            render();
            return;
        }
        if (action === "toggle-json") {
            state.showRawJson = !state.showRawJson;
            if (state.showRawJson) syncRawJsonFromSelected();
            render();
            return;
        }
        if (action === "fetch-live-manifest") {
            const addon = getSelectedAddon();
            if (!addon) return;
            setStatus("Fetching live manifest...", "info");
            render();
            try {
                await fetchAddonLiveManifest(addon.transportUrl);
                setStatus("Loaded official catalog list — click any removed catalog below to restore.", "success");
            } catch (err) {
                setStatus(`Could not fetch live manifest: ${err.message}`, "error");
            }
            render();
            return;
        }

        const tab = target.getAttribute("data-tab");
        if (tab) {
            state.activeTab = tab;
            render();
            return;
        }

        const preset = target.getAttribute("data-preset");
        if (preset) {
            await applyCinemetaPreset(preset);
            return;
        }

        const addon = getSelectedAddon();

        const toggle = target.getAttribute("data-toggle");
        if (toggle && addon) {
            if (toggle === "unlocked") {
                addon.flags = addon.flags || {};
                addon.flags.protected = !Boolean(addon.flags.protected);
            } else if (toggle.startsWith("res:")) {
                const resName = toggle.slice(4);
                toggleResource(addon.manifest, resName, !hasResource(addon.manifest, resName));
            } else if (toggle === "newEpNotif") {
                addon.manifest.behaviorHints = addon.manifest.behaviorHints || {};
                addon.manifest.behaviorHints.newEpisodeNotifications = !Boolean(
                    addon.manifest.behaviorHints.newEpisodeNotifications
                );
            }
            markDirty();
            render();
            return;
        }

        const typeToggle = target.getAttribute("data-type-toggle");
        if (typeToggle && addon) {
            addon.manifest.types = Array.isArray(addon.manifest.types) ? addon.manifest.types : [];
            const exists = addon.manifest.types.includes(typeToggle);
            if (exists) {
                if (addon.manifest.types.length > 1) {
                    addon.manifest.types = addon.manifest.types.filter((t) => t !== typeToggle);
                } else {
                    setStatus("Keep at least one media type enabled.", "warn");
                    render();
                    return;
                }
            } else {
                addon.manifest.types.push(typeToggle);
            }
            markDirty();
            render();
            return;
        }

        const catModeBtn = target.getAttribute("data-cat-mode-btn");
        if (catModeBtn && addon) {
            const [idxStr, mode] = catModeBtn.split(":");
            const cat = addon.manifest?.catalogs?.[Number(idxStr)];
            if (cat) {
                setCatalogVisibilityMode(addon, cat, mode);
                markDirty();
                render();
            }
            return;
        }

        const catSearch = target.getAttribute("data-cat-search");
        if (catSearch !== null && addon) {
            const cat = addon.manifest?.catalogs?.[Number(catSearch)];
            if (cat) {
                setCatalogSearchEnabled(addon, cat, !catalogHasSearch(cat));
                markDirty();
                render();
            }
            return;
        }

        const gKey = target.getAttribute("data-cat-genres-toggle");
        if (gKey) {
            state.expandedGenresKey = state.expandedGenresKey === gKey ? null : gKey;
            render();
            return;
        }

        const catMove = target.getAttribute("data-cat-move");
        if (catMove && addon && Array.isArray(addon.manifest?.catalogs)) {
            const [idxStr, dir] = catMove.split(":");
            const idx = Number(idxStr);
            const next = dir === "up" ? idx - 1 : idx + 1;
            const list = addon.manifest.catalogs;
            if (next >= 0 && next < list.length) {
                const [item] = list.splice(idx, 1);
                list.splice(next, 0, item);
                markDirty();
                render();
            }
            return;
        }

        const catDel = target.getAttribute("data-cat-del");
        if (catDel !== null && addon && Array.isArray(addon.manifest?.catalogs)) {
            addon.manifest.catalogs.splice(Number(catDel), 1);
            markDirty();
            render();
            return;
        }

        const catRestore = target.getAttribute("data-cat-restore");
        if (catRestore && addon) {
            const [type, id] = catRestore.split(":");
            const tpl = findTemplateCatalog(addon, type, id);
            if (tpl) {
                addon.manifest.catalogs = addon.manifest.catalogs || [];
                addon.manifest.catalogs.push(tpl);
                markDirty();
                render();
            }
            return;
        }

        const genreDel = target.getAttribute("data-genre-del");
        if (genreDel && addon) {
            const [ci, gi] = genreDel.split(":").map(Number);
            const cat = addon.manifest?.catalogs?.[ci];
            if (cat) {
                cat.extra = deepClone(getCatalogExtras(cat));
                const gp = cat.extra.find((x) => x.name === "genre");
                if (gp && Array.isArray(gp.options)) {
                    gp.options.splice(gi, 1);
                    syncShortExtraFields(cat);
                    markDirty();
                    render();
                }
            }
            return;
        }

        const genreAdd = target.getAttribute("data-genre-add");
        if (genreAdd !== null && addon) {
            const ci = Number(genreAdd);
            const input = shadowRoot.getElementById(`cs-new-genre-${ci}`);
            const val = (input?.value || "").trim();
            const cat = addon.manifest?.catalogs?.[ci];
            if (val && cat) {
                cat.extra = deepClone(getCatalogExtras(cat));
                let gp = cat.extra.find((x) => x.name === "genre");
                if (!gp) {
                    gp = { name: "genre", options: [] };
                    cat.extra.unshift(gp);
                }
                gp.options = Array.isArray(gp.options) ? gp.options : [];
                if (!gp.options.includes(val)) gp.options.push(val);
                syncShortExtraFields(cat);
                markDirty();
                render();
            }
            return;
        }

        const genreReset = target.getAttribute("data-genre-reset");
        if (genreReset !== null && addon) {
            const ci = Number(genreReset);
            const cat = addon.manifest?.catalogs?.[ci];
            if (cat) {
                const tpl = findTemplateCatalog(addon, cat.type, cat.id);
                const offGp = tpl?.extra?.find((x) => x.name === "genre");
                if (offGp && Array.isArray(offGp.options)) {
                    cat.extra = deepClone(getCatalogExtras(cat));
                    let gp = cat.extra.find((x) => x.name === "genre");
                    if (!gp) {
                        gp = { name: "genre", options: [] };
                        cat.extra.unshift(gp);
                    }
                    gp.options = [...offGp.options];
                    syncShortExtraFields(cat);
                    markDirty();
                    render();
                }
            }
            return;
        }

        const orderEdit = target.getAttribute("data-order-edit");
        if (orderEdit !== null) {
            state.selectedAddonIndex = Number(orderEdit);
            state.activeTab = "controls";
            state.expandedGenresKey = null;
            state.showRawJson = false;
            syncRawJsonFromSelected();
            render();
            return;
        }

        const orderMove = target.getAttribute("data-order-move");
        if (orderMove) {
            const [idxStr, dir] = orderMove.split(":");
            const idx = Number(idxStr);
            const currentSelected = state.addons[state.selectedAddonIndex];
            const [item] = state.addons.splice(idx, 1);
            let nextIdx = idx;
            if (dir === "top") nextIdx = 0;
            else if (dir === "up") nextIdx = Math.max(0, idx - 1);
            else if (dir === "down") nextIdx = Math.min(state.addons.length, idx + 1);
            else if (dir === "bottom") nextIdx = state.addons.length;
            state.addons.splice(nextIdx, 0, item);
            state.selectedAddonIndex = Math.max(0, state.addons.indexOf(currentSelected));
            markDirty();
            render();
            return;
        }

        const orderDel = target.getAttribute("data-order-del");
        if (orderDel !== null) {
            if (state.addons.length <= 1) {
                setStatus("Cannot remove the last remaining addon.", "warn");
                render();
                return;
            }
            state.addons.splice(Number(orderDel), 1);
            if (state.selectedAddonIndex >= state.addons.length) {
                state.selectedAddonIndex = Math.max(0, state.addons.length - 1);
            }
            markDirty();
            render();
            return;
        }

        const jsonAct = target.getAttribute("data-json-action");
        if (jsonAct) {
            const ta = shadowRoot.getElementById("cs-raw-json");
            const raw = ta ? ta.value : state.rawJsonText;
            try {
                const parsed = JSON.parse(raw);
                const errs = validateAddonDescriptor(parsed);
                if (errs.length) {
                    state.rawJsonText = raw;
                    state.rawJsonError = errs.join(" ");
                    render();
                    return;
                }
                if (jsonAct === "format") {
                    state.rawJsonText = JSON.stringify(parsed, null, 2);
                    state.rawJsonError = "";
                    render();
                    return;
                }
                if (jsonAct === "apply") {
                    state.addons[state.selectedAddonIndex] = parsed;
                    state.rawJsonError = "";
                    markDirty();
                    setStatus("Raw JSON applied — click Save & Sync.", "success");
                    render();
                    return;
                }
            } catch (err) {
                state.rawJsonText = raw;
                state.rawJsonError = `Invalid JSON: ${err.message}`;
                render();
            }
            return;
        }

        const bkAct = target.getAttribute("data-backup-action");
        if (bkAct) {
            if (bkAct === "reset-cinemeta") {
                if (!state.confirmReset) {
                    state.confirmReset = true;
                    setStatus("Click Confirm Reset to restore official Cinemeta.", "warn");
                    render();
                    return;
                }
                try {
                    const official = await fetchOfficialCinemetaManifest(true);
                    const officialDesc = {
                        transportUrl: CINEMETA_URL,
                        manifest: official,
                        flags: { official: true, protected: true },
                    };
                    const cineIdx = state.addons.findIndex((a) => isCinemetaAddon(a));
                    if (cineIdx >= 0) {
                        state.addons[cineIdx] = officialDesc;
                        state.selectedAddonIndex = cineIdx;
                    } else {
                        state.addons.unshift(officialDesc);
                        state.selectedAddonIndex = 0;
                    }
                    state.confirmReset = false;
                    markDirty();
                    setStatus("Official Cinemeta restored — click Save & Sync.", "success");
                    render();
                } catch (err) {
                    setStatus(`Reset failed: ${err.message}`, "error");
                    render();
                }
                return;
            }
            if (bkAct === "create") {
                createBackup("Manual Snapshot", state.addons);
                setStatus("Snapshot saved.", "success");
                render();
                return;
            }
            if (bkAct === "export") {
                const blob = new Blob([JSON.stringify(state.addons, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `stremio-addons-backup-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                setStatus("Backup exported.", "success");
                render();
                return;
            }
            if (bkAct === "import") {
                const input = document.createElement("input");
                input.type = "file";
                input.accept = ".json,application/json";
                input.addEventListener("change", async () => {
                    const file = input.files?.[0];
                    if (!file) return;
                    try {
                        const parsed = JSON.parse(await file.text());
                        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.addons) ? parsed.addons : null;
                        if (!list || !list.length) throw new Error("Invalid addon backup file.");
                        for (let i = 0; i < list.length; i++) {
                            const errs = validateAddonDescriptor(list[i]);
                            if (errs.length) throw new Error(`Addon #${i + 1}: ${errs[0]}`);
                        }
                        state.addons = deepClone(list);
                        const cineIdx = state.addons.findIndex((x) => isCinemetaAddon(x));
                        state.selectedAddonIndex = cineIdx >= 0 ? cineIdx : 0;
                        markDirty();
                        setStatus(`Imported ${list.length} addons — click Save & Sync.`, "success");
                        render();
                    } catch (err) {
                        setStatus(`Import failed: ${err.message}`, "error");
                        render();
                    }
                });
                input.click();
                return;
            }
        }

        const bkRestore = target.getAttribute("data-backup-restore");
        if (bkRestore) {
            const found = state.backups.find((b) => b.id === bkRestore);
            if (found && Array.isArray(found.addons)) {
                state.addons = deepClone(found.addons);
                const cineIdx = state.addons.findIndex((x) => isCinemetaAddon(x));
                state.selectedAddonIndex = cineIdx >= 0 ? cineIdx : 0;
                markDirty();
                setStatus(`Loaded "${found.label}" — click Save & Sync.`, "success");
                render();
            }
            return;
        }

        const bkDel = target.getAttribute("data-backup-del");
        if (bkDel) {
            saveBackups(state.backups.filter((b) => b.id !== bkDel));
            render();
        }
    }

    function onDialogChange(e) {
        const el = e.target;
        if (!el) return;

        if (el.hasAttribute("data-select-addon")) {
            state.selectedAddonIndex = Number(el.value) || 0;
            state.expandedGenresKey = null;
            state.showRawJson = false;
            state.showAdvanced = false;
            syncRawJsonFromSelected();
            render();
            return;
        }

        const addon = getSelectedAddon();
        if (!addon) return;

        const field = el.getAttribute("data-field");
        if (field) {
            if (field === "manifest.name") addon.manifest.name = el.value.trim() || addon.manifest.name;
            else if (field === "manifest.description") addon.manifest.description = el.value;
            else if (field === "manifest.idPrefixes") {
                const arr = el.value.split(",").map((s) => s.trim()).filter(Boolean);
                if (arr.length) addon.manifest.idPrefixes = arr;
                else delete addon.manifest.idPrefixes;
            }
            markDirty();
            render();
            return;
        }

        const catRename = el.getAttribute("data-cat-rename");
        if (catRename !== null) {
            const cat = addon.manifest?.catalogs?.[Number(catRename)];
            if (cat) {
                cat.name = el.value.trim() || cat.id;
                markDirty();
                render();
            }
        }
    }

    function onDialogInput(e) {
        if (e.target && e.target.id === "cs-raw-json") {
            state.rawJsonText = e.target.value;
        }
    }

    // =========================================================================
    // LIFECYCLE & CLEANUP
    // =========================================================================
    function onRouteChange() {
        if (isAddonsRoute()) {
            scheduleSync(60);
            setTimeout(() => scheduleSync(60), 260);
        }
    }

    window.__imberioCinemetaStudioCleanup = function () {
        alive = false;
        if (syncTimer) {
            clearTimeout(syncTimer);
            syncTimer = null;
        }
        if (observer) {
            try {
                observer.disconnect();
            } catch {}
            observer = null;
        }
        window.removeEventListener("hashchange", onRouteChange);
        document.getElementById(STYLE_ID)?.remove();
        document.querySelectorAll(`[${BTN_ATTR}]`).forEach((el) => el.remove());
        if (dialogEl && dialogEl.open) {
            try {
                dialogEl.close();
            } catch {}
        }
        document.getElementById(HOST_ID)?.remove();
        hostEl = null;
        shadowRoot = null;
        dialogEl = null;
    };

    function boot() {
        injectLightStyles();
        window.addEventListener("hashchange", onRouteChange);
        observer = new MutationObserver(() => {
            if (isAddonsRoute()) scheduleSync(90);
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

/**
 * @name Cinemeta Studio
 * @description Full freedom editor for Cinemeta and your Stremio addon collection: hide/show/rename/reorder catalogs, promote New to Home, disable Cinemeta Search or Metadata, unlock Protected status, reorder all addons, edit raw Manifest JSON, and manage instant backups & factory reset — synced live to your Stremio account.
 * @version 1.0.0
 * @author iiMBdr
 * @default false
 * @changelog Initial release of Cinemeta Studio with 1-click presets, full catalog & genre studio, addon priority manager, raw manifest JSON editor, auto-backups, and live Stremio account sync.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/CinemetaStudio.plugin.js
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

    // Editor runtime state
    const state = {
        open: false,
        loading: false,
        saving: false,
        activeTab: "quick", // "quick" | "catalogs" | "order" | "json" | "backup"
        dirty: false,
        statusMsg: "",
        statusKind: "info", // "info" | "success" | "error" | "warn"
        addons: [], // working copy of full addon collection
        originalAddons: [], // snapshot when opened
        selectedAddonIndex: 0, // index in state.addons (defaults to Cinemeta)
        officialManifest: null, // cached live v3-cinemeta manifest
        expandedGenresKey: null, // "type:id" of catalog whose genre editor is open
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

    function hasAlternativeMetaAddon(addons) {
        return addons.some((a) => {
            if (!a || isCinemetaAddon(a)) return false;
            const resources = Array.isArray(a.manifest?.resources) ? a.manifest.resources : [];
            return resources.some((r) => (typeof r === "string" ? r === "meta" : r && r.name === "meta"));
        });
    }

    async function getAuthAndAddons() {
        let authKey = "";
        let addons = [];
        let userEmail = "";
        const core = getCore();
        if (core && core.getState) {
            try {
                const ctx = await core.getState("ctx");
                if (ctx && ctx.profile) {
                    if (ctx.profile.auth && ctx.profile.auth.key) {
                        authKey = String(ctx.profile.auth.key);
                    }
                    if (ctx.profile.auth && ctx.profile.auth.user && ctx.profile.auth.user.email) {
                        userEmail = String(ctx.profile.auth.user.email);
                    }
                    if (Array.isArray(ctx.profile.addons)) {
                        addons = deepClone(ctx.profile.addons);
                    }
                }
            } catch {}
        }
        if (!authKey || !addons.length) {
            try {
                const raw = localStorage.getItem("profile");
                const parsed = raw ? JSON.parse(raw) : null;
                if (parsed) {
                    if (!authKey && parsed.auth && parsed.auth.key) authKey = String(parsed.auth.key);
                    if (!userEmail && parsed.auth && parsed.auth.user && parsed.auth.user.email) {
                        userEmail = String(parsed.auth.user.email);
                    }
                    if (!addons.length && Array.isArray(parsed.addons)) {
                        addons = deepClone(parsed.addons);
                    }
                }
            } catch {}
        }
        return { authKey, addons, userEmail };
    }

    async function fetchCloudAddons(authKey) {
        const res = await fetch(`${STREMIO_API}addonCollectionGet`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "AddonCollectionGet",
                authKey,
                update: false,
            }),
        });
        if (!res.ok) throw new Error(`Stremio API HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.error) {
            throw new Error(data.error.message || JSON.stringify(data.error));
        }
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
            body: JSON.stringify({
                type: "AddonCollectionSet",
                authKey,
                addons,
            }),
        });
        if (!res.ok) throw new Error(`Stremio API HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.error) {
            throw new Error(data.error.message || JSON.stringify(data.error));
        }
        if (data?.result?.success === false) {
            throw new Error(data?.result?.error || "Stremio rejected addon collection update");
        }
        // Trigger live pull in Stremio Core so UI updates immediately without restart
        const core = getCore();
        if (core && core.dispatch) {
            try {
                core.dispatch({
                    action: "Ctx",
                    args: { action: "PullAddonsFromAPI" },
                });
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
                    if (cached && cached.ts && Date.now() - cached.ts < 12 * 3600 * 1000 && cached.manifest?.id === CINEMETA_ID) {
                        state.officialManifest = cached.manifest;
                        return deepClone(cached.manifest);
                    }
                }
            } catch {}
        }
        const res = await fetch(CINEMETA_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`Could not fetch official Cinemeta manifest (HTTP ${res.status})`);
        const manifest = await res.json();
        if (!manifest || manifest.id !== CINEMETA_ID) {
            throw new Error("Invalid official Cinemeta manifest");
        }
        state.officialManifest = manifest;
        try {
            localStorage.setItem(OFFICIAL_CACHE_KEY, JSON.stringify({ ts: Date.now(), manifest }));
        } catch {}
        return deepClone(manifest);
    }

    function showToast(message, type = "info") {
        try {
            if (window.__STREMIO_TOAST_BRIDGE__ && typeof window.__STREMIO_TOAST_BRIDGE__.show === "function") {
                window.__STREMIO_TOAST_BRIDGE__.show({
                    type: type === "error" ? "error" : type === "success" ? "success" : "info",
                    title: "Cinemeta Studio",
                    message: String(message),
                    timeout: 3600,
                });
                return;
            }
        } catch {}
    }

    // =========================================================================
    // BACKUP MANAGEMENT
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
            id: `bk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            ts: Date.now(),
            label: label || "Manual Backup",
            count: Array.isArray(addons) ? addons.length : 0,
            addons: deepClone(addons),
        };
        list.unshift(entry);
        saveBackups(list);
        return entry;
    }

    // =========================================================================
    // STREMIO CORE SCHEMA VALIDATION & CATALOG HELPERS
    // =========================================================================
    function validateAddonDescriptor(desc) {
        const errors = [];
        if (!desc || typeof desc !== "object" || Array.isArray(desc)) {
            return ["Addon descriptor must be a JSON object."];
        }
        if (typeof desc.transportUrl !== "string" || !/^https?:\/\//i.test(desc.transportUrl.trim())) {
            errors.push("transportUrl must be a valid http(s) URL.");
        }
        const m = desc.manifest;
        if (!m || typeof m !== "object" || Array.isArray(m)) {
            errors.push("manifest must be a JSON object.");
            return errors;
        }
        if (typeof m.id !== "string" || !m.id.trim()) errors.push("manifest.id must be a non-empty string.");
        if (typeof m.name !== "string" || !m.name.trim()) errors.push("manifest.name must be a non-empty string.");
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
                if (!c || typeof c !== "object") {
                    errors.push(`catalogs[${i}] must be an object.`);
                    continue;
                }
                if (typeof c.id !== "string" || !c.id.trim()) errors.push(`catalogs[${i}].id is required.`);
                if (typeof c.type !== "string" || !c.type.trim()) errors.push(`catalogs[${i}].type is required.`);
                const key = `${c.type}:${c.id}`;
                if (seen.has(key)) errors.push(`Duplicate catalog (${c.type} / ${c.id}). Stremio requires unique type+id.`);
                seen.add(key);
                if (c.extra !== undefined && !Array.isArray(c.extra)) {
                    errors.push(`catalogs[${i}].extra must be an array if present.`);
                }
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
        if (reqs.length) {
            cat.extraRequired = reqs;
        } else {
            delete cat.extraRequired;
        }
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
        if (searchProp && searchProp.isRequired && (!genreProp || !genreProp.options?.length)) {
            return "search_only";
        }
        if (hasReq) {
            return "discover_only";
        }
        return "home_discover";
    }

    function catalogHasSearch(cat) {
        return getCatalogExtras(cat).some((e) => e && e.name === "search");
    }

    function findOfficialCatalogTemplate(type, id) {
        const cats = state.officialManifest?.catalogs;
        if (!Array.isArray(cats)) return null;
        const found = cats.find((c) => c.type === type && c.id === id);
        return found ? deepClone(found) : null;
    }

    function setCatalogVisibilityMode(cat, mode) {
        if (isSystemCatalog(cat)) return;
        const official = findOfficialCatalogTemplate(cat.type, cat.id);
        let extras = deepClone(getCatalogExtras(cat));

        if (mode === "search_only") {
            cat.extra = [{ name: "search", isRequired: true }];
            syncShortExtraFields(cat);
            return;
        }

        // Ensure genre/skip restored if coming back from search_only
        if (!extras.some((e) => e.name === "genre") && official && Array.isArray(official.extra)) {
            const offGenre = official.extra.find((e) => e.name === "genre");
            if (offGenre) extras.unshift(deepClone(offGenre));
        }
        if (!extras.some((e) => e.name === "skip")) {
            extras.push({ name: "skip" });
        }

        // Clear search isRequired if it was set
        extras.forEach((e) => {
            if (e.name === "search") delete e.isRequired;
        });

        const genreProp = extras.find((e) => e.name === "genre");
        if (mode === "discover_only") {
            if (genreProp && Array.isArray(genreProp.options) && genreProp.options.length > 0) {
                genreProp.isRequired = true;
            }
            // Stremio Core requires all isRequired extras on Search requests too; remove search to avoid broken search
            extras = extras.filter((e) => e.name !== "search");
        } else if (mode === "home_discover") {
            extras.forEach((e) => {
                delete e.isRequired;
            });
        }

        cat.extra = extras;
        syncShortExtraFields(cat);
    }

    function setCatalogSearchEnabled(cat, enabled) {
        if (isSystemCatalog(cat)) return;
        let extras = deepClone(getCatalogExtras(cat));
        const has = extras.some((e) => e.name === "search");
        if (enabled && !has) {
            // If genre was required (Discover Only), un-require it so Stremio Core accepts search requests
            const genreProp = extras.find((e) => e.name === "genre");
            if (genreProp && genreProp.isRequired) {
                delete genreProp.isRequired;
            }
            const skipIdx = extras.findIndex((e) => e.name === "skip");
            if (skipIdx >= 0) extras.splice(skipIdx, 0, { name: "search" });
            else extras.push({ name: "search" });
        } else if (!enabled && has) {
            extras = extras.filter((e) => e.name !== "search");
            // If removing search leaves no extras at all, restore official genre/skip
            if (!extras.length) {
                const official = findOfficialCatalogTemplate(cat.type, cat.id);
                if (official && Array.isArray(official.extra)) {
                    extras = deepClone(official.extra).filter((e) => e.name !== "search");
                }
            }
        }
        cat.extra = extras;
        syncShortExtraFields(cat);
    }

    function hasResource(manifest, resName) {
        const list = Array.isArray(manifest?.resources) ? manifest.resources : [];
        return list.some((r) => (typeof r === "string" ? r === resName : r && r.name === resName));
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

    // =========================================================================
    // 1-CLICK PRESETS FOR CINEMETA
    // =========================================================================
    async function applyCinemetaPreset(presetId) {
        const addon = getSelectedAddon();
        if (!addon) return;

        let official = state.officialManifest;
        if (!official) {
            try {
                official = await fetchOfficialCinemetaManifest();
            } catch (err) {
                setStatus(`Could not load official Cinemeta template: ${err.message}`, "error");
                render();
                return;
            }
        }

        const fresh = deepClone(official);
        addon.manifest = addon.manifest || {};

        if (presetId === "factory") {
            addon.manifest = fresh;
            addon.flags = { official: true, protected: true };
            setStatus("Loaded Official Cinemeta Factory Default. Click Save & Sync to apply.", "info");
        } else if (presetId === "clean_home") {
            // Keep Search on top (Search-Only), keep New in Discover, remove Popular/Featured from Home, keep Meta & System catalogs
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs
                .filter((c) => c.id !== "imdbRating")
                .map((c) => {
                    if (c.id === "top") {
                        setCatalogVisibilityMode(c, "search_only");
                    }
                    return c;
                });
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("Preset applied: Clean Home (Popular/Featured hidden from Home, Search & Meta preserved).", "success");
        } else if (presetId === "new_on_home") {
            // Promote New Movies & New Series to Home Board! Keep Popular & Featured in Home too or let user toggle
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs.map((c) => {
                if (c.id === "year") {
                    setCatalogVisibilityMode(c, "home_discover");
                }
                return c;
            });
            // Put New catalogs first so they appear at the top of Home!
            const yearCats = addon.manifest.catalogs.filter((c) => c.id === "year");
            const otherCats = addon.manifest.catalogs.filter((c) => c.id !== "year");
            addon.manifest.catalogs = [...yearCats, ...otherCats];
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("Preset applied: New Movies & Series promoted to Home Board!", "success");
        } else if (presetId === "search_only") {
            // Keep ONLY Search + Meta + Last/Calendar system catalogs
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs
                .filter((c) => c.id === "top" || isSystemCatalog(c))
                .map((c) => {
                    if (c.id === "top") setCatalogVisibilityMode(c, "search_only");
                    return c;
                });
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus("Preset applied: Search-Only Cinemeta (no Home or Discover clutter).", "success");
        } else if (presetId === "minimal_aio") {
            // Strip all browsable catalogs & search, keep system last-videos/calendar-videos, keep meta only if no alt meta addon
            const hasAlt = hasAlternativeMetaAddon(state.addons);
            addon.manifest = fresh;
            addon.manifest.catalogs = fresh.catalogs.filter((c) => isSystemCatalog(c));
            if (hasAlt) {
                toggleResource(addon.manifest, "meta", false);
            }
            addon.flags = { ...(addon.flags || {}), official: true, protected: false };
            setStatus(
                hasAlt
                    ? "Preset applied: Minimal Cinemeta (Catalogs, Search & Meta disabled for your alternative metadata addon)."
                    : "Preset applied: Minimal Cinemeta (Catalogs & Search removed; Meta kept ON because no TMDB/AIOMetadata addon was detected).",
                hasAlt ? "success" : "warn"
            );
        }

        markDirty();
        render();
    }

    function setStatus(msg, kind = "info") {
        state.statusMsg = msg;
        state.statusKind = kind;
    }

    // =========================================================================
    // LIGHT DOM: INJECT "STUDIO" BUTTON ON ADDONS PAGE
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
                letter-spacing: 0.01em;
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
            .imberio-cs-card-btn:active {
                transform: translateY(0) scale(0.98);
            }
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
            .imberio-cs-card-btn svg {
                width: 15px;
                height: 15px;
                flex: none;
            }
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
            const txt = (btn.textContent || "").trim().toLowerCase();
            return txt === "uninstall";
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
                btn.title = isCine ? "Open Cinemeta Studio (Full Control)" : `Edit ${addon.manifest?.name || "Addon"} in Studio`;
                btn.setAttribute("aria-label", btn.title);
                btn.innerHTML = isCine ? `${SLIDERS_SVG}<span>Studio</span>` : SLIDERS_SVG;
                btn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const url = btn.getAttribute(BTN_ATTR);
                    void openStudioModal(url);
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
    // SHADOW DOM MODAL SHELL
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
                --_bg: var(--modal-background-color, #11121a);
                --_surface: var(--surface-background-color, rgba(255, 255, 255, 0.05));
                --_fg: var(--foreground-color-primary, #f5f6fa);
                --_muted: var(--foreground-color-secondary, rgba(245, 246, 250, 0.62));
                --_accent: var(--accent-background-color, #7b5bf5);
                --_action: var(--action-background-color, #22c55e);
                --_danger: var(--danger-color, #ef4444);
                --_warn: var(--warning-color, #f59e0b);
                --_border: rgba(255, 255, 255, 0.1);
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
                color: var(--_fg);
            }
            * { box-sizing: border-box; }
            button, input, select, textarea { font: inherit; color: inherit; }

            dialog.cs-dialog {
                pointer-events: auto;
                margin: auto;
                padding: 0;
                width: min(980px, calc(100vw - 44px));
                height: min(760px, calc(100vh - 56px));
                max-width: none;
                max-height: none;
                border-radius: 20px;
                border: 1px solid color-mix(in oklab, var(--_fg) 14%, transparent);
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
                backdrop-filter: blur(10px);
                overflow: hidden;
                overscroll-behavior: contain;
            }
            @media (prefers-reduced-motion: reduce) {
                dialog.cs-dialog { transition: none; transform: none; }
            }

            /* Header */
            .cs-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
                padding: 18px 22px 14px;
                border-bottom: 1px solid var(--_border);
                background: color-mix(in oklab, var(--_bg) 82%, rgba(255, 255, 255, 0.03));
                flex: 0 0 auto;
            }
            .cs-head-left {
                display: flex;
                align-items: center;
                gap: 14px;
                min-width: 0;
            }
            .cs-brand-ico {
                width: 40px;
                height: 40px;
                border-radius: 12px;
                background: color-mix(in oklab, var(--_accent) 22%, rgba(255, 255, 255, 0.06));
                border: 1px solid color-mix(in oklab, var(--_accent) 45%, transparent);
                display: flex;
                align-items: center;
                justify-content: center;
                color: var(--_fg);
                flex: 0 0 auto;
            }
            .cs-brand-ico svg { width: 20px; height: 20px; }
            .cs-title-wrap { min-width: 0; }
            .cs-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
            .cs-title {
                margin: 0;
                font-size: 18px;
                font-weight: 750;
                letter-spacing: -0.02em;
                line-height: 1.2;
            }
            .cs-sub {
                margin: 3px 0 0;
                font-size: 12.5px;
                color: var(--_muted);
                line-height: 1.35;
            }
            .cs-pill {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 2px 9px;
                border-radius: 999px;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.02em;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.12);
                color: var(--_fg);
            }
            .cs-pill.warn {
                background: color-mix(in oklab, var(--_warn) 18%, transparent);
                border-color: color-mix(in oklab, var(--_warn) 45%, transparent);
                color: #fcd34d;
            }
            .cs-pill.accent {
                background: color-mix(in oklab, var(--_accent) 22%, transparent);
                border-color: color-mix(in oklab, var(--_accent) 50%, transparent);
            }
            .cs-pill.ok {
                background: color-mix(in oklab, var(--_action) 18%, transparent);
                border-color: color-mix(in oklab, var(--_action) 45%, transparent);
                color: #86efac;
            }
            .cs-pill.danger {
                background: color-mix(in oklab, var(--_danger) 18%, transparent);
                border-color: color-mix(in oklab, var(--_danger) 45%, transparent);
                color: #fca5a5;
            }
            .cs-head-right {
                display: flex;
                align-items: center;
                gap: 10px;
                flex: 0 0 auto;
            }
            .cs-addon-select {
                height: 36px;
                max-width: 220px;
                padding: 0 12px;
                border-radius: 10px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.06);
                font-size: 12.5px;
                font-weight: 600;
                cursor: pointer;
                outline: none;
            }
            .cs-addon-select option {
                background: #14151f;
                color: #f5f6fa;
            }
            .cs-close-btn {
                width: 36px;
                height: 36px;
                border-radius: 10px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.05);
                color: var(--_muted);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                transition: background-color 140ms ease, color 140ms ease;
            }
            .cs-close-btn:hover { background: rgba(255, 255, 255, 0.12); color: var(--_fg); }

            /* Tabs */
            .cs-tabs {
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 10px 22px;
                border-bottom: 1px solid var(--_border);
                background: rgba(0, 0, 0, 0.18);
                overflow-x: auto;
                scrollbar-width: none;
                flex: 0 0 auto;
            }
            .cs-tabs::-webkit-scrollbar { display: none; }
            .cs-tab {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                height: 36px;
                padding: 0 14px;
                border-radius: 10px;
                border: 1px solid transparent;
                background: transparent;
                color: var(--_muted);
                font-size: 13px;
                font-weight: 650;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
            }
            .cs-tab:hover { color: var(--_fg); background: rgba(255, 255, 255, 0.06); }
            .cs-tab.active {
                color: var(--_fg);
                background: color-mix(in oklab, var(--_accent) 24%, rgba(255, 255, 255, 0.06));
                border-color: color-mix(in oklab, var(--_accent) 52%, transparent);
            }
            .cs-tab svg { width: 15px; height: 15px; opacity: 0.85; }

            /* Body */
            .cs-body {
                flex: 1 1 auto;
                overflow-y: auto;
                padding: 20px 22px 24px;
                overscroll-behavior: contain;
            }
            .cs-body::-webkit-scrollbar { width: 8px; }
            .cs-body::-webkit-scrollbar-track { background: transparent; }
            .cs-body::-webkit-scrollbar-thumb {
                background: rgba(255, 255, 255, 0.16);
                border-radius: 999px;
            }
            .cs-body::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.28); }

            /* Section & Cards */
            .cs-section { margin-bottom: 22px; }
            .cs-section:last-child { margin-bottom: 0; }
            .cs-sec-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                margin-bottom: 10px;
            }
            .cs-sec-title {
                margin: 0;
                font-size: 13px;
                font-weight: 750;
                text-transform: uppercase;
                letter-spacing: 0.06em;
                color: var(--_muted);
            }
            .cs-sec-hint { font-size: 12px; color: var(--_muted); margin: 0; }

            .cs-presets-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
                gap: 10px;
            }
            .cs-preset-card {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 5px;
                padding: 13px 14px;
                border-radius: 14px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.035);
                text-align: left;
                cursor: pointer;
                transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), border-color 150ms ease, background-color 150ms ease;
            }
            .cs-preset-card:hover {
                transform: translateY(-1px);
                background: color-mix(in oklab, var(--_accent) 14%, rgba(255, 255, 255, 0.05));
                border-color: color-mix(in oklab, var(--_accent) 55%, transparent);
            }
            .cs-preset-name { font-size: 13.5px; font-weight: 700; color: var(--_fg); }
            .cs-preset-desc { font-size: 11.5px; color: var(--_muted); line-height: 1.4; }

            .cs-list {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .cs-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
                padding: 13px 15px;
                border-radius: 13px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.03);
            }
            .cs-row-info { min-width: 0; flex: 1; }
            .cs-row-title {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 14px;
                font-weight: 650;
                color: var(--_fg);
            }
            .cs-row-desc {
                margin-top: 3px;
                font-size: 12px;
                color: var(--_muted);
                line-height: 1.4;
            }

            /* Toggle switch */
            .cs-sw {
                position: relative;
                width: 44px;
                height: 24px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.14);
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
                box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
                transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            .cs-sw.on {
                background: var(--_accent);
                border-color: color-mix(in oklab, var(--_accent) 70%, #ffffff);
            }
            .cs-sw.on::after { transform: translateX(20px); }

            /* Inputs & Buttons */
            .cs-grid-2 {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 10px;
            }
            .cs-field { display: flex; flex-direction: column; gap: 5px; }
            .cs-field label { font-size: 12px; font-weight: 650; color: var(--_muted); }
            .cs-input, .cs-select {
                height: 36px;
                padding: 0 11px;
                border-radius: 10px;
                border: 1px solid var(--_border);
                background: rgba(0, 0, 0, 0.28);
                color: var(--_fg);
                font-size: 13px;
                outline: none;
                transition: border-color 140ms ease;
            }
            .cs-input:focus, .cs-select:focus {
                border-color: color-mix(in oklab, var(--_accent) 70%, #ffffff);
            }
            .cs-select option { background: #14151f; color: #f5f6fa; }

            .cs-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
                height: 36px;
                padding: 0 14px;
                border-radius: 10px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.06);
                color: var(--_fg);
                font-size: 13px;
                font-weight: 650;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
            }
            .cs-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); border-color: rgba(255, 255, 255, 0.22); }
            .cs-btn:disabled { opacity: 0.45; cursor: not-allowed; }
            .cs-btn.primary {
                background: var(--_accent);
                border-color: color-mix(in oklab, var(--_accent) 75%, #ffffff);
                color: #ffffff;
            }
            .cs-btn.primary:hover:not(:disabled) { filter: brightness(1.08); }
            .cs-btn.danger {
                background: color-mix(in oklab, var(--_danger) 16%, transparent);
                border-color: color-mix(in oklab, var(--_danger) 45%, transparent);
                color: #fca5a5;
            }
            .cs-btn.danger:hover:not(:disabled) { background: color-mix(in oklab, var(--_danger) 28%, transparent); }
            .cs-btn.sm { height: 30px; padding: 0 10px; font-size: 12px; border-radius: 8px; }
            .cs-btn.ico { width: 30px; height: 30px; padding: 0; border-radius: 8px; }

            /* Catalog card */
            .cs-cat-card {
                border-radius: 14px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.03);
                overflow: hidden;
            }
            .cs-cat-main {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 12px 14px;
                flex-wrap: wrap;
            }
            .cs-cat-left {
                display: flex;
                align-items: center;
                gap: 10px;
                min-width: 220px;
                flex: 1;
            }
            .cs-cat-name-input {
                height: 32px;
                min-width: 120px;
                max-width: 210px;
                padding: 0 10px;
                border-radius: 8px;
                border: 1px solid var(--_border);
                background: rgba(0, 0, 0, 0.25);
                font-size: 13px;
                font-weight: 650;
            }
            .cs-cat-controls {
                display: flex;
                align-items: center;
                gap: 8px;
                flex-wrap: wrap;
            }
            .cs-cat-genres {
                padding: 12px 14px;
                border-top: 1px solid var(--_border);
                background: rgba(0, 0, 0, 0.22);
            }
            .cs-genre-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin-bottom: 10px;
            }
            .cs-chip {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 4px 10px;
                border-radius: 999px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.06);
                font-size: 12px;
            }
            .cs-chip button {
                border: 0;
                background: transparent;
                color: var(--_muted);
                cursor: pointer;
                padding: 0;
                font-size: 13px;
                line-height: 1;
            }
            .cs-chip button:hover { color: #fca5a5; }
            .cs-genre-add-row {
                display: flex;
                gap: 8px;
                align-items: center;
            }

            /* Alert banner */
            .cs-alert {
                display: flex;
                align-items: flex-start;
                gap: 10px;
                padding: 11px 14px;
                border-radius: 12px;
                font-size: 12.5px;
                line-height: 1.45;
                margin-bottom: 14px;
                border: 1px solid var(--_border);
                background: rgba(255, 255, 255, 0.04);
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
            .cs-alert.success {
                background: color-mix(in oklab, var(--_action) 14%, transparent);
                border-color: color-mix(in oklab, var(--_action) 42%, transparent);
                color: #bbf7d0;
            }

            /* Raw JSON editor */
            .cs-json-area {
                width: 100%;
                min-height: 390px;
                padding: 14px;
                border-radius: 12px;
                border: 1px solid var(--_border);
                background: rgba(0, 0, 0, 0.36);
                color: #e2e8f0;
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-size: 12.5px;
                line-height: 1.5;
                resize: vertical;
                outline: none;
                tab-size: 2;
            }
            .cs-json-area:focus { border-color: color-mix(in oklab, var(--_accent) 70%, #ffffff); }

            /* Footer */
            .cs-foot {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 14px;
                padding: 14px 22px;
                border-top: 1px solid var(--_border);
                background: color-mix(in oklab, var(--_bg) 86%, rgba(0, 0, 0, 0.25));
                flex: 0 0 auto;
                flex-wrap: wrap;
            }
            .cs-foot-status {
                font-size: 12.5px;
                color: var(--_muted);
                min-width: 0;
                flex: 1;
            }
            .cs-foot-status.success { color: #86efac; }
            .cs-foot-status.error { color: #fca5a5; }
            .cs-foot-status.warn { color: #fcd34d; }
            .cs-foot-actions {
                display: flex;
                align-items: center;
                gap: 10px;
                flex: 0 0 auto;
            }

            .cs-restore-strip {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                padding: 12px 14px;
                border-radius: 12px;
                border: 1px dashed rgba(255, 255, 255, 0.16);
                background: rgba(255, 255, 255, 0.02);
                margin-top: 12px;
            }
            .cs-order-idx {
                width: 26px;
                height: 26px;
                border-radius: 8px;
                background: rgba(255, 255, 255, 0.08);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                font-size: 12px;
                font-weight: 700;
                color: var(--_muted);
                flex: 0 0 auto;
            }
        `;

        dialogEl = document.createElement("dialog");
        dialogEl.className = "cs-dialog";
        dialogEl.setAttribute("closedby", "any");
        dialogEl.setAttribute("aria-labelledby", "cs-dialog-title");

        // Light-dismiss fallback when closedby is unsupported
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

        // Delegate all clicks & input changes inside the dialog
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
        state.confirmReset = false;
        state.expandedGenresKey = null;
        state.backups = loadBackups();
        setStatus("Loading your Stremio addon collection...", "info");
        state.open = true;

        // Mark host so PopupPanels detects an active inner modal
        hostEl.setAttribute("role", "dialog");
        hostEl.setAttribute("aria-modal", "true");
        if (!dialogEl.open) {
            dialogEl.showModal();
        }
        render();

        try {
            const { authKey, addons: localAddons } = await getAuthAndAddons();
            let addons = localAddons;
            if (authKey) {
                try {
                    addons = await fetchCloudAddons(authKey);
                } catch {
                    // Fallback to local profile.addons if cloud fetch briefly failed
                }
            }
            if (!addons.length) {
                throw new Error("No installed addons found. Please sign in to your Stremio account first.");
            }
            state.addons = deepClone(addons);
            state.originalAddons = deepClone(addons);

            // Pick requested addon or default to Cinemeta
            let idx = -1;
            if (targetTransportUrl) {
                idx = state.addons.findIndex((a) => a.transportUrl === targetTransportUrl);
            }
            if (idx === -1) {
                idx = state.addons.findIndex((a) => isCinemetaAddon(a));
            }
            state.selectedAddonIndex = idx >= 0 ? idx : 0;
            syncRawJsonFromSelected();

            // Fetch official Cinemeta manifest in background for presets & catalog restore
            fetchOfficialCinemetaManifest().then(() => {
                if (state.open) render();
            }).catch(() => {});

            if (!authKey) {
                setStatus("Guest mode detected: sign in to your Stremio account to sync changes to the cloud.", "warn");
            } else {
                setStatus("Ready. Any change you save syncs immediately across all your Stremio devices.", "info");
            }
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
            setStatus("You must be signed in to a Stremio account to save and sync changes.", "error");
            render();
            return;
        }

        // Validate every addon descriptor before pushing so Stremio Core can NEVER break
        for (let i = 0; i < state.addons.length; i++) {
            const errs = validateAddonDescriptor(state.addons[i]);
            if (errs.length) {
                const name = state.addons[i]?.manifest?.name || `Addon #${i + 1}`;
                setStatus(`Validation error in ${name}: ${errs[0]}`, "error");
                render();
                return;
            }
        }

        state.saving = true;
        setStatus("Backing up current setup & syncing to Stremio cloud...", "info");
        render();

        try {
            // Automatic safety backup before applying changes
            const existingBackups = loadBackups();
            if (!existingBackups.length || state.dirty) {
                createBackup("Auto-Backup before Save", state.originalAddons);
            }

            await pushCloudAddons(authKey, state.addons);
            state.originalAddons = deepClone(state.addons);
            state.dirty = false;
            setStatus("Saved & synced live to your Stremio account!", "success");
            showToast("Cinemeta & Addon changes saved and synced!", "success");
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
    // RENDERING
    // =========================================================================
    function renderQuickTab(addon) {
        const isCine = isCinemetaAddon(addon);
        const m = addon.manifest || {};
        const flags = addon.flags || {};
        const isProtected = Boolean(flags.protected);
        const hasMeta = hasResource(m, "meta");
        const hasCatalog = hasResource(m, "catalog");
        const hasAddonCat = hasResource(m, "addon_catalog");
        const newEpNotif = Boolean(m.behaviorHints?.newEpisodeNotifications);
        const types = Array.isArray(m.types) ? m.types : [];
        const idPrefixes = Array.isArray(m.idPrefixes) ? m.idPrefixes : [];
        const hasAltMeta = hasAlternativeMetaAddon(state.addons);

        return `
            ${
                isCine
                    ? `
                <div class="cs-section">
                    <div class="cs-sec-head">
                        <h2 class="cs-sec-title">1-Click Cinemeta Presets</h2>
                        <span class="cs-sec-hint">Instant profiles — customize further in Catalogs</span>
                    </div>
                    <div class="cs-presets-grid">
                        <button type="button" class="cs-preset-card" data-preset="clean_home">
                            <span class="cs-preset-name">Clean Home</span>
                            <span class="cs-preset-desc">Hides Popular & Featured from Home. Keeps Search, Discover & Meta working.</span>
                        </button>
                        <button type="button" class="cs-preset-card" data-preset="new_on_home">
                            <span class="cs-preset-name">New on Home</span>
                            <span class="cs-preset-desc">Promotes New Movies & New Series directly to your Home Board rows.</span>
                        </button>
                        <button type="button" class="cs-preset-card" data-preset="search_only">
                            <span class="cs-preset-name">Search-Only</span>
                            <span class="cs-preset-desc">Removes all Home & Discover catalogs while keeping Search & Metadata.</span>
                        </button>
                        <button type="button" class="cs-preset-card" data-preset="minimal_aio">
                            <span class="cs-preset-name">For AIOMetadata / TMDB</span>
                            <span class="cs-preset-desc">Strips Cinemeta catalogs & search${hasAltMeta ? " + disables Meta" : " (keeps Meta safe)"}.</span>
                        </button>
                        <button type="button" class="cs-preset-card" data-preset="factory">
                            <span class="cs-preset-name">Official Default</span>
                            <span class="cs-preset-desc">Restores Cinemeta to official v3-cinemeta stock settings.</span>
                        </button>
                    </div>
                </div>
            `
                    : ""
            }

            ${
                isCine && !hasMeta && !hasAltMeta
                    ? `<div class="cs-alert warn">
                        <strong>Heads up:</strong> You disabled Cinemeta's <code>meta</code> resource, and no other metadata addon (like TMDB or AIOMetadata) is installed. This can break posters, episode lists, and Continue Watching until you install a replacement metadata addon.
                       </div>`
                    : ""
            }

            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Core Permissions & Resources</h2>
                </div>
                <div class="cs-list">
                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">
                                Unlock Protection (Allow Uninstall & Toggle)
                                <span class="cs-pill ${isProtected ? "warn" : "ok"}">${isProtected ? "Locked" : "Unlocked"}</span>
                            </div>
                            <div class="cs-row-desc">Removes Stremio's <code>flags.protected</code> lock so Uninstall, Addon Toggle, and full customization are unlocked.</div>
                        </div>
                        <button type="button" class="cs-sw ${!isProtected ? "on" : ""}" data-toggle="unlocked" aria-label="Toggle unlock protection"></button>
                    </div>

                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">Catalogs (<code>catalog</code>)</div>
                            <div class="cs-row-desc">Controls whether this addon provides Home, Discover, and Search catalog rows.</div>
                        </div>
                        <button type="button" class="cs-sw ${hasCatalog ? "on" : ""}" data-toggle="res:catalog" aria-label="Toggle catalog resource"></button>
                    </div>

                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">
                                Metadata Provider (<code>meta</code>)
                                ${hasAltMeta ? `<span class="cs-pill ok">Alt Meta Installed</span>` : ""}
                            </div>
                            <div class="cs-row-desc">Provides movie/series details, posters, ratings, and episode lists for <code>tt</code> IMDb IDs.</div>
                        </div>
                        <button type="button" class="cs-sw ${hasMeta ? "on" : ""}" data-toggle="res:meta" aria-label="Toggle meta resource"></button>
                    </div>

                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">Addon Directory (<code>addon_catalog</code>)</div>
                            <div class="cs-row-desc">Powers Stremio's built-in Official / Community Addons browser tab.</div>
                        </div>
                        <button type="button" class="cs-sw ${hasAddonCat ? "on" : ""}" data-toggle="res:addon_catalog" aria-label="Toggle addon_catalog resource"></button>
                    </div>

                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">New Episode Notifications</div>
                            <div class="cs-row-desc">Enables Stremio's <code>behaviorHints.newEpisodeNotifications</code> badge for airing series.</div>
                        </div>
                        <button type="button" class="cs-sw ${newEpNotif ? "on" : ""}" data-toggle="newEpNotif" aria-label="Toggle new episode notifications"></button>
                    </div>
                </div>
            </div>

            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Identity & Types</h2>
                </div>
                <div class="cs-grid-2">
                    <div class="cs-field">
                        <label for="cs-addon-name">Display Name</label>
                        <input id="cs-addon-name" class="cs-input" type="text" data-field="manifest.name" value="${escapeHtml(m.name || "")}">
                    </div>
                    <div class="cs-field">
                        <label for="cs-addon-prefixes">ID Prefixes (comma-separated)</label>
                        <input id="cs-addon-prefixes" class="cs-input" type="text" data-field="manifest.idPrefixes" value="${escapeHtml(idPrefixes.join(", "))}" placeholder="tt">
                    </div>
                    <div class="cs-field">
                        <label for="cs-addon-desc">Description</label>
                        <input id="cs-addon-desc" class="cs-input" type="text" data-field="manifest.description" value="${escapeHtml(m.description || "")}">
                    </div>
                    <div class="cs-field">
                        <label for="cs-addon-types">Supported Types (comma-separated)</label>
                        <input id="cs-addon-types" class="cs-input" type="text" data-field="manifest.types" value="${escapeHtml(types.join(", "))}" placeholder="movie, series">
                    </div>
                </div>
            </div>
        `;
    }

    function renderCatalogsTab(addon) {
        const isCine = isCinemetaAddon(addon);
        const catalogs = Array.isArray(addon.manifest?.catalogs) ? addon.manifest.catalogs : [];
        const officialCatalogs = isCine && Array.isArray(state.officialManifest?.catalogs) ? state.officialManifest.catalogs : [];
        const presentKeys = new Set(catalogs.map((c) => `${c.type}:${c.id}`));
        const missingOfficial = officialCatalogs.filter((c) => !presentKeys.has(`${c.type}:${c.id}`));

        const rowsHtml = catalogs.length
            ? catalogs
                  .map((cat, idx) => {
                      const sys = isSystemCatalog(cat);
                      const mode = getCatalogVisibilityMode(cat);
                      const searchOn = catalogHasSearch(cat);
                      const key = `${cat.type}:${cat.id}`;
                      const extras = getCatalogExtras(cat);
                      const genreProp = extras.find((e) => e && e.name === "genre");
                      const genres = Array.isArray(genreProp?.options) ? genreProp.options : Array.isArray(cat.genres) ? cat.genres : [];
                      const isExpanded = state.expandedGenresKey === key;

                      return `
                        <div class="cs-cat-card">
                            <div class="cs-cat-main">
                                <div class="cs-cat-left">
                                    <span class="cs-pill ${cat.type === "movie" ? "accent" : "ok"}">${escapeHtml(cat.type)}</span>
                                    <input
                                        type="text"
                                        class="cs-cat-name-input"
                                        value="${escapeHtml(cat.name || cat.id)}"
                                        data-cat-rename="${idx}"
                                        aria-label="Catalog display name"
                                        title="Rename catalog (shown on Home & Discover)"
                                    >
                                    <span class="cs-pill">${escapeHtml(cat.id)}</span>
                                    ${sys ? `<span class="cs-pill warn">System</span>` : ""}
                                </div>
                                <div class="cs-cat-controls">
                                    ${
                                        !sys
                                            ? `
                                        <select class="cs-select" style="height:30px;font-size:12px;" data-cat-mode="${idx}" aria-label="Catalog visibility mode">
                                            <option value="home_discover" ${mode === "home_discover" ? "selected" : ""}>Home + Discover</option>
                                            <option value="discover_only" ${mode === "discover_only" ? "selected" : ""}>Discover Only</option>
                                            <option value="search_only" ${mode === "search_only" ? "selected" : ""}>Search Only</option>
                                        </select>
                                        <button type="button" class="cs-btn sm ${searchOn ? "primary" : ""}" data-cat-search="${idx}" title="Include this catalog in Stremio Global Search">
                                            Search: ${searchOn ? "ON" : "OFF"}
                                        </button>
                                        <button type="button" class="cs-btn sm" data-cat-genres-toggle="${escapeHtml(key)}" title="Edit genres/filter options">
                                            Genres (${genres.length})
                                        </button>
                                    `
                                            : `<span class="cs-sec-hint">${cat.id === "last-videos" ? "Episode notifications feed" : "Calendar feed"}</span>`
                                    }
                                    <button type="button" class="cs-btn ico" data-cat-move="${idx}:up" ${idx === 0 ? "disabled" : ""} title="Move catalog up">&#8593;</button>
                                    <button type="button" class="cs-btn ico" data-cat-move="${idx}:down" ${idx === catalogs.length - 1 ? "disabled" : ""} title="Move catalog down">&#8595;</button>
                                    <button type="button" class="cs-btn ico danger" data-cat-del="${idx}" title="Remove catalog">&times;</button>
                                </div>
                            </div>
                            ${
                                isExpanded && !sys
                                    ? `
                                <div class="cs-cat-genres">
                                    <div class="cs-genre-chips">
                                        ${
                                            genres.length
                                                ? genres
                                                      .map(
                                                          (g, gi) =>
                                                              `<span class="cs-chip">${escapeHtml(g)}<button type="button" data-genre-del="${idx}:${gi}" aria-label="Remove ${escapeHtml(g)}">&times;</button></span>`
                                                      )
                                                      .join("")
                                                : `<span class="cs-sec-hint">No genre options configured.</span>`
                                        }
                                    </div>
                                    <div class="cs-genre-add-row">
                                        <input type="text" class="cs-input" style="height:30px;flex:1;" id="cs-new-genre-${idx}" placeholder="Add genre/year option (e.g. Action or 2026)">
                                        <button type="button" class="cs-btn sm" data-genre-add="${idx}">Add</button>
                                        ${
                                            isCine
                                                ? `<button type="button" class="cs-btn sm" data-genre-reset="${idx}">Reset Official Genres</button>`
                                                : ""
                                        }
                                    </div>
                                </div>
                            `
                                    : ""
                            }
                        </div>
                    `;
                  })
                  .join("")
            : `<div class="cs-alert">No catalogs remaining in this addon. Restore any official catalog below or switch tabs.</div>`;

        return `
            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Active Catalogs (${catalogs.length})</h2>
                    <span class="cs-sec-hint">Rename, reorder, change visibility, toggle Search, or delete any catalog</span>
                </div>
                <div class="cs-list">${rowsHtml}</div>
                ${
                    missingOfficial.length
                        ? `
                    <div class="cs-restore-strip">
                        <span class="cs-sec-hint" style="width:100%;margin-bottom:2px;">Removed Official Cinemeta Catalogs (click to restore):</span>
                        ${missingOfficial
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

    function renderOrderTab() {
        return `
            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Installed Addon Priority (${state.addons.length})</h2>
                    <span class="cs-sec-hint">Top addons appear first on Home, Discover, Search & Metadata lookup</span>
                </div>
                <div class="cs-list">
                    ${state.addons
                        .map((a, idx) => {
                            const isCine = isCinemetaAddon(a);
                            const isProt = Boolean(a.flags?.protected);
                            const res = Array.isArray(a.manifest?.resources) ? a.manifest.resources : [];
                            const hasMeta = res.some((r) => (typeof r === "string" ? r === "meta" : r?.name === "meta"));
                            const hasCat = res.some((r) => (typeof r === "string" ? r === "catalog" : r?.name === "catalog"));
                            const hasStream = res.some((r) => (typeof r === "string" ? r === "stream" : r?.name === "stream"));

                            return `
                                <div class="cs-row" style="${isCine ? "border-color:color-mix(in oklab, var(--_accent) 55%, transparent);" : ""}">
                                    <span class="cs-order-idx">${idx + 1}</span>
                                    <div class="cs-row-info">
                                        <div class="cs-row-title">
                                            ${escapeHtml(a.manifest?.name || "Addon")}
                                            <span class="cs-sec-hint">v${escapeHtml(a.manifest?.version || "?")}</span>
                                            ${isCine ? `<span class="cs-pill accent">Cinemeta</span>` : ""}
                                            ${isProt ? `<span class="cs-pill warn">Protected</span>` : ""}
                                            ${hasMeta ? `<span class="cs-pill">meta</span>` : ""}
                                            ${hasCat ? `<span class="cs-pill">catalog</span>` : ""}
                                            ${hasStream ? `<span class="cs-pill">stream</span>` : ""}
                                        </div>
                                        <div class="cs-row-desc">${escapeHtml(a.transportUrl || "")}</div>
                                    </div>
                                    <div class="cs-cat-controls">
                                        <button type="button" class="cs-btn sm" data-order-edit="${idx}">Edit</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:top" ${idx === 0 ? "disabled" : ""} title="Move to top">&#8607;</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:up" ${idx === 0 ? "disabled" : ""} title="Move up">&#8593;</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:down" ${idx === state.addons.length - 1 ? "disabled" : ""} title="Move down">&#8595;</button>
                                        <button type="button" class="cs-btn ico" data-order-move="${idx}:bottom" ${idx === state.addons.length - 1 ? "disabled" : ""} title="Move to bottom">&#8609;</button>
                                        <button type="button" class="cs-btn ico danger" data-order-del="${idx}" title="Remove addon from collection">&times;</button>
                                    </div>
                                </div>
                            `;
                        })
                        .join("")}
                </div>
            </div>
        `;
    }

    function renderJsonTab() {
        return `
            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Raw Addon Descriptor & Manifest JSON</h2>
                    <div class="cs-cat-controls">
                        <button type="button" class="cs-btn sm" data-json-action="format">Format JSON</button>
                        <button type="button" class="cs-btn sm primary" data-json-action="apply">Apply JSON Changes</button>
                    </div>
                </div>
                ${
                    state.rawJsonError
                        ? `<div class="cs-alert error">${escapeHtml(state.rawJsonError)}</div>`
                        : `<div class="cs-alert">Full unrestricted control: edit <code>manifest</code>, <code>flags</code>, or <code>transportUrl</code> directly, then click <strong>Apply JSON Changes</strong> and <strong>Save &amp; Sync</strong>.</div>`
                }
                <textarea class="cs-json-area" id="cs-raw-json" spellcheck="false" aria-label="Raw Manifest JSON">${escapeHtml(state.rawJsonText)}</textarea>
            </div>
        `;
    }

    function renderBackupTab() {
        const backups = state.backups;
        return `
            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Safety & Factory Reset</h2>
                </div>
                <div class="cs-list">
                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">Reset Cinemeta to Official Default</div>
                            <div class="cs-row-desc">Fetches the official live manifest from <code>v3-cinemeta.strem.io</code> and restores Cinemeta (even if you deleted it).</div>
                        </div>
                        <button type="button" class="cs-btn ${state.confirmReset ? "danger" : ""}" data-backup-action="reset-cinemeta">
                            ${state.confirmReset ? "Confirm Reset Cinemeta" : "Reset Cinemeta"}
                        </button>
                    </div>
                    <div class="cs-row">
                        <div class="cs-row-info">
                            <div class="cs-row-title">Snapshot & File Export / Import</div>
                            <div class="cs-row-desc">Save a local snapshot now or export your entire Stremio addon collection as a <code>.json</code> file.</div>
                        </div>
                        <div class="cs-cat-controls">
                            <button type="button" class="cs-btn sm" data-backup-action="create">Create Snapshot</button>
                            <button type="button" class="cs-btn sm" data-backup-action="export">Export .json</button>
                            <button type="button" class="cs-btn sm" data-backup-action="import">Import .json</button>
                        </div>
                    </div>
                </div>
            </div>

            <div class="cs-section">
                <div class="cs-sec-head">
                    <h2 class="cs-sec-title">Saved Snapshots (${backups.length})</h2>
                    <span class="cs-sec-hint">Auto-saved before every sync (up to ${MAX_BACKUPS})</span>
                </div>
                <div class="cs-list">
                    ${
                        backups.length
                            ? backups
                                  .map(
                                      (b) => `
                                <div class="cs-row">
                                    <div class="cs-row-info">
                                        <div class="cs-row-title">${escapeHtml(b.label)} <span class="cs-pill">${b.count} addons</span></div>
                                        <div class="cs-row-desc">${escapeHtml(new Date(b.ts).toLocaleString())}</div>
                                    </div>
                                    <div class="cs-cat-controls">
                                        <button type="button" class="cs-btn sm primary" data-backup-restore="${escapeHtml(b.id)}">Restore</button>
                                        <button type="button" class="cs-btn ico danger" data-backup-del="${escapeHtml(b.id)}" title="Delete snapshot">&times;</button>
                                    </div>
                                </div>
                            `
                                  )
                                  .join("")
                            : `<div class="cs-alert">No snapshots saved yet. One will be created automatically before your first save.</div>`
                    }
                </div>
            </div>
        `;
    }

    function render() {
        if (!dialogEl) return;
        const addon = getSelectedAddon();
        const addonName = addon?.manifest?.name || "Cinemeta";
        const addonVer = addon?.manifest?.version ? `v${addon.manifest.version}` : "";

        let bodyHtml = "";
        if (state.loading) {
            bodyHtml = `<div class="cs-alert">Loading your Stremio addon collection...</div>`;
        } else if (!addon) {
            bodyHtml = `<div class="cs-alert error">No addons loaded. Sign in to Stremio and try again.</div>`;
        } else if (state.activeTab === "quick") {
            bodyHtml = renderQuickTab(addon);
        } else if (state.activeTab === "catalogs") {
            bodyHtml = renderCatalogsTab(addon);
        } else if (state.activeTab === "order") {
            bodyHtml = renderOrderTab();
        } else if (state.activeTab === "json") {
            bodyHtml = renderJsonTab();
        } else if (state.activeTab === "backup") {
            bodyHtml = renderBackupTab();
        }

        const addonSelectOptions = state.addons
            .map(
                (a, idx) =>
                    `<option value="${idx}" ${idx === state.selectedAddonIndex ? "selected" : ""}>${escapeHtml(a.manifest?.name || `Addon #${idx + 1}`)}${isCinemetaAddon(a) ? " ★" : ""}</option>`
            )
            .join("");

        dialogEl.innerHTML = `
            <div class="cs-head">
                <div class="cs-head-left">
                    <div class="cs-brand-ico">${SLIDERS_SVG}</div>
                    <div class="cs-title-wrap">
                        <div class="cs-title-row">
                            <h1 id="cs-dialog-title" class="cs-title">Cinemeta Studio</h1>
                            <span class="cs-pill accent">${escapeHtml(addonName)} ${escapeHtml(addonVer)}</span>
                            ${state.dirty ? `<span class="cs-pill warn">Unsaved Changes</span>` : ""}
                        </div>
                        <p class="cs-sub">Full control over Cinemeta catalogs, Search, Metadata, Protection, Addon Order &amp; Raw Manifest</p>
                    </div>
                </div>
                <div class="cs-head-right">
                    ${
                        state.addons.length > 1
                            ? `<select class="cs-addon-select" data-select-addon aria-label="Select addon to edit">${addonSelectOptions}</select>`
                            : ""
                    }
                    <button type="button" class="cs-close-btn" data-action="close" aria-label="Close Cinemeta Studio" title="Close (Esc)">&times;</button>
                </div>
            </div>

            <div class="cs-tabs" role="tablist">
                <button type="button" role="tab" class="cs-tab ${state.activeTab === "quick" ? "active" : ""}" data-tab="quick">Quick Controls</button>
                <button type="button" role="tab" class="cs-tab ${state.activeTab === "catalogs" ? "active" : ""}" data-tab="catalogs">Catalogs (${addon?.manifest?.catalogs?.length || 0})</button>
                <button type="button" role="tab" class="cs-tab ${state.activeTab === "order" ? "active" : ""}" data-tab="order">Addon Order (${state.addons.length})</button>
                <button type="button" role="tab" class="cs-tab ${state.activeTab === "json" ? "active" : ""}" data-tab="json">Raw JSON</button>
                <button type="button" role="tab" class="cs-tab ${state.activeTab === "backup" ? "active" : ""}" data-tab="backup">Backup &amp; Reset</button>
            </div>

            <div class="cs-body">${bodyHtml}</div>

            <div class="cs-foot">
                <div class="cs-foot-status ${escapeHtml(state.statusKind)}">${escapeHtml(state.statusMsg)}</div>
                <div class="cs-foot-actions">
                    <button type="button" class="cs-btn" data-action="close">Close</button>
                    <button type="button" class="cs-btn primary" data-action="save" ${state.loading || state.saving ? "disabled" : ""}>
                        ${state.saving ? "Syncing..." : "Save & Sync to Account"}
                    </button>
                </div>
            </div>
        `;
    }

    // =========================================================================
    // EVENT HANDLERS INSIDE SHADOW DIALOG
    // =========================================================================
    async function onDialogClick(e) {
        const target = e.target.closest("button");
        if (!target) return;

        // Close / Save
        const action = target.getAttribute("data-action");
        if (action === "close") {
            dialogEl.close();
            return;
        }
        if (action === "save") {
            await saveAndSyncCollection();
            return;
        }

        // Tabs
        const tab = target.getAttribute("data-tab");
        if (tab) {
            state.activeTab = tab;
            if (tab === "json") syncRawJsonFromSelected();
            render();
            return;
        }

        // 1-Click Presets
        const preset = target.getAttribute("data-preset");
        if (preset) {
            await applyCinemetaPreset(preset);
            return;
        }

        const addon = getSelectedAddon();

        // Core toggles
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

        // Catalog Search toggle
        const catSearch = target.getAttribute("data-cat-search");
        if (catSearch !== null && addon) {
            const idx = Number(catSearch);
            const cat = addon.manifest?.catalogs?.[idx];
            if (cat) {
                setCatalogSearchEnabled(cat, !catalogHasSearch(cat));
                markDirty();
                render();
            }
            return;
        }

        // Catalog Genres drawer toggle
        const gKey = target.getAttribute("data-cat-genres-toggle");
        if (gKey) {
            state.expandedGenresKey = state.expandedGenresKey === gKey ? null : gKey;
            render();
            return;
        }

        // Catalog move up / down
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

        // Catalog delete
        const catDel = target.getAttribute("data-cat-del");
        if (catDel !== null && addon && Array.isArray(addon.manifest?.catalogs)) {
            const idx = Number(catDel);
            addon.manifest.catalogs.splice(idx, 1);
            markDirty();
            render();
            return;
        }

        // Catalog restore from official
        const catRestore = target.getAttribute("data-cat-restore");
        if (catRestore && addon) {
            const [type, id] = catRestore.split(":");
            const tpl = findOfficialCatalogTemplate(type, id);
            if (tpl) {
                addon.manifest.catalogs = addon.manifest.catalogs || [];
                addon.manifest.catalogs.push(tpl);
                markDirty();
                render();
            }
            return;
        }

        // Genre delete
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

        // Genre add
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

        // Genre reset official
        const genreReset = target.getAttribute("data-genre-reset");
        if (genreReset !== null && addon) {
            const ci = Number(genreReset);
            const cat = addon.manifest?.catalogs?.[ci];
            if (cat) {
                const tpl = findOfficialCatalogTemplate(cat.type, cat.id);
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

        // Order tab actions
        const orderEdit = target.getAttribute("data-order-edit");
        if (orderEdit !== null) {
            state.selectedAddonIndex = Number(orderEdit);
            state.activeTab = "quick";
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
            const idx = Number(orderDel);
            if (state.addons.length <= 1) {
                setStatus("Cannot remove the last remaining addon.", "warn");
                render();
                return;
            }
            state.addons.splice(idx, 1);
            if (state.selectedAddonIndex >= state.addons.length) {
                state.selectedAddonIndex = Math.max(0, state.addons.length - 1);
            }
            markDirty();
            render();
            return;
        }

        // Raw JSON actions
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
                    setStatus("Raw JSON applied! Click Save & Sync to push to Stremio.", "success");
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

        // Backup & Reset actions
        const bkAct = target.getAttribute("data-backup-action");
        if (bkAct) {
            if (bkAct === "reset-cinemeta") {
                if (!state.confirmReset) {
                    state.confirmReset = true;
                    setStatus("Click 'Confirm Reset Cinemeta' again to restore official Cinemeta.", "warn");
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
                    setStatus("Official Cinemeta restored! Click Save & Sync to push to your account.", "success");
                    render();
                } catch (err) {
                    setStatus(`Reset failed: ${err.message}`, "error");
                    render();
                }
                return;
            }
            if (bkAct === "create") {
                createBackup("Manual Snapshot", state.addons);
                setStatus("Snapshot saved locally.", "success");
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
                setStatus("Backup JSON downloaded.", "success");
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
                        const txt = await file.text();
                        const parsed = JSON.parse(txt);
                        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.addons) ? parsed.addons : null;
                        if (!list || !list.length) throw new Error("JSON must contain an array of Stremio addons.");
                        for (let i = 0; i < list.length; i++) {
                            const errs = validateAddonDescriptor(list[i]);
                            if (errs.length) throw new Error(`Addon #${i + 1}: ${errs[0]}`);
                        }
                        state.addons = deepClone(list);
                        const cineIdx = state.addons.findIndex((x) => isCinemetaAddon(x));
                        state.selectedAddonIndex = cineIdx >= 0 ? cineIdx : 0;
                        markDirty();
                        setStatus(`Imported ${list.length} addons! Click Save & Sync to apply.`, "success");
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
                setStatus(`Loaded snapshot "${found.label}". Click Save & Sync to push to Stremio.`, "success");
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
            syncRawJsonFromSelected();
            render();
            return;
        }

        const addon = getSelectedAddon();
        if (!addon) return;

        const catMode = el.getAttribute("data-cat-mode");
        if (catMode !== null) {
            const idx = Number(catMode);
            const cat = addon.manifest?.catalogs?.[idx];
            if (cat) {
                setCatalogVisibilityMode(cat, el.value);
                markDirty();
                render();
            }
            return;
        }

        const field = el.getAttribute("data-field");
        if (field) {
            if (field === "manifest.name") addon.manifest.name = el.value.trim() || addon.manifest.name;
            else if (field === "manifest.description") addon.manifest.description = el.value;
            else if (field === "manifest.types") {
                const arr = el.value.split(",").map((s) => s.trim()).filter(Boolean);
                if (arr.length) addon.manifest.types = arr;
            } else if (field === "manifest.idPrefixes") {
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
            const idx = Number(catRename);
            const cat = addon.manifest?.catalogs?.[idx];
            if (cat) {
                cat.name = el.value.trim() || cat.id;
                markDirty();
                render();
            }
        }
    }

    function onDialogInput(e) {
        const el = e.target;
        if (el && el.id === "cs-raw-json") {
            state.rawJsonText = el.value;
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

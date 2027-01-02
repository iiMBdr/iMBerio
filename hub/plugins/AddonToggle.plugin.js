/**
 * @name Addon Toggle
 * @description Adds an inline toggle switch to every installed Stremio addon so you can disable and re-enable addons in 1 click without losing their configuration or API keys. Works with or without Popup Panels.
 * @version 1.1.0
 * @author iiMBdr
 * @default true
 * @changelog Full multi-language locale-agnostic DOM detection, per-account scoped storage (zero API-key bleed), safe enable/disable confirmation protecting Debrid keys, duplicate-name addon matching, search & type filtering on empty states, 2-step delete confirmation, CSP-safe logo fallback, and async re-entrancy protection.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/AddonToggle.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioAddonToggleCleanup === "function") {
        try { window.__imberioAddonToggleCleanup(); } catch {}
    }

    const LEGACY_STORAGE_KEY = "imberio_disabled_addons_v1";
    const STORAGE_KEY_PREFIX = "imberio_disabled_addons_v1_";
    const MIGRATED_FLAG_KEY = "imberio_disabled_addons_v1_migrated";
    const STYLE_ID = "imberio-addon-toggle-css";
    const SW_ATTR = "data-imberio-at-sw";
    const DISABLED_CARD_ATTR = "data-imberio-at-disabled-card";
    const HAS_DISABLED_ATTR = "data-imberio-at-has-disabled";

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let syncGeneration = 0;
    let currentAccountId = null;
    let busyUrls = new Set();

    function getCore() {
        const live = window.core || (window.services && window.services.core) || window.__permanentCore;
        if (!live) return null;
        return {
            getState: typeof live.getState === "function" ? live.getState.bind(live) : null,
            dispatch: typeof live.dispatch === "function" ? live.dispatch.bind(live) : null,
        };
    }

    function sanitizeAccountId(rawId) {
        const s = String(rawId || "").trim().toLowerCase().replace(/[^a-z0-9._@-]/g, "_");
        return s || "guest";
    }

    function extractAccountIdFromProfile(profile) {
        const user = profile && profile.auth && profile.auth.user ? profile.auth.user : null;
        const uid = user ? (user._id || user.id || user.email) : null;
        if (uid) return sanitizeAccountId(uid);
        if (profile && profile.auth && profile.auth.key) return "authed";
        return "guest";
    }

    function resolveAccountIdSync() {
        if (currentAccountId) return currentAccountId;
        try {
            const raw = localStorage.getItem("profile");
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed) return extractAccountIdFromProfile(parsed);
        } catch {}
        return "guest";
    }

    function getScopedStorageKey(accountId) {
        const acc = sanitizeAccountId(accountId || resolveAccountIdSync());
        const scopedKey = `${STORAGE_KEY_PREFIX}${acc}`;
        // Safe one-time migration from legacy unscoped key for current account ONLY
        try {
            if (!localStorage.getItem(MIGRATED_FLAG_KEY)) {
                const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
                if (legacyRaw) {
                    if (!localStorage.getItem(scopedKey)) {
                        localStorage.setItem(scopedKey, legacyRaw);
                    }
                    localStorage.removeItem(LEGACY_STORAGE_KEY);
                }
                localStorage.setItem(MIGRATED_FLAG_KEY, acc);
            }
        } catch {}
        return scopedKey;
    }

    function loadDisabledAddons(accountId) {
        try {
            const raw = localStorage.getItem(getScopedStorageKey(accountId));
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.filter((x) => x && x.transportUrl && x.manifest) : [];
        } catch {
            return [];
        }
    }

    function saveDisabledAddons(list, accountId) {
        try {
            localStorage.setItem(getScopedStorageKey(accountId), JSON.stringify(list));
        } catch {}
    }

    async function getInstalledContext() {
        const core = getCore();
        if (core && core.getState) {
            try {
                const ctx = await core.getState("ctx");
                if (ctx && ctx.profile && Array.isArray(ctx.profile.addons)) {
                    const accountId = extractAccountIdFromProfile(ctx.profile);
                    return { addons: ctx.profile.addons, accountId };
                }
            } catch {}
        }
        try {
            const raw = localStorage.getItem("profile");
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && Array.isArray(parsed.addons)) {
                return { addons: parsed.addons, accountId: extractAccountIdFromProfile(parsed) };
            }
        } catch {}
        return { addons: [], accountId: resolveAccountIdSync() };
    }

    async function getInstalledAddons() {
        const res = await getInstalledContext();
        return res.addons;
    }

    function isAddonsRoute() {
        const clean = (location.hash || "").split("?")[0].toLowerCase();
        return clean === "#/addons" || clean.startsWith("#/addons/");
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
            .imberio-at-sw {
                position: relative;
                width: 42px;
                height: 24px;
                padding: 0;
                margin: 0;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: rgba(255, 255, 255, 0.14);
                cursor: pointer;
                flex: 0 0 auto;
                outline: none;
                transition: background-color 180ms ease, border-color 180ms ease, opacity 150ms ease;
                align-self: center;
            }
            .imberio-at-sw::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: #ffffff;
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
                transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            .imberio-at-sw.on {
                background: #7b5bf5 !important;
                border-color: rgba(167, 139, 250, 0.55) !important;
            }
            .imberio-at-sw.on::after {
                transform: translateX(18px) !important;
            }
            .imberio-at-sw:hover:not(:disabled) {
                filter: brightness(1.1);
            }
            .imberio-at-sw:focus-visible,
            .imberio-at-del:focus-visible {
                outline: 2px solid #a78bfa;
                outline-offset: 2px;
            }
            .imberio-at-sw:disabled {
                opacity: 0.45;
                cursor: wait;
            }

            /* Hide Stremio empty-state placeholder while matching disabled addon cards are displayed */
            [${HAS_DISABLED_ATTR}="1"] [class*="message-container-"] {
                display: none !important;
            }

            /* Disabled addon card matching Stremio's EXACT native installed addon card dimensions */
            .imberio-at-disabled-card {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 24px;
                width: 100%;
                min-height: 146px;
                padding: 24px 28px;
                margin-bottom: 14px;
                border-radius: 14px;
                background: rgba(255, 255, 255, 0.028);
                border: 1px solid rgba(255, 255, 255, 0.075);
                opacity: 0.58;
                box-sizing: border-box;
                transition: opacity 180ms ease, border-color 180ms ease, background-color 180ms ease;
            }
            .imberio-at-disabled-card:hover {
                opacity: 0.88;
                border-color: rgba(167, 139, 250, 0.28);
                background: rgba(255, 255, 255, 0.045);
            }
            .imberio-at-left {
                display: flex;
                align-items: center;
                gap: 24px;
                min-width: 0;
                flex: 1;
            }
            .imberio-at-ico {
                width: 78px;
                height: 78px;
                border-radius: 14px;
                background: rgba(255, 255, 255, 0.07);
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                flex: 0 0 auto;
                filter: grayscale(1);
                color: rgba(255, 255, 255, 0.72);
                font-size: 24px;
                font-weight: 800;
            }
            .imberio-at-ico img {
                width: 100%;
                height: 100%;
                object-fit: contain;
                display: block;
            }
            .imberio-at-info {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-width: 0;
                flex: 1;
            }
            .imberio-at-title-row {
                display: flex;
                align-items: center;
                gap: 10px;
                flex-wrap: wrap;
            }
            .imberio-at-name {
                font-size: 20px;
                font-weight: 700;
                color: rgba(255, 255, 255, 0.92);
                line-height: 1.25;
            }
            .imberio-at-ver {
                font-size: 13.5px;
                color: rgba(255, 255, 255, 0.45);
            }
            .imberio-at-badge {
                padding: 2px 9px;
                border-radius: 999px;
                background: rgba(245, 158, 11, 0.15);
                border: 1px solid rgba(251, 191, 36, 0.34);
                color: #fcd34d;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.02em;
            }
            .imberio-at-types {
                font-size: 13.5px;
                color: rgba(255, 255, 255, 0.48);
                line-height: 1.3;
            }
            .imberio-at-desc {
                font-size: 14px;
                color: rgba(255, 255, 255, 0.65);
                line-height: 1.45;
                overflow-wrap: anywhere;
            }
            .imberio-at-right {
                display: flex;
                align-items: center;
                gap: 14px;
                flex: 0 0 auto;
            }
            .imberio-at-del {
                height: 44px;
                min-width: 132px;
                padding: 0 22px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.22);
                background: transparent;
                color: rgba(255, 255, 255, 0.82);
                font-size: 14px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
                outline: none;
            }
            .imberio-at-del:hover {
                background: rgba(239, 68, 68, 0.16);
                border-color: rgba(248, 113, 113, 0.5);
                color: #fca5a5;
            }
            .imberio-at-del.confirm {
                background: rgba(220, 38, 38, 0.28);
                border-color: rgba(248, 113, 113, 0.85);
                color: #fecaca;
                font-weight: 700;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    async function disableAddon(addon, originalIndex, sw) {
        if (!addon || !addon.transportUrl || busyUrls.has(addon.transportUrl)) return;
        const core = getCore();
        if (!core || !core.dispatch) return;

        busyUrls.add(addon.transportUrl);
        if (sw) {
            sw.disabled = true;
            sw.classList.remove("on");
        }
        try {
            const disabled = loadDisabledAddons().filter((x) => x.transportUrl !== addon.transportUrl);
            disabled.push({
                transportUrl: addon.transportUrl,
                manifest: addon.manifest,
                flags: addon.flags || {},
                originalIndex: typeof originalIndex === "number" ? originalIndex : 999,
                disabledAt: Date.now(),
            });
            saveDisabledAddons(disabled);

            core.dispatch({
                action: "Ctx",
                args: {
                    action: "UninstallAddon",
                    args: addon,
                },
            });

            // Wait briefly to confirm removal before releasing busy state
            let removed = false;
            for (let attempt = 0; attempt < 8; attempt++) {
                await new Promise((r) => setTimeout(r, 120));
                if (!alive) return;
                const latest = await getInstalledAddons();
                if (!latest.some((x) => x && x.transportUrl === addon.transportUrl)) {
                    removed = true;
                    break;
                }
            }
            if (!removed && sw && sw.isConnected) {
                sw.classList.add("on");
            }
        } catch {
            if (sw && sw.isConnected) sw.classList.add("on");
        } finally {
            busyUrls.delete(addon.transportUrl);
            if (sw && sw.isConnected) sw.disabled = false;
            scheduleSync(60);
        }
    }

    async function enableAddon(saved, sw) {
        if (!saved || !saved.transportUrl || busyUrls.has(saved.transportUrl)) return;
        const core = getCore();
        if (!core || !core.dispatch) return;

        busyUrls.add(saved.transportUrl);
        if (sw) {
            sw.disabled = true;
            sw.classList.add("on");
        }
        try {
            core.dispatch({
                action: "Ctx",
                args: {
                    action: "InstallAddon",
                    args: {
                        transportUrl: saved.transportUrl,
                        manifest: saved.manifest,
                        flags: saved.flags || {},
                    },
                },
            });

            // NEVER delete the saved backup (with private Debrid/API keys) until ctx.profile.addons confirms install!
            let confirmed = false;
            for (let attempt = 0; attempt < 10; attempt++) {
                await new Promise((r) => setTimeout(r, 150));
                if (!alive) return;
                const latest = await getInstalledAddons();
                if (latest.some((x) => x && x.transportUrl === saved.transportUrl)) {
                    confirmed = true;
                    break;
                }
            }
            if (confirmed) {
                const remaining = loadDisabledAddons().filter((x) => x.transportUrl !== saved.transportUrl);
                saveDisabledAddons(remaining);
            } else if (sw && sw.isConnected) {
                sw.classList.remove("on");
            }
        } catch {
            if (sw && sw.isConnected) sw.classList.remove("on");
        } finally {
            busyUrls.delete(saved.transportUrl);
            if (sw && sw.isConnected) sw.disabled = false;
            scheduleSync(60);
        }
    }

    function deleteDisabledAddon(transportUrl) {
        const remaining = loadDisabledAddons().filter((x) => x.transportUrl !== transportUrl);
        saveDisabledAddons(remaining);
        scheduleSync(20);
    }

    function findAddonsRoot() {
        const routes = document.querySelectorAll(".route-container");
        const activeRoute = routes.length ? routes[routes.length - 1] : document;
        return activeRoute;
    }

    function normalizeText(str) {
        return String(str || "").replace(/\s+/g, " ").trim().toLowerCase();
    }

    function isInsidePopupOrModal(el) {
        return Boolean(
            el.closest('.modals-container, [class*="modals-container"], [class*="modal-dialog"], [class*="menu-container"], [role="listbox"], [role="menu"]')
        );
    }

    function getAddonsRouteHashInfo() {
        const clean = (location.hash || "").split("?")[0].toLowerCase().replace(/\/+$/, "");
        const rest = clean.replace(/^#\/addons\/?/, "");
        const parts = rest ? rest.split("/").filter(Boolean) : [];
        const catalogSeg = parts[0] || "";
        const typeSeg = parts[1] ? decodeURIComponent(parts[1]).toLowerCase() : "";
        return { clean, catalogSeg, typeSeg };
    }

    function isInstalledFilterSelected(root) {
        const { catalogSeg } = getAddonsRouteHashInfo();
        if (catalogSeg === "installed") return true;
        if (catalogSeg && catalogSeg !== "installed") return false;

        // Bare #/addons defaults to Installed in Stremio; verify we aren't looking at a remote catalog card list
        const nativeCards = Array.from(
            root.querySelectorAll('[class*="addon-container"], [class*="addon-item"]')
        ).filter((el) => !el.hasAttribute(DISABLED_CARD_ATTR) && !isInsidePopupOrModal(el));
        if (nativeCards.length > 0) {
            const hasUninstall = nativeCards.some((c) => Boolean(c.querySelector('[class*="uninstall-button"]')));
            const hasInstallOnly = nativeCards.every(
                (c) => Boolean(c.querySelector('[class*="install-button"]')) && !c.querySelector('[class*="uninstall-button"]')
            );
            if (hasUninstall) return true;
            if (hasInstallOnly) return false;
        }
        return true;
    }

    function getActiveTypeFilter(root) {
        const { catalogSeg, typeSeg } = getAddonsRouteHashInfo();
        if (catalogSeg === "installed" && typeSeg && typeSeg !== "all") {
            return typeSeg;
        }
        // Fallback: inspect closed select-input trigger buttons (NEVER open dropdown option popups!)
        const KNOWN_TYPES = new Set(["movie", "series", "channel", "tv", "anime", "other"]);
        const selectBtns = Array.from(
            root.querySelectorAll('[class*="select-input-container"] > [class*="label-"], [class*="multiselect-button"]')
        ).filter((el) => !isInsidePopupOrModal(el));
        for (const el of selectBtns) {
            const val = normalizeText(el.getAttribute("data-value") || el.textContent || "");
            if (KNOWN_TYPES.has(val)) return val;
        }
        return "";
    }

    function matchesTypeFilter(manifest, typeFilter) {
        if (!typeFilter || typeFilter === "all") return true;
        const types = Array.isArray(manifest?.types) ? manifest.types.map((t) => String(t).toLowerCase()) : [];
        if (typeFilter === "other") {
            return !types.length || types.some((t) => !["movie", "series", "channel", "tv"].includes(t));
        }
        return types.includes(typeFilter);
    }

    function findCardUninstallButton(card, isInstalledView) {
        // 1. Primary locale-agnostic Stremio class selector
        const direct = card.querySelector('[class*="uninstall-button"]');
        if (direct) return direct;

        // 2. Fallback inside card action row: secondary action button that isn't install/configure/share
        if (!isInstalledView) return null;
        const actionCandidates = Array.from(
            card.querySelectorAll('[class*="buttons-container"] button, [class*="buttons-container"] [role="button"], [class*="actions"] button, button, [role="button"]')
        ).filter((btn) => {
            if (btn.hasAttribute(SW_ATTR) || btn.closest(`[${DISABLED_CARD_ATTR}]`)) return false;
            const cls = typeof btn.className === "string" ? btn.className.toLowerCase() : "";
            if (/install-button|configure-button|share-button/.test(cls)) return false;
            // Uninstall button in Stremio has visible text (not an icon-only gear/share button)
            const txt = (btn.textContent || "").trim();
            return txt.length > 0;
        });
        return actionCandidates.length ? actionCandidates[actionCandidates.length - 1] : null;
    }

    function findInstalledCards(root, isInstalledView) {
        const cards = [];
        const seen = new Set();

        // 1. Locale-agnostic primary pass: locate every native Uninstall button by Stremio class prefix
        const uninstallBtns = Array.from(root.querySelectorAll('[class*="uninstall-button"]')).filter(
            (btn) => !btn.closest(`[${DISABLED_CARD_ATTR}]`) && !isInsidePopupOrModal(btn)
        );
        for (const btn of uninstallBtns) {
            const card =
                btn.closest('[class*="addon-container"]') ||
                btn.closest('[class*="addon-item"]') ||
                btn.parentElement?.parentElement;
            if (!card || seen.has(card) || card.hasAttribute(DISABLED_CARD_ATTR) || isInsidePopupOrModal(card)) continue;
            seen.add(card);
            cards.push({ card, uninstallBtn: btn });
        }

        // 2. Fallback pass for builds where the uninstall button class changed (locale-agnostic structure check)
        const cardEls = Array.from(
            root.querySelectorAll('[class*="addon-container"], [class*="addon-item"]')
        ).filter((card) => !card.hasAttribute(DISABLED_CARD_ATTR) && !isInsidePopupOrModal(card));
        for (const card of cardEls) {
            if (seen.has(card)) continue;
            if (card.parentElement?.closest('[class*="addon-container"], [class*="addon-item"]')) continue;
            const uninstallBtn = findCardUninstallButton(card, isInstalledView);
            if (!uninstallBtn) continue;
            seen.add(card);
            cards.push({ card, uninstallBtn });
        }
        return cards;
    }

    function getCardSignature(card) {
        const nameEl = card.querySelector('[class*="name-container"], [class*="title-container"], [class*="name-"]');
        const verEl = card.querySelector('[class*="version-container"], [class*="version-"]');
        const descEl = card.querySelector('[class*="description-container"], [class*="description-"]');
        const imgEl = card.querySelector('[class*="logo"] img, [class*="icon"] img, img');
        const name = (nameEl?.textContent || "").trim();
        const ver = (verEl?.textContent || "").replace(/^v\.?\s*/i, "").trim();
        const desc = (descEl?.textContent || "").trim();
        const logo = (imgEl?.getAttribute("src") || "").trim();
        return { name, ver, desc, logo };
    }

    function formatTypes(manifest) {
        const types = Array.isArray(manifest?.types) ? manifest.types : [];
        if (!types.length) return "Addon";
        const nice = types.map((t) => String(t).charAt(0).toUpperCase() + String(t).slice(1));
        if (nice.length === 1) return nice[0];
        return nice.slice(0, -1).join(", ") + " & " + nice[nice.length - 1];
    }

    function buildDisabledCard(saved) {
        const m = saved.manifest || {};
        const name = m.name || "Addon";
        const ver = m.version ? `v.${m.version}` : "";
        const types = formatTypes(m);
        const desc = m.description || "";
        const logo = m.logo || "";
        const initials = name.slice(0, 2).toUpperCase();

        const card = document.createElement("div");
        card.className = "imberio-at-disabled-card";
        card.setAttribute(DISABLED_CARD_ATTR, saved.transportUrl);
        card.innerHTML = `
            <div class="imberio-at-left">
                <div class="imberio-at-ico"></div>
                <div class="imberio-at-info">
                    <div class="imberio-at-title-row">
                        <span class="imberio-at-name">${escapeHtml(name)}</span>
                        ${ver ? `<span class="imberio-at-ver">${escapeHtml(ver)}</span>` : ""}
                        <span class="imberio-at-badge">Disabled</span>
                    </div>
                    <div class="imberio-at-types">${escapeHtml(types)}</div>
                    ${desc ? `<div class="imberio-at-desc">${escapeHtml(desc)}</div>` : ""}
                </div>
            </div>
            <div class="imberio-at-right">
                <button type="button" class="imberio-at-sw" title="Re-enable addon" aria-label="Re-enable ${escapeHtml(name)}"></button>
                <button type="button" class="imberio-at-del" title="Remove saved addon permanently">Remove</button>
            </div>
        `;

        // CSP-safe logo rendering with clean initials fallback (never empty box, no inline onerror!)
        const icoBox = card.querySelector(".imberio-at-ico");
        if (icoBox) {
            const mountInitials = () => {
                icoBox.innerHTML = "";
                const sp = document.createElement("span");
                sp.textContent = initials;
                icoBox.appendChild(sp);
            };
            if (logo) {
                const img = document.createElement("img");
                img.src = logo;
                img.alt = "";
                img.addEventListener("error", mountInitials, { once: true });
                icoBox.appendChild(img);
                if (img.complete && img.naturalWidth === 0) {
                    mountInitials();
                }
            } else {
                mountInitials();
            }
        }

        const sw = card.querySelector(".imberio-at-sw");
        if (sw) {
            sw.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (busyUrls.has(saved.transportUrl)) return;
                const core = getCore();
                if (!core || !core.dispatch) return;
                void enableAddon(saved, sw);
            });
        }

        // 2-step confirmation before permanently deleting a disabled addon & its saved Debrid/config URL
        const del = card.querySelector(".imberio-at-del");
        if (del) {
            let confirmTimer = 0;
            const resetConfirm = () => {
                if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = 0; }
                del.classList.remove("confirm");
                del.dataset.confirming = "";
                del.textContent = "Remove";
                del.title = "Remove saved addon permanently";
            };
            del.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (del.dataset.confirming === "1") {
                    resetConfirm();
                    deleteDisabledAddon(saved.transportUrl);
                    return;
                }
                del.dataset.confirming = "1";
                del.classList.add("confirm");
                del.textContent = "Confirm Delete?";
                del.title = "Click again to permanently delete saved addon & settings URL";
                if (confirmTimer) clearTimeout(confirmTimer);
                confirmTimer = setTimeout(resetConfirm, 4000);
            });
        }

        return card;
    }

    function findSearchQuery(root) {
        const searchInput = root.querySelector('input[type="search"], input[class*="search"], input[placeholder*="Search" i]');
        return normalizeText(searchInput?.value || "");
    }

    function matchAddonForCard(card, sig, installed, claimedUrls, activeQuery, activeType) {
        const normName = normalizeText(sig.name);
        const normVer = normalizeText(sig.ver);
        const normDesc = normalizeText(sig.desc);
        if (!normName) return -1;

        const existingSw = card.querySelector(`[${SW_ATTR}]`);
        const existingUrl = existingSw ? existingSw.getAttribute(SW_ATTR) : "";

        const candidates = [];
        for (let i = 0; i < installed.length; i++) {
            const a = installed[i];
            if (!a || !a.transportUrl || claimedUrls.has(a.transportUrl)) continue;
            const aName = normalizeText(a.manifest?.name);
            const aVer = normalizeText(a.manifest?.version);
            if (!aName || aName !== normName) continue;
            if (normVer && aVer && aVer !== normVer) continue;
            candidates.push({ idx: i, addon: a });
        }
        if (!candidates.length) return -1;
        if (candidates.length === 1) return candidates[0].idx;

        // Disambiguate duplicate-name addons (e.g. two Torrentio / Comet installs!)
        const score = ({ addon }) => {
            let s = 0;
            if (existingUrl && addon.transportUrl === existingUrl) s += 100;
            const aDesc = normalizeText(addon.manifest?.description);
            if (normDesc && aDesc && aDesc === normDesc) s += 50;
            const aLogo = (addon.manifest?.logo || "").trim();
            if (sig.logo && aLogo && aLogo === sig.logo) s += 25;
            if (activeType && matchesTypeFilter(addon.manifest, activeType)) s += 15;
            if (activeQuery) {
                const hay = normalizeText(
                    `${addon.manifest?.name || ""} ${addon.manifest?.description || ""} ${(addon.manifest?.types || []).join(" ")}`
                );
                if (hay.includes(activeQuery)) s += 15;
            }
            return s;
        };

        let best = candidates[0];
        let bestScore = score(best);
        for (let i = 1; i < candidates.length; i++) {
            const sc = score(candidates[i]);
            if (sc > bestScore) {
                bestScore = sc;
                best = candidates[i];
            }
        }
        return best.idx;
    }

    async function syncAddonsUI() {
        if (!alive) return;
        const myGen = ++syncGeneration;
        injectStyles();

        if (!isAddonsRoute()) return;
        const root = findAddonsRoot();
        if (!root) return;

        const { addons: installed, accountId } = await getInstalledContext();
        if (!alive || myGen !== syncGeneration) return;

        // If user switched Stremio accounts, immediately purge any previous account's disabled cards!
        if (currentAccountId && currentAccountId !== accountId) {
            root.querySelectorAll(`[${DISABLED_CARD_ATTR}]`).forEach((el) => el.remove());
        }
        currentAccountId = accountId;

        const installedUrls = new Set(installed.map((a) => a.transportUrl));

        // Clean any disabled entries that were re-installed (or confirmed by enableAddon)
        let disabled = loadDisabledAddons(accountId);
        const cleaned = disabled.filter((d) => !installedUrls.has(d.transportUrl));
        if (cleaned.length !== disabled.length) {
            disabled = cleaned;
            saveDisabledAddons(disabled, accountId);
        }

        const installedView = isInstalledFilterSelected(root);
        const activeQuery = findSearchQuery(root);
        const activeType = getActiveTypeFilter(root);
        const cardEntries = findInstalledCards(root, installedView);
        const claimedUrls = new Set();

        // 1. Inject inline toggle onto every active installed addon card
        for (const { card, uninstallBtn } of cardEntries) {
            const sig = getCardSignature(card);
            const matchIdx = matchAddonForCard(card, sig, installed, claimedUrls, activeQuery, activeType);
            if (matchIdx === -1) continue;
            const addon = installed[matchIdx];
            claimedUrls.add(addon.transportUrl);

            // Skip core protected addons whose Uninstall button is disabled — AND clean any stale switch on recycled cards!
            const isProtected =
                Boolean(addon.flags && addon.flags.protected) ||
                uninstallBtn.hasAttribute("disabled") ||
                uninstallBtn.classList.contains("disabled");
            if (isProtected) {
                card.querySelectorAll(`[${SW_ATTR}]`).forEach((el) => el.remove());
                continue;
            }

            // Find the horizontal action row holding the Configure (green gear) & Uninstall buttons
            const actionRow = uninstallBtn.parentElement;
            if (!actionRow) continue;

            let sw = actionRow.querySelector(`[${SW_ATTR}]`);
            if (!sw) {
                sw = document.createElement("button");
                sw.type = "button";
                sw.className = "imberio-at-sw on";
                sw.setAttribute(SW_ATTR, addon.transportUrl);
                sw.title = "Disable addon (keeps settings)";
                sw.setAttribute("aria-label", `Disable ${addon.manifest?.name || "addon"}`);
                sw.addEventListener("click", async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const url = sw.getAttribute(SW_ATTR);
                    if (!url || busyUrls.has(url)) return;
                    const core = getCore();
                    if (!core || !core.dispatch) return;
                    const latest = await getInstalledAddons();
                    const idx = latest.findIndex((x) => x && x.transportUrl === url);
                    if (idx === -1) return;
                    void disableAddon(latest[idx], idx, sw);
                });
                actionRow.insertBefore(sw, actionRow.firstChild);
            } else {
                const isBusy = busyUrls.has(addon.transportUrl);
                sw.setAttribute(SW_ATTR, addon.transportUrl);
                sw.setAttribute("aria-label", `Disable ${addon.manifest?.name || "addon"}`);
                sw.disabled = isBusy;
                if (!isBusy) {
                    sw.classList.add("on");
                }
            }
        }

        // 2. Render disabled addon cards in-place inside the Installed list (even when Search shows empty state!)
        const listContainer =
            (cardEntries.length && cardEntries[0].card.parentElement) ||
            root.querySelector('[class*="addons-list-container"]') ||
            root.querySelector('[class*="addons-content"]') ||
            root.querySelector('[class*="nav-content-container"] [class*="content-"]');

        const filteredDisabled = installedView
            ? [...disabled]
                .filter((saved) => {
                    if (!matchesTypeFilter(saved.manifest, activeType)) return false;
                    if (!activeQuery) return true;
                    const hay = normalizeText(
                        `${saved.manifest?.name || ""} ${saved.manifest?.description || ""} ${(saved.manifest?.types || []).join(" ")}`
                    );
                    return hay.includes(activeQuery);
                })
                .sort((a, b) => (a.originalIndex || 0) - (b.originalIndex || 0))
            : [];

        const allowedDisabledUrls = new Set(filteredDisabled.map((d) => d.transportUrl));

        // Remove stale disabled cards if not on Installed view, list missing, or filtered out by search/type
        root.querySelectorAll(`[${DISABLED_CARD_ATTR}]`).forEach((el) => {
            const url = el.getAttribute(DISABLED_CARD_ATTR);
            if (!listContainer || !installedView || !allowedDisabledUrls.has(url) || el.parentElement !== listContainer) {
                el.remove();
            }
        });

        // Toggle empty-state suppression cleanly
        root.querySelectorAll(`[${HAS_DISABLED_ATTR}]`).forEach((el) => {
            if (el !== listContainer || !filteredDisabled.length) {
                el.removeAttribute(HAS_DISABLED_ATTR);
            }
        });

        if (!listContainer || !filteredDisabled.length || !installedView) return;

        listContainer.setAttribute(HAS_DISABLED_ATTR, "1");

        for (const saved of filteredDisabled) {
            const existing = listContainer.querySelector(`[${DISABLED_CARD_ATTR}="${CSS.escape(saved.transportUrl)}"]`);
            if (existing) continue;

            const cardEl = buildDisabledCard(saved);
            // Insert near its original index so disabled addons stay cleanly in-place
            const nativeCards = Array.from(listContainer.children).filter(
                (c) => !c.hasAttribute(DISABLED_CARD_ATTR) && !/message-container/i.test(c.className || "")
            );
            const targetIdx = typeof saved.originalIndex === "number" ? saved.originalIndex : nativeCards.length;
            const refNode = nativeCards[targetIdx] || null;
            if (refNode && refNode.parentElement === listContainer) {
                listContainer.insertBefore(cardEl, refNode);
            } else {
                listContainer.appendChild(cardEl);
            }
        }
    }

    function scheduleSync(delay = 80) {
        if (!alive) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            syncTimer = null;
            void syncAddonsUI();
        }, delay);
    }

    function onRouteChange() {
        if (isAddonsRoute()) {
            scheduleSync(60);
            setTimeout(() => scheduleSync(60), 260);
        }
    }

    function onInput(e) {
        if (!alive || !isAddonsRoute()) return;
        if (e.target && e.target.tagName === "INPUT") {
            scheduleSync(60);
        }
    }

    let observingAddons = false;

    function syncObserverForRoute() {
        if (!observer) return;
        const onAddons = alive && isAddonsRoute();
        if (onAddons && !observingAddons && document.body) {
            observer.observe(document.body, { childList: true, subtree: true });
            observingAddons = true;
        } else if (!onAddons && observingAddons) {
            observer.disconnect();
            observingAddons = false;
        }
    }

    function onRouteChangeWrapped() {
        syncObserverForRoute();
        onRouteChange();
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === "AddonToggle.plugin.js" && e.detail.loaded === false) {
            if (typeof window.__imberioAddonToggleCleanup === "function") {
                window.__imberioAddonToggleCleanup();
            }
        }
    }

    window.__imberioAddonToggleCleanup = function () {
        alive = false;
        if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
        if (observer) { try { observer.disconnect(); } catch {} observer = null; }
        observingAddons = false;
        window.removeEventListener("hashchange", onRouteChangeWrapped);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        document.removeEventListener("input", onInput, true);
        document.getElementById(STYLE_ID)?.remove();
        document.querySelectorAll(`[${SW_ATTR}]`).forEach((el) => el.remove());
        document.querySelectorAll(`[${DISABLED_CARD_ATTR}]`).forEach((el) => el.remove());
        document.querySelectorAll(`[${HAS_DISABLED_ATTR}]`).forEach((el) => el.removeAttribute(HAS_DISABLED_ATTR));
    };

    function boot() {
        injectStyles();
        window.addEventListener("hashchange", onRouteChangeWrapped);
        window.addEventListener("imberio:plugins-changed", onPluginsChanged);
        document.addEventListener("input", onInput, true);
        observer = new MutationObserver(() => {
            if (isAddonsRoute()) scheduleSync(90);
        });
        onRouteChangeWrapped();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

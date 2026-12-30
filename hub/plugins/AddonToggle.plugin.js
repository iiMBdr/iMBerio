/**
 * @name Addon Toggle
 * @description Adds an inline toggle switch to every installed Stremio addon so you can disable and re-enable addons in 1 click without losing their configuration or API keys. Works with or without Popup Panels.
 * @version 1.0.2
 * @author iiMBdr
 * @default true
 * @changelog Instant clean unload when disabled in Plugins and route-scoped MutationObserver (zero overhead outside Addons page).
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/AddonToggle.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioAddonToggleCleanup === "function") {
        try { window.__imberioAddonToggleCleanup(); } catch {}
    }

    const STORAGE_KEY = "imberio_disabled_addons_v1";
    const STYLE_ID = "imberio-addon-toggle-css";
    const SW_ATTR = "data-imberio-at-sw";
    const DISABLED_CARD_ATTR = "data-imberio-at-disabled-card";

    let alive = true;
    let observer = null;
    let syncTimer = null;
    let busyUrls = new Set();

    function getCore() {
        const live = window.core || (window.services && window.services.core) || window.__permanentCore;
        if (!live) return null;
        return {
            getState: typeof live.getState === "function" ? live.getState.bind(live) : null,
            dispatch: typeof live.dispatch === "function" ? live.dispatch.bind(live) : null,
        };
    }

    function loadDisabledAddons() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.filter((x) => x && x.transportUrl && x.manifest) : [];
        } catch {
            return [];
        }
    }

    function saveDisabledAddons(list) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch {}
    }

    async function getInstalledAddons() {
        const core = getCore();
        if (core && core.getState) {
            try {
                const ctx = await core.getState("ctx");
                if (ctx && ctx.profile && Array.isArray(ctx.profile.addons)) {
                    return ctx.profile.addons;
                }
            } catch {}
        }
        try {
            const raw = localStorage.getItem("profile");
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && Array.isArray(parsed.addons)) return parsed.addons;
        } catch {}
        return [];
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
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement("style");
            style.id = STYLE_ID;
            (document.head || document.documentElement).appendChild(style);
        }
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
            .imberio-at-sw:disabled {
                opacity: 0.45;
                cursor: wait;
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
                padding: 0 26px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.22);
                background: transparent;
                color: rgba(255, 255, 255, 0.82);
                font-size: 14px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
                outline: none;
            }
            .imberio-at-del:hover {
                background: rgba(239, 68, 68, 0.16);
                border-color: rgba(248, 113, 113, 0.5);
                color: #fca5a5;
            }
        `;
    }

    async function disableAddon(addon, originalIndex) {
        if (!addon || !addon.transportUrl || busyUrls.has(addon.transportUrl)) return;
        const core = getCore();
        if (!core || !core.dispatch) return;

        busyUrls.add(addon.transportUrl);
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
        } finally {
            setTimeout(() => {
                busyUrls.delete(addon.transportUrl);
                scheduleSync(60);
            }, 260);
        }
    }

    async function enableAddon(saved) {
        if (!saved || !saved.transportUrl || busyUrls.has(saved.transportUrl)) return;
        const core = getCore();
        if (!core || !core.dispatch) return;

        busyUrls.add(saved.transportUrl);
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
            const remaining = loadDisabledAddons().filter((x) => x.transportUrl !== saved.transportUrl);
            saveDisabledAddons(remaining);
        } finally {
            setTimeout(() => {
                busyUrls.delete(saved.transportUrl);
                scheduleSync(60);
            }, 320);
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

    function findInstalledCards(root) {
        // Stremio's installed addon cards each have an Uninstall button/action
        const allButtons = Array.from(root.querySelectorAll("button, [role='button'], [class*='uninstall-button']"));
        const uninstallBtns = allButtons.filter((btn) => {
            if (btn.closest(`[${DISABLED_CARD_ATTR}]`)) return false;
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
                <div class="imberio-at-ico">
                    ${logo ? `<img src="${escapeHtml(logo)}" alt="" onerror="this.remove()">` : `<span>${escapeHtml(initials)}</span>`}
                </div>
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
                <button type="button" class="imberio-at-del" title="Remove saved addon permanently">Uninstall</button>
            </div>
        `;

        const sw = card.querySelector(".imberio-at-sw");
        if (sw) {
            sw.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                sw.disabled = true;
                sw.classList.add("on");
                void enableAddon(saved);
            });
        }

        const del = card.querySelector(".imberio-at-del");
        if (del) {
            del.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                deleteDisabledAddon(saved.transportUrl);
            });
        }

        return card;
    }

    function isInstalledFilterSelected(root) {
        // Only show disabled addons when viewing Installed addons (not Community / Official catalog)
        const selects = Array.from(root.querySelectorAll('[class*="select-input-container"], [class*="multiselect-button"], button'));
        for (const el of selects) {
            const txt = (el.textContent || "").trim().toLowerCase();
            if (txt === "installed") return true;
        }
        return false;
    }

    async function syncAddonsUI() {
        if (!alive) return;
        injectStyles();

        if (!isAddonsRoute()) return;
        const root = findAddonsRoot();
        if (!root) return;

        const installed = await getInstalledAddons();
        const installedUrls = new Set(installed.map((a) => a.transportUrl));

        // Clean any disabled entries that were re-installed externally
        let disabled = loadDisabledAddons();
        const cleaned = disabled.filter((d) => !installedUrls.has(d.transportUrl));
        if (cleaned.length !== disabled.length) {
            disabled = cleaned;
            saveDisabledAddons(disabled);
        }

        const cardEntries = findInstalledCards(root);
        const usedAddonIndices = new Set();

        // 1. Inject Option 1 Inline Toggle onto every active installed addon card
        for (const { card, uninstallBtn } of cardEntries) {
            const { name, ver } = getCardTitleAndVersion(card);
            let matchIdx = -1;
            for (let i = 0; i < installed.length; i++) {
                if (usedAddonIndices.has(i)) continue;
                const a = installed[i];
                const aName = (a.manifest?.name || "").trim();
                const aVer = (a.manifest?.version || "").trim();
                if (aName && name && aName.toLowerCase() === name.toLowerCase() && (!ver || !aVer || aVer === ver)) {
                    matchIdx = i;
                    break;
                }
            }
            if (matchIdx === -1) continue;
            usedAddonIndices.add(matchIdx);
            const addon = installed[matchIdx];

            // Skip core protected addons whose Uninstall button is disabled
            const isProtected =
                Boolean(addon.flags && addon.flags.protected) ||
                uninstallBtn.hasAttribute("disabled") ||
                uninstallBtn.classList.contains("disabled");
            if (isProtected) continue;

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
                    const latest = await getInstalledAddons();
                    const idx = latest.findIndex((x) => x.transportUrl === url);
                    if (idx === -1) return;
                    sw.disabled = true;
                    sw.classList.remove("on");
                    void disableAddon(latest[idx], idx);
                });
                actionRow.insertBefore(sw, actionRow.firstChild);
            } else {
                const isBusy = busyUrls.has(addon.transportUrl);
                sw.setAttribute(SW_ATTR, addon.transportUrl);
                sw.disabled = isBusy;
                if (!isBusy) {
                    sw.classList.add("on");
                }
            }
        }

        // 2. Render disabled addon cards in-place inside the Installed list
        const listContainer =
            (cardEntries.length && cardEntries[0].card.parentElement) ||
            root.querySelector('[class*="addons-list-container"]');

        // Remove stale disabled cards if not on Installed view or list missing
        root.querySelectorAll(`[${DISABLED_CARD_ATTR}]`).forEach((el) => {
            const url = el.getAttribute(DISABLED_CARD_ATTR);
            if (!listContainer || !isInstalledFilterSelected(root) || !disabled.some((d) => d.transportUrl === url)) {
                el.remove();
            }
        });

        if (!listContainer || !disabled.length || !isInstalledFilterSelected(root)) return;

        // Filter by active search query if user typed in "Search addons"
        const searchInput = root.querySelector('input[placeholder*="Search" i]');
        const q = (searchInput?.value || "").trim().toLowerCase();

        const sortedDisabled = [...disabled].sort((a, b) => (a.originalIndex || 0) - (b.originalIndex || 0));

        for (const saved of sortedDisabled) {
            const hay = `${saved.manifest?.name || ""} ${saved.manifest?.description || ""} ${(saved.manifest?.types || []).join(" ")}`.toLowerCase();
            const existing = listContainer.querySelector(`[${DISABLED_CARD_ATTR}="${CSS.escape(saved.transportUrl)}"]`);
            if (q && !hay.includes(q)) {
                if (existing) existing.remove();
                continue;
            }
            if (existing) continue;

            const cardEl = buildDisabledCard(saved);
            // Insert near its original index so disabled addons stay cleanly in-place
            const nativeCards = Array.from(listContainer.children).filter((c) => !c.hasAttribute(DISABLED_CARD_ATTR));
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

/**
 * @name Popup Panels
 * @description Opens Settings, Addons, and Plugins as a sleek Cinema Floating Sheet with centered layouts, smooth depth-zoom animations, persistent zero-refresh tab switching, and a live real-time blurred background.
 * @version 2.5.4
 * @author iiMBdr
 * @default false
 * @changelog Instant clean unload when disabled in Plugins, coalesced route observer updates, and faster background scroll snapshotting.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/PopupPanels.plugin.js
 */

(function () {
    "use strict";

    // Clean up any previous instance if re-enabled in the same session
    if (typeof window.__imberioPopupPanelsCleanup === "function") {
        try { window.__imberioPopupPanelsCleanup(); } catch {}
    }

    const STYLE_ID = "imberio-route-modal-css";
    const SHELL_HOST_ID = "imberio-rm-shell-host";
    const HEADER_HOST_ID = "imberio-rm-header-host";
    const BG_ATTR = "data-imberio-rm-bg";
    const MODAL_ATTR = "data-imberio-rm-modal";

    let active = true;
    let lastNonModalHash = "#/";
    let lastNonModalHistoryIdx = null;
    let lastSettingsSubHash = "#/settings";
    let modalHistoryDepth = 0;
    let lastModalHash = "";
    let currentRouteType = null; // "settings" | "addons" | "plugins" | null
    let wasModalOpen = false;
    let downOnBackdrop = false;
    let closingModal = false;
    let finishingClose = false;
    let closeTimer = null;
    let finishFallbackTimer = null;
    let popFallbackTimer = null;
    let enterTimer = null;
    let pendingOpenCleanupTimer = null;
    let pluginsRetryTimer = null;
    let routesObserver = null;
    let savedScrollPositions = [];

    // Persisted across tab switches & reopen so Plugins/iMBerio never re-fetches or hits 3s build cooldown
    let stashedEnhanced = null; // { pageContainer, navGroup, navFooter }
    const savedTabScrolls = { settings: 0, addons: 0, plugins: 0 };
    let pendingScrollRestoreTab = null;

    function getCurrentHistoryIdx() {
        try {
            const idx = window.history && window.history.state ? window.history.state.idx : null;
            return typeof idx === "number" && Number.isFinite(idx) ? idx : null;
        } catch {
            return null;
        }
    }

    function getModalRouteType(hash) {
        const clean = (hash || "").split("?")[0].toLowerCase();
        if (clean === "#/settings/enhanced/plugins" || clean.startsWith("#/settings/enhanced/plugins/")) return "plugins";
        if (clean === "#/addons" || clean.startsWith("#/addons/")) return "addons";
        if (clean === "#/settings" || clean.startsWith("#/settings/")) return "settings";
        return null;
    }

    function hasOpenStremioInnerModal() {
        const modalContainers = document.querySelectorAll('.modals-container, [class*="modals-container"]');
        for (let i = 0; i < modalContainers.length; i++) {
            if (modalContainers[i].children.length > 0) return true;
        }
        return Boolean(
            document.querySelector(
                '[class*="modal-dialog-container"], [class*="modal-dialog-content"], [class*="bottom-sheet-"][class*="open-"], [class*="shortcuts-modal-"], [class*="gamepad-modal-"], [class*="welcome-modal-"], [role="dialog"][aria-modal="true"], .enhanced-modal-dialog'
            )
        );
    }

    function clearPluginsRetry() {
        if (pluginsRetryTimer) {
            clearInterval(pluginsRetryTimer);
            pluginsRetryTimer = null;
        }
    }

    function clearTimers() {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }
        if (popFallbackTimer) { clearTimeout(popFallbackTimer); popFallbackTimer = null; }
        if (enterTimer) { clearTimeout(enterTimer); enterTimer = null; }
        if (pendingOpenCleanupTimer) { clearTimeout(pendingOpenCleanupTimer); pendingOpenCleanupTimer = null; }
        clearPluginsRetry();
    }

    function disconnectRoutesObserver() {
        if (routesObserver) {
            try { routesObserver.disconnect(); } catch {}
            routesObserver = null;
        }
    }

    // ========================================================================
    // STASH & RESTORE LIVE #enhanced / PLUGINS UI + TAB SCROLL POSITIONS
    // ========================================================================
    function findActiveModalRoot() {
        return (
            document.querySelector(`.route-container[${MODAL_ATTR}="1"]`) ||
            document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`)
        );
    }

    function findTabScroller(routeType) {
        const root = findActiveModalRoot();
        if (!root) return null;
        if (routeType === "plugins") {
            const emb = root.querySelector("#imberio-plugins-embedded-host");
            const body = emb?.shadowRoot?.getElementById("pm-body");
            if (body) return body;
            return root.querySelector('[class*="pane-"]') || root.querySelector('[class*="sections-container"]');
        }
        if (routeType === "settings") {
            return root.querySelector('[class*="pane-"]') || root.querySelector('[class*="sections-container"]');
        }
        if (routeType === "addons") {
            return root.querySelector('[class*="addons-content"]') || root.querySelector('[class*="nav-content-container"]');
        }
        return null;
    }

    function saveTabScroll(routeType) {
        if (!routeType) return;
        const scroller = findTabScroller(routeType);
        if (scroller && typeof scroller.scrollTop === "number") {
            savedTabScrolls[routeType] = scroller.scrollTop;
        }
    }

    function restoreTabScroll(routeType) {
        if (!routeType || pendingScrollRestoreTab !== routeType) return;
        const top = savedTabScrolls[routeType];
        if (!top) {
            pendingScrollRestoreTab = null;
            return;
        }
        const scroller = findTabScroller(routeType);
        if (scroller && scroller.scrollHeight > scroller.clientHeight) {
            if (scroller.scrollTop !== top) scroller.scrollTop = top;
            pendingScrollRestoreTab = null;
        }
    }

    function stashEnhancedDom() {
        const root = findActiveModalRoot() || document;
        const pageContainer = root.querySelector(".enhanced-page-container");
        const enhanced = pageContainer?.querySelector("#enhanced");
        const embeddedHost = pageContainer?.querySelector("#imberio-plugins-embedded-host");
        if (!pageContainer || !enhanced || !embeddedHost) return false;

        const nav = root.querySelector('[class*="settings-content-"] > nav');
        const navGroup = nav?.querySelector('[data-enhanced-nav=""]') || null;
        const navFooter = nav?.querySelector('[data-enhanced-nav="footer"]') || null;

        try {
            pageContainer.remove();
            if (navGroup) navGroup.remove();
            if (navFooter) navFooter.remove();
            stashedEnhanced = { pageContainer, navGroup, navFooter };
            return true;
        } catch {
            return false;
        }
    }

    function restoreEnhancedDom() {
        const root = findActiveModalRoot();
        if (!root) return false;
        const content = root.querySelector('[class*="settings-content-"]');
        if (!content) return false;

        const pane = content.querySelector('[class*="pane-"]');
        const nav = content.querySelector(":scope > nav");

        if (stashedEnhanced) {
            if (pane && !pane.querySelector("#enhanced") && stashedEnhanced.pageContainer) {
                pane.appendChild(stashedEnhanced.pageContainer);
            }
            if (nav && !nav.querySelector("[data-enhanced-nav]") && stashedEnhanced.navGroup) {
                const groups = Array.from(nav.querySelectorAll(':scope > div[class*="group-"]'));
                const insertBefore = groups.length ? groups[groups.length - 1] : null;
                if (insertBefore && insertBefore.parentElement === nav) {
                    nav.insertBefore(stashedEnhanced.navGroup, insertBefore);
                } else {
                    nav.appendChild(stashedEnhanced.navGroup);
                }
                if (stashedEnhanced.navFooter) {
                    nav.appendChild(stashedEnhanced.navFooter);
                }
            }
        }

        const match = (location.hash || "").match(/^#\/settings\/enhanced(?:\/([a-z]+))?/i);
        const enhancedPage = root.querySelector("#enhanced") || document.getElementById("enhanced");
        const hasPluginsHost = Boolean(enhancedPage?.querySelector("#imberio-plugins-embedded-host"));

        if (match) {
            const cat = match[1] === "marketplace" ? "plugins" : (match[1] || "themes").toLowerCase();
            if (enhancedPage && (cat !== "plugins" || hasPluginsHost)) {
                content.classList.add("enhanced-open");
                enhancedPage.setAttribute("data-show", cat);
                document.documentElement.classList.remove("imberio-rm-plugins-pending");
                clearPluginsRetry();
                return true;
            }
            return false;
        }

        content.classList.remove("enhanced-open");
        if (enhancedPage) enhancedPage.setAttribute("data-show", "");
        document.documentElement.classList.remove("imberio-rm-plugins-pending");
        clearPluginsRetry();
        return true;
    }

    function ensurePluginsMounted() {
        if (getModalRouteType(location.hash) !== "plugins") {
            document.documentElement.classList.remove("imberio-rm-plugins-pending");
            clearPluginsRetry();
            return;
        }
        if (restoreEnhancedDom()) {
            return;
        }
        // Cold-start guard: while checkSettings() is building (or waiting on its 3s cooldown),
        // hide the wrong Interface pane so it never flashes under the Plugins tab, and auto-retry!
        document.documentElement.classList.add("imberio-rm-plugins-pending");
        if (pluginsRetryTimer) return;
        let attempts = 0;
        pluginsRetryTimer = setInterval(() => {
            attempts++;
            if (!active || getModalRouteType(location.hash) !== "plugins") {
                document.documentElement.classList.remove("imberio-rm-plugins-pending");
                clearPluginsRetry();
                return;
            }
            if (restoreEnhancedDom()) {
                return;
            }
            // Gently nudge preload checkSettings() once its cooldown elapses
            try { window.dispatchEvent(new Event("hashchange")); } catch {}
            if (attempts >= 18) {
                document.documentElement.classList.remove("imberio-rm-plugins-pending");
                clearPluginsRetry();
            }
        }, 220);
    }

    // ========================================================================
    // UNDERLYING LIVE BACKGROUND SNAPSHOT & SCROLL LOCK
    // ========================================================================
    function snapshotUnderlyingRoute() {
        const routes = Array.from(document.querySelectorAll(".route-container"));
        const target = routes.length ? routes[routes.length - 1] : null;
        document.querySelectorAll(`.route-container[${BG_ATTR}="1"]`).forEach((el) => {
            if (el !== target) el.removeAttribute(BG_ATTR);
        });
        savedScrollPositions = [];
        if (!target) return false;

        target.setAttribute(BG_ATTR, "1");
        const candidates = [target, ...target.querySelectorAll("div, main, section, ul")];
        for (let i = 0; i < candidates.length; i++) {
            const el = candidates[i];
            if (el.scrollTop > 0) {
                savedScrollPositions.push({ el, top: el.scrollTop });
            }
        }
        return true;
    }

    function restoreUnderlyingScroll() {
        for (let i = 0; i < savedScrollPositions.length; i++) {
            const item = savedScrollPositions[i];
            if (item.el && item.el.isConnected && item.el.scrollTop !== item.top) {
                item.el.scrollTop = item.top;
            }
        }
    }

    function markActiveModalRoute() {
        const routes = Array.from(document.querySelectorAll(".route-container"));
        const activeRoute = routes.length ? routes[routes.length - 1] : null;
        document.querySelectorAll(`.route-container[${MODAL_ATTR}="1"]`).forEach((el) => {
            if (el !== activeRoute) el.removeAttribute(MODAL_ATTR);
        });
        if (activeRoute && activeRoute.getAttribute(BG_ATTR) !== "1") {
            activeRoute.setAttribute(MODAL_ATTR, "1");
            return activeRoute;
        }
        return null;
    }

    function ensureUnderlyingBgMarked() {
        const routes = Array.from(document.querySelectorAll(".route-container"));
        const activeRoute = routes.length ? routes[routes.length - 1] : null;
        let bg = document.querySelector(`.route-container[${BG_ATTR}="1"]`);
        if (bg && bg.isConnected) {
            if (routes.length <= 1 || bg !== activeRoute) {
                return true;
            }
            bg.removeAttribute(BG_ATTR);
        }
        if (routes.length >= 2) {
            const prev = routes[routes.length - 2];
            if (prev && prev !== activeRoute) {
                prev.setAttribute(BG_ATTR, "1");
                return true;
            }
        }
        return false;
    }

    function closeOpenStremioPortals() {
        document.querySelectorAll('[class*="portal-layer-"]').forEach((portal) => {
            try {
                portal.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
                portal.click();
            } catch {}
        });
    }

    // ========================================================================
    // PERSISTENT SHELL FRAME + PERSISTENT GLIDING SWITCHER PILL (ZERO RELOAD!)
    // ========================================================================
    function ensurePersistentShell() {
        if (!active || finishingClose) return;
        let shell = document.getElementById(SHELL_HOST_ID);
        if (!shell) {
            shell = document.createElement("div");
            shell.id = SHELL_HOST_ID;
            shell.innerHTML = `<div class="imberio-rm-shell-card" aria-hidden="true"></div>`;
            document.body.appendChild(shell);
        }
    }

    function removePersistentShell() {
        document.getElementById(SHELL_HOST_ID)?.remove();
        document.getElementById(HEADER_HOST_ID)?.remove();
    }

    function positionHeaderMorphPill(shadow, routeType, animate = true) {
        if (!shadow) return;
        const switcher = shadow.querySelector(".switcher");
        const pill = shadow.querySelector(".sw-morph");
        const activeBtn = shadow.querySelector(`.sw-btn[data-type="${routeType}"]`);
        if (!switcher || !pill || !activeBtn) return;

        const swRect = switcher.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        if (!swRect.width || !btnRect.width) return;

        const x = Math.round(btnRect.left - swRect.left);
        const w = Math.round(btnRect.width);
        const h = Math.round(btnRect.height);

        if (!animate) pill.style.transition = "none";
        pill.style.opacity = "1";
        pill.style.transform = `translate3d(${x}px, 0, 0)`;
        pill.style.width = `${w}px`;
        pill.style.height = `${h}px`;
        if (!animate) {
            void pill.offsetWidth;
            pill.style.transition = "";
        }
    }

    function switchModalTab(targetType) {
        if (!active || finishingClose) return;
        const curType = getModalRouteType(location.hash);
        if (targetType === curType) return;

        saveTabScroll(curType);
        // Detach & preserve #enhanced + live #imberio-plugins-embedded-host before leaving /settings for /addons!
        if ((curType === "settings" || curType === "plugins") && targetType === "addons") {
            stashEnhancedDom();
        }

        let targetHash = "#/settings";
        if (targetType === "addons") {
            targetHash = "#/addons";
        } else if (targetType === "plugins") {
            targetHash = "#/settings/enhanced/plugins";
        } else {
            const sub = lastSettingsSubHash && getModalRouteType(lastSettingsSubHash) === "settings"
                ? lastSettingsSubHash
                : "#/settings";
            targetHash = sub;
        }

        // Optimistically glide the switcher pill on frame 0 for instantaneous visual response
        ensureModalHeader(targetType);
        if (location.hash !== targetHash) {
            location.hash = targetHash;
        }
    }

    function ensureModalHeader(routeType) {
        if (!active || finishingClose) return;
        let host = document.getElementById(HEADER_HOST_ID);
        const isNew = !host;

        if (!host) {
            host = document.createElement("div");
            host.id = HEADER_HOST_ID;
            document.body.appendChild(host);
        }

        const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

        if (isNew || !shadow.querySelector(".switcher")) {
            shadow.innerHTML = `
                <style>
                    :host {
                        all: initial;
                        display: block;
                        width: 100%;
                        height: 56px;
                        font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                    }
                    *, *::before, *::after { box-sizing: border-box; }
                    .hd {
                        height: 56px;
                        padding: 0 20px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        background: transparent;
                        pointer-events: none;
                    }
                    .switcher {
                        position: relative;
                        pointer-events: auto;
                        display: inline-flex;
                        align-items: center;
                        gap: 4px;
                        padding: 4px;
                        border-radius: 13px;
                        background: rgba(255, 255, 255, 0.055);
                        border: 1px solid rgba(255, 255, 255, 0.09);
                        backdrop-filter: blur(12px);
                        -webkit-backdrop-filter: blur(12px);
                    }
                    .sw-morph {
                        position: absolute;
                        top: 4px;
                        left: 0;
                        z-index: 0;
                        border-radius: 9px;
                        background: #7b5bf5;
                        box-shadow: 0 4px 14px rgba(123, 91, 245, 0.42);
                        pointer-events: none;
                        opacity: 0;
                        transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1);
                    }
                    .sw-btn {
                        position: relative;
                        z-index: 1;
                        border: 0;
                        border-radius: 9px;
                        padding: 6px 16px;
                        background: transparent;
                        color: rgba(255, 255, 255, 0.62);
                        font-size: 12.5px;
                        font-weight: 600;
                        font-family: inherit;
                        cursor: pointer;
                        transition: color 160ms ease, background 160ms ease;
                        outline: none;
                    }
                    .sw-btn:hover:not(.active) {
                        color: #ffffff;
                        background: rgba(255, 255, 255, 0.07);
                    }
                    .sw-btn.active {
                        color: #ffffff;
                    }
                </style>
                <div class="hd">
                    <div class="switcher">
                        <div class="sw-morph" aria-hidden="true"></div>
                        <button type="button" class="sw-btn" data-type="settings">Settings</button>
                        <button type="button" class="sw-btn" data-type="addons">Addons</button>
                        <button type="button" class="sw-btn" data-type="plugins">Plugins</button>
                    </div>
                </div>
            `;

            shadow.querySelectorAll(".sw-btn").forEach((btn) => {
                btn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const targetType = btn.getAttribute("data-type");
                    if (targetType) switchModalTab(targetType);
                });
            });
        }

        const prevType = host.dataset.routeType || "";
        host.dataset.routeType = routeType;
        shadow.querySelectorAll(".sw-btn").forEach((btn) => {
            btn.classList.toggle("active", btn.getAttribute("data-type") === routeType);
        });
        requestAnimationFrame(() => positionHeaderMorphPill(shadow, routeType, !isNew && prevType !== ""));
    }

    // ========================================================================
    // STYLES
    // ========================================================================
    function injectStyles() {
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement("style");
            style.id = STYLE_ID;
            document.head.appendChild(style);
        }
        style.textContent = `
            /* Hide Addons & Settings from left vertical sidebar */
            [class*="vertical-nav-bar"] a[href="#/addons"],
            [class*="vertical-nav-bar"] a[href^="#/addons/"],
            [class*="vertical-nav-bar"] a[href="#/settings"],
            [class*="vertical-nav-bar"] a[href^="#/settings/"] {
                display: none !important;
            }

            /* Lift Stremio's #app and .routes-container out of z-index:0 stacking contexts while the popup
               is open so .route-container (z-index:40) paints cleanly ABOVE #imberio-rm-shell-host (z-index:38)
               and BELOW #imberio-rm-header-host (z-index:45) without inserting foreign nodes into React! */
            html.imberio-route-modal-active body #app,
            html.imberio-route-modal-active .routes-container,
            html.imberio-rm-finishing body #app,
            html.imberio-rm-finishing .routes-container {
                z-index: auto !important;
            }

            /* Keep snapshotted underlying route continuously display:block so Chromium NEVER
               hides it (which would reset scrollTop and restart .animation-fade-in rows!). */
            .routes-container .route-container[${BG_ATTR}="1"] {
                display: block !important;
                visibility: visible !important;
                opacity: 1 !important;
            }

            /* Suppress Stremio Web 5.1 View Transition crossfade while modal is active/closing. */
            html.imberio-route-modal-active::view-transition-group(*),
            html.imberio-route-modal-active::view-transition-old(*),
            html.imberio-route-modal-active::view-transition-new(*),
            html.imberio-rm-finishing::view-transition-group(*),
            html.imberio-rm-finishing::view-transition-old(*),
            html.imberio-rm-finishing::view-transition-new(*) {
                animation: none !important;
                animation-duration: 0s !important;
            }

            @keyframes imberioRmBackdropIn {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes imberioRmSheetIn {
                from { opacity: 0; transform: translateY(22px) scale(0.968); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) #stremiosync-root {
                display: none !important;
            }

            /* ================================================================
               LIVE REAL-TIME UNDERLYING BACKGROUND (Depth Zoom + Blur)
               ================================================================ */
            html.imberio-route-modal-active.imberio-rm-live-bg .route-container[${BG_ATTR}="1"] {
                display: block !important;
                visibility: visible !important;
                opacity: 1 !important;
                pointer-events: none !important;
                z-index: 1 !important;
                overflow: hidden !important;
                transform: scale(0.97) !important;
                filter: blur(14px) brightness(0.52) saturate(1.12) !important;
                transform-origin: center center !important;
                will-change: transform, filter !important;
                transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), filter 280ms cubic-bezier(0.22, 1, 0.36, 1) !important;
            }

            html.imberio-route-modal-active.imberio-rm-live-bg.imberio-route-modal-closing .route-container[${BG_ATTR}="1"] {
                transform: scale(1) !important;
                filter: blur(0px) brightness(1) saturate(1) !important;
                transition: transform 195ms cubic-bezier(0.22, 1, 0.36, 1), filter 195ms cubic-bezier(0.22, 1, 0.36, 1) !important;
            }

            /* Seamless zero-frame handoff while React unmounts the closing modal route */
            html.imberio-rm-finishing .route-container[${BG_ATTR}="1"] {
                display: block !important;
                visibility: visible !important;
                opacity: 1 !important;
                pointer-events: auto !important;
                z-index: 1 !important;
                overflow: visible !important;
                transform: none !important;
                filter: none !important;
                will-change: auto !important;
                transition: none !important;
            }
            html.imberio-rm-finishing .route-container[${MODAL_ATTR}="1"],
            html.imberio-rm-finishing .route-container:last-child:not([${BG_ATTR}="1"]),
            html.imberio-rm-finishing #${SHELL_HOST_ID},
            html.imberio-rm-finishing #${HEADER_HOST_ID} {
                display: none !important;
                opacity: 0 !important;
                visibility: hidden !important;
                pointer-events: none !important;
                transition: none !important;
                animation: none !important;
            }

            /* ================================================================
               PERSISTENT 16:9 GLASS SHEET SHELL & HEADER (NEVER UNMOUNTS ON TAB SWITCH!)
               ================================================================ */
            #${SHELL_HOST_ID} {
                position: fixed !important;
                inset: 0 !important;
                z-index: 38 !important;
                background: rgba(6, 5, 14, 0.46) !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 28px !important;
                pointer-events: auto !important;
                transition: opacity 185ms ease, background-color 185ms ease !important;
            }
            html.imberio-route-modal-active.imberio-rm-entering #${SHELL_HOST_ID} {
                animation: imberioRmBackdropIn 220ms cubic-bezier(0.22, 1, 0.36, 1);
            }
            html.imberio-route-modal-active.imberio-route-modal-closing #${SHELL_HOST_ID} {
                opacity: 0 !important;
                background: rgba(6, 5, 14, 0) !important;
                pointer-events: none !important;
            }

            /* Fallback static blurred snapshot ONLY when no live underlying route exists */
            html.imberio-route-modal-active:not(.imberio-rm-live-bg):not(.imberio-rm-finishing) #${SHELL_HOST_ID}::before {
                content: "" !important;
                position: fixed !important;
                inset: -24px !important;
                z-index: -1 !important;
                background-image: var(--imberio-rm-backdrop-img, none) !important;
                background-size: cover !important;
                background-position: center !important;
                filter: blur(16px) saturate(1.08) brightness(0.42) !important;
                transform: scale(1.04) !important;
                pointer-events: none !important;
            }

            #${SHELL_HOST_ID} .imberio-rm-shell-card {
                width: min(1480px, 88vw, calc(84vh * 16 / 9)) !important;
                height: auto !important;
                aspect-ratio: 16 / 9 !important;
                max-width: 90vw !important;
                max-height: 84vh !important;
                border-radius: 24px !important;
                background:
                    radial-gradient(620px 210px at 50% 0%, rgba(123, 91, 245, 0.22), transparent 72%),
                    #110f21 !important;
                border: 1px solid rgba(167, 139, 250, 0.2) !important;
                box-shadow:
                    0 36px 96px rgba(0, 0, 0, 0.78),
                    0 0 0 1px rgba(255, 255, 255, 0.05) inset !important;
                pointer-events: auto !important;
                transition: transform 185ms cubic-bezier(0.4, 0, 1, 1), opacity 165ms ease !important;
            }
            html.imberio-route-modal-active.imberio-rm-entering #${SHELL_HOST_ID} .imberio-rm-shell-card {
                animation: imberioRmSheetIn 280ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            html.imberio-route-modal-active.imberio-route-modal-closing #${SHELL_HOST_ID} .imberio-rm-shell-card {
                opacity: 0 !important;
                transform: translateY(18px) scale(0.968) !important;
            }

            /* Persistent Top Switcher Pill anchored cleanly to the exact top edge of the 16:9 sheet */
            #${HEADER_HOST_ID} {
                position: fixed !important;
                left: 50% !important;
                top: calc(50vh - (min(1480px, 88vw, calc(84vh * 16 / 9)) * 9 / 16) / 2) !important;
                transform: translateX(-50%) !important;
                width: min(1480px, 88vw, calc(84vh * 16 / 9)) !important;
                max-width: 90vw !important;
                height: 56px !important;
                z-index: 45 !important;
                pointer-events: none !important;
                transition: opacity 165ms ease, transform 185ms cubic-bezier(0.4, 0, 1, 1) !important;
            }
            html.imberio-route-modal-active.imberio-rm-entering #${HEADER_HOST_ID} {
                animation: imberioRmBackdropIn 240ms ease;
            }
            html.imberio-route-modal-active.imberio-route-modal-closing #${HEADER_HOST_ID} {
                opacity: 0 !important;
                transform: translateX(-50%) translateY(18px) scale(0.968) !important;
                pointer-events: none !important;
            }

            /* ================================================================
               ACTIVE ROUTE LAYER INSIDE THE PERSISTENT 16:9 SHEET
               ================================================================ */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) {
                position: fixed !important;
                inset: 0 !important;
                z-index: 40 !important;
                background: transparent !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 28px !important;
                overflow: hidden !important;
                pointer-events: none !important;
                transition: opacity 165ms ease !important;
            }

            /* Automatically lift route stacking context above persistent header whenever ANY Stremio inner modal/overlay/dialog opens */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]):has(
                .modals-container:not(:empty),
                [class*="modals-container"]:not(:empty),
                [class*="modal-dialog-container"],
                [class*="bottom-sheet-"][class*="open-"],
                [class*="shortcuts-modal-"],
                [class*="gamepad-modal-"],
                [class*="welcome-modal-"],
                [role="dialog"][aria-modal="true"]
            ) {
                z-index: 95 !important;
            }

            /* Lift body/#app-portaled Stremio modals (Shortcuts, Streaming Server URL, Gamepad, Bottom Sheet, etc.) above the popup header */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) body > [class*="shortcuts-modal-"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) body > [class*="gamepad-modal-"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) body > [class*="welcome-modal-"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) body > [class*="modal-container"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) body > [class*="bottom-sheet-"][class*="open-"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) #app > [class*="router-"] > .modals-container:not(:empty) {
                z-index: 95 !important;
            }

            /* Tuck the Settings/Addons/Plugins switcher pill cleanly behind any open inner modal backdrop so it never floats on top */
            html.imberio-route-modal-active:not(.imberio-rm-finishing):has(
                .modals-container:not(:empty),
                [class*="modals-container"]:not(:empty),
                [class*="modal-dialog-container"],
                [class*="bottom-sheet-"][class*="open-"],
                [class*="shortcuts-modal-"],
                [class*="gamepad-modal-"],
                [class*="welcome-modal-"],
                [role="dialog"][aria-modal="true"],
                .enhanced-modal-dialog
            ) #${HEADER_HOST_ID} {
                z-index: 39 !important;
                pointer-events: none !important;
            }

            html.imberio-route-modal-active.imberio-route-modal-closing .route-container:last-child:not([${BG_ATTR}="1"]) {
                opacity: 0 !important;
                pointer-events: none !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                position: relative !important;
                flex: 0 0 auto !important;
                width: min(1480px, 88vw, calc(84vh * 16 / 9)) !important;
                height: auto !important;
                aspect-ratio: 16 / 9 !important;
                max-width: 90vw !important;
                max-height: 84vh !important;
                border-radius: 24px !important;
                background: transparent !important;
                border: 0 !important;
                box-shadow: none !important;
                overflow: hidden !important;
                pointer-events: auto !important;
                transition: transform 185ms cubic-bezier(0.4, 0, 1, 1), opacity 165ms ease !important;
            }

            html.imberio-route-modal-active.imberio-rm-entering:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                animation: imberioRmSheetIn 280ms cubic-bezier(0.16, 1, 0.3, 1);
            }

            html.imberio-route-modal-active.imberio-route-modal-closing .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                opacity: 0 !important;
                transform: translateY(18px) scale(0.968) !important;
            }

            /* Eliminate Stremio's slow 350ms opacity-0 reload fade on cards INSIDE the popup sheet only */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) .animation-fade-in {
                animation-duration: 0.01ms !important;
            }

            /* Cold-start guard: never flash Stremio's Interface pane while Plugins tab is mounting #enhanced */
            html.imberio-route-modal-active.imberio-rm-plugins-pending .route-container:last-child:not([${BG_ATTR}="1"]) [class*="settings-content-"] [class*="pane-"] > :not(.enhanced-page-container) {
                opacity: 0 !important;
                pointer-events: none !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > :not(.route-content) {
                position: fixed !important;
                inset: 0 !important;
                z-index: 60 !important;
                pointer-events: none !important;
                background: transparent !important;
                border: 0 !important;
                box-shadow: none !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > :not(.route-content) > *:not([data-focus-guard]) {
                pointer-events: auto !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content > div:not([class*="modal"]) {
                width: 100% !important;
                height: 100% !important;
                position: relative !important;
            }

            /* Keep Stremio's inner modals (Spotlight catalogs, Add Addon, external stremio:// addon install dialog, etc.) compact, minimal & centered */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modals-container"] {
                position: fixed !important;
                inset: 0 !important;
                z-index: 90 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 28px !important;
                pointer-events: none !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modals-container"] > *:not([data-focus-guard]) {
                position: fixed !important;
                inset: 0 !important;
                z-index: 91 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 28px !important;
                background: rgba(6, 5, 14, 0.56) !important;
                backdrop-filter: blur(8px) !important;
                -webkit-backdrop-filter: blur(8px) !important;
                pointer-events: auto !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modals-container"] > [class*="overlay-"] > [class*="backdrop-"] {
                background: transparent !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modals-container"] > [class*="overlay-"] > [class*="panel-"] {
                border-radius: 20px !important;
                max-width: min(640px, 86vw) !important;
                max-height: min(680px, 78vh) !important;
                padding: 0 0 12px !important;
                border: 1px solid rgba(167, 139, 250, 0.22) !important;
                box-shadow: 0 28px 72px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 255, 255, 0.04) inset !important;
                overflow: hidden !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modal-dialog-container"] {
                position: relative !important;
                inset: auto !important;
                top: auto !important;
                left: auto !important;
                right: auto !important;
                bottom: auto !important;
                width: min(540px, 84vw) !important;
                max-width: 540px !important;
                height: auto !important;
                max-height: min(600px, 74vh) !important;
                margin: auto !important;
                border-radius: 20px !important;
                background:
                    radial-gradient(360px 140px at 50% 0%, rgba(123, 91, 245, 0.16), transparent 72%),
                    #141226 !important;
                border: 1px solid rgba(167, 139, 250, 0.22) !important;
                box-shadow: 0 28px 72px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 255, 255, 0.04) inset !important;
                overflow: hidden !important;
                pointer-events: auto !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modal-dialog-content"] {
                max-height: min(460px, 56vh) !important;
                overflow-y: auto !important;
                overflow-wrap: anywhere !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="vertical-nav-bar"],
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="horizontal-nav-bar-container"] {
                display: none !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="nav-content-container"] {
                position: absolute !important;
                top: 56px !important;
                left: 0 !important;
                right: 0 !important;
                bottom: 0 !important;
                width: 100% !important;
                height: calc(100% - 56px) !important;
                margin: 0 !important;
            }

            /* Hide scrollbars cleanly everywhere inside the popup (scrolling still works smoothly) */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content,
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content * {
                scrollbar-width: none !important;
            }
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content::-webkit-scrollbar,
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content *::-webkit-scrollbar {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
            }

            /* ================================================================
               CENTERED INNER LAYOUT FOR SETTINGS, ADDONS & PLUGINS
               ================================================================ */
            html.imberio-route-modal-active[data-imberio-route-modal="settings"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="sections-container"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="sections-container"] {
                padding-left: 36px !important;
                padding-right: 36px !important;
                align-items: center !important;
            }

            html.imberio-route-modal-active[data-imberio-route-modal="settings"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="sections-container"] > * {
                width: 100% !important;
                max-width: 720px !important;
                margin-left: auto !important;
                margin-right: auto !important;
            }

            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="sections-container"] > * {
                width: 100% !important;
                max-width: 1180px !important;
                margin-left: auto !important;
                margin-right: auto !important;
            }

            /* In Plugins tab, hide the Settings left sidebar (<nav>) & redundant headings so Plugins fills the full centered 16:9 sheet cleanly */
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="settings-content-"] > nav,
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="side-menu-container"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content .enhanced-back-link,
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced > .enhanced-head,
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced [data-category="plugins"] > .enhanced-category-heading,
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced > [class*="section-label"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced > [class*="heading"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content .enhanced-page-container > [class*="section-label"] {
                display: none !important;
            }

            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="settings-content-"] [class*="pane-"] {
                width: 100% !important;
                max-width: 100% !important;
                padding: 0.75rem 2.25rem 2rem !important;
            }

            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content .enhanced-page-container,
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced {
                width: 100% !important;
                max-width: 1280px !important;
                margin-left: auto !important;
                margin-right: auto !important;
                padding: 0.35rem 0 1rem !important;
            }

            html.imberio-route-modal-active[data-imberio-route-modal="addons"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="addons-content"],
            html.imberio-route-modal-active[data-imberio-route-modal="addons"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="installed-addons"],
            html.imberio-route-modal-active[data-imberio-route-modal="addons"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="remote-addons"] {
                max-width: 1120px !important;
                margin-left: auto !important;
                margin-right: auto !important;
            }
        `;
    }

    // ========================================================================
    // CLOSE LIFECYCLE (ZERO-FLASH SEAMLESS HANDOFF)
    // ========================================================================
    function finalizeModalClose() {
        disconnectRoutesObserver();
        clearPluginsRetry();
        if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }
        if (popFallbackTimer) { clearTimeout(popFallbackTimer); popFallbackTimer = null; }
        wasModalOpen = false;
        closingModal = false;
        finishingClose = false;
        currentRouteType = null;
        modalHistoryDepth = 0;
        lastModalHash = "";

        if (!getModalRouteType(location.hash)) {
            if (location.hash) lastNonModalHash = location.hash;
            const idx = getCurrentHistoryIdx();
            if (idx !== null) lastNonModalHistoryIdx = idx;
        }

        removePersistentShell();
        document.documentElement.classList.remove(
            "imberio-route-modal-active",
            "imberio-route-modal-closing",
            "imberio-rm-entering",
            "imberio-rm-live-bg",
            "imberio-rm-finishing",
            "imberio-rm-plugins-pending"
        );
        delete document.documentElement.dataset.imberioRouteModal;
        document.documentElement.style.removeProperty("--imberio-rm-backdrop-img");
        document.querySelectorAll(`.route-container[${BG_ATTR}="1"]`).forEach((el) => el.removeAttribute(BG_ATTR));
        document.querySelectorAll(`.route-container[${MODAL_ATTR}="1"]`).forEach((el) => el.removeAttribute(MODAL_ATTR));

        restoreUnderlyingScroll();
        requestAnimationFrame(restoreUnderlyingScroll);
    }

    function waitForModalUnmountThenFinalize(outgoingModalEl) {
        disconnectRoutesObserver();
        if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }

        const isGone = () => {
            if (getModalRouteType(location.hash)) return false;
            if (outgoingModalEl) return !outgoingModalEl.isConnected;
            const bg = document.querySelector(`.route-container[${BG_ATTR}="1"]`);
            const routes = document.querySelectorAll(".route-container");
            const last = routes.length ? routes[routes.length - 1] : null;
            return !bg || bg === last;
        };

        if (isGone()) {
            finalizeModalClose();
            return;
        }

        const routesRoot = document.querySelector(".routes-container") || document.body;
        if (routesRoot) {
            routesObserver = new MutationObserver(() => {
                if (!active) return;
                if (getModalRouteType(location.hash)) {
                    disconnectRoutesObserver();
                    return;
                }
                if (isGone()) {
                    finalizeModalClose();
                }
            });
            routesObserver.observe(routesRoot, { childList: true });
        }

        finishFallbackTimer = setTimeout(() => {
            finishFallbackTimer = null;
            if (!active || getModalRouteType(location.hash)) return;
            finalizeModalClose();
        }, 220);
    }

    function closeRouteModal() {
        const curType = getModalRouteType(location.hash);
        if (!curType || closingModal) return;
        closingModal = true;
        saveTabScroll(curType);
        const outgoingModalEl = markActiveModalRoute() || document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
        document.documentElement.classList.add("imberio-route-modal-closing");

        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            closeTimer = null;
            if (!active || !getModalRouteType(location.hash)) {
                finalizeModalClose();
                return;
            }

            // Preserve #enhanced + live Plugins Shadow DOM before React unmounts Settings!
            if (curType === "settings" || curType === "plugins") {
                stashEnhancedDom();
            }

            finishingClose = true;
            document.documentElement.classList.add("imberio-rm-finishing");

            const target = getModalRouteType(lastNonModalHash) ? "#/" : lastNonModalHash || "#/";
            const curIdx = getCurrentHistoryIdx();
            let stepsBack = 0;
            if (lastNonModalHistoryIdx !== null && curIdx !== null && curIdx > lastNonModalHistoryIdx) {
                stepsBack = curIdx - lastNonModalHistoryIdx;
            } else if (modalHistoryDepth > 0) {
                stepsBack = modalHistoryDepth;
            }

            waitForModalUnmountThenFinalize(outgoingModalEl);

            if (stepsBack > 0 && stepsBack <= 40) {
                try {
                    window.history.go(-stepsBack);
                } catch {
                    location.hash = target;
                }
                if (popFallbackTimer) clearTimeout(popFallbackTimer);
                popFallbackTimer = setTimeout(() => {
                    popFallbackTimer = null;
                    if (active && finishingClose && getModalRouteType(location.hash)) {
                        location.hash = target;
                    }
                }, 140);
            } else {
                location.hash = target;
            }
        }, 195);
    }

    function syncLiveBgClass() {
        const live = ensureUnderlyingBgMarked();
        document.documentElement.classList.toggle("imberio-rm-live-bg", live);
        if (live) restoreUnderlyingScroll();
    }

    function syncState() {
        if (!active) return;
        injectStyles();
        const routeType = getModalRouteType(location.hash);
        if (routeType) {
            if (finishingClose) {
                return;
            }
            if (pendingOpenCleanupTimer) {
                clearTimeout(pendingOpenCleanupTimer);
                pendingOpenCleanupTimer = null;
            }

            if (routeType === "settings") {
                lastSettingsSubHash = location.hash || "#/settings";
            }

            const isFreshOpen = !wasModalOpen;
            if (isFreshOpen) {
                modalHistoryDepth = 1;
                lastModalHash = location.hash;
                closeOpenStremioPortals();
            } else if (location.hash !== lastModalHash) {
                modalHistoryDepth = Math.min(40, modalHistoryDepth + 1);
                lastModalHash = location.hash;
            }

            currentRouteType = routeType;
            pendingScrollRestoreTab = savedTabScrolls[routeType] > 0 ? routeType : null;
            wasModalOpen = true;
            closingModal = false;
            disconnectRoutesObserver();
            if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
            if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }
            document.documentElement.classList.remove("imberio-route-modal-closing", "imberio-rm-finishing");
            document.documentElement.classList.add("imberio-route-modal-active");
            document.documentElement.dataset.imberioRouteModal = routeType;

            if (isFreshOpen) {
                document.documentElement.classList.add("imberio-rm-entering");
                if (enterTimer) clearTimeout(enterTimer);
                enterTimer = setTimeout(() => {
                    enterTimer = null;
                    document.documentElement.classList.remove("imberio-rm-entering");
                }, 310);
            } else {
                document.documentElement.classList.remove("imberio-rm-entering");
            }

            ensurePersistentShell();
            syncLiveBgClass();
            markActiveModalRoute();
            ensureModalHeader(routeType);

            if (routeType === "settings" || routeType === "plugins") {
                restoreEnhancedDom();
                if (routeType === "plugins") ensurePluginsMounted();
            } else {
                document.documentElement.classList.remove("imberio-rm-plugins-pending");
                clearPluginsRetry();
            }

            // Watch .routes-container so the exact microtask React mounts or swaps Settings/Addons,
            // we tag MODAL_ATTR, restore stashed #enhanced/Plugins immediately, and restore scroll once!
            const routesRoot = document.querySelector(".routes-container");
            if (routesRoot) {
                let routesSyncQueued = false;
                const runRoutesSync = () => {
                    routesSyncQueued = false;
                    if (!active || finishingClose) return;
                    const cur = getModalRouteType(location.hash);
                    if (!cur) return;
                    syncLiveBgClass();
                    markActiveModalRoute();
                    if (cur === "settings" || cur === "plugins") {
                        const root = findActiveModalRoot();
                        const content = root?.querySelector('[class*="settings-content-"]');
                        const needsRestore =
                            Boolean(content) &&
                            (!content.querySelector("#enhanced") ||
                                !content.querySelector("[data-enhanced-nav]") ||
                                (cur === "plugins" && !content.classList.contains("enhanced-open")));
                        if (needsRestore) {
                            restoreEnhancedDom();
                            if (cur === "plugins") ensurePluginsMounted();
                        }
                    }
                    if (pendingScrollRestoreTab === cur) {
                        restoreTabScroll(cur);
                    }
                };
                routesObserver = new MutationObserver(() => {
                    if (!active || finishingClose || routesSyncQueued) return;
                    routesSyncQueued = true;
                    Promise.resolve().then(runRoutesSync);
                });
                routesObserver.observe(routesRoot, { childList: true, subtree: true });
            }

            requestAnimationFrame(() => {
                if (!active || finishingClose) return;
                markActiveModalRoute();
                if (routeType === "settings" || routeType === "plugins") {
                    restoreEnhancedDom();
                    if (routeType === "plugins") ensurePluginsMounted();
                }
                restoreUnderlyingScroll();
                restoreTabScroll(routeType);
            });
            setTimeout(() => {
                if (!active || finishingClose) return;
                const cur = getModalRouteType(location.hash);
                if (cur) {
                    syncLiveBgClass();
                    markActiveModalRoute();
                    if (cur === "settings" || cur === "plugins") restoreEnhancedDom();
                    restoreTabScroll(cur);
                    pendingScrollRestoreTab = null;
                }
            }, 140);
        } else {
            // Leaving modal -> non-modal route
            clearPluginsRetry();
            if (wasModalOpen || finishingClose || document.documentElement.classList.contains("imberio-route-modal-active")) {
                const outgoing =
                    document.querySelector(`.route-container[${MODAL_ATTR}="1"]`) ||
                    document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
                if (currentRouteType === "settings" || currentRouteType === "plugins") {
                    saveTabScroll(currentRouteType);
                    stashEnhancedDom();
                }
                finishingClose = true;
                document.documentElement.classList.add("imberio-rm-finishing");
                waitForModalUnmountThenFinalize(outgoing);
            } else {
                if (location.hash) lastNonModalHash = location.hash;
                const idx = getCurrentHistoryIdx();
                if (idx !== null) lastNonModalHistoryIdx = idx;
            }
        }
    }

    function onMouseDown(e) {
        if (!active || finishingClose || !document.documentElement.classList.contains("imberio-route-modal-active")) {
            downOnBackdrop = false;
            return;
        }
        const shell = document.getElementById(SHELL_HOST_ID);
        downOnBackdrop = Boolean(shell && e.target === shell);
    }

    function onClick(e) {
        if (!active) return;
        // Snapshot the underlying route right before opening the popup without blocking Stremio's native <a href>
        if (!getModalRouteType(location.hash)) {
            const targetEl = e.target;
            const link = targetEl && targetEl.closest ? targetEl.closest('a[href="#/addons"], a[href^="#/addons/"], a[href="#/settings"], a[href^="#/settings/"]') : null;
            const href = link ? link.getAttribute("href") || "" : "";
            if (link && href && getModalRouteType(href)) {
                if (location.hash) lastNonModalHash = location.hash;
                const idx = getCurrentHistoryIdx();
                if (idx !== null) lastNonModalHistoryIdx = idx;
                snapshotUnderlyingRoute();
                if (link.id === "imberio-menu-plugins") {
                    closeOpenStremioPortals();
                }
                if (pendingOpenCleanupTimer) clearTimeout(pendingOpenCleanupTimer);
                pendingOpenCleanupTimer = setTimeout(() => {
                    pendingOpenCleanupTimer = null;
                    if (active && !getModalRouteType(location.hash) && !wasModalOpen) {
                        document.querySelectorAll(`.route-container[${BG_ATTR}="1"]`).forEach((el) => el.removeAttribute(BG_ATTR));
                    }
                }, 450);
                return;
            }
        }

        if (finishingClose || !document.documentElement.classList.contains("imberio-route-modal-active")) return;
        if (hasOpenStremioInnerModal()) return;
        const shell = document.getElementById(SHELL_HOST_ID);
        if (downOnBackdrop && shell && e.target === shell) {
            e.preventDefault();
            e.stopPropagation();
            closeRouteModal();
        }
        downOnBackdrop = false;
    }

    function onKeyDown(e) {
        if (!active || finishingClose || e.key !== "Escape") return;
        if (!document.documentElement.classList.contains("imberio-route-modal-active")) return;
        if (hasOpenStremioInnerModal()) return;
        const el = document.activeElement;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
        e.preventDefault();
        e.stopPropagation();
        closeRouteModal();
    }

    function onResize() {
        if (!active || !wasModalOpen) return;
        const host = document.getElementById(HEADER_HOST_ID);
        if (host?.shadowRoot && host.dataset.routeType) {
            positionHeaderMorphPill(host.shadowRoot, host.dataset.routeType, false);
        }
    }

    function onPrepareModalSwitch() {
        if (!active) return;
        if (!getModalRouteType(location.hash)) {
            if (location.hash) lastNonModalHash = location.hash;
            const idx = getCurrentHistoryIdx();
            if (idx !== null) lastNonModalHistoryIdx = idx;
        }
        snapshotUnderlyingRoute();
        wasModalOpen = true;
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === "PopupPanels.plugin.js" && e.detail.loaded === false) {
            if (typeof window.__imberioPopupPanelsCleanup === "function") {
                window.__imberioPopupPanelsCleanup();
            }
        }
    }

    window.__imberioPopupPanelsEnabled = true;
    window.__imberioPopupPanelsCleanup = function () {
        active = false;
        wasModalOpen = false;
        closingModal = false;
        finishingClose = false;
        currentRouteType = null;
        modalHistoryDepth = 0;
        lastModalHash = "";
        stashedEnhanced = null;
        clearTimers();
        disconnectRoutesObserver();
        window.__imberioPopupPanelsEnabled = false;
        window.removeEventListener("hashchange", syncState);
        window.removeEventListener("popstate", syncState);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("mousedown", onMouseDown, true);
        window.removeEventListener("click", onClick, true);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("imberio:prepare-modal-switch", onPrepareModalSwitch);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        removePersistentShell();
        document.getElementById(STYLE_ID)?.remove();
        document.documentElement.classList.remove(
            "imberio-route-modal-active",
            "imberio-route-modal-closing",
            "imberio-rm-entering",
            "imberio-rm-live-bg",
            "imberio-rm-finishing",
            "imberio-rm-plugins-pending"
        );
        delete document.documentElement.dataset.imberioRouteModal;
        document.documentElement.style.removeProperty("--imberio-rm-backdrop-img");
        document.querySelectorAll(`.route-container[${BG_ATTR}="1"]`).forEach((el) => el.removeAttribute(BG_ATTR));
        document.querySelectorAll(`.route-container[${MODAL_ATTR}="1"]`).forEach((el) => el.removeAttribute(MODAL_ATTR));
    };

    if (!getModalRouteType(location.hash)) {
        if (location.hash) lastNonModalHash = location.hash;
        const idx = getCurrentHistoryIdx();
        if (idx !== null) lastNonModalHistoryIdx = idx;
    }
    syncState();

    window.addEventListener("hashchange", syncState);
    window.addEventListener("popstate", syncState);
    window.addEventListener("resize", onResize);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("imberio:prepare-modal-switch", onPrepareModalSwitch);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);
    window.dispatchEvent(new Event("imberio:popup-panels-changed"));
})();

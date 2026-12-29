/**
 * @name Popup Panels
 * @description Opens Settings, Addons, and Plugins as a sleek Cinema Floating Sheet with centered layouts, smooth depth-zoom animations, and a live real-time blurred background with zero refresh flicker.
 * @version 2.4.2
 * @author iiMBdr
 * @default false
 * @changelog Completely eliminated the background fade-in refresh effect when closing Settings, Addons, or Plugins, and fixed the profile dropdown closing smoothly when opening Settings.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/PopupPanels.plugin.js
 */

(function () {
    "use strict";

    // Clean up any previous instance if re-enabled in the same session
    if (typeof window.__imberioPopupPanelsCleanup === "function") {
        try { window.__imberioPopupPanelsCleanup(); } catch {}
    }

    const STYLE_ID = "imberio-route-modal-css";
    const HEADER_HOST_ID = "imberio-rm-header-host";
    const BG_ATTR = "data-imberio-rm-bg";
    const MODAL_ATTR = "data-imberio-rm-modal";

    let active = true;
    let lastNonModalHash = "#/";
    let lastNonModalHistoryIdx = null;
    let modalHistoryDepth = 0;
    let lastModalHash = "";
    let wasModalOpen = false;
    let downOnBackdrop = false;
    let closingModal = false;
    let finishingClose = false;
    let closeTimer = null;
    let finishFallbackTimer = null;
    let popFallbackTimer = null;
    let enterTimer = null;
    let pendingOpenCleanupTimer = null;
    let routesObserver = null;
    let savedScrollPositions = [];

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
        return Boolean(
            document.querySelector('[class*="modals-container"] [class*="modal-dialog-container"], [class*="modal-dialog-content"]')
        );
    }

    function clearTimers() {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }
        if (popFallbackTimer) { clearTimeout(popFallbackTimer); popFallbackTimer = null; }
        if (enterTimer) { clearTimeout(enterTimer); enterTimer = null; }
        if (pendingOpenCleanupTimer) { clearTimeout(pendingOpenCleanupTimer); pendingOpenCleanupTimer = null; }
    }

    function disconnectRoutesObserver() {
        if (routesObserver) {
            try { routesObserver.disconnect(); } catch {}
            routesObserver = null;
        }
    }

    function snapshotUnderlyingRoute() {
        const routes = Array.from(document.querySelectorAll(".route-container"));
        const target = routes.length ? routes[routes.length - 1] : null;
        document.querySelectorAll(`.route-container[${BG_ATTR}="1"]`).forEach((el) => {
            if (el !== target) el.removeAttribute(BG_ATTR);
        });
        savedScrollPositions = [];
        if (!target) return false;

        target.setAttribute(BG_ATTR, "1");
        const candidates = [target, ...target.querySelectorAll("*")];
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
            // Keep bg pinned even during the frame before React mounts the incoming modal route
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
        // Stremio's Profile/Account dropdown renders inside a [class*="portal-layer-"] backdrop
        // that closes natively when clicked directly (e.target === e.currentTarget).
        document.querySelectorAll('[class*="portal-layer-"]').forEach((portal) => {
            try {
                portal.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
                portal.click();
            } catch {}
        });
    }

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

            /* Keep snapshotted underlying route continuously display:block so Chromium NEVER
               hides it (which would reset scrollTop and restart .animation-fade-in rows!). */
            .routes-container .route-container[${BG_ATTR}="1"] {
                display: block !important;
                visibility: visible !important;
                opacity: 1 !important;
            }

            /* Suppress Stremio Web 5.1 View Transition full-page crossfade while modal is active/closing.
               NOTE: Never set animation:none on .route-container * because removing it later restarts
               Stremio's .animation-fade-in keyframes on every row! */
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
               LIVE REAL-TIME UNDERLYING BACKGROUND (Locked scroll, Depth Zoom + Blur)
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
            html.imberio-rm-finishing .route-container:last-child:not([${BG_ATTR}="1"]) {
                display: none !important;
                opacity: 0 !important;
                visibility: hidden !important;
                pointer-events: none !important;
                transition: none !important;
                animation: none !important;
            }

            /* ================================================================
               OPTION 2: CINEMA FLOATING SHEET OVERLAY
               ================================================================ */
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) {
                position: fixed !important;
                inset: 0 !important;
                z-index: 40 !important;
                background: rgba(6, 5, 14, 0.46) !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 28px !important;
                overflow: hidden !important;
                transition: opacity 185ms ease, background-color 185ms ease !important;
            }

            html.imberio-route-modal-active.imberio-rm-entering:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) {
                animation: imberioRmBackdropIn 220ms cubic-bezier(0.22, 1, 0.36, 1);
            }

            html.imberio-route-modal-active.imberio-route-modal-closing .route-container:last-child:not([${BG_ATTR}="1"]) {
                opacity: 0 !important;
                background: rgba(6, 5, 14, 0) !important;
                pointer-events: none !important;
            }

            /* Fallback static blurred snapshot ONLY when no live underlying route exists */
            html.imberio-route-modal-active:not(.imberio-rm-live-bg):not(.imberio-rm-finishing) .route-container:last-child::before {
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

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                position: relative !important;
                flex: 0 0 auto !important;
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
                overflow: hidden !important;
                transition: transform 185ms cubic-bezier(0.4, 0, 1, 1), opacity 165ms ease !important;
            }

            /* Play entrance animation ONLY on initial open, never when switching tabs */
            html.imberio-route-modal-active.imberio-rm-entering:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                animation: imberioRmSheetIn 280ms cubic-bezier(0.16, 1, 0.3, 1);
            }

            html.imberio-route-modal-active.imberio-route-modal-closing .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content {
                opacity: 0 !important;
                transform: translateY(18px) scale(0.968) !important;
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
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > :not(.route-content) > * {
                pointer-events: auto !important;
            }

            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content > div:not(#${HEADER_HOST_ID}):not([class*="modal"]) {
                width: 100% !important;
                height: 100% !important;
                position: relative !important;
            }

            /* Keep Stremio's inner modals (Add Addon, external stremio:// addon install dialog, etc.) compact, minimal & centered */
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
            html.imberio-route-modal-active:not(.imberio-rm-finishing) .route-container:last-child [class*="modals-container"] > * {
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

            /* In Plugins tab, hide the Settings left rail & redundant iMBerio title so the 3-column Plugins grid fills the centered sheet cleanly */
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content [class*="side-menu-container"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced > [class*="section-label"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content #enhanced > [class*="heading"],
            html.imberio-route-modal-active[data-imberio-route-modal="plugins"]:not(.imberio-rm-finishing) .route-container:last-child:not([${BG_ATTR}="1"]) > .route-content .enhanced-page-container > [class*="section-label"] {
                display: none !important;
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

    function finalizeModalClose() {
        disconnectRoutesObserver();
        if (finishFallbackTimer) { clearTimeout(finishFallbackTimer); finishFallbackTimer = null; }
        if (popFallbackTimer) { clearTimeout(popFallbackTimer); popFallbackTimer = null; }
        wasModalOpen = false;
        closingModal = false;
        finishingClose = false;
        modalHistoryDepth = 0;
        lastModalHash = "";

        if (!getModalRouteType(location.hash)) {
            if (location.hash) lastNonModalHash = location.hash;
            const idx = getCurrentHistoryIdx();
            if (idx !== null) lastNonModalHistoryIdx = idx;
        }

        document.documentElement.classList.remove(
            "imberio-route-modal-active",
            "imberio-route-modal-closing",
            "imberio-rm-entering",
            "imberio-rm-live-bg",
            "imberio-rm-finishing"
        );
        delete document.documentElement.dataset.imberioRouteModal;
        document.documentElement.style.removeProperty("--imberio-rm-backdrop-img");
        document.querySelectorAll(`#${HEADER_HOST_ID}`).forEach((el) => el.remove());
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

        // Safety fallback so classes can never get stuck
        finishFallbackTimer = setTimeout(() => {
            finishFallbackTimer = null;
            if (!active || getModalRouteType(location.hash)) return;
            finalizeModalClose();
        }, 220);
    }

    function closeRouteModal() {
        if (!getModalRouteType(location.hash) || closingModal) return;
        closingModal = true;
        const outgoingModalEl = markActiveModalRoute() || document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
        document.documentElement.classList.add("imberio-route-modal-closing");

        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            closeTimer = null;
            if (!active || !getModalRouteType(location.hash)) {
                finalizeModalClose();
                return;
            }

            finishingClose = true;
            // Lock outgoing modal to display:none and keep underlying page continuously display:block
            // at scale(1) blur(0) while React unmounts Settings/Addons — zero blink, zero animation restart!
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

            // Pop back to the exact pre-modal history entry so Stremio Web 5.1 treats this as a POP
            // (never PUSH -> never triggers document.startViewTransition full-page crossfade!)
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
        }, 200);
    }

    function ensureModalHeader(routeType) {
        if (!active || finishingClose) return;
        const card = document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"]) > .route-content`);
        if (!card) return;

        let host = card.querySelector(`#${HEADER_HOST_ID}`);
        if (host && host.dataset.routeType === routeType) return;

        if (!host) {
            host = document.createElement("div");
            host.id = HEADER_HOST_ID;
            host.style.cssText = "position:absolute;top:0;left:0;right:0;height:56px;z-index:25;pointer-events:none;";
            card.appendChild(host);
        }
        host.dataset.routeType = routeType;

        const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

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
                .sw-btn {
                    border: 0;
                    border-radius: 9px;
                    padding: 6px 16px;
                    background: transparent;
                    color: rgba(255, 255, 255, 0.62);
                    font-size: 12.5px;
                    font-weight: 600;
                    cursor: pointer;
                    transition: background 0.16s ease, color 0.16s ease;
                    outline: none;
                }
                .sw-btn:hover {
                    color: #ffffff;
                    background: rgba(255, 255, 255, 0.07);
                }
                .sw-btn.active {
                    background: #7b5bf5;
                    color: #ffffff;
                    box-shadow: 0 4px 14px rgba(123, 91, 245, 0.38);
                }
            </style>
            <div class="hd">
                <div class="switcher">
                    <button type="button" class="sw-btn ${routeType === "settings" ? "active" : ""}" data-route="#/settings">Settings</button>
                    <button type="button" class="sw-btn ${routeType === "addons" ? "active" : ""}" data-route="#/addons">Addons</button>
                    <button type="button" class="sw-btn ${routeType === "plugins" ? "active" : ""}" data-route="#/settings/enhanced/plugins">Plugins</button>
                </div>
            </div>
        `;

        shadow.querySelectorAll(".sw-btn").forEach((btn) => {
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const target = btn.getAttribute("data-route");
                if (target && location.hash !== target) {
                    location.hash = target;
                }
            });
        });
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

            const isFreshOpen = !wasModalOpen;
            if (isFreshOpen) {
                modalHistoryDepth = 1;
                lastModalHash = location.hash;
                closeOpenStremioPortals();
            } else if (location.hash !== lastModalHash) {
                modalHistoryDepth = Math.min(40, modalHistoryDepth + 1);
                lastModalHash = location.hash;
            }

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
                }, 320);
            } else {
                document.documentElement.classList.remove("imberio-rm-entering");
            }

            syncLiveBgClass();
            markActiveModalRoute();
            ensureModalHeader(routeType);

            // Watch .routes-container so the instant React mounts or swaps Settings/Addons,
            // we tag MODAL_ATTR and mount the top switcher pill on frame 0 with zero delay.
            const routesRoot = document.querySelector(".routes-container");
            if (routesRoot) {
                routesObserver = new MutationObserver(() => {
                    if (!active || finishingClose) return;
                    const cur = getModalRouteType(location.hash);
                    if (!cur) return;
                    syncLiveBgClass();
                    markActiveModalRoute();
                    ensureModalHeader(cur);
                });
                routesObserver.observe(routesRoot, { childList: true });
            }

            requestAnimationFrame(() => {
                if (!active || finishingClose) return;
                markActiveModalRoute();
                ensureModalHeader(routeType);
                restoreUnderlyingScroll();
            });
            setTimeout(() => {
                if (!active || finishingClose) return;
                const cur = getModalRouteType(location.hash);
                if (cur) {
                    syncLiveBgClass();
                    markActiveModalRoute();
                    ensureModalHeader(cur);
                }
            }, 100);
            setTimeout(() => {
                if (!active || finishingClose) return;
                const cur = getModalRouteType(location.hash);
                if (cur) {
                    syncLiveBgClass();
                    markActiveModalRoute();
                    ensureModalHeader(cur);
                }
            }, 360);
        } else {
            // Leaving modal -> non-modal route
            if (wasModalOpen || finishingClose || document.documentElement.classList.contains("imberio-route-modal-active")) {
                const outgoing =
                    document.querySelector(`.route-container[${MODAL_ATTR}="1"]`) ||
                    document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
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
        const backdrop = document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
        downOnBackdrop = Boolean(backdrop && e.target === backdrop);
    }

    function onClick(e) {
        if (!active) return;
        // Snapshot the underlying route right before opening the popup — WITHOUT blocking Stremio's
        // native <a href> click so the Profile dropdown closes cleanly in React and history.state.idx stays valid!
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
        const backdrop = document.querySelector(`.route-container:last-child:not([${BG_ATTR}="1"])`);
        if (downOnBackdrop && backdrop && e.target === backdrop) {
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

    window.__imberioPopupPanelsEnabled = true;
    window.__imberioPopupPanelsCleanup = function () {
        active = false;
        wasModalOpen = false;
        closingModal = false;
        finishingClose = false;
        modalHistoryDepth = 0;
        lastModalHash = "";
        clearTimers();
        disconnectRoutesObserver();
        window.__imberioPopupPanelsEnabled = false;
        window.removeEventListener("hashchange", syncState);
        window.removeEventListener("popstate", syncState);
        window.removeEventListener("mousedown", onMouseDown, true);
        window.removeEventListener("click", onClick, true);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("imberio:prepare-modal-switch", onPrepareModalSwitch);
        document.getElementById(STYLE_ID)?.remove();
        document.documentElement.classList.remove(
            "imberio-route-modal-active",
            "imberio-route-modal-closing",
            "imberio-rm-entering",
            "imberio-rm-live-bg",
            "imberio-rm-finishing"
        );
        delete document.documentElement.dataset.imberioRouteModal;
        document.documentElement.style.removeProperty("--imberio-rm-backdrop-img");
        document.querySelectorAll(`#${HEADER_HOST_ID}`).forEach((el) => el.remove());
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
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("imberio:prepare-modal-switch", onPrepareModalSwitch);
    window.dispatchEvent(new Event("imberio:popup-panels-changed"));
})();

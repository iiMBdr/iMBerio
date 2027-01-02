/**
 * @name Profile Hub
 * @description Merges your top-right Profile menu (Settings, Plugins, Addons) with the Watch Party & Friends popover (StremioSync) into a single high-end Cinema Command Dock anchored to your avatar.
 * @version 1.1.0
 * @author iiMBdr
 * @icon https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/icons/profile-hub.png
 * @default false
 * @changelog Clean plugin unload, player Escape/dock safety, scrollable Settings/Room views with sticky Cinema Command Dock, visible Account Menu launcher, keyboard activation, throttled MutationObserver, and zero-jump open placement.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/ProfileHub.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioProfileHubCleanup === "function") {
        try { window.__imberioProfileHubCleanup(); } catch {}
    }

    const LIGHT_STYLE_ID = "imberio-ph-light-css";
    const SHADOW_STYLE_ID = "imberio-ph-shadow-css";
    const DOCK_ID = "imberio-ph-dock";
    const AV_DOT_CLASS = "imberio-ph-av-dot";
    const ACTIVE_ATTR = "data-imberio-ph-active";
    const PANEL_WIDTH = 368;

    const ICON_SETTINGS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
    const ICON_PLUGINS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/></svg>`;
    const ICON_ADDONS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>`;
    const ICON_MORE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>`;

    let alive = true;
    let bodyObserver = null;
    let panelObserver = null;
    let observedPanel = null;
    let syncInterval = null;
    let rafReposition = 0;
    let bodySyncTimer = 0;
    let bodySyncRaf = 0;
    let nativeMenuTimer = 0;
    let postOpenTimer = 0;
    let swallowAvatarClick = false;
    let bypassAvatarInterceptOnce = false;
    let appliedPanelInlineStyles = false;
    let lastAvatarTrigger = null;

    // =========================================================================
    // 1. LIGHT DOM & SHADOW DOM STYLES (OPTION A — CINEMA COMMAND DOCK)
    // =========================================================================
    function injectLightStyles() {
        if (document.getElementById(LIGHT_STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = LIGHT_STYLE_ID;
        st.textContent = `
            /* Collapse redundant top-navbar StremioSync button cleanly (keep video player dock untouched!) */
            html[${ACTIVE_ATTR}="1"] [class*="horizontal-nav-bar-container-"] [data-stremiosync-dock="1"][data-kind="nav"] {
                width: 0 !important;
                min-width: 0 !important;
                max-width: 0 !important;
                padding: 0 !important;
                margin: 0 !important;
                border: 0 !important;
                opacity: 0 !important;
                overflow: hidden !important;
                pointer-events: none !important;
                visibility: hidden !important;
            }

            /* Polished Profile Avatar Trigger + Live Online Status Dot */
            html[${ACTIVE_ATTR}="1"] [class*="horizontal-nav-bar-container-"] [class*="menu-button-container-"] {
                position: relative !important;
            }
            html[${ACTIVE_ATTR}="1"] [class*="horizontal-nav-bar-container-"] [class*="menu-button-container-"].imberio-ph-open {
                background: color-mix(in oklab, var(--accent-background-color, #7b5bf5) 22%, transparent) !important;
                box-shadow: 0 0 0 1px color-mix(in oklab, var(--accent-background-color, #7b5bf5) 45%, transparent),
                            0 6px 20px rgba(0, 0, 0, 0.35) !important;
                border-radius: 999px !important;
            }
            html[${ACTIVE_ATTR}="1"] [class*="horizontal-nav-bar-container-"] [class*="menu-button-container-"].imberio-ph-open svg[class*="icon-"],
            html[${ACTIVE_ATTR}="1"] [class*="horizontal-nav-bar-container-"] [class*="menu-button-container-"].imberio-ph-open [class*="caret-"] {
                transform: rotate(180deg);
                transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            .${AV_DOT_CLASS} {
                position: absolute;
                top: 6px;
                right: 26px;
                width: 9px;
                height: 9px;
                border-radius: 50%;
                border: 2px solid var(--background-color-primary, #0f0d1f);
                pointer-events: none;
                z-index: 5;
                display: none;
                transition: transform 180ms ease, background-color 180ms ease;
            }
            .${AV_DOT_CLASS}.show {
                display: block;
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function getShadowDockCss() {
        return `
            /* Option A: High-End Cinema Command Dock Elevation + Smooth Scrollable Body + Sticky Footer */
            #panel:not(.inplayer):not([hidden]) {
                display: flex !important;
                flex-direction: column !important;
                width: ${PANEL_WIDTH}px !important;
                max-width: calc(100vw - 24px) !important;
                max-height: min(740px, calc(100vh - 92px)) !important;
                border-radius: 22px !important;
                padding: 20px 20px 14px 20px !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                overscroll-behavior: contain !important;
                scrollbar-width: thin !important;
                scrollbar-color: rgba(167, 139, 250, 0.36) transparent !important;
                background:
                    radial-gradient(360px 145px at 50% 0%, color-mix(in oklab, var(--ss-accent, #7b5bf5) 22%, transparent), transparent 72%),
                    color-mix(in oklab, var(--ss-modal, #120f24) 95%, #070512) !important;
                backdrop-filter: blur(26px) saturate(145%) !important;
                -webkit-backdrop-filter: blur(26px) saturate(145%) !important;
                border: 1px solid color-mix(in oklab, var(--ss-accent, #a78bfa) 28%, rgba(255, 255, 255, 0.1)) !important;
                box-shadow:
                    0 2px 10px rgba(0, 0, 0, 0.45),
                    0 28px 72px rgba(0, 0, 0, 0.78),
                    inset 0 1px 0 rgba(255, 255, 255, 0.12) !important;
            }
            #panel:not(.inplayer)::-webkit-scrollbar {
                width: 5px !important;
            }
            #panel:not(.inplayer)::-webkit-scrollbar-track {
                background: transparent !important;
            }
            #panel:not(.inplayer)::-webkit-scrollbar-thumb {
                background: rgba(167, 139, 250, 0.34) !important;
                border-radius: 999px !important;
            }
            #panel:not(.inplayer)::-webkit-scrollbar-thumb:hover {
                background: rgba(167, 139, 250, 0.58) !important;
            }
            #panel:not(.inplayer):not([hidden]) > :not(#friendsBody):not(#roomFriends) {
                flex-shrink: 0 !important;
            }
            /* Independent smooth scrolling for the Friends roster; Settings (prefs) & Room (#mems) scroll smoothly inside #panel */
            #panel:not(.inplayer) #friendsBody {
                flex: 1 1 auto !important;
                min-height: 0 !important;
                max-height: min(390px, calc(100vh - 375px)) !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                overscroll-behavior: contain !important;
                padding-right: 4px !important;
                margin-right: -4px !important;
                padding-bottom: 10px !important;
                scrollbar-width: thin !important;
                scrollbar-color: rgba(167, 139, 250, 0.36) transparent !important;
            }
            #panel:not(.inplayer) #roomFriends {
                flex: 0 1 auto !important;
                min-height: 0 !important;
                max-height: min(200px, 26vh) !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                overscroll-behavior: contain !important;
                padding-right: 4px !important;
                margin-right: -4px !important;
                padding-bottom: 6px !important;
                scrollbar-width: thin !important;
                scrollbar-color: rgba(167, 139, 250, 0.36) transparent !important;
            }
            #panel:not(.inplayer) #friendsBody::-webkit-scrollbar,
            #panel:not(.inplayer) #roomFriends::-webkit-scrollbar {
                width: 5px !important;
            }
            #panel:not(.inplayer) #friendsBody::-webkit-scrollbar-track,
            #panel:not(.inplayer) #roomFriends::-webkit-scrollbar-track {
                background: transparent !important;
            }
            #panel:not(.inplayer) #friendsBody::-webkit-scrollbar-thumb,
            #panel:not(.inplayer) #roomFriends::-webkit-scrollbar-thumb {
                background: rgba(167, 139, 250, 0.34) !important;
                border-radius: 999px !important;
            }
            #panel:not(.inplayer) #friendsBody::-webkit-scrollbar-thumb:hover,
            #panel:not(.inplayer) #roomFriends::-webkit-scrollbar-thumb:hover {
                background: rgba(167, 139, 250, 0.58) !important;
            }
            #panel:not(.inplayer).opening {
                animation: imberioPhEnter 220ms cubic-bezier(0.16, 1, 0.3, 1) !important;
            }
            @keyframes imberioPhEnter {
                from { opacity: 0; transform: translateY(-8px) scale(0.975); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            #panel.inplayer #${DOCK_ID} {
                display: none !important;
            }

            /* Integrated 3-Tile Cinema Command Dock Footer — Zero Nested Backdrop-Filter Flicker */
            #${DOCK_ID} {
                flex: 0 0 auto !important;
                position: relative !important;
                margin-top: 12px !important;
                padding-top: 12px !important;
                border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
                background: transparent !important;
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                z-index: 2 !important;
            }
            #${DOCK_ID} .ph-tiles {
                display: flex;
                align-items: stretch;
                gap: 8px;
                width: 100%;
            }
            #${DOCK_ID} .ph-tile {
                flex: 1 1 0;
                min-width: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 5px;
                padding: 10px 8px;
                border-radius: 14px;
                border: 1px solid rgba(255, 255, 255, 0.075);
                background: rgba(255, 255, 255, 0.038);
                color: rgba(255, 255, 255, 0.84);
                font-family: inherit;
                font-size: 12px;
                font-weight: 600;
                letter-spacing: 0.01em;
                cursor: pointer;
                outline: none;
                transition:
                    transform 180ms cubic-bezier(0.16, 1, 0.3, 1),
                    background-color 150ms ease,
                    border-color 150ms ease,
                    color 150ms ease,
                    box-shadow 180ms ease;
            }
            #${DOCK_ID} .ph-tile svg {
                opacity: 0.86;
                transition: transform 180ms cubic-bezier(0.16, 1, 0.3, 1), color 150ms ease, opacity 150ms ease;
            }
            #${DOCK_ID} .ph-tile:hover,
            #${DOCK_ID} .ph-tile:focus-visible {
                transform: translateY(-2px);
                background: color-mix(in oklab, var(--ss-accent, #7b5bf5) 20%, rgba(255, 255, 255, 0.04));
                border-color: color-mix(in oklab, var(--ss-accent, #a78bfa) 52%, transparent);
                color: #ffffff;
                box-shadow: 0 8px 22px color-mix(in oklab, var(--ss-accent, #7b5bf5) 28%, transparent);
            }
            #${DOCK_ID} .ph-tile:hover svg,
            #${DOCK_ID} .ph-tile:focus-visible svg {
                color: #c4b5fd;
                opacity: 1;
                transform: scale(1.06);
            }
            #${DOCK_ID} .ph-tile:active {
                transform: translateY(0) scale(0.98);
            }
            #${DOCK_ID} .ph-more-btn {
                width: 100%;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 7px 11px;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.06);
                background: rgba(255, 255, 255, 0.025);
                color: rgba(255, 255, 255, 0.62);
                font-family: inherit;
                font-size: 11.5px;
                font-weight: 600;
                cursor: pointer;
                outline: none;
                transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
            }
            #${DOCK_ID} .ph-more-btn:hover,
            #${DOCK_ID} .ph-more-btn:focus-visible {
                background: rgba(255, 255, 255, 0.075);
                border-color: rgba(255, 255, 255, 0.16);
                color: rgba(255, 255, 255, 0.92);
            }
            #${DOCK_ID} .ph-more-left {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                min-width: 0;
            }
            #${DOCK_ID} .ph-more-hint {
                font-size: 10.5px;
                font-weight: 500;
                color: rgba(255, 255, 255, 0.38);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            #${DOCK_ID} .ph-more-btn:hover .ph-more-hint {
                color: rgba(255, 255, 255, 0.62);
            }
            @media (prefers-reduced-motion: reduce) {
                #panel:not(.inplayer).opening { animation: none !important; }
                #${DOCK_ID} .ph-tile, #${DOCK_ID} .ph-tile svg, #${DOCK_ID} .ph-more-btn { transition: none !important; }
            }
        `;
    }

    // =========================================================================
    // 2. HELPERS TO FIND STREMIO AVATAR TRIGGER & LIVE STREMIOSYNC ELEMENTS
    // =========================================================================
    function isElementVisible(el) {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        let cur = el;
        while (cur && cur !== document.documentElement) {
            const cs = window.getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return false;
            cur = cur.parentElement;
        }
        return true;
    }

    function getSyncShadow() {
        const host = document.getElementById("stremiosync-root");
        return host && host.shadowRoot ? host.shadowRoot : null;
    }

    function getSyncPanel() {
        const shadow = getSyncShadow();
        return shadow ? shadow.getElementById("panel") : null;
    }

    function isSyncPanelOpen() {
        const panel = getSyncPanel();
        return Boolean(panel && !panel.hidden && !panel.classList.contains("closing"));
    }

    function findActiveSyncNavDock() {
        const docks = Array.from(
            document.querySelectorAll('[class*="horizontal-nav-bar-container-"] [data-stremiosync-dock="1"][data-kind="nav"]')
        );
        if (!docks.length) return null;
        // Prefer the dock inside the currently visible horizontal nav bar
        for (let i = docks.length - 1; i >= 0; i--) {
            const nav = docks[i].closest('[class*="horizontal-nav-bar-container-"]');
            if (nav && isElementVisible(nav)) return docks[i];
        }
        return docks[docks.length - 1];
    }

    function findVisibleAvatarTrigger() {
        const triggers = Array.from(
            document.querySelectorAll('[class*="horizontal-nav-bar-container-"] [class*="buttons-container-"] [class*="menu-button-container-"]')
        );
        for (let i = triggers.length - 1; i >= 0; i--) {
            if (isElementVisible(triggers[i])) return triggers[i];
        }
        return null;
    }

    function isGuestAvatar(trigger) {
        if (!trigger) return true;
        const img = trigger.querySelector("img");
        if (!img) return false;
        const src = (img.dataset && img.dataset.ssOrigSrc) || img.getAttribute("src") || "";
        return /anonymous/i.test(src);
    }

    function isGuestProfile(trigger) {
        if (trigger) return isGuestAvatar(trigger);
        const vis = findVisibleAvatarTrigger();
        if (vis) return isGuestAvatar(vis);
        try {
            const raw = localStorage.getItem("profile");
            if (raw) {
                const parsed = JSON.parse(raw);
                return !Boolean(parsed && parsed.auth && parsed.auth.key);
            }
        } catch {}
        return true;
    }

    function isSyncFloatingMode() {
        const shadow = getSyncShadow();
        const pill = shadow ? shadow.getElementById("pill") : null;
        if (pill && !pill.hidden) return true;
        try {
            const raw = localStorage.getItem("stremiosync:v1");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed?.settings?.dock === "floating") return true;
            }
        } catch {}
        return false;
    }

    function canUseUnifiedHub(trigger) {
        if (!alive) return false;
        if ((location.hash || "").startsWith("#/player")) return false;
        if (isSyncFloatingMode()) return false;
        if (!getSyncPanel() || !findActiveSyncNavDock()) return false;
        if (isGuestProfile(trigger)) return false;
        return true;
    }

    function clearPanelInlineOverrides() {
        const panel = getSyncPanel();
        if (!panel) return;
        panel.style.left = "";
        panel.style.top = "";
        panel.style.right = "";
        panel.style.bottom = "";
        panel.style.width = "";
        panel.style.maxHeight = "";
        appliedPanelInlineStyles = false;
    }

    function teardownShadowDock() {
        const shadow = getSyncShadow();
        if (shadow) {
            shadow.getElementById(SHADOW_STYLE_ID)?.remove();
            shadow.getElementById(DOCK_ID)?.remove();
        }
        if (appliedPanelInlineStyles) {
            clearPanelInlineOverrides();
        }
    }

    // =========================================================================
    // 3. ANCHOR PANEL TO AVATAR & INJECT OPTION A CINEMA COMMAND DOCK
    // =========================================================================
    let isPositioningPanel = false;

    function positionPanelUnderAvatar() {
        if (!canUseUnifiedHub()) return;
        const panel = getSyncPanel();
        if (!panel || panel.hidden || panel.classList.contains("inplayer")) return;

        const trigger = (lastAvatarTrigger && isElementVisible(lastAvatarTrigger))
            ? lastAvatarTrigger
            : findVisibleAvatarTrigger();
        if (!trigger) return;

        const rect = trigger.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const pw = Math.min(PANEL_WIDTH, window.innerWidth - 24);
        const left = Math.min(window.innerWidth - pw - 14, Math.max(14, rect.right - pw));
        const nextLeft = `${Math.round(left)}px`;
        const below = window.innerHeight - rect.bottom;
        const useTop = below > 280 || below > rect.top;
        const nextTop = useTop ? `${Math.round(rect.bottom + 8)}px` : "auto";
        const nextBottom = useTop ? "auto" : `${Math.round(window.innerHeight - rect.top + 8)}px`;

        if (
            panel.style.right === "auto" &&
            panel.style.left === nextLeft &&
            panel.style.top === nextTop &&
            panel.style.bottom === nextBottom
        ) {
            return;
        }

        isPositioningPanel = true;
        try {
            if (panel.style.right !== "auto") panel.style.right = "auto";
            if (panel.style.left !== nextLeft) panel.style.left = nextLeft;
            if (panel.style.top !== nextTop) panel.style.top = nextTop;
            if (panel.style.bottom !== nextBottom) panel.style.bottom = nextBottom;
            appliedPanelInlineStyles = true;
        } finally {
            Promise.resolve().then(() => { isPositioningPanel = false; });
        }
    }

    function scheduleReposition() {
        if (rafReposition) cancelAnimationFrame(rafReposition);
        rafReposition = requestAnimationFrame(() => {
            rafReposition = 0;
            positionPanelUnderAvatar();
        });
    }

    function closeSyncPanelIfOpen() {
        const panel = getSyncPanel();
        if (!panel || panel.hidden || panel.classList.contains("closing")) return;
        if (panel.classList.contains("inplayer")) return;
        if (typeof window.__imberioStremioSyncClosePanel === "function") {
            try { window.__imberioStremioSyncClosePanel(); } catch {}
        } else {
            const navDock = findActiveSyncNavDock();
            if (navDock) {
                navDock.click();
            }
        }
        syncAvatarOpenState();
    }

    function openNativeAccountMenu() {
        const trigger = (lastAvatarTrigger && isElementVisible(lastAvatarTrigger))
            ? lastAvatarTrigger
            : findVisibleAvatarTrigger();
        closeSyncPanelIfOpen();
        if (!trigger) return;

        if (nativeMenuTimer) clearTimeout(nativeMenuTimer);
        nativeMenuTimer = setTimeout(() => {
            nativeMenuTimer = 0;
            if (!alive || !trigger.isConnected) return;
            bypassAvatarInterceptOnce = true;
            try {
                trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
                trigger.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0 }));
                trigger.click();
            } finally {
                setTimeout(() => { bypassAvatarInterceptOnce = false; }, 120);
            }
        }, 35);
    }

    function navigateFromDock(targetHash) {
        // Close the Profile Hub popover FIRST so the frozen backdrop doesn't capture an open avatar glow/caret
        closeSyncPanelIfOpen();
        // Notify PopupPanels BEFORE leaving the current route (e.g. Detail Page) so it snapshots the live underlying page cleanly!
        try {
            window.dispatchEvent(new CustomEvent("imberio:prepare-modal-switch", { detail: { targetHash } }));
        } catch {}
        if (location.hash === targetHash) {
            window.dispatchEvent(new HashChangeEvent("hashchange"));
        } else {
            location.hash = targetHash;
        }
    }

    function ensureShadowDock() {
        const shadow = getSyncShadow();
        const panel = getSyncPanel();
        if (!shadow || !panel) return;

        // Only inject dock & 368px overrides when unified hub is actually active (never in Guest, floating, or player mode)
        if (!canUseUnifiedHub() || panel.classList.contains("inplayer")) {
            teardownShadowDock();
            return;
        }

        // 1. Ensure Shadow DOM stylesheet is mounted
        if (!shadow.getElementById(SHADOW_STYLE_ID)) {
            const st = document.createElement("style");
            st.id = SHADOW_STYLE_ID;
            st.textContent = getShadowDockCss();
            shadow.appendChild(st);
        }

        // 2. Ensure Cinema Command Dock footer stays cleanly pinned as the last child of #panel
        let dockEl = shadow.getElementById(DOCK_ID);
        if (!dockEl) {
            dockEl = document.createElement("div");
            dockEl.id = DOCK_ID;
            dockEl.setAttribute("role", "navigation");
            dockEl.setAttribute("aria-label", "iMBerio Quick Navigation");
            dockEl.innerHTML = `
                <div class="ph-tiles">
                    <button type="button" class="ph-tile" data-ph-route="#/settings" title="Open Settings">
                        ${ICON_SETTINGS}
                        <span>Settings</span>
                    </button>
                    <button type="button" class="ph-tile" data-ph-route="#/settings/enhanced/plugins" title="Open Plugins Hub">
                        ${ICON_PLUGINS}
                        <span>Plugins</span>
                    </button>
                    <button type="button" class="ph-tile" data-ph-route="#/addons" title="Open Addons">
                        ${ICON_ADDONS}
                        <span>Addons</span>
                    </button>
                </div>
            `;
            dockEl.addEventListener("mousedown", (e) => {
                e.stopPropagation();
            });
            dockEl.addEventListener("click", (e) => {
                const target = e.target;
                if (!(target instanceof Element)) return;

                const nativeBtn = target.closest("[data-ph-native-menu]");
                if (nativeBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    openNativeAccountMenu();
                    return;
                }

                const btn = target.closest("[data-ph-route]");
                if (!btn) return;
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                const route = btn.getAttribute("data-ph-route");
                if (route) navigateFromDock(route);
            });
        }

        if (dockEl.parentElement !== panel || panel.lastElementChild !== dockEl) {
            panel.appendChild(dockEl);
        }

        if (!panel.hidden) {
            positionPanelUnderAvatar();
        }
    }

    function attachPanelObserver() {
        const panel = getSyncPanel();
        if (!panel) return;
        if (observedPanel === panel) return;

        if (panelObserver) {
            try { panelObserver.disconnect(); } catch {}
        }
        observedPanel = panel;
        panelObserver = new MutationObserver(() => {
            if (!alive || isPositioningPanel) return;
            ensureShadowDock();
            syncAvatarOpenState();
            if (!panel.hidden) scheduleReposition();
        });
        panelObserver.observe(panel, {
            childList: true,
            attributes: true,
            attributeFilter: ["hidden", "class", "style"],
        });
        ensureShadowDock();
    }

    // =========================================================================
    // 4. MIRROR LIVE STATUS DOT & OPEN STATE ONTO PROFILE AVATAR TRIGGER
    // =========================================================================
    function syncAvatarOpenState() {
        const panel = getSyncPanel();
        const open = Boolean(canUseUnifiedHub() && panel && !panel.hidden && !panel.classList.contains("closing") && !panel.classList.contains("inplayer"));
        const triggers = document.querySelectorAll(
            '[class*="horizontal-nav-bar-container-"] [class*="buttons-container-"] [class*="menu-button-container-"]'
        );
        triggers.forEach((tr) => {
            tr.classList.toggle("imberio-ph-open", open && isElementVisible(tr));
        });
    }

    function syncAvatarStatusDot() {
        const active = canUseUnifiedHub();
        const navDock = active ? findActiveSyncNavDock() : null;

        if (active) {
            document.documentElement.setAttribute(ACTIVE_ATTR, "1");
        } else {
            document.documentElement.removeAttribute(ACTIVE_ATTR);
            document.querySelectorAll(`.${AV_DOT_CLASS}`).forEach((el) => el.remove());
            teardownShadowDock();
            return;
        }

        if (!navDock) return;

        const srcDot = navDock.lastElementChild;
        const srcBg = srcDot && srcDot.style && srcDot.style.display !== "none" ? srcDot.style.background : "";
        const srcGlow = srcDot && srcDot.style ? srcDot.style.boxShadow : "";

        const triggers = document.querySelectorAll(
            '[class*="horizontal-nav-bar-container-"] [class*="buttons-container-"] [class*="menu-button-container-"]'
        );
        triggers.forEach((tr) => {
            if (isGuestAvatar(tr)) {
                tr.querySelector(`.${AV_DOT_CLASS}`)?.remove();
                return;
            }
            let dot = tr.querySelector(`:scope > .${AV_DOT_CLASS}`);
            if (!dot) {
                dot = document.createElement("span");
                dot.className = AV_DOT_CLASS;
                tr.appendChild(dot);
            }
            if (srcBg) {
                dot.classList.add("show");
                dot.style.background = srcBg;
                dot.style.boxShadow = srcGlow || `0 0 8px ${srcBg}`;
            } else {
                dot.classList.remove("show");
            }
        });
    }

    // =========================================================================
    // 5. INTERCEPT TOP-RIGHT AVATAR CLICK & KEYBOARD TO TOGGLE UNIFIED HUB
    // =========================================================================
    function findAvatarTriggerFromNode(node) {
        if (!(node instanceof Element)) return null;
        const trigger = node.closest(
            '[class*="horizontal-nav-bar-container-"] [class*="buttons-container-"] [class*="menu-button-container-"]'
        );
        if (!trigger) return null;
        // Ignore clicks inside any already-open Stremio popup dropdown menu if user used Shift+Click / Account Menu
        if (node.closest('[class*="menu-container-"]')) return null;
        return trigger;
    }

    function findAvatarTriggerFromEvent(e) {
        return findAvatarTriggerFromNode(e.target);
    }

    function toggleUnifiedHubFromTrigger(trigger, fromKeyboard = false) {
        if (!alive || !trigger || !canUseUnifiedHub(trigger)) return;
        lastAvatarTrigger = trigger;
        const navDock = findActiveSyncNavDock();
        if (!navDock) return;

        attachPanelObserver();
        // Mount Shadow CSS & dock BEFORE opening so frame 1 paints at 368px with zero horizontal snap!
        ensureShadowDock();
        navDock.click();
        // Position synchronously before first paint (zero 1-frame jump!)
        ensureShadowDock();
        positionPanelUnderAvatar();
        syncAvatarOpenState();

        if (fromKeyboard && isSyncPanelOpen()) {
            const panel = getSyncPanel();
            const focusTarget = panel?.querySelector("button, input, [tabindex]:not([tabindex='-1'])");
            if (focusTarget && typeof focusTarget.focus === "function") {
                try { focusTarget.focus(); } catch {}
            }
        }

        scheduleReposition();
        if (postOpenTimer) clearTimeout(postOpenTimer);
        postOpenTimer = setTimeout(() => {
            postOpenTimer = 0;
            if (!alive) return;
            ensureShadowDock();
            positionPanelUnderAvatar();
            syncAvatarOpenState();
        }, 40);
    }

    function onWindowMouseDownCapture(e) {
        if (!alive || bypassAvatarInterceptOnce || e.button !== 0 || e.shiftKey) {
            swallowAvatarClick = false;
            return;
        }
        const trigger = findAvatarTriggerFromEvent(e);
        if (!trigger || !canUseUnifiedHub(trigger)) {
            swallowAvatarClick = false;
            return;
        }

        // Block BOTH Stremio's tiny default dropdown AND StremioSync's outside-click closer
        // so our click handler performs one clean toggle with zero flicker!
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        swallowAvatarClick = true;
        lastAvatarTrigger = trigger;
    }

    function onWindowClickCapture(e) {
        if (!alive || bypassAvatarInterceptOnce || !swallowAvatarClick) return;
        const trigger = findAvatarTriggerFromEvent(e);
        swallowAvatarClick = false;
        if (!trigger || !canUseUnifiedHub(trigger)) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        toggleUnifiedHubFromTrigger(trigger, false);
    }

    function onWindowKeyDownCapture(e) {
        if (!alive) return;

        // Keyboard accessibility: Enter / Space on focused top-right Profile Avatar opens unified Profile Hub
        if ((e.key === "Enter" || e.key === " ") && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
            const trigger = findAvatarTriggerFromNode(e.target) || findAvatarTriggerFromNode(document.activeElement);
            if (trigger && canUseUnifiedHub(trigger)) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                toggleUnifiedHubFromTrigger(trigger, true);
                return;
            }
        }

        if (e.key !== "Escape" || e.defaultPrevented) return;
        const panel = getSyncPanel();
        if (!panel || panel.hidden || panel.classList.contains("closing") || panel.classList.contains("inplayer")) return;

        // If user is typing inside a StremioSync input, blur the input first
        const srActive = getSyncShadow()?.activeElement;
        if (srActive && (srActive.tagName === "INPUT" || srActive.tagName === "TEXTAREA" || srActive.tagName === "SELECT")) {
            if (typeof srActive.blur === "function") srActive.blur();
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeSyncPanelIfOpen();
    }

    function onWindowResize() {
        if (!alive) return;
        if (isSyncPanelOpen()) scheduleReposition();
    }

    function isIrrelevantMutationTarget(node) {
        if (!node) return true;
        const el = node instanceof Element ? node : node.parentElement;
        if (!el) return true;
        if (el.id === DOCK_ID || el.id === LIGHT_STYLE_ID || el.classList.contains(AV_DOT_CLASS)) return true;
        if (el.closest(`#${DOCK_ID}`)) return true;
        const tag = el.tagName;
        if (tag === "VIDEO" || tag === "AUDIO" || tag === "TRACK") return true;
        const cls = typeof el.className === "string" ? el.className : "";
        if (/subtitle|seek-bar|slider-|buffering|time-display|progress-bar|toast/i.test(cls)) return true;
        return false;
    }

    function scheduleBodySync() {
        if (!alive || bodySyncTimer || bodySyncRaf) return;
        bodySyncTimer = setTimeout(() => {
            bodySyncTimer = 0;
            if (!alive) return;
            bodySyncRaf = requestAnimationFrame(() => {
                bodySyncRaf = 0;
                if (!alive) return;
                attachPanelObserver();
                syncAvatarStatusDot();
                ensureShadowDock();
                syncAvatarOpenState();
            });
        }, 120);
    }

    function syncAll() {
        if (!alive) return;
        injectLightStyles();
        attachPanelObserver();
        syncAvatarStatusDot();
        ensureShadowDock();
        syncAvatarOpenState();
        if (isSyncPanelOpen()) scheduleReposition();
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === "ProfileHub.plugin.js" && e.detail.loaded === false) {
            cleanup();
        }
    }

    // =========================================================================
    // 6. BOOTSTRAP & CLEAN TEARDOWN
    // =========================================================================
    function cleanup() {
        alive = false;
        window.__imberioProfileHubEnabled = false;
        if (rafReposition) { cancelAnimationFrame(rafReposition); rafReposition = 0; }
        if (bodySyncTimer) { clearTimeout(bodySyncTimer); bodySyncTimer = 0; }
        if (bodySyncRaf) { cancelAnimationFrame(bodySyncRaf); bodySyncRaf = 0; }
        if (nativeMenuTimer) { clearTimeout(nativeMenuTimer); nativeMenuTimer = 0; }
        if (postOpenTimer) { clearTimeout(postOpenTimer); postOpenTimer = 0; }
        if (syncInterval) { clearInterval(syncInterval); syncInterval = null; }
        if (bodyObserver) { try { bodyObserver.disconnect(); } catch {} bodyObserver = null; }
        if (panelObserver) { try { panelObserver.disconnect(); } catch {} panelObserver = null; }
        observedPanel = null;

        window.removeEventListener("mousedown", onWindowMouseDownCapture, true);
        window.removeEventListener("click", onWindowClickCapture, true);
        window.removeEventListener("keydown", onWindowKeyDownCapture, true);
        window.removeEventListener("resize", onWindowResize);
        window.removeEventListener("hashchange", syncAll);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);

        document.documentElement.removeAttribute(ACTIVE_ATTR);
        document.getElementById(LIGHT_STYLE_ID)?.remove();
        document.querySelectorAll(`.${AV_DOT_CLASS}`).forEach((el) => el.remove());
        document.querySelectorAll(".imberio-ph-open").forEach((el) => el.classList.remove("imberio-ph-open"));

        clearPanelInlineOverrides();
        const shadow = getSyncShadow();
        if (shadow) {
            shadow.getElementById(SHADOW_STYLE_ID)?.remove();
            shadow.getElementById(DOCK_ID)?.remove();
        }
        delete window.__imberioProfileHubCleanup;
        try { window.dispatchEvent(new Event("imberio:profile-hub-changed")); } catch {}
    }

    window.__imberioProfileHubEnabled = true;
    window.__imberioProfileHubCleanup = cleanup;
    window.addEventListener("mousedown", onWindowMouseDownCapture, true);
    window.addEventListener("click", onWindowClickCapture, true);
    window.addEventListener("keydown", onWindowKeyDownCapture, true);
    window.addEventListener("resize", onWindowResize);
    window.addEventListener("hashchange", syncAll);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);

    bodyObserver = new MutationObserver((mutations) => {
        if (!alive) return;
        let relevant = false;
        for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            if (!isIrrelevantMutationTarget(m.target)) {
                relevant = true;
                break;
            }
        }
        if (relevant) scheduleBodySync();
    });
    if (document.documentElement) {
        bodyObserver.observe(document.documentElement, { childList: true, subtree: true });
    }

    syncInterval = setInterval(syncAll, 1500);
    syncAll();
    try { window.dispatchEvent(new Event("imberio:profile-hub-changed")); } catch {}
})();

/**
 * @name Theme Studio
 * @description Premium live theme customizer with 8 curated presets, full color pickers for every UI surface, border radius & glass controls, custom saved themes, and 1-click JSON share/import.
 * @version 1.0.0
 * @author iiMBdr
 * @default false
 * @changelog Initial release: live real-time Theme Studio drawer (top-right Palette icon or Ctrl+Shift+T) with 8 premium presets, full custom color pickers, roundness & glow controls, and personal theme saving/export.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/beta/hub/plugins/ThemeStudio.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioThemeStudioCleanup === "function") {
        try { window.__imberioThemeStudioCleanup(); } catch {}
    }

    const STORAGE_KEY = "imberio_theme_studio_state_v1";
    const SAVED_KEY = "imberio_theme_studio_saved_v1";
    const LIVE_STYLE_ID = "imberio-theme-studio-live-css";
    const BTN_WRAP_ID = "imberio-ts-nav-wrap";
    const BTN_STYLE_ID = "imberio-ts-nav-css";
    const DRAWER_HOST_ID = "imberio-ts-drawer-host";

    const DEFAULT_THEME = {
        presetId: "default",
        bg: "#0c0a1a",
        surface: "#151226",
        accent: "#7b5bf5",
        secondary: "#22b365",
        text: "#f4f3ff",
        muted: "#8c89a6",
        radius: 14,
        blur: 16,
        ambientGlow: true,
    };

    const PRESETS = [
        {
            id: "default",
            name: "iMBerio Default",
            tag: "Stock",
            bg: "#0c0a1a",
            surface: "#151226",
            accent: "#7b5bf5",
            secondary: "#22b365",
            text: "#f4f3ff",
            muted: "#8c89a6",
            radius: 14,
            blur: 16,
            ambientGlow: false,
        },
        {
            id: "oled",
            name: "Pure OLED",
            tag: "Pitch Black",
            bg: "#000000",
            surface: "#0d0d12",
            accent: "#8b5cf6",
            secondary: "#10b981",
            text: "#ffffff",
            muted: "#888898",
            radius: 14,
            blur: 18,
            ambientGlow: true,
        },
        {
            id: "nord",
            name: "Midnight Nord",
            tag: "Arctic",
            bg: "#0d1321",
            surface: "#172033",
            accent: "#38bdf8",
            secondary: "#34d399",
            text: "#f0f7ff",
            muted: "#7f92b0",
            radius: 14,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "crimson",
            name: "Crimson Cinema",
            tag: "Theater",
            bg: "#0b0709",
            surface: "#181014",
            accent: "#e50914",
            secondary: "#f59e0b",
            text: "#fff5f5",
            muted: "#9a7d84",
            radius: 12,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "emerald",
            name: "Emerald Night",
            tag: "Forest",
            bg: "#06100c",
            surface: "#0e1e17",
            accent: "#10b981",
            secondary: "#38bdf8",
            text: "#ecfdf5",
            muted: "#6e9887",
            radius: 14,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "amber",
            name: "Sunset Amber",
            tag: "Warm",
            bg: "#120c09",
            surface: "#201611",
            accent: "#f97316",
            secondary: "#facc15",
            text: "#fff7ed",
            muted: "#a68978",
            radius: 16,
            blur: 16,
            ambientGlow: true,
        },
        {
            id: "sakura",
            name: "Sakura Rose",
            tag: "Plum",
            bg: "#130b15",
            surface: "#211426",
            accent: "#ec4899",
            secondary: "#a855f7",
            text: "#fdf2f8",
            muted: "#a1809f",
            radius: 16,
            blur: 18,
            ambientGlow: true,
        },
        {
            id: "cyber",
            name: "Cyber Neon",
            tag: "Electric",
            bg: "#060916",
            surface: "#0f152b",
            accent: "#06b6d4",
            secondary: "#f43f5e",
            text: "#ecfeff",
            muted: "#7085a8",
            radius: 10,
            blur: 18,
            ambientGlow: true,
        },
    ];

    const ICON_PALETTE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`;
    const ICON_CLOSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;

    let alive = true;
    let drawerOpen = false;
    let activeTab = "presets"; // "presets" | "customize"
    let state = loadState();
    let savedThemes = loadSavedThemes();
    let statusFlash = "";
    let statusTimer = null;
    let navObserver = null;

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { ...DEFAULT_THEME };
            const parsed = JSON.parse(raw);
            return { ...DEFAULT_THEME, ...(parsed && typeof parsed === "object" ? parsed : {}) };
        } catch {
            return { ...DEFAULT_THEME };
        }
    }

    function saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {}
    }

    function loadSavedThemes() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function persistSavedThemes() {
        try {
            localStorage.setItem(SAVED_KEY, JSON.stringify(savedThemes));
        } catch {}
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function hexToRgb(hex) {
        const clean = String(hex || "").replace("#", "").trim();
        const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
        const num = parseInt(full, 16);
        if (Number.isNaN(num)) return "123, 91, 245";
        return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
    }

    function isDefaultState() {
        return (
            state.presetId === "default" &&
            state.bg.toLowerCase() === DEFAULT_THEME.bg &&
            state.surface.toLowerCase() === DEFAULT_THEME.surface &&
            state.accent.toLowerCase() === DEFAULT_THEME.accent &&
            state.secondary.toLowerCase() === DEFAULT_THEME.secondary &&
            state.text.toLowerCase() === DEFAULT_THEME.text &&
            state.muted.toLowerCase() === DEFAULT_THEME.muted &&
            Number(state.radius) === DEFAULT_THEME.radius &&
            !state.ambientGlow
        );
    }

    function applyLiveTheme() {
        const existing = document.getElementById(LIVE_STYLE_ID);
        if (isDefaultState()) {
            if (existing) existing.remove();
            return;
        }

        const style = existing || document.createElement("style");
        style.id = LIVE_STYLE_ID;
        if (!existing) (document.head || document.documentElement).appendChild(style);

        const bg = state.bg;
        const surface = state.surface;
        const accent = state.accent;
        const secondary = state.secondary;
        const text = state.text;
        const muted = state.muted;
        const accentRgb = hexToRgb(accent);
        const surfaceRgb = hexToRgb(surface);
        const bgRgb = hexToRgb(bg);
        const radius = Math.max(0, Math.min(24, Number(state.radius) || 14));
        const blur = Math.max(0, Math.min(28, Number(state.blur) || 16));

        const bgLayer = state.ambientGlow
            ? `radial-gradient(900px 420px at 50% -10%, rgba(${accentRgb}, 0.22), transparent 68%), ${bg}`
            : bg;

        style.textContent = `
            :root, html, body {
                --primary-background-color: ${bg} !important;
                --secondary-background-color: ${surface} !important;
                --modal-background-color: ${surface} !important;
                --primary-accent-color: ${accent} !important;
                --accent-color: ${accent} !important;
                --secondary-accent-color: ${secondary} !important;
                --action-color: ${secondary} !important;
                --primary-foreground-color: ${text} !important;
                --foreground-color-primary: ${text} !important;
                --secondary-foreground-color: ${muted} !important;
                --overlay-color: rgba(${surfaceRgb}, 0.86) !important;
                --surface-background-color: rgba(${surfaceRgb}, 0.72) !important;
                --border-radius: ${radius}px !important;
            }

            html, body,
            [class*="routes-container"],
            [class*="board-container"],
            [class*="discover-container"],
            [class*="library-container"],
            [class*="calendar-container"],
            [class*="meta-details-container"],
            [class*="addons-container"],
            [class*="settings-container"] {
                background: ${bgLayer} !important;
                color: ${text} !important;
            }

            [class*="vertical-nav-bar"] {
                background-color: rgba(${bgRgb}, 0.92) !important;
            }
            [class*="vertical-nav-bar"] [class*="selected"],
            [class*="vertical-nav-bar"] a.active,
            [class*="vertical-nav-bar"] [class*="selected"] svg {
                color: ${accent} !important;
                fill: ${accent} !important;
            }

            [class*="search-bar-container"],
            [class*="select-input-container"],
            [class*="menu-container"],
            [class*="addon-container"],
            [class*="section-container"] [class*="option-container"] {
                background-color: rgba(${surfaceRgb}, 0.88) !important;
                border-radius: ${radius}px !important;
                backdrop-filter: blur(${blur}px) !important;
                -webkit-backdrop-filter: blur(${blur}px) !important;
            }

            [class*="meta-item-container"] [class*="poster-container"] {
                border-radius: ${Math.max(4, radius - 2)}px !important;
            }
            [class*="meta-item-container"]:hover [class*="poster-container"] {
                box-shadow: 0 0 0 2px rgba(${accentRgb}, 0.7), 0 12px 28px rgba(0, 0, 0, 0.45) !important;
            }

            [class*="toggle-container"][class*="checked"],
            [class*="button-container"][class*="primary"],
            [class*="install-button-container"] {
                background-color: ${accent} !important;
            }

            /* Harmonize Popup Panels Cinema Floating Sheet with active Theme Studio colors */
            html.imberio-route-modal-active .route-container:last-child > .route-content {
                background:
                    radial-gradient(620px 210px at 50% 0%, rgba(${accentRgb}, 0.24), transparent 72%),
                    ${surface} !important;
                border-color: rgba(${accentRgb}, 0.28) !important;
            }
        `;
    }

    function flashStatus(msg) {
        statusFlash = msg;
        if (statusTimer) clearTimeout(statusTimer);
        renderDrawer();
        statusTimer = setTimeout(() => {
            statusFlash = "";
            if (drawerOpen) renderDrawer();
        }, 2200);
    }

    function injectNavStyles() {
        if (document.getElementById(BTN_STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = BTN_STYLE_ID;
        st.textContent = `
            #${BTN_WRAP_ID} {
                position: relative;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
                margin-right: 2px;
            }
            .imberio-ts-btn {
                width: 34px;
                height: 34px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                background: transparent;
                color: #636179;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                outline: none;
                transition: color 150ms ease, background-color 150ms ease, transform 120ms ease;
            }
            .imberio-ts-btn:hover,
            .imberio-ts-btn.open {
                color: #e9e6ff;
                background: rgba(255, 255, 255, 0.07);
            }
            .imberio-ts-btn:active {
                transform: scale(0.94);
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function findVisibleNavbarAnchor() {
        const navbars = Array.from(document.querySelectorAll('[class*="horizontal-nav-bar"]'));
        for (let i = navbars.length - 1; i >= 0; i--) {
            const nav = navbars[i];
            const rect = nav.getBoundingClientRect();
            if (rect.width < 80 || rect.height < 16) continue;
            const style = window.getComputedStyle(nav);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const btns =
                nav.querySelector('[class*="buttons-container"]') ||
                nav.querySelector('[class*="menu-button-container"]')?.parentElement;
            if (btns) return btns;
            return nav;
        }
        return null;
    }

    function mountNavButton() {
        if (!alive) return;
        injectNavStyles();
        const anchor = findVisibleNavbarAnchor();
        if (!anchor) return;

        let wrap = document.getElementById(BTN_WRAP_ID);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.id = BTN_WRAP_ID;
            wrap.innerHTML = `<button type="button" class="imberio-ts-btn" id="imberio-ts-btn" title="Theme Studio (Ctrl+Shift+T)" aria-label="Theme Studio">${ICON_PALETTE}</button>`;
            wrap.querySelector("#imberio-ts-btn")?.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleDrawer();
            });
        }

        if (wrap.parentElement !== anchor) {
            const bell = anchor.querySelector("#imberio-notif-bell-wrap");
            if (bell) {
                anchor.insertBefore(wrap, bell);
            } else {
                anchor.insertBefore(wrap, anchor.firstChild);
            }
        }
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.toggle("open", drawerOpen);
    }

    function closeDrawer() {
        if (!drawerOpen) return;
        drawerOpen = false;
        document.getElementById(DRAWER_HOST_ID)?.remove();
        const btn = document.getElementById("imberio-ts-btn");
        if (btn) btn.classList.remove("open");
    }

    function toggleDrawer() {
        if (drawerOpen) closeDrawer();
        else {
            drawerOpen = true;
            renderDrawer();
            const btn = document.getElementById("imberio-ts-btn");
            if (btn) btn.classList.add("open");
        }
    }

    function applyPreset(preset) {
        state = {
            presetId: preset.id,
            bg: preset.bg,
            surface: preset.surface,
            accent: preset.accent,
            secondary: preset.secondary,
            text: preset.text,
            muted: preset.muted,
            radius: preset.radius,
            blur: preset.blur,
            ambientGlow: Boolean(preset.ambientGlow),
        };
        saveState();
        applyLiveTheme();
        renderDrawer();
    }

    function updateField(key, value) {
        state[key] = value;
        state.presetId = "custom";
        saveState();
        applyLiveTheme();
    }

    function renderDrawer() {
        if (!drawerOpen) return;

        let host = document.getElementById(DRAWER_HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = DRAWER_HOST_ID;
            document.body.appendChild(host);
        }
        const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

        const presetCards = PRESETS.map((p) => {
            const isSel = state.presetId === p.id;
            return `
                <button type="button" class="preset-card${isSel ? " active" : ""}" data-preset="${escapeHtml(p.id)}">
                    <div class="swatch-bar">
                        <span style="background:${p.bg}"></span>
                        <span style="background:${p.surface}"></span>
                        <span style="background:${p.accent}"></span>
                        <span style="background:${p.secondary}"></span>
                    </div>
                    <div class="preset-meta">
                        <span class="preset-name">${escapeHtml(p.name)}</span>
                        <span class="preset-tag">${isSel ? "Active" : escapeHtml(p.tag)}</span>
                    </div>
                </button>`;
        }).join("");

        const savedCards = savedThemes.length
            ? `
            <div class="sec-hd"><span>My Saved Themes</span><span>${savedThemes.length}</span></div>
            <div class="saved-list">
                ${savedThemes
                    .map(
                        (t) => `
                    <div class="saved-row${state.presetId === t.id ? " active" : ""}">
                        <button type="button" class="saved-load" data-load-saved="${escapeHtml(t.id)}">
                            <span class="mini-dots">
                                <i style="background:${t.bg}"></i>
                                <i style="background:${t.accent}"></i>
                                <i style="background:${t.secondary}"></i>
                            </span>
                            <span class="saved-name">${escapeHtml(t.name)}</span>
                        </button>
                        <button type="button" class="saved-del" data-del-saved="${escapeHtml(t.id)}" title="Delete">âœ•</button>
                    </div>`
                    )
                    .join("")}
            </div>`
            : "";

        const colorRow = (key, label, sub) => `
            <div class="c-row">
                <div class="c-info">
                    <div class="c-label">${label}</div>
                    <div class="c-sub">${sub}</div>
                </div>
                <div class="c-ctrl">
                    <input type="text" class="hex-in" data-hex="${key}" value="${escapeHtml(state[key])}" maxlength="7" spellcheck="false" />
                    <label class="swatch-pick" style="background:${escapeHtml(state[key])}">
                        <input type="color" data-color="${key}" value="${escapeHtml(state[key])}" />
                    </label>
                </div>
            </div>`;

        shadow.innerHTML = `
            <style>
                :host {
                    all: initial;
                    position: fixed;
                    inset: 0;
                    z-index: 2147483003;
                    pointer-events: none;
                    font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                    -webkit-font-smoothing: antialiased;
                }
                *, *::before, *::after { box-sizing: border-box; }
                @keyframes tsIn {
                    from { opacity: 0; transform: translateX(14px) scale(0.985); }
                    to { opacity: 1; transform: translateX(0) scale(1); }
                }
                .drawer {
                    position: fixed;
                    top: 56px;
                    right: 20px;
                    width: min(392px, calc(100vw - 24px));
                    max-height: calc(100vh - 76px);
                    display: flex;
                    flex-direction: column;
                    border-radius: 20px;
                    background:
                        radial-gradient(340px 140px at 12% 0%, rgba(123, 91, 245, 0.24), transparent 72%),
                        rgba(16, 14, 32, 0.94);
                    backdrop-filter: blur(26px) saturate(1.4);
                    -webkit-backdrop-filter: blur(26px) saturate(1.4);
                    border: 1px solid rgba(167, 139, 250, 0.22);
                    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                    color: #f4f3ff;
                    overflow: hidden;
                    pointer-events: auto;
                    animation: tsIn 180ms cubic-bezier(0.16, 1, 0.3, 1);
                }
                .hd {
                    padding: 16px 18px 12px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                }
                .hd-left { display: flex; align-items: center; gap: 10px; }
                .hd-badge {
                    width: 34px;
                    height: 34px;
                    border-radius: 10px;
                    background: rgba(123, 91, 245, 0.22);
                    border: 1px solid rgba(167, 139, 250, 0.38);
                    color: #d8ccff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .hd-title { font-size: 15px; font-weight: 700; color: #fff; line-height: 1.2; }
                .hd-sub { font-size: 11px; color: rgba(255, 255, 255, 0.48); margin-top: 1px; }
                .close-btn {
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                    color: rgba(255, 255, 255, 0.7);
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    transition: background 140ms ease, color 140ms ease;
                }
                .close-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
                .tabs {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    padding: 0 14px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                }
                .tab {
                    border: 0;
                    border-bottom: 2px solid transparent;
                    margin-bottom: -1px;
                    padding: 9px 6px;
                    background: transparent;
                    color: rgba(255, 255, 255, 0.5);
                    font-size: 12.5px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: color 140ms ease, border-color 140ms ease;
                }
                .tab:hover { color: rgba(255, 255, 255, 0.88); }
                .tab.active { color: #fff; border-bottom-color: #7b5bf5; }
                .body {
                    flex: 1 1 auto;
                    min-height: 0;
                    overflow-y: auto;
                    padding: 14px 16px;
                    display: flex;
                    flex-direction: column;
                    gap: 12px;
                    scrollbar-width: none;
                }
                .body::-webkit-scrollbar { display: none; }
                .sec-hd {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    font-size: 10.5px;
                    font-weight: 800;
                    letter-spacing: 0.07em;
                    text-transform: uppercase;
                    color: rgba(255, 255, 255, 0.42);
                    margin-top: 2px;
                }
                .preset-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 9px;
                }
                .preset-card {
                    padding: 10px;
                    border-radius: 13px;
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    background: rgba(255, 255, 255, 0.03);
                    text-align: left;
                    font-family: inherit;
                    color: inherit;
                    cursor: pointer;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    transition: border-color 150ms ease, background 150ms ease, transform 140ms ease;
                }
                .preset-card:hover {
                    background: rgba(255, 255, 255, 0.06);
                    border-color: rgba(167, 139, 250, 0.4);
                    transform: translateY(-1px);
                }
                .preset-card.active {
                    background: rgba(123, 91, 245, 0.14);
                    border-color: rgba(167, 139, 250, 0.65);
                    box-shadow: 0 6px 18px rgba(123, 91, 245, 0.2);
                }
                .swatch-bar {
                    display: grid;
                    grid-template-columns: 1.4fr 1.2fr 1fr 0.7fr;
                    height: 22px;
                    border-radius: 7px;
                    overflow: hidden;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                }
                .preset-meta { display: flex; flex-direction: column; gap: 1px; }
                .preset-name { font-size: 12.5px; font-weight: 700; color: #fff; }
                .preset-tag { font-size: 10.5px; color: rgba(255, 255, 255, 0.46); }
                .preset-card.active .preset-tag { color: #c7b8ff; font-weight: 600; }

                .saved-list { display: flex; flex-direction: column; gap: 6px; }
                .saved-row {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    padding: 6px 8px;
                    border-radius: 10px;
                    background: rgba(255, 255, 255, 0.035);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                }
                .saved-row.active { border-color: rgba(167, 139, 250, 0.55); background: rgba(123, 91, 245, 0.12); }
                .saved-load {
                    flex: 1;
                    min-width: 0;
                    border: 0;
                    background: transparent;
                    color: #fff;
                    font-family: inherit;
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    cursor: pointer;
                    text-align: left;
                }
                .mini-dots { display: inline-flex; gap: 3px; }
                .mini-dots i { width: 11px; height: 11px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.2); display: block; }
                .saved-name { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .saved-del {
                    border: 0;
                    background: transparent;
                    color: rgba(255, 255, 255, 0.4);
                    cursor: pointer;
                    padding: 2px 6px;
                    border-radius: 6px;
                    font-size: 11px;
                }
                .saved-del:hover { color: #fca5a5; background: rgba(239, 68, 68, 0.16); }

                /* Customize controls */
                .c-group {
                    border-radius: 14px;
                    background: rgba(255, 255, 255, 0.03);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    overflow: hidden;
                }
                .c-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    padding: 10px 12px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.055);
                }
                .c-row:last-child { border-bottom: 0; }
                .c-info { min-width: 0; }
                .c-label { font-size: 12.5px; font-weight: 600; color: #fff; }
                .c-sub { font-size: 10.5px; color: rgba(255, 255, 255, 0.45); margin-top: 1px; }
                .c-ctrl { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
                .hex-in {
                    width: 72px;
                    height: 28px;
                    padding: 0 7px;
                    border-radius: 7px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(0, 0, 0, 0.32);
                    color: rgba(255, 255, 255, 0.88);
                    font-family: ui-monospace, Consolas, monospace;
                    font-size: 11.5px;
                    text-align: center;
                    outline: none;
                }
                .hex-in:focus { border-color: #7b5bf5; }
                .swatch-pick {
                    width: 28px;
                    height: 28px;
                    border-radius: 8px;
                    border: 1px solid rgba(255, 255, 255, 0.22);
                    cursor: pointer;
                    position: relative;
                    overflow: hidden;
                    display: block;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
                }
                .swatch-pick input[type="color"] {
                    position: absolute;
                    inset: -6px;
                    width: 42px;
                    height: 42px;
                    opacity: 0;
                    cursor: pointer;
                }
                .slider-row {
                    padding: 10px 12px;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.055);
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                }
                .slider-row:last-child { border-bottom: 0; }
                .slider-top { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; color: #fff; }
                .slider-val { font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #c7b8ff; }
                input[type="range"] {
                    width: 100%;
                    accent-color: #7b5bf5;
                    cursor: pointer;
                }
                .sw {
                    width: 38px;
                    height: 22px;
                    border-radius: 999px;
                    border: 0;
                    background: rgba(255, 255, 255, 0.15);
                    position: relative;
                    cursor: pointer;
                    transition: background 160ms ease;
                }
                .sw::after {
                    content: "";
                    position: absolute;
                    top: 3px;
                    left: 3px;
                    width: 16px;
                    height: 16px;
                    border-radius: 50%;
                    background: #fff;
                    transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
                }
                .sw.on { background: #7b5bf5; }
                .sw.on::after { transform: translateX(16px); }

                .save-box {
                    display: flex;
                    gap: 7px;
                }
                .save-in {
                    flex: 1;
                    height: 34px;
                    padding: 0 11px;
                    border-radius: 10px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(0, 0, 0, 0.3);
                    color: #fff;
                    font-size: 12px;
                    font-family: inherit;
                    outline: none;
                }
                .save-in:focus { border-color: #7b5bf5; }
                .save-btn {
                    height: 34px;
                    padding: 0 14px;
                    border-radius: 10px;
                    border: 0;
                    background: #7b5bf5;
                    color: #fff;
                    font-size: 12px;
                    font-weight: 700;
                    font-family: inherit;
                    cursor: pointer;
                }
                .save-btn:hover { filter: brightness(1.1); }

                .foot {
                    padding: 11px 16px 14px;
                    border-top: 1px solid rgba(255, 255, 255, 0.07);
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                }
                .foot-left { display: flex; gap: 6px; }
                .f-btn {
                    height: 30px;
                    padding: 0 11px;
                    border-radius: 8px;
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                    color: rgba(255, 255, 255, 0.82);
                    font-size: 11.5px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: background 140ms ease, color 140ms ease;
                }
                .f-btn:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
                .f-btn.reset:hover { background: rgba(239, 68, 68, 0.18); border-color: rgba(248, 113, 113, 0.4); color: #fca5a5; }
                .status {
                    font-size: 11px;
                    font-weight: 600;
                    color: #6ee7b7;
                    text-align: center;
                    padding: 0 16px 6px;
                }
            </style>
            <div class="drawer" id="ts-drawer">
                <div class="hd">
                    <div class="hd-left">
                        <div class="hd-badge">${ICON_PALETTE}</div>
                        <div>
                            <div class="hd-title">Theme Studio</div>
                            <div class="hd-sub">Live custom colors &amp; presets</div>
                        </div>
                    </div>
                    <button type="button" class="close-btn" id="ts-close" title="Close (Esc)">${ICON_CLOSE}</button>
                </div>
                <div class="tabs">
                    <button type="button" class="tab${activeTab === "presets" ? " active" : ""}" data-tab="presets">Presets</button>
                    <button type="button" class="tab${activeTab === "customize" ? " active" : ""}" data-tab="customize">Customize</button>
                </div>
                <div class="body">
                    ${
                        activeTab === "presets"
                            ? `
                            <div class="sec-hd"><span>Curated Presets</span><span>${PRESETS.length}</span></div>
                            <div class="preset-grid">${presetCards}</div>
                            ${savedCards}`
                            : `
                            <div class="sec-hd"><span>Colors</span><span>Live</span></div>
                            <div class="c-group">
                                ${colorRow("accent", "Accent Color", "Buttons, toggles, active glow")}
                                ${colorRow("secondary", "Secondary Accent", "Action & highlight badges")}
                                ${colorRow("bg", "Main Background", "App canvas & pages")}
                                ${colorRow("surface", "Surface & Cards", "Panels, popups & search bar")}
                                ${colorRow("text", "Primary Text", "Headings & titles")}
                                ${colorRow("muted", "Muted Text", "Subtitles & metadata")}
                            </div>
                            <div class="sec-hd"><span>Shape &amp; Atmosphere</span><span>Style</span></div>
                            <div class="c-group">
                                <div class="slider-row">
                                    <div class="slider-top"><span>Corner Roundness</span><span class="slider-val" id="ts-rad-val">${state.radius}px</span></div>
                                    <input type="range" id="ts-rad" min="0" max="24" value="${state.radius}" />
                                </div>
                                <div class="slider-row">
                                    <div class="slider-top"><span>Glass Blur</span><span class="slider-val" id="ts-blur-val">${state.blur}px</span></div>
                                    <input type="range" id="ts-blur" min="0" max="28" value="${state.blur}" />
                                </div>
                                <div class="c-row">
                                    <div class="c-info">
                                        <div class="c-label">Ambient Top Glow</div>
                                        <div class="c-sub">Soft accent aura at top of app</div>
                                    </div>
                                    <button type="button" class="sw${state.ambientGlow ? " on" : ""}" id="ts-glow"></button>
                                </div>
                            </div>
                            <div class="sec-hd"><span>Save As Preset</span><span>Local</span></div>
                            <div class="save-box">
                                <input type="text" class="save-in" id="ts-save-name" placeholder="Name your theme..." maxlength="24" />
                                <button type="button" class="save-btn" id="ts-save-btn">Save</button>
                            </div>`
                    }
                </div>
                ${statusFlash ? `<div class="status">${escapeHtml(statusFlash)}</div>` : ""}
                <div class="foot">
                    <div class="foot-left">
                        <button type="button" class="f-btn" id="ts-export" title="Copy theme JSON">Export</button>
                        <button type="button" class="f-btn" id="ts-import" title="Paste theme JSON">Import</button>
                    </div>
                    <button type="button" class="f-btn reset" id="ts-reset">Reset Default</button>
                </div>
            </div>
        `;

        shadow.getElementById("ts-close")?.addEventListener("click", closeDrawer);

        shadow.querySelectorAll(".tab").forEach((t) => {
            t.addEventListener("click", () => {
                const next = t.getAttribute("data-tab");
                if (next === "presets" || next === "customize") {
                    activeTab = next;
                    renderDrawer();
                }
            });
        });

        shadow.querySelectorAll("[data-preset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-preset");
                const found = PRESETS.find((x) => x.id === id);
                if (found) applyPreset(found);
            });
        });

        shadow.querySelectorAll("[data-load-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-load-saved");
                const found = savedThemes.find((x) => x.id === id);
                if (found) applyPreset(found);
            });
        });

        shadow.querySelectorAll("[data-del-saved]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-del-saved");
                savedThemes = savedThemes.filter((x) => x.id !== id);
                persistSavedThemes();
                renderDrawer();
            });
        });

        shadow.querySelectorAll("[data-color]").forEach((inp) => {
            inp.addEventListener("input", () => {
                const key = inp.getAttribute("data-color");
                const val = inp.value;
                updateField(key, val);
                const swatch = inp.parentElement;
                if (swatch) swatch.style.background = val;
                const hex = shadow.querySelector(`[data-hex="${key}"]`);
                if (hex) hex.value = val;
            });
        });

        shadow.querySelectorAll("[data-hex]").forEach((inp) => {
            const stopKey = (e) => { if (e.key !== "Escape") e.stopPropagation(); };
            inp.addEventListener("keydown", stopKey);
            inp.addEventListener("input", () => {
                const key = inp.getAttribute("data-hex");
                const v = inp.value.trim();
                if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    updateField(key, v);
                    const picker = shadow.querySelector(`[data-color="${key}"]`);
                    if (picker) {
                        picker.value = v;
                        if (picker.parentElement) picker.parentElement.style.background = v;
                    }
                }
            });
        });

        const radIn = shadow.getElementById("ts-rad");
        radIn?.addEventListener("input", () => {
            const v = Number(radIn.value);
            updateField("radius", v);
            const lbl = shadow.getElementById("ts-rad-val");
            if (lbl) lbl.textContent = `${v}px`;
        });

        const blurIn = shadow.getElementById("ts-blur");
        blurIn?.addEventListener("input", () => {
            const v = Number(blurIn.value);
            updateField("blur", v);
            const lbl = shadow.getElementById("ts-blur-val");
            if (lbl) lbl.textContent = `${v}px`;
        });

        shadow.getElementById("ts-glow")?.addEventListener("click", () => {
            updateField("ambientGlow", !state.ambientGlow);
            renderDrawer();
        });

        const saveNameIn = shadow.getElementById("ts-save-name");
        if (saveNameIn) {
            saveNameIn.addEventListener("keydown", (e) => {
                if (e.key !== "Escape") e.stopPropagation();
                if (e.key === "Enter") shadow.getElementById("ts-save-btn")?.click();
            });
        }

        shadow.getElementById("ts-save-btn")?.addEventListener("click", () => {
            const name = (saveNameIn?.value || "").trim() || `Custom ${savedThemes.length + 1}`;
            const id = `saved-${Date.now()}`;
            savedThemes.unshift({ ...state, id, name });
            state.presetId = id;
            persistSavedThemes();
            saveState();
            activeTab = "presets";
            flashStatus(`Saved "${name}"`);
        });

        shadow.getElementById("ts-export")?.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(JSON.stringify(state));
                flashStatus("Theme JSON copied to clipboard!");
            } catch {
                flashStatus("Could not copy to clipboard");
            }
        });

        shadow.getElementById("ts-import")?.addEventListener("click", async () => {
            try {
                const text = await navigator.clipboard.readText();
                const parsed = JSON.parse(text);
                if (parsed && parsed.bg && parsed.accent) {
                    applyPreset({ ...DEFAULT_THEME, ...parsed, id: "custom" });
                    flashStatus("Imported theme from clipboard!");
                } else {
                    flashStatus("Clipboard does not contain a valid theme");
                }
            } catch {
                flashStatus("Copy a Theme Studio JSON first");
            }
        });

        shadow.getElementById("ts-reset")?.addEventListener("click", () => {
            applyPreset(PRESETS[0]);
            flashStatus("Restored iMBerio Default");
        });
    }

    function onKeyDown(e) {
        if (!alive) return;
        if (e.ctrlKey && e.shiftKey && (e.key === "T" || e.key === "t")) {
            e.preventDefault();
            e.stopPropagation();
            toggleDrawer();
            return;
        }
        if (e.key === "Escape" && drawerOpen) {
            e.stopPropagation();
            closeDrawer();
        }
    }

    function onMouseDown(e) {
        if (!drawerOpen) return;
        const target = e.target;
        const wrap = document.getElementById(BTN_WRAP_ID);
        const host = document.getElementById(DRAWER_HOST_ID);
        if (wrap && target && wrap.contains(target)) return;
        if (host && target && (host === target || host.contains(target))) return;
        closeDrawer();
    }

    window.__imberioThemeStudioCleanup = function () {
        alive = false;
        closeDrawer();
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (navObserver) { try { navObserver.disconnect(); } catch {} navObserver = null; }
        window.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("mousedown", onMouseDown);
        document.getElementById(LIVE_STYLE_ID)?.remove();
        document.getElementById(BTN_STYLE_ID)?.remove();
        document.getElementById(BTN_WRAP_ID)?.remove();
    };

    function boot() {
        applyLiveTheme();
        mountNavButton();
        window.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("mousedown", onMouseDown);
        navObserver = new MutationObserver(() => mountNavButton());
        if (document.body) {
            navObserver.observe(document.body, { childList: true, subtree: true });
        }
        window.addEventListener("hashchange", () => setTimeout(mountNavButton, 80));
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

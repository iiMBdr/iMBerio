/**
 * @name Continue Watching Spotlight
 * @description Replaces the Home Spotlight hero banner with your Continue Watching shows & movies, showing a Resume button and live progress bar whenever you are mid-episode or mid-movie.
 * @version 1.1.9
 * @author iiMBdr
 * @default false
 * @changelog Restored native Spotlight when Continue Watching is empty, fixed Watch/Resume Next Up episode link, added multi-language detection, eliminated preload flash, and improved sync.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/ContinueWatchingSpotlight.plugin.js
 */

(function () {
    "use strict";

    const PLUGIN_ID = "ContinueWatchingSpotlight.plugin.js";
    const HOST_ID = "imberio-cw-spotlight-host";
    const STYLE_ID = "imberio-cw-spotlight-global-css";
    const ACTIVE_CLASS = "imberio-cw-spotlight-active";
    const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

    if (typeof window.__imberioCwSpotlightCleanup === "function") {
        try { window.__imberioCwSpotlightCleanup(); } catch {}
    }

    let alive = true;
    let items = [];
    let currentIdx = 0;
    let autoPaused = false;
    let hovered = false;
    let rotateTimer = null;
    let mountDebounce = null;
    let lastItemsSig = "";
    let lastCwDomSig = "";

    const metaCache = new Map(); // "type:imdb" -> { ts, meta }

    const ICON_PLAY = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
    const ICON_INFO = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`;
    const ICON_PREV = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`;
    const ICON_NEXT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
    const ICON_PAUSE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
    const ICON_RESUME_SMALL = `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 19 12 7 20 7 4"/></svg>`;

    function escapeHtml(text) {
        return String(text || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function pad2(n) {
        return String(Number(n || 0)).padStart(2, "0");
    }

    function isBoardRoute() {
        const h = (location.hash || "").split("?")[0].toLowerCase();
        return h === "" || h === "#" || h === "#/" || h === "#/board";
    }

    function safeDecode(val) {
        try {
            return decodeURIComponent(String(val || ""));
        } catch {
            return String(val || "");
        }
    }

    function setSpotlightActive(active) {
        document.documentElement.classList.toggle(ACTIVE_CLASS, Boolean(active));
    }

    function ensureGlobalStyle() {
        if (document.getElementById(STYLE_ID)) return;
        const st = document.createElement("style");
        st.id = STYLE_ID;
        st.textContent = `
            html.${ACTIVE_CLASS} [data-imberio-cw-hidden="1"],
            html.${ACTIVE_CLASS} [class*="board-content-"] > [class*="spotlight" i]:not(#${HOST_ID}),
            html.${ACTIVE_CLASS} [class*="board-container-"] [class*="spotlight-container" i]:not(#${HOST_ID}),
            html.${ACTIVE_CLASS} [class*="board-content-"] > [class*="hero" i]:not(#${HOST_ID}) {
                display: none !important;
                visibility: hidden !important;
                height: 0 !important;
                min-height: 0 !important;
                max-height: 0 !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: hidden !important;
                pointer-events: none !important;
            }
            #${HOST_ID} {
                display: block;
                width: 100%;
                flex: 0 0 auto;
                position: relative;
                z-index: 2;
                margin-bottom: 12px;
            }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function readLibraryMap() {
        const map = new Map();
        const parseStore = (key) => {
            try {
                const raw = localStorage.getItem(key);
                if (!raw) return;
                const parsed = JSON.parse(raw);
                const list = Array.isArray(parsed?.items)
                    ? parsed.items
                    : parsed?.items && typeof parsed.items === "object"
                      ? Object.values(parsed.items)
                      : [];
                for (const it of list) {
                    if (!it || !it._id || it.removed) continue;
                    const id = String(it._id);
                    const prev = map.get(id);
                    if (!prev) {
                        map.set(id, it);
                    } else {
                        const prevT = prev._mtime ? Date.parse(prev._mtime) || 0 : 0;
                        const nextT = it._mtime ? Date.parse(it._mtime) || 0 : 0;
                        if (nextT >= prevT) map.set(id, it);
                    }
                }
            } catch {}
        };
        parseStore("library");
        parseStore("library_recent");
        return map;
    }

    function parseVideoId(videoId) {
        const raw = safeDecode(videoId);
        const parts = raw.split(":");
        if (parts.length === 3 && /^kitsu$/i.test(parts[0])) {
            const ep = Number(parts[2]);
            if (Number.isFinite(ep) && ep > 0) {
                return { season: 0, episode: ep };
            }
            return null;
        }
        if (parts.length >= 3) {
            const s = Number(parts[parts.length - 2]);
            const e = Number(parts[parts.length - 1]);
            if (Number.isFinite(s) && Number.isFinite(e) && e > 0) {
                return { season: s, episode: e };
            }
        }
        return null;
    }

    function findActiveBoardContent() {
        const containers = Array.from(document.querySelectorAll('[class*="board-content-"]'));
        for (let i = containers.length - 1; i >= 0; i--) {
            const el = containers[i];
            if (!el || !el.isConnected) continue;
            const cs = window.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            const rect = el.getBoundingClientRect();
            if (rect.width > 200 && rect.height > 100) return el;
        }
        return null;
    }

    function getCwRowLinks(cwRow) {
        if (!cwRow) return [];
        return Array.from(cwRow.querySelectorAll('a[href^="#/detail/"]')).filter(
            (a) => !a.closest('[data-imberio-bcs-clone="1"]')
        );
    }

    function computeCwDomSignature(cwRow) {
        const links = getCwRowLinks(cwRow);
        if (!links.length) return "";
        return links
            .map((a) => {
                const href = a.getAttribute("href") || "";
                const prog = a.querySelector('[class*="progress-bar-"] [style*="width"]');
                const w = prog ? String(prog.getAttribute("style") || "").trim() : "";
                return `${href}@${w}`;
            })
            .join("|");
    }

    function findContinueWatchingRow(boardContent) {
        if (!boardContent) return null;

        // 1. Primary: Stremio 5.1 hash-safe class (works in ALL languages: Arabic, English, Spanish, French, etc.)
        const classMatches = Array.from(boardContent.querySelectorAll('[class*="continue-watching-row-"]'));
        for (const el of classMatches) {
            if (el.id === HOST_ID || el.closest(`#${HOST_ID}`)) continue;
            return el;
        }

        // 2. Fallback: leaf text match (English/localized fallback without fragile row-title rejection)
        const candidates = boardContent.querySelectorAll("div, span, h1, h2, h3, p");
        for (const el of candidates) {
            if (el.id === HOST_ID || el.closest(`#${HOST_ID}`)) continue;
            if (el.children.length > 0) continue;
            const txt = (el.textContent || "").trim();
            if (!/^continue\s+watching$/i.test(txt)) continue;

            // Prefer stopping at the nearest board-row / meta-row ancestor
            const directRow = el.closest('[class*="board-row-"], [class*="meta-row-"]');
            if (directRow && boardContent.contains(directRow) && directRow !== boardContent) {
                return directRow;
            }

            // Otherwise climb up and stop at the first single-row container with detail links
            let row = el.parentElement;
            for (let depth = 0; depth < 6 && row && row !== boardContent; depth++, row = row.parentElement) {
                const nestedRows = row.querySelectorAll('[class*="board-row-"], [class*="meta-row-"]');
                if (nestedRows.length > 1) return null;
                if (getCwRowLinks(row).length > 0) {
                    return row;
                }
            }
        }
        return null;
    }

    function findNativeSpotlights(boardContent, cwRow) {
        if (!boardContent) return [];
        const found = new Set();

        const isRowOrForeignWidget = (el) => {
            if (!el || el.id === HOST_ID || el === cwRow) return true;
            const cls = typeof el.className === "string" ? el.className : "";
            if (/meta-row-|board-row-|continue-watching-/i.test(cls)) return true;
            if (el.id && /^imberio-/i.test(el.id)) return true;
            if (el.hasAttribute("data-imberio-widget")) return true;
            return false;
        };

        // 1. Explicit Stremio spotlight/hero direct children inside boardContent
        boardContent.querySelectorAll('[class*="spotlight-"], [class*="spotlight-container" i], [class*="board-hero" i]').forEach((el) => {
            if (el.id === HOST_ID || el.closest(`#${HOST_ID}`)) return;
            if (cwRow && (el === cwRow || cwRow.contains(el) || el.contains(cwRow))) return;
            let top = el;
            while (top.parentElement && top.parentElement !== boardContent) {
                top = top.parentElement;
            }
            if (top.parentElement === boardContent && !isRowOrForeignWidget(top)) {
                found.add(top);
            }
        });

        // 2. Structural fallback: a direct child of boardContent that is NOT a row/widget and contains
        //    both hero artwork/carousel indicators AND a primary Watch/detail CTA without "See All".
        Array.from(boardContent.children).forEach((child) => {
            if (isRowOrForeignWidget(child)) return;
            if (cwRow && (child.contains(cwRow) || cwRow.contains(child))) return;
            if (child.querySelector('a[href^="#/discover/"]')) return;
            const hasHeroMedia = Boolean(
                child.querySelector('img[class*="background" i], [class*="carousel" i], [class*="slide" i], [class*="indicator" i]')
            );
            const hasDetailCta = Boolean(child.querySelector('a[href^="#/detail/"], button'));
            if (hasHeroMedia && hasDetailCta) {
                found.add(child);
            }
        });

        return Array.from(found);
    }

    function buildItemFromData(id, type, libItem, domTitle, domHref, domVideoId, domPoster) {
        const st = libItem?.state || {};
        const libVideoId = safeDecode(st.video_id || "");
        const nextUpVideoId = safeDecode(domVideoId || "");
        const effectiveVideoId = nextUpVideoId || libVideoId;
        const epNums = type !== "movie" ? parseVideoId(effectiveVideoId) : null;

        // If Stremio's CW card points to a newer Next Up episode than libItem.state.video_id,
        // the previous episode finished — show Watch for the Next Up episode instead of stale Resume!
        const isNextUpNewEp = Boolean(nextUpVideoId && libVideoId && nextUpVideoId !== libVideoId);

        const timeOffset = isNextUpNewEp ? 0 : Number(st.timeOffset || 0);
        const duration = isNextUpNewEp ? 0 : Number(st.duration || 0);

        const progressRatio = duration > 0 ? timeOffset / duration : 0;
        const isPaused =
            !isNextUpNewEp &&
            ((duration > 0 && timeOffset >= 15000 && progressRatio < 0.92) ||
                (duration === 0 && timeOffset >= 30000));
        const progressPct =
            !isNextUpNewEp && duration > 0 && timeOffset > 0
                ? Math.min(99, Math.max(2, Math.round(progressRatio * 100)))
                : 0;
        const remainingMin =
            isPaused && duration > timeOffset
                ? Math.max(1, Math.round((duration - timeOffset) / 60000))
                : 0;

        const imdb = /^tt\d+$/i.test(id) ? id : "";
        let playHref = domHref || `#/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;
        if (type !== "movie" && effectiveVideoId) {
            if (nextUpVideoId) {
                // Trust Stremio's exact Next Up episode href (normalized)
                playHref = domHref || `#/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}/${encodeURIComponent(nextUpVideoId)}`;
            } else if (!safeDecode(playHref).includes(effectiveVideoId)) {
                playHref = `#/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}/${encodeURIComponent(effectiveVideoId)}`;
            }
        }
        const detailsHref = `#/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;

        return {
            id,
            imdb,
            type,
            name: libItem?.name || domTitle || id,
            poster: libItem?.poster || domPoster || (imdb ? `https://images.metahub.space/poster/medium/${imdb}/img` : ""),
            background: libItem?.background || (imdb ? `https://images.metahub.space/background/large/${imdb}/img` : "") || domPoster || "",
            logo: libItem?.logo || (imdb ? `https://images.metahub.space/logo/medium/${imdb}/img` : ""),
            videoId: effectiveVideoId,
            season: epNums?.season || 0,
            episode: epNums?.episode || 0,
            timeOffset,
            duration,
            isPaused,
            progressPct,
            remainingMin,
            playHref,
            detailsHref,
            lastWatched: st.lastWatched || libItem?._mtime || "",
            meta: null,
        };
    }

    function collectContinueWatchingItems(boardContent, cwRowOverride) {
        const libMap = readLibraryMap();
        const cwRow = cwRowOverride || findContinueWatchingRow(boardContent);
        const out = [];
        const seen = new Set();

        // STRICTLY use the exact ordered items currently in Stremio's own "Continue watching" row
        if (cwRow) {
            const links = getCwRowLinks(cwRow);
            for (const a of links) {
                const href = a.getAttribute("href") || "";
                const m = href.match(/^#\/detail\/([^/?#]+)\/([^/?#]+)(?:\/([^/?#]+))?/i);
                if (!m) continue;
                const type = safeDecode(m[1]).toLowerCase();
                const id = safeDecode(m[2]);
                const domVideoId = m[3] ? safeDecode(m[3]) : "";
                if (!id || seen.has(id)) continue;
                seen.add(id);

                const libItem = libMap.get(id) || null;
                const cardRoot = a.closest('[class*="meta-item-"]') || a;
                const titleEl = a.querySelector('[class*="title-"]') || cardRoot.querySelector('[class*="title-"]');
                const domTitle = (titleEl?.textContent || a.getAttribute("title") || "").trim();
                const imgEl = a.querySelector('img[src]') || cardRoot.querySelector('img[src]');
                const domPoster = imgEl ? imgEl.getAttribute("src") || "" : "";

                const built = buildItemFromData(id, type, libItem, domTitle, href, domVideoId, domPoster);
                const domProg = a.querySelector('[class*="progress-bar-"] [style*="width"]');
                if (domProg && !built.isPaused) {
                    const wm = String(domProg.getAttribute("style") || "").match(/width:\s*([\d.]+)%/i);
                    const pct = wm ? Math.round(Number(wm[1])) : 0;
                    if (pct > 1 && pct < 95) {
                        built.isPaused = true;
                        built.progressPct = pct;
                    }
                }
                out.push(built);
            }
        }

        return out;
    }

    function applyCachedMeta(item) {
        if (!item || !item.imdb) return false;
        const key = `${item.type}:${item.imdb}`;
        const cached = metaCache.get(key);
        if (cached && Date.now() - cached.ts < 30 * 60 * 1000 && cached.meta) {
            const meta = cached.meta;
            item.meta = meta;
            if (meta.background) item.background = meta.background;
            if (meta.logo) item.logo = meta.logo;
            if (meta.name && (!item.name || item.name === item.id)) item.name = meta.name;
            return true;
        }
        return false;
    }

    async function enrichItemMeta(item) {
        if (!alive || !item || !item.imdb) return;
        const key = `${item.type}:${item.imdb}`;
        if (applyCachedMeta(item)) {
            if (items[currentIdx] && items[currentIdx].id === item.id) {
                renderSpotlight();
            }
            return;
        }
        try {
            const metaType = item.type === "movie" ? "movie" : "series";
            const resp = await fetch(`${CINEMETA_BASE}/meta/${metaType}/${encodeURIComponent(item.imdb)}.json`);
            if (!alive || !resp.ok) return;
            const data = await resp.json();
            if (!alive) return;
            const meta = data?.meta || null;
            if (meta) {
                metaCache.set(key, { ts: Date.now(), meta });
                item.meta = meta;
                if (meta.background) item.background = meta.background;
                if (meta.logo) item.logo = meta.logo;
                if (meta.name && (!item.name || item.name === item.id)) item.name = meta.name;
                // Only re-render if this item is currently the active slide (prevents preload flash)
                if (items[currentIdx] && items[currentIdx].id === item.id) {
                    renderSpotlight();
                }
            }
        } catch {}
    }

    function getShadowStyles() {
        return `
            :host {
                all: initial;
                display: block;
                width: 100%;
                font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                color: #ffffff;
                -webkit-font-smoothing: antialiased;
            }
            *, *::before, *::after { box-sizing: border-box; }
            .hero {
                position: relative;
                width: 100%;
                height: clamp(490px, 60vh, 620px);
                overflow: hidden;
                display: flex;
                align-items: flex-end;
                user-select: none;
                background: transparent;
            }
            .bg-stage {
                position: absolute;
                inset: 0;
                pointer-events: none;
                -webkit-mask-image:
                    linear-gradient(180deg, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0.88) 18%, #000 28%, #000 56%, rgba(0, 0, 0, 0.45) 78%, transparent 100%),
                    linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.45) 6%, #000 20%, #000 84%, rgba(0, 0, 0, 0.5) 94%, transparent 100%);
                -webkit-mask-composite: source-in;
                mask-image:
                    linear-gradient(180deg, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0.88) 18%, #000 28%, #000 56%, rgba(0, 0, 0, 0.45) 78%, transparent 100%),
                    linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.45) 6%, #000 20%, #000 84%, rgba(0, 0, 0, 0.5) 94%, transparent 100%);
                mask-composite: intersect;
            }
            .bg-img {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                object-fit: cover;
                object-position: center 22%;
                transform: scale(1.02);
                transition: opacity 0.45s ease;
                animation: bgFade 360ms ease-out;
            }
            @keyframes bgFade {
                from { opacity: 0.2; transform: scale(1.04); }
                to { opacity: 1; transform: scale(1.02); }
            }
            .scrim-left {
                position: absolute;
                inset: 0;
                background:
                    linear-gradient(180deg, rgba(9, 8, 18, 0.86) 0%, rgba(9, 8, 18, 0.52) 14%, rgba(9, 8, 18, 0.16) 28%, transparent 42%),
                    radial-gradient(ellipse 88% 82% at 52% 48%, transparent 44%, rgba(9, 8, 18, 0.42) 76%, rgba(9, 8, 18, 0.82) 100%),
                    radial-gradient(75% 90% at 14% 72%, rgba(10, 9, 20, 0.72) 0%, rgba(10, 9, 20, 0.35) 52%, transparent 82%);
                pointer-events: none;
            }
            .content {
                position: relative;
                z-index: 3;
                width: 100%;
                padding: 0 56px 56px;
                display: flex;
                align-items: flex-end;
                justify-content: space-between;
                gap: 32px;
            }
            .left {
                max-width: 580px;
                display: flex;
                flex-direction: column;
                gap: 14px;
                animation: slideIn 260ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            @keyframes slideIn {
                from { opacity: 0; transform: translateY(8px); }
                to { opacity: 1; transform: translateY(0); }
            }
            .kicker-row {
                display: flex;
                align-items: center;
                gap: 8px;
                flex-wrap: wrap;
            }
            .kicker-pill {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 4px 10px;
                border-radius: 999px;
                background: rgba(123, 91, 245, 0.24);
                border: 1px solid rgba(167, 139, 250, 0.45);
                color: #e9d5ff;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.04em;
                text-transform: uppercase;
            }
            .kicker-dot {
                width: 6px;
                height: 6px;
                border-radius: 50%;
                background: #a78bfa;
                box-shadow: 0 0 8px rgba(167, 139, 250, 0.85);
            }
            .kicker-ep {
                font-size: 12.5px;
                font-weight: 600;
                color: rgba(255, 255, 255, 0.82);
            }
            .logo {
                max-width: 340px;
                max-height: 92px;
                width: auto;
                height: auto;
                object-fit: contain;
                object-position: left center;
                filter: drop-shadow(0 6px 24px rgba(0, 0, 0, 0.65));
                display: block;
            }
            .title-fallback {
                font-size: clamp(30px, 3.6vw, 46px);
                font-weight: 800;
                letter-spacing: -0.025em;
                line-height: 1.08;
                color: #ffffff;
                text-shadow: 0 4px 20px rgba(0, 0, 0, 0.65);
            }
            .meta-row {
                display: flex;
                align-items: center;
                gap: 12px;
                flex-wrap: wrap;
                font-size: 13.5px;
                font-weight: 600;
                color: rgba(255, 255, 255, 0.86);
            }
            .imdb-badge {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                font-weight: 700;
                color: #ffffff;
            }
            .imdb-tag {
                padding: 1px 6px;
                border-radius: 4px;
                background: #f5c518;
                color: #111111;
                font-size: 11px;
                font-weight: 900;
                letter-spacing: -0.02em;
            }
            .genres {
                color: rgba(255, 255, 255, 0.62);
                font-weight: 500;
            }
            .desc {
                font-size: 14px;
                line-height: 1.55;
                color: rgba(255, 255, 255, 0.78);
                display: -webkit-box;
                -webkit-line-clamp: 3;
                -webkit-box-orient: vertical;
                overflow: hidden;
                text-shadow: 0 2px 10px rgba(0, 0, 0, 0.55);
            }
            .prog-wrap {
                display: flex;
                align-items: center;
                gap: 12px;
                max-width: 340px;
            }
            .prog-track {
                flex: 1;
                height: 5px;
                border-radius: 99px;
                background: rgba(255, 255, 255, 0.18);
                overflow: hidden;
            }
            .prog-fill {
                height: 100%;
                border-radius: 99px;
                background: linear-gradient(90deg, #7b5bf5, #a78bfa);
                box-shadow: 0 0 10px rgba(123, 91, 245, 0.65);
            }
            .prog-lbl {
                font-size: 12px;
                font-weight: 600;
                color: rgba(255, 255, 255, 0.72);
                white-space: nowrap;
            }
            .acts {
                display: flex;
                align-items: center;
                gap: 12px;
                margin-top: 4px;
            }
            .btn-primary {
                height: 46px;
                padding: 0 28px;
                border-radius: 999px;
                border: 0;
                background: #7b5bf5;
                color: #ffffff;
                font-size: 15px;
                font-weight: 700;
                font-family: inherit;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 9px;
                box-shadow: 0 8px 26px rgba(123, 91, 245, 0.42);
                transition: background 0.16s ease, transform 0.12s ease;
                outline: none;
            }
            .btn-primary:hover {
                background: #8b6df7;
            }
            .btn-primary:active {
                transform: scale(0.97);
            }
            .btn-circle {
                width: 46px;
                height: 46px;
                border-radius: 50%;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.1);
                backdrop-filter: blur(8px);
                color: #ffffff;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                transition: background 0.16s ease, border-color 0.16s ease;
                outline: none;
            }
            .btn-circle:hover {
                background: rgba(255, 255, 255, 0.2);
                border-color: rgba(255, 255, 255, 0.28);
            }

            /* Carousel controls (bottom right — matches Stremio Spotlight) */
            .controls {
                display: flex;
                align-items: center;
                gap: 10px;
                flex: 0 0 auto;
                padding-bottom: 6px;
            }
            .ctrl-btn {
                width: 34px;
                height: 34px;
                border-radius: 50%;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: rgba(255, 255, 255, 0.08);
                backdrop-filter: blur(8px);
                color: rgba(255, 255, 255, 0.85);
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                transition: background 0.15s ease, color 0.15s ease;
                outline: none;
            }
            .ctrl-btn:hover {
                background: rgba(255, 255, 255, 0.2);
                color: #ffffff;
            }
            .dots {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 4px;
                max-width: min(360px, 42vw);
                overflow-x: auto;
                scrollbar-width: none;
            }
            .dots::-webkit-scrollbar {
                display: none;
            }
            .dot {
                flex: 0 0 auto;
                width: 18px;
                height: 4px;
                border-radius: 99px;
                border: 0;
                padding: 0;
                background: rgba(255, 255, 255, 0.24);
                cursor: pointer;
                transition: width 0.2s ease, background 0.2s ease;
                outline: none;
            }
            .dots-count {
                font-size: 11.5px;
                font-weight: 600;
                color: rgba(255, 255, 255, 0.62);
                white-space: nowrap;
                padding: 0 2px;
            }
            .dot:hover {
                background: rgba(255, 255, 255, 0.5);
            }
            .dot.active {
                width: 28px;
                background: #ffffff;
            }
            @media (max-width: 820px) {
                .content { padding: 0 24px 32px; flex-direction: column; align-items: flex-start; }
            }
        `;
    }

    function renderSpotlight() {
        const host = document.getElementById(HOST_ID);
        if (!host || !host.shadowRoot) return;
        if (!items.length) {
            host.style.display = "none";
            return;
        }
        host.style.display = "block";
        if (currentIdx >= items.length) currentIdx = 0;
        const item = items[currentIdx];
        const meta = item.meta || {};

        const year = meta.releaseInfo ? String(meta.releaseInfo).slice(0, 9) : meta.year ? String(meta.year) : "";
        const runtime = meta.runtime || "";
        const imdbRating = meta.imdbRating ? String(meta.imdbRating) : "";
        const genres = Array.isArray(meta.genres) ? meta.genres.slice(0, 3).join(", ") : "";

        // Match exact episode metadata if paused on a specific series episode
        let epTitle = "";
        let epOverview = "";
        if (item.type !== "movie" && item.episode > 0 && Array.isArray(meta.videos)) {
            const vid = meta.videos.find((v) =>
                item.season > 0
                    ? Number(v.season) === item.season && Number(v.episode) === item.episode
                    : Number(v.episode) === item.episode
            );
            if (vid) {
                epTitle = vid.name || vid.title || "";
                epOverview = vid.overview || "";
            }
        }
        const desc = epOverview || meta.description || "";
        const epCode =
            item.type !== "movie" && item.episode > 0
                ? item.season > 0
                    ? `S${pad2(item.season)}E${pad2(item.episode)}`
                    : `EP ${pad2(item.episode)}`
                : "";
        const primaryLabel = item.isPaused ? "Resume" : "Watch";
        const bgUrl = item.background || item.poster;

        const serializeCwItem = (it) =>
            escapeHtml(
                JSON.stringify({
                    type: it.type === "movie" ? "movie" : "series",
                    id: it.id || it.imdb || "",
                    imdbId: it.imdb && /^tt\d{6,9}$/i.test(it.imdb) ? it.imdb.toLowerCase() : null,
                    title: it.name || it.id || "",
                    poster: it.poster || it.background || "",
                })
            );

        const shadow = host.shadowRoot;
        shadow.innerHTML = `
            <style>${getShadowStyles()}</style>
            <div class="hero" id="cw-hero" data-cw-item="${serializeCwItem(item)}">
                <div class="bg-stage">
                    ${bgUrl ? `<img class="bg-img" src="${escapeHtml(bgUrl)}" alt="" />` : ""}
                    <div class="scrim-left"></div>
                </div>
                <div class="content">
                    <div class="left">
                        ${
                            epCode
                                ? `<div class="kicker-row"><span class="kicker-ep">${escapeHtml(epCode)}${epTitle ? ` · ${escapeHtml(epTitle)}` : ""}</span></div>`
                                : ""
                        }
                        ${
                            item.logo
                                ? `<img class="logo" id="cw-logo" src="${escapeHtml(item.logo)}" alt="${escapeHtml(item.name)}" />`
                                : `<div class="title-fallback">${escapeHtml(item.name)}</div>`
                        }
                        <div class="meta-row">
                            ${year ? `<span>${escapeHtml(year)}</span>` : ""}
                            ${runtime ? `<span>${escapeHtml(runtime)}</span>` : ""}
                            ${imdbRating ? `<span class="imdb-badge">${escapeHtml(imdbRating)} <span class="imdb-tag">IMDb</span></span>` : ""}
                            ${genres ? `<span class="genres">${escapeHtml(genres)}</span>` : ""}
                        </div>
                        ${desc ? `<div class="desc">${escapeHtml(desc)}</div>` : ""}
                        ${
                            item.isPaused && item.progressPct > 0
                                ? `<div class="prog-wrap">
                                    <div class="prog-track"><div class="prog-fill" style="width:${item.progressPct}%"></div></div>
                                    <span class="prog-lbl">${item.remainingMin > 0 ? `${item.remainingMin}m left` : `${item.progressPct}%`}</span>
                                </div>`
                                : ""
                        }
                        <div class="acts">
                            <button type="button" class="btn-primary" data-cw-play="1">${ICON_PLAY}<span>${primaryLabel}</span></button>
                            <button type="button" class="btn-circle" data-cw-details="1" title="Details">${ICON_INFO}</button>
                        </div>
                    </div>
                    ${
                        items.length > 1
                            ? `<div class="controls">
                                <button type="button" class="ctrl-btn" data-cw-prev="1" title="Previous">${ICON_PREV}</button>
                                <div class="dots" id="cw-dots">
                                    ${items
                                        .map(
                                            (it, idx) =>
                                                `<button type="button" class="dot ${idx === currentIdx ? "active" : ""}" data-cw-dot="${idx}" data-cw-item="${serializeCwItem(it)}" title="${escapeHtml(it.name)}"></button>`
                                        )
                                        .join("")}
                                </div>
                                ${items.length > 12 ? `<span class="dots-count">${currentIdx + 1}/${items.length}</span>` : ""}
                                <button type="button" class="ctrl-btn" data-cw-next="1" title="Next">${ICON_NEXT}</button>
                                <button type="button" class="ctrl-btn" data-cw-pause="1" title="${autoPaused ? "Resume auto-rotate" : "Pause auto-rotate"}">${autoPaused ? ICON_RESUME_SMALL : ICON_PAUSE}</button>
                            </div>`
                            : ""
                    }
                </div>
            </div>
        `;

        // Fallback to clean title text if logo image fails to load
        const logoImg = shadow.getElementById("cw-logo");
        if (logoImg) {
            logoImg.addEventListener("error", () => {
                const div = document.createElement("div");
                div.className = "title-fallback";
                div.textContent = item.name;
                logoImg.replaceWith(div);
            });
        }

        // Keep active dot centered inside scrollable .dots bar without scrolling the page
        const dotsWrap = shadow.getElementById("cw-dots");
        const activeDot = dotsWrap?.querySelector(".dot.active");
        if (dotsWrap && activeDot && dotsWrap.scrollWidth > dotsWrap.clientWidth) {
            const targetLeft = activeDot.offsetLeft - dotsWrap.clientWidth / 2 + activeDot.offsetWidth / 2;
            dotsWrap.scrollLeft = Math.max(0, targetLeft);
        }

        const goToSlide = (nextIdx) => {
            if (!items.length) return;
            currentIdx = ((nextIdx % items.length) + items.length) % items.length;
            const active = items[currentIdx];
            const hadCache = applyCachedMeta(active);
            renderSpotlight();
            if (!hadCache && !active.meta) {
                void enrichItemMeta(active);
            }
        };

        shadow.querySelector("[data-cw-play]")?.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            location.hash = item.playHref;
        });
        shadow.querySelector("[data-cw-details]")?.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            location.hash = item.detailsHref;
        });
        shadow.querySelector("[data-cw-prev]")?.addEventListener("click", (e) => {
            e.stopPropagation();
            goToSlide(currentIdx - 1);
        });
        shadow.querySelector("[data-cw-next]")?.addEventListener("click", (e) => {
            e.stopPropagation();
            goToSlide(currentIdx + 1);
        });
        shadow.querySelector("[data-cw-pause]")?.addEventListener("click", (e) => {
            e.stopPropagation();
            autoPaused = !autoPaused;
            renderSpotlight();
        });
        shadow.querySelectorAll("[data-cw-dot]").forEach((dot) => {
            dot.addEventListener("click", (e) => {
                e.stopPropagation();
                const idx = Number(dot.getAttribute("data-cw-dot"));
                if (Number.isFinite(idx) && idx >= 0 && idx < items.length) {
                    goToSlide(idx);
                }
            });
        });
    }

    function isContextMenuOpen() {
        return Boolean(
            document.getElementById("imberio-context-menu") ||
                document.querySelector('[class*="context-menu-"]')
        );
    }

    function startAutoRotate() {
        if (rotateTimer) return;
        rotateTimer = setInterval(() => {
            if (!alive || document.hidden || autoPaused || hovered || isContextMenuOpen() || !isBoardRoute() || items.length < 2) return;
            currentIdx = (currentIdx + 1) % items.length;
            const active = items[currentIdx];
            const hadCache = applyCachedMeta(active);
            renderSpotlight();
            if (!hadCache && !active.meta) {
                void enrichItemMeta(active);
            }
        }, 8000);
    }

    function syncSpotlight() {
        if (!alive) return;
        ensureGlobalStyle();

        if (!isBoardRoute()) {
            const cleanHash = (location.hash || "").split("?")[0].toLowerCase();
            const isPopupRoute =
                cleanHash === "#/settings" ||
                cleanHash.startsWith("#/settings/") ||
                cleanHash === "#/addons" ||
                cleanHash.startsWith("#/addons/");
            if (
                isPopupRoute &&
                (window.__imberioPopupPanelsEnabled ||
                    document.documentElement.classList.contains("imberio-route-modal-active"))
            ) {
                // Keep the Spotlight hero alive on the underlying Home board behind Popup Panels
                return;
            }
            hovered = false;
            setSpotlightActive(false);
            document.getElementById(HOST_ID)?.remove();
            return;
        }

        const boardContent = findActiveBoardContent();
        if (!boardContent) return;

        const cwRow = findContinueWatchingRow(boardContent);
        const nativeSpots = findNativeSpotlights(boardContent, cwRow);
        const nextItems = collectContinueWatchingItems(boardContent, cwRow);
        lastCwDomSig = computeCwDomSignature(cwRow);

        // If user has 0 Continue Watching items, cleanly restore Stremio's native Spotlight & row
        if (!nextItems.length) {
            items = [];
            lastItemsSig = "";
            currentIdx = 0;
            hovered = false;
            setSpotlightActive(false);
            boardContent.querySelectorAll('[data-imberio-cw-hidden="1"]').forEach((el) => {
                el.removeAttribute("data-imberio-cw-hidden");
            });
            nativeSpots.forEach((el) => el.removeAttribute("data-imberio-cw-hidden"));
            if (cwRow) cwRow.removeAttribute("data-imberio-cw-hidden");
            document.getElementById(HOST_ID)?.remove();
            return;
        }

        nativeSpots.forEach((el) => el.setAttribute("data-imberio-cw-hidden", "1"));
        if (cwRow) cwRow.setAttribute("data-imberio-cw-hidden", "1");

        let host = document.getElementById(HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = HOST_ID;
            host.attachShadow({ mode: "open" });
            // Bind hover on persistent host so shadow.innerHTML re-renders never trap hovered = true
            host.addEventListener("mouseenter", () => { hovered = true; });
            host.addEventListener("mouseleave", () => { hovered = false; });
        }
        if (host.parentElement !== boardContent || boardContent.firstElementChild !== host) {
            boardContent.insertBefore(host, boardContent.firstChild);
        }
        setSpotlightActive(true);

        // Preserve already-fetched Cinemeta metadata across refreshes
        const sig = nextItems.map((x) => `${x.id}:${x.videoId}:${x.isPaused}:${x.progressPct}`).join("|");
        if (sig !== lastItemsSig || !host.shadowRoot?.querySelector(".hero")) {
            const oldById = new Map(items.map((x) => [x.id, x]));
            nextItems.forEach((it) => {
                const prev = oldById.get(it.id);
                if (prev?.meta) {
                    it.meta = prev.meta;
                    if (prev.background) it.background = prev.background;
                    if (prev.logo) it.logo = prev.logo;
                } else {
                    applyCachedMeta(it);
                }
            });
            items = nextItems;
            lastItemsSig = sig;
            if (currentIdx >= items.length) currentIdx = 0;
            renderSpotlight();
            // Enrich active slide + silently preload next slides from Cinemeta (without flashing active slide)
            items.slice(0, 4).forEach((it) => {
                if (!it.meta) void enrichItemMeta(it);
            });
        }

        startAutoRotate();
    }

    function scheduleSync() {
        if (!alive || mountDebounce) return;
        mountDebounce = setTimeout(() => {
            mountDebounce = null;
            syncSpotlight();
        }, 160);
    }

    const observer = new MutationObserver(() => {
        if (!alive || mountDebounce || !isBoardRoute()) return;
        const board = findActiveBoardContent();
        if (!board) return;
        const host = document.getElementById(HOST_ID);
        const cwRow = findContinueWatchingRow(board);
        const domSig = computeCwDomSignature(cwRow);
        const cwListChanged = domSig !== lastCwDomSig;
        const hasUnhiddenNativeSpot =
            items.length > 0 &&
            findNativeSpotlights(board, cwRow).some((el) => el.getAttribute("data-imberio-cw-hidden") !== "1");
        const hasUnhiddenCwRow = Boolean(cwRow && items.length > 0 && cwRow.getAttribute("data-imberio-cw-hidden") !== "1");
        const needsHost = items.length > 0 && (!host || host.parentElement !== board);
        const staleHost = items.length === 0 && Boolean(host);
        if (cwListChanged || needsHost || staleHost || hasUnhiddenNativeSpot || hasUnhiddenCwRow) {
            scheduleSync();
        }
    });

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === PLUGIN_ID && e.detail.loaded === false) {
            cleanup();
        }
    }

    function cleanup() {
        alive = false;
        hovered = false;
        items = [];
        lastItemsSig = "";
        lastCwDomSig = "";
        if (rotateTimer) { clearInterval(rotateTimer); rotateTimer = null; }
        if (mountDebounce) { clearTimeout(mountDebounce); mountDebounce = null; }
        observer.disconnect();
        window.removeEventListener("hashchange", scheduleSync);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        setSpotlightActive(false);
        document.getElementById(HOST_ID)?.remove();
        document.getElementById(STYLE_ID)?.remove();
        document.querySelectorAll('[data-imberio-cw-hidden="1"]').forEach((el) => {
            el.removeAttribute("data-imberio-cw-hidden");
        });
        delete window.__imberioCwSpotlightCleanup;
    }

    window.__imberioCwSpotlightCleanup = cleanup;
    window.addEventListener("hashchange", scheduleSync);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);

    if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
        syncSpotlight();
    } else {
        document.addEventListener("DOMContentLoaded", () => {
            if (!alive) return;
            observer.observe(document.body, { childList: true, subtree: true });
            syncSpotlight();
        }, { once: true });
    }
})();

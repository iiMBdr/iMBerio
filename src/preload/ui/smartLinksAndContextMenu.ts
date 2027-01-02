import { webFrame } from "electron";
import Helpers from "../../utils/Helpers";
import { getLogger } from "../../utils/logger";
import { extractPosterMetaFromHref, parseSmartLink, type ParsedSmartLink } from "../../utils/SmartLinkParser";
import { pushEscLayer, removeEscLayer } from "./escKeyManager";

const logger = getLogger("SmartLinksContextMenu");

async function evalMainWorld<T>(js: string): Promise<T | null> {
    if (!webFrame || typeof webFrame.executeJavaScript !== "function") return null;
    try {
        return (await webFrame.executeJavaScript(js)) as T;
    } catch (err) {
        logger.warn(`evalMainWorld failed: ${err instanceof Error ? err.message : String(err)}`);
        return null;
    }
}

interface WatchPickerEvalResult {
    opened: boolean;
    reason: "ok" | "no-bridge" | "not-connected" | "rejected" | "exception";
    pluginLoaded: boolean;
    error?: string;
}

interface LocalLibraryItem {
    temp?: boolean;
    removed?: boolean;
    _mtime?: string;
    state?: {
        timesWatched?: number;
        flaggedWatched?: number;
    };
}

function readLocalStremioLibraryItem(id: string): LocalLibraryItem | null {
    let best: LocalLibraryItem | null = null;
    let bestMtime = -1;
    for (const key of ["library", "library_recent"]) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as { items?: Record<string, LocalLibraryItem | undefined> } | null;
            const candidate = parsed && parsed.items && typeof parsed.items === "object" ? parsed.items[id] : undefined;
            if (!candidate || typeof candidate !== "object") continue;
            const mtime = candidate._mtime ? Date.parse(candidate._mtime) : 0;
            const safeMtime = Number.isFinite(mtime) ? mtime : 0;
            if (!best || safeMtime >= bestMtime) {
                best = candidate;
                bestMtime = safeMtime;
            }
        } catch {
            // ignore malformed storage entry
        }
    }
    return best;
}

const MENU_ID = "imberio-poster-ctx-menu";
const SUBMENU_ID = "imberio-poster-tier-submenu";
const STYLE_ID = "imberio-poster-ctx-css";
const ESC_LAYER_ID = "poster-context-menu";
const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

interface TierSummary {
    id: string;
    name: string;
    kind: "tier" | "custom";
    tier: string;
    color: string;
    count: number;
    hasItem: boolean;
}

interface FriendSummary {
    pub: string;
    name: string;
    username: string;
    avatar: string;
    online: boolean;
}

interface PosterContextCard {
    type: "movie" | "series";
    id: string;
    imdbId: string | null;
    title: string;
    poster: string;
    inContinueWatching: boolean;
    sourceEl: HTMLElement;
}

interface CoreLibraryStatus {
    inLibrary: boolean;
    existsInCtx: boolean;
    watched: boolean;
    removable: boolean;
}

let initialized = false;
let resolveInFlight = false;
let menuOpenSeq = 0;
let submenuCloseTimer: number | null = null;
let ignoreScrollUntil = 0;

function toElement(target: EventTarget | null): Element | null {
    if (target instanceof Element) return target;
    if (target instanceof Node) return target.parentElement;
    return null;
}

function escapeHtml(text: string): string {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function isEditableElement(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

function isSearchInput(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    return Boolean(
        el.matches('[class*="search-input-"], [class*="search-bar-"] input') ||
            el.closest('[class*="search-bar-"], [class*="search-input-"]')
    );
}

function ensureContextMenuStyles(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${MENU_ID} {
            position: fixed;
            min-width: 220px;
            max-width: 270px;
            padding: 6px;
            border-radius: 16px;
            background: linear-gradient(155deg, rgba(24, 21, 46, 0.96), rgba(14, 12, 30, 0.98));
            backdrop-filter: blur(24px) saturate(180%);
            -webkit-backdrop-filter: blur(24px) saturate(180%);
            border: 1px solid rgba(167, 139, 250, 0.3);
            box-shadow: 0 20px 50px rgba(4, 3, 14, 0.74), 0 0 22px rgba(123, 91, 245, 0.16), inset 0 1px 0 rgba(196, 181, 253, 0.16);
            z-index: 2147483642;
            display: flex;
            flex-direction: column;
            gap: 2px;
            box-sizing: border-box;
            user-select: none;
            font-family: inherit;
            animation: imberioCtxPop 125ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes imberioCtxPop {
            from { opacity: 0; transform: scale(0.96) translateY(-4px); }
            to { opacity: 1; transform: scale(1) translateY(0); }
        }
        #${MENU_ID} .imberio-ctx-header {
            padding: 7px 11px 6px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            margin-bottom: 4px;
        }
        #${MENU_ID} .imberio-ctx-title {
            font-size: 13px;
            font-weight: 700;
            color: #ffffff;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${MENU_ID} .imberio-ctx-sub {
            font-size: 11px;
            color: rgba(196, 181, 253, 0.78);
            margin-top: 2px;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        #${MENU_ID} .imberio-ctx-sep {
            height: 1px;
            background: rgba(255, 255, 255, 0.08);
            margin: 4px 6px;
        }
        #${MENU_ID} .imberio-ctx-item {
            width: 100%;
            padding: 8px 11px;
            border-radius: 10px;
            border: 0;
            background: transparent;
            color: rgba(240, 238, 255, 0.9);
            font-family: inherit;
            font-size: 13px;
            font-weight: 500;
            text-align: left;
            display: flex;
            align-items: center;
            gap: 10px;
            cursor: pointer;
            outline: none;
            transition: background-color 115ms ease, color 115ms ease;
        }
        #${MENU_ID} .imberio-ctx-item:hover,
        #${MENU_ID} .imberio-ctx-item:focus-visible {
            background: rgba(123, 91, 245, 0.24);
            color: #ffffff;
        }
        #${MENU_ID} .imberio-ctx-item > * {
            pointer-events: none;
        }
        #${MENU_ID} .imberio-ctx-icon {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
            opacity: 0.85;
        }
        #${MENU_ID} .imberio-ctx-grow {
            flex: 1;
            min-width: 0;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${MENU_ID} .imberio-ctx-tier-pills {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            flex-shrink: 0;
        }
        #${MENU_ID} .imberio-ctx-tier-pill {
            min-width: 18px;
            height: 18px;
            padding: 0 5px;
            border-radius: 6px;
            font-size: 10.5px;
            font-weight: 800;
            color: #0b0916;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            line-height: 1;
        }
        #${MENU_ID} .imberio-ctx-chev {
            font-size: 15px;
            line-height: 1;
            opacity: 0.58;
            flex-shrink: 0;
            margin-left: 2px;
        }
        #${MENU_ID} .imberio-ctx-item.is-sub-open {
            background: rgba(123, 91, 245, 0.24);
            color: #ffffff;
        }
        #${SUBMENU_ID} {
            position: fixed;
            min-width: 224px;
            max-width: 280px;
            max-height: calc(100vh - 20px);
            overflow-y: auto;
            padding: 6px;
            border-radius: 16px;
            background: linear-gradient(155deg, rgba(24, 21, 46, 0.97), rgba(14, 12, 30, 0.99));
            backdrop-filter: blur(24px) saturate(180%);
            -webkit-backdrop-filter: blur(24px) saturate(180%);
            border: 1px solid rgba(167, 139, 250, 0.34);
            box-shadow: 0 22px 54px rgba(4, 3, 14, 0.78), 0 0 22px rgba(123, 91, 245, 0.18), inset 0 1px 0 rgba(196, 181, 253, 0.16);
            z-index: 2147483643;
            display: flex;
            flex-direction: column;
            gap: 2px;
            box-sizing: border-box;
            user-select: none;
            font-family: inherit;
            animation: imberioCtxPop 110ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        #${SUBMENU_ID}::-webkit-scrollbar {
            width: 5px;
        }
        #${SUBMENU_ID}::-webkit-scrollbar-thumb {
            background: rgba(167, 139, 250, 0.32);
            border-radius: 999px;
        }
        #${SUBMENU_ID} .imberio-tier-hd {
            padding: 5px 10px 6px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.05em;
            text-transform: uppercase;
            color: rgba(196, 181, 253, 0.75);
            border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            margin-bottom: 3px;
        }
        #${SUBMENU_ID} .imberio-tier-row {
            width: 100%;
            padding: 7px 10px;
            border-radius: 10px;
            border: 1px solid transparent;
            background: transparent;
            color: rgba(240, 238, 255, 0.92);
            font-family: inherit;
            font-size: 12.5px;
            font-weight: 600;
            text-align: left;
            display: flex;
            align-items: center;
            gap: 9px;
            cursor: pointer;
            outline: none;
            transition: background-color 115ms ease, border-color 115ms ease, color 115ms ease;
        }
        #${SUBMENU_ID} .imberio-tier-row:hover {
            background: rgba(123, 91, 245, 0.24);
            color: #ffffff;
        }
        #${SUBMENU_ID} .imberio-tier-row > * {
            pointer-events: none;
        }
        #${SUBMENU_ID} .imberio-tier-row.is-added {
            background: rgba(52, 211, 153, 0.11);
            border-color: rgba(52, 211, 153, 0.26);
        }
        #${SUBMENU_ID} .imberio-tier-row.is-added:hover {
            background: rgba(244, 63, 94, 0.18);
            border-color: rgba(251, 113, 133, 0.35);
            color: #fecdd3;
        }
        #${SUBMENU_ID} .imberio-friend-av {
            position: relative;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            flex-shrink: 0;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 800;
            color: #fff;
            background: rgba(123, 91, 245, 0.36);
            overflow: visible;
        }
        #${SUBMENU_ID} .imberio-friend-av img {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            border-radius: 50%;
            object-fit: cover;
        }
        #${SUBMENU_ID} .imberio-friend-dot {
            position: absolute;
            right: -1px;
            bottom: -1px;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #22c55e;
            border: 1.5px solid #141226;
        }
        #${SUBMENU_ID} .imberio-tier-row.is-sent {
            background: rgba(34, 197, 94, 0.16);
            border-color: rgba(74, 222, 128, 0.35);
            color: #dcfce7;
        }
        #${SUBMENU_ID} .imberio-friend-sent {
            font-size: 11px;
            font-weight: 700;
            color: #86efac;
            flex-shrink: 0;
        }
        #${SUBMENU_ID} .imberio-tier-badge {
            width: 22px;
            height: 22px;
            border-radius: 6px;
            font-size: 11.5px;
            font-weight: 800;
            color: #0b0916;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        #${SUBMENU_ID} .imberio-tier-dot {
            width: 10px;
            height: 10px;
            border-radius: 999px;
            margin: 0 6px;
            flex-shrink: 0;
        }
        #${SUBMENU_ID} .imberio-tier-meta {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1px;
        }
        #${SUBMENU_ID} .imberio-tier-name {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.25;
        }
        #${SUBMENU_ID} .imberio-tier-count {
            font-size: 10.5px;
            font-weight: 500;
            color: rgba(255, 255, 255, 0.5);
            line-height: 1.15;
        }
        #${SUBMENU_ID} .imberio-tier-state {
            font-size: 12px;
            font-weight: 800;
            flex-shrink: 0;
            color: #6ee7b7;
        }
        #${SUBMENU_ID} .imberio-tier-row.is-added:hover .imberio-tier-state::after {
            content: "×";
            color: #fda4af;
        }
        #${SUBMENU_ID} .imberio-tier-row.is-added:hover .imberio-tier-state-icon {
            display: none;
        }
        #${SUBMENU_ID} .imberio-tier-empty {
            padding: 8px 10px 6px;
            font-size: 12px;
            color: rgba(255, 255, 255, 0.58);
        }
        #${SUBMENU_ID} .imberio-tier-create {
            width: 100%;
            padding: 8px 11px;
            border-radius: 10px;
            border: 1px solid rgba(167, 139, 250, 0.36);
            background: rgba(123, 91, 245, 0.24);
            color: #f4f3ff;
            font-family: inherit;
            font-size: 12.5px;
            font-weight: 700;
            cursor: pointer;
            text-align: center;
        }
        #${SUBMENU_ID} .imberio-tier-create:hover {
            background: rgba(123, 91, 245, 0.4);
        }
    `;
    document.head.appendChild(style);
}

async function fetchJsonSafe(url: string, timeoutMs = 5500): Promise<unknown> {
    try {
        const res = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

async function resolveImdbType(imdbId: string): Promise<{ type: "movie" | "series"; name: string } | null> {
    const [seriesRes, movieRes] = await Promise.all([
        fetchJsonSafe(`${CINEMETA_BASE}/meta/series/${encodeURIComponent(imdbId)}.json`, 4500),
        fetchJsonSafe(`${CINEMETA_BASE}/meta/movie/${encodeURIComponent(imdbId)}.json`, 4500),
    ]);
    const sMeta = (seriesRes as { meta?: { name?: string } } | null)?.meta;
    if (sMeta?.name) return { type: "series", name: sMeta.name };
    const mMeta = (movieRes as { meta?: { name?: string } } | null)?.meta;
    if (mMeta?.name) return { type: "movie", name: mMeta.name };
    return null;
}

async function searchCinemetaBest(
    mediaType: "movie" | "series",
    query: string,
    year: number | null
): Promise<{ id: string; name: string } | null> {
    const data = (await fetchJsonSafe(
        `${CINEMETA_BASE}/catalog/${mediaType}/top/search=${encodeURIComponent(query)}.json`,
        5500
    )) as { metas?: Array<{ id?: string; name?: string; releaseInfo?: string; year?: string | number }> } | null;

    const metas = Array.isArray(data?.metas) ? data.metas : [];
    if (metas.length === 0) return null;

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const targetNorm = norm(query);

    let best = metas[0];
    let bestScore = -1;
    for (const item of metas.slice(0, 12)) {
        if (!item?.id || !item?.name) continue;
        let score = 0;
        const itemNorm = norm(item.name);
        if (itemNorm === targetNorm) score += 100;
        else if (itemNorm.startsWith(targetNorm) || targetNorm.startsWith(itemNorm)) score += 60;
        else if (itemNorm.includes(targetNorm)) score += 35;

        if (year) {
            const rel = String(item.releaseInfo || item.year || "");
            if (rel.includes(String(year))) score += 50;
        }
        if (/^tt\d+/i.test(item.id)) score += 15;
        if (score > bestScore) {
            bestScore = score;
            best = item;
        }
    }

    return best?.id ? { id: best.id, name: best.name || query } : null;
}

async function handleSmartLinkNavigation(parsed: ParsedSmartLink): Promise<void> {
    if (resolveInFlight) return;
    resolveInFlight = true;
    try {
        if (parsed.kind === "magnet") {
            window.location.hash = `#/search?search=${encodeURIComponent(parsed.raw)}`;
            void Helpers.createToast("imberioSmartLink", "Smart Link", "Opening magnet link...", "info", 2200);
            return;
        }

        if (parsed.kind === "imdb") {
            void Helpers.createToast("imberioSmartLink", "Smart Link", `Looking up ${parsed.imdbId}...`, "info", 2000);
            const resolved = await resolveImdbType(parsed.imdbId);
            const type = resolved?.type ?? "movie";
            window.location.hash = `#/detail/${type}/${encodeURIComponent(parsed.imdbId)}`;
            if (resolved?.name) {
                void Helpers.createToast("imberioSmartLink", "Opening Title", resolved.name, "success", 2200);
            }
            return;
        }

        const query = parsed.query;
        const year = "year" in parsed ? parsed.year : null;
        if (!query) {
            if (parsed.kind === "tmdb") {
                window.location.hash = `#/detail/${parsed.mediaType}/tmdb:${parsed.tmdbId}`;
            }
            return;
        }

        void Helpers.createToast("imberioSmartLink", "Smart Link", `Finding "${query}"...`, "info", 2200);
        const hit = await searchCinemetaBest(parsed.mediaType, query, year);
        if (hit) {
            window.location.hash = `#/detail/${parsed.mediaType}/${encodeURIComponent(hit.id)}`;
            void Helpers.createToast("imberioSmartLink", "Opening Title", hit.name, "success", 2200);
        } else {
            window.location.hash = `#/search?search=${encodeURIComponent(query)}`;
        }
    } finally {
        resolveInFlight = false;
    }
}

function onSmartPaste(e: ClipboardEvent): void {
    const target = e.target;
    const inSearch = isSearchInput(target);
    if (!inSearch) {
        if (isEditableElement(target)) return;
        if ((window.location.hash || "").startsWith("#/player")) return;
    }

    const text = e.clipboardData?.getData("text/plain")?.trim();
    if (!text) return;

    const parsed = parseSmartLink(text);
    if (!parsed) return;
    // Let Stremio's native search bar handle raw magnet links when pasted directly into search
    if (inSearch && parsed.kind === "magnet") return;

    e.preventDefault();
    e.stopPropagation();
    void handleSmartLinkNavigation(parsed);
}

function closeTierSubmenu(): void {
    if (submenuCloseTimer !== null) {
        window.clearTimeout(submenuCloseTimer);
        submenuCloseTimer = null;
    }
    document.getElementById(SUBMENU_ID)?.remove();
    document.querySelectorAll(`#${MENU_ID} .is-sub-open`).forEach((el) => el.classList.remove("is-sub-open"));
}

function closePosterContextMenu(): void {
    menuOpenSeq++;
    closeTierSubmenu();
    document.getElementById(MENU_ID)?.remove();
    removeEscLayer(ESC_LAYER_ID);
}

function detectPosterCard(target: EventTarget | null, event?: MouseEvent): PosterContextCard | null {
    const targetEl = toElement(target);
    if (!targetEl) return null;
    if (targetEl.closest(`#${MENU_ID}, #${SUBMENU_ID}, #enhanced, [class*="settings-content-"], [class*="player-container"]`)) {
        return null;
    }

    // Also support right-clicking show/movie cards inside Calendar's My Shows, Tier Lists, and Tier Picker Modal (open Shadow DOM)
    if (targetEl.id === "tvtc-host" && event && typeof event.composedPath === "function") {
        const path = event.composedPath();
        for (const node of path) {
            if (!(node instanceof Element)) continue;
            if (node.matches(".picker-card[data-toggle-picker-item]")) {
                try {
                    const raw = node.getAttribute("data-toggle-picker-item") || "";
                    const item = JSON.parse(raw) as { imdb?: string; type?: string; title?: string; poster?: string } | null;
                    if (!item || !item.imdb) return null;
                    const mediaType: "movie" | "series" = item.type === "movie" ? "movie" : "series";
                    const imdbId = /^tt\d{6,9}$/i.test(item.imdb) ? item.imdb.toLowerCase() : null;
                    return {
                        type: mediaType,
                        id: item.imdb,
                        imdbId,
                        title: String(item.title || item.imdb).trim(),
                        poster: String(item.poster || ""),
                        inContinueWatching: false,
                        sourceEl: node as HTMLElement,
                    };
                } catch {
                    return null;
                }
            }
            if (node.matches(".feed-row, .tvtc-recent-ctx, .modal-backdrop, .picker-modal")) return null;
            if (node.matches(".show-card[data-open-link], .clist-item[data-open-link]")) {
                const href = node.getAttribute("data-open-link") || "";
                const parsed = extractPosterMetaFromHref(href);
                if (!parsed) return null;
                const img = node.querySelector<HTMLImageElement>("img");
                const titleEl = node.querySelector<HTMLElement>(".show-name, .clist-item-title");
                const title = (titleEl?.textContent || titleEl?.getAttribute("title") || parsed.id).trim();
                return {
                    type: parsed.type,
                    id: parsed.id,
                    imdbId: parsed.imdbId,
                    title,
                    poster: img?.src || "",
                    inContinueWatching: false,
                    sourceEl: node as HTMLElement,
                };
            }
        }
        return null;
    }

    // Support right-clicking Continue Watching Spotlight hero & indicator dots (open Shadow DOM)
    if (targetEl.id === "imberio-cw-spotlight-host" && event && typeof event.composedPath === "function") {
        const path = event.composedPath();
        for (const node of path) {
            if (!(node instanceof Element)) continue;
            const raw = node.getAttribute("data-cw-item");
            if (!raw) continue;
            try {
                const item = JSON.parse(raw) as {
                    type?: string;
                    id?: string;
                    imdbId?: string | null;
                    title?: string;
                    poster?: string;
                } | null;
                if (!item || !item.id) continue;
                const mediaType: "movie" | "series" = item.type === "movie" ? "movie" : "series";
                const rawId = String(item.id).trim();
                const imdbId =
                    item.imdbId && /^tt\d{6,9}$/i.test(item.imdbId)
                        ? item.imdbId.toLowerCase()
                        : /^tt\d{6,9}$/i.test(rawId)
                          ? rawId.toLowerCase()
                          : null;
                return {
                    type: mediaType,
                    id: rawId,
                    imdbId,
                    title: String(item.title || rawId).trim(),
                    poster: String(item.poster || ""),
                    inContinueWatching: true,
                    sourceEl: node as HTMLElement,
                };
            } catch {
                continue;
            }
        }
        return null;
    }

    // Support right-clicking Stremio's native Spotlight hero banner & pager dots/controls
    const nativeSpotlight = targetEl.closest<HTMLElement>('section[class*="spotlight-"], [class*="spotlight-"][aria-roledescription="carousel"]');
    if (nativeSpotlight) {
        const tabBtn = targetEl.closest<HTMLElement>('[role="tab"][aria-controls]');
        const activeTab =
            tabBtn ||
            nativeSpotlight.querySelector<HTMLElement>('[role="tab"][aria-selected="true"][aria-controls]');
        const controlsId = activeTab?.getAttribute("aria-controls") || "";
        const targetSlide =
            (controlsId ? document.getElementById(controlsId) : null) ||
            nativeSpotlight.querySelector<HTMLElement>('[aria-hidden="false"] a[href*="#/detail/"], [aria-hidden="false"] a[href*="#/metadetails/"]')?.closest<HTMLElement>('[id]') ||
            nativeSpotlight;

        const slideLink =
            targetSlide.querySelector<HTMLAnchorElement>('a[href*="#/detail/"], a[href*="#/metadetails/"]') ||
            nativeSpotlight.querySelector<HTMLAnchorElement>('a[href*="#/detail/"], a[href*="#/metadetails/"]');
        const href = slideLink?.getAttribute("href") || "";
        const parsed = extractPosterMetaFromHref(href);
        if (parsed) {
            const logoImg = targetSlide.querySelector<HTMLImageElement>('img[alt]:not([alt=""])');
            const bgImg = nativeSpotlight.querySelector<HTMLImageElement>('[class*="backdrop-"][class*="on-"] img, img');
            const titleEl = targetSlide.querySelector<HTMLElement>('[class*="title-"], h1, h2');
            const title =
                (activeTab?.getAttribute("aria-label") || "").trim() ||
                (logoImg?.getAttribute("alt") || "").trim() ||
                (titleEl?.textContent || "").trim() ||
                parsed.id;
            return {
                type: parsed.type,
                id: parsed.id,
                imdbId: parsed.imdbId,
                title,
                poster: bgImg?.src || "",
                inContinueWatching: false,
                sourceEl: nativeSpotlight,
            };
        }
    }

    const anchor = targetEl.closest<HTMLAnchorElement>('a[href*="#/detail/"], a[href*="#/metadetails/"]');
    const container =
        anchor?.closest<HTMLElement>('[class*="meta-item-container-"], [class*="poster-container-"]') ||
        anchor ||
        targetEl.closest<HTMLElement>('[class*="meta-item-container-"]');

    const linkEl = anchor || container?.querySelector<HTMLAnchorElement>('a[href*="#/detail/"], a[href*="#/metadetails/"]') || null;
    const href = linkEl?.getAttribute("href") || container?.getAttribute("href") || "";
    const parsed = extractPosterMetaFromHref(href);
    if (!parsed || !container) return null;

    const img = container.querySelector<HTMLImageElement>("img");
    const titleEl = container.querySelector<HTMLElement>('[class*="title-label-"], [class*="title-bar-"], [class*="name-"]');
    const title =
        (titleEl?.textContent || "").trim() ||
        (linkEl?.getAttribute("title") || "").trim() ||
        (container.getAttribute("title") || "").trim() ||
        (img?.getAttribute("alt") || "").trim() ||
        parsed.id;
    const poster = img?.src || "";
    const inContinueWatching = Boolean(
        container.closest('[class*="continue-watching-row-"]') ||
            container.querySelector('[class*="dismiss-"], [title*="Dismiss" i]')
    );

    return {
        type: parsed.type,
        id: parsed.id,
        imdbId: parsed.imdbId,
        title,
        poster,
        inContinueWatching,
        sourceEl: container,
    };
}

async function queryLibraryStatus(
    id: string,
    imdbId: string | null,
    type: "movie" | "series"
): Promise<CoreLibraryStatus & { traktConnected: boolean; hasTierBridge: boolean; tiers: TierSummary[]; hasChatBridge: boolean; friends: FriendSummary[] }> {
    const localItem = readLocalStremioLibraryItem(id);
    const localExists = Boolean(localItem && !localItem.removed);
    const localInLib = Boolean(localItem && !localItem.temp && !localItem.removed);
    const localWatched = Boolean(
        localItem &&
            !localItem.removed &&
            localItem.state &&
            (type === "series"
                ? Number(localItem.state.flaggedWatched || 0) > 0
                : Number(localItem.state.flaggedWatched || 0) > 0 || Number(localItem.state.timesWatched || 0) > 0)
    );

    const [coreRes, pluginRes] = await Promise.all([
        localItem
            ? Promise.resolve<Partial<CoreLibraryStatus>>({
                  inLibrary: localInLib,
                  existsInCtx: localExists,
                  watched: localWatched,
                  removable: localInLib,
              })
            : (Helpers._eval(
                  `(async () => {
                      const ctx = await core.getState('ctx');
                      const item = ctx && ctx.library && ctx.library.items ? ctx.library.items[${JSON.stringify(id)}] : null;
                      const existsInCtx = Boolean(item && !item.removed);
                      const inLib = Boolean(item && !item.temp && !item.removed);
                      const stremioWatched = Boolean(
                          item &&
                              !item.removed &&
                              item.state &&
                              (${JSON.stringify(type)} === 'series'
                                  ? Number(item.state.flaggedWatched || 0) > 0
                                  : Number(item.state.flaggedWatched || 0) > 0 || Number(item.state.timesWatched || 0) > 0)
                      );
                      return { inLibrary: inLib, existsInCtx, watched: stremioWatched, removable: inLib };
                  })()`,
                  2500
              ).catch(() => null) as Promise<Partial<CoreLibraryStatus> | null>),
        evalMainWorld<{ traktConnected: boolean; traktWatched: boolean; hasTierBridge: boolean; tiers: TierSummary[]; hasChatBridge: boolean; friends: FriendSummary[] }>(
            `(() => {
                const tp = window.TVTimeCalendarTraktDatePicker;
                const traktConnected = Boolean(tp && typeof tp.isConnected === 'function' && tp.isConnected());
                const traktWatched = Boolean(traktConnected && ${JSON.stringify(imdbId)} && typeof tp.isTitleWatched === 'function' && tp.isTitleWatched(${JSON.stringify(imdbId)}, ${JSON.stringify(type)}));
                const tb = window.TVTimeCalendarTierBridge;
                const hasTierBridge = Boolean(tb && typeof tb.getTiersForTitle === 'function');
                const tiers = hasTierBridge ? tb.getTiersForTitle(${JSON.stringify(imdbId || "")}, ${JSON.stringify(type)}) : [];
                const cb = window.StremioSyncChatBridge;
                const hasChatBridge = Boolean(cb && typeof cb.getFriends === 'function' && typeof cb.sendMediaCard === 'function');
                const friends = hasChatBridge ? cb.getFriends() : [];
                return { traktConnected, traktWatched, hasTierBridge, tiers, hasChatBridge, friends };
            })()`
        ),
    ]);
    return {
        inLibrary: Boolean(coreRes?.inLibrary),
        existsInCtx: Boolean(coreRes?.existsInCtx),
        watched: Boolean(coreRes?.watched || pluginRes?.traktWatched),
        removable: Boolean(coreRes?.removable),
        traktConnected: Boolean(pluginRes?.traktConnected),
        hasTierBridge: Boolean(pluginRes?.hasTierBridge),
        tiers: Array.isArray(pluginRes?.tiers) ? pluginRes.tiers : [],
        hasChatBridge: Boolean(pluginRes?.hasChatBridge),
        friends: Array.isArray(pluginRes?.friends) ? pluginRes.friends : [],
    };
}

async function dispatchLibraryAction(
    action: "toggle-library" | "toggle-watched" | "dismiss-cw",
    card: PosterContextCard,
    status: CoreLibraryStatus & { traktConnected: boolean },
    anchorPoint?: { x: number; y: number }
): Promise<void> {
    const idJson = JSON.stringify(card.id);
    const metaJson = JSON.stringify({
        id: card.id,
        type: card.type,
        name: card.title,
        poster: card.poster || null,
        posterShape: "poster",
    });

    if (action === "dismiss-cw") {
        await Helpers._eval(
            `(() => {
                core.dispatch({ action: 'Ctx', args: { action: 'RewindLibraryItem', args: ${idJson} } });
                core.dispatch({ action: 'Ctx', args: { action: 'DismissNotificationItem', args: ${idJson} } });
                return true;
            })()`,
            3000
        );
        void Helpers.createToast("imberioCtxToast", "Continue Watching", `Removed "${card.title}"`, "info", 2200);
        return;
    }

    if (action === "toggle-library") {
        if (status.inLibrary) {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'RemoveFromLibrary', args: ${idJson} } });
                    return true;
                })()`,
                3000
            );
            void Helpers.createToast("imberioCtxToast", "Library", `Removed "${card.title}"`, "info", 2200);
        } else {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'AddToLibrary', args: ${metaJson} } });
                    return true;
                })()`,
                3000
            );
            void Helpers.createToast("imberioCtxToast", "Library", `Added "${card.title}"`, "success", 2200);
        }
        return;
    }

    if (action === "toggle-watched") {
        const nextWatched = !status.watched;
        if (nextWatched) {
            const pickerOpts = {
                imdb: card.imdbId || "",
                rawId: card.id,
                type: card.type,
                title: card.title,
                poster: card.poster,
                x: anchorPoint?.x,
                y: anchorPoint?.y,
            };
            const pickerRes = await evalMainWorld<WatchPickerEvalResult>(
                `(() => {
                    const pluginLoaded = Boolean(document.getElementById('TVTimeCalendar.plugin.js'));
                    try {
                        const tp = window.TVTimeCalendarTraktDatePicker;
                        if (!tp || typeof tp.openWatchPicker !== 'function') {
                            return { opened: false, reason: 'no-bridge', pluginLoaded };
                        }
                        const connected = typeof tp.isConnected === 'function' ? Boolean(tp.isConnected()) : false;
                        if (!connected) {
                            return { opened: false, reason: 'not-connected', pluginLoaded: true };
                        }
                        const ok = Boolean(tp.openWatchPicker(${JSON.stringify(pickerOpts)}));
                        return { opened: ok, reason: ok ? 'ok' : 'rejected', pluginLoaded: true };
                    } catch (err) {
                        return {
                            opened: false,
                            reason: 'exception',
                            pluginLoaded,
                            error: err instanceof Error ? err.message : String(err),
                        };
                    }
                })()`
            );
            if (pickerRes?.opened === true) return;
            // Only fall back to Stremio-only when Trakt is genuinely disconnected or TVTimeCalendar is not loaded.
            const allowStremioOnlyFallback =
                pickerRes?.reason === "not-connected" ||
                (pickerRes?.reason === "no-bridge" && !pickerRes.pluginLoaded && !status.traktConnected);
            if (!allowStremioOnlyFallback) {
                const detail = pickerRes?.error || pickerRes?.reason || "Trakt picker failed to open";
                logger.warn(`Blocked Stremio-only watched fallback for ${card.id}: ${detail}`);
                void Helpers.createToast("imberioCtxToast", "Watch Picker", detail, "fail", 2800);
                return;
            }
        }
        if (!nextWatched) {
            // Delegate unwatching to TVTimeCalendarTraktDatePicker when available so it syncs
            // Trakt + Stremio watched state once without redundant duplicate core dispatches.
            const delegatedUnwatch = await evalMainWorld<boolean>(
                `(async () => {
                    const tp = window.TVTimeCalendarTraktDatePicker;
                    if (tp && typeof tp.isConnected === 'function' && tp.isConnected() && typeof tp.unwatchTitle === 'function') {
                        const res = await tp.unwatchTitle(${JSON.stringify({
                            imdb: card.imdbId || "",
                            rawId: card.id,
                            type: card.type,
                            title: card.title,
                            poster: card.poster,
                        })});
                        return res !== false;
                    }
                    return false;
                })()`
            );
            if (delegatedUnwatch !== true && (status.existsInCtx || status.inLibrary)) {
                await Helpers._eval(
                    `(() => {
                        core.dispatch({ action: 'Ctx', args: { action: 'LibraryItemMarkAsWatched', args: { id: ${idJson}, is_watched: false } } });
                        core.dispatch({ action: 'Ctx', args: { action: 'RewindLibraryItem', args: ${idJson} } });
                        return true;
                    })()`,
                    3000
                );
            }
        } else if (status.existsInCtx || status.inLibrary) {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'LibraryItemMarkAsWatched', args: { id: ${idJson}, is_watched: true } } });
                    return true;
                })()`,
                3000
            );
        } else {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'MetaItemMarkAsWatched', args: { meta_item: ${metaJson}, is_watched: true } } });
                    return true;
                })()`,
                3000
            );
        }
        void Helpers.createToast(
            "imberioCtxToast",
            nextWatched ? "Marked Watched" : "Marked Unwatched",
            card.title,
            "success",
            2200
        );
    }
}

function openWatchPartyForCard(card: PosterContextCard): void {
    window.location.hash = `#/detail/${card.type}/${encodeURIComponent(card.id)}`;
    window.setTimeout(() => {
        void Helpers._eval(
            `(() => {
                if (window.StremioSyncInviteBridge && typeof window.StremioSyncInviteBridge.open === 'function') {
                    window.StremioSyncInviteBridge.open();
                    return true;
                }
                const dock = document.querySelector('[data-stremiosync-dock="1"]');
                if (dock) { dock.click(); return true; }
                return false;
            })()`,
            2000
        ).then((ok) => {
            if (ok !== true) {
                void Helpers.createToast("imberioCtxToast", "Watch Party", "Open Watch Party from the top bar to invite friends.", "info", 2600);
            }
        }).catch(() => {});
    }, 260);
}

const CTX_ICONS = {
    open: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
    eye: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
    lib: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`,
    hide: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`,
    copy: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    ext: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
    party: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    send: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
    tier: `<svg class="imberio-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
};

function renderTierPillsHtml(tiers: TierSummary[]): string {
    const active = tiers.filter((t) => t.hasItem);
    if (!active.length) return "";
    const pills = active.slice(0, 2).map((t) => {
        const txt = t.kind === "tier" && t.tier ? t.tier : "★";
        return `<span class="imberio-ctx-tier-pill" style="background:${escapeHtml(t.color)}">${escapeHtml(txt)}</span>`;
    });
    if (active.length > 2) {
        pills.push(`<span class="imberio-ctx-tier-pill" style="background:#a78bfa">+${active.length - 2}</span>`);
    }
    return `<span class="imberio-ctx-tier-pills">${pills.join("")}</span>`;
}

function openTierSubmenu(
    card: PosterContextCard,
    tiers: TierSummary[],
    mainMenu: HTMLElement,
    triggerBtn: HTMLElement
): void {
    closeTierSubmenu();
    triggerBtn.classList.add("is-sub-open");

    const sub = document.createElement("div");
    sub.id = SUBMENU_ID;
    sub.setAttribute("role", "menu");

    const renderBody = () => {
        const prevScroll = sub.scrollTop;
        if (!tiers.length) {
            sub.innerHTML = `
                <div class="imberio-tier-hd">Tiers &amp; Lists</div>
                <div class="imberio-tier-empty">No tiers created yet.</div>
                <button type="button" class="imberio-tier-create" data-tier-create-preset="1">+ Create S / A / B / C Tiers</button>
            `;
            return;
        }
        const itemsHtml = tiers
            .map((t) => {
                const badge =
                    t.kind === "tier" && t.tier
                        ? `<span class="imberio-tier-badge" style="background:${escapeHtml(t.color)}">${escapeHtml(t.tier)}</span>`
                        : `<span class="imberio-tier-dot" style="background:${escapeHtml(t.color)}"></span>`;
                return `
                    <button type="button" class="imberio-tier-row ${t.hasItem ? "is-added" : ""}" data-tier-id="${escapeHtml(t.id)}">
                        ${badge}
                        <span class="imberio-tier-meta">
                            <span class="imberio-tier-name">${escapeHtml(t.name)}</span>
                            <span class="imberio-tier-count">${t.count} ${t.count === 1 ? "title" : "titles"}</span>
                        </span>
                        ${t.hasItem ? `<span class="imberio-tier-state"><span class="imberio-tier-state-icon">✓</span></span>` : ""}
                    </button>
                `;
            })
            .join("");
        sub.innerHTML = `<div class="imberio-tier-hd">Add / Remove Tier</div>${itemsHtml}`;
        if (prevScroll > 0) sub.scrollTop = prevScroll;
    };

    const positionSubmenu = () => {
        const mainRect = mainMenu.getBoundingClientRect();
        const trigRect = triggerBtn.getBoundingClientRect();
        const sw = sub.offsetWidth || sub.getBoundingClientRect().width || 240;
        const sh = sub.offsetHeight || sub.getBoundingClientRect().height || 200;
        const pad = 10;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let left = mainRect.right + 6;
        if (left + sw + pad > vw) {
            left = mainRect.left - sw - 6;
        }
        left = Math.max(pad, Math.min(vw - sw - pad, left));
        let top = trigRect.top - 6;
        top = Math.max(pad, Math.min(vh - sh - pad, top));
        sub.style.left = `${Math.round(left)}px`;
        sub.style.top = `${Math.round(top)}px`;
    };

    const refreshMainRowPills = () => {
        const holder = triggerBtn.querySelector("[data-tier-pills-slot]");
        if (holder) holder.innerHTML = renderTierPillsHtml(tiers);
    };

    sub.addEventListener("mouseenter", () => {
        if (submenuCloseTimer !== null) {
            window.clearTimeout(submenuCloseTimer);
            submenuCloseTimer = null;
        }
    });
    sub.addEventListener("mouseleave", () => {
        if (submenuCloseTimer !== null) window.clearTimeout(submenuCloseTimer);
        submenuCloseTimer = window.setTimeout(() => closeTierSubmenu(), 160);
    });

    sub.addEventListener("click", (ev) => {
        const el = toElement(ev.target);
        if (!el) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();

        if (el.closest("[data-tier-create-preset]")) {
            void evalMainWorld<TierSummary[]>(
                `(() => {
                    const tb = window.TVTimeCalendarTierBridge;
                    return tb && typeof tb.createDefaultTiers === 'function'
                        ? tb.createDefaultTiers(${JSON.stringify(card.imdbId || "")}, ${JSON.stringify(card.type)})
                        : [];
                })()`
            ).then((created) => {
                if (Array.isArray(created) && created.length) {
                    tiers.splice(0, tiers.length, ...created);
                    renderBody();
                    positionSubmenu();
                    refreshMainRowPills();
                }
            });
            return;
        }

        const row = el.closest<HTMLButtonElement>("[data-tier-id]");
        if (!row) return;
        const listId = row.getAttribute("data-tier-id") || "";
        const targetTier = tiers.find((t) => t.id === listId);
        if (!targetTier) return;

        // Ignore programmatic scrollTop restoration triggered when TVTimeCalendar re-renders the picker grid
        ignoreScrollUntil = Date.now() + 350;
        void evalMainWorld<{ ok: boolean; added?: boolean; listName?: string; count?: number; error?: string }>(
            `(async () => {
                const tb = window.TVTimeCalendarTierBridge;
                if (!tb || typeof tb.toggleItemInTier !== 'function') return { ok: false, error: 'Tier bridge unavailable' };
                return await tb.toggleItemInTier(${JSON.stringify({
                    listId,
                    imdb: card.imdbId || "",
                    rawId: card.id,
                    type: card.type,
                    title: card.title,
                    poster: card.poster,
                })});
            })()`
        ).then((res) => {
            if (!res || !res.ok) {
                void Helpers.createToast("imberioCtxToast", "Tier List", res?.error || "Could not update tier list", "fail", 2400);
                return;
            }
            targetTier.hasItem = Boolean(res.added);
            if (typeof res.count === "number") targetTier.count = res.count;
            renderBody();
            refreshMainRowPills();
            void Helpers.createToast(
                "imberioCtxToast",
                res.added ? `Added to ${res.listName || targetTier.name}` : `Removed from ${res.listName || targetTier.name}`,
                card.title,
                res.added ? "success" : "info",
                2100
            );
        });
    });

    renderBody();
    document.body.appendChild(sub);
    positionSubmenu();
}

function openSendFriendSubmenu(
    card: PosterContextCard,
    friends: FriendSummary[],
    mainMenu: HTMLElement,
    triggerBtn: HTMLElement
): void {
    closeTierSubmenu();
    triggerBtn.classList.add("is-sub-open");

    const sub = document.createElement("div");
    sub.id = SUBMENU_ID;
    sub.setAttribute("data-sub-kind", "send");
    sub.setAttribute("role", "menu");
    const sentPubs = new Set<string>();

    const renderBody = () => {
        const prevScroll = sub.scrollTop;
        if (!friends.length) {
            sub.innerHTML = `
                <div class="imberio-tier-hd">Send to Friend</div>
                <div class="imberio-tier-empty">No added friends yet. Add friends in Watch Party.</div>
            `;
            return;
        }
        const itemsHtml = friends
            .map((f) => {
                const isSent = sentPubs.has(f.pub);
                const init = (f.name || f.username || "?")[0].toUpperCase();
                return `
                    <button type="button" class="imberio-tier-row ${isSent ? "is-sent" : ""}" data-send-pub="${escapeHtml(f.pub)}">
                        <span class="imberio-friend-av">${escapeHtml(init)}${f.avatar ? `<img src="${escapeHtml(f.avatar)}" alt="">` : ""}${f.online ? `<span class="imberio-friend-dot"></span>` : ""}</span>
                        <span class="imberio-tier-meta">
                            <span class="imberio-tier-name">${escapeHtml(f.name)}</span>
                            <span class="imberio-tier-count">${f.online ? "Active now" : f.username ? `@${escapeHtml(f.username)}` : "Offline"}</span>
                        </span>
                        ${isSent ? `<span class="imberio-friend-sent">Sent ✓</span>` : ""}
                    </button>
                `;
            })
            .join("");
        sub.innerHTML = `<div class="imberio-tier-hd">Send to Friend</div>${itemsHtml}`;
        if (prevScroll > 0) sub.scrollTop = prevScroll;
    };

    const positionSubmenu = () => {
        const mainRect = mainMenu.getBoundingClientRect();
        const trigRect = triggerBtn.getBoundingClientRect();
        const sw = sub.offsetWidth || sub.getBoundingClientRect().width || 240;
        const sh = sub.offsetHeight || sub.getBoundingClientRect().height || 200;
        const pad = 10;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let left = mainRect.right + 6;
        if (left + sw + pad > vw) {
            left = mainRect.left - sw - 6;
        }
        left = Math.max(pad, Math.min(vw - sw - pad, left));
        let top = trigRect.top - 6;
        top = Math.max(pad, Math.min(vh - sh - pad, top));
        sub.style.left = `${Math.round(left)}px`;
        sub.style.top = `${Math.round(top)}px`;
    };

    sub.addEventListener("mouseenter", () => {
        if (submenuCloseTimer !== null) {
            window.clearTimeout(submenuCloseTimer);
            submenuCloseTimer = null;
        }
    });
    sub.addEventListener("mouseleave", () => {
        if (submenuCloseTimer !== null) window.clearTimeout(submenuCloseTimer);
        submenuCloseTimer = window.setTimeout(() => closeTierSubmenu(), 160);
    });

    sub.addEventListener("click", (ev) => {
        const el = toElement(ev.target);
        if (!el) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();

        const row = el.closest<HTMLButtonElement>("[data-send-pub]");
        if (!row) return;
        const pub = row.getAttribute("data-send-pub") || "";
        const target = friends.find((f) => f.pub === pub);
        if (!target || sentPubs.has(pub)) return;

        const imdb = card.imdbId || "";
        const mediaPayload = {
            type: card.type,
            id: card.id,
            imdb,
            title: card.title,
            poster: card.poster || (imdb ? `https://images.metahub.space/poster/small/${imdb}/img` : ""),
            backdrop: imdb ? `https://images.metahub.space/background/large/${imdb}/img` : "",
        };

        void evalMainWorld<{ ok: boolean; friendName?: string; error?: string }>(
            `(() => {
                const cb = window.StremioSyncChatBridge;
                if (!cb || typeof cb.sendMediaCard !== 'function') return { ok: false, error: 'Watch Party chat unavailable' };
                return cb.sendMediaCard(${JSON.stringify(pub)}, ${JSON.stringify(mediaPayload)});
            })()`
        ).then((res) => {
            if (!res || !res.ok) {
                void Helpers.createToast("imberioCtxToast", "Send Failed", res?.error || "Could not send to friend", "fail", 2200);
                return;
            }
            sentPubs.add(pub);
            renderBody();
            void Helpers.createToast("imberioCtxToast", `Sent to ${res.friendName || target.name}`, card.title, "success", 2100);
        });
    });

    renderBody();
    document.body.appendChild(sub);
    positionSubmenu();
}

async function openPosterContextMenu(card: PosterContextCard, clientX: number, clientY: number): Promise<void> {
    closePosterContextMenu();
    const seq = ++menuOpenSeq;
    ensureContextMenuStyles();

    const status = await queryLibraryStatus(card.id, card.imdbId, card.type);
    if (seq !== menuOpenSeq) return;
    const hasWatchParty = Boolean(document.querySelector('[data-stremiosync-dock="1"]') || document.getElementById("stremiosync-root"));

    const menu = document.createElement("div");
    menu.id = MENU_ID;
    menu.setAttribute("role", "menu");

    const rows: string[] = [
        `<div class="imberio-ctx-header">
            <div class="imberio-ctx-title">${escapeHtml(card.title)}</div>
            <div class="imberio-ctx-sub">${escapeHtml(card.type === "series" ? "Series" : "Movie")}${card.imdbId ? ` · ${escapeHtml(card.imdbId)}` : ""}</div>
        </div>`,
        `<button type="button" class="imberio-ctx-item" data-ctx-act="toggle-watched">${CTX_ICONS.eye}<span>${status.watched ? "Mark as Unwatched" : "Mark as Watched"}</span></button>`,
        `<button type="button" class="imberio-ctx-item" data-ctx-act="toggle-library">${CTX_ICONS.lib}<span>${status.inLibrary ? "Remove from Library" : "Add to Library"}</span></button>`,
    ];

    if (status.hasTierBridge) {
        rows.push(
            `<button type="button" class="imberio-ctx-item" data-ctx-act="open-tiers">${CTX_ICONS.tier}<span class="imberio-ctx-grow">Add to Tier</span><span data-tier-pills-slot="1">${renderTierPillsHtml(status.tiers)}</span><span class="imberio-ctx-chev">›</span></button>`
        );
    }

    if (status.hasChatBridge) {
        rows.push(
            `<button type="button" class="imberio-ctx-item" data-ctx-act="open-send">${CTX_ICONS.send}<span class="imberio-ctx-grow">Send</span><span class="imberio-ctx-chev">›</span></button>`
        );
    }

    if (card.inContinueWatching) {
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="dismiss-cw">${CTX_ICONS.hide}<span>Hide from Home</span></button>`);
    }

    if (hasWatchParty) {
        rows.push(`<div class="imberio-ctx-sep"></div>`);
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="invite-party">${CTX_ICONS.party}<span>Invite Friend to Watch</span></button>`);
    }

    if (card.imdbId) {
        rows.push(`<div class="imberio-ctx-sep"></div>`);
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="open-imdb">${CTX_ICONS.ext}<span>Open on IMDb</span></button>`);
    }

    menu.innerHTML = rows.join("");
    const tierTrigger = menu.querySelector<HTMLButtonElement>('[data-ctx-act="open-tiers"]');
    if (tierTrigger) {
        tierTrigger.addEventListener("mouseenter", () => {
            if (submenuCloseTimer !== null) {
                window.clearTimeout(submenuCloseTimer);
                submenuCloseTimer = null;
            }
            const cur = document.getElementById(SUBMENU_ID);
            if (!cur || cur.getAttribute("data-sub-kind") === "send") {
                openTierSubmenu(card, status.tiers, menu, tierTrigger);
            }
        });
        tierTrigger.addEventListener("mouseleave", () => {
            if (submenuCloseTimer !== null) window.clearTimeout(submenuCloseTimer);
            submenuCloseTimer = window.setTimeout(() => closeTierSubmenu(), 160);
        });
    }
    const sendTrigger = menu.querySelector<HTMLButtonElement>('[data-ctx-act="open-send"]');
    if (sendTrigger) {
        sendTrigger.addEventListener("mouseenter", () => {
            if (submenuCloseTimer !== null) {
                window.clearTimeout(submenuCloseTimer);
                submenuCloseTimer = null;
            }
            const cur = document.getElementById(SUBMENU_ID);
            if (!cur || cur.getAttribute("data-sub-kind") !== "send") {
                openSendFriendSubmenu(card, status.friends, menu, sendTrigger);
            }
        });
        sendTrigger.addEventListener("mouseleave", () => {
            if (submenuCloseTimer !== null) window.clearTimeout(submenuCloseTimer);
            submenuCloseTimer = window.setTimeout(() => closeTierSubmenu(), 160);
        });
    }
    menu.addEventListener("mouseenter", (ev) => {
        const el = toElement(ev.target);
        if (el?.closest('[data-ctx-act="open-tiers"]') || el?.closest('[data-ctx-act="open-send"]')) return;
        if (el?.closest(".imberio-ctx-item") && document.getElementById(SUBMENU_ID)) {
            closeTierSubmenu();
        }
    }, true);
    menu.addEventListener("mousedown", (ev) => {
        ev.stopPropagation();
    });
    menu.addEventListener("click", (ev) => {
        const el = toElement(ev.target);
        const btn = el?.closest<HTMLButtonElement>("[data-ctx-act]") || null;
        if (!btn) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        const act = btn.getAttribute("data-ctx-act");
        if (act === "open-tiers") {
            const cur = document.getElementById(SUBMENU_ID);
            if (cur && cur.getAttribute("data-sub-kind") !== "send") closeTierSubmenu();
            else openTierSubmenu(card, status.tiers, menu, btn);
            return;
        }
        if (act === "open-send") {
            const cur = document.getElementById(SUBMENU_ID);
            if (cur && cur.getAttribute("data-sub-kind") === "send") closeTierSubmenu();
            else openSendFriendSubmenu(card, status.friends, menu, btn);
            return;
        }
        closePosterContextMenu();

        if (act === "toggle-watched" || act === "toggle-library" || act === "dismiss-cw") {
            void dispatchLibraryAction(act, card, status, { x: clientX, y: clientY });
        } else if (act === "invite-party") {
            openWatchPartyForCard(card);
        } else if (act === "open-imdb" && card.imdbId) {
            void Helpers.openExternalSafe(`https://www.imdb.com/title/${encodeURIComponent(card.imdbId)}/`);
        }
    });

    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const pad = 10;
    const left = Math.max(pad, Math.min(clientX, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(clientY, window.innerHeight - rect.height - pad));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    pushEscLayer({
        id: ESC_LAYER_ID,
        tier: "dropdown",
        isOpen: () => Boolean(document.getElementById(MENU_ID)),
        close: () => closePosterContextMenu(),
    });
}

export function setupSmartLinksAndPosterMenu(): void {
    if (initialized) return;
    initialized = true;

    document.addEventListener("paste", onSmartPaste, true);

    document.addEventListener(
        "contextmenu",
        (e: MouseEvent) => {
            if (e.shiftKey) return;
            if (isEditableElement(e.target)) return;
            const card = detectPosterCard(e.target, e);
            if (!card) {
                closePosterContextMenu();
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            void openPosterContextMenu(card, e.clientX, e.clientY);
        },
        true
    );

    document.addEventListener(
        "mousedown",
        (e) => {
            const menu = document.getElementById(MENU_ID);
            const sub = document.getElementById(SUBMENU_ID);
            if (!menu && !sub) return;
            if (e.target instanceof Node && ((menu && menu.contains(e.target)) || (sub && sub.contains(e.target)))) {
                return;
            }
            closePosterContextMenu();
        },
        true
    );
    document.addEventListener(
        "scroll",
        (e) => {
            if (Date.now() < ignoreScrollUntil) return;
            const menu = document.getElementById(MENU_ID);
            const sub = document.getElementById(SUBMENU_ID);
            if (e.target instanceof Node && ((sub && sub.contains(e.target)) || (menu && menu.contains(e.target)))) {
                return;
            }
            closePosterContextMenu();
        },
        true
    );
    window.addEventListener("hashchange", closePosterContextMenu);
    window.addEventListener("blur", closePosterContextMenu);
}

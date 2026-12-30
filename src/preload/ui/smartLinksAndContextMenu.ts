import { webFrame } from "electron";
import Helpers from "../../utils/Helpers";
import { extractPosterMetaFromHref, parseSmartLink, type ParsedSmartLink } from "../../utils/SmartLinkParser";
import { pushEscLayer, removeEscLayer } from "./escKeyManager";

async function evalMainWorld<T>(js: string): Promise<T | null> {
    if (!webFrame || typeof webFrame.executeJavaScript !== "function") return null;
    try {
        return (await webFrame.executeJavaScript(js)) as T;
    } catch {
        return null;
    }
}

const MENU_ID = "imberio-poster-ctx-menu";
const STYLE_ID = "imberio-poster-ctx-css";
const ESC_LAYER_ID = "poster-context-menu";
const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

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
            z-index: 99995;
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
        #${MENU_ID} .imberio-ctx-item.is-danger:hover,
        #${MENU_ID} .imberio-ctx-item.is-danger:focus-visible {
            background: rgba(244, 63, 94, 0.2);
            color: #fda4af;
        }
        #${MENU_ID} .imberio-ctx-icon {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
            opacity: 0.85;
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

function closePosterContextMenu(): void {
    menuOpenSeq++;
    document.getElementById(MENU_ID)?.remove();
    removeEscLayer(ESC_LAYER_ID);
}

function detectPosterCard(target: EventTarget | null): PosterContextCard | null {
    const targetEl = toElement(target);
    if (!targetEl) return null;
    if (targetEl.closest(`#${MENU_ID}, #enhanced, [class*="settings-content-"], [class*="player-container"]`)) {
        return null;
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

async function queryLibraryStatus(id: string, imdbId: string | null, type: "movie" | "series"): Promise<CoreLibraryStatus & { traktConnected: boolean }> {
    const [coreRes, traktRes] = await Promise.all([
        Helpers._eval(
            `(async () => {
                const ctx = await core.getState('ctx');
                const item = ctx && ctx.library && ctx.library.items ? ctx.library.items[${JSON.stringify(id)}] : null;
                const existsInCtx = Boolean(item && !item.removed);
                const inLib = Boolean(item && !item.temp && !item.removed);
                const stremioWatched = Boolean(item && !item.removed && item.state && (item.state.timesWatched > 0 || item.state.flaggedWatched > 0));
                return { inLibrary: inLib, existsInCtx, watched: stremioWatched, removable: inLib };
            })()`,
            2500
        ).catch(() => null) as Promise<Partial<CoreLibraryStatus> | null>,
        evalMainWorld<{ traktConnected: boolean; traktWatched: boolean }>(
            `(() => {
                const tp = window.TVTimeCalendarTraktDatePicker;
                const traktConnected = Boolean(tp && typeof tp.isConnected === 'function' && tp.isConnected());
                const traktWatched = Boolean(traktConnected && ${JSON.stringify(imdbId)} && typeof tp.isTitleWatched === 'function' && tp.isTitleWatched(${JSON.stringify(imdbId)}, ${JSON.stringify(type)}));
                return { traktConnected, traktWatched };
            })()`
        ),
    ]);
    return {
        inLibrary: Boolean(coreRes?.inLibrary),
        existsInCtx: Boolean(coreRes?.existsInCtx),
        watched: Boolean(coreRes?.watched || traktRes?.traktWatched),
        removable: Boolean(coreRes?.removable),
        traktConnected: Boolean(traktRes?.traktConnected),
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
            const opened = await evalMainWorld<boolean>(
                `(() => {
                    const tp = window.TVTimeCalendarTraktDatePicker;
                    if (tp && typeof tp.isConnected === 'function' && tp.isConnected() && typeof tp.openWatchPicker === 'function') {
                        return Boolean(tp.openWatchPicker(${JSON.stringify({
                            imdb: card.imdbId || "",
                            rawId: card.id,
                            type: card.type,
                            title: card.title,
                            poster: card.poster,
                            x: anchorPoint?.x,
                            y: anchorPoint?.y,
                        })}));
                    }
                    return false;
                })()`
            );
            if (opened === true) return;
        }
        if (status.existsInCtx || status.inLibrary) {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'LibraryItemMarkAsWatched', args: { id: ${idJson}, is_watched: ${nextWatched} } } });
                    if (!${nextWatched}) {
                        core.dispatch({ action: 'Ctx', args: { action: 'RewindLibraryItem', args: ${idJson} } });
                    }
                    return true;
                })()`,
                3000
            );
        } else if (nextWatched) {
            await Helpers._eval(
                `(() => {
                    core.dispatch({ action: 'Ctx', args: { action: 'MetaItemMarkAsWatched', args: { meta_item: ${metaJson}, is_watched: true } } });
                    return true;
                })()`,
                3000
            );
        }
        if (!nextWatched) {
            await evalMainWorld<boolean>(
                `(async () => {
                    const tp = window.TVTimeCalendarTraktDatePicker;
                    if (tp && typeof tp.isConnected === 'function' && tp.isConnected() && typeof tp.unwatchTitle === 'function') {
                        await tp.unwatchTitle(${JSON.stringify({ imdb: card.imdbId || "", rawId: card.id, type: card.type, title: card.title })});
                    }
                    return true;
                })()`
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
};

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
        `<button type="button" class="imberio-ctx-item" data-ctx-act="open">${CTX_ICONS.open}<span>Open Details</span></button>`,
        `<button type="button" class="imberio-ctx-item" data-ctx-act="toggle-watched">${CTX_ICONS.eye}<span>${status.watched ? "Mark as Unwatched" : "Mark as Watched"}</span></button>`,
        `<button type="button" class="imberio-ctx-item" data-ctx-act="toggle-library">${CTX_ICONS.lib}<span>${status.inLibrary ? "Remove from Library" : "Add to Library"}</span></button>`,
    ];

    if (card.inContinueWatching) {
        rows.push(`<button type="button" class="imberio-ctx-item is-danger" data-ctx-act="dismiss-cw">${CTX_ICONS.hide}<span>Hide from Continue Watching</span></button>`);
    }

    if (hasWatchParty) {
        rows.push(`<div class="imberio-ctx-sep"></div>`);
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="invite-party">${CTX_ICONS.party}<span>Invite Friend to Watch</span></button>`);
    }

    if (card.imdbId) {
        rows.push(`<div class="imberio-ctx-sep"></div>`);
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="copy-imdb">${CTX_ICONS.copy}<span>Copy IMDb ID</span></button>`);
        rows.push(`<button type="button" class="imberio-ctx-item" data-ctx-act="open-imdb">${CTX_ICONS.ext}<span>Open on IMDb</span></button>`);
    }

    menu.innerHTML = rows.join("");
    menu.addEventListener("click", (ev) => {
        const el = toElement(ev.target);
        const btn = el?.closest<HTMLButtonElement>("[data-ctx-act]") || null;
        if (!btn) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        const act = btn.getAttribute("data-ctx-act");
        closePosterContextMenu();

        if (act === "open") {
            window.location.hash = `#/detail/${card.type}/${encodeURIComponent(card.id)}`;
        } else if (act === "toggle-watched" || act === "toggle-library" || act === "dismiss-cw") {
            void dispatchLibraryAction(act, card, status, { x: clientX, y: clientY });
        } else if (act === "invite-party") {
            openWatchPartyForCard(card);
        } else if (act === "copy-imdb" && card.imdbId) {
            void navigator.clipboard.writeText(card.imdbId).then(() => {
                void Helpers.createToast("imberioCtxToast", "Copied", card.imdbId!, "success", 1800);
            }).catch(() => {});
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
            const card = detectPosterCard(e.target);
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
            if (!menu) return;
            if (e.target instanceof Node && menu.contains(e.target)) return;
            closePosterContextMenu();
        },
        true
    );
    document.addEventListener("scroll", closePosterContextMenu, true);
    window.addEventListener("hashchange", closePosterContextMenu);
    window.addEventListener("blur", closePosterContextMenu);
}

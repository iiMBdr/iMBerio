import { shell } from "electron";
import { STORAGE_KEYS } from "../../../constants";
import Helpers from "../../../utils/Helpers";
import { parsePlayerHashVideoId } from "../../../utils/NextEpisodeMatcher";
import { SkipMediaIdentity, extractSkipMediaIdentity } from "../../../utils/SkipSegments";
import {
    ActorCredit,
    ActorProfileDetails,
    CastMember,
    CreditMediaType,
    EpisodeSummaryInfo,
    RankedCastMember,
    TvMazeEpisodeOption,
    buildImdbPersonUrl,
    buildWikidataActorFilmographyQuery,
    buildWikidataTitleCastQuery,
    formatActorAge,
    matchSubtitleMentions,
    mergeActorCredits,
    mergeBilledAndWikidataCast,
    mergeEpisodeCast,
    parseCinemetaMetaCast,
    parseDetailHashIdentity,
    parseTvMazeCast,
    parseTvMazeCredits,
    parseTvMazeEpisodesList,
    parseWikidataCastResponse,
    parseWikidataFilmographyResponse,
    parseWikidataImdbPersonId,
    sortCastForDisplay,
} from "../../../utils/CastXRay";
import { subscribeBodyMutations } from "../../../utils/domObserver";
import { mpvPlayerAPI } from "../../api/mpvPlayer";
import { getMpvPlaybackState, subscribeMpvPlayback } from "../mpvPlaybackState";
import { isEmbeddedMpvEnabled } from "../mpvShellBridge";
import { pushEscLayer, removeEscLayer } from "../escKeyManager";
import { hideNativeTooltip } from "../nativeTooltip";

const STYLE_ID = "imberio-xray-styles";
const BAR_BTN_ID = "imberio-xray-bar-btn";
const DETAIL_BTN_ID = "imberio-xray-detail-btn";
const DRAWER_ID = "imberio-xray-drawer";
const PAUSE_STRIP_ID = "imberio-xray-pause-strip";
const ENABLED_TOGGLE_ID = "castxrayToggle";
const PAUSE_TOGGLE_ID = "castxrayPauseStripToggle";

const TVMAZE_BASE = "https://api.tvmaze.com";
const CINEMETA_BASE = "https://v3-cinemeta.strem.io/meta";
const WIKI_SUMMARY_BASE = "https://en.wikipedia.org/api/rest_v1/page/summary";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";

const FETCH_TIMEOUT_MS = 7500;
const SUBTITLE_POLL_INTERVAL_MS = 2000;
const MAX_MEDIA_CACHE = 40;
const MAX_EP_GUEST_CACHE = 60;
const MAX_PROFILE_CACHE = 100;

interface CachedMediaCast {
    mainCast: CastMember[];
    guestCast: CastMember[];
    members: CastMember[];
    episodeInfo: EpisodeSummaryInfo;
    sourceLabel: string;
    tvmazeShowId: number | null;
    episodes: TvMazeEpisodeOption[];
    selectedEpisodeId: number | null;
}

interface RawPlayerContext {
    metaId: string | null;
    videoId: string | null;
    type: string | null;
    season: number | null;
    episode: number | null;
}

type CastFilterTab = "all" | "main" | "guest";
type CreditFilterTab = "all" | CreditMediaType;

const CAST_ICON_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/>
        <circle cx="9" cy="10.2" r="2.1"/>
        <path d="M5.7 15.8c.6-1.7 1.9-2.5 3.3-2.5s2.7.8 3.3 2.5"/>
        <line x1="14.5" y1="9.5" x2="18.5" y2="9.5"/>
        <line x1="14.5" y1="13" x2="18.5" y2="13"/>
    </svg>
`;

let initialized = false;
let enabled = true;
let pauseStripEnabled = true;
let drawerOpen = false;
let stripDismissedForCurrentPause = false;
let activeTab: CastFilterTab = "all";
let activeCreditTab: CreditFilterTab = "all";
let searchQuery = "";
let selectedMember: CastMember | null = null;

let activeIdentity: SkipMediaIdentity | null = null;
let activeMainCast: CastMember[] = [];
let activeCast: CastMember[] = [];
let activeEpisodeInfo: EpisodeSummaryInfo | null = null;
let activeSourceLabel = "";
let activeEpisodes: TvMazeEpisodeOption[] = [];
let selectedEpisodeId: number | null = null;
let loadingCast = false;
let loadingEpisodeGuests = false;
let castError: string | null = null;
let loadingProfileId: string | null = null;

let mediaEpoch = 0;
let activeMediaAbort: AbortController | null = null;
let retryTimers: Array<ReturnType<typeof setTimeout>> = [];
let unsubscribeDomObserver: (() => void) | null = null;

let lastSubCheckAt = 0;
let lastSubText = "";
const recentMentions = new Map<string, number>();
const mediaCache = new Map<string, CachedMediaCast>();
const episodeGuestCache = new Map<number, CastMember[]>();
const profileCache = new Map<string, ActorProfileDetails>();

function readBoolStorage(key: string, defaultVal: boolean): boolean {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return defaultVal;
        return raw !== "false";
    } catch {
        return defaultVal;
    }
}

function writeBoolStorage(key: string, val: boolean): void {
    try {
        localStorage.setItem(key, val ? "true" : "false");
    } catch {
        // Ignore storage errors
    }
}

function escapeHtml(raw: string): string {
    return raw
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function openExternalHttps(rawUrl: string | null | undefined): void {
    if (!rawUrl) return;
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
            void shell.openExternal(parsed.toString());
        }
    } catch {
        // Ignore invalid URL
    }
}

function isPlayerRoute(): boolean {
    const hash = window.location.hash || "";
    if (hash.startsWith("#/player") || hash.includes("/player/")) return true;
    return document.querySelector('[class*="player-container"]') !== null;
}

function isDetailRoute(): boolean {
    const hash = window.location.hash || "";
    return hash.startsWith("#/detail/") || hash.startsWith("#/metadetails/");
}

function isSupportedRoute(): boolean {
    return isPlayerRoute() || isDetailRoute();
}

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function isElementVisible(el: Element | null): el is HTMLElement {
    if (!(el instanceof HTMLElement) || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.body) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
        cur = cur.parentElement;
    }
    return true;
}

function stopPlayerEventPropagation(el: HTMLElement): void {
    const stop = (e: Event) => {
        e.stopPropagation();
    };
    el.addEventListener("mousedown", stop);
    el.addEventListener("pointerdown", stop);
    el.addEventListener("dblclick", stop);
    el.addEventListener("wheel", stop, { passive: true });
}

function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
    if (map.has(key)) {
        map.delete(key);
    } else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, value);
}

async function fetchJson(
    url: string,
    signal?: AbortSignal,
    extraHeaders?: Record<string, string>
): Promise<unknown> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const res = await fetch(url, {
            method: "GET",
            headers: { Accept: "application/json", ...extraHeaders },
            signal: controller.signal,
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
    }
}

async function fetchWikidataSparql(query: string | null, signal?: AbortSignal): Promise<unknown> {
    if (!query) return null;
    const url = `${WIKIDATA_SPARQL}?format=json&query=${encodeURIComponent(query)}`;
    return fetchJson(url, signal, { Accept: "application/sparql-results+json" });
}

function attachAvatarFallback(root: HTMLElement): void {
    const imgs = root.querySelectorAll<HTMLImageElement>("img[data-fallback-text]");
    for (const img of Array.from(imgs)) {
        img.addEventListener("error", () => {
            const span = document.createElement("span");
            span.className = img.className;
            span.textContent = img.dataset.fallbackText || "?";
            img.replaceWith(span);
        }, { once: true });
    }
}

function ensureStyles(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        @keyframes imberioXraySlideIn {
            from { opacity: 0; transform: translateX(18px) scale(0.985); }
            to { opacity: 1; transform: translateX(0) scale(1); }
        }
        @keyframes imberioXrayFadeUp {
            from { opacity: 0; transform: translateY(-6px); }
            to { opacity: 1; transform: translateY(0); }
        }
        #${BAR_BTN_ID} {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer !important;
            pointer-events: auto !important;
            opacity: 1 !important;
            color: rgba(255, 255, 255, 0.9);
            transition: color 140ms ease, transform 140ms ease;
        }
        #${BAR_BTN_ID}:hover { color: #ffffff; }
        #${BAR_BTN_ID}.is-active { color: #c4b5fd; }
        #${BAR_BTN_ID} svg {
            width: 23px;
            height: 23px;
            display: block;
            pointer-events: none;
        }

        /* Detail page circular action button (between Track & Share) */
        #${DETAIL_BTN_ID} {
            width: 3.5rem;
            height: 3.5rem;
            min-width: 3.5rem;
            min-height: 3.5rem;
            border-radius: 999px;
            border: 0;
            background-color: var(--surface-background-color, rgba(255, 255, 255, 0.05));
            backdrop-filter: blur(5px);
            -webkit-backdrop-filter: blur(5px);
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            flex-shrink: 0;
            transition: background-color 150ms cubic-bezier(0.2, 0.7, 0.2, 1), color 150ms ease, box-shadow 150ms ease;
            outline: none;
            padding: 0;
        }
        #${DETAIL_BTN_ID}:hover,
        #${DETAIL_BTN_ID}:focus-visible {
            background-color: color-mix(in srgb, var(--foreground-color-primary, #ffffff) 10%, transparent);
            color: #ffffff;
        }
        #${DETAIL_BTN_ID}.is-active {
            background-color: rgba(123, 91, 245, 0.3);
            color: #ede9fe;
            box-shadow: 0 0 18px rgba(123, 91, 245, 0.32);
        }
        #${DETAIL_BTN_ID} svg {
            width: 1.375rem;
            height: 1.375rem;
            opacity: 0.9;
            display: block;
            pointer-events: none;
            transition: opacity 150ms ease, transform 150ms cubic-bezier(0.2, 0.7, 0.2, 1);
        }
        #${DETAIL_BTN_ID}:hover svg {
            opacity: 1;
        }
        #${DETAIL_BTN_ID}:active svg {
            transform: scale(0.86);
        }
        @media only screen and (max-width: 800px), only screen and (min-width: 801px) and (max-height: 500px) {
            #${DETAIL_BTN_ID} {
                width: 3rem;
                height: 3rem;
                min-width: 3rem;
                min-height: 3rem;
            }
        }

        /* Acrylic Pause Strip (positioned cleanly BELOW player top-left back button & title) */
        #${PAUSE_STRIP_ID} {
            position: fixed;
            top: 122px;
            left: 28px;
            z-index: 99988;
            max-width: min(740px, calc(100vw - 56px));
            display: flex;
            flex-direction: column;
            gap: 8px;
            pointer-events: none;
            font-family: inherit;
            animation: imberioXrayFadeUp 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        #${PAUSE_STRIP_ID} .xray-strip-head {
            pointer-events: auto;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            align-self: flex-start;
            padding: 5px 10px 5px 12px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.36);
            background: linear-gradient(135deg, rgba(24, 21, 44, 0.78), rgba(16, 15, 30, 0.7));
            backdrop-filter: blur(24px) saturate(190%);
            -webkit-backdrop-filter: blur(24px) saturate(190%);
            box-shadow: 0 8px 24px rgba(6, 5, 18, 0.45), 0 0 14px rgba(123, 91, 245, 0.16);
            color: rgba(245, 243, 255, 0.92);
            font-size: 12px;
            font-weight: 600;
        }
        #${PAUSE_STRIP_ID} .xray-strip-ep {
            color: #c4b5fd;
            font-weight: 700;
        }
        #${PAUSE_STRIP_ID} .xray-strip-dismiss {
            width: 18px;
            height: 18px;
            border-radius: 9999px;
            border: none;
            background: rgba(255, 255, 255, 0.12);
            color: rgba(245, 243, 255, 0.8);
            font-size: 12px;
            line-height: 1;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        #${PAUSE_STRIP_ID} .xray-strip-dismiss:hover {
            background: rgba(255, 255, 255, 0.24);
            color: #ffffff;
        }
        #${PAUSE_STRIP_ID} .xray-strip-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 7px;
            pointer-events: none;
        }
        #${PAUSE_STRIP_ID} .xray-chip {
            pointer-events: auto;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 4px 12px 4px 5px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.34);
            background: linear-gradient(135deg, rgba(24, 21, 44, 0.78), rgba(15, 14, 29, 0.7));
            backdrop-filter: blur(24px) saturate(190%);
            -webkit-backdrop-filter: blur(24px) saturate(190%);
            box-shadow: 0 8px 22px rgba(6, 5, 18, 0.44), inset 0 1px 0 rgba(196, 181, 253, 0.18);
            color: #f5f3ff;
            cursor: pointer;
            transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms ease, background 140ms ease;
            outline: none;
        }
        #${PAUSE_STRIP_ID} .xray-chip:hover {
            transform: translateY(-1px);
            border-color: rgba(180, 160, 255, 0.72);
            background: linear-gradient(135deg, rgba(123, 91, 245, 0.34), rgba(28, 24, 54, 0.86));
        }
        #${PAUSE_STRIP_ID} .xray-chip.is-scene {
            border-color: rgba(180, 160, 255, 0.62);
            box-shadow: 0 8px 24px rgba(6, 5, 18, 0.46), 0 0 16px rgba(123, 91, 245, 0.28);
        }
        #${PAUSE_STRIP_ID} .xray-chip-avatar {
            width: 28px;
            height: 28px;
            border-radius: 9999px;
            object-fit: cover;
            object-position: top center;
            background: rgba(139, 92, 246, 0.22);
            color: #ddd6fe;
            font-size: 11px;
            font-weight: 700;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        #${PAUSE_STRIP_ID} .xray-chip-text {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            line-height: 1.15;
            text-align: left;
        }
        #${PAUSE_STRIP_ID} .xray-chip-char {
            font-size: 12px;
            font-weight: 700;
            color: #f5f3ff;
            max-width: 140px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        #${PAUSE_STRIP_ID} .xray-chip-actor {
            font-size: 11px;
            color: rgba(212, 206, 240, 0.76);
            max-width: 140px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        #${PAUSE_STRIP_ID} .xray-chip-more {
            padding: 8px 14px;
            font-size: 12px;
            font-weight: 600;
            color: #ddd6fe;
        }
        #${PAUSE_STRIP_ID} .xray-dot {
            width: 6px;
            height: 6px;
            border-radius: 9999px;
            background: #a78bfa;
            box-shadow: 0 0 8px #a78bfa;
            flex-shrink: 0;
        }

        /* Violet Rim Acrylic Cast Drawer */
        #${DRAWER_ID} {
            position: fixed;
            top: 66px;
            right: 20px;
            bottom: 102px;
            width: 382px;
            max-width: calc(100vw - 36px);
            z-index: 99992;
            display: flex;
            flex-direction: column;
            border-radius: 20px;
            border: 1px solid rgba(155, 130, 255, 0.36);
            background: linear-gradient(155deg, rgba(22, 19, 42, 0.88), rgba(13, 12, 26, 0.92));
            backdrop-filter: blur(28px) saturate(190%);
            -webkit-backdrop-filter: blur(28px) saturate(190%);
            box-shadow: 0 24px 64px rgba(4, 3, 14, 0.68), 0 0 28px rgba(123, 91, 245, 0.18), inset 0 1px 0 rgba(196, 181, 253, 0.22);
            color: #f5f3ff;
            font-family: inherit;
            overflow: hidden;
            pointer-events: auto;
            animation: imberioXraySlideIn 190ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
            user-select: none;
        }
        #${DRAWER_ID}.is-detail-mode {
            top: 72px;
            bottom: 24px;
        }
        #${DRAWER_ID} * { box-sizing: border-box; }
        #${DRAWER_ID} .xray-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 14px 16px 12px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-title-wrap {
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 2px;
        }
        #${DRAWER_ID} .xray-title {
            font-size: 14.5px;
            font-weight: 700;
            color: #f8fafc;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${DRAWER_ID} .xray-sub {
            font-size: 11.5px;
            color: rgba(203, 198, 232, 0.74);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${DRAWER_ID} .xray-head-actions {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-pill-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 5px 10px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.3);
            background: rgba(255, 255, 255, 0.06);
            color: rgba(235, 232, 252, 0.88);
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
            outline: none;
        }
        #${DRAWER_ID} .xray-pill-btn:hover {
            background: rgba(167, 139, 250, 0.22);
            border-color: rgba(180, 160, 255, 0.58);
            color: #ffffff;
        }
        #${DRAWER_ID} .xray-pill-btn.is-on {
            background: rgba(123, 91, 245, 0.28);
            border-color: rgba(167, 139, 250, 0.62);
            color: #ede9fe;
        }
        #${DRAWER_ID} .xray-close-btn {
            width: 28px;
            height: 28px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(255, 255, 255, 0.06);
            color: rgba(240, 238, 252, 0.85);
            font-size: 16px;
            line-height: 1;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background-color 140ms ease, color 140ms ease;
            outline: none;
        }
        #${DRAWER_ID} .xray-close-btn:hover {
            background: rgba(255, 255, 255, 0.16);
            color: #ffffff;
        }

        #${DRAWER_ID} .xray-controls {
            display: flex;
            flex-direction: column;
            gap: 8px;
            padding: 10px 16px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-ep-select {
            width: 100%;
            padding: 6px 12px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.28);
            background: rgba(14, 13, 28, 0.72);
            color: #ede9fe;
            font-size: 12px;
            font-weight: 600;
            outline: none;
            cursor: pointer;
        }
        #${DRAWER_ID} .xray-ep-select option {
            background: #141226;
            color: #f5f3ff;
        }
        #${DRAWER_ID} .xray-tabs {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
        }
        #${DRAWER_ID} .xray-tab {
            padding: 5px 11px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.04);
            color: rgba(212, 206, 240, 0.78);
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            transition: all 140ms ease;
            outline: none;
        }
        #${DRAWER_ID} .xray-tab:hover {
            background: rgba(255, 255, 255, 0.1);
            color: #ffffff;
        }
        #${DRAWER_ID} .xray-tab.is-active {
            background: rgba(123, 91, 245, 0.3);
            border-color: rgba(167, 139, 250, 0.6);
            color: #f5f3ff;
        }
        #${DRAWER_ID} .xray-search {
            width: 100%;
            padding: 7px 13px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(10, 9, 20, 0.52);
            color: #f8fafc;
            font-size: 12.5px;
            outline: none;
            transition: border-color 140ms ease;
        }
        #${DRAWER_ID} .xray-search:focus {
            border-color: rgba(167, 139, 250, 0.65);
        }
        #${DRAWER_ID} .xray-search::placeholder {
            color: rgba(190, 184, 222, 0.5);
        }

        #${DRAWER_ID} .xray-director-bar {
            margin: 0 2px 8px;
            padding: 6px 10px;
            border-radius: 10px;
            background: rgba(123, 91, 245, 0.1);
            border: 1px solid rgba(155, 130, 255, 0.18);
            font-size: 11.5px;
            color: rgba(226, 222, 248, 0.84);
        }
        #${DRAWER_ID} .xray-director-bar b {
            color: #c4b5fd;
            font-weight: 700;
        }

        #${DRAWER_ID} .xray-body {
            flex: 1 1 auto;
            overflow-y: auto;
            padding: 10px 12px 14px;
            scrollbar-width: thin;
            scrollbar-color: rgba(167, 139, 250, 0.32) transparent;
        }
        #${DRAWER_ID} .xray-body::-webkit-scrollbar { width: 5px; }
        #${DRAWER_ID} .xray-body::-webkit-scrollbar-track { background: transparent; }
        #${DRAWER_ID} .xray-body::-webkit-scrollbar-thumb {
            background: rgba(167, 139, 250, 0.32);
            border-radius: 9999px;
        }
        #${DRAWER_ID} .xray-body::-webkit-scrollbar-button { display: none; }

        #${DRAWER_ID} .xray-card {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 11px;
            padding: 8px 10px;
            margin-bottom: 6px;
            border-radius: 14px;
            border: 1px solid rgba(255, 255, 255, 0.06);
            background: rgba(255, 255, 255, 0.035);
            color: inherit;
            text-align: left;
            cursor: pointer;
            transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
            outline: none;
        }
        #${DRAWER_ID} .xray-card:hover {
            background: rgba(123, 91, 245, 0.16);
            border-color: rgba(167, 139, 250, 0.44);
            transform: translateX(-1px);
        }
        #${DRAWER_ID} .xray-avatar {
            width: 46px;
            height: 46px;
            border-radius: 13px;
            object-fit: cover;
            object-position: top center;
            background: rgba(123, 91, 245, 0.2);
            color: #ddd6fe;
            font-size: 13px;
            font-weight: 700;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            border: 1px solid rgba(255, 255, 255, 0.12);
        }
        #${DRAWER_ID} .xray-card-info {
            min-width: 0;
            flex: 1 1 auto;
            display: flex;
            flex-direction: column;
            gap: 2px;
        }
        #${DRAWER_ID} .xray-actor-name {
            font-size: 13.5px;
            font-weight: 700;
            color: #f8fafc;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${DRAWER_ID} .xray-char-name {
            font-size: 12px;
            color: rgba(203, 198, 232, 0.78);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #${DRAWER_ID} .xray-badges {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-badge {
            padding: 2px 7px;
            border-radius: 9999px;
            font-size: 10.5px;
            font-weight: 700;
            letter-spacing: 0.01em;
            white-space: nowrap;
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-play-icon {
            width: 28px;
            height: 28px;
            min-width: 28px;
            min-height: 28px;
            border-radius: 9999px;
            border: 1px solid rgba(167, 139, 250, 0.34);
            background: rgba(123, 91, 245, 0.16);
            color: #e9d5ff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
        }
        #${DRAWER_ID} .xray-credit:hover .xray-play-icon {
            background: rgba(123, 91, 245, 0.42);
            border-color: rgba(196, 181, 253, 0.72);
            color: #ffffff;
            transform: scale(1.06);
        }
        #${DRAWER_ID} .xray-play-icon svg {
            width: 12px;
            height: 12px;
            margin-left: 1.5px;
            display: block;
        }
        #${DRAWER_ID} .xray-badge-scene {
            background: rgba(139, 92, 246, 0.28);
            border: 1px solid rgba(167, 139, 250, 0.55);
            color: #ede9fe;
        }
        #${DRAWER_ID} .xray-badge-guest {
            background: rgba(255, 255, 255, 0.09);
            border: 1px solid rgba(255, 255, 255, 0.14);
            color: rgba(226, 222, 248, 0.84);
        }

        /* Profile view */
        #${DRAWER_ID} .xray-profile-hero {
            display: flex;
            gap: 14px;
            align-items: center;
            padding: 4px 4px 12px;
        }
        #${DRAWER_ID} .xray-profile-img {
            width: 78px;
            height: 78px;
            border-radius: 18px;
            object-fit: cover;
            object-position: top center;
            background: rgba(123, 91, 245, 0.22);
            color: #ddd6fe;
            font-size: 20px;
            font-weight: 700;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            border: 1px solid rgba(167, 139, 250, 0.38);
        }
        #${DRAWER_ID} .xray-profile-meta {
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        #${DRAWER_ID} .xray-profile-name {
            font-size: 16.5px;
            font-weight: 700;
            color: #ffffff;
            line-height: 1.2;
        }
        #${DRAWER_ID} .xray-profile-char {
            font-size: 12.5px;
            color: #c4b5fd;
            font-weight: 600;
        }
        #${DRAWER_ID} .xray-profile-facts {
            font-size: 11.5px;
            color: rgba(203, 198, 232, 0.72);
        }
        #${DRAWER_ID} .xray-link-row {
            display: flex;
            flex-wrap: wrap;
            gap: 7px;
            margin: 2px 4px 12px;
        }
        #${DRAWER_ID} .xray-imdb-btn {
            background: rgba(245, 197, 24, 0.18);
            border-color: rgba(245, 197, 24, 0.48);
            color: #fde68a;
        }
        #${DRAWER_ID} .xray-imdb-btn:hover {
            background: rgba(245, 197, 24, 0.32);
            border-color: rgba(245, 197, 24, 0.75);
            color: #fef3c7;
        }
        #${DRAWER_ID} .xray-section-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            margin: 10px 4px 7px;
        }
        #${DRAWER_ID} .xray-section-label {
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            color: rgba(196, 181, 253, 0.76);
        }
        #${DRAWER_ID} .xray-bio {
            font-size: 12.5px;
            line-height: 1.5;
            color: rgba(235, 232, 252, 0.86);
            margin: 0 4px 12px;
            user-select: text;
        }
        #${DRAWER_ID} .xray-credit {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 7px 9px;
            margin-bottom: 6px;
            border-radius: 12px;
            border: 1px solid rgba(255, 255, 255, 0.06);
            background: rgba(255, 255, 255, 0.035);
            color: inherit;
            text-align: left;
            cursor: pointer;
            transition: background-color 140ms ease, border-color 140ms ease;
            outline: none;
        }
        #${DRAWER_ID} .xray-credit:hover {
            background: rgba(123, 91, 245, 0.16);
            border-color: rgba(167, 139, 250, 0.42);
        }
        #${DRAWER_ID} .xray-poster {
            width: 34px;
            height: 48px;
            border-radius: 6px;
            object-fit: cover;
            background: rgba(123, 91, 245, 0.16);
            color: #c4b5fd;
            font-size: 10px;
            font-weight: 700;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        #${DRAWER_ID} .xray-empty {
            padding: 28px 14px;
            text-align: center;
            font-size: 12.5px;
            color: rgba(203, 198, 232, 0.7);
            line-height: 1.5;
        }
    `;
    document.head.appendChild(style);
}

function getHashIdentity(): SkipMediaIdentity | null {
    if (isPlayerRoute()) {
        const hashParsed = parsePlayerHashVideoId(window.location.hash);
        if (hashParsed) {
            return extractSkipMediaIdentity({
                metaId: hashParsed.metaId,
                videoId: hashParsed.videoId,
                type: hashParsed.type,
            });
        }
    }
    if (isDetailRoute()) {
        return parseDetailHashIdentity(window.location.hash);
    }
    return null;
}

async function readStremioMediaContext(): Promise<RawPlayerContext | null> {
    if (!isPlayerRoute()) return null;
    try {
        const raw = await Helpers._eval(`
            (async () => {
                try {
                    const player = await Promise.resolve(core.getState('player')).catch(() => null);
                    if (!player || typeof player !== 'object') return null;

                    const unwrap = (v) => (v && typeof v === 'object' && v.type === 'Ready' && v.content !== undefined) ? v.content : v;
                    const metaRaw = unwrap(player.metaItem && player.metaItem.content);
                    const meta = (metaRaw && typeof metaRaw === 'object' && metaRaw.content && typeof metaRaw.content === 'object')
                        ? metaRaw.content
                        : metaRaw;

                    const selected = player.selected || null;
                    const streamReq = selected && selected.streamRequest ? selected.streamRequest : null;
                    const metaReq = selected && selected.metaRequest ? selected.metaRequest : null;

                    const metaId = (meta && meta.id) || (metaReq && metaReq.path && metaReq.path.id) || null;
                    const videoId = (streamReq && streamReq.path && streamReq.path.id) || null;
                    const type = (meta && meta.type) || (streamReq && streamReq.path && streamReq.path.type) || null;

                    const seriesInfo = player.seriesInfo || null;
                    let season = seriesInfo && typeof seriesInfo.season === 'number' ? seriesInfo.season : null;
                    let episode = seriesInfo && typeof seriesInfo.episode === 'number' ? seriesInfo.episode : null;

                    const videos = meta && Array.isArray(meta.videos) ? meta.videos : [];
                    if ((season === null || episode === null) && videoId && videos.length > 0) {
                        const vid = videos.find((v) => v && v.id === videoId);
                        if (vid) {
                            if (season === null) {
                                if (vid.seriesInfo && typeof vid.seriesInfo.season === 'number') season = vid.seriesInfo.season;
                                else if (typeof vid.season === 'number') season = vid.season;
                            }
                            if (episode === null) {
                                if (vid.seriesInfo && typeof vid.seriesInfo.episode === 'number') episode = vid.seriesInfo.episode;
                                else if (typeof vid.episode === 'number') episode = vid.episode;
                            }
                        }
                    }

                    return { metaId, videoId, type, season, episode };
                } catch {
                    return null;
                }
            })()
        `);
        if (!raw || typeof raw !== "object") return null;
        return raw as RawPlayerContext;
    } catch {
        return null;
    }
}

function clearRetryTimers(): void {
    for (const t of retryTimers) clearTimeout(t);
    retryTimers = [];
}

function abortMediaFetch(): void {
    if (activeMediaAbort) {
        activeMediaAbort.abort();
        activeMediaAbort = null;
    }
}

async function fetchCastForIdentity(identity: SkipMediaIdentity, epoch: number): Promise<void> {
    const cached = mediaCache.get(identity.cacheKey);
    if (cached) {
        if (epoch !== mediaEpoch || !enabled) return;
        activeMainCast = cached.mainCast;
        activeCast = cached.members;
        activeEpisodeInfo = cached.episodeInfo;
        activeSourceLabel = cached.sourceLabel;
        activeEpisodes = cached.episodes;
        selectedEpisodeId = cached.selectedEpisodeId;
        loadingCast = false;
        castError = null;
        renderAll();
        return;
    }

    abortMediaFetch();
    const controller = new AbortController();
    activeMediaAbort = controller;
    loadingCast = true;
    castError = null;
    renderDrawer();

    let mainCast: CastMember[] = [];
    let guestCast: CastMember[] = [];
    let members: CastMember[] = [];
    let episodes: TvMazeEpisodeOption[] = [];
    let tvmazeShowId: number | null = null;
    let matchedEpId: number | null = null;
    let sourceLabel = "";

    const episodeInfo: EpisodeSummaryInfo = {
        showName: null,
        episodeName: null,
        season: identity.season,
        episode: identity.episode,
        airdate: null,
        rating: null,
        directors: [],
    };

    const metaType = identity.type === "series" ? "series" : "movie";
    const cinemetaPromise = fetchJson(
        `${CINEMETA_BASE}/${metaType}/${encodeURIComponent(identity.imdbId)}.json`,
        controller.signal
    );

    if (identity.type === "series") {
        const [showRaw, cinemetaRaw] = await Promise.all([
            fetchJson(`${TVMAZE_BASE}/lookup/shows?imdb=${encodeURIComponent(identity.imdbId)}`, controller.signal),
            cinemetaPromise,
        ]);
        if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;

        const cine = parseCinemetaMetaCast(cinemetaRaw);
        if (cine.title) episodeInfo.showName = cine.title;
        episodeInfo.directors = cine.directors;

        if (showRaw && typeof showRaw === "object" && !Array.isArray(showRaw)) {
            const show = showRaw as Record<string, unknown>;
            tvmazeShowId = typeof show.id === "number" ? show.id : null;
            if (typeof show.name === "string") episodeInfo.showName = show.name;

            if (tvmazeShowId !== null) {
                const [rawMainCast, rawEpisodes] = await Promise.all([
                    fetchJson(`${TVMAZE_BASE}/shows/${tvmazeShowId}/cast`, controller.signal),
                    fetchJson(`${TVMAZE_BASE}/shows/${tvmazeShowId}/episodes`, controller.signal),
                ]);
                if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;

                mainCast = parseTvMazeCast(rawMainCast, "main");
                episodes = parseTvMazeEpisodesList(rawEpisodes);

                if (identity.season !== null && identity.episode !== null) {
                    const epMatch = episodes.find(
                        (e) => e.season === identity.season && e.episode === identity.episode
                    );
                    if (epMatch) {
                        matchedEpId = epMatch.id;
                        episodeInfo.episodeName = epMatch.name;
                        const cachedGuests = episodeGuestCache.get(epMatch.id);
                        if (cachedGuests) {
                            guestCast = cachedGuests;
                        } else {
                            const rawGuest = await fetchJson(
                                `${TVMAZE_BASE}/episodes/${epMatch.id}/guestcast`,
                                controller.signal
                            );
                            if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;
                            guestCast = parseTvMazeCast(rawGuest, "guest");
                            setBoundedCache(episodeGuestCache, epMatch.id, guestCast, MAX_EP_GUEST_CACHE);
                        }
                    }
                }

                members = mergeEpisodeCast(mainCast, guestCast);
                if (members.length > 0) sourceLabel = "TVMaze";
            }
        }

        // Fallback for brand-new shows not yet in TVMaze
        if (members.length === 0) {
            const wdRaw = await fetchWikidataSparql(buildWikidataTitleCastQuery(identity.imdbId), controller.signal);
            if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;
            const wdCast = parseWikidataCastResponse(wdRaw);
            members = mergeBilledAndWikidataCast(cine.members, wdCast);
            mainCast = members;
            sourceLabel = wdCast.length > 0 ? "Wikidata" : "Cinemeta";
        }
    } else {
        // Movie: fetch Cinemeta (billing order + directors) & Wikidata (full cast + character names + photos + IMDb IDs) in parallel
        const [cinemetaRaw, wdRaw] = await Promise.all([
            cinemetaPromise,
            fetchWikidataSparql(buildWikidataTitleCastQuery(identity.imdbId), controller.signal),
        ]);
        if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;

        const cine = parseCinemetaMetaCast(cinemetaRaw);
        if (cine.title) episodeInfo.showName = cine.title;
        episodeInfo.directors = cine.directors;

        const wdCast = parseWikidataCastResponse(wdRaw);
        members = mergeBilledAndWikidataCast(cine.members, wdCast);
        mainCast = members;
        sourceLabel = wdCast.length > 0 ? "Wikidata" : "Cinemeta";
    }

    if (activeMediaAbort === controller) {
        activeMediaAbort = null;
    }
    if (controller.signal.aborted || epoch !== mediaEpoch || !enabled) return;

    loadingCast = false;
    activeMainCast = mainCast;
    activeCast = members;
    activeEpisodeInfo = episodeInfo;
    activeSourceLabel = sourceLabel;
    activeEpisodes = episodes;
    selectedEpisodeId = matchedEpId;
    castError = members.length === 0 ? "No cast details available for this title." : null;

    setBoundedCache(
        mediaCache,
        identity.cacheKey,
        {
            mainCast,
            guestCast,
            members,
            episodeInfo,
            sourceLabel,
            tvmazeShowId,
            episodes,
            selectedEpisodeId: matchedEpId,
        },
        MAX_MEDIA_CACHE
    );
    renderAll();
}

async function selectEpisodeGuestCast(epId: number | null): Promise<void> {
    selectedEpisodeId = epId;
    if (epId === null) {
        activeCast = activeMainCast.slice();
        activeTab = "all";
        if (activeEpisodeInfo) {
            activeEpisodeInfo = { ...activeEpisodeInfo, season: null, episode: null, episodeName: null };
        }
        renderDrawer();
        return;
    }

    const ep = activeEpisodes.find((e) => e.id === epId) ?? null;
    if (ep && activeEpisodeInfo) {
        activeEpisodeInfo = {
            ...activeEpisodeInfo,
            season: ep.season,
            episode: ep.episode,
            episodeName: ep.name,
        };
    }

    const cached = episodeGuestCache.get(epId);
    if (cached) {
        activeCast = mergeEpisodeCast(activeMainCast, cached);
        renderDrawer();
        return;
    }

    const epoch = mediaEpoch;
    loadingEpisodeGuests = true;
    renderDrawer();

    const rawGuest = await fetchJson(`${TVMAZE_BASE}/episodes/${epId}/guestcast`);
    if (epoch !== mediaEpoch || !enabled) return;

    const guestCast = parseTvMazeCast(rawGuest, "guest");
    setBoundedCache(episodeGuestCache, epId, guestCast, MAX_EP_GUEST_CACHE);
    loadingEpisodeGuests = false;
    if (selectedEpisodeId === epId) {
        activeCast = mergeEpisodeCast(activeMainCast, guestCast);
    }
    renderDrawer();
}

async function loadActorProfile(member: CastMember): Promise<void> {
    if (profileCache.has(member.id)) {
        renderDrawer();
        return;
    }

    loadingProfileId = member.id;
    renderDrawer();

    const wikiSlug = encodeURIComponent(member.name.trim().replace(/\s+/g, "_"));
    const [wikiRaw, tvCreditsRaw] = await Promise.all([
        fetchJson(`${WIKI_SUMMARY_BASE}/${wikiSlug}`),
        member.tvmazePersonId !== null
            ? fetchJson(`${TVMAZE_BASE}/people/${member.tvmazePersonId}/castcredits?embed=show`)
            : Promise.resolve(null),
    ]);

    let bio: string | null = null;
    let wikipediaUrl: string | null = null;
    let wikipediaImage: string | null = null;
    let wikibaseItem: string | null = null;

    if (wikiRaw && typeof wikiRaw === "object" && !Array.isArray(wikiRaw)) {
        const w = wikiRaw as Record<string, unknown>;
        if (w.type !== "disambiguation") {
            if (typeof w.extract === "string" && w.extract.trim()) {
                bio = w.extract.trim();
            }
            const urls = w.content_urls as Record<string, unknown> | undefined;
            const desktop = urls && typeof urls === "object" ? (urls.desktop as Record<string, unknown> | undefined) : undefined;
            if (desktop && typeof desktop.page === "string") {
                wikipediaUrl = desktop.page;
            }
            const thumb = w.thumbnail as Record<string, unknown> | undefined;
            if (thumb && typeof thumb.source === "string" && /^https?:\/\//i.test(thumb.source)) {
                wikipediaImage = thumb.source.replace(/^http:\/\//i, "https://");
            }
            if (typeof w.wikibase_item === "string" && /^Q\d+$/i.test(w.wikibase_item)) {
                wikibaseItem = w.wikibase_item;
            }
        }
    }

    let imdbId = member.imdbPersonId;
    if (!imdbId && wikibaseItem) {
        const wdRaw = await fetchJson(
            `${WIKIDATA_API}?action=wbgetclaims&entity=${encodeURIComponent(wikibaseItem)}&property=P345&format=json&origin=*`
        );
        imdbId = parseWikidataImdbPersonId(wdRaw);
        if (imdbId) member.imdbPersonId = imdbId;
    }

    // Pull full Movie + TV filmography from Wikidata using actor's IMDb person ID
    let wdCredits: ActorCredit[] = [];
    if (imdbId) {
        const wdFilmRaw = await fetchWikidataSparql(buildWikidataActorFilmographyQuery(imdbId));
        wdCredits = parseWikidataFilmographyResponse(wdFilmRaw, activeIdentity?.imdbId ?? null);
    }

    const tvCredits = parseTvMazeCredits(tvCreditsRaw, activeIdentity?.imdbId ?? null);
    const mergedCredits = mergeActorCredits(tvCredits, wdCredits);

    const details: ActorProfileDetails = {
        bio,
        wikipediaUrl,
        wikipediaImage,
        imdbId,
        imdbUrl: buildImdbPersonUrl(imdbId, member.name),
        ageLabel: formatActorAge(member.birthday, member.deathday),
        credits: mergedCredits,
    };

    if (!member.actorImage && wikipediaImage) {
        member.actorImage = wikipediaImage;
    }

    setBoundedCache(profileCache, member.id, details, MAX_PROFILE_CACHE);
    if (loadingProfileId === member.id) {
        loadingProfileId = null;
    }
    if (drawerOpen && selectedMember?.id === member.id) {
        renderDrawer();
    }
}

function getRankedCast(): RankedCastMember[] {
    return sortCastForDisplay(activeCast, recentMentions, Date.now());
}

function sampleSubtitleMentions(): void {
    if (!enabled || !isEmbeddedMpvEnabled() || !isPlayerRoute() || activeCast.length === 0) return;
    const snap = getMpvPlaybackState();
    if (snap.paused) return;

    const now = Date.now();
    if (now - lastSubCheckAt < SUBTITLE_POLL_INTERVAL_MS) return;
    lastSubCheckAt = now;

    const subText = mpvPlayerAPI.getProperty("sub-text");
    if (!subText || subText === lastSubText) return;
    lastSubText = subText;

    const matchedIds = matchSubtitleMentions(subText, activeCast);
    if (matchedIds.length === 0) return;

    for (const id of matchedIds) {
        recentMentions.set(id, now);
    }
    if (drawerOpen && !selectedMember) {
        renderDrawer();
    }
}

function ensurePlayerBarButton(): void {
    if (!enabled || !isPlayerRoute()) {
        document.getElementById(BAR_BTN_ID)?.remove();
        return;
    }

    const menuBox = document.querySelector<HTMLElement>('[class*="control-bar-buttons-menu-container-"]');
    if (!menuBox) return;

    let btn = document.getElementById(BAR_BTN_ID) as HTMLDivElement | null;
    if (!btn) {
        ensureStyles();
        const children = Array.from(menuBox.children);
        const sibling =
            children.find(
                (el) =>
                    el.id !== "stremiosync-dock" &&
                    typeof el.className === "string" &&
                    el.className.includes("control-bar-button-") &&
                    !/\bdisabled\b/i.test(el.className)
            ) ||
            children.find(
                (el) => el.id !== "stremiosync-dock" && typeof el.className === "string" && el.className.includes("control-bar-button-")
            );
        btn = document.createElement("div");
        btn.id = BAR_BTN_ID;
        btn.setAttribute("role", "button");
        btn.setAttribute("tabindex", "0");
        if (sibling && typeof sibling.className === "string") {
            btn.className = sibling.className
                .split(/\s+/)
                .filter((c) => c && !/^(disabled|active|selected|open)$/i.test(c) && !/disabled/i.test(c))
                .join(" ");
        }
        btn.innerHTML = CAST_ICON_SVG;
        stopPlayerEventPropagation(btn);
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleDrawer();
        });
        btn.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                toggleDrawer();
            }
        });
        menuBox.insertBefore(btn, menuBox.firstChild);
    }

    btn.classList.toggle("is-active", drawerOpen);
}

function findActiveDetailActionBar(): { container: HTMLElement; shareBtn: HTMLElement | null } | null {
    const candidates = Array.from(document.querySelectorAll<HTMLElement>('div[class*="secondary-"]'));
    for (let i = candidates.length - 1; i >= 0; i--) {
        const sec = candidates[i];
        if (!isElementVisible(sec)) continue;
        const groups = sec.querySelectorAll(':scope > div[role="group"]:not(.tvtc-detail-pill-group)');
        if (groups.length === 0) continue;

        const shareBtn =
            sec.querySelector<HTMLElement>(
                `:scope > [class*="round-"]:not(.tvtc-detail-comments-btn):not(.tvtc-detail-status-btn):not(#${DETAIL_BTN_ID})`
            ) ||
            sec.querySelector<HTMLElement>(
                `:scope > [aria-label*="share" i]:not(.tvtc-detail-comments-btn):not(.tvtc-detail-status-btn):not(#${DETAIL_BTN_ID})`
            );
        return { container: sec, shareBtn };
    }
    return null;
}

function ensureDetailActionButton(): void {
    if (!enabled || !isDetailRoute()) {
        document.getElementById(DETAIL_BTN_ID)?.remove();
        return;
    }

    const bar = findActiveDetailActionBar();
    if (!bar) return;

    ensureStyles();
    let btn = document.getElementById(DETAIL_BTN_ID) as HTMLButtonElement | null;
    if (!btn) {
        btn = document.createElement("button");
        btn.id = DETAIL_BTN_ID;
        btn.type = "button";
        btn.setAttribute("aria-label", "Cast & Info");
        btn.setAttribute("data-imberio-tooltip", "Cast & Info");
        btn.innerHTML = CAST_ICON_SVG;
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            hideNativeTooltip();
            toggleDrawer();
        });
    } else if (!btn.getAttribute("data-imberio-tooltip")) {
        btn.setAttribute("data-imberio-tooltip", "Cast & Info");
    }

    // Match exact height/width of the adjacent Share button so it sits flush in the action bar
    if (bar.shareBtn) {
        const rect = bar.shareBtn.getBoundingClientRect();
        if (rect.width >= 32 && rect.width <= 64) {
            const size = `${Math.round(rect.width)}px`;
            btn.style.width = size;
            btn.style.height = size;
            btn.style.minWidth = size;
            btn.style.minHeight = size;
        }
    }

    // Place strictly left of Share (and right of Track / Comments)
    if (bar.shareBtn && bar.shareBtn.parentElement === bar.container) {
        if (btn.parentElement !== bar.container || btn.nextElementSibling !== bar.shareBtn) {
            bar.shareBtn.insertAdjacentElement("beforebegin", btn);
        }
    } else if (btn.parentElement !== bar.container) {
        bar.container.appendChild(btn);
    }

    btn.classList.toggle("is-active", drawerOpen);
}

function syncActionButtons(): void {
    ensurePlayerBarButton();
    ensureDetailActionButton();
}

function syncDomObserver(): void {
    const shouldObserve = enabled && isSupportedRoute();
    if (shouldObserve) {
        if (!unsubscribeDomObserver) {
            unsubscribeDomObserver = subscribeBodyMutations(() => {
                if (enabled && isSupportedRoute()) {
                    syncActionButtons();
                } else {
                    syncDomObserver();
                }
            });
        }
        syncActionButtons();
    } else if (unsubscribeDomObserver) {
        unsubscribeDomObserver();
        unsubscribeDomObserver = null;
        document.getElementById(BAR_BTN_ID)?.remove();
        document.getElementById(DETAIL_BTN_ID)?.remove();
    }
}

function getMountRoot(): HTMLElement | null {
    if (!document.body) return null;
    if (isPlayerRoute()) {
        return document.querySelector<HTMLElement>('[class*="player-container"]') || document.body;
    }
    return document.body;
}

function computePauseStripTopPx(): number {
    const navBar = document.querySelector<HTMLElement>(
        '[class*="player-container"] [class*="nav-bar-container-"], [class*="player-container"] [class*="horizontal-nav-bar-"]'
    );
    if (navBar) {
        const rect = navBar.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > 0 && rect.bottom < 220) {
            return Math.max(122, Math.round(rect.bottom + 14));
        }
    }
    return 122;
}

function renderPauseStrip(): void {
    const existing = document.getElementById(PAUSE_STRIP_ID);
    const snap = getMpvPlaybackState();
    const shouldShow = enabled
        && pauseStripEnabled
        && isPlayerRoute()
        && snap.paused
        && !drawerOpen
        && !stripDismissedForCurrentPause
        && activeCast.length > 0;

    if (!shouldShow) {
        existing?.remove();
        return;
    }

    const mountRoot = getMountRoot();
    if (!mountRoot) return;
    ensureStyles();

    const ranked = getRankedCast();
    const topFive = ranked.slice(0, 5);
    const topPx = computePauseStripTopPx();
    const sig = `${topPx}|${activeIdentity?.cacheKey || ""}|${topFive.map((m) => `${m.id}:${m.mentionedRecently ? 1 : 0}`).join(",")}|${ranked.length}`;

    if (existing && existing.dataset.sig === sig) return;
    existing?.remove();

    const strip = document.createElement("div");
    strip.id = PAUSE_STRIP_ID;
    strip.dataset.sig = sig;
    strip.style.top = `${topPx}px`;

    const head = document.createElement("div");
    head.className = "xray-strip-head";
    const epTag = activeEpisodeInfo && activeEpisodeInfo.season !== null && activeEpisodeInfo.episode !== null
        ? `S${String(activeEpisodeInfo.season).padStart(2, "0")}E${String(activeEpisodeInfo.episode).padStart(2, "0")}`
        : "Cast";
    const epTitle = activeEpisodeInfo?.episodeName || activeEpisodeInfo?.showName || "Cast & Scene";
    head.innerHTML = `<span class="xray-strip-ep">${escapeHtml(epTag)}</span><span>${escapeHtml(epTitle)}</span>`;

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "xray-strip-dismiss";
    dismissBtn.textContent = "×";
    stopPlayerEventPropagation(dismissBtn);
    dismissBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        stripDismissedForCurrentPause = true;
        renderPauseStrip();
    });
    stopPlayerEventPropagation(head);
    head.appendChild(dismissBtn);
    strip.appendChild(head);

    const chips = document.createElement("div");
    chips.className = "xray-strip-chips";

    for (const member of topFive) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = `xray-chip${member.mentionedRecently ? " is-scene" : ""}`;

        const imgUrl = member.characterImage || member.actorImage;
        const initials = getInitials(member.name);
        const avatarHtml = imgUrl
            ? `<img class="xray-chip-avatar" src="${escapeHtml(imgUrl)}" data-fallback-text="${escapeHtml(initials)}" alt="" />`
            : `<span class="xray-chip-avatar">${escapeHtml(initials)}</span>`;
        const primary = member.characterName || member.name;
        const secondary = member.characterName ? member.name : (member.roleKind === "guest" ? "Guest Star" : "Cast");

        chip.innerHTML = `
            ${avatarHtml}
            <span class="xray-chip-text">
                <span class="xray-chip-char">${escapeHtml(primary)}</span>
                <span class="xray-chip-actor">${escapeHtml(secondary)}</span>
            </span>
            ${member.mentionedRecently ? '<span class="xray-dot"></span>' : ""}
        `;
        stopPlayerEventPropagation(chip);
        chip.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openMemberProfile(member);
        });
        chips.appendChild(chip);
    }

    if (ranked.length > topFive.length) {
        const moreBtn = document.createElement("button");
        moreBtn.type = "button";
        moreBtn.className = "xray-chip xray-chip-more";
        moreBtn.textContent = `+${ranked.length - topFive.length} Cast`;
        stopPlayerEventPropagation(moreBtn);
        moreBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            drawerOpen = true;
            selectedMember = null;
            renderAll();
        });
        chips.appendChild(moreBtn);
    }

    strip.appendChild(chips);
    attachAvatarFallback(strip);
    mountRoot.appendChild(strip);
}

function buildAvatarHtml(member: CastMember, cls: string): string {
    const imgUrl = member.actorImage || member.characterImage;
    const initials = getInitials(member.name);
    if (imgUrl) {
        return `<img class="${cls}" src="${escapeHtml(imgUrl)}" data-fallback-text="${escapeHtml(initials)}" alt="" />`;
    }
    return `<span class="${cls}">${escapeHtml(initials)}</span>`;
}

function renderDrawer(): void {
    const existing = document.getElementById(DRAWER_ID);
    if (!enabled || !drawerOpen || !isSupportedRoute()) {
        existing?.remove();
        syncActionButtons();
        return;
    }

    const mountRoot = getMountRoot();
    if (!mountRoot) return;
    ensureStyles();

    let drawer: HTMLElement | null = existing;
    if (!drawer) {
        drawer = document.createElement("aside");
        drawer.id = DRAWER_ID;
        stopPlayerEventPropagation(drawer);
        mountRoot.appendChild(drawer);
    } else if (drawer.parentElement !== mountRoot) {
        mountRoot.appendChild(drawer);
    }

    drawer.classList.toggle("is-detail-mode", !isPlayerRoute());

    const epPrefix = activeEpisodeInfo && activeEpisodeInfo.season !== null && activeEpisodeInfo.episode !== null
        ? `S${String(activeEpisodeInfo.season).padStart(2, "0")}E${String(activeEpisodeInfo.episode).padStart(2, "0")}`
        : "";
    const titleText = selectedMember
        ? selectedMember.name
        : (activeEpisodeInfo?.showName || "Cast & Crew");
    const subText = selectedMember
        ? (selectedMember.characterName ? `as ${selectedMember.characterName}` : "Actor Profile")
        : [epPrefix, activeEpisodeInfo?.episodeName, activeCast.length > 0 ? `${activeCast.length} cast` : "", activeSourceLabel]
            .filter(Boolean)
            .join(" · ");

    drawer.innerHTML = "";

    // Header
    const header = document.createElement("div");
    header.className = "xray-header";

    if (selectedMember) {
        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "xray-pill-btn";
        backBtn.textContent = "← Cast";
        backBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectedMember = null;
            activeCreditTab = "all";
            renderDrawer();
        });
        header.appendChild(backBtn);
    } else {
        const titleWrap = document.createElement("div");
        titleWrap.className = "xray-title-wrap";
        titleWrap.innerHTML = `
            <div class="xray-title">${escapeHtml(titleText)}</div>
            <div class="xray-sub">${escapeHtml(subText || "Cast & Info")}</div>
        `;
        header.appendChild(titleWrap);
    }

    const headActions = document.createElement("div");
    headActions.className = "xray-head-actions";

    if (!selectedMember && isPlayerRoute()) {
        const pauseToggleBtn = document.createElement("button");
        pauseToggleBtn.type = "button";
        pauseToggleBtn.className = `xray-pill-btn${pauseStripEnabled ? " is-on" : ""}`;
        pauseToggleBtn.textContent = pauseStripEnabled ? "Pause Bar: On" : "Pause Bar: Off";
        pauseToggleBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            setCastXRayPauseStripState(!pauseStripEnabled);
        });
        headActions.appendChild(pauseToggleBtn);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "xray-close-btn";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeDrawer();
    });
    headActions.appendChild(closeBtn);
    header.appendChild(headActions);
    drawer.appendChild(header);

    if (selectedMember) {
        renderProfileBody(drawer, selectedMember);
        attachAvatarFallback(drawer);
        syncActionButtons();
        return;
    }

    const mainCount = activeCast.filter((m) => m.roleKind === "main").length;
    const guestCount = activeCast.filter((m) => m.roleKind === "guest").length;

    if (activeCast.length > 0 || activeEpisodes.length > 0) {
        const controls = document.createElement("div");
        controls.className = "xray-controls";

        if (activeEpisodes.length > 0) {
            const epSelect = document.createElement("select");
            epSelect.className = "xray-ep-select";

            const showAllOpt = document.createElement("option");
            showAllOpt.value = "";
            showAllOpt.textContent = "All Episodes · Main Show Cast";
            epSelect.appendChild(showAllOpt);

            for (const ep of activeEpisodes) {
                const opt = document.createElement("option");
                opt.value = String(ep.id);
                const code = `S${String(ep.season).padStart(2, "0")}E${String(ep.episode).padStart(2, "0")}`;
                opt.textContent = `${code} · ${ep.name}`;
                if (selectedEpisodeId === ep.id) opt.selected = true;
                epSelect.appendChild(opt);
            }
            epSelect.addEventListener("change", () => {
                const nextId = epSelect.value ? Number(epSelect.value) : null;
                void selectEpisodeGuestCast(Number.isFinite(nextId) ? nextId : null);
            });
            epSelect.addEventListener("keydown", (e) => e.stopPropagation());
            controls.appendChild(epSelect);
        }

        if (guestCount > 0) {
            const tabs = document.createElement("div");
            tabs.className = "xray-tabs";
            const tabDefs: Array<[CastFilterTab, string]> = [
                ["all", `All (${activeCast.length})`],
                ["main", `Main (${mainCount})`],
                ["guest", `Episode Guests (${guestCount})`],
            ];
            for (const [tabId, label] of tabDefs) {
                const tabBtn = document.createElement("button");
                tabBtn.type = "button";
                tabBtn.className = `xray-tab${activeTab === tabId ? " is-active" : ""}`;
                tabBtn.textContent = label;
                tabBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    activeTab = tabId;
                    renderDrawer();
                });
                tabs.appendChild(tabBtn);
            }
            controls.appendChild(tabs);
        }

        if (activeCast.length > 0) {
            const search = document.createElement("input");
            search.type = "text";
            search.className = "xray-search";
            search.placeholder = "Filter actor or character...";
            search.value = searchQuery;
            search.addEventListener("input", () => {
                searchQuery = search.value;
                renderCastListItems(body);
            });
            search.addEventListener("keydown", (e) => e.stopPropagation());
            controls.appendChild(search);
        }

        drawer.appendChild(controls);
    }

    const body = document.createElement("div");
    body.className = "xray-body";
    drawer.appendChild(body);

    renderCastListItems(body);
    syncActionButtons();
}

function renderCastListItems(body: HTMLElement): void {
    body.innerHTML = "";

    if (loadingCast || loadingEpisodeGuests) {
        body.innerHTML = `<div class="xray-empty">${loadingEpisodeGuests ? "Loading episode guest cast..." : "Loading cast..."}</div>`;
        return;
    }
    if (castError && activeCast.length === 0) {
        body.innerHTML = `<div class="xray-empty">${escapeHtml(castError)}</div>`;
        return;
    }

    if (activeEpisodeInfo && activeEpisodeInfo.directors.length > 0 && !searchQuery.trim()) {
        const dirEl = document.createElement("div");
        dirEl.className = "xray-director-bar";
        dirEl.innerHTML = `<b>Directed by</b> ${escapeHtml(activeEpisodeInfo.directors.join(", "))}`;
        body.appendChild(dirEl);
    }

    const ranked = getRankedCast();
    const query = searchQuery.trim().toLowerCase();
    const filtered = ranked.filter((m) => {
        if (activeTab !== "all" && m.roleKind !== activeTab) return false;
        if (!query) return true;
        return m.name.toLowerCase().includes(query)
            || (m.characterName ? m.characterName.toLowerCase().includes(query) : false);
    });

    if (filtered.length === 0) {
        body.innerHTML = `<div class="xray-empty">No matching actors found.</div>`;
        return;
    }

    for (const member of filtered) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "xray-card";

        const badges: string[] = [];
        if (member.mentionedRecently && isPlayerRoute()) {
            badges.push(`<span class="xray-badge xray-badge-scene">In scene</span>`);
        }
        if (member.roleKind === "guest") {
            badges.push(`<span class="xray-badge xray-badge-guest">Guest</span>`);
        }

        card.innerHTML = `
            ${buildAvatarHtml(member, "xray-avatar")}
            <span class="xray-card-info">
                <span class="xray-actor-name">${escapeHtml(member.name)}</span>
                <span class="xray-char-name">${escapeHtml(member.characterName ? `as ${member.characterName}` : "Cast")}</span>
            </span>
            <span class="xray-badges">${badges.join("")}</span>
        `;
        card.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openMemberProfile(member);
        });
        body.appendChild(card);
    }

    attachAvatarFallback(body);
}

function renderProfileBody(drawer: HTMLElement, member: CastMember): void {
    const body = document.createElement("div");
    body.className = "xray-body";
    drawer.appendChild(body);

    const profile = profileCache.get(member.id) ?? null;
    const isLoading = loadingProfileId === member.id && !profile;

    const facts = [
        profile?.ageLabel || formatActorAge(member.birthday, member.deathday),
        member.country,
        member.roleKind === "guest" ? "Episode Guest" : "Cast",
    ].filter(Boolean).join(" · ");

    const hero = document.createElement("div");
    hero.className = "xray-profile-hero";
    hero.innerHTML = `
        ${buildAvatarHtml(member, "xray-profile-img")}
        <div class="xray-profile-meta">
            <div class="xray-profile-name">${escapeHtml(member.name)}</div>
            ${member.characterName ? `<div class="xray-profile-char">as ${escapeHtml(member.characterName)}</div>` : ""}
            ${facts ? `<div class="xray-profile-facts">${escapeHtml(facts)}</div>` : ""}
        </div>
    `;
    body.appendChild(hero);

    const linkRow = document.createElement("div");
    linkRow.className = "xray-link-row";

    const imdbBtn = document.createElement("button");
    imdbBtn.type = "button";
    imdbBtn.className = "xray-pill-btn xray-imdb-btn";
    imdbBtn.textContent = "IMDb ↗";
    imdbBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openExternalHttps(profile?.imdbUrl || buildImdbPersonUrl(member.imdbPersonId, member.name));
    });
    linkRow.appendChild(imdbBtn);

    if (profile?.wikipediaUrl) {
        const wikiBtn = document.createElement("button");
        wikiBtn.type = "button";
        wikiBtn.className = "xray-pill-btn";
        wikiBtn.textContent = "Wikipedia ↗";
        wikiBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openExternalHttps(profile.wikipediaUrl);
        });
        linkRow.appendChild(wikiBtn);
    }

    if (member.tvmazeUrl) {
        const tvmBtn = document.createElement("button");
        tvmBtn.type = "button";
        tvmBtn.className = "xray-pill-btn";
        tvmBtn.textContent = "TVMaze ↗";
        tvmBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openExternalHttps(member.tvmazeUrl);
        });
        linkRow.appendChild(tvmBtn);
    }
    body.appendChild(linkRow);

    if (isLoading) {
        const loadingEl = document.createElement("div");
        loadingEl.className = "xray-empty";
        loadingEl.textContent = "Loading bio and filmography...";
        body.appendChild(loadingEl);
        return;
    }

    if (profile?.bio) {
        const bioLabel = document.createElement("div");
        bioLabel.className = "xray-section-label";
        bioLabel.style.margin = "8px 4px 6px";
        bioLabel.textContent = "Biography";
        body.appendChild(bioLabel);

        const bioEl = document.createElement("p");
        bioEl.className = "xray-bio";
        bioEl.textContent = profile.bio;
        body.appendChild(bioEl);
    }

    if (profile && profile.credits.length > 0) {
        const moviesCount = profile.credits.filter((c) => c.mediaType === "movie").length;
        const seriesCount = profile.credits.filter((c) => c.mediaType === "series").length;

        const secRow = document.createElement("div");
        secRow.className = "xray-section-row";
        const label = document.createElement("div");
        label.className = "xray-section-label";
        label.textContent = "Known For";
        secRow.appendChild(label);

        if (moviesCount > 0 && seriesCount > 0) {
            const cTabs = document.createElement("div");
            cTabs.className = "xray-tabs";
            const defs: Array<[CreditFilterTab, string]> = [
                ["all", "All"],
                ["movie", `Movies (${moviesCount})`],
                ["series", `TV (${seriesCount})`],
            ];
            for (const [id, text] of defs) {
                const tBtn = document.createElement("button");
                tBtn.type = "button";
                tBtn.className = `xray-tab${activeCreditTab === id ? " is-active" : ""}`;
                tBtn.textContent = text;
                tBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    activeCreditTab = id;
                    renderDrawer();
                });
                cTabs.appendChild(tBtn);
            }
            secRow.appendChild(cTabs);
        }
        body.appendChild(secRow);

        const visibleCredits = activeCreditTab === "all"
            ? profile.credits
            : profile.credits.filter((c) => c.mediaType === activeCreditTab);

        for (const credit of visibleCredits) {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "xray-credit";

            const fallbackTag = credit.mediaType === "movie" ? "FILM" : "TV";
            const posterHtml = credit.poster
                ? `<img class="xray-poster" src="${escapeHtml(credit.poster)}" data-fallback-text="${fallbackTag}" alt="" />`
                : `<span class="xray-poster">${fallbackTag}</span>`;
            const metaLine = [
                credit.characterName ? `as ${credit.characterName}` : null,
                credit.year,
                credit.mediaType === "movie" ? "Movie" : "Series",
                credit.rating !== null ? `★ ${credit.rating.toFixed(1)}` : null,
            ].filter(Boolean).join(" · ");

            row.innerHTML = `
                ${posterHtml}
                <span class="xray-card-info">
                    <span class="xray-actor-name">${escapeHtml(credit.title)}</span>
                    <span class="xray-char-name">${escapeHtml(metaLine)}</span>
                </span>
                ${credit.imdbId ? '<span class="xray-play-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>' : ""}
            `;
            row.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (credit.imdbId) {
                    closeDrawer();
                    const routeType = credit.mediaType === "movie" ? "movie" : "series";
                    window.location.hash = `#/detail/${routeType}/${encodeURIComponent(credit.imdbId)}`;
                } else {
                    openExternalHttps(credit.tvmazeUrl);
                }
            });
            body.appendChild(row);
        }
    }
}

function renderAll(): void {
    syncActionButtons();
    renderDrawer();
    renderPauseStrip();
}

function openMemberProfile(member: CastMember): void {
    drawerOpen = true;
    selectedMember = member;
    activeCreditTab = "all";
    pushEscLayer({
        id: "cast-xray-drawer",
        tier: "popup",
        isOpen: () => drawerOpen,
        close: () => closeDrawer(),
    });
    renderAll();
    void loadActorProfile(member);
}

function closeDrawer(): void {
    drawerOpen = false;
    selectedMember = null;
    activeCreditTab = "all";
    removeEscLayer("cast-xray-drawer");
    renderAll();
}

function toggleDrawer(): void {
    if (!enabled || !isSupportedRoute()) return;
    drawerOpen = !drawerOpen;
    if (!drawerOpen) {
        selectedMember = null;
        activeCreditTab = "all";
        removeEscLayer("cast-xray-drawer");
    } else {
        pushEscLayer({
            id: "cast-xray-drawer",
            tier: "popup",
            isOpen: () => drawerOpen,
            close: () => closeDrawer(),
        });
        if (!activeIdentity && !loadingCast) {
            startMediaLookup();
        }
    }
    renderAll();
}

function resetSession(): void {
    mediaEpoch++;
    clearRetryTimers();
    abortMediaFetch();
    drawerOpen = false;
    removeEscLayer("cast-xray-drawer");
    selectedMember = null;
    stripDismissedForCurrentPause = false;
    activeTab = "all";
    activeCreditTab = "all";
    searchQuery = "";
    activeIdentity = null;
    activeMainCast = [];
    activeCast = [];
    activeEpisodeInfo = null;
    activeSourceLabel = "";
    activeEpisodes = [];
    selectedEpisodeId = null;
    loadingCast = false;
    loadingEpisodeGuests = false;
    castError = null;
    loadingProfileId = null;
    lastSubText = "";
    recentMentions.clear();
    document.getElementById(DRAWER_ID)?.remove();
    document.getElementById(PAUSE_STRIP_ID)?.remove();
}

async function resolveIdentityAndFetch(epoch: number): Promise<boolean> {
    if (epoch !== mediaEpoch || !enabled || !isSupportedRoute()) return false;

    let identity = getHashIdentity();
    if (!identity) {
        const ctx = await readStremioMediaContext();
        if (epoch !== mediaEpoch || !enabled || !isSupportedRoute()) return false;
        if (ctx) {
            identity = extractSkipMediaIdentity(ctx);
        }
    }
    if (!identity) return false;

    if (activeIdentity && activeIdentity.cacheKey === identity.cacheKey && (activeCast.length > 0 || loadingCast)) {
        return true;
    }

    activeIdentity = identity;
    void fetchCastForIdentity(identity, epoch);
    return true;
}

function startMediaLookup(): void {
    resetSession();
    if (!enabled || !isSupportedRoute()) {
        syncDomObserver();
        return;
    }

    syncDomObserver();
    const epoch = mediaEpoch;
    void resolveIdentityAndFetch(epoch).then((found) => {
        if (found || epoch !== mediaEpoch || !enabled || !isSupportedRoute()) return;
        for (const delay of [450, 1200, 2400]) {
            const timer = setTimeout(() => {
                if (epoch !== mediaEpoch || !enabled || !isSupportedRoute() || activeIdentity) return;
                void resolveIdentityAndFetch(epoch);
            }, delay);
            retryTimers.push(timer);
        }
    });
}

export function isCastXRayEnabled(): boolean {
    return enabled;
}

export function isCastXRayPauseStripEnabled(): boolean {
    return pauseStripEnabled;
}

export function syncCastXRaySettingsUI(): void {
    const mainToggle = document.getElementById(ENABLED_TOGGLE_ID);
    if (mainToggle) {
        mainToggle.classList.toggle("checked", enabled);
        mainToggle.setAttribute("aria-checked", enabled ? "true" : "false");
    }
    const pauseToggle = document.getElementById(PAUSE_TOGGLE_ID);
    if (pauseToggle) {
        pauseToggle.classList.toggle("checked", pauseStripEnabled);
        pauseToggle.setAttribute("aria-checked", pauseStripEnabled ? "true" : "false");
    }
    const pauseRow = document.getElementById("castxrayPauseStripRow");
    if (pauseRow) {
        pauseRow.style.display = enabled ? "" : "none";
    }
}

export function setCastXRayEnabledState(nextEnabled: boolean): void {
    enabled = Boolean(nextEnabled);
    writeBoolStorage(STORAGE_KEYS.CAST_XRAY_ENABLED, enabled);
    syncCastXRaySettingsUI();

    if (!enabled) {
        resetSession();
        syncDomObserver();
    } else if (isSupportedRoute()) {
        startMediaLookup();
    }
}

export function setCastXRayPauseStripState(nextEnabled: boolean): void {
    pauseStripEnabled = Boolean(nextEnabled);
    writeBoolStorage(STORAGE_KEYS.CAST_XRAY_PAUSE_STRIP, pauseStripEnabled);
    stripDismissedForCurrentPause = false;
    syncCastXRaySettingsUI();
    renderAll();
}

export function setupCastXRayControl(): void {
    if (initialized) return;
    initialized = true;
    enabled = readBoolStorage(STORAGE_KEYS.CAST_XRAY_ENABLED, true);
    pauseStripEnabled = readBoolStorage(STORAGE_KEYS.CAST_XRAY_PAUSE_STRIP, true);

    if (isEmbeddedMpvEnabled()) {
        subscribeMpvPlayback((event) => {
            if (!enabled) return;
            if (event === "pause") {
                stripDismissedForCurrentPause = false;
                renderPauseStrip();
            } else if (event === "play") {
                stripDismissedForCurrentPause = false;
                renderPauseStrip();
            } else if (event === "timeupdate") {
                sampleSubtitleMentions();
            } else if (event === "ended") {
                if (isPlayerRoute()) {
                    resetSession();
                    syncDomObserver();
                }
            }
        });
    }

    window.addEventListener(
        "keydown",
        (e: KeyboardEvent) => {
            if (!enabled || !isSupportedRoute()) return;
            if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
            if (isEditableTarget(e.target)) return;
            if (e.key.toLowerCase() === "x" && isPlayerRoute()) {
                e.preventDefault();
                e.stopPropagation();
                toggleDrawer();
            }
        },
        true
    );

    const onRouteChange = () => {
        if (!enabled) return;
        if (isSupportedRoute()) {
            const nextId = getHashIdentity();
            if (!activeIdentity || (nextId && nextId.cacheKey !== activeIdentity.cacheKey)) {
                startMediaLookup();
            } else {
                syncDomObserver();
                renderAll();
            }
        } else {
            resetSession();
            syncDomObserver();
        }
    };

    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);

    if (enabled && isSupportedRoute()) {
        startMediaLookup();
    }
}

import { STORAGE_KEYS } from "../../../constants";
import type { ChapterInfo } from "../../../interfaces/PlayerEnhancements";
import Helpers from "../../../utils/Helpers";
import { parsePlayerHashVideoId } from "../../../utils/NextEpisodeMatcher";
import {
    SkipMediaIdentity,
    SkipSegment,
    extractSkipMediaIdentity,
    findActiveSkipSegment,
    getSkipTargetSeconds,
    getSkippedLabel,
    resolveSkipSegments,
} from "../../../utils/SkipSegments";
import { mpvPlayerAPI } from "../../api/mpvPlayer";
import { getMpvPlaybackState, subscribeMpvPlayback } from "../mpvPlaybackState";
import { sendShellMessageToMain } from "../mpvShellBridge";

const STYLE_ID = "imberio-skip-intro-styles";
const OVERLAY_ID = "imberio-skip-intro-overlay";
const TOGGLE_ID = "skipintroToggle";
const INTRODB_ENDPOINT = "https://api.introdb.app/segments";
const THEINTRODB_ENDPOINT = "https://api.theintrodb.org/v3/media";
const API_TIMEOUT_MS = 5000;
const UNDO_DURATION_MS = 4500;
const MAX_CACHE_ENTRIES = 50;

interface ApiCacheEntry {
    introDb: unknown;
    theIntroDb: unknown;
}

interface ActiveUndoState {
    fromSec: number;
    label: string;
    segmentKey: string;
}

interface RawPlayerContext {
    metaId: string | null;
    videoId: string | null;
    type: string | null;
    season: number | null;
    episode: number | null;
}

let initialized = false;
let enabled = true;
let activePath = "";
let activeIdentity: SkipMediaIdentity | null = null;
let activeChapters: ChapterInfo[] = [];
let activeApiData: ApiCacheEntry | null = null;
let resolvedSegments: SkipSegment[] = [];
let visibleSegment: SkipSegment | null = null;
let undoState: ActiveUndoState | null = null;
let undoTimer: ReturnType<typeof setTimeout> | null = null;
let contextRetryTimers: Array<ReturnType<typeof setTimeout>> = [];
let fetchEpoch = 0;
let activeAbort: AbortController | null = null;

const suppressedSegmentKeys = new Set<string>();
const apiCache = new Map<string, ApiCacheEntry>();

function readStoredEnabled(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEYS.SKIP_INTRO_ENABLED) !== "false";
    } catch {
        return true;
    }
}

function isPlayerRoute(): boolean {
    const hash = window.location.hash || "";
    if (hash.startsWith("#/player") || hash.includes("/player/")) return true;
    return document.querySelector('[class*="player-container"]') !== null;
}

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function getSegmentKey(seg: SkipSegment): string {
    return `${seg.kind}:${Math.round(seg.startSec)}:${Math.round(seg.endSec)}`;
}

function seekMpvAbsolute(targetSec: number): void {
    if (!Number.isFinite(targetSec) || targetSec < 0) return;
    sendShellMessageToMain(JSON.stringify({
        type: 6,
        args: ["mpv-command", ["seek", String(targetSec), "absolute"]],
    }));
}

function ensureStyles(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        @keyframes imberioSkipFadeIn {
            from { opacity: 0; transform: translateY(8px) scale(0.97); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes imberioSkipCountdown {
            from { transform: scaleX(1); }
            to { transform: scaleX(0); }
        }
        #${OVERLAY_ID} {
            position: fixed;
            right: 32px;
            bottom: 112px;
            z-index: 99990;
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 10px;
            pointer-events: none;
            font-family: inherit;
        }
        #${OVERLAY_ID} .imberio-skip-btn {
            pointer-events: auto;
            display: inline-flex;
            align-items: center;
            gap: 9px;
            padding: 9px 15px 9px 16px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.42);
            background: linear-gradient(135deg, rgba(24, 21, 44, 0.72), rgba(16, 15, 30, 0.62));
            backdrop-filter: blur(24px) saturate(190%);
            -webkit-backdrop-filter: blur(24px) saturate(190%);
            color: #f5f3ff;
            font-size: 13.5px;
            font-weight: 600;
            letter-spacing: 0.01em;
            line-height: 1;
            cursor: pointer;
            box-shadow: 0 10px 28px rgba(6, 5, 18, 0.52), 0 0 18px rgba(123, 91, 245, 0.2), inset 0 1px 0 rgba(196, 181, 253, 0.24);
            transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), background 150ms ease, border-color 150ms ease, box-shadow 160ms ease;
            animation: imberioSkipFadeIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
            user-select: none;
            outline: none;
        }
        #${OVERLAY_ID} .imberio-skip-btn:hover {
            background: linear-gradient(135deg, rgba(123, 91, 245, 0.34), rgba(32, 27, 62, 0.8));
            border-color: rgba(180, 160, 255, 0.7);
            transform: translateY(-1px);
            box-shadow: 0 12px 30px rgba(6, 5, 18, 0.55), 0 0 24px rgba(123, 91, 245, 0.34), inset 0 1px 0 rgba(221, 214, 254, 0.34);
        }
        #${OVERLAY_ID} .imberio-skip-btn:active {
            transform: scale(0.98);
        }
        #${OVERLAY_ID} .imberio-skip-icon {
            width: 14px;
            height: 14px;
            color: #c4b5fd;
            flex-shrink: 0;
            display: block;
        }
        #${OVERLAY_ID} .imberio-skip-key {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 20px;
            height: 20px;
            border-radius: 9999px;
            background: rgba(167, 139, 250, 0.2);
            border: 1px solid rgba(167, 139, 250, 0.3);
            color: #ddd6fe;
            font-size: 11px;
            font-weight: 700;
        }
        #${OVERLAY_ID} .imberio-skip-undo {
            pointer-events: auto;
            position: relative;
            overflow: hidden;
            display: inline-flex;
            align-items: center;
            gap: 10px;
            padding: 6px 8px 6px 14px;
            border-radius: 9999px;
            border: 1px solid rgba(155, 130, 255, 0.36);
            background: linear-gradient(135deg, rgba(24, 21, 44, 0.76), rgba(16, 15, 30, 0.68));
            backdrop-filter: blur(24px) saturate(190%);
            -webkit-backdrop-filter: blur(24px) saturate(190%);
            color: #f5f3ff;
            font-size: 12.5px;
            font-weight: 600;
            line-height: 1;
            box-shadow: 0 10px 28px rgba(6, 5, 18, 0.5), 0 0 16px rgba(123, 91, 245, 0.16), inset 0 1px 0 rgba(196, 181, 253, 0.2);
            animation: imberioSkipFadeIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
            user-select: none;
        }
        #${OVERLAY_ID} .imberio-skip-undo-btn {
            padding: 4px 11px;
            border-radius: 9999px;
            border: 1px solid rgba(167, 139, 250, 0.32);
            background: rgba(167, 139, 250, 0.18);
            color: #f5f3ff;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: background-color 140ms ease, border-color 140ms ease;
            outline: none;
        }
        #${OVERLAY_ID} .imberio-skip-undo-btn:hover {
            background: rgba(167, 139, 250, 0.32);
            border-color: rgba(196, 181, 253, 0.55);
        }
        #${OVERLAY_ID} .imberio-skip-undo-bar {
            position: absolute;
            left: 16px;
            right: 16px;
            bottom: 0;
            height: 2px;
            border-radius: 9999px;
            background: rgba(196, 181, 253, 0.85);
            transform-origin: left center;
            animation: imberioSkipCountdown ${UNDO_DURATION_MS}ms linear forwards;
        }
    `;
    document.head.appendChild(style);
}

function getOrCreateOverlay(): HTMLDivElement | null {
    if (!document.body) return null;
    ensureStyles();

    const mountRoot = document.querySelector<HTMLElement>('[class*="player-container"]') || document.body;
    let overlay = document.getElementById(OVERLAY_ID) as HTMLDivElement | null;
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = OVERLAY_ID;
        mountRoot.appendChild(overlay);
    } else if (overlay.parentElement !== mountRoot) {
        mountRoot.appendChild(overlay);
    }
    return overlay;
}

function removeOverlay(): void {
    document.getElementById(OVERLAY_ID)?.remove();
}

function stopPointerPropagation(el: HTMLElement): void {
    const stop = (e: Event) => {
        e.stopPropagation();
    };
    el.addEventListener("mousedown", stop);
    el.addEventListener("pointerdown", stop);
    el.addEventListener("dblclick", stop);
}

function clearUndoState(): void {
    if (undoTimer !== null) {
        clearTimeout(undoTimer);
        undoTimer = null;
    }
    undoState = null;
}

function clearRetryTimers(): void {
    for (const timer of contextRetryTimers) clearTimeout(timer);
    contextRetryTimers = [];
}

function abortPendingFetch(): void {
    if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
    }
}

function performSkip(seg: SkipSegment): void {
    const snap = getMpvPlaybackState();
    const fromSec = Math.max(0, Number.isFinite(snap.timePos) ? snap.timePos - 0.25 : seg.startSec);
    const targetSec = getSkipTargetSeconds(seg, snap.duration);

    seekMpvAbsolute(targetSec);
    visibleSegment = null;
    clearUndoState();

    undoState = {
        fromSec: Number(fromSec.toFixed(2)),
        label: getSkippedLabel(seg.kind),
        segmentKey: getSegmentKey(seg),
    };
    undoTimer = setTimeout(() => {
        undoTimer = null;
        undoState = null;
        renderOverlay();
    }, UNDO_DURATION_MS);

    renderOverlay();
}

function performUndo(): void {
    if (!undoState) return;
    const { fromSec, segmentKey } = undoState;
    suppressedSegmentKeys.add(segmentKey);
    clearUndoState();
    seekMpvAbsolute(fromSec);
    visibleSegment = null;
    renderOverlay();
}

function renderOverlay(): void {
    if (!enabled || !isPlayerRoute()) {
        removeOverlay();
        return;
    }

    if (!visibleSegment && !undoState) {
        removeOverlay();
        return;
    }

    const overlay = getOrCreateOverlay();
    if (!overlay) return;

    const nextSig = visibleSegment
        ? `skip:${getSegmentKey(visibleSegment)}:${visibleSegment.label}`
        : `undo:${undoState?.segmentKey}:${undoState?.label}`;

    if (overlay.dataset.sig === nextSig) return;
    overlay.dataset.sig = nextSig;
    overlay.innerHTML = "";

    if (visibleSegment) {
        const seg = visibleSegment;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "imberio-skip-btn";
        btn.innerHTML = `
            <svg class="imberio-skip-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/>
            </svg>
            <span>${seg.label}</span>
            <span class="imberio-skip-key">S</span>
        `;
        stopPointerPropagation(btn);
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            performSkip(seg);
        });
        overlay.appendChild(btn);
        return;
    }

    if (undoState) {
        const pill = document.createElement("div");
        pill.className = "imberio-skip-undo";

        const text = document.createElement("span");
        text.textContent = undoState.label;

        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "imberio-skip-undo-btn";
        undoBtn.textContent = "Undo";
        stopPointerPropagation(undoBtn);
        undoBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            performUndo();
        });

        const bar = document.createElement("div");
        bar.className = "imberio-skip-undo-bar";

        stopPointerPropagation(pill);
        pill.appendChild(text);
        pill.appendChild(undoBtn);
        pill.appendChild(bar);
        overlay.appendChild(pill);
    }
}

function updateActiveVisibility(): void {
    if (!enabled || !isPlayerRoute()) {
        visibleSegment = null;
        renderOverlay();
        return;
    }

    const snap = getMpvPlaybackState();
    const candidate = findActiveSkipSegment(resolvedSegments, snap.timePos, snap.duration);

    if (candidate && suppressedSegmentKeys.has(getSegmentKey(candidate))) {
        visibleSegment = null;
    } else {
        visibleSegment = candidate;
    }

    if (visibleSegment && undoState && undoState.segmentKey !== getSegmentKey(visibleSegment)) {
        clearUndoState();
    }

    renderOverlay();
}

function recomputeSegments(): void {
    const durationSec = getMpvPlaybackState().duration;
    resolvedSegments = resolveSkipSegments({
        chapters: activeChapters,
        introDb: activeApiData?.introDb ?? null,
        theIntroDb: activeApiData?.theIntroDb ?? null,
        durationSec,
    });
    updateActiveVisibility();
}

async function fetchJsonWithTimeout(url: string, signal: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
        const res = await fetch(url, {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: controller.signal,
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", onParentAbort);
    }
}

function setApiCache(key: string, entry: ApiCacheEntry): void {
    if (apiCache.has(key)) {
        apiCache.delete(key);
    } else if (apiCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = apiCache.keys().next().value;
        if (typeof oldestKey === "string") apiCache.delete(oldestKey);
    }
    apiCache.set(key, entry);
}

async function fetchApiSegmentsForIdentity(identity: SkipMediaIdentity, epoch: number): Promise<void> {
    const cached = apiCache.get(identity.cacheKey);
    if (cached) {
        if (epoch !== fetchEpoch || !enabled) return;
        activeApiData = cached;
        recomputeSegments();
        return;
    }

    abortPendingFetch();
    const controller = new AbortController();
    activeAbort = controller;

    const tidbParams = new URLSearchParams({ imdb_id: identity.imdbId });
    if (identity.type === "series" && identity.season !== null && identity.episode !== null) {
        tidbParams.set("season", String(identity.season));
        tidbParams.set("episode", String(identity.episode));
    }
    const tidbUrl = `${THEINTRODB_ENDPOINT}?${tidbParams.toString()}`;

    let idbPromise: Promise<unknown> = Promise.resolve(null);
    if (identity.type === "series" && identity.season !== null && identity.episode !== null) {
        const idbParams = new URLSearchParams({
            imdb_id: identity.imdbId,
            season: String(identity.season),
            episode: String(identity.episode),
        });
        idbPromise = fetchJsonWithTimeout(`${INTRODB_ENDPOINT}?${idbParams.toString()}`, controller.signal);
    }

    const [introDb, theIntroDb] = await Promise.all([
        idbPromise,
        fetchJsonWithTimeout(tidbUrl, controller.signal),
    ]);

    if (activeAbort === controller) {
        activeAbort = null;
    }
    if (controller.signal.aborted || epoch !== fetchEpoch || !enabled) return;

    const entry: ApiCacheEntry = { introDb, theIntroDb };
    setApiCache(identity.cacheKey, entry);
    activeApiData = entry;
    recomputeSegments();
}

async function readStremioMediaContext(): Promise<RawPlayerContext | null> {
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

async function resolveCurrentIdentityAndFetch(epoch: number): Promise<boolean> {
    if (epoch !== fetchEpoch || !enabled || !isPlayerRoute()) return false;

    const hashParsed = parsePlayerHashVideoId(window.location.hash);
    let identity = hashParsed
        ? extractSkipMediaIdentity({
            metaId: hashParsed.metaId,
            videoId: hashParsed.videoId,
            type: hashParsed.type,
        })
        : null;

    if (!identity) {
        const ctx = await readStremioMediaContext();
        if (epoch !== fetchEpoch || !enabled || !isPlayerRoute()) return false;
        if (ctx) {
            identity = extractSkipMediaIdentity(ctx);
        }
    }

    if (!identity) return false;
    if (activeIdentity && activeIdentity.cacheKey === identity.cacheKey && activeApiData) {
        return true;
    }

    activeIdentity = identity;
    void fetchApiSegmentsForIdentity(identity, epoch);
    return true;
}

function resetMediaSession(preserveChapters = false): void {
    fetchEpoch++;
    clearRetryTimers();
    abortPendingFetch();
    clearUndoState();
    suppressedSegmentKeys.clear();
    activeIdentity = null;
    activeApiData = null;
    if (!preserveChapters) activeChapters = [];
    resolvedSegments = [];
    visibleSegment = null;
    removeOverlay();
}

function refreshChaptersOnly(): void {
    if (!enabled || !isPlayerRoute()) return;
    const epoch = fetchEpoch;
    mpvPlayerAPI.getChapters().then((list) => {
        if (epoch !== fetchEpoch || !enabled) return;
        applyChapters(list);
    }).catch(() => {});
}

function getHashIdentity(): SkipMediaIdentity | null {
    const hashParsed = parsePlayerHashVideoId(window.location.hash);
    if (!hashParsed) return null;
    return extractSkipMediaIdentity({
        metaId: hashParsed.metaId,
        videoId: hashParsed.videoId,
        type: hashParsed.type,
    });
}

function startMediaLookup(preserveChapters = false): void {
    resetMediaSession(preserveChapters);
    if (!enabled || !isPlayerRoute()) return;

    const epoch = fetchEpoch;
    mpvPlayerAPI.getChapters().then((list) => {
        if (epoch !== fetchEpoch || !enabled) return;
        applyChapters(list);
    }).catch(() => {});

    void resolveCurrentIdentityAndFetch(epoch).then((found) => {
        if (found || epoch !== fetchEpoch || !enabled || !isPlayerRoute()) return;
        for (const delay of [400, 1100, 2200]) {
            const timer = setTimeout(() => {
                if (epoch !== fetchEpoch || !enabled || !isPlayerRoute() || activeIdentity) return;
                void resolveCurrentIdentityAndFetch(epoch);
            }, delay);
            contextRetryTimers.push(timer);
        }
    });
}

function applyChapters(list: ChapterInfo[]): void {
    activeChapters = Array.isArray(list)
        ? list
            .filter((ch) => ch && typeof ch.time === "number" && Number.isFinite(ch.time))
            .map((ch) => ({ title: String(ch.title || ""), time: ch.time }))
            .sort((a, b) => a.time - b.time)
        : [];
    recomputeSegments();
}

export function isSkipIntroEnabled(): boolean {
    return enabled;
}

export function syncSkipIntroSettingsUI(): void {
    const toggle = document.getElementById(TOGGLE_ID);
    if (!toggle) return;
    toggle.classList.toggle("checked", enabled);
    toggle.setAttribute("aria-checked", enabled ? "true" : "false");
}

export function setSkipIntroEnabledState(nextEnabled: boolean): void {
    enabled = Boolean(nextEnabled);
    try {
        localStorage.setItem(STORAGE_KEYS.SKIP_INTRO_ENABLED, enabled ? "true" : "false");
    } catch {
        // Ignore storage quota errors
    }
    syncSkipIntroSettingsUI();

    if (!enabled) {
        resetMediaSession(false);
    } else if (isPlayerRoute()) {
        startMediaLookup(false);
    }
}

export function setupSkipIntroControl(): void {
    if (initialized) return;
    initialized = true;
    enabled = readStoredEnabled();

    mpvPlayerAPI.onChaptersUpdated((list) => {
        if (!enabled || !isPlayerRoute()) return;
        applyChapters(list);
    });

    subscribeMpvPlayback((event, snap) => {
        if (!enabled) return;
        if (event === "load") {
            const nextPath = snap.path || "";
            if (nextPath && nextPath !== activePath) {
                activePath = nextPath;
                const hashId = getHashIdentity();
                if (activeIdentity && hashId && hashId.cacheKey === activeIdentity.cacheKey) {
                    clearUndoState();
                    suppressedSegmentKeys.clear();
                    activeChapters = [];
                    recomputeSegments();
                    refreshChaptersOnly();
                } else {
                    startMediaLookup(false);
                }
            }
        } else if (event === "ended") {
            activePath = "";
            resetMediaSession(false);
        } else if (event === "duration") {
            recomputeSegments();
        } else if (event === "timeupdate" || event === "seeked") {
            updateActiveVisibility();
        }
    });

    window.addEventListener(
        "keydown",
        (e: KeyboardEvent) => {
            if (!enabled || !visibleSegment || !isPlayerRoute()) return;
            if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
            if (isEditableTarget(e.target)) return;
            if (e.key.toLowerCase() === "s") {
                e.preventDefault();
                e.stopPropagation();
                performSkip(visibleSegment);
            }
        },
        true
    );

    const onRouteChange = () => {
        if (!enabled) return;
        if (isPlayerRoute()) {
            const nextIdentity = getHashIdentity();
            if (!activeIdentity || (nextIdentity && nextIdentity.cacheKey !== activeIdentity.cacheKey)) {
                startMediaLookup(false);
            } else {
                updateActiveVisibility();
            }
        } else {
            activePath = "";
            resetMediaSession(false);
        }
    };

    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);

    if (enabled && isPlayerRoute()) {
        startMediaLookup(false);
    }
}

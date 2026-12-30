import { ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../../constants";
import PlayerState from "../../interfaces/PlayerState";
import PlaybackState from "../../utils/PlaybackState";
import { mpvPlayerAPI } from "../api/mpvPlayer";
import { isEmbeddedMpvEnabled } from "./mpvShellBridge";
import { getMpvPlaybackState, subscribeMpvPlayback } from "./mpvPlaybackState";

let initialized = false;
let silentAudioEl: HTMLAudioElement | null = null;
let silentAudioUrl: string | null = null;
let activeMeta: PlayerState | null = null;
let navEpoch = 0;
let lastPositionSyncAt = 0;
let lastThumbarSig = "";

function createSilentWavBlobUrl(): string {
    // Valid 1-second 8kHz mono 8-bit PCM WAV filled with digital silence (0x80 = zero amplitude in unsigned 8-bit PCM)
    const sampleRate = 8000;
    const dataBytes = sampleRate;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    const writeStr = (off: number, s: string) => {
        for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true); // 8-bit
    writeStr(36, "data");
    view.setUint32(40, dataBytes, true);
    new Uint8Array(buffer, 44).fill(0x80);
    return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
}

function ensureSilentAudio(): HTMLAudioElement {
    if (silentAudioEl && silentAudioEl.isConnected) return silentAudioEl;
    if (!silentAudioUrl) {
        silentAudioUrl = createSilentWavBlobUrl();
    }
    const audio = document.createElement("audio");
    audio.id = "imberio-smtc-carrier";
    audio.src = silentAudioUrl;
    audio.loop = true;
    audio.preload = "auto";
    audio.volume = 1;
    audio.style.display = "none";
    audio.setAttribute("aria-hidden", "true");
    (document.body || document.documentElement).appendChild(audio);
    silentAudioEl = audio;
    return audio;
}

function syncSilentCarrier(playing: boolean): void {
    if (!isEmbeddedMpvEnabled()) return;
    try {
        if (playing) {
            const audio = ensureSilentAudio();
            if (audio.paused) {
                void audio.play().catch(() => {});
            }
        } else if (silentAudioEl && !silentAudioEl.paused) {
            silentAudioEl.pause();
        }
    } catch {
        // ignore audio autoplay rejections
    }
}

function isPlayerRoute(): boolean {
    const hash = window.location.hash || "";
    return hash.startsWith("#/player") || hash.includes("/player/");
}

function sendThumbarState(active: boolean, paused: boolean, title?: string): void {
    const sig = `${active ? 1 : 0}:${paused ? 1 : 0}:${title || ""}`;
    if (sig === lastThumbarSig) return;
    lastThumbarSig = sig;
    ipcRenderer.send(IPC_CHANNELS.MEDIA_SESSION_UPDATE, { active, paused, title });
}

function updateMediaSessionMetadata(playerState: PlayerState | null): void {
    if (!("mediaSession" in navigator)) return;
    if (!playerState?.metaDetails) {
        navigator.mediaSession.metadata = null;
        return;
    }

    const { metaDetails, seriesInfoDetails } = playerState;
    const title = metaDetails.name || "iMBerio";
    let artist = "iMBerio";
    if (metaDetails.type === "series" && seriesInfoDetails) {
        const ep = String(seriesInfoDetails.episode).padStart(2, "0");
        const season = String(seriesInfoDetails.season).padStart(2, "0");
        artist = metaDetails.id.startsWith("kitsu:") ? `Episode ${ep}` : `S${season}E${ep}`;
    } else if (metaDetails.type === "movie") {
        artist = "Movie";
    }

    const artwork: MediaImage[] = [];
    if (typeof metaDetails.poster === "string" && /^https?:\/\//i.test(metaDetails.poster)) {
        artwork.push({ src: metaDetails.poster, sizes: "512x512", type: "image/jpeg" });
    }

    try {
        navigator.mediaSession.metadata = new MediaMetadata({
            title,
            artist,
            album: "iMBerio",
            artwork,
        });
    } catch {
        // ignore invalid metadata
    }
}

function updateMediaPosition(duration: number, timePos: number, force = false): void {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
    const now = Date.now();
    if (!force && now - lastPositionSyncAt < 2500) return;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(timePos)) return;
    lastPositionSyncAt = now;
    try {
        navigator.mediaSession.setPositionState({
            duration,
            playbackRate: 1,
            position: Math.max(0, Math.min(duration, timePos)),
        });
    } catch {
        // ignore range errors
    }
}

function triggerPlayPause(targetPause?: boolean): void {
    if (isEmbeddedMpvEnabled()) {
        const cur = getMpvPlaybackState();
        const nextPaused = typeof targetPause === "boolean" ? targetPause : !cur.paused;
        mpvPlayerAPI.setProperty("pause", nextPaused);
        return;
    }
    const video = document.querySelector<HTMLVideoElement>("video");
    if (!video) return;
    if (targetPause === true) video.pause();
    else if (targetPause === false) void video.play().catch(() => {});
    else if (video.paused) void video.play().catch(() => {});
    else video.pause();
}

function triggerSeekRelative(deltaSec: number): void {
    if (isEmbeddedMpvEnabled()) {
        mpvPlayerAPI.command("seek", deltaSec, "relative");
        return;
    }
    const video = document.querySelector<HTMLVideoElement>("video");
    if (video && Number.isFinite(video.currentTime)) {
        video.currentTime = Math.max(0, video.currentTime + deltaSec);
    }
}

function triggerSeekAbsolute(timeSec: number): void {
    if (!Number.isFinite(timeSec) || timeSec < 0) return;
    if (isEmbeddedMpvEnabled()) {
        mpvPlayerAPI.command("seek", timeSec, "absolute");
        return;
    }
    const video = document.querySelector<HTMLVideoElement>("video");
    if (video) video.currentTime = timeSec;
}

function triggerNextTrack(): void {
    const nextBtn = document.querySelector<HTMLElement>(
        '[class*="control-bar-"] [title*="Next" i], [class*="control-bar-"] [aria-label*="Next" i]'
    );
    if (nextBtn) {
        nextBtn.click();
        return;
    }
    triggerSeekRelative(15);
}

function bindMediaSessionHandlers(): void {
    if (!("mediaSession" in navigator)) return;
    const safeHandle = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        try {
            navigator.mediaSession.setActionHandler(action, handler);
        } catch {
            // Unsupported action on this platform
        }
    };
    safeHandle("play", () => triggerPlayPause(false));
    safeHandle("pause", () => triggerPlayPause(true));
    safeHandle("seekbackward", (d) => triggerSeekRelative(-(d.seekOffset || 15)));
    safeHandle("seekforward", (d) => triggerSeekRelative(d.seekOffset || 15));
    safeHandle("seekto", (d) => {
        if (typeof d.seekTime === "number") triggerSeekAbsolute(d.seekTime);
    });
    safeHandle("previoustrack", () => triggerSeekRelative(-15));
    safeHandle("nexttrack", () => triggerNextTrack());
}

function clearPlaybackSession(): void {
    activeMeta = null;
    syncSilentCarrier(false);
    sendThumbarState(false, false);
    if ("mediaSession" in navigator) {
        try {
            navigator.mediaSession.playbackState = "none";
            navigator.mediaSession.metadata = null;
        } catch {
            // ignore
        }
    }
}

async function refreshActiveMetadata(myEpoch: number): Promise<void> {
    if (!isPlayerRoute()) return;
    try {
        const playerState = await PlaybackState.getPlayerState();
        if (myEpoch !== navEpoch || !isPlayerRoute()) return;
        activeMeta = playerState;
        updateMediaSessionMetadata(playerState);
        const mpv = getMpvPlaybackState();
        if (mpv.path && !mpv.ended) {
            sendThumbarState(true, mpv.paused, playerState?.metaDetails?.name);
        }
    } catch {
        // ignore metadata lookup failures
    }
}

export function setupMediaSessionBridge(): void {
    if (initialized) return;
    initialized = true;

    bindMediaSessionHandlers();

    ipcRenderer.on(IPC_CHANNELS.MEDIA_CONTROL_ACTION, (_event, action: string) => {
        if (!isPlayerRoute()) return;
        if (action === "toggle-play") triggerPlayPause();
        else if (action === "seek-backward") triggerSeekRelative(-15);
        else if (action === "seek-forward") triggerSeekRelative(15);
        else if (action === "next-track") triggerNextTrack();
    });

    if (isEmbeddedMpvEnabled()) {
        subscribeMpvPlayback((event, mpv) => {
            if (!isPlayerRoute()) {
                if (lastThumbarSig !== "0:0:") clearPlaybackSession();
                return;
            }
            if (event === "load") {
                const myEpoch = ++navEpoch;
                void refreshActiveMetadata(myEpoch);
                syncSilentCarrier(!mpv.paused);
                if ("mediaSession" in navigator) {
                    navigator.mediaSession.playbackState = mpv.paused ? "paused" : "playing";
                }
                sendThumbarState(true, mpv.paused, activeMeta?.metaDetails?.name);
                return;
            }
            if (event === "ended") {
                clearPlaybackSession();
                return;
            }
            if (event === "play" || event === "pause") {
                syncSilentCarrier(!mpv.paused);
                if ("mediaSession" in navigator) {
                    navigator.mediaSession.playbackState = mpv.paused ? "paused" : "playing";
                }
                updateMediaPosition(mpv.duration, mpv.timePos, true);
                sendThumbarState(true, mpv.paused, activeMeta?.metaDetails?.name);
                return;
            }
            if (event === "duration" || event === "seeked" || event === "timeupdate") {
                if (mpv.path && !mpv.ended) {
                    updateMediaPosition(mpv.duration, mpv.timePos, event !== "timeupdate");
                }
            }
        });
    }

    const onRouteChange = () => {
        navEpoch += 1;
        if (!isPlayerRoute()) {
            clearPlaybackSession();
            return;
        }
        const myEpoch = navEpoch;
        void refreshActiveMetadata(myEpoch);
    };

    window.addEventListener("hashchange", onRouteChange);
    if (isPlayerRoute()) {
        onRouteChange();
    }
}

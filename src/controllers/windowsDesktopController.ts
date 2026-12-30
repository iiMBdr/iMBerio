import { app, BrowserWindow, ipcMain, nativeImage, type NativeImage, type ThumbarButton } from "electron";
import { IPC_CHANNELS } from "../constants";
import logger from "../utils/logger";

export interface MediaSessionSyncPayload {
    active: boolean;
    paused: boolean;
    title?: string;
}

const JUMP_ROUTE_PREFIX = "--jump-route=";
const SAFE_ROUTE_RE = /^#\/[a-z0-9/_-]*$/i;

let cachedIcons: { prev: NativeImage; play: NativeImage; pause: NativeImage; next: NativeImage } | null = null;
let currentState: MediaSessionSyncPayload = { active: false, paused: false };
let ipcBound = false;

function createGlyphIcon(size: number, draw: (setPx: (x: number, y: number, alpha?: number) => void) => void): NativeImage {
    const buf = Buffer.alloc(size * size * 4, 0);
    const setPx = (x: number, y: number, alpha = 255) => {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix < 0 || ix >= size || iy < 0 || iy >= size) return;
        const off = (iy * size + ix) * 4;
        // BGRA format expected by nativeImage.createFromBitmap on Windows
        buf[off] = 255;
        buf[off + 1] = 255;
        buf[off + 2] = 255;
        buf[off + 3] = Math.max(0, Math.min(255, Math.round(alpha)));
    };
    draw(setPx);
    return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function getThumbarIcons(): { prev: NativeImage; play: NativeImage; pause: NativeImage; next: NativeImage } {
    if (cachedIcons) return cachedIcons;
    const S = 24;

    const fillRect = (
        setPx: (x: number, y: number, a?: number) => void,
        x0: number,
        y0: number,
        w: number,
        h: number
    ) => {
        for (let y = y0; y < y0 + h; y++) {
            for (let x = x0; x < x0 + w; x++) setPx(x, y, 245);
        }
    };

    const fillRightTriangle = (
        setPx: (x: number, y: number, a?: number) => void,
        x0: number,
        yTop: number,
        w: number,
        h: number
    ) => {
        const cy = yTop + h / 2;
        for (let x = 0; x < w; x++) {
            const frac = 1 - x / Math.max(1, w);
            const halfSpan = (h / 2) * frac;
            const minY = Math.ceil(cy - halfSpan);
            const maxY = Math.floor(cy + halfSpan);
            for (let y = minY; y <= maxY; y++) setPx(x0 + x, y, 245);
        }
    };

    const fillLeftTriangle = (
        setPx: (x: number, y: number, a?: number) => void,
        x0: number,
        yTop: number,
        w: number,
        h: number
    ) => {
        const cy = yTop + h / 2;
        for (let x = 0; x < w; x++) {
            const frac = (x + 1) / Math.max(1, w);
            const halfSpan = (h / 2) * frac;
            const minY = Math.ceil(cy - halfSpan);
            const maxY = Math.floor(cy + halfSpan);
            for (let y = minY; y <= maxY; y++) setPx(x0 + x, y, 245);
        }
    };

    cachedIcons = {
        play: createGlyphIcon(S, (setPx) => {
            fillRightTriangle(setPx, 7, 4, 12, 16);
        }),
        pause: createGlyphIcon(S, (setPx) => {
            fillRect(setPx, 6, 4, 4, 16);
            fillRect(setPx, 14, 4, 4, 16);
        }),
        prev: createGlyphIcon(S, (setPx) => {
            fillRect(setPx, 4, 5, 2, 14);
            fillLeftTriangle(setPx, 7, 5, 7, 14);
            fillLeftTriangle(setPx, 14, 5, 7, 14);
        }),
        next: createGlyphIcon(S, (setPx) => {
            fillRightTriangle(setPx, 3, 5, 7, 14);
            fillRightTriangle(setPx, 10, 5, 7, 14);
            fillRect(setPx, 18, 5, 2, 14);
        }),
    };
    return cachedIcons;
}

export function extractJumpRouteFromArgv(argv: readonly string[]): string | null {
    for (const arg of argv) {
        if (typeof arg === "string" && arg.startsWith(JUMP_ROUTE_PREFIX)) {
            const route = arg.slice(JUMP_ROUTE_PREFIX.length).trim();
            if (SAFE_ROUTE_RE.test(route)) {
                return route;
            }
        }
    }
    return null;
}

export function setupWindowsJumpList(): void {
    if (process.platform !== "win32" || !app.isPackaged) return;
    try {
        const execPath = process.execPath;
        app.setUserTasks([
            {
                program: execPath,
                arguments: `${JUMP_ROUTE_PREFIX}#/`,
                iconPath: execPath,
                iconIndex: 0,
                title: "Continue Watching",
                description: "Open iMBerio Home & Continue Watching",
            },
            {
                program: execPath,
                arguments: `${JUMP_ROUTE_PREFIX}#/calendar`,
                iconPath: execPath,
                iconIndex: 0,
                title: "Calendar & Stats",
                description: "Open TVTime Calendar and watch stats",
            },
            {
                program: execPath,
                arguments: `${JUMP_ROUTE_PREFIX}#/discover`,
                iconPath: execPath,
                iconIndex: 0,
                title: "Discover",
                description: "Browse Movies and Series catalogs",
            },
            {
                program: execPath,
                arguments: `${JUMP_ROUTE_PREFIX}#/library`,
                iconPath: execPath,
                iconIndex: 0,
                title: "Library",
                description: "Open your saved Library",
            },
            {
                program: execPath,
                arguments: `${JUMP_ROUTE_PREFIX}#/settings`,
                iconPath: execPath,
                iconIndex: 0,
                title: "Settings",
                description: "Open iMBerio Settings",
            },
        ]);
    } catch (err) {
        logger.warn(`Failed to configure Windows Jump List: ${(err as Error).message}`);
    }
}

export function applyTaskbarThumbar(win: BrowserWindow | null, payload: MediaSessionSyncPayload): void {
    currentState = { active: Boolean(payload.active), paused: Boolean(payload.paused), title: payload.title };
    if (process.platform !== "win32" || !win || win.isDestroyed()) return;

    try {
        if (!currentState.active) {
            win.setThumbarButtons([]);
            return;
        }
        const icons = getThumbarIcons();
        const sendAction = (action: string) => {
            if (win && !win.isDestroyed()) {
                win.webContents.send(IPC_CHANNELS.MEDIA_CONTROL_ACTION, action);
            }
        };
        const buttons: ThumbarButton[] = [
            {
                tooltip: "Seek Backward 15s",
                icon: icons.prev,
                click: () => sendAction("seek-backward"),
            },
            {
                tooltip: currentState.paused ? "Play" : "Pause",
                icon: currentState.paused ? icons.play : icons.pause,
                click: () => sendAction("toggle-play"),
            },
            {
                tooltip: "Seek Forward 15s",
                icon: icons.next,
                click: () => sendAction("seek-forward"),
            },
        ];
        win.setThumbarButtons(buttons);
    } catch (err) {
        logger.warn(`Failed to update taskbar thumbar buttons: ${(err as Error).message}`);
    }
}

export function initWindowsDesktopIPC(getWindow: () => BrowserWindow | null): void {
    if (ipcBound) return;
    ipcBound = true;

    ipcMain.on(IPC_CHANNELS.MEDIA_SESSION_UPDATE, (_event, payload: MediaSessionSyncPayload) => {
        if (!payload || typeof payload !== "object") return;
        applyTaskbarThumbar(getWindow(), payload);
    });
}

export function syncTaskbarThumbarOnShow(win: BrowserWindow | null): void {
    if (currentState.active) {
        applyTaskbarThumbar(win, currentState);
    }
}

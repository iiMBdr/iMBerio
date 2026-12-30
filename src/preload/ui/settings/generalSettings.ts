import { ipcRenderer } from "electron";
import { CLASSES, FILE_EXTENSIONS, IPC_CHANNELS, PLAYER_PATH_STORAGE_KEY, STORAGE_KEYS } from "../../../constants";
import { type ExternalPlayer } from "../../../interfaces/ExternalPlayerTypes";
import DiscordPresence from "../../../core/DiscordPresence";
import Helpers from "../../../utils/Helpers";
import { getLogger } from "../../../utils/logger";
import { discordTracker } from "../discordTracker";
import { applyWindowControlsStyle, getTransparencyStatus, getWindowControlsStyle, setTransparencyStatusCache } from "../titleBar";
import { setSkipIntroEnabledState } from "../player/skipIntroControl";
import { setCastXRayEnabledState, setCastXRayPauseStripState } from "../player/castXRayControl";
import { gpuRendererAPI } from "../../api/gpuRenderer";
import { externalPlayerAPI } from "../../api/externalPlayer";
import { alertAPI } from "../../api/alert";
import { controllerEngine } from "../controller/controllerEngine";
import { loadControllerConfig } from "../controller/controllerConfig";
import { injectUiControlStyles } from "../../../components/ui-controls/uiControlsStyles";

const logger = getLogger("GeneralSettings");

const BACKUP_STORAGE_KEYS: readonly string[] = [
    STORAGE_KEYS.ENABLED_PLUGINS,
    STORAGE_KEYS.CURRENT_THEME,
    STORAGE_KEYS.DISCORD_RPC,
    STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP,
    STORAGE_KEYS.AUTO_STAGE_UPDATE_ON_QUIT,
    STORAGE_KEYS.AUTOKILL_SERVICE,
    STORAGE_KEYS.EXTERNAL_PLAYER,
    STORAGE_KEYS.EXTERNAL_PLAYER_VLC_PATH,
    STORAGE_KEYS.EXTERNAL_PLAYER_MPV_PATH,
    STORAGE_KEYS.EXTERNAL_PLAYER_POTPLAYER_PATH,
    STORAGE_KEYS.CLOSE_TO_TRAY,
    STORAGE_KEYS.LIST_COLUMNS,
    STORAGE_KEYS.LIST_WIDTH,
    STORAGE_KEYS.CONTROLLER_CONFIG,
    STORAGE_KEYS.WINDOW_CONTROLS_STYLE,
    STORAGE_KEYS.SKIP_INTRO_ENABLED,
    STORAGE_KEYS.CAST_XRAY_ENABLED,
    STORAGE_KEYS.CAST_XRAY_PAUSE_STRIP,
    STORAGE_KEYS.HUB_DISMISSED_DEFAULTS,
    STORAGE_KEYS.DEFAULT_ADDONS_SEEDED,
    "stremio_enhanced_custom_shortcuts_v1",
    "stremiosync:v1",
    "tvtc_prefs_v2",
    "tvtc_custom_lists_v1",
    "tvtc_hidden_shows_v1",
    "tvtc_dropped_shows_v1",
    "tvtc_local_watched_v1",
    "tvtc_liked_comments_v1",
];

function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

interface CacheInfoResponse {
    totalBytes: number;
    httpCacheBytes: number;
    codeCacheBytes: number;
    preloadBytes: number;
    preloadCount: number;
    tempBytes: number;
}

interface CacheClearResponse {
    freedBytes: number;
    remainingBytes: number;
    removedPreloads: number;
    info?: CacheInfoResponse;
}

function showToast(id: string, title: string, message: string, status: "success" | "fail" | "info"): void {
    document.getElementById(id)?.remove();
    void Helpers.createToast(id, title, message, status, 4000);
}

function collectBackupPayload(): { localStorage: Record<string, string>; pluginSettings: Record<string, unknown> } {
    const ls: Record<string, string> = {};
    const pluginSettings: Record<string, unknown> = {};

    try {
        for (const key of BACKUP_STORAGE_KEYS) {
            const val = localStorage.getItem(key);
            if (val !== null) {
                ls[key] = val;
            }
        }
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith("plugin_setting:")) continue;
            const raw = localStorage.getItem(key);
            if (raw === null) continue;
            try {
                pluginSettings[key] = JSON.parse(raw);
            } catch {
                pluginSettings[key] = raw;
            }
        }
    } catch (err) {
        logger.warn(`Failed to collect localStorage settings for export: ${err}`);
    }

    return { localStorage: ls, pluginSettings };
}

function isSafeThemeFileName(value: string): boolean {
    if (value === "Default") return true;
    return (
        value.endsWith(FILE_EXTENSIONS.THEME) &&
        !value.includes("\0") &&
        !value.includes("/") &&
        !value.includes("\\") &&
        !value.includes("..")
    );
}

function syncToggleElement(id: string, checked: boolean): void {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle(CLASSES.CHECKED, checked);
    el.setAttribute("aria-checked", checked ? "true" : "false");
}

function applyImportedPayload(
    importedLs: Record<string, unknown> | null | undefined,
    importedPluginSettings: Record<string, unknown> | null | undefined,
    importedAppSettings: Record<string, unknown> | null | undefined
): void {
    const allowedKeys = new Set(BACKUP_STORAGE_KEYS);

    if (importedLs && typeof importedLs === "object") {
        // Clear optional path keys omitted from the imported backup so stale paths do not linger
        for (const pathKey of [
            STORAGE_KEYS.EXTERNAL_PLAYER_VLC_PATH,
            STORAGE_KEYS.EXTERNAL_PLAYER_MPV_PATH,
            STORAGE_KEYS.EXTERNAL_PLAYER_POTPLAYER_PATH,
        ]) {
            if (!(pathKey in importedLs)) {
                try { localStorage.removeItem(pathKey); } catch { /* ignore */ }
            }
        }

        for (const [key, value] of Object.entries(importedLs)) {
            if (!allowedKeys.has(key) || typeof value !== "string") continue;
            if (key === STORAGE_KEYS.ENABLED_PLUGINS) {
                try {
                    const parsed = JSON.parse(value);
                    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) continue;
                } catch {
                    continue;
                }
            }
            if (key === STORAGE_KEYS.CURRENT_THEME && !isSafeThemeFileName(value)) {
                continue;
            }
            try {
                localStorage.setItem(key, value);
            } catch {
                // ignore storage errors
            }
        }

        // Sync main-process flags for settings that also persist outside localStorage (legacy backups without appSettings)
        if (typeof importedLs[STORAGE_KEYS.CLOSE_TO_TRAY] === "string" && typeof importedAppSettings?.closeToTray !== "boolean") {
            const enabled = importedLs[STORAGE_KEYS.CLOSE_TO_TRAY] === "true";
            ipcRenderer.send(IPC_CHANNELS.SET_CLOSE_TO_TRAY, enabled);
        }
        if (typeof importedLs[STORAGE_KEYS.AUTOKILL_SERVICE] === "string" && typeof importedAppSettings?.autokillService !== "boolean") {
            const enabled = importedLs[STORAGE_KEYS.AUTOKILL_SERVICE] !== "false";
            ipcRenderer.send(IPC_CHANNELS.SET_AUTOKILL_SERVICE, enabled);
        }
    }

    if (importedAppSettings && typeof importedAppSettings === "object") {
        if (typeof importedAppSettings.closeToTray === "boolean") {
            try { localStorage.setItem(STORAGE_KEYS.CLOSE_TO_TRAY, importedAppSettings.closeToTray ? "true" : "false"); } catch { /* ignore */ }
        }
        if (typeof importedAppSettings.autokillService === "boolean") {
            try { localStorage.setItem(STORAGE_KEYS.AUTOKILL_SERVICE, importedAppSettings.autokillService ? "true" : "false"); } catch { /* ignore */ }
        }
        if (typeof importedAppSettings.transparency === "boolean") {
            setTransparencyStatusCache(importedAppSettings.transparency);
        }
    }

    if (importedPluginSettings && typeof importedPluginSettings === "object") {
        for (const [key, value] of Object.entries(importedPluginSettings)) {
            if (!key.startsWith("plugin_setting:")) continue;
            const serialized = typeof value === "string" ? value : JSON.stringify(value);
            try {
                localStorage.setItem(key, serialized);
            } catch {
                // ignore quota/storage errors
            }
        }
    }

    // Apply live runtime state and refresh currently rendered settings UI
    const discordEnabled = localStorage.getItem(STORAGE_KEYS.DISCORD_RPC) === "true";
    syncToggleElement("discordrichpresence", discordEnabled);
    if (discordEnabled) {
        DiscordPresence.start();
        discordTracker.init();
    } else {
        discordTracker.stop();
        DiscordPresence.stop();
    }

    syncToggleElement("closeToTray", localStorage.getItem(STORAGE_KEYS.CLOSE_TO_TRAY) !== "false");
    syncToggleElement("autokillService", localStorage.getItem(STORAGE_KEYS.AUTOKILL_SERVICE) !== "false");
    syncToggleElement("autoStageUpdateOnQuit", localStorage.getItem(STORAGE_KEYS.AUTO_STAGE_UPDATE_ON_QUIT) === "true");
    if (typeof importedAppSettings?.transparency === "boolean") {
        syncToggleElement("enableTransparentThemes", importedAppSettings.transparency);
    }
    if (typeof importedAppSettings?.hardwareAcceleration === "boolean") {
        syncToggleElement("hardwareAcceleration", importedAppSettings.hardwareAcceleration);
    }

    const extPlayer = (localStorage.getItem(STORAGE_KEYS.EXTERNAL_PLAYER) ?? "disabled") as ExternalPlayer;
    const dropdown = document.getElementById("external-player-dropdown") as HTMLSelectElement | null;
    if (dropdown) dropdown.value = extPlayer;
    const pathBindings: Array<[string, string, string, string]> = [
        ["vlc-path-option", "external-player-vlc-path", STORAGE_KEYS.EXTERNAL_PLAYER_VLC_PATH, "vlc"],
        ["mpv-path-option", "external-player-mpv-path", STORAGE_KEYS.EXTERNAL_PLAYER_MPV_PATH, "mpv"],
        ["potplayer-path-option", "external-player-potplayer-path", STORAGE_KEYS.EXTERNAL_PLAYER_POTPLAYER_PATH, "potplayer"],
    ];
    for (const [rowId, inputId, storageKey, name] of pathBindings) {
        const row = document.getElementById(rowId);
        if (row) row.style.display = extPlayer === name ? "" : "none";
        const input = document.getElementById(inputId) as HTMLInputElement | null;
        if (input) input.value = localStorage.getItem(storageKey) ?? "";
    }

    applyWindowControlsStyle(getWindowControlsStyle());
    setSkipIntroEnabledState(localStorage.getItem(STORAGE_KEYS.SKIP_INTRO_ENABLED) !== "false");
    setCastXRayEnabledState(localStorage.getItem(STORAGE_KEYS.CAST_XRAY_ENABLED) !== "false");
    setCastXRayPauseStripState(localStorage.getItem(STORAGE_KEYS.CAST_XRAY_PAUSE_STRIP) !== "false");

    void controllerEngine.updateConfig(loadControllerConfig()).catch(() => {
        // ignore controller reload errors
    });
}

async function exportEnhancedSetup(): Promise<void> {
    const payload = collectBackupPayload();
    const result = await ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SETTINGS, payload) as {
        ok: boolean;
        cancelled?: boolean;
        path?: string;
        error?: string;
    };

    if (result?.ok) {
        showToast(
            "settings-export",
            "Setup Exported",
            `Saved setup to ${result.path || "settings file"}.`,
            "success"
        );
    } else if (!result?.cancelled) {
        showToast(
            "settings-export-err",
            "Export Failed",
            result?.error || "Could not export settings.",
            "fail"
        );
    }
}

async function importEnhancedSetup(): Promise<void> {
    const result = await ipcRenderer.invoke(IPC_CHANNELS.IMPORT_SETTINGS) as {
        ok: boolean;
        cancelled?: boolean;
        error?: string;
        localStorage?: Record<string, unknown> | null;
        pluginSettings?: Record<string, unknown> | null;
        appSettings?: Record<string, unknown> | null;
    };

    if (result?.ok) {
        applyImportedPayload(result.localStorage, result.pluginSettings, result.appSettings);
        showToast(
            "settings-import",
            "Setup Imported",
            "Settings imported successfully. Reload if theme, transparency, hardware acceleration, or plugin changes require restart.",
            "success"
        );
    } else if (!result?.cancelled) {
        showToast(
            "settings-import-err",
            "Import Failed",
            result?.error || "Could not import settings.",
            "fail"
        );
    }
}

function createToggleOption(
    id: string,
    label: string,
    description: string,
    initialChecked: boolean,
    onToggle: (nextChecked: boolean, toggleEl: HTMLElement) => void | Promise<void>
): { row: HTMLElement; toggle: HTMLElement } {
    injectUiControlStyles();
    const option = document.createElement("div");
    option.className = CLASSES.OPTION;
    option.innerHTML = `
        <div class="enhanced-option-heading">
            <div class="enhanced-option-label">${Helpers.escapeHtml(label)}</div>
            <div class="enhanced-option-description">${Helpers.escapeHtml(description)}</div>
        </div>
        <div class="enhanced-option-content">
            <div id="${id}" tabindex="0" role="switch" title="${Helpers.escapeHtml(label)}"
                class="${CLASSES.TOGGLE}${initialChecked ? ` ${CLASSES.CHECKED}` : ""}"
                aria-checked="${initialChecked ? "true" : "false"}">
                <div class="enhanced-toggle-thumb"></div>
            </div>
        </div>
    `;

    const toggle = option.querySelector<HTMLElement>(`#${id}`)!;
    const handleToggle = () => {
        toggle.classList.toggle(CLASSES.CHECKED);
        const isChecked = toggle.classList.contains(CLASSES.CHECKED);
        toggle.setAttribute("aria-checked", isChecked ? "true" : "false");
        void onToggle(isChecked, toggle);
    };

    toggle.addEventListener("click", handleToggle);
    toggle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleToggle();
        }
    });

    return { row: option, toggle };
}

function createOptionButton(id: string, title: string): HTMLElement {
    const btn = document.createElement("div");
    btn.id = id;
    btn.setAttribute("tabindex", "0");
    btn.setAttribute("role", "button");
    btn.setAttribute("title", title);
    btn.classList.add(CLASSES.BUTTON, CLASSES.BUTTON_CONTAINER, "button");
    btn.textContent = title;
    btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            btn.click();
        }
    });
    return btn;
}

export function buildGeneralCategoryContent(category: HTMLElement): void {
    const discordRpcInitial = localStorage.getItem(STORAGE_KEYS.DISCORD_RPC) === "true";
    const currentExternalPlayer = (localStorage.getItem(STORAGE_KEYS.EXTERNAL_PLAYER) ?? "disabled") as ExternalPlayer;
    const vlcCustomPath = localStorage.getItem(STORAGE_KEYS.EXTERNAL_PLAYER_VLC_PATH) ?? "";
    const mpvCustomPath = localStorage.getItem(STORAGE_KEYS.EXTERNAL_PLAYER_MPV_PATH) ?? "";
    const potplayerCustomPath = localStorage.getItem(STORAGE_KEYS.EXTERNAL_PLAYER_POTPLAYER_PATH) ?? "";

    // Discord Rich Presence
    const { row: discordRow } = createToggleOption(
        "discordrichpresence",
        "Discord Rich Presence",
        "Show what you are watching on your Discord profile.",
        discordRpcInitial,
        (isChecked) => {
            logger.info(`Discord Rich Presence toggled ${isChecked ? "ON" : "OFF"}`);
            if (isChecked) {
                localStorage.setItem(STORAGE_KEYS.DISCORD_RPC, "true");
                DiscordPresence.start();
                discordTracker.init();
            } else {
                localStorage.setItem(STORAGE_KEYS.DISCORD_RPC, "false");
                discordTracker.stop();
                DiscordPresence.stop();
            }
        }
    );
    category.appendChild(discordRow);

    // Close to system tray
    const { row: trayRow, toggle: trayToggle } = createToggleOption(
        "closeToTray",
        "Close to system tray",
        "When enabled, clicking the close (X) button minimizes iMBerio to the system tray instead of exiting. Disable to fully close the app.",
        localStorage.getItem(STORAGE_KEYS.CLOSE_TO_TRAY) !== "false",
        (isChecked) => {
            logger.info(`Close to system tray toggled ${isChecked ? "ON" : "OFF"}`);
            localStorage.setItem(STORAGE_KEYS.CLOSE_TO_TRAY, isChecked ? "true" : "false");
            ipcRenderer.send(IPC_CHANNELS.SET_CLOSE_TO_TRAY, isChecked);
        }
    );
    category.appendChild(trayRow);

    // Window transparency
    const { row: transparencyRow, toggle: transparencyToggle } = createToggleOption(
        "enableTransparentThemes",
        "Window transparency",
        "Required for themes that support window transparency. Experimental and uses more resources (requires restart).",
        false,
        (isChecked) => {
            logger.info(`Enable transparency toggled ${isChecked ? "ON" : "OFF"}`);
            setTransparencyStatusCache(isChecked);
            ipcRenderer.send(IPC_CHANNELS.SET_TRANSPARENCY, isChecked);
        }
    );
    category.appendChild(transparencyRow);

    // Hardware Acceleration
    const { row: hwAccelRow, toggle: hwAccelToggle } = createToggleOption(
        "hardwareAcceleration",
        "Hardware Acceleration",
        "Uses GPU acceleration for the UI and zero-copy embedded MPV playback. Disable only if you experience GPU driver issues or black screens (requires restart).",
        true,
        async (isChecked) => {
            logger.info(`Hardware acceleration toggled ${isChecked ? "ON" : "OFF"}`);
            await gpuRendererAPI.setHardwareAcceleration(isChecked);
            await alertAPI.showAlert(
                "info",
                "Restart Required",
                "Your hardware acceleration setting has been saved. Please restart iMBerio to apply the changes.",
                ["OK"]
            );
        }
    );
    category.appendChild(hwAccelRow);

    // External Player
    const externalPlayerOption = document.createElement("div");
    externalPlayerOption.className = CLASSES.OPTION;
    externalPlayerOption.innerHTML = `
        <div class="enhanced-option-heading">
            <div class="enhanced-option-label">External Player</div>
            <div class="enhanced-option-description">When enabled, streams will open in the selected external player instead of the built-in player.</div>
        </div>
        <div class="enhanced-option-content">
            <select data-key="externalPlayer" id="external-player-dropdown" class="enhanced-ui-select plugin-setting-select">
                <option value="disabled">Disabled (Default)</option>
                <option value="vlc">VLC</option>
                <option value="mpv">MPV</option>
                <option value="potplayer">PotPlayer</option>
            </select>
        </div>
    `;
    category.appendChild(externalPlayerOption);

    const createPathOption = (
        rowId: string,
        inputId: string,
        label: string,
        storageKey: string,
        playerName: string,
        initialValue: string,
        visible: boolean
    ): HTMLElement => {
        const opt = document.createElement("div");
        opt.id = rowId;
        opt.className = CLASSES.OPTION;
        opt.style.display = visible ? "" : "none";
        opt.innerHTML = `
            <div class="enhanced-option-heading">
                <div class="enhanced-option-label">${Helpers.escapeHtml(label)}</div>
            </div>
            <div class="enhanced-option-input-group">
                <input type="text" id="${inputId}" class="enhanced-text-input"
                    placeholder="Auto-detect (leave empty)" spellcheck="false" autocomplete="off" />
            </div>
        `;
        const input = opt.querySelector<HTMLInputElement>(`#${inputId}`)!;
        input.value = initialValue;
        input.addEventListener("change", () => {
            const value = input.value.trim();
            if (value) {
                localStorage.setItem(storageKey, value);
                logger.info(`Custom ${playerName} path set to: ${value}`);
            } else {
                localStorage.removeItem(storageKey);
                logger.info(`Custom ${playerName} path cleared, using auto-detect`);
            }
        });
        return opt;
    };

    const vlcPathOption = createPathOption(
        "vlc-path-option",
        "external-player-vlc-path",
        "VLC Path (optional)",
        STORAGE_KEYS.EXTERNAL_PLAYER_VLC_PATH,
        "VLC",
        vlcCustomPath,
        currentExternalPlayer === "vlc"
    );
    const mpvPathOption = createPathOption(
        "mpv-path-option",
        "external-player-mpv-path",
        "MPV Path (optional)",
        STORAGE_KEYS.EXTERNAL_PLAYER_MPV_PATH,
        "MPV",
        mpvCustomPath,
        currentExternalPlayer === "mpv"
    );
    const potplayerPathOption = createPathOption(
        "potplayer-path-option",
        "external-player-potplayer-path",
        "PotPlayer Path (optional)",
        STORAGE_KEYS.EXTERNAL_PLAYER_POTPLAYER_PATH,
        "PotPlayer",
        potplayerCustomPath,
        currentExternalPlayer === "potplayer"
    );

    category.appendChild(vlcPathOption);
    category.appendChild(mpvPathOption);
    category.appendChild(potplayerPathOption);

    const dropdown = externalPlayerOption.querySelector<HTMLSelectElement>("#external-player-dropdown");
    if (dropdown) {
        dropdown.value = currentExternalPlayer;
        dropdown.addEventListener("change", async () => {
            const selectedValue = dropdown.value;
            localStorage.setItem(STORAGE_KEYS.EXTERNAL_PLAYER, selectedValue);
            logger.info(`External player set to: ${selectedValue}`);

            vlcPathOption.style.display = selectedValue === "vlc" ? "" : "none";
            mpvPathOption.style.display = selectedValue === "mpv" ? "" : "none";
            potplayerPathOption.style.display = selectedValue === "potplayer" ? "" : "none";

            if (selectedValue !== "disabled") {
                const customPath = localStorage.getItem(PLAYER_PATH_STORAGE_KEY[selectedValue]);
                if (!customPath) {
                    const paths = await externalPlayerAPI.getExternalPlayerPaths();
                    const playerPath = paths[selectedValue as keyof typeof paths];
                    if (!playerPath) {
                        await alertAPI.showAlert(
                            "warning",
                            "Player Not Found",
                            `${selectedValue.toUpperCase()} was not found on your system. You can set a custom path to the player executable below.`,
                            ["OK"]
                        );
                    }
                }
            }
        });
    }

    // Storage & Cache Cleaner
    const cacheOption = document.createElement("div");
    cacheOption.className = CLASSES.OPTION;

    const cacheHeading = document.createElement("div");
    cacheHeading.className = "enhanced-option-heading";
    const cacheLabel = document.createElement("div");
    cacheLabel.className = "enhanced-option-label";
    cacheLabel.textContent = "Storage & Cache";
    const cacheDesc = document.createElement("div");
    cacheDesc.className = "enhanced-option-description";
    cacheDesc.id = "imberio-cache-size-desc";
    cacheDesc.textContent = "Clears Chromium HTTP/code cache, temporary episode preloads, and stale update files. Keeps logins, addons, and settings intact.";
    cacheHeading.appendChild(cacheLabel);
    cacheHeading.appendChild(cacheDesc);

    const cacheContent = document.createElement("div");
    cacheContent.className = CLASSES.CONTENT;
    cacheContent.style.display = "flex";
    cacheContent.style.alignItems = "center";
    cacheContent.style.gap = "10px";

    const cacheSizeBadge = document.createElement("span");
    cacheSizeBadge.id = "imberio-cache-size-badge";
    cacheSizeBadge.style.cssText = "font-size:12.5px;font-weight:600;color:rgba(255,255,255,0.72);padding:5px 11px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.09);white-space:nowrap;";
    cacheSizeBadge.textContent = "Calculating…";

    const clearCacheBtn = createOptionButton("clearcacheBtn", "Clear Cache");
    const refreshCacheSize = async (): Promise<void> => {
        try {
            const info = await ipcRenderer.invoke(IPC_CHANNELS.CACHE_GET_INFO) as CacheInfoResponse;
            cacheSizeBadge.textContent = formatBytes(info?.totalBytes ?? 0);
            const parts: string[] = [];
            if (info?.httpCacheBytes) parts.push(`HTTP ${formatBytes(info.httpCacheBytes)}`);
            if (info?.codeCacheBytes) parts.push(`Code ${formatBytes(info.codeCacheBytes)}`);
            if (info?.preloadBytes) parts.push(`Preloads ${formatBytes(info.preloadBytes)}`);
            if (info?.tempBytes) parts.push(`Temp ${formatBytes(info.tempBytes)}`);
            cacheSizeBadge.setAttribute("data-imberio-tooltip", parts.length ? parts.join(" · ") : "Cache is empty");
        } catch {
            cacheSizeBadge.textContent = "Unavailable";
        }
    };
    let clearingCache = false;
    clearCacheBtn.addEventListener("click", async () => {
        if (clearingCache) return;
        clearingCache = true;
        const prevText = clearCacheBtn.textContent;
        clearCacheBtn.textContent = "Clearing…";
        try {
            const res = await ipcRenderer.invoke(IPC_CHANNELS.CACHE_CLEAR) as CacheClearResponse;
            cacheSizeBadge.textContent = formatBytes(res?.remainingBytes ?? 0);
            const freed = res?.freedBytes ?? 0;
            showToast(
                "cache-cleared",
                "Cache Cleared",
                freed > 0 ? `Reclaimed ${formatBytes(freed)} without touching logins or settings.` : "Cache is already clean.",
                "success"
            );
            void refreshCacheSize();
        } catch (err) {
            showToast("cache-clear-err", "Clear Cache Failed", (err as Error).message || "Could not clear cache.", "fail");
        } finally {
            clearCacheBtn.textContent = prevText || "Clear Cache";
            clearingCache = false;
        }
    });

    cacheContent.appendChild(cacheSizeBadge);
    cacheContent.appendChild(clearCacheBtn);
    cacheOption.appendChild(cacheHeading);
    cacheOption.appendChild(cacheContent);
    category.appendChild(cacheOption);
    void refreshCacheSize();

    // Backup & Restore (from stremio-shell-ng General section)
    const backupOption = document.createElement("div");
    backupOption.className = CLASSES.OPTION;

    const backupHeading = document.createElement("div");
    backupHeading.className = "enhanced-option-heading";
    const backupLabel = document.createElement("div");
    backupLabel.className = "enhanced-option-label";
    backupLabel.textContent = "Backup & Restore";
    const backupDesc = document.createElement("div");
    backupDesc.className = "enhanced-option-description";
    backupDesc.textContent = "Export or import iMBerio settings along with saved plugin settings.";
    backupHeading.appendChild(backupLabel);
    backupHeading.appendChild(backupDesc);

    const backupContent = document.createElement("div");
    backupContent.className = CLASSES.CONTENT;

    const exportBtn = createOptionButton("exportsettingsBtn", "Export Setup");
    exportBtn.addEventListener("click", () => {
        void exportEnhancedSetup();
    });
    const importBtn = createOptionButton("importsettingsBtn", "Import Setup");
    importBtn.addEventListener("click", () => {
        void importEnhancedSetup();
    });

    backupContent.appendChild(exportBtn);
    backupContent.appendChild(importBtn);
    backupOption.appendChild(backupHeading);
    backupOption.appendChild(backupContent);
    category.appendChild(backupOption);

    // Sync async main-process states
    Promise.all([
        ipcRenderer.invoke(IPC_CHANNELS.GET_CLOSE_TO_TRAY).catch(() => true),
        getTransparencyStatus().catch(() => false),
        gpuRendererAPI.getHardwareAcceleration().catch(() => true),
    ]).then(([closeToTray, transparencyEnabled, hwAccelEnabled]) => {
        trayToggle.classList.toggle(CLASSES.CHECKED, Boolean(closeToTray));
        trayToggle.setAttribute("aria-checked", closeToTray ? "true" : "false");

        transparencyToggle.classList.toggle(CLASSES.CHECKED, Boolean(transparencyEnabled));
        transparencyToggle.setAttribute("aria-checked", transparencyEnabled ? "true" : "false");

        hwAccelToggle.classList.toggle(CLASSES.CHECKED, Boolean(hwAccelEnabled));
        hwAccelToggle.setAttribute("aria-checked", hwAccelEnabled ? "true" : "false");
    }).catch(() => {});
}

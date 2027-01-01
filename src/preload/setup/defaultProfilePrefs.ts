import { STORAGE_KEYS } from "../../constants";
import Helpers from "../../utils/Helpers";
import { getLogger } from "../../utils/logger";

const logger = getLogger("DefaultProfilePrefs");

export interface ProfileSettingsLike {
    subtitlesLanguage?: string | null;
    subtitlesHideOtherLangs?: boolean;
    hideSpoilers?: boolean;
    [key: string]: unknown;
}

export interface DefaultProfilePrefsSeedRecord {
    v1?: boolean;
    seededAt?: number;
}

export type DefaultProfilePrefsSeedMap = Record<string, DefaultProfilePrefsSeedRecord>;

interface ProfileContextSnapshot {
    ready: boolean;
    scopeKey: string;
    isLoggedIn: boolean;
    settings: ProfileSettingsLike | null;
}

export const IMBERIO_DEFAULT_PROFILE_PREFS = {
    subtitlesLanguage: "ara",
    subtitlesHideOtherLangs: true,
    hideSpoilers: true,
} as const;

/**
 * Pure helper deciding which one-time default settings to apply for a profile.
 * - Returns `null` if this profile scope was already seeded (never overwrites user changes!).
 * - For untouched factory defaults (`subtitlesLanguage === "eng"`, `subtitlesHideOtherLangs === false`,
 *   `hideSpoilers === false`), returns only the fields to seed.
 * - If an existing user already customized `subtitlesLanguage` (e.g. "fre", "spa", or null/Off) before
 *   this update, preserves their chosen language untouched.
 */
export function computeDefaultProfileSettingsPatch(
    currentSettings: ProfileSettingsLike | null | undefined,
    alreadySeeded: boolean
): Partial<ProfileSettingsLike> | null {
    if (alreadySeeded || !currentSettings || typeof currentSettings !== "object") {
        return null;
    }

    const patch: Partial<ProfileSettingsLike> = {};

    // Only set Arabic default if subtitle language is still Stremio's factory default ("eng") or unset.
    if (
        currentSettings.subtitlesLanguage === undefined ||
        currentSettings.subtitlesLanguage === "" ||
        currentSettings.subtitlesLanguage === "eng"
    ) {
        patch.subtitlesLanguage = IMBERIO_DEFAULT_PROFILE_PREFS.subtitlesLanguage;
    }

    if (
        currentSettings.subtitlesHideOtherLangs === undefined ||
        currentSettings.subtitlesHideOtherLangs === false
    ) {
        patch.subtitlesHideOtherLangs = IMBERIO_DEFAULT_PROFILE_PREFS.subtitlesHideOtherLangs;
    }

    if (
        currentSettings.hideSpoilers === undefined ||
        currentSettings.hideSpoilers === false
    ) {
        patch.hideSpoilers = IMBERIO_DEFAULT_PROFILE_PREFS.hideSpoilers;
    }

    return Object.keys(patch).length > 0 ? patch : {};
}

let listenerBound = false;
let syncInFlight = false;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let lastCheckedScope = "";

function loadSeededMap(): DefaultProfilePrefsSeedMap {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.DEFAULT_PREFS_SEEDED);
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        return parsed as DefaultProfilePrefsSeedMap;
    } catch {
        return {};
    }
}

function saveSeededMap(map: DefaultProfilePrefsSeedMap): void {
    try {
        localStorage.setItem(STORAGE_KEYS.DEFAULT_PREFS_SEEDED, JSON.stringify(map));
    } catch {
        // Ignore storage errors
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readProfileContextSnapshot(): Promise<ProfileContextSnapshot> {
    try {
        const snap = await Helpers._eval(
            `(async () => {
                if (!core || typeof core.getState !== "function") {
                    return { ready: false, scopeKey: "guest", isLoggedIn: false, settings: null };
                }
                const ctx = await core.getState("ctx");
                const profile = ctx && ctx.profile;
                const settings = profile && profile.settings && typeof profile.settings === "object"
                    ? profile.settings
                    : null;
                if (!settings) {
                    return { ready: false, scopeKey: "guest", isLoggedIn: false, settings: null };
                }
                const userId = profile && profile.auth && profile.auth.user && profile.auth.user._id
                    ? String(profile.auth.user._id)
                    : "";
                return {
                    ready: true,
                    scopeKey: userId ? "user:" + userId : "guest",
                    isLoggedIn: Boolean(userId),
                    settings,
                };
            })()`,
            10000
        );
        if (snap && typeof snap === "object" && !("error" in (snap as Record<string, unknown>))) {
            return snap as ProfileContextSnapshot;
        }
    } catch {
        // Stremio Web core not yet mounted
    }
    return { ready: false, scopeKey: "guest", isLoggedIn: false, settings: null };
}

async function applySettingsUpdateToCore(nextSettings: ProfileSettingsLike): Promise<boolean> {
    try {
        const payloadJson = JSON.stringify(nextSettings);
        const ok = await Helpers._eval(
            `(() => {
                if (!core || typeof core.dispatch !== "function") return false;
                core.dispatch({
                    action: "Ctx",
                    args: {
                        action: "UpdateSettings",
                        args: ${payloadJson},
                    },
                });
                return true;
            })()`,
            8000
        );
        return ok === true;
    } catch {
        return false;
    }
}

async function runDefaultProfilePrefsSeed(): Promise<void> {
    if (syncInFlight) return;
    syncInFlight = true;
    try {
        let snap: ProfileContextSnapshot = { ready: false, scopeKey: "guest", isLoggedIn: false, settings: null };
        for (let attempt = 0; attempt < 30; attempt++) {
            snap = await readProfileContextSnapshot();
            if (snap.ready && snap.settings) break;
            await sleep(500);
        }
        if (!snap.ready || !snap.settings) return;

        // Allow cloud PullUser sync to settle on logged-in startup before reading existing preferences
        if (snap.isLoggedIn && lastCheckedScope !== snap.scopeKey) {
            await sleep(1200);
            const settled = await readProfileContextSnapshot();
            if (settled.ready && settled.settings) {
                snap = settled;
            }
        }

        lastCheckedScope = snap.scopeKey;
        const seededMap = loadSeededMap();
        const alreadySeeded = Boolean(seededMap[snap.scopeKey]?.v1);
        if (alreadySeeded) return;

        const patch = computeDefaultProfileSettingsPatch(snap.settings, false);
        if (patch && Object.keys(patch).length > 0) {
            const nextSettings: ProfileSettingsLike = {
                ...snap.settings,
                ...patch,
            };
            const applied = await applySettingsUpdateToCore(nextSettings);
            if (!applied) return;
            logger.info(`Seeded one-time default profile preferences for ${snap.scopeKey}: ${Object.keys(patch).join(", ")}`);
        }

        seededMap[snap.scopeKey] = { v1: true, seededAt: Date.now() };
        saveSeededMap(seededMap);
    } catch (err) {
        logger.warn(`Failed to seed default profile preferences: ${(err as Error).message}`);
    } finally {
        syncInFlight = false;
    }
}

function scheduleRecheck(delayMs = 1500): void {
    if (recheckTimer !== null) clearTimeout(recheckTimer);
    recheckTimer = setTimeout(() => {
        recheckTimer = null;
        void runDefaultProfilePrefsSeed();
    }, delayMs);
}

export function setupDefaultProfilePrefs(): void {
    void runDefaultProfilePrefsSeed();

    if (listenerBound) return;
    listenerBound = true;

    window.addEventListener("hashchange", () => {
        scheduleRecheck(1200);
    });
    window.addEventListener("storage", (e: StorageEvent) => {
        if (e.key === "profile") {
            scheduleRecheck(1400);
        }
    });
}

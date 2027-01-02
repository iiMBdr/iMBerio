import { STORAGE_KEYS } from "../../constants";
import Helpers from "../../utils/Helpers";
import { getLogger } from "../../utils/logger";
import { installProfileStorageSyncBridge } from "../ui/profileSyncBridge";

const logger = getLogger("DefaultProfilePrefs");
const PROFILE_CHANGED_EVENT = "stremio-enhanced-profile-changed";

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
    userId: string;
    persistedUserId: string;
    isLoggedIn: boolean;
    settings: ProfileSettingsLike | null;
    settingsSig: string;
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
let pendingRecheck = false;
let profileChangedSeq = 0;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;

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

function readPersistedProfileUserId(): string {
    try {
        const raw = localStorage.getItem("profile");
        if (!raw) return "";
        const parsed = JSON.parse(raw) as { auth?: { user?: { _id?: unknown } } };
        return parsed?.auth?.user?._id ? String(parsed.auth.user._id) : "";
    } catch {
        return "";
    }
}

function buildSettingsSignature(settings: ProfileSettingsLike | null): string {
    if (!settings) return "";
    try {
        return JSON.stringify({
            subtitlesLanguage: settings.subtitlesLanguage,
            subtitlesHideOtherLangs: settings.subtitlesHideOtherLangs,
            hideSpoilers: settings.hideSpoilers,
            interfaceLanguage: settings.interfaceLanguage,
            audioLanguage: settings.audioLanguage,
            secondarySubtitlesLanguage: settings.secondarySubtitlesLanguage,
            subtitlesSize: settings.subtitlesSize,
        });
    } catch {
        return "";
    }
}

async function readProfileContextSnapshot(): Promise<ProfileContextSnapshot> {
    const empty: ProfileContextSnapshot = {
        ready: false,
        scopeKey: "guest",
        userId: "",
        persistedUserId: readPersistedProfileUserId(),
        isLoggedIn: false,
        settings: null,
        settingsSig: "",
    };
    try {
        const snap = await Helpers._eval(
            `(async () => {
                if (!core || typeof core.getState !== "function") {
                    return { ready: false, scopeKey: "guest", userId: "", isLoggedIn: false, settings: null };
                }
                const ctx = await core.getState("ctx");
                const profile = ctx && ctx.profile;
                const settings = profile && profile.settings && typeof profile.settings === "object"
                    ? profile.settings
                    : null;
                if (!settings) {
                    return { ready: false, scopeKey: "guest", userId: "", isLoggedIn: false, settings: null };
                }
                const userId = profile && profile.auth && profile.auth.user && profile.auth.user._id
                    ? String(profile.auth.user._id)
                    : "";
                return {
                    ready: true,
                    scopeKey: userId ? "user:" + userId : "guest",
                    userId,
                    isLoggedIn: Boolean(userId),
                    settings,
                };
            })()`,
            10000
        );
        if (snap && typeof snap === "object" && !("error" in (snap as Record<string, unknown>))) {
            const raw = snap as {
                ready: boolean;
                scopeKey: string;
                userId: string;
                isLoggedIn: boolean;
                settings: ProfileSettingsLike | null;
            };
            return {
                ...raw,
                persistedUserId: readPersistedProfileUserId(),
                settingsSig: buildSettingsSignature(raw.settings),
            };
        }
    } catch {
        // Stremio Web core not yet mounted
    }
    return empty;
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

async function waitForHydratedLoggedInProfile(initialSnap: ProfileContextSnapshot): Promise<ProfileContextSnapshot | null> {
    let current = initialSnap;
    let lastSig = current.settingsSig;
    let lastSeq = profileChangedSeq;
    let stableChecks = 0;

    // Poll up to ~6s until persisted localStorage["profile"] matches the authenticated user
    // and both core settings and profile storage have stabilized after cloud PullUser sync.
    for (let attempt = 0; attempt < 15; attempt++) {
        await sleep(400);
        const next = await readProfileContextSnapshot();
        if (!next.ready || !next.settings) continue;

        // If the user switched accounts or logged out mid-sync, abort and let the next cycle handle it
        if (next.scopeKey !== current.scopeKey) {
            current = next;
            lastSig = next.settingsSig;
            lastSeq = profileChangedSeq;
            stableChecks = 0;
            if (!next.isLoggedIn) return next;
            continue;
        }

        const persistedMatches = Boolean(next.userId) && next.persistedUserId === next.userId;
        const unchanged = next.settingsSig === lastSig && profileChangedSeq === lastSeq;

        if (persistedMatches && unchanged) {
            stableChecks++;
            current = next;
            if (stableChecks >= 2) {
                return current;
            }
        } else {
            current = next;
            lastSig = next.settingsSig;
            lastSeq = profileChangedSeq;
            stableChecks = 0;
        }
    }

    // Only accept if persisted profile actually hydrated for this user and settings stopped changing
    if (
        current.ready &&
        current.settings &&
        current.userId &&
        current.persistedUserId === current.userId &&
        stableChecks >= 1
    ) {
        return current;
    }
    return null;
}

async function runDefaultProfilePrefsSeed(): Promise<void> {
    if (syncInFlight) {
        pendingRecheck = true;
        return;
    }
    syncInFlight = true;
    try {
        let snap = await readProfileContextSnapshot();
        for (let attempt = 0; attempt < 30 && (!snap.ready || !snap.settings); attempt++) {
            await sleep(500);
            snap = await readProfileContextSnapshot();
        }
        if (!snap.ready || !snap.settings) return;

        // Fast-path: if this user/guest scope was already seeded, never wait or overwrite
        if (loadSeededMap()[snap.scopeKey]?.v1) return;

        // For logged-in accounts, wait for actual cloud PullUser hydration + stability instead of a blind timer
        if (snap.isLoggedIn) {
            const hydrated = await waitForHydratedLoggedInProfile(snap);
            if (!hydrated || !hydrated.ready || !hydrated.settings) {
                logger.info(`Deferred default profile prefs seed for ${snap.scopeKey}: waiting for cloud profile hydration`);
                return;
            }
            snap = hydrated;
        }

        const seededMap = loadSeededMap();
        if (seededMap[snap.scopeKey]?.v1) return;

        const seqBeforePatch = profileChangedSeq;
        const patch = computeDefaultProfileSettingsPatch(snap.settings, false);
        if (patch && Object.keys(patch).length > 0) {
            // Re-verify profile didn't change right before dispatching so we never clobber freshly synced cloud settings
            if (profileChangedSeq !== seqBeforePatch) {
                pendingRecheck = true;
                return;
            }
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
        if (pendingRecheck) {
            pendingRecheck = false;
            scheduleRecheck(600);
        }
    }
}

function scheduleRecheck(delayMs = 1000): void {
    if (recheckTimer !== null) clearTimeout(recheckTimer);
    recheckTimer = setTimeout(() => {
        recheckTimer = null;
        void runDefaultProfilePrefsSeed();
    }, delayMs);
}

export function setupDefaultProfilePrefs(): void {
    installProfileStorageSyncBridge();
    void runDefaultProfilePrefsSeed();

    if (listenerBound) return;
    listenerBound = true;

    window.addEventListener(PROFILE_CHANGED_EVENT, () => {
        profileChangedSeq++;
        scheduleRecheck(800);
    });
    window.addEventListener("hashchange", () => {
        scheduleRecheck(1000);
    });
    window.addEventListener("storage", (e: StorageEvent) => {
        if (!e.key || e.key === "profile") {
            profileChangedSeq++;
            scheduleRecheck(1000);
        }
    });
}

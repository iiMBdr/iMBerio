import http from "http";
import https from "https";
import { CHANNEL, STORAGE_KEYS } from "../../constants";
import Helpers from "../../utils/Helpers";
import { getLogger } from "../../utils/logger";

const logger = getLogger("DefaultAddons");

export interface DefaultStremioAddonSpec {
    id: string;
    name: string;
    transportUrl: string;
    matchHost: string;
}

interface AddonManifest {
    id: string;
    name: string;
    version?: string;
    behaviorHints?: {
        configurable?: boolean;
        configurationRequired?: boolean;
    };
    [key: string]: unknown;
}

interface InstalledAddonEntry {
    id: string;
    transportUrl: string;
}

interface AddonContextSnapshot {
    ready: boolean;
    scopeKey: string;
    isLoggedIn: boolean;
    addons: InstalledAddonEntry[];
}

const DISABLED_ADDONS_STORAGE_KEY = "imberio_disabled_addons_v1";

export const DEFAULT_STREMIO_ADDONS: readonly DefaultStremioAddonSpec[] = [
    {
        id: "com.stremio.torrentio.addon",
        name: "Torrentio",
        transportUrl: "https://torrentio.strem.fun/manifest.json",
        matchHost: "torrentio.strem.fun",
    },
    {
        id: "com.torrentsdb.addon",
        name: "TorrentsDB",
        transportUrl: "https://torrentsdb.com/manifest.json",
        matchHost: "torrentsdb.com",
    },
    {
        id: "community.opensubtitlesv3.pro",
        name: "opensubtitles PRO",
        // Pre-configured with English + Arabic, all sources, AI translated enabled (configurable anytime in Addons)
        transportUrl:
            "https://opensubtitlesv3-pro.dexter21767.com/eyJsYW5ncyI6WyJlbmdsaXNoIiwiYXJhYmljIl0sInNvdXJjZSI6ImFsbCIsImFpVHJhbnNsYXRlZCI6dHJ1ZSwiYXV0b0FkanVzdG1lbnQiOmZhbHNlfQ==/manifest.json",
        matchHost: "opensubtitlesv3-pro.dexter21767.com",
    },
    {
        id: "pw.ers.netflix-catalog",
        name: "Streaming Catalogs",
        transportUrl: "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json",
        matchHost: "7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club",
    },
    {
        id: "community.anime.kitsu",
        name: "Anime Kitsu",
        transportUrl: "https://anime-kitsu.strem.fun/manifest.json",
        matchHost: "anime-kitsu.strem.fun",
    },
];

let listenerBound = false;
let syncInFlight = false;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let lastCheckedScope = "";
let cachedRemoteSpecs: readonly DefaultStremioAddonSpec[] | null = null;

async function resolveDefaultAddonSpecs(): Promise<readonly DefaultStremioAddonSpec[]> {
    if (cachedRemoteSpecs) return cachedRemoteSpecs;
    const remoteUrl = `https://raw.githubusercontent.com/${CHANNEL.repoSlug}/${CHANNEL.branch}/hub/default-addons.json`;
    try {
        const res = await fetch(remoteUrl, {
            cache: "no-store",
            signal: AbortSignal.timeout(3500),
        });
        if (!res.ok) return DEFAULT_STREMIO_ADDONS;
        const parsed = (await res.json()) as { addons?: unknown };
        if (!Array.isArray(parsed?.addons)) return DEFAULT_STREMIO_ADDONS;
        const valid: DefaultStremioAddonSpec[] = [];
        for (const item of parsed.addons) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            const id = typeof rec.id === "string" ? rec.id.trim() : "";
            const name = typeof rec.name === "string" ? rec.name.trim() : "";
            const transportUrl = typeof rec.transportUrl === "string" ? rec.transportUrl.trim() : "";
            const matchHost = typeof rec.matchHost === "string" ? rec.matchHost.trim().toLowerCase() : "";
            if (!id || !name || !matchHost || !transportUrl.startsWith("https://")) continue;
            try {
                const u = new URL(transportUrl);
                if (u.protocol !== "https:") continue;
            } catch {
                continue;
            }
            valid.push({ id, name, transportUrl, matchHost });
        }
        if (valid.length > 0) {
            cachedRemoteSpecs = valid;
            return valid;
        }
    } catch {
        // Offline or unreachable — fall back cleanly to bundled list
    }
    return DEFAULT_STREMIO_ADDONS;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeUrl(url: string): string {
    return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
}

function extractHost(url: string): string {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return "";
    }
}

function loadSeededMap(): Record<string, string[]> {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.DEFAULT_ADDONS_SEEDED);
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out: Record<string, string[]> = {};
        for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
            if (Array.isArray(val)) {
                out[key] = val.filter((x): x is string => typeof x === "string" && x.length > 0);
            }
        }
        return out;
    } catch {
        return {};
    }
}

function saveSeededMap(map: Record<string, string[]>): void {
    try {
        localStorage.setItem(STORAGE_KEYS.DEFAULT_ADDONS_SEEDED, JSON.stringify(map));
    } catch {
        // ignore storage quota errors
    }
}

function loadDisabledAddonEntries(): InstalledAddonEntry[] {
    try {
        const raw = localStorage.getItem(DISABLED_ADDONS_STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        if (!Array.isArray(parsed)) return [];
        const entries: InstalledAddonEntry[] = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const obj = item as { transportUrl?: unknown; manifest?: { id?: unknown } };
            const transportUrl = typeof obj.transportUrl === "string" ? obj.transportUrl : "";
            const id = typeof obj.manifest?.id === "string" ? obj.manifest.id : "";
            if (transportUrl || id) entries.push({ id, transportUrl });
        }
        return entries;
    } catch {
        return [];
    }
}

function isAddonAlreadyPresent(spec: DefaultStremioAddonSpec, existing: InstalledAddonEntry[]): boolean {
    const targetUrl = normalizeUrl(spec.transportUrl);
    const targetHost = spec.matchHost.toLowerCase();
    for (const item of existing) {
        if (item.id && item.id === spec.id) return true;
        if (item.transportUrl && normalizeUrl(item.transportUrl) === targetUrl) return true;
        if (item.transportUrl && targetHost && extractHost(item.transportUrl) === targetHost) return true;
    }
    return false;
}

function fetchJsonOnce(url: string, redirectsLeft = 5): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const client = url.startsWith("http://") ? http : https;
        const req = client.get(
            url,
            {
                headers: {
                    "User-Agent": "Stremio",
                    Accept: "application/json, */*",
                },
                timeout: 12000,
            },
            (res) => {
                const status = res.statusCode || 0;
                if (status >= 300 && status < 400 && res.headers.location) {
                    res.resume();
                    if (redirectsLeft <= 0) {
                        reject(new Error("Too many redirects"));
                        return;
                    }
                    const nextUrl = new URL(res.headers.location, url).toString();
                    fetchJsonOnce(nextUrl, redirectsLeft - 1).then(resolve, reject);
                    return;
                }
                if (status !== 200) {
                    res.resume();
                    reject(new Error(`HTTP ${status}`));
                    return;
                }
                let body = "";
                res.setEncoding("utf8");
                res.on("data", (chunk: string) => {
                    body += chunk;
                });
                res.on("end", () => {
                    try {
                        resolve(JSON.parse(body));
                    } catch (err) {
                        reject(err);
                    }
                });
                res.on("error", reject);
            }
        );
        req.on("timeout", () => {
            req.destroy(new Error("Request timed out"));
        });
        req.on("error", reject);
    });
}

async function fetchAddonManifest(spec: DefaultStremioAddonSpec): Promise<AddonManifest | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const raw = await fetchJsonOnce(spec.transportUrl);
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                throw new Error("Invalid manifest JSON");
            }
            const manifest = raw as AddonManifest;
            if (typeof manifest.id !== "string" || !manifest.id || typeof manifest.name !== "string" || !manifest.name) {
                throw new Error("Manifest missing id or name");
            }
            if (manifest.behaviorHints?.configurationRequired === true) {
                throw new Error("Manifest requires manual configuration");
            }
            return manifest;
        } catch (err) {
            if (attempt === 0) {
                await sleep(600);
                continue;
            }
            logger.warn(`Skipping default addon "${spec.name}": ${(err as Error).message}`);
            return null;
        }
    }
    return null;
}

async function readStremioAddonContext(): Promise<AddonContextSnapshot | null> {
    const raw = await Helpers._eval(
        `(async () => {
            if (!core || typeof core.getState !== "function" || typeof core.dispatch !== "function") {
                return { ready: false, scopeKey: "guest", isLoggedIn: false, addons: [] };
            }
            const ctx = await core.getState("ctx");
            const profile = ctx && ctx.profile;
            const addonsRaw = profile && Array.isArray(profile.addons) ? profile.addons : [];
            const userId = profile && profile.auth && profile.auth.user && profile.auth.user._id
                ? String(profile.auth.user._id)
                : "";
            const addons = addonsRaw
                .filter((a) => a && typeof a === "object")
                .map((a) => ({
                    id: a.manifest && typeof a.manifest.id === "string" ? a.manifest.id : "",
                    transportUrl: typeof a.transportUrl === "string" ? a.transportUrl : "",
                }));
            return {
                ready: addons.length > 0,
                scopeKey: userId || "guest",
                isLoggedIn: Boolean(userId),
                addons,
            };
        })()`,
        12000
    );

    if (!raw || typeof raw !== "object" || "error" in (raw as Record<string, unknown>)) {
        return null;
    }
    const snap = raw as Partial<AddonContextSnapshot>;
    return {
        ready: Boolean(snap.ready),
        scopeKey: typeof snap.scopeKey === "string" && snap.scopeKey ? snap.scopeKey : "guest",
        isLoggedIn: Boolean(snap.isLoggedIn),
        addons: Array.isArray(snap.addons) ? snap.addons : [],
    };
}

async function waitForStremioContext(maxWaitMs = 20000): Promise<AddonContextSnapshot | null> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
        const snap = await readStremioAddonContext();
        if (snap && snap.ready) return snap;
        await sleep(350);
    }
    return null;
}

async function dispatchInstallAddon(transportUrl: string, manifest: AddonManifest): Promise<boolean> {
    const payload = JSON.stringify({
        transportUrl,
        manifest,
        flags: { official: false, protected: false },
    });
    const res = await Helpers._eval(
        `(() => {
            if (!core || typeof core.dispatch !== "function") return false;
            core.dispatch({
                action: "Ctx",
                args: {
                    action: "InstallAddon",
                    args: ${payload},
                },
            });
            return true;
        })()`,
        8000
    );
    return res === true;
}

export async function syncDefaultStremioAddons(): Promise<void> {
    if (syncInFlight) return;
    syncInFlight = true;
    try {
        let snap = await waitForStremioContext(20000);
        if (!snap) return;

        // If user just signed into a cloud account, give Stremio a moment to finish pulling cloud addons
        if (snap.isLoggedIn && lastCheckedScope !== snap.scopeKey) {
            await sleep(1500);
            const refreshed = await readStremioAddonContext();
            if (refreshed && refreshed.ready) snap = refreshed;
        }

        lastCheckedScope = snap.scopeKey;
        const seededMap = loadSeededMap();
        const seededSet = new Set<string>(seededMap[snap.scopeKey] || []);
        const existing = [...snap.addons, ...loadDisabledAddonEntries()];

        const activeSpecs = await resolveDefaultAddonSpecs();
        const missing: DefaultStremioAddonSpec[] = [];
        let seededChanged = false;

        for (const spec of activeSpecs) {
            if (seededSet.has(spec.id)) continue;
            if (isAddonAlreadyPresent(spec, existing)) {
                seededSet.add(spec.id);
                seededChanged = true;
                continue;
            }
            missing.push(spec);
        }

        if (seededChanged && missing.length === 0) {
            seededMap[snap.scopeKey] = Array.from(seededSet);
            saveSeededMap(seededMap);
            return;
        }

        if (missing.length === 0) return;

        logger.info(`Fetching ${missing.length} default Stremio addon manifest(s) for ${snap.isLoggedIn ? "account" : "guest"}...`);

        const fetched = await Promise.all(
            missing.map(async (spec) => ({
                spec,
                manifest: await fetchAddonManifest(spec),
            }))
        );

        // Re-check live addons right before installing in case user switched accounts or installed manually
        const latestBefore = await readStremioAddonContext();
        if (!latestBefore || latestBefore.scopeKey !== snap.scopeKey) return;
        const currentExisting = [...latestBefore.addons, ...loadDisabledAddonEntries()];

        const dispatchedSpecs: DefaultStremioAddonSpec[] = [];
        for (const { spec, manifest } of fetched) {
            if (!manifest) continue;
            if (isAddonAlreadyPresent(spec, currentExisting)) {
                seededSet.add(spec.id);
                seededChanged = true;
                continue;
            }
            const ok = await dispatchInstallAddon(spec.transportUrl, manifest);
            if (ok) {
                dispatchedSpecs.push(spec);
                await sleep(160);
            }
        }

        if (dispatchedSpecs.length > 0) {
            await sleep(400);
            const verified = await readStremioAddonContext();
            const verifiedAddons = verified ? verified.addons : [];
            const confirmedNames: string[] = [];

            for (const spec of dispatchedSpecs) {
                if (isAddonAlreadyPresent(spec, verifiedAddons)) {
                    seededSet.add(spec.id);
                    seededChanged = true;
                    confirmedNames.push(spec.name);
                }
            }

            if (confirmedNames.length > 0) {
                logger.info(`Pre-installed default Stremio addons (${snap.isLoggedIn ? "account" : "guest"}): ${confirmedNames.join(", ")}`);
            }
        }

        if (seededChanged) {
            seededMap[snap.scopeKey] = Array.from(seededSet);
            saveSeededMap(seededMap);
        }
    } catch (err) {
        logger.warn(`Default Stremio addons sync failed: ${(err as Error).message}`);
    } finally {
        syncInFlight = false;
    }
}

export function setupDefaultStremioAddons(): void {
    void syncDefaultStremioAddons();
    if (listenerBound) return;
    listenerBound = true;

    const scheduleRecheck = () => {
        if (recheckTimer) clearTimeout(recheckTimer);
        recheckTimer = setTimeout(() => {
            recheckTimer = null;
            void syncDefaultStremioAddons();
        }, 900);
    };

    window.addEventListener("hashchange", scheduleRecheck);
}

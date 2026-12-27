import type { SkipMediaIdentity } from "./SkipSegments";

export type CastRoleKind = "main" | "guest";
export type CreditMediaType = "movie" | "series";

export interface CastMember {
    id: string;
    tvmazePersonId: number | null;
    imdbPersonId: string | null;
    name: string;
    characterName: string | null;
    roleKind: CastRoleKind;
    actorImage: string | null;
    characterImage: string | null;
    birthday: string | null;
    deathday: string | null;
    country: string | null;
    tvmazeUrl: string | null;
}

export interface RankedCastMember extends CastMember {
    mentionedRecently: boolean;
    lastMentionAt: number | null;
}

export interface ActorCredit {
    id: string;
    title: string;
    mediaType: CreditMediaType;
    characterName: string | null;
    year: string | null;
    rating: number | null;
    poster: string | null;
    imdbId: string | null;
    tvmazeUrl: string | null;
}

export interface TvMazeEpisodeOption {
    id: number;
    season: number;
    episode: number;
    name: string;
}

export interface EpisodeSummaryInfo {
    showName: string | null;
    episodeName: string | null;
    season: number | null;
    episode: number | null;
    airdate: string | null;
    rating: number | null;
    directors: string[];
}

export interface ActorProfileDetails {
    bio: string | null;
    wikipediaUrl: string | null;
    wikipediaImage: string | null;
    imdbId: string | null;
    imdbUrl: string;
    ageLabel: string | null;
    credits: ActorCredit[];
}

const IMDB_PERSON_RE = /^nm\d{5,}$/i;
const IMDB_TITLE_RE = /^tt\d{5,}$/i;
const QID_RE = /^Q\d+$/;
const DEFAULT_MENTION_WINDOW_MS = 90_000;

const COMMON_STOPWORDS = new Set([
    "the", "and", "for", "with", "from", "this", "that", "have", "has", "was", "are",
    "man", "men", "woman", "women", "boy", "girl", "kid", "child", "baby", "person",
    "king", "queen", "prince", "princess", "lord", "lady", "sir", "ser", "master",
    "doctor", "nurse", "officer", "agent", "detective", "captain", "major", "general",
    "chief", "boss", "judge", "guard", "soldier", "driver", "waiter", "bartender",
    "father", "mother", "dad", "mom", "brother", "sister", "son", "daughter", "uncle",
    "aunt", "wife", "husband", "friend", "partner", "voice", "narrator", "host",
    "young", "old", "little", "big", "black", "white", "red", "blue", "green", "dark",
    "one", "two", "three", "four", "five", "first", "second", "third", "high", "grand",
    "new", "good", "bad", "dead", "evil", "real", "true", "last", "next", "self",
    "mr", "mrs", "ms", "dr", "st", "jr", "sr", "prof", "rev",
]);

function readString(val: unknown): string | null {
    if (typeof val !== "string") return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function readNumber(val: unknown): number | null {
    if (typeof val === "number" && Number.isFinite(val)) return val;
    return null;
}

function readImageUrl(rawImage: unknown): string | null {
    if (!rawImage || typeof rawImage !== "object" || Array.isArray(rawImage)) return null;
    const img = rawImage as Record<string, unknown>;
    const url = readString(img.medium) ?? readString(img.original);
    if (!url || !/^https?:\/\//i.test(url)) return null;
    return url.replace(/^http:\/\//i, "https://");
}

function readSparqlValue(row: Record<string, unknown>, key: string): string | null {
    const cell = row[key];
    if (!cell || typeof cell !== "object" || Array.isArray(cell)) return null;
    return readString((cell as Record<string, unknown>).value);
}

export function normalizeWikimediaThumbUrl(rawUrl: string | null, width = 220): string | null {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
    const https = rawUrl.replace(/^http:\/\//i, "https://");
    if (https.includes("commons.wikimedia.org/wiki/Special:FilePath/")) {
        const sep = https.includes("?") ? "&" : "?";
        return `${https}${sep}width=${width}`;
    }
    return https;
}

export function buildMetaHubPosterUrl(imdbId: string | null): string | null {
    if (!imdbId || !IMDB_TITLE_RE.test(imdbId.trim())) return null;
    return `https://images.metahub.space/poster/small/${imdbId.trim().toLowerCase()}/img`;
}

export function buildImdbSearchUrl(name: string): string {
    return `https://www.imdb.com/find/?q=${encodeURIComponent(name.trim())}&s=nm`;
}

export function buildImdbPersonUrl(imdbId: string | null, fallbackName: string): string {
    if (imdbId && IMDB_PERSON_RE.test(imdbId.trim())) {
        return `https://www.imdb.com/name/${imdbId.trim().toLowerCase()}/`;
    }
    return buildImdbSearchUrl(fallbackName);
}

export function parseDetailHashIdentity(rawHash: unknown): SkipMediaIdentity | null {
    if (typeof rawHash !== "string") return null;
    const match = rawHash.match(/#\/(?:detail|metadetails)\/([^/?#]+)\/([^/?#]+)(?:\/([^/?#]+))?/i);
    if (!match) return null;

    let rawType = "";
    let rawMetaId = "";
    let rawVideoId = "";
    try {
        rawType = decodeURIComponent(match[1]).toLowerCase();
        rawMetaId = decodeURIComponent(match[2]).trim();
        rawVideoId = match[3] ? decodeURIComponent(match[3]).trim() : "";
    } catch {
        return null;
    }

    if (rawType !== "movie" && rawType !== "series") return null;
    const imdbHead = rawMetaId.split(":")[0]?.trim() || "";
    if (!IMDB_TITLE_RE.test(imdbHead)) return null;
    const imdbId = imdbHead.toLowerCase();

    let season: number | null = null;
    let episode: number | null = null;
    if (rawType === "series" && rawVideoId) {
        const parts = rawVideoId.split(":");
        if (parts.length >= 3) {
            const s = Number(parts[1]);
            const e = Number(parts[2]);
            if (Number.isInteger(s) && s >= 0 && Number.isInteger(e) && e >= 0) {
                season = s;
                episode = e;
            }
        }
    }

    const cacheKey = rawType === "series"
        ? (season !== null && episode !== null ? `${imdbId}:s${season}:e${episode}` : `${imdbId}:series`)
        : `${imdbId}:movie`;

    return {
        imdbId,
        type: rawType,
        season,
        episode,
        cacheKey,
    };
}

export function buildWikidataTitleCastQuery(imdbId: string): string | null {
    const clean = imdbId.trim().toLowerCase();
    if (!IMDB_TITLE_RE.test(clean)) return null;
    return [
        "SELECT ?actor ?actorLabel ?charLabel ?imdbPerson ?img ?dob ?dod WHERE {",
        `  ?work wdt:P345 "${clean}" .`,
        "  ?work p:P161 ?stmt .",
        "  ?stmt ps:P161 ?actor .",
        "  OPTIONAL { ?stmt pq:P453 ?char . }",
        "  OPTIONAL { ?actor wdt:P345 ?imdbPerson . }",
        "  OPTIONAL { ?actor wdt:P18 ?img . }",
        "  OPTIONAL { ?actor wdt:P569 ?dob . }",
        "  OPTIONAL { ?actor wdt:P570 ?dod . }",
        '  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,es". }',
        "} LIMIT 45",
    ].join("\n");
}

export function buildWikidataActorFilmographyQuery(imdbPersonId: string): string | null {
    const clean = imdbPersonId.trim().toLowerCase();
    if (!IMDB_PERSON_RE.test(clean)) return null;
    return [
        "SELECT DISTINCT ?work ?workLabel ?workImdb ?pubYear ?isTv WHERE {",
        `  ?actor wdt:P345 "${clean}" .`,
        "  ?work wdt:P161 ?actor ;",
        "        wdt:P345 ?workImdb .",
        '  FILTER(REGEX(?workImdb, "^tt[0-9]{5,}$"))',
        "  FILTER NOT EXISTS { ?work wdt:P31/wdt:P279* wd:Q21191270 }",
        "  OPTIONAL { ?work wdt:P577 ?pubDate . BIND(YEAR(?pubDate) AS ?pubYear) }",
        "  BIND(EXISTS { ?work wdt:P31/wdt:P279* wd:Q5398426 } AS ?isTv)",
        '  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,es". }',
        "} ORDER BY DESC(?pubYear) LIMIT 28",
    ].join("\n");
}

export function parseWikidataCastResponse(raw: unknown): CastMember[] {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const results = (raw as Record<string, unknown>).results as Record<string, unknown> | undefined;
    const bindings = results && Array.isArray(results.bindings) ? results.bindings : [];
    const byKey = new Map<string, CastMember>();

    for (const item of bindings) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const row = item as Record<string, unknown>;
        const name = readSparqlValue(row, "actorLabel");
        if (!name || QID_RE.test(name)) continue;

        const rawImdb = readSparqlValue(row, "imdbPerson");
        const imdbPersonId = rawImdb && IMDB_PERSON_RE.test(rawImdb) ? rawImdb.toLowerCase() : null;
        const rawChar = readSparqlValue(row, "charLabel");
        const characterName = rawChar && !QID_RE.test(rawChar) ? rawChar : null;
        const actorImage = normalizeWikimediaThumbUrl(readSparqlValue(row, "img"), 220);
        const dob = readSparqlValue(row, "dob")?.slice(0, 10) ?? null;
        const dod = readSparqlValue(row, "dod")?.slice(0, 10) ?? null;

        const key = imdbPersonId ? `imdb:${imdbPersonId}` : `name:${name.toLowerCase()}`;
        const existing = byKey.get(key);
        if (!existing) {
            byKey.set(key, {
                id: key,
                tvmazePersonId: null,
                imdbPersonId,
                name,
                characterName,
                roleKind: "main",
                actorImage,
                characterImage: null,
                birthday: dob,
                deathday: dod,
                country: null,
                tvmazeUrl: null,
            });
        } else {
            if (!existing.characterName && characterName) existing.characterName = characterName;
            if (!existing.actorImage && actorImage) existing.actorImage = actorImage;
            if (!existing.birthday && dob) existing.birthday = dob;
            if (!existing.deathday && dod) existing.deathday = dod;
        }
    }

    return Array.from(byKey.values());
}

export function parseWikidataFilmographyResponse(
    raw: unknown,
    excludeImdbId?: string | null,
    limit = 24
): ActorCredit[] {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const results = (raw as Record<string, unknown>).results as Record<string, unknown> | undefined;
    const bindings = results && Array.isArray(results.bindings) ? results.bindings : [];
    const skipImdb = excludeImdbId ? excludeImdbId.trim().toLowerCase() : null;
    const byImdb = new Map<string, ActorCredit>();

    for (const item of bindings) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const row = item as Record<string, unknown>;
        const title = readSparqlValue(row, "workLabel");
        const rawImdb = readSparqlValue(row, "workImdb");
        if (!title || QID_RE.test(title) || !rawImdb || !IMDB_TITLE_RE.test(rawImdb)) continue;

        const imdbId = rawImdb.toLowerCase();
        if (skipImdb && imdbId === skipImdb) continue;
        if (byImdb.has(imdbId)) continue;

        const yearRaw = readSparqlValue(row, "pubYear");
        const yearNum = yearRaw ? Number(yearRaw) : NaN;
        const year = Number.isInteger(yearNum) && yearNum >= 1900 && yearNum <= 2100 ? String(yearNum) : null;
        const isTv = readSparqlValue(row, "isTv") === "true";

        byImdb.set(imdbId, {
            id: imdbId,
            title,
            mediaType: isTv ? "series" : "movie",
            characterName: null,
            year,
            rating: null,
            poster: buildMetaHubPosterUrl(imdbId),
            imdbId,
            tvmazeUrl: null,
        });
    }

    return Array.from(byImdb.values()).slice(0, Math.max(1, limit));
}

export function parseTvMazeEpisodesList(raw: unknown): TvMazeEpisodeOption[] {
    if (!Array.isArray(raw)) return [];
    const out: TvMazeEpisodeOption[] = [];
    for (const item of raw) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const ep = item as Record<string, unknown>;
        const id = readNumber(ep.id);
        const season = readNumber(ep.season);
        const episode = readNumber(ep.number);
        const name = readString(ep.name) ?? `Episode ${episode ?? ""}`;
        if (id === null || season === null || episode === null) continue;
        out.push({ id, season, episode, name });
    }
    return out;
}

export function parseTvMazeCast(raw: unknown, roleKind: CastRoleKind): CastMember[] {
    if (!Array.isArray(raw)) return [];
    const byId = new Map<string, CastMember>();

    for (const item of raw) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const person = entry.person as Record<string, unknown> | undefined;
        if (!person || typeof person !== "object") continue;

        const name = readString(person.name);
        if (!name) continue;
        const personId = readNumber(person.id);
        const id = personId !== null ? `tvmaze:${personId}` : `name:${name.toLowerCase()}`;

        const character = entry.character as Record<string, unknown> | undefined;
        const characterName = character && typeof character === "object" ? readString(character.name) : null;
        const actorImage = readImageUrl(person.image);
        const characterImage = character && typeof character === "object" ? readImageUrl(character.image) : null;
        const countryObj = person.country as Record<string, unknown> | undefined;
        const country = countryObj && typeof countryObj === "object" ? readString(countryObj.name) : null;

        const candidate: CastMember = {
            id,
            tvmazePersonId: personId,
            imdbPersonId: null,
            name,
            characterName,
            roleKind,
            actorImage,
            characterImage,
            birthday: readString(person.birthday),
            deathday: readString(person.deathday),
            country,
            tvmazeUrl: readString(person.url),
        };

        const existing = byId.get(id);
        if (!existing) {
            byId.set(id, candidate);
        } else {
            if (!existing.characterName && candidate.characterName) existing.characterName = candidate.characterName;
            if (!existing.actorImage && candidate.actorImage) existing.actorImage = candidate.actorImage;
            if (!existing.characterImage && candidate.characterImage) existing.characterImage = candidate.characterImage;
        }
    }

    return Array.from(byId.values());
}

export function mergeEpisodeCast(
    mainCast: readonly CastMember[],
    guestCast: readonly CastMember[]
): CastMember[] {
    const merged = new Map<string, CastMember>();
    for (const m of mainCast) {
        merged.set(m.id, { ...m });
    }
    for (const g of guestCast) {
        const existing = merged.get(g.id);
        if (existing) {
            if (!existing.characterName && g.characterName) existing.characterName = g.characterName;
            if (!existing.actorImage && g.actorImage) existing.actorImage = g.actorImage;
            if (!existing.characterImage && g.characterImage) existing.characterImage = g.characterImage;
        } else {
            merged.set(g.id, { ...g });
        }
    }
    return Array.from(merged.values());
}

function normalizePersonKey(name: string): string {
    return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Merges Cinemeta top-billed cast order with richer Wikidata cast entries (character names, portraits, IMDb IDs).
 */
export function mergeBilledAndWikidataCast(
    billedCast: readonly CastMember[],
    wikidataCast: readonly CastMember[]
): CastMember[] {
    const wikiByName = new Map<string, CastMember>();
    for (const w of wikidataCast) {
        wikiByName.set(normalizePersonKey(w.name), w);
    }

    const usedNames = new Set<string>();
    const ordered: CastMember[] = [];

    for (const billed of billedCast) {
        const key = normalizePersonKey(billed.name);
        if (usedNames.has(key)) continue;
        usedNames.add(key);

        const match = wikiByName.get(key);
        if (match) {
            ordered.push({
                ...match,
                name: billed.name,
                roleKind: "main",
            });
        } else {
            ordered.push({ ...billed });
        }
    }

    // Append remaining Wikidata cast (prioritizing entries with character names or photos)
    const remainder = wikidataCast
        .filter((w) => !usedNames.has(normalizePersonKey(w.name)))
        .sort((a, b) => {
            const score = (m: CastMember) => (m.characterName ? 2 : 0) + (m.actorImage ? 1 : 0);
            return score(b) - score(a);
        });

    for (const w of remainder) {
        const key = normalizePersonKey(w.name);
        if (usedNames.has(key)) continue;
        usedNames.add(key);
        ordered.push({ ...w });
    }

    return ordered;
}

export function parseCinemetaMetaCast(rawMeta: unknown): {
    members: CastMember[];
    title: string | null;
    directors: string[];
} {
    if (!rawMeta || typeof rawMeta !== "object" || Array.isArray(rawMeta)) {
        return { members: [], title: null, directors: [] };
    }
    const root = rawMeta as Record<string, unknown>;
    const meta = (root.meta && typeof root.meta === "object" ? root.meta : root) as Record<string, unknown>;
    const title = readString(meta.name);
    const directors = Array.isArray(meta.director)
        ? meta.director.map(readString).filter((d): d is string => Boolean(d))
        : [];

    const castList = Array.isArray(meta.cast) ? meta.cast : [];
    const seen = new Set<string>();
    const members: CastMember[] = [];

    for (const rawName of castList) {
        const name = readString(rawName);
        if (!name) continue;
        const key = normalizePersonKey(name);
        if (seen.has(key)) continue;
        seen.add(key);
        members.push({
            id: `name:${key}`,
            tvmazePersonId: null,
            imdbPersonId: null,
            name,
            characterName: null,
            roleKind: "main",
            actorImage: null,
            characterImage: null,
            birthday: null,
            deathday: null,
            country: null,
            tvmazeUrl: null,
        });
    }
    return { members, title, directors };
}

export function parseTvMazeCredits(
    raw: unknown,
    excludeImdbId?: string | null,
    limit = 18
): ActorCredit[] {
    if (!Array.isArray(raw)) return [];
    const skipImdb = excludeImdbId ? excludeImdbId.trim().toLowerCase() : null;
    const byShowKey = new Map<string, ActorCredit>();

    for (const item of raw) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        if (entry.self === true) continue;

        const embedded = entry._embedded as Record<string, unknown> | undefined;
        const show = embedded && typeof embedded === "object"
            ? (embedded.show as Record<string, unknown> | undefined)
            : undefined;
        if (!show || typeof show !== "object") continue;

        const title = readString(show.name);
        if (!title) continue;

        const externals = show.externals as Record<string, unknown> | undefined;
        const rawImdb = externals && typeof externals === "object" ? readString(externals.imdb) : null;
        const imdbId = rawImdb && IMDB_TITLE_RE.test(rawImdb) ? rawImdb.toLowerCase() : null;
        if (skipImdb && imdbId === skipImdb) continue;

        const showId = readNumber(show.id);
        const key = imdbId ?? (showId !== null ? `tvmaze-show:${showId}` : title.toLowerCase());
        if (byShowKey.has(key)) continue;

        const links = entry._links as Record<string, unknown> | undefined;
        const charLink = links && typeof links === "object"
            ? (links.character as Record<string, unknown> | undefined)
            : undefined;
        const characterName = charLink && typeof charLink === "object" ? readString(charLink.name) : null;

        const premiered = readString(show.premiered);
        const yearMatch = premiered ? premiered.match(/^(\d{4})/) : null;
        const ratingObj = show.rating as Record<string, unknown> | undefined;
        const rating = ratingObj && typeof ratingObj.average === "number" ? ratingObj.average : null;

        byShowKey.set(key, {
            id: key,
            title,
            mediaType: "series",
            characterName,
            year: yearMatch ? yearMatch[1] : null,
            rating,
            poster: readImageUrl(show.image) ?? buildMetaHubPosterUrl(imdbId),
            imdbId,
            tvmazeUrl: readString(show.url),
        });
    }

    return Array.from(byShowKey.values())
        .sort((a, b) => {
            const rA = a.rating ?? 0;
            const rB = b.rating ?? 0;
            if (rB !== rA) return rB - rA;
            return Number(b.year || 0) - Number(a.year || 0);
        })
        .slice(0, Math.max(1, limit));
}

export function mergeActorCredits(
    tvMazeCredits: readonly ActorCredit[],
    wikidataCredits: readonly ActorCredit[],
    limit = 26
): ActorCredit[] {
    const byKey = new Map<string, ActorCredit>();

    for (const c of tvMazeCredits) {
        const key = c.imdbId ?? c.title.toLowerCase();
        byKey.set(key, { ...c });
    }
    for (const w of wikidataCredits) {
        const key = w.imdbId ?? w.title.toLowerCase();
        const existing = byKey.get(key);
        if (!existing) {
            byKey.set(key, { ...w });
        } else {
            if (!existing.year && w.year) existing.year = w.year;
            if (!existing.poster && w.poster) existing.poster = w.poster;
        }
    }

    return Array.from(byKey.values())
        .sort((a, b) => {
            const yA = Number(a.year || 0);
            const yB = Number(b.year || 0);
            const rA = a.rating ?? 0;
            const rB = b.rating ?? 0;
            // Prioritize rated TV classics and recent movies smoothly
            if (rA > 0 && rB > 0 && Math.abs(rB - rA) >= 0.4) return rB - rA;
            if (yB !== yA) return yB - yA;
            return rB - rA;
        })
        .slice(0, Math.max(1, limit));
}

export function parseWikidataImdbPersonId(raw: unknown): string | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const claims = (raw as Record<string, unknown>).claims as Record<string, unknown> | undefined;
    const p345 = claims && typeof claims === "object" ? claims.P345 : null;
    if (!Array.isArray(p345)) return null;

    for (const claim of p345) {
        if (!claim || typeof claim !== "object") continue;
        const mainsnak = (claim as Record<string, unknown>).mainsnak as Record<string, unknown> | undefined;
        const datavalue = mainsnak && typeof mainsnak === "object"
            ? (mainsnak.datavalue as Record<string, unknown> | undefined)
            : undefined;
        const val = datavalue && typeof datavalue === "object" ? readString(datavalue.value) : null;
        if (val && IMDB_PERSON_RE.test(val)) {
            return val.toLowerCase();
        }
    }
    return null;
}

export function formatActorAge(
    birthday: string | null,
    deathday: string | null,
    nowDate: Date = new Date()
): string | null {
    if (!birthday) return null;
    const bMatch = birthday.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!bMatch) return null;

    const bYear = Number(bMatch[1]);
    const bMonth = Number(bMatch[2]);
    const bDay = Number(bMatch[3]);
    if (!Number.isFinite(bYear) || bYear < 1850) return null;

    let endYear = nowDate.getUTCFullYear();
    let endMonth = nowDate.getUTCMonth() + 1;
    let endDay = nowDate.getUTCDate();
    let deceased = false;

    if (deathday) {
        const dMatch = deathday.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (dMatch) {
            endYear = Number(dMatch[1]);
            endMonth = Number(dMatch[2]);
            endDay = Number(dMatch[3]);
            deceased = true;
        }
    }

    let age = endYear - bYear;
    if (endMonth < bMonth || (endMonth === bMonth && endDay < bDay)) {
        age -= 1;
    }
    if (!Number.isFinite(age) || age < 0 || age > 130) return null;

    return deceased ? `${bYear}–${endYear} (${age})` : `Age ${age}`;
}

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractMatchableTokens(characterName: string | null): string[] {
    if (!characterName) return [];
    const cleaned = characterName
        .replace(/["'“”‘’()[\]]/g, " ")
        .replace(/\b(?:aka|a\.k\.a\.|as)\b.*$/i, "")
        .trim();
    if (!cleaned) return [];

    const tokens = new Set<string>();
    const rawWords = cleaned.split(/[\s/\-–—,:;]+/).filter(Boolean);
    for (const word of rawWords) {
        const norm = word.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (norm.length < 3) continue;
        if (COMMON_STOPWORDS.has(norm)) continue;
        tokens.add(norm);
    }
    return Array.from(tokens);
}

export function matchSubtitleMentions(
    subtitleText: string,
    members: readonly CastMember[]
): string[] {
    if (typeof subtitleText !== "string" || !subtitleText.trim() || members.length === 0) {
        return [];
    }

    const normalized = subtitleText
        .replace(/\{\\[^}]*\}/g, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

    if (!normalized) return [];

    const matchedIds: string[] = [];
    for (const member of members) {
        const tokens = extractMatchableTokens(member.characterName);
        if (tokens.length === 0) continue;

        const hit = tokens.some((tok) => {
            const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(tok)}(?:$|[^a-z0-9])`, "i");
            return re.test(normalized);
        });
        if (hit) {
            matchedIds.push(member.id);
        }
    }
    return matchedIds;
}

export function sortCastForDisplay(
    members: readonly CastMember[],
    recentMentions: ReadonlyMap<string, number>,
    nowMs: number,
    windowMs: number = DEFAULT_MENTION_WINDOW_MS
): RankedCastMember[] {
    const decorated: Array<{ item: RankedCastMember; originalIdx: number }> = members.map((m, idx) => {
        const ts = recentMentions.get(m.id) ?? null;
        const recent = ts !== null && nowMs - ts >= 0 && nowMs - ts <= windowMs;
        return {
            item: {
                ...m,
                mentionedRecently: recent,
                lastMentionAt: recent ? ts : null,
            },
            originalIdx: idx,
        };
    });

    decorated.sort((a, b) => {
        if (a.item.mentionedRecently !== b.item.mentionedRecently) {
            return a.item.mentionedRecently ? -1 : 1;
        }
        if (a.item.mentionedRecently && b.item.mentionedRecently) {
            const tA = a.item.lastMentionAt ?? 0;
            const tB = b.item.lastMentionAt ?? 0;
            if (tB !== tA) return tB - tA;
        }
        if (a.item.roleKind !== b.item.roleKind) {
            return a.item.roleKind === "main" ? -1 : 1;
        }
        return a.originalIdx - b.originalIdx;
    });

    return decorated.map((d) => d.item);
}

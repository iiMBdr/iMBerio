import type { ChapterInfo } from "../interfaces/PlayerEnhancements";

export type SkipSegmentKind = "intro" | "recap" | "credits";
export type SkipSegmentSource = "chapter" | "introdb" | "theintrodb";

export interface SkipSegment {
    kind: SkipSegmentKind;
    startSec: number;
    endSec: number;
    label: string;
    source: SkipSegmentSource;
    confidence?: number;
    submissionCount?: number;
}

export interface SkipMediaIdentity {
    imdbId: string;
    type: "series" | "movie";
    season: number | null;
    episode: number | null;
    cacheKey: string;
}

export interface ResolveSkipSegmentsInput {
    chapters?: readonly ChapterInfo[] | null;
    introDb?: unknown;
    theIntroDb?: unknown;
    durationSec: number;
}

const MIN_SEGMENT_SEC = 5;
const MAX_INTRO_SEC = 210;
const MAX_RECAP_SEC = 240;
const MAX_CREDITS_SEC = 900;
const MAX_INTRO_RATIO = 0.4;
const MAX_RECAP_RATIO = 0.4;
const MAX_CREDITS_RATIO = 0.35;
const MIN_CREDITS_START_RATIO = 0.55;
const MIN_API_CONFIDENCE = 0.5;
const PREFERRED_INTRODB_CONFIDENCE = 0.6;

const KIND_LABELS: Record<SkipSegmentKind, string> = {
    intro: "Skip Intro",
    recap: "Skip Recap",
    credits: "Skip Credits",
};

const SKIPPED_LABELS: Record<SkipSegmentKind, string> = {
    intro: "Skipped Intro",
    recap: "Skipped Recap",
    credits: "Skipped Credits",
};

const LEADING_CHAPTER_PREFIX_RE = /^(?:(?:chapter|ch\.?|part|pt\.?)\s*\d+\s*[:.\-–—]\s*|\[\s*\d+\s*\]\s*|\d{1,2}\s*[:.)\-–—]\s*)/i;
const CHAPTER_EXCLUDED_WORDS_RE = /\b(?:scene|act|monologue|narration|prologue|epilogue|teaser|cold\s+open|preview|next\s+episode)\b/i;
const CHAPTER_RECAP_RE = /^(?:recap|previously(?:\s+on.*)?|last\s+time(?:\s+on.*)?|story\s+so\s+far|episode\s+recap|season\s+recap)$|\b(?:previously\s+on|episode\s+recap|season\s+recap)\b/i;
const CHAPTER_INTRO_RE = /^(?:intro|introduction|opening(?:\s+(?:credits?|theme|sequence|titles?|song))?|op(?:\s*\d+)?|theme(?:\s+song)?|title\s+sequence|main\s+titles?|credits?\s*\(opening\))(?:\s*[:\-–—(].*)?$/i;
const CHAPTER_CREDITS_RE = /^(?:outro|ending(?:\s+(?:credits?|theme|sequence|song))?|ed(?:\s*\d+)?|end\s+credits?|closing(?:\s+(?:credits?|theme|sequence|song))?|credits|staff\s+roll)(?:\s*[:\-–—(].*)?$/i;
const IMDB_ID_RE = /^(tt\d{5,})$/i;

export function getSkipLabel(kind: SkipSegmentKind): string {
    return KIND_LABELS[kind];
}

export function getSkippedLabel(kind: SkipSegmentKind): string {
    return SKIPPED_LABELS[kind];
}

export function extractSkipMediaIdentity(params: {
    metaId?: string | null;
    videoId?: string | null;
    type?: string | null;
    season?: number | null;
    episode?: number | null;
}): SkipMediaIdentity | null {
    const rawMeta = typeof params.metaId === "string" ? params.metaId.trim() : "";
    const rawVideo = typeof params.videoId === "string" ? params.videoId.trim() : "";

    let imdbId: string | null = null;
    let season: number | null = typeof params.season === "number" && Number.isInteger(params.season) && params.season >= 0
        ? params.season
        : null;
    let episode: number | null = typeof params.episode === "number" && Number.isInteger(params.episode) && params.episode >= 0
        ? params.episode
        : null;

    const tryExtractFromColonId = (raw: string): void => {
        if (!raw) return;
        const parts = raw.split(":");
        const head = parts[0]?.trim() || "";
        if (!imdbId && IMDB_ID_RE.test(head)) {
            imdbId = head.toLowerCase();
        }
        if (parts.length >= 3) {
            const s = Number(parts[1]);
            const e = Number(parts[2]);
            if (season === null && Number.isInteger(s) && s >= 0) season = s;
            if (episode === null && Number.isInteger(e) && e >= 0) episode = e;
        }
    };

    tryExtractFromColonId(rawVideo);
    tryExtractFromColonId(rawMeta);

    if (!imdbId) return null;

    const rawType = typeof params.type === "string" ? params.type.trim().toLowerCase() : "";
    const isSeries = rawType === "series" || (season !== null && episode !== null);
    if (isSeries) {
        if (season === null || episode === null) return null;
        return {
            imdbId,
            type: "series",
            season,
            episode,
            cacheKey: `${imdbId}:s${season}:e${episode}`,
        };
    }

    return {
        imdbId,
        type: "movie",
        season: null,
        episode: null,
        cacheKey: `${imdbId}:movie`,
    };
}

export function classifyChapterTitle(rawTitle: string): SkipSegmentKind | null {
    if (typeof rawTitle !== "string") return null;
    const cleaned = rawTitle.trim().replace(LEADING_CHAPTER_PREFIX_RE, "").trim();
    if (!cleaned || cleaned.length > 80) return null;
    if (CHAPTER_EXCLUDED_WORDS_RE.test(cleaned)) return null;

    if (CHAPTER_RECAP_RE.test(cleaned)) return "recap";
    if (CHAPTER_INTRO_RE.test(cleaned)) return "intro";
    if (CHAPTER_CREDITS_RE.test(cleaned)) return "credits";
    return null;
}

function maxDurationForKind(kind: SkipSegmentKind): number {
    if (kind === "intro") return MAX_INTRO_SEC;
    if (kind === "recap") return MAX_RECAP_SEC;
    return MAX_CREDITS_SEC;
}

function maxRatioForKind(kind: SkipSegmentKind): number {
    if (kind === "intro") return MAX_INTRO_RATIO;
    if (kind === "recap") return MAX_RECAP_RATIO;
    return MAX_CREDITS_RATIO;
}

export function normalizeSkipSegment(
    candidate: {
        kind: SkipSegmentKind;
        startSec: number | null;
        endSec: number | null;
        source: SkipSegmentSource;
        confidence?: number;
        submissionCount?: number;
    },
    durationSec: number
): SkipSegment | null {
    const hasDuration = Number.isFinite(durationSec) && durationSec > 30;
    const start = candidate.startSec === null ? (candidate.kind === "credits" ? NaN : 0) : candidate.startSec;
    const rawEnd = candidate.endSec === null
        ? (candidate.kind === "credits" && hasDuration ? durationSec : NaN)
        : candidate.endSec;

    if (!Number.isFinite(start) || !Number.isFinite(rawEnd)) return null;
    if (start < 0 || rawEnd <= start) return null;

    if (typeof candidate.confidence === "number" && Number.isFinite(candidate.confidence)) {
        if (candidate.confidence < MIN_API_CONFIDENCE) return null;
    }

    let end = rawEnd;
    if (hasDuration) {
        if (start >= durationSec - 2) return null;
        if (end > durationSec) {
            if (candidate.kind === "credits") {
                end = durationSec;
            } else if (end - durationSec <= 5) {
                end = durationSec - 1;
            } else {
                return null;
            }
        }
    }

    const span = end - start;
    if (span < MIN_SEGMENT_SEC) return null;
    if (span > maxDurationForKind(candidate.kind)) return null;

    if (hasDuration) {
        if (span > durationSec * maxRatioForKind(candidate.kind)) return null;
        if (candidate.kind === "credits") {
            if (start < durationSec * MIN_CREDITS_START_RATIO) return null;
        } else {
            if (end > durationSec - 2) return null;
        }
    }

    return {
        kind: candidate.kind,
        startSec: Number(start.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        label: getSkipLabel(candidate.kind),
        source: candidate.source,
        confidence: candidate.confidence,
        submissionCount: candidate.submissionCount,
    };
}

export function extractSkipSegmentsFromChapters(
    chapters: readonly ChapterInfo[] | null | undefined,
    durationSec: number
): SkipSegment[] {
    if (!Array.isArray(chapters) || chapters.length === 0) return [];
    const sorted = chapters
        .filter((ch) => ch && typeof ch.time === "number" && Number.isFinite(ch.time) && ch.time >= 0)
        .slice()
        .sort((a, b) => a.time - b.time);

    if (sorted.length === 0) return [];
    const hasDuration = Number.isFinite(durationSec) && durationSec > 30;
    const results: SkipSegment[] = [];

    for (let i = 0; i < sorted.length; i++) {
        const ch = sorted[i];
        const kind = classifyChapterTitle(ch.title);
        if (!kind) continue;

        const nextTime = i + 1 < sorted.length ? sorted[i + 1].time : (hasDuration ? durationSec : NaN);
        if (!Number.isFinite(nextTime) || nextTime <= ch.time) continue;

        const normalized = normalizeSkipSegment(
            {
                kind,
                startSec: ch.time,
                endSec: nextTime,
                source: "chapter",
                confidence: 1,
            },
            durationSec
        );
        if (normalized) {
            results.push(normalized);
        }
    }

    return results;
}

function readFiniteNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    return null;
}

export function parseIntroDbResponse(raw: unknown, durationSec: number): SkipSegment[] {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const body = raw as Record<string, unknown>;
    const mappings: Array<[string, SkipSegmentKind]> = [
        ["recap", "recap"],
        ["intro", "intro"],
        ["outro", "credits"],
    ];

    const results: SkipSegment[] = [];
    for (const [key, kind] of mappings) {
        const entry = body[key];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const obj = entry as Record<string, unknown>;

        const startSec = readFiniteNumber(obj.start_sec)
            ?? (readFiniteNumber(obj.start_ms) !== null ? (obj.start_ms as number) / 1000 : null);
        const endSec = readFiniteNumber(obj.end_sec)
            ?? (readFiniteNumber(obj.end_ms) !== null ? (obj.end_ms as number) / 1000 : null);
        const confidence = readFiniteNumber(obj.confidence) ?? undefined;
        const submissionCount = readFiniteNumber(obj.submission_count) ?? undefined;

        const normalized = normalizeSkipSegment(
            {
                kind,
                startSec,
                endSec,
                source: "introdb",
                confidence,
                submissionCount,
            },
            durationSec
        );
        if (normalized) results.push(normalized);
    }

    return results;
}

export function parseTheIntroDbResponse(raw: unknown, durationSec: number): SkipSegment[] {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const body = raw as Record<string, unknown>;
    const mappings: Array<[string, SkipSegmentKind]> = [
        ["recap", "recap"],
        ["intro", "intro"],
        ["credits", "credits"],
    ];

    const results: SkipSegment[] = [];
    for (const [key, kind] of mappings) {
        const list = body[key];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            if (!item || typeof item !== "object" || Array.isArray(item)) continue;
            const obj = item as Record<string, unknown>;
            const startMs = readFiniteNumber(obj.start_ms);
            const endMs = readFiniteNumber(obj.end_ms);
            const startSec = startMs !== null ? startMs / 1000 : null;
            const endSec = endMs !== null ? endMs / 1000 : null;

            const normalized = normalizeSkipSegment(
                {
                    kind,
                    startSec,
                    endSec,
                    source: "theintrodb",
                },
                durationSec
            );
            if (normalized) {
                results.push(normalized);
                break;
            }
        }
    }

    return results;
}

function segmentsOverlap(a: SkipSegment, b: SkipSegment): boolean {
    return a.startSec < b.endSec && b.startSec < a.endSec;
}

export function resolveSkipSegments(input: ResolveSkipSegmentsInput): SkipSegment[] {
    const chapterSegments = extractSkipSegmentsFromChapters(input.chapters, input.durationSec);
    const introDbSegments = parseIntroDbResponse(input.introDb, input.durationSec);
    const theIntroDbSegments = parseTheIntroDbResponse(input.theIntroDb, input.durationSec);

    const accepted: SkipSegment[] = [];
    const acceptedKinds = new Set<SkipSegmentKind>();

    for (const seg of chapterSegments) {
        accepted.push(seg);
        acceptedKinds.add(seg.kind);
    }

    const kinds: SkipSegmentKind[] = ["recap", "intro", "credits"];
    for (const kind of kinds) {
        if (acceptedKinds.has(kind)) continue;

        const idb = introDbSegments.find((s) => s.kind === kind) ?? null;
        const tidb = theIntroDbSegments.find((s) => s.kind === kind) ?? null;

        let chosen: SkipSegment | null = null;
        if (idb && tidb) {
            const idbTrusted = (idb.confidence ?? 0) >= PREFERRED_INTRODB_CONFIDENCE
                || (idb.submissionCount ?? 0) >= 2;
            chosen = idbTrusted ? idb : tidb;
        } else {
            chosen = idb ?? tidb;
        }

        if (chosen && !accepted.some((existing) => segmentsOverlap(existing, chosen))) {
            accepted.push(chosen);
            acceptedKinds.add(kind);
        }
    }

    return accepted.sort((a, b) => a.startSec - b.startSec);
}

export function getSkipTargetSeconds(segment: SkipSegment, durationSec: number): number {
    if (Number.isFinite(durationSec) && durationSec > 5) {
        const safeCeiling = segment.kind === "credits" ? durationSec - 1 : durationSec - 1.5;
        return Number(Math.max(segment.startSec + 1, Math.min(segment.endSec, safeCeiling)).toFixed(2));
    }
    return segment.endSec;
}

export function findActiveSkipSegment(
    segments: readonly SkipSegment[],
    timeSec: number,
    durationSec: number
): SkipSegment | null {
    if (!Number.isFinite(timeSec) || timeSec < 0 || segments.length === 0) return null;
    for (const seg of segments) {
        const targetEnd = getSkipTargetSeconds(seg, durationSec);
        const hideBeforeEnd = seg.kind === "credits" ? 2 : 1.5;
        if (timeSec >= Math.max(0, seg.startSec - 0.5) && timeSec < targetEnd - hideBeforeEnd) {
            return seg;
        }
    }
    return null;
}

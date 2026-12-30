export type ParsedSmartLink =
    | { kind: "imdb"; imdbId: string }
    | { kind: "trakt"; mediaType: "movie" | "series"; slug: string; query: string; year: number | null }
    | { kind: "letterboxd"; mediaType: "movie"; slug: string; query: string; year: number | null }
    | { kind: "tmdb"; mediaType: "movie" | "series"; tmdbId: string; slug: string; query: string }
    | { kind: "magnet"; raw: string };

export interface PosterHrefInfo {
    type: "movie" | "series";
    id: string;
    imdbId: string | null;
}

export function slugToSearchQuery(rawSlug: string): { query: string; year: number | null } {
    const cleaned = decodeURIComponent(rawSlug || "")
        .replace(/\/+$/, "")
        .trim();
    const yearMatch = cleaned.match(/[-_]((?:19|20)\d{2})$/);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const base = yearMatch ? cleaned.slice(0, -yearMatch[0].length) : cleaned;
    const query = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    return { query: query || cleaned.replace(/[-_]+/g, " ").trim(), year };
}

export function parseSmartLink(rawInput: string | null | undefined): ParsedSmartLink | null {
    const text = String(rawInput || "").trim();
    if (!text || text.length > 2048) return null;

    // Bare IMDb ID (e.g. tt0903747)
    if (/^tt\d{6,9}$/i.test(text)) {
        return { kind: "imdb", imdbId: text.toLowerCase() };
    }

    // Magnet link
    if (/^magnet:\?xt=urn:btih:/i.test(text)) {
        return { kind: "magnet", raw: text };
    }

    let parsed: URL;
    try {
        parsed = new URL(text);
    } catch {
        return null;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\.|^m\./, "");
    const path = parsed.pathname;

    // IMDb title URL
    if (host === "imdb.com") {
        const m = path.match(/\/title\/(tt\d{6,9})(?:\/|$)/i);
        if (m && m[1]) {
            return { kind: "imdb", imdbId: m[1].toLowerCase() };
        }
        return null;
    }

    // Trakt show / movie URL
    if (host === "trakt.tv" || host === "app.trakt.tv") {
        const showMatch = path.match(/^\/shows\/([^/?#]+)/i);
        if (showMatch && showMatch[1]) {
            const { query, year } = slugToSearchQuery(showMatch[1]);
            if (query) return { kind: "trakt", mediaType: "series", slug: showMatch[1], query, year };
        }
        const movieMatch = path.match(/^\/movies\/([^/?#]+)/i);
        if (movieMatch && movieMatch[1]) {
            const { query, year } = slugToSearchQuery(movieMatch[1]);
            if (query) return { kind: "trakt", mediaType: "movie", slug: movieMatch[1], query, year };
        }
        return null;
    }

    // Letterboxd film URL
    if (host === "letterboxd.com") {
        const m = path.match(/^\/film\/([^/?#]+)/i);
        if (m && m[1]) {
            const { query, year } = slugToSearchQuery(m[1]);
            if (query) return { kind: "letterboxd", mediaType: "movie", slug: m[1], query, year };
        }
        return null;
    }

    // TMDb movie / tv URL
    if (host === "themoviedb.org") {
        const m = path.match(/^\/(movie|tv)\/(\d+)(?:-([^/?#]+))?/i);
        if (m && m[1] && m[2]) {
            const mediaType = m[1].toLowerCase() === "tv" ? "series" : "movie";
            const slug = m[3] || "";
            const { query } = slug ? slugToSearchQuery(slug) : { query: "" };
            return { kind: "tmdb", mediaType, tmdbId: m[2], slug, query };
        }
        return null;
    }

    return null;
}

export function extractPosterMetaFromHref(rawHref: string | null | undefined): PosterHrefInfo | null {
    if (!rawHref) return null;
    const hashIdx = rawHref.indexOf("#/");
    const hash = hashIdx >= 0 ? rawHref.slice(hashIdx) : rawHref;
    const match = hash.match(/^#\/(?:detail|metadetails)\/(movie|series)\/([^/?#]+)/i);
    if (!match || !match[1] || !match[2]) return null;
    const type = match[1].toLowerCase() === "series" ? "series" : "movie";
    let id = match[2];
    try {
        id = decodeURIComponent(id);
    } catch {
        // keep raw id
    }
    const imdbMatch = id.match(/(tt\d{6,9})/i);
    return {
        type,
        id,
        imdbId: imdbMatch ? imdbMatch[1].toLowerCase() : null,
    };
}

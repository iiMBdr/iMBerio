const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const distDir = path.resolve(__dirname, "../../dist");
const {
    parseTvMazeCast,
    mergeEpisodeCast,
    parseCinemetaMetaCast,
    parseTvMazeCredits,
    parseWikidataImdbPersonId,
    parseWikidataCastResponse,
    parseWikidataFilmographyResponse,
    mergeBilledAndWikidataCast,
    mergeActorCredits,
    parseDetailHashIdentity,
    formatActorAge,
    matchSubtitleMentions,
    sortCastForDisplay,
    buildImdbPersonUrl,
} = require(path.join(distDir, "utils/CastXRay.js"));

test("CastXRay: parses TVMaze main and guest cast and merges without duplicates", () => {
    const main = parseTvMazeCast([
        {
            person: {
                id: 14072,
                name: "Peter Dinklage",
                birthday: "1969-06-11",
                country: { name: "United States" },
                image: { medium: "http://static.tvmaze.com/actor.jpg" },
                url: "https://www.tvmaze.com/people/14072/peter-dinklage",
            },
            character: { name: "Tyrion Lannister", image: null },
        },
    ], "main");

    const guest = parseTvMazeCast([
        {
            person: { id: 14072, name: "Peter Dinklage" },
            character: { name: "Tyrion Lannister", image: { medium: "https://static.tvmaze.com/char.jpg" } },
        },
        {
            person: { id: 14114, name: "Callum Wharry" },
            character: { name: "Tommen Baratheon" },
        },
    ], "guest");

    const merged = mergeEpisodeCast(main, guest);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].roleKind, "main");
    assert.equal(merged[0].actorImage, "https://static.tvmaze.com/actor.jpg");
    assert.equal(merged[0].characterImage, "https://static.tvmaze.com/char.jpg");
    assert.equal(merged[1].roleKind, "guest");
    assert.equal(merged[1].characterName, "Tommen Baratheon");
});

test("CastXRay: parses detail routes for movies, series, and specific episodes", () => {
    assert.deepEqual(parseDetailHashIdentity("#/detail/movie/tt0133093"), {
        imdbId: "tt0133093",
        type: "movie",
        season: null,
        episode: null,
        cacheKey: "tt0133093:movie",
    });

    assert.deepEqual(parseDetailHashIdentity("#/detail/series/tt0944947"), {
        imdbId: "tt0944947",
        type: "series",
        season: null,
        episode: null,
        cacheKey: "tt0944947:series",
    });

    assert.deepEqual(parseDetailHashIdentity("#/detail/series/tt0944947/tt0944947%3A1%3A2"), {
        imdbId: "tt0944947",
        type: "series",
        season: 1,
        episode: 2,
        cacheKey: "tt0944947:s1:e2",
    });

    assert.equal(parseDetailHashIdentity("#/discover"), null);
});

test("CastXRay: merges Cinemeta billed order with Wikidata full movie cast and filmography", () => {
    const cine = parseCinemetaMetaCast({
        meta: {
            name: "The Matrix",
            director: ["Lana Wachowski", "Lilly Wachowski"],
            cast: ["Keanu Reeves", "Laurence Fishburne"],
        },
    });
    assert.equal(cine.title, "The Matrix");
    assert.deepEqual(cine.directors, ["Lana Wachowski", "Lilly Wachowski"]);

    const wdCast = parseWikidataCastResponse({
        results: {
            bindings: [
                {
                    actorLabel: { value: "Hugo Weaving" },
                    charLabel: { value: "Agent Smith" },
                    imdbPerson: { value: "nm0915989" },
                    img: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Hugo.jpg" },
                },
                {
                    actorLabel: { value: "Keanu Reeves" },
                    charLabel: { value: "Neo" },
                    imdbPerson: { value: "nm0000206" },
                    dob: { value: "1964-09-02T00:00:00Z" },
                },
                {
                    actorLabel: { value: "Q99999" }, // raw QID must be skipped
                },
            ],
        },
    });

    const merged = mergeBilledAndWikidataCast(cine.members, wdCast);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].name, "Keanu Reeves");
    assert.equal(merged[0].characterName, "Neo");
    assert.equal(merged[0].imdbPersonId, "nm0000206");
    assert.equal(merged[1].name, "Laurence Fishburne");
    assert.equal(merged[2].name, "Hugo Weaving");
    assert.match(merged[2].actorImage, /^https:\/\/commons\.wikimedia\.org\/.*\?width=220$/);

    const wdWorks = parseWikidataFilmographyResponse(
        {
            results: {
                bindings: [
                    { workLabel: { value: "The Matrix" }, workImdb: { value: "tt0133093" }, pubYear: { value: "1999" }, isTv: { value: "false" } },
                    { workLabel: { value: "John Wick: Chapter 4" }, workImdb: { value: "tt10366206" }, pubYear: { value: "2023" }, isTv: { value: "false" } },
                ],
            },
        },
        "tt0133093"
    );
    assert.equal(wdWorks.length, 1);
    assert.equal(wdWorks[0].mediaType, "movie");
    assert.equal(wdWorks[0].poster, "https://images.metahub.space/poster/small/tt10366206/img");

    const tvCredits = parseTvMazeCredits([
        {
            self: false,
            _links: { character: { name: "Leon Prater" } },
            _embedded: {
                show: {
                    id: 99,
                    name: "Dexter: Resurrection",
                    premiered: "2025-07-11",
                    rating: { average: 8.6 },
                    externals: { imdb: "tt33043892" },
                },
            },
        },
    ], "tt0944947");

    const combined = mergeActorCredits(tvCredits, wdWorks);
    assert.equal(combined.length, 2);
    assert.equal(combined[0].mediaType, "series");
    assert.equal(combined[1].mediaType, "movie");
});

test("CastXRay: extracts Wikidata IMDb person ID, formats age, and matches subtitle mentions", () => {
    const imdbId = parseWikidataImdbPersonId({
        claims: { P345: [{ mainsnak: { datavalue: { value: "nm0227759" } } }] },
    });
    assert.equal(imdbId, "nm0227759");
    assert.equal(buildImdbPersonUrl(imdbId, "Peter Dinklage"), "https://www.imdb.com/name/nm0227759/");
    assert.equal(formatActorAge("1969-06-11", null, new Date("2026-12-27T00:00:00Z")), "Age 57");

    const members = [
        {
            id: "1", tvmazePersonId: 1, imdbPersonId: null, name: "Peter Dinklage", characterName: "Tyrion Lannister",
            roleKind: "main", actorImage: null, characterImage: null, birthday: null, deathday: null, country: null, tvmazeUrl: null,
        },
        {
            id: "2", tvmazePersonId: 2, imdbPersonId: null, name: "Kit Harington", characterName: "Jon Snow",
            roleKind: "main", actorImage: null, characterImage: null, birthday: null, deathday: null, country: null, tvmazeUrl: null,
        },
        {
            id: "3", tvmazePersonId: 3, imdbPersonId: null, name: "Actor Three", characterName: "King Guard",
            roleKind: "guest", actorImage: null, characterImage: null, birthday: null, deathday: null, country: null, tvmazeUrl: null,
        },
    ];

    assert.deepEqual(matchSubtitleMentions("{\\i1}The king's guard saw Tyrion yesterday.{\\i0}", members), ["1"]);
    assert.deepEqual(matchSubtitleMentions("In conjunction with the council.", members), []);
    assert.deepEqual(matchSubtitleMentions("[Jon]: Winter is coming.", members), ["2"]);

    const now = 1_000_000;
    const ranked = sortCastForDisplay(members, new Map([["2", now - 5000]]), now);
    assert.equal(ranked[0].id, "2");
    assert.equal(ranked[0].mentionedRecently, true);
});

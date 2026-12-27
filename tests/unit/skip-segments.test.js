const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const distDir = path.resolve(__dirname, "../../dist");
const {
    classifyChapterTitle,
    extractSkipMediaIdentity,
    extractSkipSegmentsFromChapters,
    parseIntroDbResponse,
    parseTheIntroDbResponse,
    resolveSkipSegments,
    findActiveSkipSegment,
    getSkipTargetSeconds,
} = require(path.join(distDir, "utils/SkipSegments.js"));

test("SkipSegments: extractSkipMediaIdentity parses series and movies cleanly", () => {
    assert.deepEqual(
        extractSkipMediaIdentity({
            metaId: "tt0944947",
            videoId: "tt0944947:1:3",
            type: "series",
        }),
        {
            imdbId: "tt0944947",
            type: "series",
            season: 1,
            episode: 3,
            cacheKey: "tt0944947:s1:e3",
        }
    );

    assert.deepEqual(
        extractSkipMediaIdentity({
            metaId: "tt0133093",
            videoId: "tt0133093",
            type: "movie",
        }),
        {
            imdbId: "tt0133093",
            type: "movie",
            season: null,
            episode: null,
            cacheKey: "tt0133093:movie",
        }
    );

    // Non-IMDb IDs return null cleanly
    assert.equal(
        extractSkipMediaIdentity({
            metaId: "kitsu:12345",
            videoId: "kitsu:12345:1",
            type: "series",
        }),
        null
    );
});

test("SkipSegments: classifyChapterTitle matches intros/recaps/credits without false positives", () => {
    assert.equal(classifyChapterTitle("Intro"), "intro");
    assert.equal(classifyChapterTitle("02. Opening Credits"), "intro");
    assert.equal(classifyChapterTitle("Chapter 2: OP"), "intro");
    assert.equal(classifyChapterTitle("OP1 - Theme Song"), "intro");
    assert.equal(classifyChapterTitle("Previously On"), "recap");
    assert.equal(classifyChapterTitle("01. Recap"), "recap");
    assert.equal(classifyChapterTitle("End Credits"), "credits");
    assert.equal(classifyChapterTitle("ED"), "credits");

    // Must NOT match normal episode scenes/chapters
    assert.equal(classifyChapterTitle("Opening Scene"), null);
    assert.equal(classifyChapterTitle("Cold Open"), null);
    assert.equal(classifyChapterTitle("Prologue"), null);
    assert.equal(classifyChapterTitle("The Introduction to Chaos"), null);
    assert.equal(classifyChapterTitle("Part 1"), null);
});

test("SkipSegments: chapter extraction enforces safety duration bounds", () => {
    const chapters = [
        { title: "Cold Open", time: 0 },
        { title: "OP", time: 120 },
        { title: "Part A", time: 210 },
        { title: "ED", time: 1320 },
        { title: "Preview", time: 1410 },
    ];
    const segments = extractSkipSegmentsFromChapters(chapters, 1440);
    assert.equal(segments.length, 2);
    assert.equal(segments[0].kind, "intro");
    assert.equal(segments[0].startSec, 120);
    assert.equal(segments[0].endSec, 210);
    assert.equal(segments[0].source, "chapter");
    assert.equal(segments[1].kind, "credits");
    assert.equal(segments[1].startSec, 1320);
    assert.equal(segments[1].endSec, 1410);

    // Reject abnormally long (>210s) or too-short (<5s) intro chapters
    const bogus = extractSkipSegmentsFromChapters(
        [
            { title: "Intro", time: 0 },
            { title: "Main", time: 400 },
            { title: "Opening", time: 500 },
            { title: "Next", time: 503 },
        ],
        2400
    );
    assert.equal(bogus.length, 0);
});

test("SkipSegments: parses real IntroDB and TheIntroDB payloads including null bounds", () => {
    const introDb = {
        intro: { start_sec: 42, end_sec: 128, confidence: 0.92, submission_count: 4 },
        recap: { start_sec: 0, end_sec: 35, confidence: 0.2, submission_count: 1 }, // low confidence rejected
        outro: { start_sec: 3431, end_sec: 3500, confidence: 1, submission_count: 2 },
    };
    const idbSegs = parseIntroDbResponse(introDb, 3510);
    assert.equal(idbSegs.length, 2);
    assert.equal(idbSegs[0].kind, "intro");
    assert.equal(idbSegs[1].kind, "credits");

    // TheIntroDB movie with null start_ms and series with null credits end_ms
    const movieTidb = parseTheIntroDbResponse(
        { intro: [{ start_ms: null, end_ms: 40500 }], credits: [{ start_ms: 7755698, end_ms: 8164197 }] },
        8170
    );
    assert.equal(movieTidb.length, 2);
    assert.equal(movieTidb[0].startSec, 0);
    assert.equal(movieTidb[0].endSec, 40.5);

    const seriesTidb = parseTheIntroDbResponse(
        { intro: [{ start_ms: 445393, end_ms: 544366 }], credits: [{ start_ms: 3630210, end_ms: null }] },
        3700
    );
    assert.equal(seriesTidb.length, 2);
    assert.equal(seriesTidb[1].kind, "credits");
    assert.equal(seriesTidb[1].endSec, 3700);
});

test("SkipSegments: embedded chapters always override API segments per kind", () => {
    const resolved = resolveSkipSegments({
        chapters: [
            { title: "Intro", time: 60 },
            { title: "Act 1", time: 145 },
        ],
        introDb: {
            intro: { start_sec: 72, end_sec: 160, confidence: 0.95, submission_count: 5 },
            recap: { start_sec: 0, end_sec: 50, confidence: 0.9, submission_count: 3 },
        },
        theIntroDb: {
            intro: [{ start_ms: 70000, end_ms: 158000 }],
            credits: [{ start_ms: 2500000, end_ms: null }],
        },
        durationSec: 2600,
    });

    const recap = resolved.find((s) => s.kind === "recap");
    const intro = resolved.find((s) => s.kind === "intro");
    const credits = resolved.find((s) => s.kind === "credits");

    assert.ok(recap);
    assert.equal(recap.source, "introdb");
    assert.ok(intro);
    assert.equal(intro.source, "chapter");
    assert.equal(intro.startSec, 60);
    assert.equal(intro.endSec, 145);
    assert.ok(credits);
    assert.equal(credits.source, "theintrodb");
});

test("SkipSegments: active window hides right before segment end and target stays safe", () => {
    const segments = resolveSkipSegments({
        chapters: [
            { title: "Intro", time: 30 },
            { title: "Episode", time: 120 },
            { title: "Credits", time: 2500 },
        ],
        durationSec: 2600,
    });

    assert.equal(findActiveSkipSegment(segments, 10, 2600), null);
    assert.equal(findActiveSkipSegment(segments, 30, 2600)?.kind, "intro");
    assert.equal(findActiveSkipSegment(segments, 118, 2600)?.kind, "intro");
    assert.equal(findActiveSkipSegment(segments, 119, 2600), null); // hides 1.5s before end
    assert.equal(findActiveSkipSegment(segments, 2510, 2600)?.kind, "credits");
    assert.equal(getSkipTargetSeconds(segments[1], 2600), 2599); // stays 1s inside EOF
});

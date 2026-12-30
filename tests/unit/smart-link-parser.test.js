const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSmartLink, extractPosterMetaFromHref, slugToSearchQuery } = require('../../dist/utils/SmartLinkParser.js');

test('parseSmartLink parses IMDb URLs and bare IDs', () => {
	assert.deepEqual(parseSmartLink('https://www.imdb.com/title/tt0903747/episodes/'), {
		kind: 'imdb',
		imdbId: 'tt0903747',
	});
	assert.deepEqual(parseSmartLink('TT1375666'), {
		kind: 'imdb',
		imdbId: 'tt1375666',
	});
});

test('parseSmartLink parses Trakt, Letterboxd, TMDb, and magnet links', () => {
	assert.deepEqual(parseSmartLink('https://trakt.tv/shows/breaking-bad'), {
		kind: 'trakt',
		mediaType: 'series',
		slug: 'breaking-bad',
		query: 'breaking bad',
		year: null,
	});
	assert.deepEqual(parseSmartLink('https://letterboxd.com/film/parasite-2019/'), {
		kind: 'letterboxd',
		mediaType: 'movie',
		slug: 'parasite-2019',
		query: 'parasite',
		year: 2019,
	});
	assert.deepEqual(parseSmartLink('https://www.themoviedb.org/tv/1396-breaking-bad'), {
		kind: 'tmdb',
		mediaType: 'series',
		tmdbId: '1396',
		slug: 'breaking-bad',
		query: 'breaking bad',
	});
	assert.equal(parseSmartLink('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567')?.kind, 'magnet');
	assert.equal(parseSmartLink('https://example.com/not-a-movie'), null);
});

test('extractPosterMetaFromHref extracts detail route type, id, and imdbId', () => {
	assert.deepEqual(extractPosterMetaFromHref('#/detail/series/tt0903747'), {
		type: 'series',
		id: 'tt0903747',
		imdbId: 'tt0903747',
	});
	assert.deepEqual(extractPosterMetaFromHref('https://web.stremio.com/#/metadetails/movie/kitsu%3A123'), {
		type: 'movie',
		id: 'kitsu:123',
		imdbId: null,
	});
	assert.equal(slugToSearchQuery('dune-part-two-2024').year, 2024);
});

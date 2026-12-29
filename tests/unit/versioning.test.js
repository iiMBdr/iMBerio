const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeVersion, nextVersion } = require('../../scripts/bump-version.js');

test('base-10 rollover normalizeVersion carries patch and minor at 10', () => {
	assert.equal(normalizeVersion('2.8.0'), '2.8.0');
	assert.equal(normalizeVersion('2.8.9'), '2.8.9');
	assert.equal(normalizeVersion('2.8.10'), '2.9.0');
	assert.equal(normalizeVersion('2.9.10'), '3.0.0');
	assert.equal(normalizeVersion('2.10.0'), '3.0.0');
	assert.equal(normalizeVersion('v2.9.15'), '3.0.5');
});

test('base-10 rollover nextVersion increments and rolls over cleanly', () => {
	assert.equal(nextVersion('2.8.0'), '2.8.1');
	assert.equal(nextVersion('2.8.8'), '2.8.9');
	assert.equal(nextVersion('2.8.9'), '2.9.0');
	assert.equal(nextVersion('2.9.9'), '3.0.0');
});

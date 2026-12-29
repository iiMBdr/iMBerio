#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VERSION_PATH = path.join(ROOT, 'version');
const PKG_PATH = path.join(ROOT, 'package.json');

function parseVersion(raw) {
	const clean = String(raw || '').trim().replace(/^v/i, '').replace(/-.*$/, '');
	const match = clean.match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
	if (!match) {
		throw new Error(`Invalid version string: "${raw}"`);
	}
	return {
		major: parseInt(match[1], 10),
		minor: parseInt(match[2], 10),
		patch: match[3] !== undefined ? parseInt(match[3], 10) : 0,
	};
}

function normalizeVersion(raw) {
	let { major, minor, patch } = parseVersion(raw);
	if (patch >= 10) {
		minor += Math.floor(patch / 10);
		patch = patch % 10;
	}
	if (minor >= 10) {
		major += Math.floor(minor / 10);
		minor = minor % 10;
	}
	return `${major}.${minor}.${patch}`;
}

function nextVersion(raw) {
	const { major, minor, patch } = parseVersion(raw);
	return normalizeVersion(`${major}.${minor}.${patch + 1}`);
}

function writeVersionFiles(ver) {
	const normalized = normalizeVersion(ver);
	fs.writeFileSync(VERSION_PATH, `${normalized}\n`, 'utf8');
	const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
	pkg.version = normalized;
	fs.writeFileSync(PKG_PATH, JSON.stringify(pkg, null, '\t') + '\n', 'utf8');
	return normalized;
}

if (require.main === module) {
	const args = process.argv.slice(2);
	if (args[0] === '--normalize') {
		process.stdout.write(`${normalizeVersion(args[1])}\n`);
	} else if (args[0] === '--next') {
		const base = args[1] || fs.readFileSync(VERSION_PATH, 'utf8').trim();
		process.stdout.write(`${nextVersion(base)}\n`);
	} else if (args[0] === '--set') {
		const out = writeVersionFiles(args[1]);
		process.stdout.write(`${out}\n`);
	} else {
		const current = fs.readFileSync(VERSION_PATH, 'utf8').trim();
		const out = writeVersionFiles(nextVersion(current));
		process.stdout.write(`${out}\n`);
	}
}

module.exports = { parseVersion, normalizeVersion, nextVersion, writeVersionFiles };

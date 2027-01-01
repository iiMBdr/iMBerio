const test = require("node:test");
const assert = require("node:assert/strict");
const {
    IMBERIO_DEFAULT_PROFILE_PREFS,
    computeDefaultProfileSettingsPatch,
} = require("../../dist/preload/setup/defaultProfilePrefs.js");

test("computeDefaultProfileSettingsPatch seeds Arabic subs, preferred-only subs, and blur unwatched on factory defaults", () => {
    const factory = {
        subtitlesLanguage: "eng",
        subtitlesHideOtherLangs: false,
        hideSpoilers: false,
    };
    const patch = computeDefaultProfileSettingsPatch(factory, false);
    assert.deepEqual(patch, {
        subtitlesLanguage: IMBERIO_DEFAULT_PROFILE_PREFS.subtitlesLanguage,
        subtitlesHideOtherLangs: true,
        hideSpoilers: true,
    });
});

test("computeDefaultProfileSettingsPatch preserves already-customized subtitle language before seeding", () => {
    const customLang = {
        subtitlesLanguage: "fre",
        subtitlesHideOtherLangs: false,
        hideSpoilers: false,
    };
    assert.deepEqual(computeDefaultProfileSettingsPatch(customLang, false), {
        subtitlesHideOtherLangs: true,
        hideSpoilers: true,
    });

    const subsOff = {
        subtitlesLanguage: null,
        subtitlesHideOtherLangs: true,
        hideSpoilers: true,
    };
    assert.deepEqual(computeDefaultProfileSettingsPatch(subsOff, false), {});
});

test("computeDefaultProfileSettingsPatch returns null once already seeded so user changes are never reverted", () => {
    const revertedByUser = {
        subtitlesLanguage: "eng",
        subtitlesHideOtherLangs: false,
        hideSpoilers: false,
    };
    assert.equal(computeDefaultProfileSettingsPatch(revertedByUser, true), null);
});

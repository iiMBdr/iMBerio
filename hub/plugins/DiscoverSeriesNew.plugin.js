/**
 * @name Discover Series New
 * @description Opens Stremio Discover directly on Series → New (None) instead of Movie → Popular.
 * @version 1.0.1
 * @author iiMBdr
 * @icon https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/icons/discover-series-new.png
 * @default true
 * @changelog Open Series → New with no year filter (None) instead of forcing the current year.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/plugins/DiscoverSeriesNew.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__discoverSeriesNewCleanup === "function") {
        try { window.__discoverSeriesNewCleanup(); } catch {}
    }

    const FALLBACK_TRANSPORT = "https://v3-cinemeta.strem.io/manifest.json";

    function resolveSeriesNewTarget() {
        let transportUrl = FALLBACK_TRANSPORT;

        try {
            const raw = localStorage.getItem("profile");
            const profile = raw ? JSON.parse(raw) : null;
            const addons = Array.isArray(profile?.addons) ? profile.addons : [];

            for (const addon of addons) {
                const catalogs = Array.isArray(addon?.manifest?.catalogs) ? addon.manifest.catalogs : [];
                const yearCat = catalogs.find(
                    (c) => c && c.type === "series" && c.id === "year"
                );
                if (yearCat && addon.transportUrl) {
                    transportUrl = addon.transportUrl;
                    break;
                }
            }
        } catch {
            // fallback to default Cinemeta URL
        }

        return "#/discover/" + encodeURIComponent(transportUrl) + "/series/year";
    }

    function isBareDiscoverHash(hash) {
        return /^#\/discover\/?(\?.*)?$/i.test(String(hash || ""));
    }

    function redirectIfBareDiscover() {
        if (isBareDiscoverHash(window.location.hash)) {
            window.location.replace(resolveSeriesNewTarget());
        }
    }

    function onClickCapture(e) {
        const target = e.target;
        if (!(target instanceof Element)) return;
        const link = target.closest('a[href="#/discover"], a[href="/discover"]');
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        window.location.hash = resolveSeriesNewTarget();
    }

    document.addEventListener("click", onClickCapture, true);
    window.addEventListener("hashchange", redirectIfBareDiscover);
    window.__discoverSeriesNewCleanup = function () {
        document.removeEventListener("click", onClickCapture, true);
        window.removeEventListener("hashchange", redirectIfBareDiscover);
        delete window.__discoverSeriesNewCleanup;
    };

    redirectIfBareDiscover();
})();

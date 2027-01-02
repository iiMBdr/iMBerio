/**
 * @name Discover Series New
 * @description Opens Stremio Discover directly on Series → New (None) instead of Movie → Popular.
 * @version 1.0.2
 * @author iiMBdr
 * @icon https://raw.githubusercontent.com/iiMBdr/stremio-enhanced/main/hub/icons/discover-series-new.png
 * @default true
 * @changelog Added clean unload on disable, Cinemeta priority, modified-click guard, and DiscoverSeriesFilters reset coordination.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/main/hub/plugins/DiscoverSeriesNew.plugin.js
 */

(function () {
    "use strict";

    if (typeof window.__imberioDiscoverSeriesNewCleanup === "function") {
        try { window.__imberioDiscoverSeriesNewCleanup(); } catch {}
    }
    if (typeof window.__discoverSeriesNewCleanup === "function") {
        try { window.__discoverSeriesNewCleanup(); } catch {}
    }

    const PLUGIN_ID = "DiscoverSeriesNew.plugin.js";
    const CINEMETA_ID = "com.linvo.cinemeta";
    const FALLBACK_TRANSPORT = "https://v3-cinemeta.strem.io/manifest.json";

    function resolveSeriesNewTarget() {
        let transportUrl = FALLBACK_TRANSPORT;

        try {
            const raw = localStorage.getItem("profile");
            const profile = raw ? JSON.parse(raw) : null;
            const addons = Array.isArray(profile?.addons) ? profile.addons : [];

            const hasSeriesYear = (addon) => {
                const catalogs = Array.isArray(addon?.manifest?.catalogs) ? addon.manifest.catalogs : [];
                return Boolean(addon?.transportUrl && catalogs.find((c) => c && c.type === "series" && c.id === "year"));
            };

            // Prefer official Cinemeta before falling back to any third-party addon
            const cinemeta = addons.find(
                (a) =>
                    (a?.manifest?.id === CINEMETA_ID || /v3-cinemeta\.strem\.io/i.test(String(a?.transportUrl || ""))) &&
                    hasSeriesYear(a)
            );
            if (cinemeta) {
                transportUrl = cinemeta.transportUrl;
            } else {
                const fallbackAddon = addons.find(hasSeriesYear);
                if (fallbackAddon) {
                    transportUrl = fallbackAddon.transportUrl;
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
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const target = e.target;
        if (!(target instanceof Element)) return;
        const link = target.closest('a[href="#/discover"], a[href="/discover"]');
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        const nextHash = resolveSeriesNewTarget();
        window.dispatchEvent(new CustomEvent("imberio:discover-reset"));
        if (window.location.hash !== nextHash) {
            window.location.hash = nextHash;
        }
    }

    function onPluginsChanged(e) {
        if (e?.detail?.pluginName === PLUGIN_ID && e.detail.loaded === false) {
            cleanup();
        }
    }

    function cleanup() {
        document.removeEventListener("click", onClickCapture, true);
        window.removeEventListener("hashchange", redirectIfBareDiscover);
        window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
        delete window.__imberioDiscoverSeriesNewCleanup;
        delete window.__discoverSeriesNewCleanup;
    }

    document.addEventListener("click", onClickCapture, true);
    window.addEventListener("hashchange", redirectIfBareDiscover);
    window.addEventListener("imberio:plugins-changed", onPluginsChanged);
    window.__imberioDiscoverSeriesNewCleanup = cleanup;
    window.__discoverSeriesNewCleanup = cleanup;

    redirectIfBareDiscover();
})();

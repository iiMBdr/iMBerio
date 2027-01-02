/**
 * @name Smart Stream Cleaner
 * @description Ranks Best Quality + Original Audio streams first, auto-locks Original Audio & Arabic subtitles, cleans messy stream lists with 8 modern presets (including Cinema Episode Art with live episode thumbnails), and includes an interactive 1:1 stage in Settings → UI.
 * @version 1.3.1
 * @author iiMBdr
 * @icon https://raw.githubusercontent.com/iiMBdr/iMBerio/beta/hub/icons/smart-stream-cleaner.png
 * @default false
 * @changelog Refined Cinema Episode Art preset: larger 16:9 episode thumbnail (130x74), stacked Audio-over-Subtitles flag column pinned to the far right, adaptive balanced middle layout, and sleek corner frosted-glass micro play badge.
 * @updateUrl https://raw.githubusercontent.com/iiMBdr/iMBerio/beta/hub/plugins/SmartStreamCleaner.plugin.js
 */

(() => {
  "use strict";

  const PREV_CLEANUP = window.__imberioSscCleanup;
  if (typeof PREV_CLEANUP === "function") {
    try { PREV_CLEANUP(); } catch {}
  }

  const PLUGIN_FILENAME = "SmartStreamCleaner.plugin.js";
  const STORAGE_KEY = "imberio_ssc_prefs_v3";
  const LANG_CACHE_KEY = "imberio_ssc_origlang_v2";
  const LANG_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const STYLE_ID = "imberio-ssc-stream-css";
  const ROUTE_STYLE_ID = "imberio-ssc-ui-route-css";
  const SETTINGS_HOST_ID = "imberio-ssc-settings-host";
  const FALLBACK_NAV_ATTR = "data-imberio-ssc-ui-nav";
  const SHARED_UI_ATTR = "data-imberio-ui-shared";
  const CATEGORY_KEY = "ui";
  const VEIL_ID = "imberio-ssc-autoplay-veil";

  const PRESET_OPTIONS = [
    { id: "1", label: "Cinema Minimal" },
    { id: "8", label: "Cinema Episode Art" },
    { id: "5", label: "Liquid Glass Bento" },
    { id: "6", label: "Neon Edge Pro" },
    { id: "7", label: "Apple TV+ Pill" },
    { id: "2", label: "Compact Pro" },
    { id: "3", label: "Spec Block" },
    { id: "4", label: "Obsidian Stealth" },
  ];

  const SORT_OPTIONS = [
    { id: "best-orig", label: "Best Quality + Original Audio" },
    { id: "size-desc", label: "Largest → Smallest" },
    { id: "size-asc", label: "Smallest → Largest" },
    { id: "quality", label: "Quality → Size" },
  ];

  const DEFAULT_PREFS = {
    preset: "1",
    sort: "best-orig",
    hideLowRes: false,
    hideDubOnly: false,
    autoOriginalAudio: true,
    autoArabicSub: true,
    autoPlayBest: false,
    hiddenFields: {
      res: false,
      size: false,
      rd: false,
      codec: false,
      lang: false,
      tracker: true,
      seeds: true,
    },
  };

  const FIELD_LABELS = {
    res: "Resolution Badge",
    size: "File Size",
    rd: "RD+ Cached Badge",
    codec: "Source & Format",
    lang: "Language",
    tracker: "Tracker Name",
    seeds: "Seeders Count",
  };

  function cloneDefaults() {
    return {
      ...DEFAULT_PREFS,
      hiddenFields: { ...DEFAULT_PREFS.hiddenFields },
    };
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefaults();
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_PREFS,
        ...parsed,
        hiddenFields: { ...DEFAULT_PREFS.hiddenFields, ...(parsed.hiddenFields || {}) },
      };
    } catch {
      return cloneDefaults();
    }
  }

  function savePrefs(p) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch {}
  }

  function decodeURIComponentSafe(v) {
    try { return decodeURIComponent(String(v || "")); } catch { return String(v || ""); }
  }

  let prefs = loadPrefs();
  let openMenu = null; // "preset" | "sort" | null
  let currentOrigLang = { code: "EN", iso1: "en", iso3: "eng", iso3Alt: [], cc: "us", label: "English", key: "", verified: false };
  let currentEpisodeThumb = { videoKey: "", url: "" };
  const episodeThumbCache = new Map();

  async function resolveEpisodeThumbnail(route) {
    if (destroyed || !route || !route.key) return;
    const vk = route.videoKey || route.key;
    if (currentEpisodeThumb.videoKey === vk && currentEpisodeThumb.url) return;

    if (episodeThumbCache.has(vk)) {
      currentEpisodeThumb = { videoKey: vk, url: episodeThumbCache.get(vk) };
      processAllStreamLists(true);
      return;
    }

    const fallbackUrl = route.imdb
      ? `https://images.metahub.space/background/medium/${encodeURIComponent(route.imdb)}/img`
      : "";
    currentEpisodeThumb = { videoKey: vk, url: fallbackUrl };

    try {
      const core = getCore();
      let meta = null;
      if (core) {
        const md = await core.getState("meta_details").catch(() => null);
        const candidate = md?.metaItem?.content?.type === "Ready" ? md.metaItem.content.content : null;
        if (metaMatchesRoute(candidate, route)) meta = candidate;
      }
      if (!meta && route.imdb) {
        const metaType = route.type === "anime" ? "series" : route.type;
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 4500);
        try {
          const r = await fetch(`https://v3-cinemeta.strem.io/meta/${encodeURIComponent(metaType)}/${encodeURIComponent(route.imdb)}.json`, { signal: ctrl.signal });
          if (r.ok) {
            const d = await r.json();
            if (d?.meta) meta = d.meta;
          }
        } finally {
          clearTimeout(tid);
        }
      }
      if (destroyed) return;
      let resolved = "";
      if (meta && route.videoId && Array.isArray(meta.videos)) {
        const vid = meta.videos.find((v) => v && String(v.id || "") === String(route.videoId));
        if (vid && vid.thumbnail) resolved = String(vid.thumbnail);
      }
      if (!resolved && meta) {
        resolved = String(meta.background || meta.poster || "");
      }
      if (!resolved) resolved = fallbackUrl;
      if (resolved) {
        episodeThumbCache.set(vk, resolved);
        const liveRoute = parseDetailRoute();
        const liveVk = liveRoute ? (liveRoute.videoKey || liveRoute.key) : "";
        if (liveVk === vk) {
          currentEpisodeThumb = { videoKey: vk, url: resolved };
          processAllStreamLists(true);
        }
      }
    } catch {}
  }
  let currentAddonArSub = { videoKey: "", status: "unknown" }; // "unknown" | "yes" | "no"
  const addonSubCache = new Map(); // videoKey -> { hasAr: boolean, ts: number }
  const inFlightSubChecks = new Set(); // videoKey currently fetching
  let lastAppliedLangSig = "";
  let lastHash = String(location.hash || "");
  let autoPlayArmed = false;
  let autoPlayArmedAt = 0;
  let autoPlayFirstStreamAt = 0;
  let autoPlayFailsafeTimer = 0;
  let autoPlaySettleTimer = 0;
  let autoPlayCandidateAnchor = null;
  let origLangRetryTimer = 0;
  let playerSyncPendingHash = "";
  let destroyed = false;

  // ── Auto-Play Best Veil & Smart Settle ────────────────────────────────────
  function showAutoPlayVeil(epTitle) {
    document.documentElement.setAttribute("data-ssc-autoplaying", "1");
    let veil = document.getElementById(VEIL_ID);
    if (!veil) {
      veil = document.createElement("div");
      veil.id = VEIL_ID;
      veil.innerHTML = `<div class="ssc-veil-spin"></div><div class="ssc-veil-txt">${esc(epTitle || "Starting best stream…")}</div><button type="button" class="ssc-veil-cancel" id="sscVeilCancelBtn">Cancel <kbd>ESC</kbd></button>`;
      veil.querySelector("#sscVeilCancelBtn")?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        disarmAutoPlay();
      });
      (document.body || document.documentElement).appendChild(veil);
    } else {
      const txt = veil.querySelector(".ssc-veil-txt");
      if (txt) txt.textContent = epTitle || "Starting best stream…";
    }
    clearTimeout(autoPlayFailsafeTimer);
    // Safety failsafe: 3.5s max so slow/broken addons never black out the UI
    autoPlayFailsafeTimer = setTimeout(() => {
      disarmAutoPlay();
    }, 3500);
  }

  function hideAutoPlayVeil() {
    document.documentElement.removeAttribute("data-ssc-autoplaying");
    const veil = document.getElementById(VEIL_ID);
    if (veil) veil.remove();
  }

  function disarmAutoPlay() {
    autoPlayArmed = false;
    autoPlayArmedAt = 0;
    autoPlayFirstStreamAt = 0;
    autoPlayCandidateAnchor = null;
    clearTimeout(autoPlayFailsafeTimer);
    clearTimeout(autoPlaySettleTimer);
    autoPlayFailsafeTimer = 0;
    autoPlaySettleTimer = 0;
    hideAutoPlayVeil();
  }

  function executeAutoPlayClick(anchor) {
    if (destroyed || !prefs.autoPlayBest || !autoPlayArmed) return;
    if (document.documentElement.classList.contains("imberio-route-modal-active")) {
      disarmAutoPlay();
      return;
    }
    if (!/^#\/(detail|metadetails)\//i.test(location.hash || "")) {
      disarmAutoPlay();
      return;
    }
    const target = (anchor && anchor.isConnected) ? anchor : autoPlayCandidateAnchor;
    if (!target || !target.isConnected) {
      disarmAutoPlay();
      return;
    }
    autoPlayArmed = false;
    autoPlayArmedAt = 0;
    autoPlayFirstStreamAt = 0;
    autoPlayCandidateAnchor = null;
    clearTimeout(autoPlaySettleTimer);
    autoPlaySettleTimer = 0;
    target.click();
    // Keep veil briefly until #/player/ takes over so stream list does not flash
    clearTimeout(autoPlayFailsafeTimer);
    autoPlayFailsafeTimer = setTimeout(() => {
      hideAutoPlayVeil();
    }, 1200);
  }

  function scheduleAutoPlaySettle(bestAnchor, onlyLastUsedSoFar) {
    if (destroyed || !prefs.autoPlayBest || !autoPlayArmed || !bestAnchor || !bestAnchor.isConnected) return;
    if (document.documentElement.classList.contains("imberio-route-modal-active")) {
      disarmAutoPlay();
      return;
    }
    if (Date.now() - autoPlayArmedAt > 4000) {
      disarmAutoPlay();
      return;
    }
    if (!/^#\/(detail|metadetails)\//i.test(location.hash || "")) {
      disarmAutoPlay();
      return;
    }

    autoPlayCandidateAnchor = bestAnchor;
    const now = Date.now();
    if (!autoPlayFirstStreamAt) autoPlayFirstStreamAt = now;

    // Wait a tiny settle window so main addon batch finishes instead of firing on a random slow-group first item
    const elapsedSinceFirst = now - autoPlayFirstStreamAt;
    const targetDelay = onlyLastUsedSoFar ? 300 : 150;
    const maxTotalWait = onlyLastUsedSoFar ? 650 : 380;
    const remaining = Math.max(0, Math.min(targetDelay, maxTotalWait - elapsedSinceFirst));

    clearTimeout(autoPlaySettleTimer);
    autoPlaySettleTimer = setTimeout(() => {
      autoPlaySettleTimer = 0;
      if (!autoPlayArmed || destroyed) return;
      // Re-pick the freshest global best from the active visible panel right before clicking
      const freshBest = pickFreshAutoPlayCandidate();
      executeAutoPlayClick(freshBest || autoPlayCandidateAnchor);
    }, remaining);
  }

  function panelFinishedWithZeroStreams(panel) {
    if (!panel || !autoPlayArmed) return false;
    // Give Stremio a short moment after clicking an episode to switch panel content
    if (Date.now() - autoPlayArmedAt < 450) return false;
    if (findStreamLinks(panel).length > 0) return false;
    // Still showing episode list (videos-) and no streams container yet -> wait
    const hasStreamsArea = Boolean(panel.querySelector('[class*="streams-"], [class*="stream-groups-"], [class*="empty-"], [class*="message-"]'));
    if (!hasStreamsArea) return false;
    // If any loader/spinner/placeholder is still active, keep waiting
    if (panel.querySelector('[class*="loading-"], [class*="loader-"], [class*="spinner-"], [class*="placeholder-"], [class*="skeleton-"]')) {
      return false;
    }
    const txt = (panel.textContent || "").trim();
    if (/\b(no streams|no addons|not found|failed to load|nothing found|empty)\b/i.test(txt)) {
      return true;
    }
    return false;
  }

  // ── Stremio Core + Original Language Detector ─────────────────────────────
  function getCore() {
    if (window.services?.core?.transport && typeof window.services.core.transport.getState === "function") {
      return window.services.core.transport;
    }
    if (window.core && typeof window.core.getState === "function") return window.core;
    if (window.services?.core && typeof window.services.core.getState === "function") return window.services.core;
    if (window.__permanentCore && typeof window.__permanentCore.getState === "function") return window.__permanentCore;
    return null;
  }

  function parseDetailRoute(hashInput) {
    const hash = String(hashInput != null ? hashInput : (location.hash || ""));
    const m = hash.match(/^#\/(?:detail|metadetails)\/(series|movie|anime)\/([^/?#]+)(?:\/([^/?#]+))?/i);
    if (!m) return null;
    const type = m[1].toLowerCase();
    const id = decodeURIComponentSafe(m[2]);
    const videoId = m[3] ? decodeURIComponentSafe(m[3]) : "";
    const imdb = /^tt\d+$/i.test(id) ? id : "";
    const effectiveVideoId = type === "movie" ? (imdb || id) : (videoId || "");
    return {
      type,
      id,
      imdb,
      videoId: effectiveVideoId,
      key: `${type}:${id}`,
      videoKey: effectiveVideoId ? `${type}:${effectiveVideoId}` : "",
    };
  }

  function normalizeMetaId(id) {
    return String(id || "").trim().toLowerCase().replace(/^imdb:/, "");
  }

  function metaMatchesRoute(meta, route) {
    if (!meta || !route) return false;
    const rId = normalizeMetaId(route.id);
    const mId = normalizeMetaId(meta.id);
    const mImdb = normalizeMetaId(meta.imdb_id);
    if (mId && rId && mId === rId) return true;
    if (mImdb && rId && mImdb === rId) return true;
    if (route.imdb) {
      const rImdb = normalizeMetaId(route.imdb);
      if (mId === rImdb || mImdb === rImdb) return true;
    }
    return false;
  }

  // Separated cc (flagcdn 2-letter country), iso1 (BCP-47 / ISO-639-1), and iso3 (ISO-639-2)
  const LANG_DEFS = [
    {
      code: "EN", iso1: "en", iso3: "eng", iso3Alt: [], cc: "us", label: "English", isEnglish: true,
      langRe: /\b(english|eng)\b/i,
      countryRe: /\b(united states|u\.s\.a?\.?|usa|canada|australia|ireland|new zealand)\b/i,
    },
    {
      code: "EN", iso1: "en", iso3: "eng", iso3Alt: [], cc: "gb", label: "English (UK)", isEnglish: true,
      langRe: /\b(british\s+english)\b/i,
      countryRe: /\b(united kingdom|u\.k\.|uk|great britain|britain|england|scotland|wales)\b/i,
    },
    {
      code: "JP", iso1: "ja", iso3: "jpn", iso3Alt: [], cc: "jp", label: "Japanese",
      langRe: /\b(japanese|jpn|nihongo)\b/i,
      countryRe: /\b(japan)\b/i,
    },
    {
      code: "KR", iso1: "ko", iso3: "kor", iso3Alt: [], cc: "kr", label: "Korean",
      langRe: /\b(korean|kor)\b/i,
      countryRe: /\b(south korea|republic of korea|korea)\b/i,
    },
    {
      code: "ZH", iso1: "zh", iso3: "zho", iso3Alt: ["chi", "cmn", "yue"], cc: "cn", label: "Chinese",
      langRe: /\b(chinese|mandarin|cantonese|zho|chi)\b/i,
      countryRe: /\b(china|taiwan|hong kong)\b/i,
    },
    {
      code: "ES", iso1: "es", iso3: "spa", iso3Alt: [], cc: "es", label: "Spanish",
      langRe: /\b(spanish|castilian|castellano|español|spa)\b/i,
      countryRe: /\b(spain|mexico|colombia|argentina|chile|peru|venezuela|uruguay|cuba|dominican republic)\b/i,
    },
    {
      code: "AR", iso1: "ar", iso3: "ara", iso3Alt: ["arb"], cc: "sa", label: "Arabic",
      langRe: /\b(arabic|ara|arb)\b/i,
      countryRe: /\b(saudi arabia|saudi|egypt|united arab emirates|uae|lebanon|syria|kuwait|jordan|morocco|qatar|bahrain|oman|iraq|tunisia|algeria|palestine)\b/i,
    },
    {
      code: "FR", iso1: "fr", iso3: "fre", iso3Alt: ["fra"], cc: "fr", label: "French",
      langRe: /\b(french|français|fre|fra)\b/i,
      countryRe: /\b(france|belgium|luxembourg)\b/i,
    },
    {
      code: "DE", iso1: "de", iso3: "ger", iso3Alt: ["deu"], cc: "de", label: "German",
      langRe: /\b(german|deutsch|ger|deu)\b/i,
      countryRe: /\b(germany|west germany|austria)\b/i,
    },
    {
      code: "IT", iso1: "it", iso3: "ita", iso3Alt: [], cc: "it", label: "Italian",
      langRe: /\b(italian|italiano|ita)\b/i,
      countryRe: /\b(italy)\b/i,
    },
    {
      code: "TR", iso1: "tr", iso3: "tur", iso3Alt: [], cc: "tr", label: "Turkish",
      langRe: /\b(turkish|türkçe|tur)\b/i,
      countryRe: /\b(turkey|türkiye)\b/i,
    },
    {
      code: "HI", iso1: "hi", iso3: "hin", iso3Alt: [], cc: "in", label: "Hindi",
      langRe: /\b(hindi|tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|hin)\b/i,
      countryRe: /\b(india)\b/i,
    },
    {
      code: "RU", iso1: "ru", iso3: "rus", iso3Alt: [], cc: "ru", label: "Russian",
      langRe: /\b(russian|rus)\b/i,
      countryRe: /\b(russia|soviet union|ussr)\b/i,
    },
    {
      code: "PT", iso1: "pt", iso3: "por", iso3Alt: [], cc: "pt", label: "Portuguese",
      langRe: /\b(portuguese|português|por)\b/i,
      countryRe: /\b(brazil|portugal)\b/i,
    },
    {
      code: "SV", iso1: "sv", iso3: "swe", iso3Alt: [], cc: "se", label: "Swedish",
      langRe: /\b(swedish|svenska|swe)\b/i,
      countryRe: /\b(sweden)\b/i,
    },
    {
      code: "DA", iso1: "da", iso3: "dan", iso3Alt: [], cc: "dk", label: "Danish",
      langRe: /\b(danish|dan)\b/i,
      countryRe: /\b(denmark)\b/i,
    },
    {
      code: "NO", iso1: "no", iso3: "nor", iso3Alt: ["nob", "nno"], cc: "no", label: "Norwegian",
      langRe: /\b(norwegian|nor)\b/i,
      countryRe: /\b(norway)\b/i,
    },
    {
      code: "PL", iso1: "pl", iso3: "pol", iso3Alt: [], cc: "pl", label: "Polish",
      langRe: /\b(polish|pol)\b/i,
      countryRe: /\b(poland)\b/i,
    },
    {
      code: "NL", iso1: "nl", iso3: "dut", iso3Alt: ["nld"], cc: "nl", label: "Dutch",
      langRe: /\b(dutch|flemish|dut|nld)\b/i,
      countryRe: /\b(netherlands)\b/i,
    },
    {
      code: "TH", iso1: "th", iso3: "tha", iso3Alt: [], cc: "th", label: "Thai",
      langRe: /\b(thai|tha)\b/i,
      countryRe: /\b(thailand)\b/i,
    },
    {
      code: "ID", iso1: "id", iso3: "ind", iso3Alt: [], cc: "id", label: "Indonesian",
      langRe: /\b(indonesian|ind)\b/i,
      countryRe: /\b(indonesia)\b/i,
    },
    {
      code: "UK", iso1: "uk", iso3: "ukr", iso3Alt: [], cc: "ua", label: "Ukrainian",
      langRe: /\b(ukrainian|ukr)\b/i,
      countryRe: /\b(ukraine)\b/i,
    },
  ];

  function toLangResult(def) {
    return {
      code: def.code,
      iso1: def.iso1,
      iso3: def.iso3,
      iso3Alt: Array.isArray(def.iso3Alt) ? [...def.iso3Alt] : [],
      cc: def.cc,
      label: def.label,
    };
  }

  function splitMetaList(val) {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : [val];
    const out = [];
    for (const item of arr) {
      String(item || "")
        .split(/[,;/|]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => out.push(s));
    }
    return out;
  }

  function matchLangDefByName(token) {
    for (const def of LANG_DEFS) {
      if (def.langRe && def.langRe.test(token)) return def;
    }
    return null;
  }

  function matchLangDefByCountry(token) {
    for (const def of LANG_DEFS) {
      if (def.countryRe && def.countryRe.test(token)) return def;
    }
    return null;
  }

  function inferLanguageFromMeta(meta, route = null) {
    const langTokens = splitMetaList(meta?.language);
    const countryTokens = splitMetaList(meta?.country);
    const genres = splitMetaList(meta?.genres);
    const isAnime =
      genres.some((g) => /\banime\b/i.test(g)) ||
      (route && (route.type === "anime" || /^(?:kitsu|mal|anilist):/i.test(route.id || "")));

    const matchedLangs = langTokens.map(matchLangDefByName).filter(Boolean);
    const matchedCountries = countryTokens.map(matchLangDefByCountry).filter(Boolean);

    // 1. Primary spoken language first (e.g. Squid Game "Korean, English", Shogun "Japanese, English", Money Heist "Spanish, English", Dark "German")
    if (matchedLangs.length > 0 && !matchedLangs[0].isEnglish) {
      return toLangResult(matchedLangs[0]);
    }

    // 2. Non-English co-production country BEFORE falling back to English
    //    - If meta.language is absent (common in Cinemeta: "United States, South Korea"), pick the non-English country.
    //    - If meta.language IS present (e.g. Narcos: "English, Spanish" + "United States, Colombia"), pick the non-English country whose language is actually spoken in the show!
    const nonEngCountries = matchedCountries.filter((d) => !d.isEnglish);
    if (nonEngCountries.length > 0) {
      if (matchedLangs.length === 0) {
        return toLangResult(nonEngCountries[0]);
      }
      const spokenNonEng = nonEngCountries.find((cDef) => matchedLangs.some((lDef) => lDef.code === cDef.code));
      if (spokenNonEng) {
        return toLangResult(spokenNonEng);
      }
    }

    // 3. Anime genre / anime route defaults to Japanese before falling back to English
    if (isAnime) {
      const jp = LANG_DEFS.find((d) => d.code === "JP");
      if (jp) return toLangResult(jp);
    }

    // 4. If primary spoken language was absent or unknown, check any non-English spoken language if no English country matched
    const engCountries = matchedCountries.filter((d) => d.isEnglish);
    if (engCountries.length > 0) {
      return toLangResult(engCountries[0]);
    }
    if (matchedLangs.length > 0) {
      return toLangResult(matchedLangs[0]);
    }

    return toLangResult(LANG_DEFS[0]);
  }

  function loadLangCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(LANG_CACHE_KEY) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch {
      return {};
    }
  }

  function getCachedLang(key) {
    const m = loadLangCache();
    const entry = m[key];
    if (!entry || typeof entry !== "object") return null;
    if (!entry.ts || !entry.iso1 || !entry.iso3 || !entry.cc) return null;
    if (Date.now() - Number(entry.ts) > LANG_CACHE_TTL_MS) return null;
    return entry;
  }

  function saveLangCache(key, val) {
    if (!key || !val || !val.iso1 || !val.iso3) return;
    try {
      const m = loadLangCache();
      const now = Date.now();
      // Prune expired entries while saving
      const fresh = {};
      for (const [k, v] of Object.entries(m)) {
        if (v && v.ts && now - Number(v.ts) <= LANG_CACHE_TTL_MS) fresh[k] = v;
      }
      fresh[key] = {
        code: val.code,
        iso1: val.iso1,
        iso3: val.iso3,
        iso3Alt: Array.isArray(val.iso3Alt) ? val.iso3Alt : [],
        cc: val.cc,
        label: val.label,
        ts: now,
      };
      const entries = Object.entries(fresh).slice(-140);
      localStorage.setItem(LANG_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  }

  async function checkArabicSubtitlesFromAddons(route) {
    if (destroyed || !route || !route.videoId || !route.videoKey) return;
    const vk = route.videoKey;

    const cached = addonSubCache.get(vk);
    if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1000) {
      if (currentAddonArSub.videoKey === vk || parseDetailRoute()?.videoKey === vk) {
        currentAddonArSub = { videoKey: vk, status: cached.hasAr ? "yes" : "no" };
        processAllStreamLists(true);
      }
      return;
    }

    if (inFlightSubChecks.has(vk)) return;
    inFlightSubChecks.add(vk);
    currentAddonArSub = { videoKey: vk, status: "unknown" };

    try {
      const urls = [];
      try {
        const core = getCore();
        const ctx = core ? await core.getState("ctx").catch(() => null) : null;
        const addons = ctx?.profile?.addons;
        if (Array.isArray(addons)) {
          for (const a of addons) {
            const tUrl = String(a?.transportUrl || "");
            if (!/^https?:\/\//i.test(tUrl)) continue;
            const res = a?.manifest?.resources;
            const supportsSubs = Array.isArray(res) && res.some((r) => r === "subtitles" || (r && r.name === "subtitles"));
            if (!supportsSubs) continue;
            const base = tUrl.replace(/\/manifest\.json(?:\?.*)?$/i, "");
            if (base && !urls.includes(base)) urls.push(base);
          }
        }
      } catch {}

      if (!urls.some((u) => /opensubtitles-v3\.strem\.io/i.test(u))) {
        urls.push("https://opensubtitles-v3.strem.io");
      }

      const isArabicSub = (s) => {
        const lang = String(s?.lang || s?.language || s?.id || "").toLowerCase();
        return /^(ara|ar|arb|arabic)\b/.test(lang) || /\b(arabic|ara|arb)\b|عرب/i.test(lang);
      };

      const subType = route.type === "anime" ? "series" : route.type;
      let resolvedYes = false;
      let anySuccess = false;

      const tasks = urls.slice(0, 6).map(async (base) => {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 4500);
        try {
          const epUrl = `${base}/subtitles/${encodeURIComponent(subType)}/${encodeURIComponent(route.videoId)}.json`;
          const r = await fetch(epUrl, { signal: ctrl.signal });
          if (!r.ok) return false;
          anySuccess = true;
          const data = await r.json();
          const subs = Array.isArray(data?.subtitles) ? data.subtitles : [];
          if (subs.some(isArabicSub)) {
            if (!resolvedYes) {
              resolvedYes = true;
              addonSubCache.set(vk, { hasAr: true, ts: Date.now() });
              if (!destroyed && parseDetailRoute()?.videoKey === vk) {
                currentAddonArSub = { videoKey: vk, status: "yes" };
                processAllStreamLists(true);
              }
            }
            return true;
          }
          return false;
        } catch {
          return false;
        } finally {
          clearTimeout(tid);
        }
      });

      await Promise.all(tasks);
      if (!resolvedYes) {
        // Only cache negative result if at least one addon responded cleanly
        if (anySuccess) {
          addonSubCache.set(vk, { hasAr: false, ts: Date.now() });
        }
        if (!destroyed && parseDetailRoute()?.videoKey === vk) {
          currentAddonArSub = { videoKey: vk, status: "no" };
          processAllStreamLists(true);
        }
      }
    } finally {
      inFlightSubChecks.delete(vk);
    }
  }

  async function resolveAndSyncOrigLang(route, preloadedMeta = null, shouldApplyStremioPrefs = true) {
    if (destroyed || !route || !route.key) return;
    if (currentOrigLang.key === route.key && currentOrigLang.verified) return;

    const cached = getCachedLang(route.key);
    if (cached) {
      currentOrigLang = { ...cached, key: route.key, verified: true };
      if (shouldApplyStremioPrefs) {
        await applyStremioAudioAndArabicSubPrefs(cached.iso3);
      }
      processAllStreamLists(true);
      return;
    }

    let meta = metaMatchesRoute(preloadedMeta, route) ? preloadedMeta : null;
    if (!meta) {
      const core = getCore();
      const md = core ? await core.getState("meta_details").catch(() => null) : null;
      const candidate = md?.metaItem?.content?.type === "Ready" ? md.metaItem.content.content : null;
      if (metaMatchesRoute(candidate, route)) {
        meta = candidate;
      }
    }

    const hasLangSignal = (m) => Boolean(m && (m.language || m.country || (Array.isArray(m.genres) && m.genres.length)));
    if ((!meta || !hasLangSignal(meta)) && route.imdb) {
      const metaType = route.type === "anime" ? "series" : route.type;
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5000);
        try {
          const r = await fetch(`https://v3-cinemeta.strem.io/meta/${encodeURIComponent(metaType)}/${encodeURIComponent(route.imdb)}.json`, { signal: ctrl.signal });
          if (r.ok) {
            const d = await r.json();
            if (d && d.meta && metaMatchesRoute(d.meta, route)) {
              meta = d.meta;
            }
          }
        } finally {
          clearTimeout(tid);
        }
      } catch {}
    }

    if (destroyed) return;
    // Verify we are still on the same detail/player route before mutating currentOrigLang
    const liveDetail = parseDetailRoute();
    const isPlayer = /^#\/player(\/|$)/i.test(location.hash || "");
    if (!isPlayer && (!liveDetail || liveDetail.key !== route.key)) return;

    const isAnimeId = route.type === "anime" || /^(?:kitsu|mal|anilist):/i.test(route.id || "");
    const verified = Boolean((meta && hasLangSignal(meta)) || (meta && metaMatchesRoute(meta, route)) || isAnimeId);
    const detected = inferLanguageFromMeta(meta || {}, route);

    currentOrigLang = { ...detected, key: route.key, verified };
    if (verified) {
      // NEVER cache transient fetch-error fallback! Only cache verified metadata matches.
      saveLangCache(route.key, detected);
      if (shouldApplyStremioPrefs) {
        await applyStremioAudioAndArabicSubPrefs(detected.iso3);
      }
    } else {
      // Retry shortly once Stremio finishes loading meta_details
      clearTimeout(origLangRetryTimer);
      origLangRetryTimer = setTimeout(() => {
        if (!destroyed) void syncOriginalLanguageAndStremioPrefs();
      }, 900);
    }

    processAllStreamLists(true);
  }

  async function syncOriginalLanguageAndStremioPrefs() {
    if (destroyed) return;
    const route = parseDetailRoute();
    if (!route) {
      if (currentAddonArSub.videoKey) {
        currentAddonArSub = { videoKey: "", status: "unknown" };
      }
      return;
    }

    // Immediately reset stale subtitle status on show/episode change
    if (currentAddonArSub.videoKey !== route.videoKey) {
      currentAddonArSub = { videoKey: route.videoKey, status: "unknown" };
    }
    if (route.videoId && route.videoKey) {
      void checkArabicSubtitlesFromAddons(route);
    }
    void resolveEpisodeThumbnail(route);

    // If navigating to a different title, immediately clear old show's language so stale flags never leak
    if (currentOrigLang.key !== route.key) {
      const cached = getCachedLang(route.key);
      if (cached) {
        currentOrigLang = { ...cached, key: route.key, verified: true };
        void applyStremioAudioAndArabicSubPrefs(cached.iso3);
        processAllStreamLists(true);
        return;
      }
      const isAnimeId = route.type === "anime" || /^(?:kitsu|mal|anilist):/i.test(route.id || "");
      const fallbackDef = isAnimeId ? (LANG_DEFS.find((d) => d.code === "JP") || LANG_DEFS[0]) : LANG_DEFS[0];
      currentOrigLang = { ...toLangResult(fallbackDef), key: route.key, verified: false };
    }

    await resolveAndSyncOrigLang(route, null, true);
  }

  async function syncPlayerOriginalLanguage() {
    if (destroyed || !/^#\/player(\/|$)/i.test(location.hash || "")) return;
    const hashNow = String(location.hash || "");
    if (playerSyncPendingHash === hashNow) return;
    playerSyncPendingHash = hashNow;

    try {
      const core = getCore();
      let type = "";
      let id = "";
      let meta = null;

      try {
        const pState = core ? await core.getState("player").catch(() => null) : null;
        const reqPath = pState?.selected?.metaRequest?.path || pState?.metaItem?.request?.path;
        if (reqPath?.type) type = String(reqPath.type).toLowerCase();
        if (reqPath?.id) id = String(reqPath.id);
        const readyMeta = pState?.metaItem?.content?.type === "Ready" ? pState.metaItem.content.content : null;
        if (readyMeta) {
          meta = readyMeta;
          if (!id && readyMeta.id) id = String(readyMeta.id);
          if (!type && readyMeta.type) type = String(readyMeta.type).toLowerCase();
        }
      } catch {}

      // Fallback: parse #/player/<stream>/<addon>/<metaTransport>/<type>/<id>/<videoId>
      if (!id) {
        const segs = hashNow.replace(/^#\/player\/?/i, "").split("?")[0].split("/");
        for (let i = 0; i < segs.length - 1; i++) {
          const s = decodeURIComponentSafe(segs[i]).toLowerCase();
          if (s === "series" || s === "movie" || s === "anime") {
            type = s;
            id = decodeURIComponentSafe(segs[i + 1]);
            break;
          }
        }
      }

      if (!id) return;
      const effectiveType = type || "movie";
      const imdb = /^tt\d+$/i.test(id) ? id : "";
      const route = { type: effectiveType, id, imdb, videoId: "", key: `${effectiveType}:${id}`, videoKey: "" };
      await resolveAndSyncOrigLang(route, meta, true);
    } finally {
      if (playerSyncPendingHash === hashNow) playerSyncPendingHash = "";
    }
  }

  async function applyStremioAudioAndArabicSubPrefs(origIso3, opts = {}) {
    const allowAudio = opts.audio !== undefined ? Boolean(opts.audio) : Boolean(prefs.autoOriginalAudio && origIso3);
    const allowSub = opts.sub !== undefined ? Boolean(opts.sub) : Boolean(prefs.autoArabicSub);
    if (!allowAudio && !allowSub) return;

    const sig = `${allowAudio ? origIso3 : ""}|${allowSub ? "ara" : ""}`;
    if (!opts.force && sig === lastAppliedLangSig) return;

    const core = getCore();
    if (!core || typeof core.getState !== "function" || typeof core.dispatch !== "function") return;

    try {
      const ctx = await core.getState("ctx").catch(() => null);
      const settings = ctx?.profile?.settings;
      if (!settings || typeof settings !== "object") return;

      const patch = {};
      if (allowAudio && origIso3 && settings.audioLanguage !== origIso3) {
        patch.audioLanguage = origIso3;
      }
      if (allowSub && settings.subtitlesLanguage !== "ara") {
        patch.subtitlesLanguage = "ara";
      }

      if (Object.keys(patch).length > 0) {
        core.dispatch({
          action: "Ctx",
          args: {
            action: "UpdateSettings",
            args: { ...settings, ...patch },
          },
        });
      }
      lastAppliedLangSig = sig;
    } catch {}
  }

  // ── Player Track Enforcement (Apply Once Per Video, Respect User Changes) ─
  const playerTrackState = {
    videoKey: "",
    audioApplied: false,
    audioAttempts: 0,
    subApplied: false,
    subAttempts: 0,
    userTouchedAudio: false,
    userTouchedSub: false,
    internalChange: false,
    boundVideo: null,
    onAudioChange: null,
    onTextChange: null,
  };

  function detachPlayerTrackListeners() {
    const v = playerTrackState.boundVideo;
    if (v) {
      try {
        if (v.audioTracks && playerTrackState.onAudioChange && typeof v.audioTracks.removeEventListener === "function") {
          v.audioTracks.removeEventListener("change", playerTrackState.onAudioChange);
        }
      } catch {}
      try {
        if (v.textTracks && playerTrackState.onTextChange && typeof v.textTracks.removeEventListener === "function") {
          v.textTracks.removeEventListener("change", playerTrackState.onTextChange);
        }
      } catch {}
    }
    playerTrackState.boundVideo = null;
    playerTrackState.onAudioChange = null;
    playerTrackState.onTextChange = null;
  }

  function bindPlayerTrackListeners(video) {
    if (playerTrackState.boundVideo === video) return;
    detachPlayerTrackListeners();
    playerTrackState.boundVideo = video;
    playerTrackState.onAudioChange = () => {
      if (!playerTrackState.internalChange) {
        playerTrackState.userTouchedAudio = true;
      }
    };
    playerTrackState.onTextChange = () => {
      if (!playerTrackState.internalChange) {
        playerTrackState.userTouchedSub = true;
      }
    };
    try {
      if (video.audioTracks && typeof video.audioTracks.addEventListener === "function") {
        video.audioTracks.addEventListener("change", playerTrackState.onAudioChange);
      }
    } catch {}
    try {
      if (video.textTracks && typeof video.textTracks.addEventListener === "function") {
        video.textTracks.addEventListener("change", playerTrackState.onTextChange);
      }
    } catch {}
  }

  function trackMatchesLang(track, lang) {
    const l = String(track?.language || "").toLowerCase().trim();
    const lb = String(track?.label || "").toLowerCase().trim();
    const targets = [lang.iso1, lang.iso3, ...(Array.isArray(lang.iso3Alt) ? lang.iso3Alt : [])]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase());
    for (const code of targets) {
      if (l === code || l.startsWith(`${code}-`) || l.startsWith(`${code}_`)) return true;
    }
    const baseLabel = String(lang.label || "").toLowerCase().split(/[(\s]/)[0];
    if (baseLabel && baseLabel.length >= 4 && lb.includes(baseLabel)) return true;
    return false;
  }

  function enforcePlayerTracks() {
    if (destroyed || !/^#\/player(\/|$)/i.test(location.hash || "")) {
      if (playerTrackState.videoKey) {
        detachPlayerTrackListeners();
        playerTrackState.videoKey = "";
      }
      return;
    }

    const video = document.querySelector("video");
    if (!video) return;

    const videoKey = `${location.hash || ""}|${video.currentSrc || video.src || ""}`;
    if (playerTrackState.videoKey !== videoKey) {
      playerTrackState.videoKey = videoKey;
      playerTrackState.audioApplied = false;
      playerTrackState.audioAttempts = 0;
      playerTrackState.subApplied = false;
      playerTrackState.subAttempts = 0;
      playerTrackState.userTouchedAudio = false;
      playerTrackState.userTouchedSub = false;
      bindPlayerTrackListeners(video);
      void syncPlayerOriginalLanguage();
    } else {
      bindPlayerTrackListeners(video);
    }

    // 1. HTML5 audioTracks: enforce cleanly ONCE per video (up to 3 retries while tracks populate), stop if user touched
    if (
      prefs.autoOriginalAudio &&
      !playerTrackState.audioApplied &&
      !playerTrackState.userTouchedAudio &&
      playerTrackState.audioAttempts < 3 &&
      !playerSyncPendingHash &&
      video.audioTracks &&
      video.audioTracks.length > 0
    ) {
      playerTrackState.audioAttempts += 1;
      const tracks = Array.from(video.audioTracks);
      if (tracks.length > 1) {
        const active = tracks.find((t) => t.enabled);
        if (active && trackMatchesLang(active, currentOrigLang)) {
          playerTrackState.audioApplied = true;
        } else {
          const match = tracks.find((t) => trackMatchesLang(t, currentOrigLang));
          if (match) {
            playerTrackState.internalChange = true;
            try {
              tracks.forEach((t) => { t.enabled = t === match; });
              playerTrackState.audioApplied = true;
            } finally {
              setTimeout(() => { playerTrackState.internalChange = false; }, 0);
            }
          }
        }
      }
    }

    // 2. HTML5 textTracks: enforce cleanly ONCE per video (up to 3 retries while tracks populate), stop if user touched
    if (
      prefs.autoArabicSub &&
      !playerTrackState.subApplied &&
      !playerTrackState.userTouchedSub &&
      playerTrackState.subAttempts < 3 &&
      video.textTracks &&
      video.textTracks.length > 0
    ) {
      playerTrackState.subAttempts += 1;
      const tracks = Array.from(video.textTracks);
      const isArTrack = (t) => /\b(ar|ara|arb|arabic)\b|عرب/i.test(`${t.language || ""} ${t.label || ""}`);
      const showing = tracks.find((t) => t.mode === "showing");
      if (showing && isArTrack(showing)) {
        playerTrackState.subApplied = true;
      } else {
        const arTrack = tracks.find(isArTrack);
        if (arTrack) {
          playerTrackState.internalChange = true;
          try {
            tracks.forEach((t) => { t.mode = t === arTrack ? "showing" : "disabled"; });
            playerTrackState.subApplied = true;
          } finally {
            setTimeout(() => { playerTrackState.internalChange = false; }, 0);
          }
        }
      }
    }
  }

  // ── Stream Metadata & Original-Audio Intelligence Parser ──────────────────
  // [emoji, langCode, flagcdn ISO-2 country code]
  const FLAG_TO_LANG = [
    ["🇺🇸", "EN", "us"], ["🇬🇧", "EN", "gb"], ["🇦🇺", "EN", "gb"], ["🇨🇦", "EN", "us"],
    ["🇸🇦", "AR", "sa"], ["🇦🇪", "AR", "sa"], ["🇪🇬", "AR", "sa"],
    ["🇯🇵", "JP", "jp"], ["🇰🇷", "KR", "kr"], ["🇷🇺", "RU", "ru"], ["🇺🇦", "UK", "ua"],
    ["🇫🇷", "FR", "fr"], ["🇪🇸", "ES", "es"], ["🇲🇽", "LAT", "mx"], ["🇩🇪", "DE", "de"],
    ["🇮🇹", "IT", "it"], ["🇨🇳", "ZH", "cn"], ["🇮🇳", "HI", "in"], ["🇧🇷", "PT", "br"],
    ["🇵🇹", "PT", "pt"], ["🇹🇷", "TR", "tr"], ["🇵🇱", "PL", "pl"], ["🇳🇱", "NL", "nl"],
    ["🇸🇪", "SV", "se"], ["🇬🇷", "EL", "gr"], ["🇨🇿", "CS", "cz"], ["🇭🇺", "HU", "hu"],
    ["🇧🇬", "BG", "bg"], ["🇭🇷", "HR", "hr"], ["🇩🇰", "DA", "dk"], ["🇳🇴", "NO", "no"],
    ["🇮🇩", "ID", "id"], ["🇲🇾", "MS", "my"], ["🇹🇭", "TH", "th"],
  ];

  const CODE_DEFAULT_CC = {
    EN: "us", AR: "sa", JP: "jp", KR: "kr", RU: "ru", UK: "ua",
    FR: "fr", ES: "es", LAT: "mx", DE: "de", IT: "it", ZH: "cn",
    HI: "in", PT: "pt", TR: "tr", PL: "pl", NL: "nl", SV: "se",
    EL: "gr", CS: "cz", HU: "hu", BG: "bg", HR: "hr", DA: "dk",
    NO: "no", ID: "id", MS: "my", TH: "th",
  };

  const DUB_KEYWORD_TO_CODE = [
    [/\b(lostfilm|newstudio|coldfilm|hdrezka|red\s*head\s*sound|kubik|rutor|rutracker|filmsclub|rus\s*dub|ru\s*dub)\b/i, "RU"],
    [/\b(truefrench|french\s*dub|vff|vfq)\b/i, "FR"],
    [/\b(latino|castellano|spanish\s*dub)\b/i, "ES"],
    [/\b(hindi\s*dub)\b/i, "HI"],
    [/\b(ita\s*dub|italian\s*dub)\b/i, "IT"],
    [/\b(ger\s*dub|german\s*dub)\b/i, "DE"],
    [/\b(dublado|portuguese\s*dub)\b/i, "PT"],
    [/\b(arabic\s*dub|ar\s*dub)\b|مدبلج/i, "AR"],
  ];

  const AUDIO_ICON_SVG = `<svg class="ssc-mini-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
  const SUB_ICON_SVG = `<svg class="ssc-mini-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/></svg>`;

  function renderAudioSubFlagsHTML(audioCC, subState) {
    const cc = audioCC || "us";
    const audioImg = `<img class="ssc-flag" src="https://flagcdn.com/24x18/${esc(cc)}.png" srcset="https://flagcdn.com/48x36/${esc(cc)}.png 2x" alt="${esc(cc.toUpperCase())}" referrerpolicy="no-referrer">`;
    let subVisual = "";
    let subTitle = "";
    if (subState === "yes" || subState === true) {
      subVisual = `<img class="ssc-flag" src="https://flagcdn.com/24x18/sa.png" srcset="https://flagcdn.com/48x36/sa.png 2x" alt="AR" referrerpolicy="no-referrer">`;
      subTitle = "Arabic subtitles available";
    } else if (subState === "checking") {
      subVisual = `<span class="ssc-flag-loading" title="Checking Arabic subtitles..."></span>`;
      subTitle = "Checking Arabic subtitles...";
    } else {
      subVisual = `<span class="ssc-flag-red" title="No Arabic subtitles found"></span>`;
      subTitle = "No Arabic subtitles found";
    }
    return `<span class="ssc-flags">
      <span class="ssc-flag-pair" title="Audio Language">${AUDIO_ICON_SVG}${audioImg}</span>
      <span class="ssc-flag-div"></span>
      <span class="ssc-flag-pair" title="${esc(subTitle)}">${SUB_ICON_SVG}${subVisual}</span>
    </span>`;
  }

  function renderAudioSubFlagsStackedHTML(audioCC, subState) {
    const cc = audioCC || "us";
    const audioImg = `<img class="ssc-flag" src="https://flagcdn.com/24x18/${esc(cc)}.png" srcset="https://flagcdn.com/48x36/${esc(cc)}.png 2x" alt="${esc(cc.toUpperCase())}" referrerpolicy="no-referrer">`;
    let subVisual = "";
    let subTitle = "";
    if (subState === "yes" || subState === true) {
      subVisual = `<img class="ssc-flag" src="https://flagcdn.com/24x18/sa.png" srcset="https://flagcdn.com/48x36/sa.png 2x" alt="AR" referrerpolicy="no-referrer">`;
      subTitle = "Arabic subtitles available";
    } else if (subState === "checking") {
      subVisual = `<span class="ssc-flag-loading" title="Checking Arabic subtitles..."></span>`;
      subTitle = "Checking Arabic subtitles...";
    } else {
      subVisual = `<span class="ssc-flag-red" title="No Arabic subtitles found"></span>`;
      subTitle = "No Arabic subtitles found";
    }
    return `<div class="ssc-p8-lang-stack">
      <span class="ssc-p8-lang-row" title="Audio Language">${AUDIO_ICON_SVG}${audioImg}</span>
      <span class="ssc-p8-lang-row" title="${esc(subTitle)}">${SUB_ICON_SVG}${subVisual}</span>
    </div>`;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseStreamText(rawText, isLastUsed, origLang = { code: "EN", cc: "us" }, addonArStatus = "unknown") {
    const origLangCode = (origLang && origLang.code) || "EN";
    const origLangCC = (origLang && origLang.cc) || CODE_DEFAULT_CC[origLangCode] || "us";
    const text = String(rawText || "").replace(/\r/g, "");
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

    // 1. File Size (prioritize 💾 emoji before generic match so movie titles like "100MB" never hijack size)
    let sizeMB = 0;
    let sizeStr = "";
    const sizeMatch =
      text.match(/💾[\s\u00A0]*(\d+(?:[.,]\d+)?)[\s\u00A0]*(TB|GiB|GB|MiB|MB)\b/i) ||
      text.match(/\b(\d+(?:[.,]\d+)?)[\s\u00A0]*(TB|GiB|GB|MiB|MB)\b/i);
    if (sizeMatch) {
      const val = parseFloat(sizeMatch[1].replace(",", "."));
      const unit = sizeMatch[2].toUpperCase();
      if (Number.isFinite(val) && val > 0) {
        if (unit === "TB") { sizeMB = val * 1048576; sizeStr = `${val} TB`; }
        else if (unit === "GB" || unit === "GIB") { sizeMB = val * 1024; sizeStr = `${val} GB`; }
        else { sizeMB = val; sizeStr = `${val} MB`; }
      }
    }

    // 2. Resolution & Quality Rank (unspecified HD = 720 so Hide < 720p only hides explicit low-res!)
    let res = "HD";
    let resRank = 720;
    let resCls = "ssc-res-default";
    if (/\b(2160p|4k|uhd)\b/i.test(text)) {
      res = "4K"; resRank = 2160; resCls = "ssc-res-4k";
    } else if (/\b1080p\b/i.test(text)) {
      res = "1080p"; resRank = 1080; resCls = "ssc-res-1080";
    } else if (/\b720p\b/i.test(text)) {
      res = "720p"; resRank = 720; resCls = "ssc-res-720";
    } else if (/\b(remux|bluray|blu-ray|bdrip|brrip)\b/i.test(text)) {
      res = /\bremux\b/i.test(text) ? "REMUX" : /\bbluray|blu-ray\b/i.test(text) ? "BluRay" : "BDRip";
      resRank = 760; resCls = "ssc-res-bd";
    } else if (/\b(web-dl|webdl|webrip)\b/i.test(text)) {
      res = /\bweb-dl|webdl\b/i.test(text) ? "WEB-DL" : "WEBRip";
      resRank = 730; resCls = "ssc-res-web";
    } else if (/\b(480p|576p|540p|dvdrip|sdrip|sd)\b/i.test(text)) {
      res = /\b480p\b/i.test(text) ? "480p" : "SD";
      resRank = 480; resCls = "ssc-res-low";
    } else if (/\b360p\b/i.test(text)) {
      res = "360p"; resRank = 360; resCls = "ssc-res-low";
    } else if (/\b(hdcam|camrip|cam|ts|telesync|hdts)\b/i.test(text)) {
      res = "CAM"; resRank = 200; resCls = "ssc-res-low";
    }

    // 3. Debrid Cached Tag (non-word-safe boundaries so RD+, AD+, PM+, TB+, DL+, OC+, ED+, PK+, ⚡ always match!)
    let rdTag = "";
    const rdBracketMatch = text.match(/\[(RD|AD|PM|TB|DL|OC|ED|PK)\+\]/i);
    if (rdBracketMatch) {
      rdTag = rdBracketMatch[1].toUpperCase() + "+";
    } else {
      const rdBoundaryMatch = text.match(/(?:^|[\s\[(\|•·\-⚡])(RD\+|AD\+|PM\+|TB\+|DL\+|OC\+|ED\+|PK\+)(?=$|[\s\])\|•·\-⚡])/i);
      if (rdBoundaryMatch) {
        rdTag = rdBoundaryMatch[1].toUpperCase();
      } else if (text.includes("⚡")) {
        const svcMatch = text.match(/(?:^|[\s\[(\|•·\-⚡])(RD|AD|PM|TB|DL|OC|ED|PK)(?=$|[\s\])\|•·\-⚡])/i);
        rdTag = svcMatch ? svcMatch[1].toUpperCase() + "+" : "Cached";
      }
    }

    // 4. Source / HDR / Audio / Extension
    const specs = [];
    if (/\bremux\b/i.test(text) && res !== "REMUX") specs.push("REMUX");
    else if (/\bweb-dl|webdl\b/i.test(text) && res !== "WEB-DL") specs.push("WEB-DL");
    else if (/\bwebrip\b/i.test(text) && res !== "WEBRip") specs.push("WEBRip");
    else if (/\bbluray|blu-ray\b/i.test(text) && res !== "BluRay") specs.push("BluRay");
    else if (/\bbdrip|brrip\b/i.test(text) && res !== "BDRip") specs.push("BDRip");

    if (/\b(dolby\s*vision|dovi|\bdv\b)\b/i.test(text)) specs.push("DV");
    else if (/\bhdr10\+/i.test(text)) specs.push("HDR10+");
    else if (/\bhdr\b/i.test(text)) specs.push("HDR");

    if (/\batmos\b/i.test(text)) specs.push("Atmos");
    else if (/\b7\.1\b/.test(text)) specs.push("7.1");
    else if (/\b5\.1\b/.test(text)) specs.push("5.1");

    const extMatch = text.match(/\.(mkv|mp4|avi|webm)\b/i);
    const ext = extMatch ? extMatch[1].toUpperCase() : "";
    if (ext && specs.length < 3) specs.push(ext);

    // 5. Languages & Dub-Only Detection
    const langs = [];
    const ccMap = new Map(); // langCode -> flagcdn cc
    for (const [flag, code, cc] of FLAG_TO_LANG) {
      if (text.includes(flag)) {
        if (!langs.includes(code)) langs.push(code);
        if (!ccMap.has(code)) ccMap.set(code, cc);
      }
    }

    const hasExplicitEng =
      langs.includes("EN") ||
      /\b(original\s*eng|eng\s*audio|english|eng)\b/i.test(text) ||
      /(?:^|[\s\[(\/|·•-])EN(?=$|[\s\])\/|·•-])/.test(text);

    if (!langs.includes("EN") && hasExplicitEng) {
      langs.push("EN");
      ccMap.set("EN", "us");
    }

    const hasArFlag = langs.includes("AR");
    const hasExplicitArDub = /\b(arabic\s*dub|ar\s*dub)\b|مدبلج/i.test(text);
    const hasCyrillic = /[\u0400-\u04FF]{3,}/.test(text);
    const hasRusUkrText = /\b(rus\/ukr|ru\/ua|rus[\s._-]+ukr|rutor|rutracker|filmsclub)\b/i.test(text);
    const hasDubKeyword = /\b(dubbed|dubbing|movie\s*dubbing|lostfilm|newstudio|coldfilm|hdrezka|red\s*head\s*sound|kubik|truefrench|french\s*dub|latino|castellano|hindi\s*dub|ita\s*dub|ger\s*dub|dublado)\b/i.test(text);
    const hasMultiKeyword = /\b(dual[\s.-]?audio|multi(?:[\s.-]?(?:audio|lang))?|original\s*eng)\b/i.test(text);

    // Exclude AR (subtitle hint on non-Arabic shows) and subtitle-only lines when deciding audio language!
    const audioLangs = langs.filter((c) => {
      if (c === "AR" && origLangCode !== "AR" && !hasExplicitArDub) return false;
      return true;
    });

    const hasForeignOnlyLang = audioLangs.length > 0 && !audioLangs.includes(origLangCode);
    const isForeignOnlyMulti =
      hasForeignOnlyLang ||
      (origLangCode !== "RU" && (hasCyrillic || hasRusUkrText) && !hasExplicitEng) ||
      (hasDubKeyword && !hasExplicitEng && !audioLangs.includes(origLangCode));

    const hasOrigLangExplicit =
      audioLangs.includes(origLangCode) ||
      (origLangCode === "EN" && hasExplicitEng);

    // Only treat "Multi" as containing original/English audio if NOT an explicit foreign-only dub (e.g. Rus/Ukr without EN)
    const isMultiWithOrig =
      (hasMultiKeyword && !isForeignOnlyMulti) ||
      (audioLangs.length >= 2 && audioLangs.includes(origLangCode));

    let isDubOnly = false;
    if (!hasOrigLangExplicit && !isMultiWithOrig) {
      if (hasForeignOnlyLang) isDubOnly = true;
      else if (origLangCode !== "RU" && (hasCyrillic || hasRusUkrText)) isDubOnly = true;
      else if (hasDubKeyword) isDubOnly = true;
    }

    if (origLangCode === "EN" && /\b(movie\s*dubbing|dubbed)\b/i.test(text) && !hasExplicitEng && !audioLangs.includes("EN")) {
      isDubOnly = true;
    }

    // Embedded Arabic subtitles: avoid matching "Ara" inside titles or Arabic-audio-only flags on Arabic shows
    const explicitArSubPattern =
      /\b(arabic[\s._-]+(?:sub|subs|subtitle|subtitles)|ar[\s._-]+(?:sub|subs|subtitle|subtitles)|(?:sub|subs|subtitle|subtitles)[\s.:_-]*(?:ar|ara|arabic)|\[(?:ar|ara)\]|arabic\s*cc)\b|(?:مترجم|ترجمة\s*عربي)/i;
    const metaLinesText = lines.length > 1 ? lines.slice(1).join("\n") : "";
    const hasArSubWordInMeta = /\b(arabic)\b|عربي/i.test(metaLinesText) && !hasExplicitArDub;
    const hasEmbeddedAr = origLangCode === "AR"
      ? explicitArSubPattern.test(text)
      : (hasArFlag && !hasExplicitArDub) || explicitArSubPattern.test(text) || hasArSubWordInMeta;

    const subState = hasEmbeddedAr || addonArStatus === "yes" ? "yes" : addonArStatus === "no" ? "no" : "checking";

    // Audio flag: NEVER blindly fall back to "ru" when dubCode is empty — fall back to origLangCC!
    let audioCC = origLangCC;
    if (isDubOnly) {
      let dubCode = audioLangs.find((c) => c !== origLangCode && c !== "AR") || "";
      if (!dubCode) {
        for (const [kwRe, code] of DUB_KEYWORD_TO_CODE) {
          if (kwRe.test(text)) {
            dubCode = code;
            break;
          }
        }
      }
      if (!dubCode && (hasCyrillic || hasRusUkrText)) dubCode = "RU";
      audioCC = (dubCode && (ccMap.get(dubCode) || CODE_DEFAULT_CC[dubCode])) || origLangCC;
    } else if (origLangCode === "EN" && ccMap.has("EN")) {
      audioCC = origLangCC || ccMap.get("EN");
    }

    // 6. Seeders & Tracker
    let seeds = 0;
    const seedMatch = text.match(/👤\s*(\d+)/);
    if (seedMatch) seeds = Number(seedMatch[1]) || 0;

    let tracker = "";
    const trkMatch = text.match(/⚙️\s*([A-Za-z0-9._-]+)/);
    if (trkMatch) tracker = trkMatch[1];

    const fallbackTitle = (lines[0] || "Stream").slice(0, 36);

    return {
      res,
      resRank,
      resCls,
      sizeMB,
      sizeStr,
      rdTag,
      isCached: Boolean(rdTag),
      specs,
      ext,
      audioCC,
      subState,
      hasEmbeddedAr,
      isDubOnly,
      hasOrigLangExplicit,
      seeds,
      tracker,
      isLastUsed: Boolean(isLastUsed),
      fallbackTitle,
    };
  }

  // ── Unified 7-Preset Card Renderer ────────────────────────────────────────
  const PLAY_SVG = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;

  function renderCardHTML(info, cfg, interactive = false, isTopPick = false) {
    const hf = cfg.hiddenFields || {};
    const playCls = info.isLastUsed ? "ssc-play ssc-play-last" : "ssc-play";
    const sizeDisplay = info.sizeStr || info.fallbackTitle;

    const part = (field, html) => {
      if (!html) return "";
      const isHidden = Boolean(hf[field]);
      if (!interactive) return isHidden ? "" : html;
      return `<span class="hit${isHidden ? " is-hidden" : ""}" data-field="${field}" tabindex="0" role="button">${html}</span>`;
    };

    const metaTokens = [];
    if (info.specs.length) {
      const h = part("codec", `<span class="ssc-tok">${esc(info.specs.slice(0, 3).join(" · "))}</span>`);
      if (h) metaTokens.push(h);
    }
    if (info.audioCC) {
      const h = part("lang", renderAudioSubFlagsHTML(info.audioCC, info.subState ?? (info.hasArabicSub ? "yes" : "no")));
      if (h) metaTokens.push(h);
    }
    if (info.tracker) {
      const h = part("tracker", `<span class="ssc-tok">${esc(info.tracker)}</span>`);
      if (h) metaTokens.push(h);
    }
    if (info.seeds > 0) {
      const h = part("seeds", `<span class="ssc-tok">${info.seeds} seeds</span>`);
      if (h) metaTokens.push(h);
    }
    const metaHTML = metaTokens.join(`<span class="ssc-sep">·</span>`);

    const bestBadge = isTopPick && !info.isDubOnly ? `<span class="ssc-best-badge">Best</span>` : "";
    const dubBadge = info.isDubOnly ? `<span class="ssc-dub-badge">Dub</span>` : "";
    const lastBadge = info.isLastUsed ? `<span class="ssc-last-badge">Last Used</span>` : "";

    // Preset 8: Cinema Episode Art (Large 16:9 Episode Thumbnail + Adaptive Middle + Right-Aligned Audio/Sub Stack)
    if (cfg.preset === "8") {
      const route = !interactive ? parseDetailRoute() : null;
      const vk = route ? (route.videoKey || route.key) : "";
      const liveThumb = !interactive && currentEpisodeThumb.videoKey === vk ? currentEpisodeThumb.url : "";
      const thumbBg = liveThumb
        ? `<img class="ssc-p8-img" src="${esc(liveThumb)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
        : `<div class="ssc-p8-mock-art" aria-hidden="true"></div>`;

      const p8ExtraTokens = [];
      if (info.specs.length) {
        const h = part("codec", `<span class="ssc-tok">${esc(info.specs.slice(0, 3).join(" · "))}</span>`);
        if (h) p8ExtraTokens.push(h);
      }
      if (info.tracker) {
        const h = part("tracker", `<span class="ssc-tok">${esc(info.tracker)}</span>`);
        if (h) p8ExtraTokens.push(h);
      }
      if (info.seeds > 0) {
        const h = part("seeds", `<span class="ssc-tok">${info.seeds} seeds</span>`);
        if (h) p8ExtraTokens.push(h);
      }
      const p8ExtraHTML = p8ExtraTokens.join(`<span class="ssc-sep">·</span>`);
      const p8LangCol = info.audioCC
        ? part("lang", renderAudioSubFlagsStackedHTML(info.audioCC, info.subState ?? (info.hasArabicSub ? "yes" : "no")))
        : "";
      const p8PlaySvg = `<svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8c0-1.15 1.24-1.87 2.24-1.3l10.2 5.7c1.02.57 1.02 2.03 0 2.6l-10.2 5.7c-1 .57-2.24-.15-2.24-1.3V4.8z"/></svg>`;

      return `<div class="ssc-inner ssc-p8${info.isLastUsed ? " ssc-last" : ""}${isTopPick && !info.isDubOnly ? " ssc-top-pick" : ""}">
        <div class="ssc-p8-thumb">
          ${thumbBg}
          <div class="ssc-p8-scrim"></div>
          ${part("res", `<span class="ssc-p8-res ${info.resCls}">${esc(info.res)}</span>`)}
          <span class="ssc-p8-play${info.isLastUsed ? " ssc-p8-play-last" : ""}">${p8PlaySvg}</span>
        </div>
        <div class="ssc-p8-mid">
          <div class="ssc-p8-top-row">
            ${part("size", `<span class="ssc-size ssc-p8-size">${esc(sizeDisplay)}</span>`)}
            ${info.rdTag ? part("rd", `<span class="ssc-rd"><span class="ssc-rd-dot"></span>${esc(info.rdTag)}</span>`) : ""}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          ${p8ExtraHTML ? `<div class="ssc-meta ssc-p8-meta">${p8ExtraHTML}</div>` : ""}
        </div>
        ${p8LangCol ? `<div class="ssc-p8-right">${p8LangCol}</div>` : ""}
      </div>`;
    }

    // Preset 5: Liquid Glass Bento
    if (cfg.preset === "5") {
      return `<div class="ssc-inner ssc-p5${info.isLastUsed ? " ssc-last" : ""}${isTopPick && !info.isDubOnly ? " ssc-top-pick" : ""}">
        <div class="ssc-body">
          <div class="ssc-top-row">
            ${part("res", `<span class="ssc-res ${info.resCls}">${esc(info.res)}</span>`)}
            ${part("size", `<span class="ssc-size">${esc(sizeDisplay)}</span>`)}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          <div class="ssc-bento-chips">
            ${info.rdTag ? part("rd", `<span class="ssc-bchip ssc-bchip-rd"><span class="ssc-rd-dot"></span>${esc(info.rdTag)}</span>`) : ""}
            ${info.specs.length ? part("codec", `<span class="ssc-bchip">${esc(info.specs.slice(0, 2).join(" · "))}</span>`) : ""}
            ${info.audioCC ? part("lang", `<span class="ssc-bchip">${renderAudioSubFlagsHTML(info.audioCC, info.subState ?? (info.hasArabicSub ? "yes" : "no"))}</span>`) : ""}
            ${info.tracker ? part("tracker", `<span class="ssc-bchip">${esc(info.tracker)}</span>`) : ""}
            ${info.seeds > 0 ? part("seeds", `<span class="ssc-bchip">${info.seeds} seeds</span>`) : ""}
          </div>
        </div>
        <span class="${playCls}">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 6: Neon Edge Pro
    if (cfg.preset === "6") {
      const edgeCls = info.isLastUsed ? "ssc-edge-last" : info.resRank >= 2160 ? "ssc-edge-4k" : info.resRank >= 1080 ? "ssc-edge-1080" : "ssc-edge-hd";
      return `<div class="ssc-inner ssc-p6 ${edgeCls}${info.isLastUsed ? " ssc-last" : ""}">
        <div class="ssc-body">
          <div class="ssc-top-row">
            ${part("size", `<span class="ssc-size">${esc(sizeDisplay)}</span>`)}
            ${part("res", `<span class="ssc-res ${info.resCls}">${esc(info.res)}</span>`)}
            ${info.rdTag ? part("rd", `<span class="ssc-rd"><span class="ssc-rd-dot"></span>${esc(info.rdTag)}</span>`) : ""}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          ${metaHTML ? `<div class="ssc-meta">${metaHTML}</div>` : ""}
        </div>
        <span class="${playCls}">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 7: Apple TV+ Pill
    if (cfg.preset === "7") {
      return `<div class="ssc-inner ssc-p7${info.isLastUsed ? " ssc-last" : ""}">
        <div class="ssc-body">
          <div class="ssc-top-row">
            ${part("size", `<span class="ssc-size ssc-size-apple">${esc(sizeDisplay)}</span>`)}
            ${part("res", `<span class="ssc-apple-res">${esc(info.res)}</span>`)}
            ${info.rdTag ? part("rd", `<span class="ssc-rd-txt">${esc(info.rdTag)}</span>`) : ""}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          ${metaHTML ? `<div class="ssc-meta">${metaHTML}</div>` : ""}
        </div>
        <span class="${playCls} ssc-play-apple">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 2: Compact Pro
    if (cfg.preset === "2") {
      return `<div class="ssc-inner ssc-p2${info.isLastUsed ? " ssc-last" : ""}">
        <div class="ssc-p2-left">
          ${part("res", `<span class="ssc-res ${info.resCls} ssc-w-fixed">${esc(info.res)}</span>`)}
          ${part("size", `<span class="ssc-size ssc-size-sm">${esc(sizeDisplay)}</span>`)}
          ${info.rdTag ? part("rd", `<span class="ssc-rd"><span class="ssc-rd-dot"></span>${esc(info.rdTag)}</span>`) : ""}
          ${bestBadge}${info.isLastUsed ? `<span class="ssc-last-badge">Last</span>` : ""}${dubBadge}
          ${metaHTML ? `<span class="ssc-meta ssc-meta-inline">${metaHTML}</span>` : ""}
        </div>
        <span class="${playCls} ssc-play-sm">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 3: Spec Block
    if (cfg.preset === "3") {
      const subTag = info.ext || info.specs[0] || "HD";
      const hi = info.resRank >= 1080 ? " ssc-qbox-hi" : "";
      const rdInline = info.rdTag ? part("rd", `<span class="ssc-rd-txt">${esc(info.rdTag)}</span>`) : "";
      const p3Meta = [rdInline, metaHTML].filter(Boolean).join(`<span class="ssc-sep">·</span>`);
      return `<div class="ssc-inner ssc-p3${info.isLastUsed ? " ssc-last" : ""}">
        ${part("res", `<div class="ssc-qbox${hi}"><div class="ssc-qbox-main">${esc(info.res)}</div><div class="ssc-qbox-sub">${esc(subTag)}</div></div>`)}
        <div class="ssc-body">
          <div class="ssc-top-row">
            ${part("size", `<span class="ssc-size">${esc(sizeDisplay)}</span>`)}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          ${p3Meta ? `<div class="ssc-meta">${p3Meta}</div>` : ""}
        </div>
        <span class="${playCls}">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 4: Obsidian Stealth
    if (cfg.preset === "4") {
      return `<div class="ssc-inner ssc-p4${info.isLastUsed ? " ssc-last" : ""}">
        <div class="ssc-body">
          <div class="ssc-top-row">
            ${part("size", `<span class="ssc-size">${esc(sizeDisplay)}</span>`)}
            ${part("res", `<span class="ssc-res-plain ${info.resCls}-txt">${esc(info.res)}</span>`)}
            ${info.rdTag ? part("rd", `<span class="ssc-rd-txt">${esc(info.rdTag)}</span>`) : ""}
            ${bestBadge}${lastBadge}${dubBadge}
          </div>
          ${metaHTML ? `<div class="ssc-meta">${metaHTML}</div>` : ""}
        </div>
        <span class="${playCls} ssc-play-sm">${PLAY_SVG}</span>
      </div>`;
    }

    // Preset 1 (Default): Cinema Minimal
    return `<div class="ssc-inner ssc-p1${info.isLastUsed ? " ssc-last" : ""}">
      <div class="ssc-body">
        <div class="ssc-top-row">
          ${part("res", `<span class="ssc-res ${info.resCls}">${esc(info.res)}</span>`)}
          ${part("size", `<span class="ssc-size">${esc(sizeDisplay)}</span>`)}
          ${info.rdTag ? part("rd", `<span class="ssc-rd"><span class="ssc-rd-dot"></span>${esc(info.rdTag)}</span>`) : ""}
          ${bestBadge}${lastBadge}${dubBadge}
        </div>
        ${metaHTML ? `<div class="ssc-meta">${metaHTML}</div>` : ""}
      </div>
      <span class="${playCls}">${PLAY_SVG}</span>
    </div>`;
  }

  // ── Stream Card CSS (Scoped Pre-Hide + Crisp Reveal + Focus Rings) ────────
  const STREAM_CSS = `
    /* Pre-hide raw uncleaned stream links ONLY in the active visible stream list (never episode rows, never while PopupPanels modal is open) */
    html:not(.imberio-route-modal-active) .route-container:last-child [class*="details-"] [class*="panel-"] [class*="streams-"] a[href^="#/player/"]:not([class*="play-button"]):not([data-ssc-cleaned="1"]),
    html:not(.imberio-route-modal-active) .route-container:last-child [class*="details-"] [class*="panel-"] [class*="stream-groups-"] a[href^="#/player/"]:not([class*="play-button"]):not([data-ssc-cleaned="1"]),
    html:not(.imberio-route-modal-active) .route-container:last-child [class*="details-"] [class*="panel-"] a[href^="#/player/"][class*="stream-"]:not([class*="play-button"]):not([data-ssc-cleaned="1"]) {
      opacity: 0 !important;
      visibility: hidden !important;
    }
    [class*="details-"] [class*="panel-"] [class*="video-"] a[href^="#/player/"] {
      opacity: 1 !important;
      visibility: visible !important;
    }
    /* Hide active stream panel seamlessly while Auto-Play Best transitions directly into the player */
    html[data-ssc-autoplaying="1"]:not(.imberio-route-modal-active) .route-container:last-child [class*="details-"] [class*="panel-"] {
      opacity: 0 !important;
      pointer-events: none !important;
    }
    #imberio-ssc-autoplay-veil {
      position: fixed;
      inset: 0;
      z-index: 2147482600;
      background: rgba(9, 8, 19, 0.94);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      color: rgba(255, 255, 255, 0.86);
      font-family: "Plus Jakarta Sans", "Segoe UI", sans-serif;
      font-size: 13.5px;
      font-weight: 600;
      animation: sscVeilIn 120ms ease-out;
    }
    @keyframes sscVeilIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes sscSpin { to { transform: rotate(360deg); } }
    .ssc-veil-spin {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: 2.5px solid rgba(167, 139, 250, 0.22);
      border-top-color: #8b5cf6;
      animation: sscSpin 700ms linear infinite;
    }
    .ssc-veil-cancel {
      margin-top: 4px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 13px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: rgba(255, 255, 255, 0.72);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .ssc-veil-cancel:hover,
    .ssc-veil-cancel:focus-visible {
      background: rgba(255, 255, 255, 0.13);
      border-color: rgba(167, 139, 250, 0.52);
      color: #ffffff;
      outline: none;
    }
    .ssc-veil-cancel kbd {
      font-family: inherit;
      font-size: 10.5px;
      font-weight: 700;
      padding: 1.5px 5px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.10);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: rgba(255, 255, 255, 0.85);
    }
    [data-ssc-list="1"] {
      display: flex !important;
      flex-direction: column !important;
      padding-top: 2px !important;
    }
    a[data-ssc-cleaned="1"] {
      position: relative !important;
      width: 100% !important;
      box-sizing: border-box !important;
      padding: 0 !important;
      margin: 0 0 7px 0 !important;
      background: transparent !important;
      border: 0 !important;
      box-shadow: none !important;
      min-height: 0 !important;
      height: auto !important;
      display: flex !important;
      align-items: center !important;
      gap: 6px !important;
      text-decoration: none !important;
      transform: none !important;
      opacity: 1 !important;
      visibility: visible !important;
    }
    a[data-ssc-cleaned="1"]:hover,
    a[data-ssc-cleaned="1"]:focus {
      background: transparent !important;
      transform: none !important;
    }
    a[data-ssc-cleaned="1"]:focus-visible {
      outline: none !important;
    }
    a[data-ssc-cleaned="1"]:focus-visible .ssc-inner {
      outline: 2px solid rgba(167, 139, 250, 0.92);
      outline-offset: 2px;
      box-shadow: 0 0 0 4px rgba(123, 91, 245, 0.28);
    }
    a[data-ssc-cleaned="1"][data-ssc-preset="2"] { margin-bottom: 5px !important; }
    a[data-ssc-cleaned="1"][data-ssc-preset="4"] { margin-bottom: 0 !important; }
    /* Hide messy native text nodes while keeping native 3-dot / context / menu / action buttons accessible */
    a[data-ssc-cleaned="1"] > :not(.ssc-card):not([class*="menu-"]):not([class*="context-"]):not([class*="more-"]):not([class*="actions-"]):not([class*="option-"]):not(button) {
      display: none !important;
    }
    a[data-ssc-cleaned="1"] > :is([class*="more-"], [class*="actions-"], [class*="option-"], button) {
      flex: none !important;
      position: relative !important;
      z-index: 3 !important;
    }
    [data-ssc-hidden="1"] { display: none !important; }
    .ssc-card {
      flex: 1 1 auto;
      min-width: 0;
      width: 100%;
      display: block;
      box-sizing: border-box;
      font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .ssc-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      box-sizing: border-box;
      transition: background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
    }
    .ssc-body { min-width: 0; flex: 1; }
    .ssc-top-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .ssc-size { font-size: 15px; font-weight: 800; color: #ffffff; letter-spacing: -0.01em; line-height: 1.2; }
    .ssc-size-sm { font-size: 13.5px; }
    .ssc-size-apple { font-size: 16px; font-weight: 800; letter-spacing: -0.02em; }
    .ssc-meta {
      margin-top: 4px;
      font-size: 11.5px;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.56);
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
      line-height: 1.35;
    }
    .ssc-meta-inline { margin-top: 0; font-size: 11px; color: rgba(255, 255, 255, 0.52); flex-wrap: nowrap; overflow: hidden; }
    .ssc-tok { white-space: nowrap; }
    .ssc-flags { display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; }
    .ssc-flag-pair { display: inline-flex; align-items: center; gap: 4px; }
    .ssc-mini-ic { width: 11.5px; height: 11.5px; color: rgba(255, 255, 255, 0.48); flex: none; }
    .ssc-flag-div { width: 1px; height: 10px; background: rgba(255, 255, 255, 0.14); flex: none; }
    .ssc-flag { width: 16px; height: 12px; border-radius: 2px; object-fit: cover; display: inline-block; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45); flex: none; }
    .ssc-flag-red { width: 16px; height: 12px; border-radius: 2px; display: inline-block; background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(255, 255, 255, 0.14); flex: none; }
    .ssc-flag-loading { width: 16px; height: 12px; border-radius: 2px; display: inline-block; background: rgba(255, 255, 255, 0.16); flex: none; }
    .ssc-sep { opacity: 0.42; user-select: none; }
    .ssc-res {
      display: inline-block;
      font-size: 11px;
      font-weight: 800;
      padding: 2.5px 7px;
      border-radius: 6px;
      line-height: 1.25;
      flex: none;
    }
    .ssc-w-fixed { min-width: 56px; text-align: center; }
    .ssc-res-4k { background: rgba(245, 158, 11, 0.22); color: #fde68a; border: 1px solid rgba(251, 191, 36, 0.38); }
    .ssc-res-1080 { background: rgba(123, 91, 245, 0.24); color: #ddd6fe; border: 1px solid rgba(167, 139, 250, 0.36); }
    .ssc-res-720 { background: rgba(56, 189, 248, 0.16); color: #bae6fd; border: 1px solid rgba(56, 189, 248, 0.30); }
    .ssc-res-bd { background: rgba(56, 189, 248, 0.18); color: #bae6fd; border: 1px solid rgba(56, 189, 248, 0.30); }
    .ssc-res-web { background: rgba(16, 185, 129, 0.16); color: #a7f3d0; border: 1px solid rgba(52, 211, 153, 0.28); }
    .ssc-res-low { background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.58); border: 1px solid rgba(255, 255, 255, 0.10); }
    .ssc-res-default { background: rgba(255, 255, 255, 0.10); color: rgba(255, 255, 255, 0.85); border: 1px solid rgba(255, 255, 255, 0.14); }
    .ssc-res-plain { font-size: 12px; font-weight: 700; }
    .ssc-res-4k-txt { color: #fde68a; }
    .ssc-res-1080-txt { color: #c4b5fd; }
    .ssc-res-720-txt, .ssc-res-bd-txt { color: #7dd3fc; }
    .ssc-res-web-txt { color: #6ee7b7; }
    .ssc-res-low-txt { color: rgba(255, 255, 255, 0.50); }
    .ssc-res-default-txt { color: rgba(255, 255, 255, 0.78); }

    .ssc-rd { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; font-weight: 800; color: #6ee7b7; flex: none; }
    .ssc-rd-dot { width: 6px; height: 6px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px rgba(52, 211, 153, 0.85); }
    .ssc-rd-txt { color: #34d399; font-weight: 800; font-size: 11px; }
    .ssc-last-badge {
      font-size: 9.5px; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase;
      padding: 2px 6px; border-radius: 5px; background: #f5c518; color: #0b0a14; flex: none;
    }
    .ssc-best-badge {
      font-size: 9.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase;
      padding: 2px 6px; border-radius: 5px; background: rgba(123, 91, 245, 0.30); border: 1px solid rgba(167, 139, 250, 0.55); color: #ede9fe; flex: none;
    }
    .ssc-dub-badge {
      font-size: 9.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase;
      padding: 2px 6px; border-radius: 5px; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(251, 191, 36, 0.36); color: #fde68a; flex: none;
    }
    .ssc-play {
      width: 36px; height: 36px; border-radius: 50%; flex: none;
      background: rgba(255, 255, 255, 0.09); color: #fff;
      display: inline-flex; align-items: center; justify-content: center;
      transition: background-color 150ms ease;
    }
    .ssc-play-sm { width: 32px; height: 32px; }
    .ssc-play-apple { background: rgba(255, 255, 255, 0.12); }
    .ssc-play-last { background: #22c55e; box-shadow: 0 0 14px rgba(34, 197, 94, 0.38); }
    a[data-ssc-cleaned="1"]:hover .ssc-play:not(.ssc-play-last) { background: rgba(123, 91, 245, 0.80); }

    /* Preset 1: Cinema Minimal */
    .ssc-p1 {
      padding: 11px 12px; border-radius: 14px;
      background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.065);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p1 { background: rgba(255, 255, 255, 0.085); border-color: rgba(167, 139, 250, 0.38); }
    .ssc-p1.ssc-last { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.14); }

    /* Preset 2: Compact Pro */
    .ssc-p2 {
      padding: 9px 11px; border-radius: 12px;
      background: rgba(255, 255, 255, 0.04); border: 1px solid transparent;
    }
    .ssc-p2-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
    a[data-ssc-cleaned="1"]:hover .ssc-p2 { background: rgba(255, 255, 255, 0.09); border-color: rgba(167, 139, 250, 0.34); }
    .ssc-p2.ssc-last { background: rgba(34, 197, 94, 0.09); border-color: rgba(34, 197, 94, 0.28); }

    /* Preset 3: Spec Block */
    .ssc-p3 {
      padding: 10px 12px; border-radius: 14px;
      background: rgba(16, 14, 28, 0.62); border: 1px solid rgba(255, 255, 255, 0.075);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p3 { background: rgba(28, 24, 48, 0.86); border-color: rgba(167, 139, 250, 0.42); }
    .ssc-p3.ssc-last { border-color: rgba(52, 211, 153, 0.34); }
    .ssc-qbox {
      width: 62px; padding: 6px 4px; border-radius: 10px; flex: none; text-align: center;
      background: rgba(255, 255, 255, 0.055); border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .ssc-qbox-hi { background: rgba(123, 91, 245, 0.22); border-color: rgba(167, 139, 250, 0.38); }
    .ssc-qbox-main { font-size: 12px; font-weight: 800; color: #fff; line-height: 1.2; }
    .ssc-qbox-sub { font-size: 9.5px; font-weight: 700; color: rgba(255, 255, 255, 0.52); margin-top: 2px; }

    /* Preset 4: Obsidian Stealth */
    .ssc-p4 {
      padding: 11px 10px; border-radius: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p4 { background: rgba(123, 91, 245, 0.14); }
    .ssc-p4.ssc-last { background: rgba(255, 255, 255, 0.055); }

    /* Preset 5: Liquid Glass Bento */
    .ssc-p5 {
      padding: 12px 13px; border-radius: 16px;
      background: linear-gradient(155deg, rgba(255, 255, 255, 0.075) 0%, rgba(255, 255, 255, 0.025) 100%);
      border: 1px solid rgba(255, 255, 255, 0.09);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
    }
    .ssc-p5.ssc-top-pick { border-color: rgba(167, 139, 250, 0.36); background: linear-gradient(155deg, rgba(123, 91, 245, 0.14) 0%, rgba(255, 255, 255, 0.03) 100%); }
    a[data-ssc-cleaned="1"]:hover .ssc-p5 { border-color: rgba(196, 181, 253, 0.48); background: linear-gradient(155deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0.04) 100%); }
    .ssc-bento-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
    .ssc-bchip {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 10.5px; font-weight: 700; color: rgba(255, 255, 255, 0.72);
      padding: 2px 7px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.07);
    }
    .ssc-bchip-rd { color: #6ee7b7; background: rgba(16, 185, 129, 0.12); border-color: rgba(52, 211, 153, 0.25); }

    /* Preset 6: Neon Edge Pro */
    .ssc-p6 {
      position: relative;
      padding: 11px 12px 11px 15px; border-radius: 13px;
      background: rgba(16, 14, 28, 0.70); border: 1px solid rgba(255, 255, 255, 0.07);
      border-left: 3px solid rgba(167, 139, 250, 0.65);
    }
    .ssc-p6.ssc-edge-4k { border-left-color: #f59e0b; }
    .ssc-p6.ssc-edge-1080 { border-left-color: #8b5cf6; }
    .ssc-p6.ssc-edge-hd { border-left-color: #38bdf8; }
    .ssc-p6.ssc-edge-last { border-left-color: #22c55e; background: rgba(34, 197, 94, 0.07); }
    a[data-ssc-cleaned="1"]:hover .ssc-p6 { background: rgba(30, 26, 52, 0.88); border-color: rgba(167, 139, 250, 0.34); }

    /* Preset 7: Apple TV+ Pill */
    .ssc-p7 {
      padding: 11px 14px; border-radius: 18px;
      background: rgba(255, 255, 255, 0.055); border: 1px solid rgba(255, 255, 255, 0.06);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p7 { background: rgba(255, 255, 255, 0.11); border-color: rgba(255, 255, 255, 0.16); }
    .ssc-p7.ssc-last { background: rgba(255, 255, 255, 0.10); border-color: rgba(255, 255, 255, 0.18); }
    .ssc-apple-res {
      font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 5px;
      background: rgba(255, 255, 255, 0.12); color: #fff; letter-spacing: 0.02em;
    }

    /* Preset 8: Cinema Episode Art (Large 16:9 Episode Thumbnail + Adaptive Middle + Far-Right Audio/Sub Stack) */
    .ssc-p8 {
      padding: 8px 13px 8px 8px;
      border-radius: 16px;
      gap: 14px;
      align-items: center;
      background: linear-gradient(135deg, rgba(255, 255, 255, 0.062) 0%, rgba(16, 14, 30, 0.76) 100%);
      border: 1px solid rgba(255, 255, 255, 0.085);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
    }
    .ssc-p8.ssc-top-pick {
      border-color: rgba(167, 139, 250, 0.42);
      background: linear-gradient(135deg, rgba(123, 91, 245, 0.15) 0%, rgba(16, 14, 30, 0.80) 100%);
    }
    .ssc-p8.ssc-last {
      border-color: rgba(52, 211, 153, 0.44);
      background: linear-gradient(135deg, rgba(34, 197, 94, 0.11) 0%, rgba(16, 14, 30, 0.82) 100%);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p8 {
      border-color: rgba(196, 181, 253, 0.56);
      background: linear-gradient(135deg, rgba(123, 91, 245, 0.21) 0%, rgba(22, 19, 44, 0.90) 100%);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .ssc-p8-thumb {
      position: relative;
      width: 130px;
      height: 74px;
      border-radius: 11px;
      overflow: hidden;
      flex: none;
      background: linear-gradient(135deg, #271f4a 0%, #141226 100%);
      border: 1px solid rgba(255, 255, 255, 0.11);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.38);
    }
    .ssc-p8-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1), filter 200ms ease;
    }
    .ssc-p8-mock-art {
      width: 100%;
      height: 100%;
      background:
        radial-gradient(circle at 28% 35%, rgba(245, 158, 11, 0.48), transparent 55%),
        radial-gradient(circle at 78% 68%, rgba(123, 91, 245, 0.58), transparent 60%),
        linear-gradient(135deg, #1b1736 0%, #0e0c1e 100%);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p8-img {
      transform: scale(1.06);
      filter: brightness(0.84);
    }
    .ssc-p8-scrim {
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(8, 7, 18, 0.12) 0%, rgba(8, 7, 18, 0.52) 100%);
      pointer-events: none;
    }
    .ssc-p8-res {
      position: absolute;
      top: 6px;
      left: 6px;
      z-index: 2;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.03em;
      padding: 2px 6px;
      border-radius: 6px;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    }
    .ssc-p8-play {
      position: absolute;
      right: 6px;
      bottom: 6px;
      width: 22px;
      height: 22px;
      border-radius: 7px;
      background: rgba(12, 10, 26, 0.64);
      border: 1px solid rgba(255, 255, 255, 0.22);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      color: rgba(255, 255, 255, 0.92);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      z-index: 2;
      opacity: 0.78;
      transform: scale(0.96);
      transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease, border-color 160ms ease, color 160ms ease;
    }
    .ssc-p8-play-last {
      background: rgba(16, 185, 129, 0.28);
      border-color: rgba(52, 211, 153, 0.72);
      color: #6ee7b7;
      opacity: 1;
      transform: scale(1);
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p8-play {
      opacity: 1;
      transform: scale(1.04);
      background: rgba(123, 91, 245, 0.82);
      border-color: rgba(196, 181, 253, 0.75);
      color: #ffffff;
    }
    a[data-ssc-cleaned="1"]:hover .ssc-p8-play-last {
      background: rgba(34, 197, 94, 0.85);
      border-color: rgba(134, 239, 172, 0.85);
      color: #061810;
    }
    .ssc-p8-mid {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 6px;
    }
    .ssc-p8-top-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 7px;
      min-width: 0;
    }
    .ssc-p8-size {
      font-size: 16px;
      font-weight: 800;
      letter-spacing: -0.015em;
    }
    .ssc-p8-meta {
      margin-top: 0;
      font-size: 12px;
      color: rgba(255, 255, 255, 0.56);
    }
    .ssc-p8-right {
      flex: none;
      margin-left: auto;
      padding-left: 11px;
      border-left: 1px solid rgba(255, 255, 255, 0.075);
      display: flex;
      align-items: center;
      justify-content: flex-end;
    }
    .ssc-p8-lang-stack {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      justify-content: center;
      gap: 7px;
    }
    .ssc-p8-lang-row {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2.5px 6px;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid rgba(255, 255, 255, 0.065);
    }
  `;

  function ensureStreamStyle() {
    if (destroyed) return;
    let st = document.getElementById(STYLE_ID);
    if (!st) {
      st = document.createElement("style");
      st.id = STYLE_ID;
      st.textContent = STREAM_CSS;
      (document.head || document.documentElement).appendChild(st);
    }
  }

  function ensureUiRouteStyle() {
    if (destroyed) return;
    if (document.getElementById(ROUTE_STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = ROUTE_STYLE_ID;
    st.textContent = `
#enhanced[data-show="ui"] > .enhanced-category:not([data-category="ui"]) { display: none !important; }
#enhanced:not([data-show="ui"]) > .enhanced-category[data-category="ui"] { display: none !important; }
#${SETTINGS_HOST_ID} { display: block; width: 100%; }
`;
    (document.head || document.documentElement).appendChild(st);
  }

  // ── Native Stream Text Extractor (Mixed Text + <br> + Inline <span>) ─────
  const BLOCK_TAGS = new Set(["DIV", "P", "LI", "SECTION", "ARTICLE", "HEADER", "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6", "TR"]);
  const SKIP_TEXT_SEL = '.ssc-card, [class*="menu-"], [class*="context-"], [class*="more-"], [class*="actions-"], [class*="option-"], button, svg, style, script';

  function extractNativeStreamText(anchor) {
    let out = "";
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        const v = node.nodeValue;
        if (v) out += v;
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      if (el !== anchor && typeof el.matches === "function" && el.matches(SKIP_TEXT_SEL)) return;
      const tag = String(el.tagName || "").toUpperCase();
      if (tag === "BR") {
        out += "\n";
        return;
      }
      const isBlock = el !== anchor && BLOCK_TAGS.has(tag);
      if (isBlock && out && !out.endsWith("\n")) out += "\n";
      for (let child = el.firstChild; child; child = child.nextSibling) {
        walk(child);
      }
      if (isBlock && out && !out.endsWith("\n")) out += "\n";
    }
    walk(anchor);
    return out
      .replace(/\r/g, "")
      .split("\n")
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  }

  // ── Active Visible Route Panel Discovery ──────────────────────────────────
  function isNodeDisplayed(el) {
    if (!el || !el.isConnected) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (typeof cur.hasAttribute === "function" && cur.hasAttribute("hidden")) return false;
      const cs = window.getComputedStyle ? window.getComputedStyle(cur) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) return false;
      cur = cur.parentElement;
    }
    if (typeof el.getBoundingClientRect === "function") {
      const r = el.getBoundingClientRect();
      if (r && (r.width === 0 && r.height === 0)) return false;
    }
    return true;
  }

  function getActiveDetailPanels() {
    const routes = Array.from(document.querySelectorAll(".routes-container > .route-container"));
    let activeRoute = null;
    for (let i = routes.length - 1; i >= 0; i--) {
      const r = routes[i];
      const cs = window.getComputedStyle ? window.getComputedStyle(r) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
      if (r.querySelector('[class*="details-"] [class*="panel-"]')) {
        activeRoute = r;
        break;
      }
    }
    const scope = activeRoute || document;
    const panels = Array.from(scope.querySelectorAll('[class*="details-"] [class*="panel-"]'));
    return panels.filter((p) => isNodeDisplayed(p));
  }

  // ── Stream Scanner & Smart Best+Original Sorter ───────────────────────────
  function findStreamLinks(panel) {
    return Array.from(panel.querySelectorAll('a[href^="#/player/"]')).filter((a) => {
      const cls = typeof a.className === "string" ? a.className : "";
      if (cls.includes("play-button")) return false;
      if (typeof a.closest === "function" && a.closest('[class*="video-"]')) return false;
      return true;
    });
  }

  function sortStreamsComparator(x, y, mode) {
    if (mode === "best-orig") {
      // 1. Original-language streams ALWAYS before Dub-Only streams
      if (x.info.isDubOnly !== y.info.isDubOnly) return x.info.isDubOnly ? 1 : -1;
      // 2. Cached RD+ streams before uncached
      if (x.info.isCached !== y.info.isCached) return x.info.isCached ? -1 : 1;
      // 3. Best resolution tier (4K > 1080p > 720p)
      if (y.info.resRank !== x.info.resRank) return y.info.resRank - x.info.resRank;
      // 4. Largest file size → Smallest
      if (y.info.sizeMB !== x.info.sizeMB) return y.info.sizeMB - x.info.sizeMB;
      return x.idx - y.idx;
    }
    if (mode === "size-desc") {
      return (y.info.sizeMB - x.info.sizeMB) || (y.info.resRank - x.info.resRank) || (x.idx - y.idx);
    }
    if (mode === "size-asc") {
      const aS = x.info.sizeMB || 9999999;
      const bS = y.info.sizeMB || 9999999;
      return (aS - bS) || (y.info.resRank - x.info.resRank) || (x.idx - y.idx);
    }
    return (y.info.resRank - x.info.resRank) || (y.info.sizeMB - x.info.sizeMB) || (x.idx - y.idx);
  }

  function collectPanelGroups(panel, addonArStatus) {
    const links = findStreamLinks(panel);
    if (!links.length) return { groups: [], allItems: [] };

    const groupMap = new Map();
    for (const a of links) {
      let sortNode = a;
      let listContainer = a.parentElement;
      if (listContainer && listContainer.children.length === 1 && listContainer.parentElement) {
        const grand = listContainer.parentElement;
        const siblingLinks = grand.querySelectorAll('a[href^="#/player/"]').length;
        if (siblingLinks > 1) {
          sortNode = listContainer;
          listContainer = grand;
        }
      }
      if (!listContainer) continue;
      if (!groupMap.has(listContainer)) groupMap.set(listContainer, []);
      groupMap.get(listContainer).push({ a, sortNode });
    }

    const groups = [];
    const allItems = [];
    let globalIdx = 0;

    for (const [listContainer, items] of groupMap) {
      const parsedItems = items.map(({ a, sortNode }, idx) => {
        const href = a.getAttribute("href") || "";
        const freshRaw = extractNativeStreamText(a);
        // Handle React DOM reuse: re-parse whenever href OR native child text changes!
        if (a.dataset.sscHref !== href || a.dataset.sscRaw !== freshRaw) {
          a.dataset.sscHref = href;
          a.dataset.sscRaw = freshRaw;
          a.dataset.sscSig = "";
        }

        const raw = a.dataset.sscRaw || "";
        const cls = typeof a.className === "string" ? a.className : "";
        const isLast =
          cls.includes("last-used") ||
          Boolean(a.querySelector('[class*="last-used-"]')) ||
          /\bLAST\s+USED\b/i.test(raw);

        const info = parseStreamText(raw, isLast, currentOrigLang, addonArStatus);
        const hideLow = prefs.hideLowRes && info.resRank > 0 && info.resRank < 720;
        const hideDub = prefs.hideDubOnly && info.isDubOnly;
        const item = { a, sortNode, idx, globalIdx: globalIdx++, info, hideLow, hideDub, visible: !(hideLow || hideDub) };
        allItems.push(item);
        return item;
      });
      groups.push({ listContainer, parsedItems });
    }

    return { groups, allItems };
  }

  function pickGlobalBestItem(allItems, mode, skipLastUsedIfBetterGroup = false) {
    const visibleNonDub = allItems.filter((it) => it.visible && !it.info.isDubOnly);
    if (!visibleNonDub.length) return null;

    let pool = visibleNonDub;
    if (skipLastUsedIfBetterGroup) {
      const nonLast = visibleNonDub.filter((it) => !it.info.isLastUsed);
      if (nonLast.length > 0) pool = nonLast;
    }

    const sorted = [...pool].sort((x, y) => {
      const cmp = sortStreamsComparator(x, y, mode);
      if (cmp !== 0) return cmp;
      // Tie-breaker: prefer real addon group stream over duplicate "Last Used" card
      if (x.info.isLastUsed !== y.info.isLastUsed) return x.info.isLastUsed ? 1 : -1;
      return x.globalIdx - y.globalIdx;
    });
    return sorted[0] || null;
  }

  function pickFreshAutoPlayCandidate() {
    const route = parseDetailRoute();
    const addonStatus = (route && route.videoKey && currentAddonArSub.videoKey === route.videoKey)
      ? currentAddonArSub.status
      : (route && route.videoKey ? "unknown" : "no");
    const panels = getActiveDetailPanels();
    for (const panel of panels) {
      const { allItems } = collectPanelGroups(panel, addonStatus);
      if (!allItems.length) continue;
      const best = pickGlobalBestItem(allItems, prefs.sort === "best-orig" ? "best-orig" : prefs.sort, true);
      if (best && best.a && best.a.isConnected) return best.a;
    }
    return null;
  }

  function processAllStreamLists(forceRerender = false) {
    if (destroyed) return;
    if (!/^#\/(detail|metadetails)\//i.test(location.hash || "")) return;

    ensureStreamStyle();

    const route = parseDetailRoute();
    const addonStatus = (route && route.videoKey && currentAddonArSub.videoKey === route.videoKey)
      ? currentAddonArSub.status
      : (route && route.videoKey ? "unknown" : "no");

    const panels = getActiveDetailPanels();
    const thumbUrl = (route && currentEpisodeThumb.videoKey === (route.videoKey || route.key)) ? currentEpisodeThumb.url : "";
    const sig = JSON.stringify(prefs) + "|" + currentOrigLang.code + "|" + currentOrigLang.cc + "|" + (route?.videoKey || "") + "|" + addonStatus + "|" + thumbUrl;

    panels.forEach((panel) => {
      const { groups, allItems } = collectPanelGroups(panel, addonStatus);
      if (!allItems.length) {
        if (autoPlayArmed && panelFinishedWithZeroStreams(panel)) {
          disarmAutoPlay();
        }
        return;
      }

      // Single global BEST badge across ALL addon groups on the panel
      const globalTopPickItem = prefs.sort === "best-orig"
        ? pickGlobalBestItem(allItems, "best-orig", false)
        : null;

      for (const { listContainer, parsedItems } of groups) {
        listContainer.setAttribute("data-ssc-list", "1");
        const sorted = [...parsedItems].sort((x, y) => sortStreamsComparator(x, y, prefs.sort));

        sorted.forEach((item, orderIdx) => {
          const { a, sortNode, info, hideLow, hideDub } = item;
          sortNode.style.order = String(orderIdx);
          a.setAttribute("data-ssc-cleaned", "1");
          a.setAttribute("data-ssc-preset", prefs.preset);

          if (hideLow || hideDub) sortNode.setAttribute("data-ssc-hidden", "1");
          else sortNode.removeAttribute("data-ssc-hidden");

          const isTopPick = Boolean(globalTopPickItem && item === globalTopPickItem);

          let card = a.querySelector(":scope > .ssc-card");
          if (!card) {
            card = document.createElement("div");
            card.className = "ssc-card";
            a.appendChild(card);
            a.dataset.sscSig = "";
          }
          const itemSig = sig + "|" + (isTopPick ? "1" : "0") + "|" + (a.dataset.sscHref || "");
          if (forceRerender || a.dataset.sscSig !== itemSig) {
            card.innerHTML = renderCardHTML(info, prefs, false, isTopPick);
            a.dataset.sscSig = itemSig;
          }
        });
      }

      if (autoPlayArmed && prefs.autoPlayBest) {
        const nonDubVisible = allItems.filter((it) => it.visible && !it.info.isDubOnly);
        const nonLastNonDub = nonDubVisible.filter((it) => !it.info.isLastUsed);
        const onlyLastUsedSoFar = nonLastNonDub.length === 0 && nonDubVisible.length > 0;
        const bestForAutoPlay = pickGlobalBestItem(allItems, prefs.sort === "best-orig" ? "best-orig" : prefs.sort, true);
        if (bestForAutoPlay && bestForAutoPlay.a) {
          scheduleAutoPlaySettle(bestForAutoPlay.a, onlyLastUsedSoFar);
        }
      }
    });
  }

  // ── Settings → UI Stage (Exact UICustomizer Clean Design, Persistent Shell) ─
  const DEMO_STREAMS = [
    { res: "4K", resRank: 2160, resCls: "ssc-res-4k", sizeMB: 7178.24, sizeStr: "7.01 GB", rdTag: "RD+", isCached: true, specs: ["WEB-DL", "DV", "MKV"], ext: "MKV", audioCC: "us", subState: "yes", isDubOnly: false, tracker: "Wolfmax4k", seeds: 276, isLastUsed: false, fallbackTitle: "Stream" },
    { res: "1080p", resRank: 1080, resCls: "ssc-res-1080", sizeMB: 1290.24, sizeStr: "1.26 GB", rdTag: "RD+", isCached: true, specs: ["WEBRip", "MKV"], ext: "MKV", audioCC: "us", subState: "no", isDubOnly: false, tracker: "TorrentGalaxy", seeds: 81, isLastUsed: true, fallbackTitle: "Stream" },
    { res: "4K", resRank: 2160, resCls: "ssc-res-4k", sizeMB: 3328.0, sizeStr: "3.25 GB", rdTag: "RD+", isCached: true, specs: ["WEB-DL", "MKV"], ext: "MKV", audioCC: "ru", subState: "no", isDubOnly: true, tracker: "Rutor", seeds: 64, isLastUsed: false, fallbackTitle: "Stream" },
    { res: "360p", resRank: 360, resCls: "ssc-res-low", sizeMB: 151.74, sizeStr: "151.74 MB", rdTag: "RD+", isCached: true, specs: ["MP4"], ext: "MP4", audioCC: "us", subState: "no", isDubOnly: false, tracker: "ThePirateBay", seeds: 14, isLastUsed: false, fallbackTitle: "Stream" },
  ];

  const CHEVRON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
  const UI_NAV_ICON_SVG = `<svg viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"><rect x="64" y="64" width="160" height="160" rx="28"/><rect x="288" y="64" width="160" height="160" rx="28"/><rect x="64" y="288" width="160" height="160" rx="28"/><rect x="288" y="288" width="160" height="160" rx="28"/></svg>`;
  const DEFAULT_READOUT_TEXT = "Click any element inside the stream cards to hide or restore it.";

  const SETTINGS_CSS = `
    :host {
      display: block;
      width: 100%;
      margin-top: 20px;
      font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }
    .card {
      border-radius: 16px;
      background: var(--surface-background-color, rgba(255, 255, 255, 0.03));
      border: 1px solid rgba(255, 255, 255, 0.08);
      padding: 20px 22px;
      color: #f4f4f8;
    }
    .sec-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 12px;
      padding-bottom: 14px;
      margin-bottom: 16px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }
    .sec-title {
      font-size: 15px;
      font-weight: 700;
      color: #ffffff;
      letter-spacing: -0.01em;
    }
    .sec-sub {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.52);
    }
    .bar-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px 12px;
    }
    .bar-row + .bar-row { margin-top: 12px; }
    .label {
      font-size: 13px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.65);
    }

    .dd-wrap { position: relative; z-index: 40; }
    .dd-btn {
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-width: 195px;
      height: 38px;
      padding: 0 14px;
      border-radius: 999px;
      background: #141228;
      border: 1px solid rgba(167, 139, 250, 0.34);
      color: #ffffff;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
    }
    .dd-btn:hover, .dd-wrap.is-open .dd-btn, .dd-btn:focus-visible {
      border-color: rgba(167, 139, 250, 0.72);
      background: #191633;
      box-shadow: 0 0 0 2px rgba(123, 91, 245, 0.24);
      outline: none;
    }
    .dd-btn svg { width: 15px; height: 15px; opacity: 0.75; flex-shrink: 0; transition: transform 0.15s ease; }
    .dd-wrap.is-open .dd-btn svg { transform: rotate(180deg); }
    .dd-menu {
      display: none;
      position: absolute;
      top: calc(100% + 7px);
      left: 0;
      min-width: 245px;
      padding: 6px;
      border-radius: 14px;
      background: #16142c;
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.62);
      z-index: 100;
      flex-direction: column;
      gap: 3px;
    }
    .dd-wrap.is-open .dd-menu { display: flex; }
    .dd-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      padding: 9px 12px;
      border-radius: 10px;
      border: 0;
      background: transparent;
      color: rgba(255, 255, 255, 0.85);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      transition: background-color 0.12s ease, color 0.12s ease;
    }
    .dd-item:hover, .dd-item:focus-visible { background: rgba(255, 255, 255, 0.08); color: #ffffff; outline: none; }
    .dd-item.is-selected { background: rgba(123, 91, 245, 0.24); color: #ffffff; font-weight: 600; }

    .stat-pill {
      font-size: 12px;
      font-weight: 600;
      padding: 5px 11px;
      border-radius: 999px;
      background: rgba(123, 91, 245, 0.2);
      border: 1px solid rgba(167, 139, 250, 0.32);
      color: #ddd6fe;
    }
    .stat-pill.is-zero {
      background: rgba(255, 255, 255, 0.06);
      border-color: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.56);
    }
    .pill-btn {
      height: 34px;
      padding: 0 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: rgba(255, 255, 255, 0.88);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .pill-btn:hover, .pill-btn:focus-visible {
      background: rgba(255, 255, 255, 0.14);
      border-color: rgba(255, 255, 255, 0.24);
      outline: none;
    }
    .pill-btn:focus-visible { box-shadow: 0 0 0 2px rgba(167, 139, 250, 0.45); }
    .pill-btn.is-on {
      background: rgba(123, 91, 245, 0.24);
      border-color: rgba(167, 139, 250, 0.52);
      color: #ffffff;
    }

    .stage-shell {
      position: relative;
      z-index: 1;
      margin-top: 16px;
      border-radius: 14px;
      background: #0c0a1d;
      border: 1px solid rgba(255, 255, 255, 0.08);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .stage-body {
      padding: 22px 20px;
      display: flex;
      justify-content: center;
      background: radial-gradient(circle at 50% 18%, rgba(123, 91, 245, 0.08), transparent 58%), #0c0a1d;
    }
    .mock-panel {
      width: 100%;
      max-width: 420px;
      border-radius: 18px;
      background: rgba(24, 22, 42, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.08);
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.52);
      padding: 14px 14px 12px;
    }
    .mp-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 10px;
      margin-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      font-size: 13px;
      font-weight: 700;
      color: #fff;
    }
    .mp-tag {
      font-size: 10.5px;
      font-weight: 700;
      color: #ddd6fe;
      background: rgba(123, 91, 245, 0.2);
      border: 1px solid rgba(167, 139, 250, 0.32);
      padding: 2px 9px;
      border-radius: 999px;
    }
    .mp-grp {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: rgba(255, 255, 255, 0.42);
      margin-bottom: 8px;
    }
    .mp-row { margin-bottom: 6px; }
    .mp-row:last-child { margin-bottom: 0; }

    .hit {
      display: inline-flex;
      align-items: center;
      border-radius: 6px;
      cursor: pointer;
      outline: 1.5px solid transparent;
      outline-offset: 2px;
      transition: opacity 0.14s ease, outline-color 0.14s ease, background-color 0.14s ease;
    }
    .hit:hover, .hit:focus-visible {
      outline-color: rgba(167, 139, 250, 0.78);
      background-color: rgba(123, 91, 245, 0.16);
    }
    .hit.is-hidden {
      opacity: 0.32;
      outline: 1.5px dashed rgba(244, 63, 94, 0.82);
      outline-offset: 2px;
      background-color: rgba(244, 63, 94, 0.1);
    }
    .hit.is-hidden:hover, .hit.is-hidden:focus-visible {
      opacity: 0.62;
      outline-color: rgba(251, 113, 133, 0.95);
      background-color: rgba(244, 63, 94, 0.18);
    }

    .stage-bar {
      height: 38px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 16px;
      background: rgba(10, 9, 24, 0.94);
      border-top: 1px solid rgba(255, 255, 255, 0.07);
      font-size: 12.5px;
      color: rgba(255, 255, 255, 0.62);
    }
    .stage-readout { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .stage-readout.is-active { color: #e9e5ff; font-weight: 600; }
    .stage-live-tag { flex-shrink: 0; font-size: 11.5px; color: rgba(255, 255, 255, 0.45); }

    .hidden-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
      font-size: 12.5px;
      color: rgba(255, 255, 255, 0.56);
    }
    .hidden-bar:empty { display: none; }
    .h-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 11px;
      border-radius: 999px;
      background: rgba(244, 63, 94, 0.16);
      border: 1px solid rgba(244, 63, 94, 0.4);
      color: #fecdd3;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease;
    }
    .h-chip:hover, .h-chip:focus-visible { background: rgba(244, 63, 94, 0.28); color: #fff; outline: none; }
    .foot-note {
      margin-top: 12px;
      font-size: 12.5px;
      color: rgba(255, 255, 255, 0.48);
    }
    .foot-note b { color: rgba(255, 255, 255, 0.82); }
    ${STREAM_CSS}
  `;

  function syncSettingsDropdowns(shadow) {
    if (!shadow) return;
    const presetWrap = shadow.getElementById("sscDdPresetWrap");
    const sortWrap = shadow.getElementById("sscDdSortWrap");
    if (presetWrap) {
      presetWrap.classList.toggle("is-open", openMenu === "preset");
      presetWrap.querySelector(".dd-btn")?.setAttribute("aria-expanded", openMenu === "preset" ? "true" : "false");
    }
    if (sortWrap) {
      sortWrap.classList.toggle("is-open", openMenu === "sort");
      sortWrap.querySelector(".dd-btn")?.setAttribute("aria-expanded", openMenu === "sort" ? "true" : "false");
    }
  }

  function updateSettingsStageContent(shadow) {
    if (!shadow) return;
    const hiddenKeys = Object.keys(FIELD_LABELS).filter((k) => prefs.hiddenFields[k]);
    const totalFields = Object.keys(FIELD_LABELS).length;
    const curPreset = PRESET_OPTIONS.find((p) => p.id === prefs.preset) || PRESET_OPTIONS[0];
    const curSort = SORT_OPTIONS.find((s) => s.id === prefs.sort) || SORT_OPTIONS[0];

    const presetLabel = shadow.getElementById("sscPresetLabel");
    if (presetLabel) presetLabel.textContent = curPreset.label;
    const sortLabel = shadow.getElementById("sscSortLabel");
    if (sortLabel) sortLabel.textContent = curSort.label;

    shadow.querySelectorAll("[data-preset]").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.preset === prefs.preset);
    });
    shadow.querySelectorAll("[data-sort]").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.sort === prefs.sort);
    });

    const statPill = shadow.getElementById("sscStatPill");
    if (statPill) {
      statPill.textContent = `${hiddenKeys.length} of ${totalFields} hidden`;
      statPill.classList.toggle("is-zero", hiddenKeys.length === 0);
    }

    shadow.getElementById("sscAutoPlayBtn")?.classList.toggle("is-on", Boolean(prefs.autoPlayBest));
    shadow.getElementById("sscOrigAudioBtn")?.classList.toggle("is-on", Boolean(prefs.autoOriginalAudio));
    shadow.getElementById("sscArSubBtn")?.classList.toggle("is-on", Boolean(prefs.autoArabicSub));
    shadow.getElementById("sscHideDubBtn")?.classList.toggle("is-on", Boolean(prefs.hideDubOnly));
    shadow.getElementById("sscHideLowBtn")?.classList.toggle("is-on", Boolean(prefs.hideLowRes));

    const list = DEMO_STREAMS
      .filter((s) => !(prefs.hideLowRes && s.resRank < 720) && !(prefs.hideDubOnly && s.isDubOnly))
      .map((info, idx) => ({ info, idx }))
      .sort((x, y) => sortStreamsComparator(x, y, prefs.sort))
      .map((x) => x.info);

    const sortTag =
      prefs.sort === "best-orig" ? "Best + Original" :
      prefs.sort === "size-desc" ? "Size ↓" :
      prefs.sort === "size-asc" ? "Size ↑" : "Quality ↓";

    const mpTag = shadow.getElementById("sscMpTag");
    if (mpTag) mpTag.textContent = sortTag;
    const mpGrp = shadow.getElementById("sscMpGrp");
    if (mpGrp) mpGrp.textContent = `TORRENTIO RD · ${list.length} STREAMS`;

    const mpRows = shadow.getElementById("sscMpRows");
    if (mpRows) {
      mpRows.innerHTML = list
        .map((s, i) => `<div class="mp-row">${renderCardHTML(s, prefs, true, i === 0 && prefs.sort === "best-orig" && !s.isDubOnly)}</div>`)
        .join("");
    }

    const hiddenBar = shadow.getElementById("sscHiddenBar");
    if (hiddenBar) {
      hiddenBar.innerHTML = hiddenKeys.length
        ? `<span>Hidden in Streams:</span>${hiddenKeys.map((k) => `<button type="button" class="h-chip" data-restore="${k}">${esc(FIELD_LABELS[k])} ×</button>`).join("")}`
        : "";
    }

    syncSettingsDropdowns(shadow);
  }

  function mountSettingsStage(host) {
    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

    if (!shadow.getElementById("sscShellCard")) {
      shadow.innerHTML = `<style>${SETTINGS_CSS}</style>
        <div class="card" id="sscShellCard">
          <div class="sec-head">
            <span class="sec-title">Smart Stream Cleaner</span>
            <span class="sec-sub">Stream card layout, quality ranking &amp; instant playback</span>
          </div>

          <div class="bar-row">
            <span class="label">Streams Style</span>
            <div class="dd-wrap" id="sscDdPresetWrap">
              <button type="button" class="dd-btn" data-dd="preset" aria-haspopup="listbox" aria-expanded="false"><span id="sscPresetLabel"></span>${CHEVRON_SVG}</button>
              <div class="dd-menu" role="listbox">
                ${PRESET_OPTIONS.map((p) => `<button type="button" class="dd-item" data-preset="${p.id}">${esc(p.label)}</button>`).join("")}
              </div>
            </div>

            <span class="label">Sort</span>
            <div class="dd-wrap" id="sscDdSortWrap">
              <button type="button" class="dd-btn" data-dd="sort" aria-haspopup="listbox" aria-expanded="false"><span id="sscSortLabel"></span>${CHEVRON_SVG}</button>
              <div class="dd-menu" role="listbox">
                ${SORT_OPTIONS.map((s) => `<button type="button" class="dd-item" data-sort="${s.id}">${esc(s.label)}</button>`).join("")}
              </div>
            </div>

            <span class="stat-pill" id="sscStatPill"></span>
          </div>

          <div class="bar-row">
            <button type="button" class="pill-btn" id="sscAutoPlayBtn" title="Click an episode to immediately play the #1 Best stream (Shift+Click to view all streams)">Auto-Play Best</button>
            <button type="button" class="pill-btn" id="sscOrigAudioBtn">Auto Original Audio</button>
            <button type="button" class="pill-btn" id="sscArSubBtn">Auto Arabic Sub #1</button>
            <button type="button" class="pill-btn" id="sscHideDubBtn">Hide Dub-Only</button>
            <button type="button" class="pill-btn" id="sscHideLowBtn">Hide &lt; 720p</button>
            <button type="button" class="pill-btn" id="sscResetBtn">Reset</button>
          </div>

          <div class="stage-shell">
            <div class="stage-body" id="sscStageBody">
              <div class="mock-panel">
                <div class="mp-hd">
                  <span>‹ S1 E1 · The Boy Who Lived</span>
                  <span class="mp-tag" id="sscMpTag"></span>
                </div>
                <div class="mp-grp" id="sscMpGrp"></div>
                <div id="sscMpRows"></div>
              </div>
            </div>
            <div class="stage-bar">
              <span class="stage-readout" id="sscReadout">${DEFAULT_READOUT_TEXT}</span>
              <span class="stage-live-tag">Applies live</span>
            </div>
          </div>

          <div class="hidden-bar" id="sscHiddenBar"></div>

          <div class="foot-note">Disabling <b>Smart Stream Cleaner</b> in Plugins immediately restores Stremio's default stream list.</div>
        </div>`;

      // Visual/filter updates NEVER mutate global Stremio account audio/sub settings!
      const applyVisualUpdate = () => {
        savePrefs(prefs);
        updateSettingsStageContent(shadow);
        processAllStreamLists(true);
      };

      // Delegated click handler inside Shadow DOM (persistent, preserves focus smoothly!)
      shadow.addEventListener("click", (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;

        const ddBtn = target.closest("[data-dd]");
        if (ddBtn) {
          e.preventDefault();
          e.stopPropagation();
          const which = ddBtn.dataset.dd;
          openMenu = openMenu === which ? null : which;
          syncSettingsDropdowns(shadow);
          return;
        }

        const presetBtn = target.closest("[data-preset]");
        if (presetBtn) {
          e.preventDefault();
          e.stopPropagation();
          prefs.preset = presetBtn.dataset.preset || "1";
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        const sortBtn = target.closest("[data-sort]");
        if (sortBtn) {
          e.preventDefault();
          e.stopPropagation();
          prefs.sort = sortBtn.dataset.sort || "best-orig";
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        if (target.closest("#sscAutoPlayBtn")) {
          prefs.autoPlayBest = !prefs.autoPlayBest;
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        if (target.closest("#sscOrigAudioBtn")) {
          prefs.autoOriginalAudio = !prefs.autoOriginalAudio;
          openMenu = null;
          applyVisualUpdate();
          if (prefs.autoOriginalAudio && currentOrigLang.verified && currentOrigLang.iso3) {
            lastAppliedLangSig = "";
            void applyStremioAudioAndArabicSubPrefs(currentOrigLang.iso3, { audio: true, sub: false, force: true });
          }
          return;
        }

        if (target.closest("#sscArSubBtn")) {
          prefs.autoArabicSub = !prefs.autoArabicSub;
          openMenu = null;
          applyVisualUpdate();
          if (prefs.autoArabicSub) {
            lastAppliedLangSig = "";
            void applyStremioAudioAndArabicSubPrefs("", { audio: false, sub: true, force: true });
          }
          return;
        }

        if (target.closest("#sscHideDubBtn")) {
          prefs.hideDubOnly = !prefs.hideDubOnly;
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        if (target.closest("#sscHideLowBtn")) {
          prefs.hideLowRes = !prefs.hideLowRes;
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        if (target.closest("#sscResetBtn")) {
          prefs = cloneDefaults();
          openMenu = null;
          applyVisualUpdate();
          return;
        }

        const hit = target.closest(".hit[data-field]");
        if (hit) {
          e.preventDefault();
          e.stopPropagation();
          const f = hit.dataset.field;
          if (f) {
            openMenu = null;
            prefs.hiddenFields[f] = !prefs.hiddenFields[f];
            applyVisualUpdate();
            const readout = shadow.getElementById("sscReadout");
            if (readout) {
              const lbl = FIELD_LABELS[f] || f;
              readout.textContent = `${lbl} — Click to ${prefs.hiddenFields[f] ? "restore" : "hide"}`;
              readout.classList.add("is-active");
            }
          }
          return;
        }

        const restoreChip = target.closest(".h-chip[data-restore]");
        if (restoreChip) {
          e.preventDefault();
          e.stopPropagation();
          const f = restoreChip.dataset.restore;
          if (f) {
            prefs.hiddenFields[f] = false;
            applyVisualUpdate();
          }
          return;
        }

        if (openMenu && !target.closest(".dd-wrap")) {
          openMenu = null;
          syncSettingsDropdowns(shadow);
        }
      });

      // Keyboard toggle support on interactive .hit targets inside preview stage
      shadow.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const target = e.target;
        if (!(target instanceof Element)) return;
        const hit = target.closest(".hit[data-field]");
        if (!hit) return;
        e.preventDefault();
        hit.click();
      });

      // Smooth delegated hover readout
      const stageBody = shadow.getElementById("sscStageBody");
      if (stageBody) {
        stageBody.addEventListener("pointerover", (e) => {
          const target = e.target;
          if (!(target instanceof Element)) return;
          const hit = target.closest(".hit[data-field]");
          const readout = shadow.getElementById("sscReadout");
          if (!readout) return;
          if (hit) {
            const f = hit.dataset.field || "";
            const lbl = FIELD_LABELS[f] || f;
            readout.textContent = `${lbl} — Click to ${prefs.hiddenFields[f] ? "restore" : "hide"}`;
            readout.classList.add("is-active");
          } else {
            readout.textContent = DEFAULT_READOUT_TEXT;
            readout.classList.remove("is-active");
          }
        });
        stageBody.addEventListener("pointerleave", () => {
          const readout = shadow.getElementById("sscReadout");
          if (!readout) return;
          readout.textContent = DEFAULT_READOUT_TEXT;
          readout.classList.remove("is-active");
        });
      }
    }

    updateSettingsStageContent(shadow);
  }

  function getSelectedSidebarClass() {
    const navLinks = document.querySelectorAll('[class*="settings-content-"] > nav a');
    for (const a of navLinks) {
      for (const c of a.classList) {
        if (c.startsWith("selected-")) return c;
      }
    }
    return "selected-S7SeK";
  }

  function replaceSvgWithUiIcon(link, selector) {
    const oldSvg = link.querySelector(selector) || link.querySelector("svg");
    if (!oldSvg) return;
    const iconClass = oldSvg.getAttribute("class") || "";
    const wrap = document.createElement("div");
    wrap.innerHTML = UI_NAV_ICON_SVG;
    const nextSvg = wrap.firstElementChild;
    if (nextSvg) {
      if (iconClass) nextSvg.setAttribute("class", iconClass);
      oldSvg.replaceWith(nextSvg);
    }
  }

  let uicDeferCount = 0;

  function ensureUiCategory() {
    const enhancedPage = document.getElementById("enhanced");
    if (!enhancedPage) return null;

    ensureUiRouteStyle();

    // If UICustomizer is loaded and hasn't mounted the shared UI category yet, yield briefly so it mounts first
    let cat = enhancedPage.querySelector(`.enhanced-category[data-category="${CATEGORY_KEY}"]`);
    if (!cat && typeof window.__imberioUICustomizerCleanup === "function" && uicDeferCount < 3) {
      uicDeferCount += 1;
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => {
        if (!destroyed) syncSettingsUI();
      }, 100);
      return null;
    }
    uicDeferCount = 0;

    // 1. Desktop sidebar nav item (only inject if missing; never overwrite UICustomizer's!)
    const nav = document.querySelector('[class*="settings-content-"] > nav');
    const prefsGroup = nav?.querySelector('a[href="#/settings/integrations"]')?.closest('div[class*="group-"]');
    if (prefsGroup && !prefsGroup.querySelector(`a[data-enhanced-item="${CATEGORY_KEY}"]`)) {
      const shortcutsLink =
        prefsGroup.querySelector('a[data-enhanced-moved="shortcuts"]') ||
        prefsGroup.querySelector('a[href="#/settings/shortcuts"]');
      const sample =
        shortcutsLink ||
        prefsGroup.querySelector('a[href="#/settings/integrations"]') ||
        prefsGroup.querySelector("a");
      if (sample) {
        const link = sample.cloneNode(true);
        link.className = Array.from(sample.classList).filter((c) => !c.startsWith("selected-")).join(" ");
        link.removeAttribute("data-enhanced-moved");
        link.removeAttribute("title");
        link.setAttribute("tabindex", "0");
        link.setAttribute("href", `#/settings/enhanced/${CATEGORY_KEY}`);
        link.setAttribute("data-enhanced-item", CATEGORY_KEY);
        link.setAttribute(FALLBACK_NAV_ATTR, "desktop");
        replaceSvgWithUiIcon(link, "svg");
        const labelDiv = link.querySelector("div");
        if (labelDiv) labelDiv.textContent = "UI";
        if (shortcutsLink) shortcutsLink.insertAdjacentElement("afterend", link);
        else prefsGroup.appendChild(link);
      }
    }

    // 2. Narrow / Hub card support (if [class*="hub-"] exists and has no UI card yet)
    const hub = document.querySelector('[class*="settings-content-"] [class*="hub-"]');
    const prefsCard = hub?.querySelector('a[href="#/settings/integrations"]')?.closest('div[class*="card-"]');
    if (prefsCard && !prefsCard.querySelector(`a[data-enhanced-item="${CATEGORY_KEY}"]`)) {
      const shortcutsLink =
        prefsCard.querySelector('a[data-enhanced-moved="shortcuts"]') ||
        prefsCard.querySelector('a[href="#/settings/shortcuts"]');
      const sample =
        shortcutsLink ||
        prefsCard.querySelector('a[href="#/settings/integrations"]') ||
        prefsCard.querySelector("a");
      if (sample) {
        const link = sample.cloneNode(true);
        link.className = Array.from(sample.classList).filter((c) => !c.startsWith("selected-")).join(" ");
        link.removeAttribute("data-enhanced-moved");
        link.setAttribute("tabindex", "0");
        link.setAttribute("href", `#/settings/enhanced/${CATEGORY_KEY}`);
        link.setAttribute("data-enhanced-item", CATEGORY_KEY);
        link.setAttribute("title", "UI");
        link.setAttribute(FALLBACK_NAV_ATTR, "hub");
        replaceSvgWithUiIcon(link, 'svg[class*="icon-"]');
        const titleEl = link.querySelector('div[class*="title-"]');
        if (titleEl) titleEl.textContent = "UI";
        const summaryEl = link.querySelector('div[class*="summary-"]');
        if (summaryEl) summaryEl.textContent = "Customize stream list style and UI elements";
        if (shortcutsLink) shortcutsLink.insertAdjacentElement("afterend", link);
        else prefsCard.appendChild(link);
      }
    }

    // 3. Shared .enhanced-category[data-category="ui"] (reuse existing; never tag whole category for SSC deletion!)
    cat = enhancedPage.querySelector(`.enhanced-category[data-category="${CATEGORY_KEY}"]`);
    if (!cat) {
      cat = document.createElement("div");
      cat.className = "enhanced-category";
      cat.setAttribute("data-category", CATEGORY_KEY);
      cat.setAttribute(SHARED_UI_ATTR, "1");
      const heading = document.createElement("div");
      heading.className = "enhanced-category-heading";
      const h2 = document.createElement("h2");
      h2.className = "enhanced-category-title";
      h2.textContent = "UI";
      heading.appendChild(h2);
      cat.appendChild(heading);
      enhancedPage.appendChild(cat);
    }

    // 4. Keep route active & highlighted when visiting #/settings/enhanced/ui even if UICustomizer is disabled
    if (/^#\/settings\/enhanced\/ui(?:[/?]|$)/i.test(location.hash || "")) {
      const content = document.querySelector('[class*="settings-content-"]');
      if (content && !content.classList.contains("enhanced-open")) content.classList.add("enhanced-open");
      if (enhancedPage.getAttribute("data-show") !== CATEGORY_KEY) {
        enhancedPage.setAttribute("data-show", CATEGORY_KEY);
      }
      const selCls = getSelectedSidebarClass();
      document.querySelectorAll('[class*="settings-content-"] > nav a').forEach((a) => {
        const shouldSelect = a.getAttribute("data-enhanced-item") === CATEGORY_KEY;
        if (a.classList.contains(selCls) !== shouldSelect) {
          a.classList.toggle(selCls, shouldSelect);
        }
      });
    }

    return cat;
  }

  function syncSettingsUI() {
    if (destroyed) return;
    if (!String(location.hash || "").startsWith("#/settings")) return;

    const cat = ensureUiCategory();
    if (!cat) return;

    let host = cat.querySelector(`#${SETTINGS_HOST_ID}`);
    if (!host) {
      host = document.createElement("div");
      host.id = SETTINGS_HOST_ID;
      cat.appendChild(host);
      mountSettingsStage(host);
    }
  }

  // ── Lifecycle (Synchronous Pre-Paint Stream Transform = ZERO Flash!) ──────
  let settingsTimer = 0;
  function scheduleSettingsScan() {
    if (destroyed) return;
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      if (!destroyed) syncSettingsUI();
    }, 60);
  }

  let inSyncPass = false;
  function runStreamPassNow() {
    if (inSyncPass || destroyed) return;
    inSyncPass = true;
    try {
      ensureStreamStyle();
      processAllStreamLists(false);
    } finally {
      inSyncPass = false;
    }
  }

  const onHash = () => {
    if (destroyed) return;
    const prevHash = lastHash;
    const nextHash = String(location.hash || "");
    lastHash = nextHash;

    if (openMenu) {
      openMenu = null;
      const host = document.getElementById(SETTINGS_HOST_ID);
      if (host?.shadowRoot) syncSettingsDropdowns(host.shadowRoot);
    }

    // Never auto-play when returning Back from the video player or entering the player!
    if (/^#\/player(\/|$)/i.test(prevHash) || /^#\/player(\/|$)/i.test(nextHash)) {
      disarmAutoPlay();
    }

    if (/^#\/player(\/|$)/i.test(nextHash)) {
      void syncPlayerOriginalLanguage();
    } else {
      void syncOriginalLanguageAndStremioPrefs();
    }

    runStreamPassNow();
    scheduleSettingsScan();
  };

  const onEpisodeClick = (e) => {
    if (!prefs.autoPlayBest || destroyed) return;
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^#\/(detail|metadetails)\//i.test(location.hash || "")) return;
    if (document.documentElement.classList.contains("imberio-route-modal-active")) return;
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;
    const epRow = target.closest('[class*="details-"] [class*="panel-"] [class*="video-"]');
    if (!epRow) return;
    // Exclude episode action icons, watched checkmarks, menus, buttons, and bare #/detail/ links
    if (target.closest('a[href="#/detail/"]')) return;
    const blockedEl = target.closest(
      'button, [role="button"], [class*="watched"], [class*="check"], [class*="mark"], [class*="comment"], [class*="menu-"], [class*="context-"], [class*="more-"]'
    );
    if (blockedEl && blockedEl !== epRow) return;
    if (/\bUPCOMING\b/i.test(epRow.textContent || "")) return;

    autoPlayArmed = true;
    autoPlayArmedAt = Date.now();
    autoPlayFirstStreamAt = 0;
    autoPlayCandidateAnchor = null;
    const titleEl = epRow.querySelector('[class*="title-"]');
    showAutoPlayVeil(titleEl ? titleEl.textContent.trim() : "Starting best stream…");
  };

  const onKeyDown = (e) => {
    if (destroyed || e.key !== "Escape") return;
    if (autoPlayArmed) {
      e.preventDefault();
      e.stopPropagation();
      disarmAutoPlay();
      return;
    }
    if (openMenu) {
      e.preventDefault();
      e.stopPropagation();
      const prevMenu = openMenu;
      openMenu = null;
      const host = document.getElementById(SETTINGS_HOST_ID);
      const shadow = host?.shadowRoot;
      if (shadow) {
        syncSettingsDropdowns(shadow);
        const btn = shadow.querySelector(`[data-dd="${prevMenu}"]`);
        if (btn && typeof btn.focus === "function") btn.focus();
      }
    }
  };

  const onDocClick = (e) => {
    if (destroyed || !openMenu) return;
    const host = document.getElementById(SETTINGS_HOST_ID);
    const shadow = host?.shadowRoot;
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    const activeWrap = shadow?.getElementById(openMenu === "preset" ? "sscDdPresetWrap" : "sscDdSortWrap");
    if (activeWrap && path.includes(activeWrap)) return;
    openMenu = null;
    if (shadow) syncSettingsDropdowns(shadow);
  };

  const onPluginsChanged = (e) => {
    const detail = e && e.detail;
    if (detail && detail.pluginName === PLUGIN_FILENAME && detail.loaded === false) {
      cleanup();
    }
  };

  let observerStarted = false;
  const mo = new MutationObserver(() => {
    if (inSyncPass || destroyed) return;
    const h = location.hash || "";
    if (/^#\/(detail|metadetails)\//i.test(h)) {
      // Runs synchronously in microtask BEFORE browser paints -> 0ms flash!
      runStreamPassNow();
    } else if (/^#\/settings/i.test(h)) {
      scheduleSettingsScan();
    }
  });

  function startObserver() {
    if (destroyed || observerStarted || !document.body) return;
    observerStarted = true;
    mo.observe(document.body, { childList: true, subtree: true });
    ensureStreamStyle();
    runStreamPassNow();
    scheduleSettingsScan();
  }

  const onDomReady = () => {
    startObserver();
  };

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    openMenu = null;
    disarmAutoPlay();
    detachPlayerTrackListeners();
    clearTimeout(settingsTimer);
    clearTimeout(origLangRetryTimer);
    clearInterval(playerInterval);
    settingsTimer = 0;
    origLangRetryTimer = 0;

    window.removeEventListener("hashchange", onHash);
    window.removeEventListener("imberio:plugins-changed", onPluginsChanged);
    document.removeEventListener("DOMContentLoaded", onDomReady);
    document.removeEventListener("click", onEpisodeClick, true);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onKeyDown, true);
    try { mo.disconnect(); } catch {}

    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ROUTE_STYLE_ID)?.remove();
    document.getElementById(VEIL_ID)?.remove();
    document.documentElement.removeAttribute("data-ssc-autoplaying");

    document.querySelectorAll(".ssc-card").forEach((n) => n.remove());
    document.querySelectorAll("a[data-ssc-cleaned], a[data-ssc-raw], a[data-ssc-href], a[data-ssc-preset]").forEach((a) => {
      a.removeAttribute("data-ssc-cleaned");
      a.removeAttribute("data-ssc-preset");
      delete a.dataset.sscSig;
      delete a.dataset.sscRaw;
      delete a.dataset.sscHref;
    });
    document.querySelectorAll('[data-ssc-hidden="1"]').forEach((el) => el.removeAttribute("data-ssc-hidden"));
    document.querySelectorAll('[data-ssc-list="1"]').forEach((p) => {
      p.removeAttribute("data-ssc-list");
      Array.from(p.children).forEach((c) => { c.style.order = ""; });
    });

    // Remove SSC settings host, and ONLY remove shared UI category & nav links if NO other host exists inside it
    document.getElementById(SETTINGS_HOST_ID)?.remove();
    const uiCat = document.querySelector(`#enhanced .enhanced-category[data-category="${CATEGORY_KEY}"]`);
    const hasOtherHost = Boolean(
      uiCat &&
      Array.from(uiCat.children).some((ch) => ch.id !== SETTINGS_HOST_ID && !ch.classList.contains("enhanced-category-heading"))
    );
    if (!hasOtherHost) {
      uiCat?.remove();
      document.querySelectorAll(`[${FALLBACK_NAV_ATTR}]`).forEach((el) => el.remove());
      if (/^#\/settings\/enhanced\/ui(?:[/?]|$)/i.test(location.hash || "")) {
        location.hash = "#/settings/enhanced/plugins";
      }
    }

    if (window.__imberioSscCleanup === cleanup) {
      delete window.__imberioSscCleanup;
    }
  }

  Object.defineProperty(cleanup, "_internals", {
    value: {
      parseStreamText,
      inferLanguageFromMeta,
      parseDetailRoute,
      metaMatchesRoute,
      extractNativeStreamText,
      LANG_DEFS,
    },
    enumerable: false,
  });
  window.__imberioSscCleanup = cleanup;

  window.addEventListener("hashchange", onHash);
  window.addEventListener("imberio:plugins-changed", onPluginsChanged);
  document.addEventListener("click", onEpisodeClick, true);
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKeyDown, true);

  // Inject pre-hide CSS immediately on boot so raw stream rows NEVER flash before first paint!
  ensureStreamStyle();

  if (document.body) {
    startObserver();
  } else {
    document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
  }

  const playerInterval = setInterval(enforcePlayerTracks, 2000);
  if (/^#\/player(\/|$)/i.test(location.hash || "")) {
    void syncPlayerOriginalLanguage();
  } else {
    void syncOriginalLanguageAndStremioPrefs();
  }
  runStreamPassNow();
  scheduleSettingsScan();
})();

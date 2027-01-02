import { existsSync, readdirSync } from "fs";
import { basename, join } from "path";
import { BUILD_META, CHANNEL, FILE_EXTENSIONS, STORAGE_KEYS } from "../../../constants";
import Properties from "../../../core/Properties";
import Updater from "../../../core/Updater";
import ExtractMetaData from "../../../utils/ExtractMetaData";
import { getLogger } from "../../../utils/logger";
import { onPendingPluginUpdatesChanged } from "../mod/pluginUpdateBadge";
import { findAllNavbarAnchors, findVisibleNavbarAnchor, onNavbarChange } from "./navbarAnchor";
import { pushEscLayer, removeEscLayer } from "../escKeyManager";

const logger = getLogger("NotificationsBell");

const BELL_WRAP_ID = "imberio-notif-bell-wrap";
const POPOVER_HOST_ID = "imberio-notif-popover-host";
const STYLE_ID = "imberio-notif-bell-css";

const STORAGE_FEED = "imberio_notif_feed_v1";
const STORAGE_KNOWN_PLUGINS = "imberio_notif_known_plugins_v1";
const STORAGE_DISMISSED = "imberio_notif_dismissed_v1";
const POLL_INTERVAL_MS = 60_000;
const MAX_FEED_ITEMS = 30;

type NotifTab = "plugins" | "updates";

interface PluginNotifItem {
    id: string;
    tab: "plugins";
    fileName: string;
    name: string;
    version: string;
    description: string;
    author: string;
    ts: number;
    unread: boolean;
}

interface UpdateNotifItem {
    id: string;
    tab: "updates";
    kind: "app" | "plugin";
    name: string;
    fromVersion: string;
    toVersion: string;
    note: string;
    ts: number;
    unread: boolean;
}

type NotifItem = PluginNotifItem | UpdateNotifItem;

interface RegistryPlugin {
    name?: string;
    author?: string;
    description?: string;
    version?: string;
    download?: string;
    repo?: string;
}

const ICON_BELL = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;
const ICON_PUZZLE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/></svg>`;

let initialized = false;
let popoverOpen = false;
let activeTab: NotifTab = "plugins";
let feed: NotifItem[] = [];
let dismissedIds: Set<string> = new Set();
let pollInFlight = false;
let lastPollAt = 0;

function escapeHtml(text: string): string {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function compareSemver(a: string, b: string): number {
    const pa = String(a || "0").replace(/^v/i, "").split(/[^0-9]+/).filter(Boolean).map(Number);
    const pb = String(b || "0").replace(/^v/i, "").split(/[^0-9]+/).filter(Boolean).map(Number);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const na = pa[i] || 0;
        const nb = pb[i] || 0;
        if (na > nb) return 1;
        if (na < nb) return -1;
    }
    return 0;
}

function formatRelativeTime(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "Just now";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
}

function loadFeed(): NotifItem[] {
    try {
        const raw = localStorage.getItem(STORAGE_FEED);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveFeed(): void {
    try {
        const trimmed = feed
            .sort((a, b) => b.ts - a.ts)
            .slice(0, MAX_FEED_ITEMS);
        feed = trimmed;
        localStorage.setItem(STORAGE_FEED, JSON.stringify(trimmed));
    } catch {
        // ignore storage errors
    }
}

function loadKnownPlugins(): string[] | null {
    try {
        const raw = localStorage.getItem(STORAGE_KNOWN_PLUGINS);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function saveKnownPlugins(fileNames: string[]): void {
    try {
        localStorage.setItem(STORAGE_KNOWN_PLUGINS, JSON.stringify(Array.from(new Set(fileNames))));
    } catch {
        // ignore
    }
}

let installedPluginsCache: Map<string, { name: string; version: string }> | null = null;
let installedPluginsCachedAt = 0;

function invalidateInstalledPluginsCache(): void {
    installedPluginsCache = null;
    installedPluginsCachedAt = 0;
}

function getInstalledPluginsMap(): Map<string, { name: string; version: string }> {
    if (installedPluginsCache && Date.now() - installedPluginsCachedAt < 60_000) {
        return installedPluginsCache;
    }
    const map = new Map<string, { name: string; version: string }>();
    try {
        if (!existsSync(Properties.pluginsPath)) return map;
        const files = readdirSync(Properties.pluginsPath).filter((f) => f.endsWith(FILE_EXTENSIONS.PLUGIN));
        for (const fileName of files) {
            const meta = ExtractMetaData.extractMetadataFromFile(join(Properties.pluginsPath, fileName));
            if (meta) {
                map.set(fileName, {
                    name: meta.name || fileName.replace(/\.plugin\.js$/i, ""),
                    version: meta.version || "0.0.0",
                });
            }
        }
    } catch {
        // ignore
    }
    installedPluginsCache = map;
    installedPluginsCachedAt = Date.now();
    return map;
}

function loadDismissed(): Set<string> {
    try {
        const raw = localStorage.getItem(STORAGE_DISMISSED);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : []);
    } catch {
        return new Set();
    }
}

function saveDismissed(): void {
    try {
        const arr = Array.from(dismissedIds).slice(-200);
        dismissedIds = new Set(arr);
        localStorage.setItem(STORAGE_DISMISSED, JSON.stringify(arr));
    } catch {
        // ignore
    }
}

function upsertNotif(item: NotifItem): boolean {
    if (dismissedIds.has(item.id) || feed.some((x) => x.id === item.id)) return false;
    feed.unshift(item);
    return true;
}

function isAutoUpdateCheckEnabled(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP) !== "false";
    } catch {
        return true;
    }
}

function getUnreadCount(): number {
    return feed.reduce((acc, item) => acc + (item.unread ? 1 : 0), 0);
}

function injectBellStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        .imberio-bell-wrap,
        [data-imberio-bell-wrap="1"] {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex: 0 0 auto;
            margin-right: 2px;
        }
        .imberio-bell-btn {
            position: relative;
            width: 34px;
            height: 34px;
            padding: 0;
            border: 0;
            border-radius: 50%;
            background: transparent;
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            outline: none;
            transition: background-color 150ms ease, transform 120ms ease;
        }
        .imberio-bell-btn svg {
            opacity: 0.36;
            transition: opacity 150ms ease;
        }
        .imberio-bell-btn:hover,
        .imberio-bell-btn.open {
            background: var(--surface-background-color, rgba(255, 255, 255, 0.07));
        }
        .imberio-bell-btn:hover svg,
        .imberio-bell-btn.open svg {
            opacity: 0.8;
        }
        .imberio-bell-btn:active {
            transform: scale(0.95);
        }
        .imberio-bell-dot {
            position: absolute;
            top: 6px;
            right: 6px;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #7b5bf5;
            box-shadow: 0 0 0 2px #121024, 0 0 8px rgba(123, 91, 245, 0.75);
            display: none;
            animation: imberioBellPulse 2s ease-in-out infinite;
        }
        .imberio-bell-dot.show {
            display: block;
        }
        @keyframes imberioBellPulse {
            0%, 100% { transform: scale(1); opacity: 1; }
            50% { transform: scale(1.22); opacity: 0.72; }
        }
    `;
    (document.head || document.documentElement).appendChild(style);
}

function findStreakNode(anchor: HTMLElement): HTMLElement | null {
    const byId = anchor.querySelector<HTMLElement>('[id*="streak" i], [class*="streak" i], [data-tvt-streak]');
    if (byId && byId.parentElement === anchor) return byId;
    for (let i = 0; i < anchor.children.length; i++) {
        const child = anchor.children[i] as HTMLElement;
        if (child.getAttribute("data-imberio-bell-wrap") === "1" || child.id === BELL_WRAP_ID) continue;
        if (child.querySelector('[id*="streak" i], [class*="streak" i], [data-tvt-streak]')) {
            return child;
        }
    }
    return null;
}

function hasActiveNotifications(): boolean {
    return feed.length > 0;
}

function forceDismissPopover(): void {
    popoverOpen = false;
    removeEscLayer("notifications-popover");
    document.getElementById(POPOVER_HOST_ID)?.remove();
}

function removeAllBellWraps(): void {
    document.querySelectorAll(`[data-imberio-bell-wrap="1"], #${BELL_WRAP_ID}`).forEach((el) => el.remove());
}

function mountBellButton(): void {
    if (!hasActiveNotifications()) {
        forceDismissPopover();
        removeAllBellWraps();
        return;
    }

    injectBellStyles();
    const anchors = findAllNavbarAnchors();
    if (anchors.length === 0) return;

    const visibleAnchor = findVisibleNavbarAnchor() || anchors[0];

    for (const anchor of anchors) {
        let wrap = anchor.querySelector<HTMLElement>(`:scope > [data-imberio-bell-wrap="1"]`);
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "imberio-bell-wrap";
            wrap.setAttribute("data-imberio-bell-wrap", "1");
            wrap.setAttribute("data-imberio-bell", "wrap");
            wrap.innerHTML = `
                <button type="button" class="imberio-bell-btn" data-imberio-bell="btn" aria-label="Notifications">
                    ${ICON_BELL}
                    <span class="imberio-bell-dot" data-imberio-bell="dot"></span>
                </button>
            `;
            const btn = wrap.querySelector<HTMLButtonElement>(".imberio-bell-btn");
            btn?.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                togglePopover();
            });
            const streakEl = findStreakNode(anchor);
            if (streakEl) {
                anchor.insertBefore(wrap, streakEl);
            } else {
                const pluginUpd = anchor.querySelector<HTMLElement>(`[data-imberio-pupd-wrap="1"], #imberio-plugin-upd-wrap`);
                if (pluginUpd && pluginUpd.nextSibling) {
                    anchor.insertBefore(wrap, pluginUpd.nextSibling);
                } else {
                    anchor.insertBefore(wrap, anchor.firstChild);
                }
            }
        } else {
            const streakEl = findStreakNode(anchor);
            if (streakEl && wrap.nextElementSibling !== streakEl) {
                anchor.insertBefore(wrap, streakEl);
            }
        }
        // Keep a single unique global ID only on the active visible navbar wrap (no duplicate IDs across stacked routes)
        if (anchor === visibleAnchor) {
            wrap.id = BELL_WRAP_ID;
        } else if (wrap.id === BELL_WRAP_ID) {
            wrap.removeAttribute("id");
        }
    }

    syncBellBadge();
}

function syncBellBadge(): void {
    if (!hasActiveNotifications()) {
        forceDismissPopover();
        removeAllBellWraps();
        return;
    }

    const wraps = Array.from(document.querySelectorAll<HTMLElement>(`[data-imberio-bell-wrap="1"]`));
    if (wraps.length === 0) {
        mountBellButton();
        return;
    }

    const unread = getUnreadCount();
    for (const wrap of wraps) {
        const dot = wrap.querySelector<HTMLElement>(".imberio-bell-dot");
        const btn = wrap.querySelector<HTMLElement>(".imberio-bell-btn");
        if (dot) dot.classList.toggle("show", unread > 0);
        if (btn) {
            btn.classList.toggle("open", popoverOpen);
            btn.removeAttribute("title");
            btn.setAttribute("aria-label", unread > 0 ? `Notifications (${unread} unread)` : "Notifications");
        }
    }
}

function closePopover(): void {
    const wasOpen = popoverOpen;
    forceDismissPopover();
    if (wasOpen) syncBellBadge();
}

function togglePopover(): void {
    if (popoverOpen) {
        closePopover();
    } else {
        popoverOpen = true;
        pushEscLayer({
            id: "notifications-popover",
            tier: "dropdown",
            isOpen: () => popoverOpen,
            close: () => closePopover(),
        });
        renderPopover();
        syncBellBadge();
        if (isAutoUpdateCheckEnabled()) {
            void pollRealtimeNotifications(false);
        }
    }
}

function markAllReadOrClear(): void {
    if (!feed.length) return;
    if (getUnreadCount() > 0) {
        for (const item of feed) {
            item.unread = false;
        }
        saveFeed();
        syncBellBadge();
        if (popoverOpen) renderPopover();
        return;
    }
    // Everything is already read: clear history & dismiss bell cleanly
    for (const item of feed) {
        dismissedIds.add(item.id);
    }
    feed = [];
    saveDismissed();
    saveFeed();
    closePopover();
    syncBellBadge();
}

function openPluginFromNotif(itemId: string): void {
    dismissedIds.add(itemId);
    feed = feed.filter((x) => x.id !== itemId);
    saveDismissed();
    saveFeed();
    closePopover();
    syncBellBadge();
    location.hash = "#/settings/enhanced/plugins";
}

function openUpdateFromNotif(itemId: string): void {
    const item = feed.find((x): x is UpdateNotifItem => x.tab === "updates" && x.id === itemId);
    if (!item) return;
    item.unread = false;
    saveFeed();
    closePopover();
    syncBellBadge();
    location.hash = item.kind === "app" ? "#/settings/enhanced/updates" : "#/settings/enhanced/plugins";
}

function isUsableAnchorRect(rect: DOMRect): boolean {
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0;
}

function positionPopover(panelEl: HTMLElement): void {
    const visibleAnchor = findVisibleNavbarAnchor();
    let btn: HTMLElement | null = visibleAnchor?.querySelector<HTMLElement>(".imberio-bell-btn") || null;
    if (btn && !isUsableAnchorRect(btn.getBoundingClientRect())) {
        btn = null;
    }
    if (!btn) {
        const allBtns = Array.from(document.querySelectorAll<HTMLElement>(".imberio-bell-btn"));
        btn = allBtns.find((el) => isUsableAnchorRect(el.getBoundingClientRect())) || null;
    }

    const width = 360;
    let top = 56;
    let left = Math.max(12, window.innerWidth - width - 20);
    if (btn) {
        const rect = btn.getBoundingClientRect();
        if (isUsableAnchorRect(rect)) {
            top = Math.round(rect.bottom + 10);
            left = Math.round(rect.right - width + 24);
        }
    }
    top = Math.max(12, Math.min(top, Math.max(12, window.innerHeight - 120)));
    left = Math.max(12, Math.min(left, Math.max(12, window.innerWidth - width - 12)));
    panelEl.style.top = `${top}px`;
    panelEl.style.left = `${left}px`;
}

function renderPopover(): void {
    if (!popoverOpen) return;

    let host = document.getElementById(POPOVER_HOST_ID);
    if (!host) {
        host = document.createElement("div");
        host.id = POPOVER_HOST_ID;
        document.body.appendChild(host);
    }
    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

    const pluginItems = feed.filter((x): x is PluginNotifItem => x.tab === "plugins");
    const updateItems = feed.filter((x): x is UpdateNotifItem => x.tab === "updates");
    const totalUnread = getUnreadCount();
    const pluginsUnread = pluginItems.filter((x) => x.unread).length;
    const updatesUnread = updateItems.filter((x) => x.unread).length;

    const listHtml =
        activeTab === "plugins"
            ? pluginItems.length
                ? pluginItems
                      .map(
                          (p) => `
                        <button type="button" class="item clickable${p.unread ? "" : " is-read"}" data-open-plugin="${escapeHtml(p.id)}">
                            <div class="ico plugin">${ICON_PUZZLE}</div>
                            <div class="meta">
                                <div class="row-top">
                                    <span class="name">${p.unread ? `<span class="udot purple"></span>` : ""}${escapeHtml(p.name)}</span>
                                    <span class="time">${escapeHtml(formatRelativeTime(p.ts))}</span>
                                </div>
                                <div class="desc">${escapeHtml(p.description || "New plugin available in the iMBerio Hub.")}</div>
                                <div class="cta">Open in Plugins →</div>
                            </div>
                        </button>`
                      )
                      .join("")
                : `<div class="empty">No new plugins right now.<br><span>You'll be notified here as soon as a new plugin drops.</span></div>`
            : updateItems.length
            ? updateItems
                  .map((u) => {
                      const isApp = u.kind === "app";
                      return `
                        <button type="button" class="item clickable${u.unread ? "" : " is-read"}" data-open-update="${escapeHtml(u.id)}">
                            <div class="ico ${isApp ? "app" : "upd"}">${isApp ? "⬆" : "↻"}</div>
                            <div class="meta">
                                <div class="row-top">
                                    <span class="name">
                                        ${u.unread ? `<span class="udot ${isApp ? "green" : "sky"}"></span>` : ""}
                                        ${escapeHtml(u.name)}
                                        <span class="tag ${isApp ? "app" : "plugin"}">${isApp ? "App" : "Plugin"}</span>
                                    </span>
                                    <span class="time">${escapeHtml(formatRelativeTime(u.ts))}</span>
                                </div>
                                <div class="ver">v${escapeHtml(u.fromVersion)} → v${escapeHtml(u.toVersion)}</div>
                                ${u.note ? `<div class="desc">${escapeHtml(u.note)}</div>` : ""}
                                <div class="cta">${isApp ? "Open Client Updates →" : "Open in Plugins →"}</div>
                            </div>
                        </button>`;
                  })
                  .join("")
            : `<div class="empty">Everything is up to date.<br><span>App &amp; plugin update alerts appear here in real time.</span></div>`;

    shadow.innerHTML = `
        <style>
            :host {
                all: initial;
                position: fixed;
                inset: 0;
                z-index: 2147483002;
                pointer-events: none;
                font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                -webkit-font-smoothing: antialiased;
            }
            *, *::before, *::after { box-sizing: border-box; }
            @keyframes popIn {
                from { opacity: 0; transform: translateY(-6px) scale(0.98); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            .panel {
                position: fixed;
                width: 360px;
                max-width: calc(100vw - 24px);
                border-radius: 16px;
                background: #100e20;
                border: 1px solid rgba(255, 255, 255, 0.09);
                box-shadow: 0 24px 58px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(123, 91, 245, 0.1);
                color: #f4f3ff;
                overflow: hidden;
                pointer-events: auto;
                animation: popIn 160ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            .hd {
                padding: 15px 16px 12px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                background: radial-gradient(120% 100% at 15% 0%, rgba(123, 91, 245, 0.26) 0%, transparent 72%);
            }
            .hd-left {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .hd-title {
                font-size: 14.5px;
                font-weight: 700;
                color: #ffffff;
                letter-spacing: -0.01em;
            }
            .unread-pill {
                padding: 1px 7px;
                border-radius: 999px;
                background: rgba(123, 91, 245, 0.28);
                color: #c7b8ff;
                font-size: 10.5px;
                font-weight: 700;
            }
            .read-all {
                border: 0;
                background: transparent;
                color: #b7a3ff;
                font-size: 12px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                padding: 4px 6px;
                border-radius: 7px;
                transition: color 140ms ease, background-color 140ms ease;
                outline: none;
            }
            .read-all:hover {
                color: #ffffff;
                background: rgba(255, 255, 255, 0.07);
            }
            .tabs {
                display: grid;
                grid-template-columns: 1fr 1fr;
                padding: 0 12px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            }
            .tab {
                border: 0;
                border-bottom: 2px solid transparent;
                margin-bottom: -1px;
                background: transparent;
                color: rgba(255, 255, 255, 0.5);
                font-size: 12.5px;
                font-weight: 600;
                font-family: inherit;
                padding: 10px 6px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                cursor: pointer;
                transition: color 140ms ease, border-color 140ms ease;
                outline: none;
            }
            .tab:hover {
                color: rgba(255, 255, 255, 0.86);
            }
            .tab.active {
                color: #ffffff;
                border-bottom-color: #7b5bf5;
            }
            .cnt {
                min-width: 18px;
                height: 17px;
                padding: 0 5px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.09);
                color: rgba(255, 255, 255, 0.65);
                font-size: 10.5px;
                font-weight: 700;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            .tab.active .cnt {
                background: rgba(123, 91, 245, 0.28);
                color: #c7b8ff;
            }
            .body {
                padding: 10px;
                max-height: 360px;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                gap: 6px;
                scrollbar-width: none;
            }
            .body::-webkit-scrollbar { display: none; }
            .item {
                width: 100%;
                text-align: left;
                padding: 10px;
                border-radius: 12px;
                border: 1px solid rgba(255, 255, 255, 0.05);
                background: rgba(255, 255, 255, 0.025);
                display: flex;
                align-items: flex-start;
                gap: 10px;
                font-family: inherit;
                color: inherit;
                transition: background-color 140ms ease, border-color 140ms ease;
            }
            .item.clickable {
                cursor: pointer;
            }
            .item.is-read {
                opacity: 0.76;
            }
            .item.is-read:hover {
                opacity: 1;
            }
            .item.clickable:hover {
                background: rgba(255, 255, 255, 0.065);
                border-color: rgba(167, 139, 250, 0.28);
            }
            .ico {
                width: 32px;
                height: 32px;
                border-radius: 9px;
                display: flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
                margin-top: 1px;
                font-size: 13px;
                font-weight: 700;
            }
            .ico.plugin {
                background: rgba(123, 91, 245, 0.2);
                border: 1px solid rgba(123, 91, 245, 0.35);
                color: #c7b8ff;
            }
            .ico.app {
                background: rgba(16, 185, 129, 0.16);
                border: 1px solid rgba(52, 211, 153, 0.3);
                color: #6ee7b7;
            }
            .ico.upd {
                background: rgba(56, 189, 248, 0.16);
                border: 1px solid rgba(56, 189, 248, 0.3);
                color: #7dd3fc;
            }
            .meta {
                min-width: 0;
                flex: 1;
            }
            .row-top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .name {
                font-size: 12.5px;
                font-weight: 700;
                color: #ffffff;
                display: inline-flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .udot {
                width: 6px;
                height: 6px;
                border-radius: 50%;
                flex: 0 0 auto;
            }
            .udot.purple { background: #7b5bf5; }
            .udot.green { background: #34d399; }
            .udot.sky { background: #38bdf8; }
            .tag {
                padding: 1px 6px;
                border-radius: 5px;
                font-size: 10px;
                font-weight: 700;
                flex: 0 0 auto;
            }
            .tag.app {
                background: rgba(16, 185, 129, 0.2);
                color: #6ee7b7;
            }
            .tag.plugin {
                background: rgba(56, 189, 248, 0.2);
                color: #7dd3fc;
            }
            .time {
                font-size: 10.5px;
                color: rgba(255, 255, 255, 0.4);
                flex: 0 0 auto;
            }
            .ver {
                font-family: ui-monospace, Consolas, monospace;
                font-size: 11px;
                color: #c7b8ff;
                margin-top: 2px;
            }
            .desc {
                font-size: 11.5px;
                color: rgba(255, 255, 255, 0.54);
                line-height: 1.38;
                margin-top: 3px;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
            }
            .cta {
                font-size: 11px;
                font-weight: 600;
                color: #b7a3ff;
                margin-top: 5px;
            }
            .item.clickable:hover .cta {
                text-decoration: underline;
            }
            .empty {
                padding: 30px 16px;
                text-align: center;
                font-size: 12.5px;
                font-weight: 600;
                color: rgba(255, 255, 255, 0.72);
                line-height: 1.5;
            }
            .empty span {
                font-size: 11.5px;
                font-weight: 400;
                color: rgba(255, 255, 255, 0.42);
            }
        </style>
        <div class="panel" id="nb-panel">
            <div class="hd">
                <div class="hd-left">
                    <span class="hd-title">Notifications</span>
                    ${totalUnread > 0 ? `<span class="unread-pill">${totalUnread}</span>` : ""}
                </div>
                <button type="button" class="read-all" id="nb-read-all">${totalUnread > 0 ? "Read all" : "Clear"}</button>
            </div>
            <div class="tabs">
                <button type="button" class="tab ${activeTab === "plugins" ? "active" : ""}" data-tab="plugins">
                    New Plugins
                    ${pluginsUnread > 0 ? `<span class="cnt">${pluginsUnread}</span>` : pluginItems.length ? `<span class="cnt">${pluginItems.length}</span>` : ""}
                </button>
                <button type="button" class="tab ${activeTab === "updates" ? "active" : ""}" data-tab="updates">
                    Updates
                    ${updatesUnread > 0 ? `<span class="cnt">${updatesUnread}</span>` : updateItems.length ? `<span class="cnt">${updateItems.length}</span>` : ""}
                </button>
            </div>
            <div class="body">${listHtml}</div>
        </div>
    `;

    const panel = shadow.getElementById("nb-panel");
    if (panel) positionPopover(panel);

    shadow.getElementById("nb-read-all")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        markAllReadOrClear();
    });

    shadow.querySelectorAll<HTMLButtonElement>(".tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const t = tabBtn.dataset.tab;
            if (t === "plugins" || t === "updates") {
                activeTab = t;
                renderPopover();
            }
        });
    });

    shadow.querySelectorAll<HTMLButtonElement>("[data-open-plugin]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const id = btn.dataset.openPlugin;
            if (id) openPluginFromNotif(id);
        });
    });

    shadow.querySelectorAll<HTMLButtonElement>("[data-open-update]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const id = btn.dataset.openUpdate;
            if (id) openUpdateFromNotif(id);
        });
    });
}

async function pollRealtimeNotifications(respectThrottle: boolean): Promise<void> {
    if (!isAutoUpdateCheckEnabled()) return;
    if (pollInFlight) return;
    if (respectThrottle && Date.now() - lastPollAt < 25_000) return;

    pollInFlight = true;
    lastPollAt = Date.now();
    let changed = false;

    try {
        const installed = getInstalledPluginsMap();
        const sep = CHANNEL.customHubRegistry.includes("?") ? "&" : "?";
        const regRes = await fetch(`${CHANNEL.customHubRegistry}${sep}_t=${Date.now()}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
        });
        if (regRes.ok) {
            const regJson = (await regRes.json()) as { plugins?: RegistryPlugin[] };
            const plugins = Array.isArray(regJson?.plugins) ? regJson.plugins : [];

            const known = loadKnownPlugins();
            const currentFileNames: string[] = [];

            for (const p of plugins) {
                const fileName = p.download ? basename(p.download.split("?")[0]) : "";
                if (!fileName) continue;
                currentFileNames.push(fileName);

                const inst = installed.get(fileName);
                const regVer = String(p.version || "1.0.0").trim();

                // 1. Detect brand-new Hub plugins
                if (known === null) {
                    // First run: notify about available plugins the user hasn't installed yet (up to 4)
                    if (!inst && feed.filter((x) => x.tab === "plugins").length < 4) {
                        if (
                            upsertNotif({
                                id: `new-plugin:${fileName}`,
                                tab: "plugins",
                                fileName,
                                name: p.name || fileName.replace(/\.plugin\.js$/i, ""),
                                version: regVer,
                                description: p.description || "",
                                author: p.author || "iiMBdr",
                                ts: Date.now(),
                                unread: true,
                            })
                        ) {
                            changed = true;
                        }
                    }
                } else if (!known.includes(fileName) && !inst) {
                    if (
                        upsertNotif({
                            id: `new-plugin:${fileName}`,
                            tab: "plugins",
                            fileName,
                            name: p.name || fileName.replace(/\.plugin\.js$/i, ""),
                            version: regVer,
                            description: p.description || "",
                            author: p.author || "iiMBdr",
                            ts: Date.now(),
                            unread: true,
                        })
                    ) {
                        changed = true;
                    }
                }

                // 2. Detect plugin updates (notification-only)
                if (inst && compareSemver(regVer, inst.version) > 0) {
                    if (
                        upsertNotif({
                            id: `plugin-upd:${fileName}:${regVer}`,
                            tab: "updates",
                            kind: "plugin",
                            name: inst.name || p.name || fileName,
                            fromVersion: inst.version,
                            toVersion: regVer,
                            note: p.description || "A new plugin update is available in Plugins.",
                            ts: Date.now(),
                            unread: true,
                        })
                    ) {
                        changed = true;
                    }
                }
            }

            if (currentFileNames.length) {
                saveKnownPlugins(known ? [...known, ...currentFileNames] : currentFileNames);
            }

            // Auto-prune deleted Hub plugins or already-installed plugins/updates from feed
            const currentSet = new Set(currentFileNames);
            const beforeLen = feed.length;
            feed = feed.filter((item) => {
                if (item.tab === "plugins") {
                    return currentSet.has(item.fileName) && !installed.has(item.fileName);
                }
                if (item.tab === "updates" && item.kind === "plugin") {
                    const m = item.id.match(/^plugin-upd:(.+):([^:]+)$/);
                    if (m) {
                        const inst = installed.get(m[1]);
                        if (inst && compareSemver(inst.version, m[2]) >= 0) return false;
                    }
                }
                return true;
            });
            if (feed.length !== beforeLen) changed = true;
        }
    } catch (err) {
        logger.warn(`Registry poll skipped: ${(err as Error).message}`);
    }

    // 3. Detect new published iMBerio app release (uses published manifest via Updater so we never alert before CI finishes)
    try {
        const latest = Updater.getLatestClientRelease() ?? (await Updater.fetchLatestClientRelease());
        const currentVer = BUILD_META.version || "0.0.0";
        if (latest && latest.version && Updater.isReleaseNewer(latest)) {
            if (
                upsertNotif({
                    id: `app-upd:${latest.version}`,
                    tab: "updates",
                    kind: "app",
                    name: CHANNEL.appName || "iMBerio",
                    fromVersion: currentVer,
                    toVersion: latest.version,
                    note: "A new iMBerio update is available.",
                    ts: Date.now(),
                    unread: true,
                })
            ) {
                changed = true;
            }
        }
        const beforeAppLen = feed.length;
        feed = feed.filter((item) => {
            if (item.tab === "updates" && item.kind === "app") {
                return compareSemver(item.toVersion, currentVer) > 0;
            }
            return true;
        });
        if (feed.length !== beforeAppLen) changed = true;
    } catch (err) {
        logger.warn(`App version poll skipped: ${(err as Error).message}`);
    } finally {
        pollInFlight = false;
    }

    if (changed) {
        saveFeed();
        syncBellBadge();
        if (popoverOpen) renderPopover();
    }
}

export function setupNotificationsBell(): void {
    if (initialized) return;
    initialized = true;

    feed = loadFeed();
    dismissedIds = loadDismissed();

    window.addEventListener("imberio:plugins-changed", invalidateInstalledPluginsCache);

    onNavbarChange(() => {
        mountBellButton();
    });

    // React instantly whenever PluginUpdateBadge discovers updates with changelogs
    onPendingPluginUpdatesChanged((updates) => {
        let changed = false;
        for (const u of updates) {
            if (
                upsertNotif({
                    id: `plugin-upd:${u.fileName}:${u.newVersion}`,
                    tab: "updates",
                    kind: "plugin",
                    name: u.name || u.fileName,
                    fromVersion: u.currentVersion,
                    toVersion: u.newVersion,
                    note: u.changelog || "A new plugin update is available.",
                    ts: Date.now(),
                    unread: true,
                })
            ) {
                changed = true;
            }
        }
        if (changed) {
            saveFeed();
            syncBellBadge();
            if (popoverOpen) renderPopover();
        }
    });

    // Close popover when clicking outside or pressing Escape
    document.addEventListener("mousedown", (e) => {
        if (!popoverOpen) return;
        const target = e.target as Element | null;
        const popHost = document.getElementById(POPOVER_HOST_ID);
        if (target?.closest(`[data-imberio-bell-wrap="1"], #${BELL_WRAP_ID}`)) return;
        if (popHost && target && (popHost === target || popHost.contains(target))) return;
        closePopover();
    });

    window.addEventListener("resize", () => {
        if (!popoverOpen) return;
        const panel = document.getElementById(POPOVER_HOST_ID)?.shadowRoot?.getElementById("nb-panel");
        if (panel) positionPopover(panel);
    });

    window.addEventListener("focus", () => {
        if (isAutoUpdateCheckEnabled()) {
            void pollRealtimeNotifications(true);
        }
    });

    setInterval(() => {
        if (isAutoUpdateCheckEnabled()) {
            void pollRealtimeNotifications(false);
        }
    }, POLL_INTERVAL_MS);

    mountBellButton();
    setTimeout(() => {
        mountBellButton();
        if (isAutoUpdateCheckEnabled()) {
            void pollRealtimeNotifications(false);
        }
    }, 1800);
}

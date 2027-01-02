import { basename, join } from "path";
import { ipcRenderer } from "electron";
import ModManager from "../../../core/ModManager";
import Properties from "../../../core/Properties";
import ExtractMetaData from "../../../utils/ExtractMetaData";
import Helpers from "../../../utils/Helpers";
import { FILE_EXTENSIONS, STORAGE_KEYS } from "../../../constants";
import { modController } from "./modController";
import { pushEscLayer, removeEscLayer } from "../escKeyManager";
import { reloadAppClean, setPendingPluginUpdates } from "./pluginUpdateBadge";
import { settingsAPI } from "../../api/settings";
import { openPluginSettingsModal } from "../../../components/plugin-settings-modal/pluginSettingsModal";
import { getLogger } from "../../../utils/logger";
import type { ModMetaData } from "../../../components/marketplace-item/marketplaceItem";
import type { MetaData } from "../../../interfaces/MetaData";

const logger = getLogger("PluginsModal");

const HOST_ID = "imberio-plugins-modal-host";
const EMBEDDED_HOST_ID = "imberio-plugins-embedded-host";
const CONFIRM_HOST_ID = "imberio-plugins-confirm-host";

interface InstalledPluginEntry {
    fileName: string;
    name: string;
    version: string;
    description: string;
    author: string;
    icon?: string;
    enabled: boolean;
    hasSettings?: boolean;
    update?: {
        newVersion: string;
        newContent: string;
        newMetaData: Partial<MetaData> & { name: string; version: string };
        changelog: string;
        updateUrl?: string;
        registryVersion?: string | null;
    } | null;
}

interface AvailablePluginEntry {
    fileName: string;
    mod: ModMetaData;
}

type StatusTone = "neutral" | "accent" | "success" | "error";

interface ModalState {
    open: boolean;
    loading: boolean;
    statusText: string;
    statusTone: StatusTone;
    statusShowReload: boolean;
    hasUpdates: boolean;
    query: string;
    filter: "all" | "installed" | "available";
    installed: InstalledPluginEntry[];
    available: AvailablePluginEntry[];
}

const modalState: ModalState = {
    open: false,
    loading: false,
    statusText: "",
    statusTone: "neutral",
    statusShowReload: false,
    hasUpdates: false,
    query: "",
    filter: "all",
    installed: [],
    available: [],
};

let backdropDownOnBackdrop = false;
let deleteConfirmOpen = false;

const ICON_SEARCH = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;
const ICON_REFRESH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`;
const ICON_FOLDER = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`;
const ICON_TRASH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`;
const ICON_SETTINGS = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`;
const ICON_DOWNLOAD = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>`;

function escapeHtml(text: string): string {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getEnabledPlugins(): string[] {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.ENABLED_PLUGINS) || "[]");
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

function setDefaultDismissed(fileName: string, dismissed: boolean): void {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.HUB_DISMISSED_DEFAULTS) || "[]");
        const list = (Array.isArray(raw) ? raw : []).filter((x: string) => x !== fileName);
        if (dismissed) list.push(fileName);
        localStorage.setItem(STORAGE_KEYS.HUB_DISMISSED_DEFAULTS, JSON.stringify(list));
    } catch { /* ignore */ }
}

function getShadowStyles(): string {
    return `
        :host {
            all: initial;
            position: fixed;
            inset: 0;
            z-index: 2147482900;
            font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
            color: #f4f4f8;
            -webkit-font-smoothing: antialiased;
        }
        *, *::before, *::after {
            box-sizing: border-box;
        }
        .backdrop {
            position: fixed;
            inset: 0;
            background: rgba(6, 5, 14, 0.46);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 28px;
            animation: fadeIn 220ms cubic-bezier(0.22, 1, 0.36, 1);
            transition: opacity 200ms ease, background-color 200ms ease;
        }
        .backdrop.no-anim {
            animation: none !important;
        }
        .backdrop.closing {
            opacity: 0;
            background: rgba(6, 5, 14, 0);
            pointer-events: none;
        }
        @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        @keyframes sheetIn {
            from { opacity: 0; transform: translateY(22px) scale(0.968); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes tabSwap {
            from { opacity: 0; transform: translateY(5px); }
            to { opacity: 1; transform: translateY(0); }
        }
        @keyframes spin {
            to { transform: rotate(360deg); }
        }
        .sheet {
            width: min(1180px, 86vw);
            height: min(860px, 84vh);
            max-width: 88vw;
            max-height: 86vh;
            display: flex;
            flex-direction: column;
            border-radius: 24px;
            background:
                radial-gradient(620px 210px at 50% 0%, rgba(123, 91, 245, 0.22), transparent 72%),
                #110f21;
            border: 1px solid rgba(167, 139, 250, 0.2);
            box-shadow:
                0 36px 96px rgba(0, 0, 0, 0.78),
                0 0 0 1px rgba(255, 255, 255, 0.05) inset;
            overflow: hidden;
            animation: sheetIn 300ms cubic-bezier(0.16, 1, 0.3, 1);
            transition: transform 200ms cubic-bezier(0.4, 0, 1, 1), opacity 180ms ease;
        }
        .backdrop.no-anim .sheet {
            animation: none !important;
        }
        .backdrop.closing .sheet {
            opacity: 0;
            transform: translateY(20px) scale(0.965);
        }

        /* Minimal Floating Switcher Header (exact match to Popup Panels Option 2) */
        .hd {
            flex: 0 0 auto;
            height: 56px;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0 20px;
            background: transparent;
        }
        .switcher {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px;
            border-radius: 13px;
            background: rgba(255, 255, 255, 0.055);
            border: 1px solid rgba(255, 255, 255, 0.09);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
        }
        .sw-btn {
            border: 0;
            border-radius: 9px;
            padding: 6px 16px;
            background: transparent;
            color: rgba(255, 255, 255, 0.62);
            font-size: 12.5px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            transition: background 0.16s ease, color 0.16s ease;
            outline: none;
        }
        .sw-btn:hover {
            color: #ffffff;
            background: rgba(255, 255, 255, 0.07);
        }
        .sw-btn.active {
            background: #7b5bf5;
            color: #ffffff;
            box-shadow: 0 4px 14px rgba(123, 91, 245, 0.38);
        }
        .title-wrap {
            display: flex;
            align-items: center;
            gap: 14px;
            min-width: 0;
        }
        .icon-badge {
            width: 40px;
            height: 40px;
            border-radius: 12px;
            background: rgba(123, 91, 245, 0.18);
            border: 1px solid rgba(123, 91, 245, 0.38);
            color: #c4b5fd;
            display: flex;
            align-items: center;
            justify-content: center;
            flex: 0 0 auto;
        }
        .icon-badge svg {
            width: 20px;
            height: 20px;
            display: block;
        }
        .title-text {
            display: flex;
            flex-direction: column;
            gap: 3px;
            min-width: 0;
        }
        .title {
            font-size: 19px;
            font-weight: 700;
            color: #ffffff;
            letter-spacing: -0.02em;
            line-height: 1.2;
        }
        .sub {
            font-size: 12.5px;
            color: rgba(255, 255, 255, 0.55);
            line-height: 1.2;
        }
        .sub.accent {
            color: #fbbf24;
            font-weight: 600;
        }
        .hd-acts {
            display: flex;
            align-items: center;
            gap: 10px;
            flex: 0 0 auto;
        }

        /* Buttons */
        .btn {
            height: 36px;
            padding: 0 15px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.05);
            color: rgba(255, 255, 255, 0.88);
            font-size: 13px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 7px;
            transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.1s ease;
            white-space: nowrap;
            outline: none;
        }
        .btn:hover:not(:disabled) {
            background: rgba(255, 255, 255, 0.11);
            border-color: rgba(255, 255, 255, 0.2);
            color: #ffffff;
        }
        .btn:active:not(:disabled) {
            transform: scale(0.98);
        }
        .btn:disabled {
            opacity: 0.55;
            cursor: default;
        }
        .btn.primary {
            background: #7b5bf5;
            border-color: rgba(167, 139, 250, 0.55);
            color: #ffffff;
            box-shadow: 0 4px 16px rgba(123, 91, 245, 0.28);
        }
        .btn.primary:hover:not(:disabled) {
            background: #8a6df7;
            border-color: rgba(196, 181, 253, 0.7);
        }
        .btn.update {
            height: 30px;
            padding: 0 12px;
            font-size: 12px;
            background: rgba(245, 158, 11, 0.16);
            border-color: rgba(251, 191, 36, 0.45);
            color: #fcd34d;
        }
        .btn.update:hover:not(:disabled) {
            background: rgba(245, 158, 11, 0.26);
            border-color: rgba(251, 191, 36, 0.7);
            color: #fef3c7;
        }
        .btn.install {
            height: 30px;
            padding: 0 13px;
            font-size: 12px;
            background: rgba(123, 91, 245, 0.18);
            border-color: rgba(123, 91, 245, 0.42);
            color: #ddd6fe;
        }
        .btn.install:hover:not(:disabled) {
            background: #7b5bf5;
            border-color: #8a6df7;
            color: #ffffff;
        }
        .btn.icon-only {
            width: 32px;
            height: 32px;
            padding: 0;
            border-radius: 10px;
            background: transparent;
            border-color: transparent;
            color: rgba(255, 255, 255, 0.46);
        }
        .btn.icon-only.danger:hover:not(:disabled) {
            background: rgba(239, 68, 68, 0.14);
            border-color: rgba(239, 68, 68, 0.32);
            color: #fca5a5;
        }
        .btn.icon-only.settings {
            color: rgba(196, 181, 253, 0.78);
            background: rgba(123, 91, 245, 0.09);
            border-color: rgba(123, 91, 245, 0.22);
        }
        .btn.icon-only.settings:hover:not(:disabled) {
            background: rgba(123, 91, 245, 0.24);
            border-color: rgba(167, 139, 250, 0.55);
            color: #ede9fe;
        }
        /* Inline status pill */
        .status-strip {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 26px 0;
        }
        .status-strip[hidden] {
            display: none;
        }
        .status-pill {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            max-width: 100%;
            min-height: 28px;
            padding: 4px 12px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.045);
            border: 1px solid rgba(255, 255, 255, 0.09);
            color: rgba(255, 255, 255, 0.78);
            font-size: 12px;
            font-weight: 500;
            line-height: 1.3;
            transition: background 0.18s ease, border-color 0.18s ease, color 0.18s ease;
        }
        .status-pill.tone-accent {
            background: rgba(245, 158, 11, 0.13);
            border-color: rgba(251, 191, 36, 0.34);
            color: #fde68a;
        }
        .status-pill.tone-success {
            background: rgba(34, 197, 94, 0.13);
            border-color: rgba(52, 211, 153, 0.32);
            color: #a7f3d0;
        }
        .status-pill.tone-error {
            background: rgba(239, 68, 68, 0.14);
            border-color: rgba(248, 113, 113, 0.36);
            color: #fecaca;
        }
        .status-dot-ind {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: rgba(196, 181, 253, 0.85);
            flex: 0 0 auto;
        }
        .status-pill.tone-accent .status-dot-ind {
            background: #fbbf24;
        }
        .status-pill.tone-success .status-dot-ind {
            background: #34d399;
        }
        .status-pill.tone-error .status-dot-ind {
            background: #f87171;
        }
        .status-text {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .status-action {
            border: 1px solid rgba(255, 255, 255, 0.22);
            background: rgba(255, 255, 255, 0.1);
            color: #ffffff;
            font-family: inherit;
            font-size: 11px;
            font-weight: 700;
            padding: 2px 9px;
            border-radius: 999px;
            cursor: pointer;
            flex: 0 0 auto;
            transition: background 0.14s ease, border-color 0.14s ease;
        }
        .status-action:hover {
            background: rgba(255, 255, 255, 0.2);
            border-color: rgba(255, 255, 255, 0.38);
        }
        .close-btn {
            width: 36px;
            height: 36px;
            border-radius: 50%;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.04);
            color: rgba(255, 255, 255, 0.7);
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
            outline: none;
        }
        .close-btn:hover {
            background: rgba(255, 255, 255, 0.13);
            border-color: rgba(255, 255, 255, 0.22);
            color: #ffffff;
        }
        .spin svg {
            animation: spin 0.85s linear infinite;
        }

        /* Toolbar */
        .bar {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            padding: 14px 26px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            background: rgba(255, 255, 255, 0.015);
            flex-wrap: wrap;
        }
        .search-wrap {
            position: relative;
            flex: 1 1 260px;
            display: flex;
            align-items: center;
        }
        .search-ico {
            position: absolute;
            left: 14px;
            color: rgba(255, 255, 255, 0.42);
            display: flex;
            pointer-events: none;
        }
        .search {
            width: 100%;
            height: 38px;
            padding: 0 14px 0 40px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.09);
            background: rgba(255, 255, 255, 0.045);
            color: #ffffff;
            font-size: 13.5px;
            font-family: inherit;
            outline: none;
            transition: border-color 0.15s ease, background 0.15s ease;
        }
        .search::placeholder {
            color: rgba(255, 255, 255, 0.38);
        }
        .search:focus {
            border-color: rgba(123, 91, 245, 0.65);
            background: rgba(255, 255, 255, 0.07);
        }
        .tabs {
            display: inline-flex;
            align-items: center;
            padding: 4px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.04);
            border: 1px solid rgba(255, 255, 255, 0.07);
            gap: 2px;
            flex: 0 0 auto;
        }
        .tab {
            height: 30px;
            padding: 0 14px;
            border-radius: 999px;
            border: 0;
            background: transparent;
            color: rgba(255, 255, 255, 0.6);
            font-size: 12.5px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            transition: background 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s ease;
            outline: none;
        }
        .tab:hover {
            color: rgba(255, 255, 255, 0.92);
        }
        .tab.active {
            background: #7b5bf5;
            color: #ffffff;
        }
        .tab-count {
            font-size: 11px;
            font-weight: 700;
            padding: 1px 6px;
            border-radius: 99px;
            background: rgba(255, 255, 255, 0.1);
            color: inherit;
            transition: background 0.18s ease;
        }
        .tab.active .tab-count {
            background: rgba(255, 255, 255, 0.22);
        }

        /* Body */
        .body {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            padding: 20px 26px 26px;
            scrollbar-width: none;
        }
        .body-inner {
            display: flex;
            flex-direction: column;
            gap: 22px;
        }
        .body-inner.swap-anim {
            animation: tabSwap 160ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .body::-webkit-scrollbar {
            display: none;
            width: 0;
            height: 0;
        }
        .section {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .sec-hd {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 11.5px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            color: rgba(255, 255, 255, 0.46);
            padding: 0 2px;
        }
        .grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 14px;
        }
        @media (max-width: 720px) {
            .grid {
                grid-template-columns: 1fr;
            }
        }

        /* Option 4: Ultra-Minimal 2-Column Cards (No Footer Divider) */
        .card {
            display: flex;
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            padding: 15px 16px;
            border-radius: 15px;
            background: rgba(255, 255, 255, 0.032);
            border: 1px solid rgba(255, 255, 255, 0.08);
            transition: border-color 0.16s ease, background 0.16s ease, opacity 0.16s ease, box-shadow 0.16s ease;
            min-height: 92px;
        }
        .card:hover {
            background: rgba(255, 255, 255, 0.052);
            border-color: rgba(167, 139, 250, 0.48);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);
        }
        .card.installed {
            background: linear-gradient(180deg, rgba(123, 91, 245, 0.065) 0%, rgba(255, 255, 255, 0.025) 100%);
            border-color: rgba(123, 91, 245, 0.22);
        }
        .card.installed.is-off {
            opacity: 0.72;
            background: rgba(255, 255, 255, 0.025);
            border-color: rgba(255, 255, 255, 0.075);
        }
        .card.installed.is-off:hover {
            opacity: 1;
            border-color: rgba(167, 139, 250, 0.38);
        }
        .card.installed:hover {
            border-color: rgba(167, 139, 250, 0.5);
        }
        .plugin-icon {
            width: 48px;
            height: 48px;
            border-radius: 12px;
            object-fit: cover;
            display: block;
            flex: 0 0 auto;
            box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.1);
            transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .card:hover .plugin-icon {
            transform: scale(1.05);
        }
        .card-mid {
            display: flex;
            flex-direction: column;
            gap: 4px;
            min-width: 0;
            flex: 1;
        }
        .name-row {
            display: flex;
            align-items: center;
            gap: 7px;
            min-width: 0;
        }
        .status-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: rgba(255, 255, 255, 0.24);
            flex: 0 0 auto;
            transition: background 0.18s ease, box-shadow 0.18s ease;
        }
        .status-dot.on {
            background: #22c55e;
            box-shadow: 0 0 8px rgba(34, 197, 94, 0.6);
        }
        .name {
            font-size: 14.5px;
            font-weight: 700;
            color: #ffffff;
            letter-spacing: -0.01em;
            line-height: 1.25;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-width: 0;
        }
        .ver {
            font-size: 11px;
            font-weight: 600;
            color: rgba(199, 184, 255, 0.82);
            flex: 0 0 auto;
            line-height: 1.2;
        }
        .desc {
            font-size: 12.5px;
            color: rgba(255, 255, 255, 0.58);
            line-height: 1.42;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }
        .card-right {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            justify-content: center;
            gap: 8px;
            flex: 0 0 auto;
        }
        .card-right-acts {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .author {
            font-size: 12px;
            color: rgba(255, 255, 255, 0.44);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-width: 0;
        }
        .acts {
            display: flex;
            align-items: center;
            gap: 8px;
            flex: 0 0 auto;
        }

        /* Toggle Switch */
        .switch {
            position: relative;
            width: 42px;
            height: 24px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(255, 255, 255, 0.12);
            cursor: pointer;
            transition: background 0.18s ease, border-color 0.18s ease;
            padding: 0;
            flex: 0 0 auto;
            outline: none;
        }
        .switch::after {
            content: "";
            position: absolute;
            top: 2px;
            left: 2px;
            width: 18px;
            height: 18px;
            border-radius: 50%;
            background: #ffffff;
            box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
            transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .switch.on {
            background: #7b5bf5;
            border-color: rgba(167, 139, 250, 0.6);
        }
        .switch.on::after {
            transform: translateX(18px);
        }

        /* Empty state */
        .empty {
            padding: 56px 20px;
            text-align: center;
            color: rgba(255, 255, 255, 0.48);
            font-size: 14px;
        }
    `;
}

function getPluginBaseName(fileName: string): string {
    return fileName.split(FILE_EXTENSIONS.PLUGIN)[0];
}

function setStatusFeedback(
    text: string,
    opts?: { tone?: StatusTone; showReload?: boolean }
): void {
    modalState.statusText = text;
    modalState.statusTone = opts?.tone ?? "neutral";
    modalState.statusShowReload = Boolean(opts?.showReload);
    syncStatusInAllShadows();
}

function getActiveShadows(): ShadowRoot[] {
    const shadows: ShadowRoot[] = [];
    const embeddedHost = document.getElementById(EMBEDDED_HOST_ID);
    if (embeddedHost?.isConnected && embeddedHost.shadowRoot) {
        shadows.push(embeddedHost.shadowRoot);
    }
    const modalHost = document.getElementById(HOST_ID);
    if (modalState.open && modalHost?.isConnected && modalHost.shadowRoot) {
        shadows.push(modalHost.shadowRoot);
    }
    return shadows;
}

function syncStatusInShadow(shadow: ShadowRoot): void {
    const strip = shadow.getElementById("pm-status-strip");
    const pill = shadow.getElementById("pm-status-pill");
    const subEl = shadow.getElementById("pm-sub");
    const reloadBtn = shadow.getElementById("pm-status-reload");
    if (!strip || !pill || !subEl) return;

    const text = modalState.statusText.trim();
    if (!text) {
        strip.hidden = true;
        return;
    }
    strip.hidden = false;
    subEl.textContent = text;
    pill.className = `status-pill${modalState.statusTone !== "neutral" ? ` tone-${modalState.statusTone}` : ""}`;
    if (reloadBtn) {
        reloadBtn.hidden = !modalState.statusShowReload;
    }
}

function syncStatusInAllShadows(): void {
    for (const shadow of getActiveShadows()) {
        syncStatusInShadow(shadow);
    }
}

async function checkPluginHasSettings(fileName: string): Promise<boolean> {
    try {
        const schema = await settingsAPI.getRegisteredSettings(getPluginBaseName(fileName));
        return Array.isArray(schema) && schema.length > 0;
    } catch {
        return false;
    }
}

async function openInstalledPluginSettings(entry: InstalledPluginEntry): Promise<void> {
    const pluginBaseName = getPluginBaseName(entry.fileName);
    try {
        const schema = await settingsAPI.getRegisteredSettings(pluginBaseName);
        if (!Array.isArray(schema) || schema.length === 0) {
            entry.hasSettings = false;
            setStatusFeedback(`No settings registered for ${entry.name}`, { tone: "neutral" });
            updateModalUI(false);
            return;
        }

        const currentValues: Record<string, unknown> = {};
        for (const setting of schema) {
            let userValue = await settingsAPI.getSetting(pluginBaseName, setting.key);
            if (userValue === undefined || userValue === null) userValue = setting.defaultValue;
            currentValues[setting.key] = userValue;
        }

        openPluginSettingsModal(entry.fileName, schema, currentValues, async (pendingValues) => {
            let savedAny = false;
            for (const { key, value } of pendingValues) {
                try {
                    const currentValue = await settingsAPI.getSetting(pluginBaseName, key);
                    if (currentValue !== value) {
                        await settingsAPI.saveSetting(pluginBaseName, key, value);
                        savedAny = true;
                    }
                } catch (err) {
                    logger.error(`Failed to save setting '${key}' for ${pluginBaseName}: ${err}`);
                }
            }
            if (savedAny) {
                setStatusFeedback(`Saved settings for ${entry.name}`, { tone: "success" });
            }
        });

        // Elevate settings modal above the Plugins Modal shadow host (z-index 2147482900)
        const modalId = `${entry.fileName.replace(/[^a-zA-Z0-9]/g, "")}-settings-modal`;
        const modalBackdrop = document.getElementById(modalId);
        if (modalBackdrop) {
            modalBackdrop.style.zIndex = "2147482950";
        }
    } catch (err) {
        logger.error(`Failed to open settings for ${entry.fileName}: ${(err as Error).message}`);
        setStatusFeedback(`Could not open settings for ${entry.name}`, { tone: "error" });
    }
}

function closeDeleteConfirmDialog(): void {
    deleteConfirmOpen = false;
    removeEscLayer("plugins-delete-confirm");
    document.getElementById(CONFIRM_HOST_ID)?.remove();
}

function openDeleteConfirmDialog(entry: InstalledPluginEntry, onConfirm: () => void): void {
    closeDeleteConfirmDialog();
    deleteConfirmOpen = true;

    const host = document.createElement("div");
    host.id = CONFIRM_HOST_ID;
    document.body.appendChild(host);
    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
        <style>
            :host {
                all: initial;
                position: fixed;
                inset: 0;
                z-index: 2147482960;
                font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
                color: #f4f4f8;
                -webkit-font-smoothing: antialiased;
            }
            *, *::before, *::after { box-sizing: border-box; }
            @keyframes pmConfirmFade {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes pmConfirmCard {
                from { opacity: 0; transform: translateY(10px) scale(0.97); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            .overlay {
                position: fixed;
                inset: 0;
                background: rgba(5, 4, 12, 0.72);
                backdrop-filter: blur(8px);
                -webkit-backdrop-filter: blur(8px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
                animation: pmConfirmFade 150ms ease;
            }
            .dialog {
                width: min(420px, 100%);
                border-radius: 18px;
                background:
                    radial-gradient(360px 150px at 50% 0%, rgba(239, 68, 68, 0.16), transparent 72%),
                    #131124;
                border: 1px solid rgba(255, 255, 255, 0.12);
                box-shadow: 0 28px 72px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
                padding: 22px 22px 18px;
                display: flex;
                flex-direction: column;
                gap: 14px;
                animation: pmConfirmCard 180ms cubic-bezier(0.16, 1, 0.3, 1);
            }
            .head {
                display: flex;
                align-items: center;
                gap: 12px;
            }
            .icon {
                width: 38px;
                height: 38px;
                border-radius: 11px;
                background: rgba(239, 68, 68, 0.16);
                border: 1px solid rgba(248, 113, 113, 0.35);
                color: #fca5a5;
                display: flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
            }
            .title {
                font-size: 16px;
                font-weight: 700;
                color: #ffffff;
                line-height: 1.25;
            }
            .sub {
                font-size: 12px;
                color: rgba(255, 255, 255, 0.48);
                margin-top: 2px;
                font-family: ui-monospace, Consolas, monospace;
            }
            .msg {
                font-size: 13px;
                line-height: 1.5;
                color: rgba(255, 255, 255, 0.74);
            }
            .msg strong {
                color: #ffffff;
            }
            .acts {
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 10px;
                margin-top: 4px;
            }
            .btn {
                height: 36px;
                padding: 0 16px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: rgba(255, 255, 255, 0.06);
                color: rgba(255, 255, 255, 0.88);
                font-size: 13px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                outline: none;
                transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
            }
            .btn:hover {
                background: rgba(255, 255, 255, 0.12);
                border-color: rgba(255, 255, 255, 0.22);
                color: #ffffff;
            }
            .btn.danger {
                background: #dc2626;
                border-color: rgba(248, 113, 113, 0.55);
                color: #ffffff;
                box-shadow: 0 6px 18px rgba(220, 38, 38, 0.34);
            }
            .btn.danger:hover {
                background: #ef4444;
                border-color: rgba(252, 165, 165, 0.75);
            }
        </style>
        <div class="overlay" id="pm-confirm-overlay">
            <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="pm-confirm-title">
                <div class="head">
                    <div class="icon">${ICON_TRASH}</div>
                    <div>
                        <div class="title" id="pm-confirm-title">Delete Plugin?</div>
                        <div class="sub">${escapeHtml(entry.fileName)}</div>
                    </div>
                </div>
                <div class="msg">
                    Permanently remove <strong>${escapeHtml(entry.name)}</strong> from your plugins folder? You can reinstall it later from the Hub.
                </div>
                <div class="acts">
                    <button type="button" class="btn" id="pm-confirm-cancel">Cancel</button>
                    <button type="button" class="btn danger" id="pm-confirm-delete">Delete Plugin</button>
                </div>
            </div>
        </div>
    `;

    const overlay = shadow.getElementById("pm-confirm-overlay");
    let downOnOverlay = false;
    overlay?.addEventListener("mousedown", (e) => {
        downOnOverlay = e.target === overlay;
    });
    overlay?.addEventListener("click", (e) => {
        if (e.target === overlay && downOnOverlay) {
            closeDeleteConfirmDialog();
        }
        downOnOverlay = false;
    });

    shadow.getElementById("pm-confirm-cancel")?.addEventListener("click", () => {
        closeDeleteConfirmDialog();
    });
    const confirmBtn = shadow.getElementById("pm-confirm-delete") as HTMLButtonElement | null;
    confirmBtn?.addEventListener("click", () => {
        closeDeleteConfirmDialog();
        onConfirm();
    });

    pushEscLayer({
        id: "plugins-delete-confirm",
        tier: "modal",
        isOpen: () => deleteConfirmOpen,
        close: () => closeDeleteConfirmDialog(),
    });
}

async function refreshModalData(checkUpdates: boolean): Promise<void> {
    modalState.loading = true;
    modalState.statusText = checkUpdates ? "Checking for updates..." : "Loading plugins...";
    modalState.statusTone = "neutral";
    modalState.statusShowReload = false;
    modalState.hasUpdates = false;
    updateModalUI(false);

    try {
        const enabledSet = new Set(getEnabledPlugins());
        const installedFiles = ModManager.getInstalledPlugins().filter((f) => f.endsWith(FILE_EXTENSIONS.PLUGIN));
        const installedEntries: InstalledPluginEntry[] = [];

        for (const fileName of installedFiles) {
            const meta = ExtractMetaData.extractMetadataFromFile(join(Properties.pluginsPath, fileName));
            if (!meta) continue;
            installedEntries.push({
                fileName,
                name: meta.name,
                version: meta.version,
                description: meta.description,
                author: meta.author,
                enabled: enabledSet.has(fileName),
                hasSettings: false,
                update: null,
            });
        }

        const [modsData, batchUpdates, settingsFlags] = await Promise.all([
            ModManager.fetchMods().catch(() => ({ plugins: [], themes: [] })),
            ModManager.checkAllInstalledPluginUpdates(checkUpdates).catch(() => []),
            Promise.all(installedEntries.map((item) => checkPluginHasSettings(item.fileName))),
        ]);

        const iconByFile = new Map<string, string>();
        for (const raw of (modsData.plugins || []) as Array<ModMetaData & { icon?: string }>) {
            if (raw?.download && typeof raw.icon === "string" && raw.icon.trim()) {
                iconByFile.set(Helpers.getFileNameFromUrl(raw.download), raw.icon.trim());
            }
        }

        const updateByFile = new Map(batchUpdates.map((u) => [u.fileName, u]));
        let updateCount = 0;
        installedEntries.forEach((item, idx) => {
            item.hasSettings = Boolean(settingsFlags[idx]);
            const hubIcon = iconByFile.get(item.fileName);
            if (hubIcon) item.icon = hubIcon;
            const u = updateByFile.get(item.fileName);
            if (u) {
                item.update = {
                    newVersion: u.newVersion,
                    newContent: u.newContent,
                    newMetaData: { name: u.name, version: u.newVersion, changelog: u.changelog },
                    changelog: u.changelog,
                    updateUrl: u.updateUrl,
                    registryVersion: u.registryVersion,
                };
                updateCount++;
            }
        });

        const installedFileSet = new Set(installedFiles);
        const availableEntries: AvailablePluginEntry[] = [];
        for (const raw of (modsData.plugins || []) as ModMetaData[]) {
            if (!raw?.download) continue;
            const fileName = Helpers.getFileNameFromUrl(raw.download);
            if (installedFileSet.has(fileName)) continue;
            availableEntries.push({ fileName, mod: raw });
        }

        modalState.installed = installedEntries;
        modalState.available = availableEntries;
        modalState.hasUpdates = updateCount > 0;
        setPendingPluginUpdates(
            installedEntries
                .filter((p) => Boolean(p.update))
                .map((p) => ({
                    fileName: p.fileName,
                    name: p.name,
                    currentVersion: p.version,
                    newVersion: p.update!.newVersion,
                    newContent: p.update!.newContent,
                    changelog: p.update!.changelog,
                    updateUrl: p.update!.updateUrl,
                    registryVersion: p.update!.registryVersion,
                }))
        );
        modalState.statusText = updateCount > 0
            ? `${updateCount} ${updateCount === 1 ? "update" : "updates"} available`
            : checkUpdates
              ? `All plugins up to date · ${installedEntries.length} installed`
              : `${installedEntries.length} installed · ${availableEntries.length} available`;
        modalState.statusTone = updateCount > 0 ? "accent" : checkUpdates ? "success" : "neutral";
        modalState.statusShowReload = false;
    } catch (err) {
        logger.error(`Plugins modal refresh failed: ${(err as Error).message}`);
        modalState.statusText = "Could not load plugin catalog";
        modalState.statusTone = "error";
        modalState.statusShowReload = false;
    } finally {
        modalState.loading = false;
        updateModalUI(false);
    }
}

const PM_BG_STYLE_ID = "imberio-pm-bg-css";
let pmCloseTimer: ReturnType<typeof setTimeout> | null = null;
let unifiedListenersBound = false;

function ensurePmBgStyle(): void {
    if (document.getElementById(PM_BG_STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = PM_BG_STYLE_ID;
    st.textContent = `
        html.imberio-pm-open .route-container:last-child {
            transform: scale(0.97) !important;
            filter: blur(14px) brightness(0.52) saturate(1.12) !important;
            transform-origin: center center !important;
            transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1), filter 300ms cubic-bezier(0.22, 1, 0.36, 1) !important;
            pointer-events: none !important;
        }
        html.imberio-pm-open.imberio-pm-closing .route-container:last-child {
            transform: scale(1) !important;
            filter: blur(0px) brightness(1) saturate(1) !important;
            transition: transform 210ms cubic-bezier(0.22, 1, 0.36, 1), filter 210ms cubic-bezier(0.22, 1, 0.36, 1) !important;
        }
    `;
    (document.head || document.documentElement).appendChild(st);
}

function bindUnifiedPluginsBridge(): void {
    if (unifiedListenersBound) return;
    unifiedListenersBound = true;
    document.documentElement.dataset.imberioUnifiedPlugins = "1";
    window.addEventListener("imberio:open-plugins-modal-seamless", () => {
        openPluginsModal(true);
    });
}

if (typeof document !== "undefined" && document.documentElement) {
    bindUnifiedPluginsBridge();
} else if (typeof window !== "undefined") {
    window.addEventListener("DOMContentLoaded", bindUnifiedPluginsBridge, { once: true });
}

export function closePluginsModal(instant = false): void {
    closeDeleteConfirmDialog();
    if (!modalState.open) return;
    modalState.open = false;
    removeEscLayer("plugins-modal");
    if (pmCloseTimer) {
        clearTimeout(pmCloseTimer);
        pmCloseTimer = null;
    }
    const host = document.getElementById(HOST_ID);
    const backdrop = host?.shadowRoot?.getElementById("pm-backdrop");
    if (instant || !backdrop) {
        document.documentElement.classList.remove("imberio-pm-open", "imberio-pm-closing");
        host?.remove();
        return;
    }
    document.documentElement.classList.add("imberio-pm-closing");
    backdrop.classList.remove("no-anim");
    backdrop.classList.add("closing");
    pmCloseTimer = setTimeout(() => {
        pmCloseTimer = null;
        document.documentElement.classList.remove("imberio-pm-open", "imberio-pm-closing");
        document.getElementById(HOST_ID)?.remove();
    }, 205);
}

export function openPluginsModal(skipEntrance = false): void {
    bindUnifiedPluginsBridge();
    ensurePmBgStyle();
    if (pmCloseTimer) {
        clearTimeout(pmCloseTimer);
        pmCloseTimer = null;
    }
    modalState.open = true;
    modalState.query = "";
    document.documentElement.classList.remove("imberio-pm-closing");
    document.documentElement.classList.add("imberio-pm-open");
    const shadow = ensureShell();
    const backdrop = shadow.getElementById("pm-backdrop");
    if (backdrop) {
        backdrop.classList.remove("closing");
        backdrop.classList.toggle("no-anim", Boolean(skipEntrance));
    }
    updateModalUI(false);
    void refreshModalData(false);

    pushEscLayer({
        id: "plugins-modal",
        tier: "modal",
        isOpen: () => modalState.open,
        close: () => closePluginsModal(),
    });
}

export function mountEmbeddedPluginsUI(container: HTMLElement): void {
    let host = container.querySelector<HTMLElement>(`#${EMBEDDED_HOST_ID}`);
    if (!host) {
        host = document.createElement("div");
        host.id = EMBEDDED_HOST_ID;
        host.style.cssText = "display:block;width:100%;";
        container.appendChild(host);
    }

    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
    if (!shadow.getElementById("pm-sheet")) {
        shadow.innerHTML = `
            <style>
                ${getShadowStyles()}
                :host {
                    position: static !important;
                    inset: auto !important;
                    z-index: auto !important;
                    display: block !important;
                    width: 100% !important;
                }
                .embed-shell {
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                }
                .embed-shell .bar {
                    padding: 4px 0 18px;
                    background: transparent;
                    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
                }
                .embed-shell .status-strip {
                    padding: 12px 0 0;
                }
                .embed-shell .body {
                    padding: 16px 0 32px;
                    overflow: visible;
                }
            </style>
            <div class="embed-shell" id="pm-sheet">
                <div class="bar">
                    <div class="search-wrap">
                        <span class="search-ico">${ICON_SEARCH}</span>
                        <input id="pm-search" class="search" type="search" placeholder="Search plugins..." spellcheck="false" />
                    </div>
                    <div class="tabs">
                        <button type="button" class="tab active" data-pm-filter="all">All <span class="tab-count" id="pm-cnt-all">0</span></button>
                        <button type="button" class="tab" data-pm-filter="installed">Installed <span class="tab-count" id="pm-cnt-installed">0</span></button>
                        <button type="button" class="tab" data-pm-filter="available">Available <span class="tab-count" id="pm-cnt-available">0</span></button>
                    </div>
                    <div class="hd-acts">
                        <button type="button" class="btn primary" id="pm-refresh-btn" data-pm-refresh="1">${ICON_REFRESH} Refresh</button>
                        <button type="button" class="btn" data-pm-folder="1">${ICON_FOLDER} Folder</button>
                    </div>
                </div>
                <div class="status-strip" id="pm-status-strip" hidden>
                    <div class="status-pill" id="pm-status-pill" role="status" aria-live="polite">
                        <span class="status-dot-ind" aria-hidden="true"></span>
                        <span class="status-text" id="pm-sub"></span>
                        <button type="button" class="status-action" id="pm-status-reload" data-pm-reload="1" hidden>Reload</button>
                    </div>
                </div>
                <div class="body" id="pm-body"></div>
            </div>
        `;
        bindSheetInteractions(shadow);
    }

    modalState.query = "";
    updateModalUI(false);
    void refreshModalData(false);
}

function bindSheetInteractions(shadow: ShadowRoot): void {
    const searchInput = shadow.getElementById("pm-search") as HTMLInputElement | null;
    if (searchInput) {
        const stopKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") e.stopPropagation();
        };
        searchInput.addEventListener("keydown", stopKey);
        searchInput.addEventListener("keyup", stopKey);
        searchInput.addEventListener("input", () => {
            modalState.query = searchInput.value;
            updateModalUI(false);
        });
    }

    const sheet = shadow.getElementById("pm-sheet");
    sheet?.addEventListener("click", async (e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;

        const routeBtn = target.closest<HTMLElement>("[data-pm-route]");
        if (routeBtn) {
            const targetRoute = routeBtn.dataset.pmRoute;
            if (targetRoute && targetRoute !== "#/plugins") {
                window.dispatchEvent(new Event("imberio:prepare-modal-switch"));
                closePluginsModal(true);
                location.hash = targetRoute;
            }
            return;
        }
        if (target.closest("[data-pm-close]")) {
            closePluginsModal();
            return;
        }
        if (target.closest("[data-pm-refresh]")) {
            void refreshModalData(true);
            return;
        }
        if (target.closest("[data-pm-folder]")) {
            ModManager.openFolder(Properties.pluginsPath);
            return;
        }
        if (target.closest("[data-pm-reload]")) {
            closePluginsModal();
            void reloadAppClean();
            return;
        }

        const settingsBtn = target.closest<HTMLElement>("[data-pm-settings]");
        if (settingsBtn) {
            const fileName = settingsBtn.dataset.pmSettings;
            const entry = modalState.installed.find((p) => p.fileName === fileName);
            if (!fileName || !entry) return;
            await openInstalledPluginSettings(entry);
            return;
        }

        const filterBtn = target.closest<HTMLElement>("[data-pm-filter]");
        if (filterBtn) {
            const f = filterBtn.dataset.pmFilter;
            if ((f === "all" || f === "installed" || f === "available") && f !== modalState.filter) {
                modalState.filter = f;
                const bodyEl = shadow.getElementById("pm-body");
                if (bodyEl) bodyEl.scrollTop = 0;
                updateModalUI(true);
            }
            return;
        }

        const toggleBtn = target.closest<HTMLElement>("[data-pm-toggle]");
        if (toggleBtn) {
            const fileName = toggleBtn.dataset.pmToggle;
            const entry = modalState.installed.find((p) => p.fileName === fileName);
            if (!fileName || !entry) return;
            const pluginBaseName = getPluginBaseName(fileName);
            if (entry.enabled) {
                modController.unloadPlugin(fileName);
                void settingsAPI.clearRegisteredSettings(pluginBaseName).catch(() => {});
                entry.enabled = false;
                entry.hasSettings = false;
                setStatusFeedback(`Disabled ${entry.name} — reload to fully unload`, {
                    tone: "accent",
                    showReload: true,
                });
                updateModalUI(false);
            } else {
                modController.loadPlugin(fileName);
                entry.enabled = true;
                setStatusFeedback(`Enabled ${entry.name}`, { tone: "success", showReload: false });
                toggleBtn.classList.toggle("on", true);
                toggleBtn.title = "Disable plugin";
                const card = toggleBtn.closest(".card");
                if (card) card.classList.toggle("is-off", false);
                const dot = card?.querySelector(".status-dot");
                if (dot) dot.classList.toggle("on", true);
                for (const delay of [120, 450]) {
                    window.setTimeout(() => {
                        if (!entry.enabled || entry.hasSettings) return;
                        void checkPluginHasSettings(fileName).then((has) => {
                            if (has && entry.enabled && !entry.hasSettings) {
                                entry.hasSettings = true;
                                updateModalUI(false);
                            }
                        });
                    }, delay);
                }
            }
            return;
        }

        const updateBtn = target.closest<HTMLElement>("[data-pm-update]");
        if (updateBtn) {
            const fileName = updateBtn.dataset.pmUpdate;
            const entry = modalState.installed.find((p) => p.fileName === fileName);
            if (!fileName || !entry?.update) return;
            const u = entry.update;
            const rawNotes = (u.changelog || "").trim();
            const notesBlock = rawNotes
                ? `\n\nWhat's New:\n${rawNotes.split(/\s*;\s*/).map((line) => `• ${line}`).join("\n")}`
                : "\n\nNo changelog summary provided.";
            const isNonRegistry = u.registryVersion !== u.newVersion;
            const buttons = isNonRegistry
                ? ["Update & Reload", "Cancel", "View Source Code"]
                : ["Update & Reload", "Cancel"];

            const choice = await ipcRenderer.invoke(
                "show-alert",
                isNonRegistry ? "warning" : "info",
                `Update ${entry.name}`,
                `${entry.name}: v${entry.version} → v${u.newVersion}${notesBlock}\n\niMBerio will refresh automatically to apply the update.`,
                buttons
            );
            if (choice === 0) {
                setStatusFeedback(`Updating ${entry.name} to v${u.newVersion}...`, { tone: "accent" });
                ModManager.saveModFile(fileName, "plugin", u.newContent);
                closePluginsModal();
                void reloadAppClean();
            } else if (isNonRegistry && choice === 2 && u.updateUrl) {
                void Helpers.openExternalSafe(u.updateUrl);
            }
            return;
        }

        const deleteBtn = target.closest<HTMLElement>("[data-pm-delete]");
        if (deleteBtn) {
            const fileName = deleteBtn.dataset.pmDelete;
            const entry = modalState.installed.find((p) => p.fileName === fileName);
            if (!fileName || !entry) return;
            openDeleteConfirmDialog(entry, () => {
                const pluginBaseName = getPluginBaseName(fileName);
                setDefaultDismissed(fileName, true);
                modController.unloadPlugin(fileName);
                void settingsAPI.clearRegisteredSettings(pluginBaseName).catch(() => {});
                modController.removeModUI(fileName, "plugin");
                setStatusFeedback(`Deleted ${entry.name}`, { tone: "neutral" });
                void refreshModalData(false);
            });
            return;
        }

        const installBtn = target.closest<HTMLButtonElement>("[data-pm-install]");
        if (installBtn) {
            const fileName = installBtn.dataset.pmInstall;
            const item = modalState.available.find((a) => a.fileName === fileName);
            if (!item) return;
            installBtn.disabled = true;
            installBtn.textContent = "Installing...";
            setStatusFeedback(`Installing ${item.mod.name || fileName}...`, { tone: "neutral" });
            try {
                const savedPath = await ModManager.downloadMod(item.mod.download, "plugin", item.mod.sha256);
                const savedName = basename(savedPath);
                setDefaultDismissed(savedName, false);
                modController.loadPlugin(savedName);
                setStatusFeedback(`Installed ${item.mod.name || savedName}`, { tone: "success" });
                void refreshModalData(false);
            } catch (err) {
                logger.error(`Install failed: ${(err as Error).message}`);
                setStatusFeedback(`Install failed for ${item.mod.name || fileName}`, { tone: "error" });
                installBtn.disabled = false;
                installBtn.innerHTML = `${ICON_DOWNLOAD} Install`;
            }
        }
    });
}

function ensureShell(): ShadowRoot {
    let host = document.getElementById(HOST_ID);
    if (host?.shadowRoot && host.shadowRoot.getElementById("pm-sheet")) {
        return host.shadowRoot;
    }

    if (!host) {
        host = document.createElement("div");
        host.id = HOST_ID;
        document.body.appendChild(host);
    }
    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
        <style>${getShadowStyles()}</style>
        <div class="backdrop" id="pm-backdrop">
            <div class="sheet" id="pm-sheet">
                <div class="hd">
                    <div class="switcher">
                        <button type="button" class="sw-btn" data-pm-route="#/settings">Settings</button>
                        <button type="button" class="sw-btn" data-pm-route="#/addons">Addons</button>
                        <button type="button" class="sw-btn active" data-pm-route="#/plugins">Plugins</button>
                    </div>
                </div>
                <div class="bar">
                    <div class="search-wrap">
                        <span class="search-ico">${ICON_SEARCH}</span>
                        <input id="pm-search" class="search" type="search" placeholder="Search plugins..." spellcheck="false" />
                    </div>
                    <div class="tabs">
                        <button type="button" class="tab active" data-pm-filter="all">All <span class="tab-count" id="pm-cnt-all">0</span></button>
                        <button type="button" class="tab" data-pm-filter="installed">Installed <span class="tab-count" id="pm-cnt-installed">0</span></button>
                        <button type="button" class="tab" data-pm-filter="available">Available <span class="tab-count" id="pm-cnt-available">0</span></button>
                    </div>
                    <div class="hd-acts">
                        <button type="button" class="btn primary" id="pm-refresh-btn" data-pm-refresh="1">${ICON_REFRESH} Refresh</button>
                        <button type="button" class="btn" data-pm-folder="1">${ICON_FOLDER} Folder</button>
                    </div>
                </div>
                <div class="status-strip" id="pm-status-strip" hidden>
                    <div class="status-pill" id="pm-status-pill" role="status" aria-live="polite">
                        <span class="status-dot-ind" aria-hidden="true"></span>
                        <span class="status-text" id="pm-sub"></span>
                        <button type="button" class="status-action" id="pm-status-reload" data-pm-reload="1" hidden>Reload</button>
                    </div>
                </div>
                <div class="body" id="pm-body"></div>
            </div>
        </div>
    `;

    const backdrop = shadow.getElementById("pm-backdrop");
    if (backdrop) {
        backdrop.addEventListener("mousedown", (e) => {
            backdropDownOnBackdrop = e.target === backdrop;
        });
        backdrop.addEventListener("click", (e) => {
            if (e.target === backdrop && backdropDownOnBackdrop) {
                closePluginsModal();
            }
            backdropDownOnBackdrop = false;
        });
    }

    bindSheetInteractions(shadow);
    return shadow;
}

function updateModalUI(animateSwap: boolean): void {
    const embeddedHost = document.getElementById(EMBEDDED_HOST_ID);
    const embeddedShadow = embeddedHost?.isConnected ? embeddedHost.shadowRoot : null;

    if (!modalState.open && !embeddedShadow) {
        document.getElementById(HOST_ID)?.remove();
        return;
    }

    const targets: ShadowRoot[] = [];
    if (embeddedShadow) targets.push(embeddedShadow);
    if (modalState.open) targets.push(ensureShell());

    for (const shadow of targets) {
        renderIntoShadow(shadow, animateSwap);
    }
}

function renderIntoShadow(shadow: ShadowRoot, animateSwap: boolean): void {

    // Update inline status pill
    syncStatusInShadow(shadow);

    // Update refresh button
    const refreshBtn = shadow.getElementById("pm-refresh-btn") as HTMLButtonElement | null;
    if (refreshBtn) {
        refreshBtn.disabled = modalState.loading;
        refreshBtn.classList.toggle("spin", modalState.loading);
        refreshBtn.innerHTML = `${ICON_REFRESH} ${modalState.loading ? "Checking..." : "Refresh"}`;
    }

    // Update tab counts & active tab
    const cntAll = shadow.getElementById("pm-cnt-all");
    const cntInst = shadow.getElementById("pm-cnt-installed");
    const cntAvail = shadow.getElementById("pm-cnt-available");
    if (cntAll) cntAll.textContent = String(modalState.installed.length + modalState.available.length);
    if (cntInst) cntInst.textContent = String(modalState.installed.length);
    if (cntAvail) cntAvail.textContent = String(modalState.available.length);

    shadow.querySelectorAll<HTMLElement>("[data-pm-filter]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.pmFilter === modalState.filter);
    });

    // Update body content only
    const q = modalState.query.trim().toLowerCase();
    const matchQ = (name: string, desc: string, author: string) =>
        !q || `${name} ${desc} ${author}`.toLowerCase().includes(q);

    const installed = modalState.filter === "available"
        ? []
        : modalState.installed.filter((p) => matchQ(p.name, p.description, p.author));
    const available = modalState.filter === "installed"
        ? []
        : modalState.available.filter((a) => matchQ(a.mod.name || "", a.mod.description || "", a.mod.author || ""));

    const installedHtml = installed.length
        ? `
        <div class="section">
            <div class="sec-hd"><span>Installed</span><span>${installed.length}</span></div>
            <div class="grid">
                ${installed
                    .map(
                        (p) => `
                        <div class="card installed${p.enabled ? "" : " is-off"}">
                            ${p.icon ? `<img class="plugin-icon" src="${escapeHtml(p.icon)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}
                            <div class="card-mid">
                                <div class="name-row">
                                    <span class="status-dot ${p.enabled ? "on" : ""}" title="${p.enabled ? "Active" : "Disabled"}"></span>
                                    <span class="name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
                                    <span class="ver">v${escapeHtml(p.version)}</span>
                                </div>
                                <div class="desc" title="${escapeHtml(p.description)}">${escapeHtml(p.description)}</div>
                            </div>
                            <div class="card-right">
                                <button type="button" class="switch ${p.enabled ? "on" : ""}" data-pm-toggle="${escapeHtml(p.fileName)}" title="${p.enabled ? "Disable plugin" : "Enable plugin"}"></button>
                                <div class="card-right-acts">
                                    ${
                                        p.update
                                            ? `<button type="button" class="btn update" data-pm-update="${escapeHtml(p.fileName)}">v${escapeHtml(p.update.newVersion)}</button>`
                                            : ""
                                    }
                                    ${
                                        p.hasSettings
                                            ? `<button type="button" class="btn icon-only settings" data-pm-settings="${escapeHtml(p.fileName)}" title="Plugin settings" aria-label="Configure ${escapeHtml(p.name)}">${ICON_SETTINGS}</button>`
                                            : ""
                                    }
                                    <button type="button" class="btn icon-only danger" data-pm-delete="${escapeHtml(p.fileName)}" title="Delete plugin" aria-label="Delete ${escapeHtml(p.name)}">${ICON_TRASH}</button>
                                </div>
                            </div>
                        </div>`
                    )
                    .join("")}
            </div>
        </div>`
        : "";

    const availableHtml = available.length
        ? `
        <div class="section">
            <div class="sec-hd"><span>Available in Hub</span><span>${available.length}</span></div>
            <div class="grid">
                ${available
                    .map(
                        (a) => {
                            const modIcon = (a.mod as ModMetaData & { icon?: string }).icon;
                            return `
                        <div class="card">
                            ${modIcon ? `<img class="plugin-icon" src="${escapeHtml(modIcon)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}
                            <div class="card-mid">
                                <div class="name-row">
                                    <span class="name" title="${escapeHtml(a.mod.name || a.fileName)}">${escapeHtml(a.mod.name || a.fileName)}</span>
                                    <span class="ver">v${escapeHtml(a.mod.version || "1.0.0")}</span>
                                </div>
                                <div class="desc" title="${escapeHtml(a.mod.description || "")}">${escapeHtml(a.mod.description || "No description provided.")}</div>
                            </div>
                            <div class="card-right">
                                <button type="button" class="btn install" data-pm-install="${escapeHtml(a.fileName)}">${ICON_DOWNLOAD} Install</button>
                            </div>
                        </div>`;
                        }
                    )
                    .join("")}
            </div>
        </div>`
        : "";

    const bodyContent =
        installedHtml || availableHtml
            ? `${installedHtml}${availableHtml}`
            : `<div class="empty">${modalState.loading ? "Loading plugins..." : "No matching plugins found."}</div>`;

    const bodyEl = shadow.getElementById("pm-body");
    if (bodyEl) {
        bodyEl.innerHTML = `<div class="body-inner ${animateSwap ? "swap-anim" : ""}">${bodyContent}</div>`;
    }
}

import { SELECTORS } from "../../../constants";
import {
    isShowUiOnPauseEnabled,
    setShowUiOnPauseEnabledState,
    syncShowUiOnPauseSettingsUI,
} from "../player/pauseUiControl";

const ROW_ATTR = "data-enhanced-pause-ui-row";
const TOGGLE_ATTR = "data-enhanced-pause-ui-toggle";
const SWITCH_ID = "nativeShowUiOnPauseToggle";
const PAUSE_UI_TOOLTIP =
    "Keep the back button, title bar, and player controls visible when paused. Turn off to hide all UI on pause (hover over the player to reveal, move cursor away to hide).";

let syncTimer: number | null = null;

function findPlayerControlsAnchor(): HTMLElement | null {
    const pages = Array.from(document.querySelectorAll<HTMLElement>(SELECTORS.SETTINGS_PAGE));
    // Prefer the active/topmost stacked route container
    for (let i = pages.length - 1; i >= 0; i--) {
        const page = pages[i];
        const hit =
            page.querySelector<HTMLElement>('[data-row="loadingStats"]') ??
            page.querySelector<HTMLElement>('[data-row="clock"]');
        if (hit) return hit;
    }
    return null;
}

function classListWithout(el: Element | null | undefined, prefixes: readonly string[]): string {
    if (!el) return "";
    return Array.from(el.classList)
        .filter((c) => !prefixes.some((p) => c.startsWith(p)))
        .join(" ");
}

function applySwitchVisual(switchEl: HTMLElement | null): void {
    if (!switchEl) return;
    const checked = isShowUiOnPauseEnabled();
    switchEl.classList.toggle("checked", checked);
    switchEl.setAttribute("aria-checked", checked ? "true" : "false");
}

function runSyncNativePlayerPauseUiRow(): void {
    if (!location.hash.startsWith("#/settings/player")) return;

    const anchor = findPlayerControlsAnchor();
    if (!anchor || !anchor.parentElement) return;

    // Remove any duplicate or orphaned rows outside the active anchor container
    const allRows = Array.from(document.querySelectorAll<HTMLElement>(`[${ROW_ATTR}]`));
    let existing: HTMLElement | null = null;
    for (const row of allRows) {
        if (row.parentElement === anchor.parentElement && !existing) {
            existing = row;
        } else {
            row.remove();
        }
    }

    if (existing) {
        if (existing.previousElementSibling !== anchor) {
            anchor.after(existing);
        }
        const sw = existing.querySelector<HTMLElement>('[role="switch"]');
        if (sw) {
            sw.id = SWITCH_ID;
            sw.setAttribute(TOGGLE_ATTR, "true");
            applySwitchVisual(sw);
        }
        syncShowUiOnPauseSettingsUI();
        return;
    }

    const headingEl = anchor.querySelector<HTMLElement>('[class*="heading-"]');
    const textEl = anchor.querySelector<HTMLElement>('[class*="text-"]');
    const labelEl = anchor.querySelector<HTMLElement>('[class*="label-"]');
    const controlEl = anchor.querySelector<HTMLElement>('[class*="control-"]');
    const sampleSwitch = anchor.querySelector<HTMLElement>('[role="switch"]');
    const sampleThumb = sampleSwitch?.firstElementChild as HTMLElement | null;

    const row = document.createElement("div");
    row.setAttribute(ROW_ATTR, "true");
    row.setAttribute("data-row", "show-ui-on-pause");
    row.title = PAUSE_UI_TOOLTIP;
    row.className = classListWithout(anchor, ["hit-"]);

    const heading = document.createElement("div");
    heading.className = headingEl?.className ?? "";

    const text = document.createElement("div");
    text.className = textEl?.className ?? "";

    const label = document.createElement("div");
    label.className = labelEl?.className ?? "";
    label.textContent = "Show UI on Pause";
    text.appendChild(label);
    heading.appendChild(text);

    const control = document.createElement("div");
    control.className = controlEl?.className ?? "";

    const switchEl = document.createElement("div");
    switchEl.id = SWITCH_ID;
    switchEl.setAttribute(TOGGLE_ATTR, "true");
    switchEl.setAttribute("tabindex", "0");
    switchEl.setAttribute("role", "switch");
    switchEl.setAttribute("aria-label", "Show UI on Pause");
    switchEl.title = PAUSE_UI_TOOLTIP;
    switchEl.className = sampleSwitch
        ? Array.from(sampleSwitch.classList).filter((c) => c !== "checked").join(" ")
        : "enhanced-toggle";

    const thumb = document.createElement("div");
    thumb.className = sampleThumb?.className ?? "";
    switchEl.appendChild(thumb);

    const toggleNow = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        setShowUiOnPauseEnabledState(!isShowUiOnPauseEnabled());
    };

    switchEl.addEventListener("click", toggleNow);
    switchEl.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
            toggleNow(e);
        }
    });

    applySwitchVisual(switchEl);
    control.appendChild(switchEl);
    row.appendChild(heading);
    row.appendChild(control);
    anchor.after(row);
    syncShowUiOnPauseSettingsUI();
}

export function syncNativePlayerPauseUiRow(): void {
    if (!location.hash.startsWith("#/settings/player")) {
        if (syncTimer !== null) {
            window.clearTimeout(syncTimer);
            syncTimer = null;
        }
        return;
    }
    if (syncTimer !== null) return;
    syncTimer = window.setTimeout(() => {
        syncTimer = null;
        runSyncNativePlayerPauseUiRow();
    }, 35);
}

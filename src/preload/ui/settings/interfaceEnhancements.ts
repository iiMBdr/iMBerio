import { SELECTORS } from "../../../constants";
import {
    applyWindowControlsStyle,
    getWindowControlsStyle,
    isCustomWindowsTitleBarActive,
    renderWindowControlsStripHTML,
    WINDOW_CONTROLS_PRESETS,
    WindowControlsStyleId,
} from "../titleBar";

const ROW_ATTR = "data-enhanced-wc-row";
const STYLE_ID = "enhanced-wc-picker-style";
const POPOVER_ID = "enhanced-wc-grid-popover";

const CHEVRON_SVG = `<svg class="enhanced-wc-chev" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 10l5 5 5-5z"></path></svg>`;

let syncTimer: number | null = null;
let popoverOpen = false;
let activeTriggerEl: HTMLButtonElement | null = null;
let outsideClickHandler: ((e: PointerEvent) => void) | null = null;
let keydownHandler: ((e: KeyboardEvent) => void) | null = null;
let repositionHandler: (() => void) | null = null;
let routeCloseHandler: (() => void) | null = null;
let styleChangeBound = false;

function ensurePickerStyles(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        [${ROW_ATTR}] .enhanced-wc-control {
            display: flex !important;
            flex-wrap: wrap;
            align-items: center;
            justify-content: flex-end;
            gap: 10px;
            flex: 0 1 auto !important;
            width: auto !important;
            max-width: none !important;
            min-width: 0;
        }
        .enhanced-wc-chip {
            height: 36px;
            padding: 0 10px;
            border-radius: 999px;
            background: rgba(11, 10, 24, 0.72);
            border: 1px solid rgba(255, 255, 255, 0.09);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
            flex-shrink: 0;
        }
        .enhanced-wc-trigger {
            height: 40px;
            min-width: 176px;
            max-width: 220px;
            padding: 0 16px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.08);
            background: var(--overlay-color, rgba(255, 255, 255, 0.07));
            color: var(--primary-foreground-color, rgba(255, 255, 255, 0.92));
            font: inherit;
            font-size: 0.9rem;
            font-weight: 500;
            display: inline-flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            cursor: pointer;
            outline: none;
            transition: background-color 0.14s ease, border-color 0.14s ease;
        }
        .enhanced-wc-trigger:hover,
        .enhanced-wc-trigger.open {
            background: rgba(255, 255, 255, 0.12);
            border-color: rgba(164, 128, 242, 0.58);
        }
        .enhanced-wc-trigger-label {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .enhanced-wc-chev {
            width: 16px;
            height: 16px;
            flex-shrink: 0;
            opacity: 0.65;
            transition: transform 0.15s ease, opacity 0.15s ease;
        }
        .enhanced-wc-trigger.open .enhanced-wc-chev {
            transform: rotate(180deg);
            opacity: 1;
        }
        #${POPOVER_ID} {
            position: fixed;
            margin: 0;
            inset: auto;
            z-index: 2147483647;
            width: 440px;
            max-width: calc(100vw - 24px);
            padding: 10px;
            border-radius: 20px;
            background: #1a1732;
            border: 1px solid rgba(164, 128, 242, 0.28);
            box-shadow: 0 22px 54px rgba(0, 0, 0, 0.76);
            display: none;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
            box-sizing: border-box;
            color: #f3f2fa;
            font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
        }
        #${POPOVER_ID}.is-open {
            display: grid;
            animation: enhancedWcPopIn 140ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes enhancedWcPopIn {
            from { opacity: 0; transform: translateY(-5px) scale(0.98); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .enhanced-wc-card {
            border-radius: 14px;
            padding: 9px 10px 10px;
            background: rgba(19, 17, 38, 0.86);
            border: 1px solid rgba(255, 255, 255, 0.08);
            cursor: pointer;
            transition: border-color 0.14s ease, background-color 0.14s ease, transform 0.12s ease;
            user-select: none;
            box-sizing: border-box;
        }
        .enhanced-wc-card:hover {
            border-color: rgba(255, 255, 255, 0.22);
            background: rgba(34, 30, 66, 0.92);
        }
        .enhanced-wc-card.is-selected {
            background: rgba(123, 91, 245, 0.2);
            border-color: rgba(164, 128, 242, 0.68);
        }
        .enhanced-wc-card-stage {
            height: 30px;
            border-radius: 9px;
            background: #0d0c1b;
            border: 1px solid rgba(255, 255, 255, 0.08);
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding-left: 10px;
            margin-bottom: 8px;
            overflow: hidden;
        }
        .enhanced-wc-card-brand {
            font-size: 11px;
            font-weight: 500;
            color: rgba(255, 255, 255, 0.48);
            pointer-events: none;
        }
        .enhanced-wc-card-foot {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
        }
        .enhanced-wc-card-name {
            font-size: 12.5px;
            font-weight: 600;
            color: #ffffff;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .enhanced-wc-card-tag {
            font-size: 11px;
            font-weight: 600;
            color: rgba(255, 255, 255, 0.42);
            flex-shrink: 0;
        }
        .enhanced-wc-card.is-selected .enhanced-wc-card-tag {
            color: #c4b5fd;
            font-size: 12.5px;
            font-weight: 700;
        }
        @media (max-width: 520px) {
            #${POPOVER_ID} {
                grid-template-columns: 1fr;
            }
        }
    `;
    document.head.appendChild(style);
}

function getOrCreatePopover(): HTMLElement {
    let pop = document.getElementById(POPOVER_ID);
    if (!pop) {
        pop = document.createElement("div");
        pop.id = POPOVER_ID;
        pop.setAttribute("role", "listbox");
        pop.setAttribute("aria-label", "Window control styles");
        try {
            pop.setAttribute("popover", "manual");
        } catch {
            // Fallback to fixed z-index: 2147483647
        }
        pop.addEventListener("click", (e) => {
            const card = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-wc-pick]");
            const id = card?.getAttribute("data-wc-pick") as WindowControlsStyleId | null;
            if (!id) return;
            e.preventDefault();
            e.stopPropagation();
            applyWindowControlsStyle(id);
            closePopover();
        });
        pop.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            const card = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-wc-pick]");
            const id = card?.getAttribute("data-wc-pick") as WindowControlsStyleId | null;
            if (!id) return;
            e.preventDefault();
            e.stopPropagation();
            applyWindowControlsStyle(id);
            closePopover();
            activeTriggerEl?.focus();
        });
    }
    return pop;
}

function positionPopover(): void {
    if (!popoverOpen || !activeTriggerEl) return;
    if (!activeTriggerEl.isConnected) {
        closePopover();
        return;
    }
    const pop = document.getElementById(POPOVER_ID);
    if (!pop) return;
    const rect = activeTriggerEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
        closePopover();
        return;
    }
    const popWidth = Math.min(440, window.innerWidth - 24);
    pop.style.width = `${popWidth}px`;
    const left = Math.max(12, Math.min(Math.round(rect.right - popWidth), window.innerWidth - popWidth - 12));
    const popHeight = pop.offsetHeight || 276;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < popHeight + 8 && spaceAbove > spaceBelow;

    pop.style.left = `${left}px`;
    if (openUp) {
        pop.style.top = "auto";
        pop.style.bottom = `${Math.round(window.innerHeight - rect.top + 8)}px`;
    } else {
        pop.style.bottom = "auto";
        pop.style.top = `${Math.round(rect.bottom + 8)}px`;
    }
}

function renderPopoverContents(): void {
    const pop = getOrCreatePopover();
    const current = getWindowControlsStyle();
    pop.innerHTML = WINDOW_CONTROLS_PRESETS.map((preset) => {
        const selected = preset.id === current;
        return `<div class="enhanced-wc-card${selected ? " is-selected" : ""}" role="option" aria-selected="${selected ? "true" : "false"}" tabindex="0" data-wc-pick="${preset.id}">
            <div class="enhanced-wc-card-stage">
                <span class="enhanced-wc-card-brand">iMBerio</span>
                ${renderWindowControlsStripHTML(preset.id, false, "is-card-mini")}
            </div>
            <div class="enhanced-wc-card-foot">
                <span class="enhanced-wc-card-name">${preset.name}</span>
                <span class="enhanced-wc-card-tag">${selected ? "✓" : preset.tag}</span>
            </div>
        </div>`;
    }).join("");
}

function closePopover(): void {
    if (!popoverOpen) return;
    popoverOpen = false;
    activeTriggerEl?.classList.remove("open");
    activeTriggerEl?.setAttribute("aria-expanded", "false");
    const pop = document.getElementById(POPOVER_ID);
    if (pop) {
        pop.classList.remove("is-open");
        try {
            const popEl = pop as HTMLElement & { hidePopover?: () => void };
            if (typeof popEl.hidePopover === "function" && pop.matches(":popover-open")) {
                popEl.hidePopover();
            }
        } catch {
            // Ignore popover hide errors
        }
    }
    if (outsideClickHandler) {
        document.removeEventListener("pointerdown", outsideClickHandler, true);
        outsideClickHandler = null;
    }
    if (keydownHandler) {
        document.removeEventListener("keydown", keydownHandler, true);
        keydownHandler = null;
    }
    if (repositionHandler) {
        window.removeEventListener("resize", repositionHandler);
        window.removeEventListener("scroll", repositionHandler, true);
        repositionHandler = null;
    }
    if (routeCloseHandler) {
        window.removeEventListener("hashchange", routeCloseHandler);
        window.removeEventListener("popstate", routeCloseHandler);
        routeCloseHandler = null;
    }
}

function openPopover(trigger: HTMLButtonElement): void {
    const pop = getOrCreatePopover();
    const host = document.body || document.documentElement;
    if (host && pop.parentElement !== host) {
        host.appendChild(pop);
    }
    activeTriggerEl = trigger;
    popoverOpen = true;
    renderPopoverContents();
    trigger.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    pop.classList.add("is-open");
    try {
        const popEl = pop as HTMLElement & { showPopover?: () => void };
        if (typeof popEl.showPopover === "function" && !pop.matches(":popover-open")) {
            popEl.showPopover();
        }
    } catch {
        // Fallback to fixed z-index
    }
    positionPopover();
    requestAnimationFrame(positionPopover);

    outsideClickHandler = (e: PointerEvent) => {
        const target = e.target as Node | null;
        if (target && (pop.contains(target) || trigger.contains(target))) return;
        closePopover();
    };
    keydownHandler = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closePopover();
            trigger.focus();
        }
    };
    repositionHandler = () => positionPopover();
    routeCloseHandler = () => closePopover();

    document.addEventListener("pointerdown", outsideClickHandler, true);
    document.addEventListener("keydown", keydownHandler, true);
    window.addEventListener("resize", repositionHandler);
    window.addEventListener("scroll", repositionHandler, true);
    window.addEventListener("hashchange", routeCloseHandler);
    window.addEventListener("popstate", routeCloseHandler);
}

function refreshRowUI(row: HTMLElement): void {
    const current = getWindowControlsStyle();
    const preset = WINDOW_CONTROLS_PRESETS.find((p) => p.id === current) ?? WINDOW_CONTROLS_PRESETS[0];
    const chip = row.querySelector<HTMLElement>(".enhanced-wc-chip");
    if (chip) {
        chip.innerHTML = renderWindowControlsStripHTML(preset.id, false, "is-mini");
    }
    const label = row.querySelector<HTMLElement>(".enhanced-wc-trigger-label");
    if (label) {
        label.textContent = preset.name;
    }
    if (popoverOpen) {
        renderPopoverContents();
    }
}

function findThemeAnchor(): HTMLElement | null {
    const page = document.querySelector<HTMLElement>(SELECTORS.SETTINGS_PAGE);
    if (!page) return null;
    return (
        page.querySelector<HTMLElement>('[data-row="theme"]') ??
        page.querySelector<HTMLElement>('[data-row="lang"]')
    );
}

function classListWithout(el: Element | null | undefined, prefix: string): string {
    if (!el) return "";
    return Array.from(el.classList).filter((c) => !c.startsWith(prefix)).join(" ");
}

function runSyncInterfaceWindowControls(): void {
    if (process.platform !== "win32" || !isCustomWindowsTitleBarActive()) {
        document.querySelectorAll(`[${ROW_ATTR}]`).forEach((el) => el.remove());
        closePopover();
        return;
    }
    if (!location.hash.startsWith("#/settings")) {
        closePopover();
        return;
    }

    const anchor = findThemeAnchor();
    if (!anchor || !anchor.parentElement) {
        closePopover();
        return;
    }

    ensurePickerStyles();

    if (!styleChangeBound) {
        styleChangeBound = true;
        window.addEventListener("imberio:wc-style-changed", () => {
            const row = document.querySelector<HTMLElement>(`[${ROW_ATTR}]`);
            if (row) refreshRowUI(row);
        });
    }

    const existing = anchor.parentElement.querySelector<HTMLElement>(`[${ROW_ATTR}]`);
    if (existing) {
        if (existing.previousElementSibling !== anchor) {
            anchor.after(existing);
        }
        refreshRowUI(existing);
        return;
    }

    const headingEl = anchor.querySelector<HTMLElement>('[class*="heading-"]');
    const textEl = anchor.querySelector<HTMLElement>('[class*="text-"]');
    const labelEl = anchor.querySelector<HTMLElement>('[class*="label-"]');
    const controlEl = anchor.querySelector<HTMLElement>('[class*="control-"]');

    const row = document.createElement("div");
    row.setAttribute(ROW_ATTR, "true");
    row.setAttribute("data-row", "window-controls");
    row.className = `${classListWithout(anchor, "hit-")} enhanced-wc-row`.trim();

    const heading = document.createElement("div");
    heading.className = headingEl?.className ?? "";
    const text = document.createElement("div");
    text.className = textEl?.className ?? "";
    const label = document.createElement("div");
    label.className = labelEl?.className ?? "";
    label.textContent = "Window controls";
    text.appendChild(label);
    heading.appendChild(text);

    const control = document.createElement("div");
    const controlBase = classListWithout(controlEl, "wide-");
    control.className = `${controlBase} enhanced-wc-control`.trim();

    const chip = document.createElement("div");
    chip.className = "enhanced-wc-chip";
    chip.setAttribute("aria-hidden", "true");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "enhanced-wc-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `<span class="enhanced-wc-trigger-label"></span>${CHEVRON_SVG}`;
    trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (popoverOpen && activeTriggerEl === trigger) {
            closePopover();
        } else {
            openPopover(trigger);
        }
    });

    control.appendChild(chip);
    control.appendChild(trigger);
    row.appendChild(heading);
    row.appendChild(control);

    refreshRowUI(row);
    anchor.after(row);
}

export function syncInterfaceWindowControls(): void {
    if (process.platform !== "win32") return;
    if (!location.hash.startsWith("#/settings")) {
        if (syncTimer !== null) {
            window.clearTimeout(syncTimer);
            syncTimer = null;
        }
        closePopover();
        return;
    }
    if (syncTimer !== null) return;
    syncTimer = window.setTimeout(() => {
        syncTimer = null;
        runSyncInterfaceWindowControls();
    }, 40);
}

if (typeof window !== "undefined") {
    window.addEventListener("imberio:wc-titlebar-ready", () => {
        syncInterfaceWindowControls();
    });
}

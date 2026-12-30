import { subscribeBodyMutations } from "../../utils/domObserver";
import { pushEscLayer, removeEscLayer } from "./escKeyManager";

const STYLE_ID = "imberio-lib-sort-menu-css";
const TRIGGER_CLASS = "imberio-lib-sort-btn";
const MENU_ID = "imberio-lib-sort-portal-menu";
const ESC_LAYER_ID = "library-sort-dropdown";
const COLLAPSED_ATTR = "data-imberio-lib-collapsed";

const SLIDERS_ICON = `<svg class="imberio-ls-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="10" y1="18" x2="14" y2="18"/></svg>`;
const CHEVRON_ICON = `<svg class="imberio-ls-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;

interface ChipOption {
    value: string;
    label: string;
    active: boolean;
    el: HTMLElement;
}

let initialized = false;
let microQueued = false;
let activeMenuTrigger: HTMLButtonElement | null = null;

function isLastWatchedChip(el: HTMLElement, index: number, allChips: HTMLElement[]): boolean {
    const val = (el.getAttribute("data-value") || "").toLowerCase();
    const lbl = (el.textContent || "").trim().toLowerCase();
    if (/last[_-]?watched/i.test(val) || lbl === "last watched") return true;
    const anyExplicitLastWatched = allChips.some((c) => {
        const v = (c.getAttribute("data-value") || "").toLowerCase();
        const t = (c.textContent || "").trim().toLowerCase();
        return /last[_-]?watched/i.test(v) || t === "last watched";
    });
    return !anyExplicitLastWatched && index === 0;
}

function ensureStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        /* Keep only "Last Watched" visible inline in Library sort chips; collapse all other sort/filter chips into the circular dropdown */
        [class*="library-content-"] [class*="selectable-inputs-container-"] [${COLLAPSED_ATTR}="1"],
        [class*="library-content-"] [class*="selectable-inputs-container-"] [class*="chips-"] [data-value]:not(:first-child):not([data-value*="lastwatched" i]):not([data-value*="last_watched" i]) {
            display: none !important;
        }
        [class*="library-content-"] [class*="selectable-inputs-container-"] > [data-imberio-lib-chips-host="1"],
        [class*="library-content-"] [class*="selectable-inputs-container-"] [class*="chips-"],
        [class*="library-content-"] [class*="selectable-inputs-container-"] [class*="horizontal-scroll-"] {
            flex: 0 0 auto !important;
            width: auto !important;
            max-width: fit-content !important;
            min-width: 0 !important;
            overflow: visible !important;
            -webkit-mask-image: none !important;
            mask-image: none !important;
        }

        .${TRIGGER_CLASS} {
            flex: 0 0 auto !important;
            align-self: center !important;
            margin-left: 0.85rem !important;
            width: 2.75rem !important;
            height: 2.75rem !important;
            padding: 0 !important;
            border-radius: 9999px !important;
            border: 1px solid rgba(255, 255, 255, 0.09) !important;
            background: rgba(255, 255, 255, 0.07) !important;
            color: rgba(235, 232, 255, 0.88) !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            gap: 0.45rem !important;
            font-family: inherit !important;
            font-size: 0.9rem !important;
            font-weight: 600 !important;
            line-height: 1 !important;
            cursor: pointer !important;
            outline: none !important;
            box-sizing: border-box !important;
            transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease, padding 0.16s ease !important;
            user-select: none !important;
        }
        .${TRIGGER_CLASS}:hover,
        .${TRIGGER_CLASS}.is-open {
            background: rgba(255, 255, 255, 0.13) !important;
            border-color: rgba(167, 139, 250, 0.48) !important;
            color: #ffffff !important;
        }
        .${TRIGGER_CLASS}.is-expanded-pill {
            width: auto !important;
            padding: 0 0.9rem 0 0.78rem !important;
            background: var(--primary-accent-color, #7b5bf5) !important;
            border-color: rgba(196, 181, 253, 0.45) !important;
            color: #ffffff !important;
            box-shadow: 0 4px 16px rgba(123, 91, 245, 0.35) !important;
        }
        .${TRIGGER_CLASS}.is-expanded-pill:hover,
        .${TRIGGER_CLASS}.is-expanded-pill.is-open {
            filter: brightness(1.07);
            border-color: rgba(221, 214, 254, 0.65) !important;
        }
        .${TRIGGER_CLASS} .imberio-ls-icon {
            width: 1rem !important;
            height: 1rem !important;
            flex-shrink: 0 !important;
            display: block !important;
        }
        .${TRIGGER_CLASS} .imberio-ls-label {
            white-space: nowrap !important;
        }
        .${TRIGGER_CLASS} .imberio-ls-chev {
            width: 0.9rem !important;
            height: 0.9rem !important;
            flex-shrink: 0 !important;
            opacity: 0.85 !important;
            transition: transform 0.15s ease !important;
        }
        .${TRIGGER_CLASS}.is-open .imberio-ls-chev {
            transform: rotate(180deg) !important;
        }

        #${MENU_ID} {
            position: fixed !important;
            min-width: 12.25rem !important;
            padding: 0.38rem !important;
            border-radius: 1rem !important;
            background: linear-gradient(155deg, rgba(24, 21, 46, 0.96), rgba(14, 12, 30, 0.98)) !important;
            backdrop-filter: blur(22px) saturate(170%) !important;
            -webkit-backdrop-filter: blur(22px) saturate(170%) !important;
            border: 1px solid rgba(167, 139, 250, 0.28) !important;
            box-shadow: 0 18px 44px rgba(4, 3, 14, 0.7), 0 0 22px rgba(123, 91, 245, 0.14), inset 0 1px 0 rgba(196, 181, 253, 0.16) !important;
            z-index: 99990 !important;
            display: flex !important;
            flex-direction: column !important;
            gap: 2px !important;
            box-sizing: border-box !important;
            user-select: none !important;
            animation: imberioLibSortIn 130ms cubic-bezier(0.22, 1, 0.36, 1) forwards !important;
        }
        @keyframes imberioLibSortIn {
            from { opacity: 0; transform: translateY(-4px) scale(0.98); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        #${MENU_ID} .imberio-ls-opt {
            width: 100% !important;
            padding: 0.55rem 0.78rem !important;
            border-radius: 0.68rem !important;
            border: 0 !important;
            background: transparent !important;
            color: rgba(235, 232, 255, 0.86) !important;
            font-family: inherit !important;
            font-size: 0.86rem !important;
            font-weight: 500 !important;
            text-align: left !important;
            display: flex !important;
            align-items: center !important;
            justify-content: space-between !important;
            gap: 0.75rem !important;
            cursor: pointer !important;
            outline: none !important;
            transition: background-color 0.12s ease, color 0.12s ease !important;
        }
        #${MENU_ID} .imberio-ls-opt:hover {
            background: rgba(255, 255, 255, 0.08) !important;
            color: #ffffff !important;
        }
        #${MENU_ID} .imberio-ls-opt.is-selected {
            background: rgba(123, 91, 245, 0.26) !important;
            color: #ffffff !important;
            font-weight: 600 !important;
        }
        #${MENU_ID} .imberio-ls-dot {
            width: 7px !important;
            height: 7px !important;
            border-radius: 9999px !important;
            background: #a78bfa !important;
            box-shadow: 0 0 8px rgba(167, 139, 250, 0.85) !important;
            flex-shrink: 0 !important;
        }
    `;
    (document.head || document.documentElement).appendChild(style);
}

function escapeHtml(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function findSortChipsInBar(bar: HTMLElement): HTMLElement[] {
    const insideChips = Array.from(bar.querySelectorAll<HTMLElement>('[class*="chips-"] [data-value]')).filter(
        (el) => !el.closest('[class*="menu-container-"], [class*="multiselect-menu-"]')
    );
    if (insideChips.length >= 2) return insideChips;

    // Fallback if Stremio ever renames `chips-*`: find any sibling group of >=2 `[data-value]` buttons outside MultiselectMenu
    const candidates = Array.from(bar.querySelectorAll<HTMLElement>("[data-value]")).filter(
        (el) => !el.closest('[class*="menu-container-"], [class*="multiselect-menu-"]')
    );
    return candidates.length >= 2 ? candidates : [];
}

function readOtherSortOptions(bar: HTMLElement): { allChips: HTMLElement[]; others: ChipOption[] } {
    const allChips = findSortChipsInBar(bar);
    const others: ChipOption[] = [];
    for (let i = 0; i < allChips.length; i++) {
        const el = allChips[i];
        if (isLastWatchedChip(el, i, allChips)) {
            if (el.hasAttribute(COLLAPSED_ATTR)) el.removeAttribute(COLLAPSED_ATTR);
            continue;
        }
        if (el.getAttribute(COLLAPSED_ATTR) !== "1") {
            el.setAttribute(COLLAPSED_ATTR, "1");
        }
        const value = el.getAttribute("data-value") || "";
        const label = (el.textContent || "").trim() || value;
        const active = Array.from(el.classList).some((c) => c === "active" || c.startsWith("active-"));
        others.push({ value, label, active, el });
    }
    return { allChips, others };
}

function closeMenu(): void {
    document.getElementById(MENU_ID)?.remove();
    if (activeMenuTrigger) {
        activeMenuTrigger.classList.remove("is-open");
        activeMenuTrigger.setAttribute("aria-expanded", "false");
    }
    activeMenuTrigger = null;
    removeEscLayer(ESC_LAYER_ID);
}

function positionMenu(menu: HTMLElement, trigger: HTMLElement): void {
    const rect = trigger.getBoundingClientRect();
    const menuWidth = Math.max(menu.offsetWidth || 196, 196);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12));
    const top = Math.min(rect.bottom + 8, window.innerHeight - (menu.offsetHeight || 220) - 12);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(Math.max(12, top))}px`;
}

function openMenu(bar: HTMLElement, trigger: HTMLButtonElement): void {
    closeMenu();
    const { others: options } = readOtherSortOptions(bar);
    if (options.length === 0) return;

    activeMenuTrigger = trigger;
    trigger.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");

    const menu = document.createElement("div");
    menu.id = MENU_ID;
    menu.setAttribute("role", "menu");
    menu.innerHTML = options
        .map(
            (opt) => `
            <button type="button" class="imberio-ls-opt${opt.active ? " is-selected" : ""}" role="menuitemradio" aria-checked="${opt.active}" data-lib-sort-val="${escapeHtml(opt.value)}">
                <span>${escapeHtml(opt.label)}</span>
                ${opt.active ? '<span class="imberio-ls-dot"></span>' : ""}
            </button>`
        )
        .join("");

    menu.addEventListener("click", (e) => {
        const btn = (e.target as Element | null)?.closest<HTMLButtonElement>("[data-lib-sort-val]");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const val = btn.getAttribute("data-lib-sort-val");
        const targetOpt = options.find((o) => o.value === val);
        closeMenu();
        if (targetOpt && targetOpt.el.isConnected) {
            targetOpt.el.click();
            schedulePostActionSync();
        }
    });

    document.body.appendChild(menu);
    positionMenu(menu, trigger);

    pushEscLayer({
        id: ESC_LAYER_ID,
        tier: "dropdown",
        isOpen: () => Boolean(document.getElementById(MENU_ID)),
        close: () => closeMenu(),
    });
}

function syncBarButton(bar: HTMLElement): void {
    const { allChips, others: options } = readOtherSortOptions(bar);
    if (allChips.length < 2 || options.length === 0) return;

    // Anchor right after the direct child of `bar` that holds the sort chips
    let anchorNode: HTMLElement = allChips[0];
    while (anchorNode.parentElement && anchorNode.parentElement !== bar) {
        anchorNode = anchorNode.parentElement;
    }
    if (anchorNode.parentElement === bar && anchorNode.getAttribute("data-imberio-lib-chips-host") !== "1") {
        anchorNode.setAttribute("data-imberio-lib-chips-host", "1");
    }

    // Bind one lightweight click sync on `bar` so clicking native "Last Watched" snaps pill back to circle instantly
    if (bar.dataset.imberioLibSortBound !== "1") {
        bar.dataset.imberioLibSortBound = "1";
        bar.addEventListener("click", () => schedulePostActionSync(), true);
    }

    let trigger = bar.querySelector<HTMLButtonElement>(`:scope > .${TRIGGER_CLASS}`);
    if (!trigger) {
        trigger = document.createElement("button");
        trigger.type = "button";
        trigger.className = TRIGGER_CLASS;
        trigger.setAttribute("aria-haspopup", "menu");
        trigger.setAttribute("aria-expanded", "false");
        trigger.setAttribute("aria-label", "More sort options");
        trigger.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (activeMenuTrigger === trigger && document.getElementById(MENU_ID)) {
                closeMenu();
            } else {
                openMenu(bar, trigger!);
            }
        });
        anchorNode.insertAdjacentElement("afterend", trigger);
    } else if (anchorNode.nextElementSibling !== trigger) {
        anchorNode.insertAdjacentElement("afterend", trigger);
    }

    const activeOther = options.find((o) => o.active) || null;
    const isExpanded = Boolean(activeOther);
    const nextStateKey = activeOther ? `pill:${activeOther.value}:${activeOther.label}` : "circle";
    if (trigger.dataset.stateKey !== nextStateKey) {
        trigger.dataset.stateKey = nextStateKey;
        trigger.classList.toggle("is-expanded-pill", isExpanded);
        if (activeOther) {
            trigger.innerHTML = `${SLIDERS_ICON}<span class="imberio-ls-label">${escapeHtml(activeOther.label)}</span>${CHEVRON_ICON}`;
            trigger.setAttribute("aria-label", `Sorted by ${activeOther.label}`);
        } else {
            trigger.innerHTML = SLIDERS_ICON;
            trigger.setAttribute("aria-label", "More sort options");
        }
    }
    trigger.removeAttribute("title");
}

function syncAllLibraryBars(): void {
    const hash = window.location.hash || "";
    if (!hash.startsWith("#/library")) {
        if (activeMenuTrigger) closeMenu();
        return;
    }
    ensureStyles();
    const bars = Array.from(
        document.querySelectorAll<HTMLElement>('[class*="library-content-"] [class*="selectable-inputs-container-"]')
    );
    for (const bar of bars) {
        syncBarButton(bar);
    }
    if (activeMenuTrigger && !activeMenuTrigger.isConnected) {
        closeMenu();
    }
}

function queueSync(): void {
    if (microQueued) return;
    microQueued = true;
    Promise.resolve().then(() => {
        microQueued = false;
        syncAllLibraryBars();
    });
}

function schedulePostActionSync(): void {
    queueSync();
    requestAnimationFrame(() => syncAllLibraryBars());
    setTimeout(() => syncAllLibraryBars(), 80);
}

export function setupLibrarySortMenu(): void {
    if (initialized) return;
    initialized = true;
    ensureStyles();
    syncAllLibraryBars();

    subscribeBodyMutations(queueSync);
    window.addEventListener("hashchange", () => {
        closeMenu();
        schedulePostActionSync();
    });
    window.addEventListener("resize", () => {
        const menu = document.getElementById(MENU_ID);
        if (menu && activeMenuTrigger && activeMenuTrigger.isConnected) {
            positionMenu(menu, activeMenuTrigger);
        } else if (menu) {
            closeMenu();
        }
    });
    document.addEventListener(
        "mousedown",
        (e) => {
            const menu = document.getElementById(MENU_ID);
            if (!menu) return;
            const target = e.target as Node | null;
            if (target && (menu.contains(target) || (activeMenuTrigger && activeMenuTrigger.contains(target)))) {
                return;
            }
            closeMenu();
        },
        true
    );
}

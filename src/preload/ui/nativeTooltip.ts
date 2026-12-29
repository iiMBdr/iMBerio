const TOOLTIP_ID = "imberio-native-tooltip";
const STYLE_ID = "imberio-native-tooltip-css";
const ATTR = "data-imberio-tooltip";
const MARGIN_PX = 15;

interface TooltipWindow extends Window {
    __imberioNativeTooltipReady?: boolean;
    __imberioHideTooltip?: () => void;
    __imberioRefreshTooltip?: (el: Element | null) => void;
}

let initialized = false;
let activeTarget: HTMLElement | null = null;
let tooltipEl: HTMLDivElement | null = null;

function ensureTooltipStyle(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${TOOLTIP_ID} {
            position: fixed;
            top: -9999px;
            left: -9999px;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 2.5rem;
            padding: 0 1.5rem;
            background-color: var(--modal-background-color, #0f0d20);
            border-radius: var(--border-radius, 0.75rem);
            box-shadow: var(--outer-glow, 0px 0px 15px color-mix(in srgb, var(--accent-background-color, #7b5bf5) 37%, transparent));
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            font-family: inherit;
            font-size: 1rem;
            font-weight: 400;
            line-height: 1;
            white-space: nowrap;
            pointer-events: none;
            user-select: none;
            z-index: 99990;
            opacity: 0;
            transition: opacity 0.1s ease-out;
        }
        #${TOOLTIP_ID}.is-active {
            opacity: 1;
        }
        @media only screen and (max-width: 1000px) {
            #${TOOLTIP_ID} {
                display: none !important;
            }
        }
    `;
    document.head.appendChild(style);
}

function getOrCreateTooltipEl(): HTMLDivElement | null {
    if (!document.body) return null;
    ensureTooltipStyle();
    if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
    const existing = document.getElementById(TOOLTIP_ID) as HTMLDivElement | null;
    if (existing) {
        tooltipEl = existing;
        return existing;
    }
    const el = document.createElement("div");
    el.id = TOOLTIP_ID;
    el.setAttribute("role", "tooltip");
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
    tooltipEl = el;
    return el;
}

function positionTooltip(target: HTMLElement, tip: HTMLDivElement): void {
    const tRect = target.getBoundingClientRect();
    if (tRect.width === 0 && tRect.height === 0) {
        hideNativeTooltip();
        return;
    }
    const tipRect = tip.getBoundingClientRect();
    const pad = 8;
    const top = Math.max(pad, tRect.top - tipRect.height - MARGIN_PX);
    const idealLeft = tRect.left + tRect.width / 2 - tipRect.width / 2;
    const left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, idealLeft));
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
}

function showNativeTooltip(target: HTMLElement): void {
    const label = (target.getAttribute(ATTR) || "").trim();
    if (!label) {
        hideNativeTooltip();
        return;
    }
    const tip = getOrCreateTooltipEl();
    if (!tip) return;
    activeTarget = target;
    tip.textContent = label;
    positionTooltip(target, tip);
    tip.classList.add("is-active");
}

export function hideNativeTooltip(): void {
    activeTarget = null;
    if (tooltipEl) {
        tooltipEl.classList.remove("is-active");
    }
}

export function refreshNativeTooltip(el: Element | null): void {
    if (!activeTarget || !el || activeTarget !== el) return;
    if (!activeTarget.isConnected) {
        hideNativeTooltip();
        return;
    }
    showNativeTooltip(activeTarget);
}

export function setupNativeTooltip(): void {
    const win = window as TooltipWindow;
    if (initialized) return;
    initialized = true;
    win.__imberioNativeTooltipReady = true;
    win.__imberioHideTooltip = hideNativeTooltip;
    win.__imberioRefreshTooltip = refreshNativeTooltip;

    ensureTooltipStyle();

    const resolveTarget = (node: EventTarget | null): HTMLElement | null => {
        if (!(node instanceof Element)) return null;
        return node.closest<HTMLElement>(`[${ATTR}]`);
    };

    document.addEventListener(
        "mouseover",
        (e) => {
            const target = resolveTarget(e.target);
            if (!target) return;
            if (activeTarget === target && tooltipEl?.classList.contains("is-active")) return;
            showNativeTooltip(target);
        },
        true
    );

    document.addEventListener(
        "mouseout",
        (e) => {
            if (!activeTarget) return;
            const target = resolveTarget(e.target);
            if (!target || target !== activeTarget) return;
            const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
            if (related && activeTarget.contains(related)) return;
            hideNativeTooltip();
        },
        true
    );

    document.addEventListener(
        "focusin",
        (e) => {
            const target = resolveTarget(e.target);
            if (target && target.matches(":focus-visible")) {
                showNativeTooltip(target);
            }
        },
        true
    );

    document.addEventListener(
        "focusout",
        (e) => {
            if (!activeTarget) return;
            const target = resolveTarget(e.target);
            if (target === activeTarget) hideNativeTooltip();
        },
        true
    );

    document.addEventListener("mousedown", hideNativeTooltip, true);
    document.addEventListener("scroll", hideNativeTooltip, true);
    window.addEventListener("hashchange", hideNativeTooltip);
    window.addEventListener("blur", hideNativeTooltip);
    window.addEventListener("resize", () => {
        if (activeTarget && tooltipEl?.classList.contains("is-active")) {
            positionTooltip(activeTarget, tooltipEl);
        }
    });
}

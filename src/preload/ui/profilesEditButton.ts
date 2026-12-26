const STYLE_ID = "imberio-edit-profiles-btn-css";
const BTN_ID = "imberio-edit-profiles-btn";

const EDIT_SVG_INNER = `<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>`;

let initialized = false;
let rafId: number | null = null;

function ensureStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${BTN_ID} {
            order: -1;
            border: 0;
            font-family: inherit;
            user-select: none;
            box-sizing: border-box;
        }
        #${BTN_ID}.imberio-edit-profiles-fallback {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.75rem;
            padding: 1rem 2.5rem;
            border-radius: 4rem;
            background-color: var(--surface-background-color, rgba(255, 255, 255, 0.08));
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            font-size: 1rem;
            font-weight: 500;
            cursor: pointer;
            backdrop-filter: blur(5px);
            -webkit-backdrop-filter: blur(5px);
            transition: background-color 0.1s ease-out;
        }
        #${BTN_ID}.imberio-edit-profiles-fallback:hover {
            background-color: transparent;
            outline: var(--focus-outline-size, 2px) solid var(--foreground-color-primary, #ffffff);
        }
        #${BTN_ID} svg {
            flex: none;
            pointer-events: none;
        }
    `;
    (document.head || document.documentElement).appendChild(style);
}

function isVisible(el: HTMLElement): boolean {
    if (!el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return false;
    const cs = window.getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.01;
}

function findVisibleProfilesContainer(): HTMLElement | null {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[class*="user-profiles-container-"]'));
    for (let i = nodes.length - 1; i >= 0; i--) {
        if (isVisible(nodes[i])) return nodes[i];
    }
    return null;
}

function isOnUserProfilesRoute(): boolean {
    const clean = (location.hash || "").split("?")[0].toLowerCase();
    return clean === "#/user-profiles" || clean.startsWith("#/user-profiles/");
}

function openManageProfiles(): void {
    if (isOnUserProfilesRoute()) {
        location.hash = "#/settings/manage-profiles";
        return;
    }
    const liveContainer = findVisibleProfilesContainer();
    const activeUnlocked = liveContainer?.querySelector<HTMLElement>(
        '[class*="profiles-wrapper-"] [class*="selected-"]:not([class*="locked-"])'
    );
    if (activeUnlocked) {
        activeUnlocked.click();
        setTimeout(() => {
            location.hash = "#/settings/manage-profiles";
        }, 80);
    } else {
        location.hash = "#/settings/manage-profiles";
    }
}

function syncEditProfilesButton(): void {
    const container = findVisibleProfilesContainer();
    const existing = document.getElementById(BTN_ID);

    if (!container) {
        existing?.remove();
        return;
    }

    const onRoute = isOnUserProfilesRoute();
    const unlockedSelected = container.querySelector<HTMLElement>(
        '[class*="profiles-wrapper-"] [class*="selected-"]:not([class*="locked-"])'
    );

    // On startup PIN lock gate, do not expose edit shortcut if the selected profile is PIN-locked
    if (!onRoute && !unlockedSelected) {
        existing?.remove();
        return;
    }

    const actions = container.querySelector<HTMLElement>('[class*="actions-"]');
    if (!actions) {
        existing?.remove();
        return;
    }

    ensureStyles();

    if (existing && existing.parentElement === actions) return;
    existing?.remove();

    const logoutBtn = actions.querySelector<HTMLElement>('[class*="button-"]:not(#' + BTN_ID + ')');
    const logoutIcon = logoutBtn?.querySelector("svg");
    const logoutLabel = logoutBtn?.querySelector<HTMLElement>('[class*="label-"]');

    const btnClass = logoutBtn
        ? Array.from(logoutBtn.classList).filter((c) => !/^(disabled|active|selected|open)$/.test(c)).join(" ")
        : "imberio-edit-profiles-fallback";
    const iconClass = logoutIcon?.getAttribute("class") || "";
    const labelClass = logoutLabel?.className || "";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = BTN_ID;
    btn.className = btnClass;
    btn.setAttribute("aria-label", "Edit profiles");
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${
        iconClass ? ` class="${iconClass}"` : ' style="width:1.5rem;height:1.5rem"'
    }>${EDIT_SVG_INNER}</svg><div${labelClass ? ` class="${labelClass}"` : ""}>Edit profiles</div>`;

    btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openManageProfiles();
    });

    actions.appendChild(btn);
}

function scheduleSync(): void {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
        rafId = null;
        try {
            syncEditProfilesButton();
        } catch {
            // ignore transient DOM state errors
        }
    });
}

export function setupProfilesEditButton(): void {
    if (initialized) return;
    initialized = true;

    const attach = () => {
        scheduleSync();
        if (!document.body) return;
        const observer = new MutationObserver(scheduleSync);
        observer.observe(document.body, { childList: true, subtree: true });
    };

    if (document.body) attach();
    else window.addEventListener("DOMContentLoaded", attach, { once: true });

    window.addEventListener("hashchange", scheduleSync);
    window.addEventListener("popstate", scheduleSync);
}

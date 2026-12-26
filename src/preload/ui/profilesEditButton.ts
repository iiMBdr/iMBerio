import Helpers from "../../utils/Helpers";

const STYLE_ID = "imberio-edit-profiles-btn-css";
const BTN_ID = "imberio-edit-profiles-btn";
const ADD_TILE_ID = "imberio-add-profile-tile";
const MODAL_HOST_ID = "imberio-add-profile-modal-host";

const EDIT_SVG_INNER = `<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>`;
const PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const AVATAR_IDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

interface ProfilesLimitsSnapshot {
    loggedIn: boolean;
    count: number;
    maxProfiles: number;
    usedAvatars: number[];
}

interface AddProfileModalState {
    name: string;
    iconMode: "avatar" | "gravatar";
    selectedAvatar: number | null;
    gravatarEmail: string;
    gravatarHash: string;
    pin: string;
    cloneAddons: boolean;
    canManageAddons: boolean;
    submitting: boolean;
    error: string;
    count: number;
    maxProfiles: number;
}

let initialized = false;
let rafId: number | null = null;
let limitsCache: ProfilesLimitsSnapshot | null = null;
let limitsFetchedAt = 0;
let limitsInFlight = false;
let modalState: AddProfileModalState | null = null;
let gravatarHashTimer: ReturnType<typeof setTimeout> | null = null;

function escapeHtml(text: string): string {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getStremioAvatarUrl(id: number): string {
    return `https://www.stremio.com/images/avatars/avatar-${id}.png`;
}

function getGravatarUrl(hash: string): string {
    return `https://gravatar.com/avatar/${hash}?s=160&r=g&d=404`;
}

async function sha256Hex(input: string): Promise<string> {
    const data = new TextEncoder().encode(input.trim().toLowerCase());
    const buf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

async function fetchProfilesLimits(force = false): Promise<ProfilesLimitsSnapshot | null> {
    if (!force && limitsCache && Date.now() - limitsFetchedAt < 4000) return limitsCache;
    if (limitsInFlight) return limitsCache;
    limitsInFlight = true;
    try {
        const res = await Helpers._eval(
            `(async () => {
                try {
                    if (!core || typeof core.getState !== "function") return null;
                    const ctx = await core.getState("ctx");
                    const profile = ctx && ctx.profile ? ctx.profile : null;
                    const user = profile && profile.auth ? profile.auth.user : null;
                    const list = Array.isArray(ctx && ctx.userProfiles) ? ctx.userProfiles : [];
                    const max = user && user.features && typeof user.features.profiles === "number"
                        ? user.features.profiles
                        : (profile && (profile.hasPremium || (profile.features && profile.features.profiles)) ? 6 : Math.max(1, list.length));
                    const usedAvatars = list
                        .map((p) => (p && typeof p.avatar === "number" ? p.avatar : -1))
                        .filter((n) => n >= 0 && n <= 11);
                    return {
                        loggedIn: Boolean(user),
                        count: list.length,
                        maxProfiles: max,
                        usedAvatars,
                    };
                } catch {
                    return null;
                }
            })()`,
            4000
        );
        if (res && typeof res === "object" && "loggedIn" in (res as Record<string, unknown>)) {
            limitsCache = res as ProfilesLimitsSnapshot;
            limitsFetchedAt = Date.now();
            return limitsCache;
        }
        return limitsCache;
    } catch {
        return limitsCache;
    } finally {
        limitsInFlight = false;
    }
}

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

        /* Circular "+" Add Profile tile matching Stremio's native Profile card */
        #${ADD_TILE_ID} {
            background: transparent;
            border: 0;
            font-family: inherit;
            user-select: none;
            outline: none;
            box-sizing: border-box;
        }
        #${ADD_TILE_ID}.imberio-add-tile-fallback {
            align-items: center;
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            cursor: pointer;
            display: flex;
            flex-direction: column;
            opacity: 0.55;
            padding: 1.5rem;
            width: 12rem;
            transition: opacity 0.15s ease-out;
        }
        #${ADD_TILE_ID}.imberio-add-tile-fallback:hover {
            opacity: 1;
        }
        #${ADD_TILE_ID} .imberio-add-circle {
            background: rgba(255, 255, 255, 0.045);
            border: 2px dashed rgba(255, 255, 255, 0.34);
            color: var(--foreground-color-primary, rgba(255, 255, 255, 0.9));
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: background-color 160ms ease, border-color 160ms ease, transform 160ms ease;
        }
        #${ADD_TILE_ID}.imberio-add-tile-fallback .imberio-add-circle {
            width: 8rem;
            height: 8rem;
            margin-bottom: 2rem;
        }
        #${ADD_TILE_ID}:hover .imberio-add-circle {
            background: rgba(139, 92, 246, 0.16);
            border-style: solid;
            border-color: var(--foreground-color-primary, #ffffff);
            transform: scale(1.03);
        }
        #${ADD_TILE_ID} .imberio-add-circle svg {
            width: 34%;
            height: 34%;
            display: block;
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

function closeAddProfileModal(): void {
    modalState = null;
    if (gravatarHashTimer) {
        clearTimeout(gravatarHashTimer);
        gravatarHashTimer = null;
    }
    document.getElementById(MODAL_HOST_ID)?.remove();
}

async function openAddProfileModal(): Promise<void> {
    const snap = (await fetchProfilesLimits(true)) || limitsCache;
    if (snap && snap.maxProfiles > 0 && snap.count >= snap.maxProfiles) return;

    const used = new Set(snap?.usedAvatars || []);
    const defaultAvatar = AVATAR_IDS.find((id) => !used.has(id)) ?? 0;

    modalState = {
        name: "",
        iconMode: "avatar",
        selectedAvatar: defaultAvatar,
        gravatarEmail: "",
        gravatarHash: "",
        pin: "",
        cloneAddons: true,
        canManageAddons: true,
        submitting: false,
        error: "",
        count: snap?.count ?? 1,
        maxProfiles: snap?.maxProfiles ?? 6,
    };
    renderAddProfileModal(true);
}

async function submitNewProfile(): Promise<void> {
    if (!modalState || modalState.submitting) return;
    const trimmedName = modalState.name.trim();
    if (!trimmedName) {
        modalState.error = "Enter a profile name.";
        renderAddProfileModal(false);
        return;
    }
    const pinClean = modalState.pin.trim();
    if (pinClean && !/^\d{4}$/.test(pinClean)) {
        modalState.error = "PIN must be exactly 4 digits.";
        renderAddProfileModal(false);
        return;
    }

    let gravatarHash = "";
    if (modalState.iconMode === "gravatar" && modalState.gravatarEmail.trim()) {
        gravatarHash = modalState.gravatarHash || (await sha256Hex(modalState.gravatarEmail));
    }

    const argsPayload: Record<string, unknown> = {
        name: trimmedName,
        clone_addons: modalState.cloneAddons,
        can_manage_addons: modalState.canManageAddons,
    };
    if (pinClean) argsPayload.pin = pinClean;
    if (modalState.iconMode === "gravatar" && gravatarHash) {
        argsPayload.gravatar_hash = gravatarHash;
    } else if (modalState.selectedAvatar !== null) {
        argsPayload.avatar = modalState.selectedAvatar;
    }

    const prevCount = modalState.count;
    modalState.submitting = true;
    modalState.error = "";
    renderAddProfileModal(false);

    try {
        const dispatched = await Helpers._eval(
            `(() => {
                if (!core || typeof core.dispatch !== "function") return false;
                core.dispatch({
                    action: "ProfilesManager",
                    args: {
                        action: "CreateProfile",
                        args: ${JSON.stringify(argsPayload)},
                    },
                });
                return true;
            })()`,
            6000
        );
        if (dispatched !== true) {
            throw new Error("Stremio core unavailable.");
        }

        // Wait briefly for Stremio Core to confirm the newly created profile in ctx.userProfiles
        const deadline = Date.now() + 5000;
        let created = false;
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 250));
            const next = await fetchProfilesLimits(true);
            if (next && next.count > prevCount) {
                created = true;
                break;
            }
        }

        if (!created) {
            // Re-fetch once more; even if slow, close cleanly if core accepted dispatch
            await fetchProfilesLimits(true);
        }
        closeAddProfileModal();
        scheduleSync();
    } catch (err) {
        if (modalState) {
            modalState.submitting = false;
            modalState.error = (err as Error).message || "Failed to create profile.";
            renderAddProfileModal(false);
        }
    }
}

function getModalStyles(): string {
    return `
        :host {
            all: initial;
            position: fixed;
            inset: 0;
            z-index: 2147483005;
            font-family: "Plus Jakarta Sans", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
            color: #f4f4f8;
            -webkit-font-smoothing: antialiased;
        }
        *, *::before, *::after { box-sizing: border-box; }
        @keyframes apFade {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        @keyframes apPop {
            from { opacity: 0; transform: translateY(8px) scale(0.975); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .backdrop {
            position: fixed;
            inset: 0;
            background: rgba(7, 6, 18, 0.72);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            animation: apFade 140ms ease;
        }
        .card {
            width: min(470px, 100%);
            max-height: min(88vh, 660px);
            overflow-y: auto;
            border-radius: 20px;
            background:
                radial-gradient(380px 170px at 50% 0%, rgba(123, 91, 245, 0.14), transparent 72%),
                #16142a;
            border: 1px solid rgba(255, 255, 255, 0.09);
            box-shadow: 0 32px 90px rgba(0, 0, 0, 0.78);
            padding: 22px 24px 20px;
            animation: apPop 170ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .hd {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 16px;
        }
        .title { font-size: 17px; font-weight: 700; color: #fff; letter-spacing: -0.015em; }
        .sub { margin-top: 2px; font-size: 12px; color: rgba(255, 255, 255, 0.5); }
        .close {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.04);
            color: rgba(255, 255, 255, 0.72);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            outline: none;
            transition: background 140ms ease, color 140ms ease;
        }
        .close:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }

        .preview-row {
            display: flex;
            align-items: center;
            gap: 16px;
            margin-bottom: 16px;
        }
        .preview-avatar {
            width: 72px;
            height: 72px;
            border-radius: 50%;
            border: 2px solid rgba(167, 139, 250, 0.7);
            background: rgba(123, 91, 245, 0.16);
            overflow: hidden;
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 24px;
            font-weight: 700;
            color: #e9d5ff;
        }
        .preview-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .name-wrap { flex: 1; min-width: 0; }
        .lbl {
            display: block;
            font-size: 11.5px;
            font-weight: 600;
            color: rgba(255, 255, 255, 0.58);
            margin-bottom: 6px;
        }
        .input {
            width: 100%;
            height: 40px;
            padding: 0 14px;
            border-radius: 12px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.05);
            color: #fff;
            font-family: inherit;
            font-size: 13.5px;
            outline: none;
            transition: border-color 140ms ease, background 140ms ease;
        }
        .input:focus {
            border-color: rgba(167, 139, 250, 0.72);
            background: rgba(255, 255, 255, 0.08);
        }
        .input::placeholder { color: rgba(255, 255, 255, 0.34); }

        .sec-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 10px;
        }
        .seg {
            display: inline-flex;
            padding: 2px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(255, 255, 255, 0.07);
            gap: 2px;
        }
        .seg-btn {
            border: 0;
            background: transparent;
            color: rgba(255, 255, 255, 0.55);
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 600;
            padding: 4px 11px;
            border-radius: 999px;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease;
        }
        .seg-btn.active {
            background: rgba(123, 91, 245, 0.34);
            color: #fff;
        }

        .avatar-grid {
            display: grid;
            grid-template-columns: repeat(6, minmax(0, 1fr));
            gap: 10px;
            margin-bottom: 16px;
        }
        .av-opt {
            aspect-ratio: 1 / 1;
            border-radius: 50%;
            padding: 0;
            border: 2px solid transparent;
            background: rgba(255, 255, 255, 0.05);
            overflow: hidden;
            cursor: pointer;
            outline: none;
            transition: transform 130ms ease, border-color 130ms ease, box-shadow 130ms ease;
        }
        .av-opt:hover { transform: scale(1.07); border-color: rgba(255, 255, 255, 0.45); }
        .av-opt.selected {
            border-color: #a78bfa;
            box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.35);
            transform: scale(1.05);
        }
        .av-opt img { width: 100%; height: 100%; object-fit: cover; display: block; }

        .gravatar-box { margin-bottom: 16px; }
        .gravatar-hint { margin-top: 6px; font-size: 11.5px; color: rgba(255, 255, 255, 0.44); }

        .opts-row {
            display: grid;
            grid-template-columns: 1fr auto;
            gap: 12px;
            align-items: end;
            margin-bottom: 14px;
        }
        .toggles {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-bottom: 16px;
        }
        .chip {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            height: 32px;
            padding: 0 12px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(255, 255, 255, 0.04);
            color: rgba(255, 255, 255, 0.68);
            font-family: inherit;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .chip.on {
            background: rgba(123, 91, 245, 0.22);
            border-color: rgba(167, 139, 250, 0.52);
            color: #ede9fe;
        }
        .chip-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: rgba(255, 255, 255, 0.28);
        }
        .chip.on .chip-dot {
            background: #a78bfa;
            box-shadow: 0 0 6px rgba(167, 139, 250, 0.75);
        }
        .err {
            margin-bottom: 12px;
            padding: 9px 12px;
            border-radius: 10px;
            background: rgba(244, 63, 94, 0.14);
            border: 1px solid rgba(244, 63, 94, 0.36);
            color: #fecdd3;
            font-size: 12px;
        }
        .foot {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 10px;
            padding-top: 12px;
            border-top: 1px solid rgba(255, 255, 255, 0.07);
        }
        .btn {
            height: 38px;
            padding: 0 18px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(255, 255, 255, 0.05);
            color: rgba(255, 255, 255, 0.85);
            font-family: inherit;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            outline: none;
            transition: background 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;
        }
        .btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.11); color: #fff; }
        .btn.primary {
            background: #7b5bf5;
            border-color: rgba(167, 139, 250, 0.55);
            color: #fff;
            font-weight: 700;
            box-shadow: 0 6px 20px rgba(123, 91, 245, 0.3);
        }
        .btn.primary:hover:not(:disabled) { background: #8b6df7; }
        .btn:disabled { opacity: 0.55; cursor: default; }
    `;
}

function renderAddProfileModal(focusName: boolean): void {
    const st = modalState;
    if (!st) {
        document.getElementById(MODAL_HOST_ID)?.remove();
        return;
    }

    let host = document.getElementById(MODAL_HOST_ID);
    if (!host) {
        host = document.createElement("div");
        host.id = MODAL_HOST_ID;
        document.body.appendChild(host);
    }
    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });

    const initials = st.name.trim() ? st.name.trim().slice(0, 2).toUpperCase() : "?";
    const previewImg =
        st.iconMode === "gravatar" && st.gravatarHash
            ? getGravatarUrl(st.gravatarHash)
            : st.selectedAvatar !== null
              ? getStremioAvatarUrl(st.selectedAvatar)
              : "";

    const iconSectionHtml =
        st.iconMode === "gravatar"
            ? `<div class="gravatar-box">
                <input id="ap-gravatar" class="input" type="email" value="${escapeHtml(st.gravatarEmail)}" placeholder="name@example.com" ${st.submitting ? "disabled" : ""} />
                <div class="gravatar-hint">Uses your Gravatar photo via SHA-256 hash.</div>
              </div>`
            : `<div class="avatar-grid">
                ${AVATAR_IDS.map(
                    (id) => `
                    <button type="button" class="av-opt ${st.selectedAvatar === id ? "selected" : ""}" data-av="${id}" aria-label="Avatar ${id + 1}" ${st.submitting ? "disabled" : ""}>
                        <img src="${getStremioAvatarUrl(id)}" loading="lazy" alt="" />
                    </button>`
                ).join("")}
              </div>`;

    shadow.innerHTML = `
        <style>${getModalStyles()}</style>
        <div class="backdrop" data-ap-backdrop="1">
            <div class="card" role="dialog" aria-modal="true" aria-label="Add profile">
                <div class="hd">
                    <div>
                        <div class="title">Add profile</div>
                        <div class="sub">${st.count} / ${st.maxProfiles} profiles used</div>
                    </div>
                    <button type="button" class="close" data-ap-close="1" aria-label="Close">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                    </button>
                </div>

                <div class="preview-row">
                    <div class="preview-avatar" id="ap-preview">
                        ${previewImg ? `<img src="${escapeHtml(previewImg)}" alt="" />` : escapeHtml(initials)}
                    </div>
                    <div class="name-wrap">
                        <label class="lbl" for="ap-name">Profile name</label>
                        <input id="ap-name" class="input" type="text" maxlength="32" value="${escapeHtml(st.name)}" placeholder="e.g. Kids, Guest, Living Room" ${st.submitting ? "disabled" : ""} />
                    </div>
                </div>

                <div class="sec-head">
                    <span class="lbl" style="margin:0;">Choose icon</span>
                    <div class="seg">
                        <button type="button" class="seg-btn ${st.iconMode === "avatar" ? "active" : ""}" data-ap-mode="avatar">Avatars</button>
                        <button type="button" class="seg-btn ${st.iconMode === "gravatar" ? "active" : ""}" data-ap-mode="gravatar">Gravatar</button>
                    </div>
                </div>
                ${iconSectionHtml}

                <div class="opts-row">
                    <div>
                        <label class="lbl" for="ap-pin">PIN lock (optional)</label>
                        <input id="ap-pin" class="input" type="password" inputmode="numeric" maxlength="4" value="${escapeHtml(st.pin)}" placeholder="4-digit PIN" ${st.submitting ? "disabled" : ""} />
                    </div>
                </div>

                <div class="toggles">
                    <button type="button" class="chip ${st.cloneAddons ? "on" : ""}" data-ap-toggle="cloneAddons" ${st.submitting ? "disabled" : ""}>
                        <span class="chip-dot"></span><span>Copy current addons</span>
                    </button>
                    <button type="button" class="chip ${st.canManageAddons ? "on" : ""}" data-ap-toggle="canManageAddons" ${st.submitting ? "disabled" : ""}>
                        <span class="chip-dot"></span><span>Can manage addons</span>
                    </button>
                </div>

                ${st.error ? `<div class="err">${escapeHtml(st.error)}</div>` : ""}

                <div class="foot">
                    <button type="button" class="btn" data-ap-close="1" ${st.submitting ? "disabled" : ""}>Cancel</button>
                    <button type="button" class="btn primary" data-ap-submit="1" ${st.submitting ? "disabled" : ""}>${st.submitting ? "Creating…" : "Create profile"}</button>
                </div>
            </div>
        </div>
    `;

    const previewImgEl = shadow.querySelector<HTMLImageElement>("#ap-preview img");
    previewImgEl?.addEventListener("error", () => {
        const box = shadow.getElementById("ap-preview");
        if (box) box.textContent = initials;
    });

    shadow.querySelector("[data-ap-backdrop]")?.addEventListener("mousedown", (e) => {
        if (e.target === e.currentTarget && !modalState?.submitting) closeAddProfileModal();
    });
    shadow.querySelectorAll("[data-ap-close]").forEach((el) => {
        el.addEventListener("click", () => {
            if (!modalState?.submitting) closeAddProfileModal();
        });
    });

    const nameInput = shadow.getElementById("ap-name") as HTMLInputElement | null;
    if (nameInput) {
        nameInput.addEventListener("input", () => {
            if (!modalState) return;
            modalState.name = nameInput.value;
            if (!previewImg) {
                const box = shadow.getElementById("ap-preview");
                if (box) box.textContent = nameInput.value.trim().slice(0, 2).toUpperCase() || "?";
            }
        });
        nameInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                void submitNewProfile();
            }
        });
        if (focusName) setTimeout(() => nameInput.focus(), 20);
    }

    const pinInput = shadow.getElementById("ap-pin") as HTMLInputElement | null;
    pinInput?.addEventListener("input", () => {
        if (!modalState) return;
        const digits = pinInput.value.replace(/\D/g, "").slice(0, 4);
        pinInput.value = digits;
        modalState.pin = digits;
    });

    const gravInput = shadow.getElementById("ap-gravatar") as HTMLInputElement | null;
    gravInput?.addEventListener("input", () => {
        if (!modalState) return;
        modalState.gravatarEmail = gravInput.value;
        if (gravatarHashTimer) clearTimeout(gravatarHashTimer);
        const val = gravInput.value.trim();
        if (!val) {
            modalState.gravatarHash = "";
            return;
        }
        gravatarHashTimer = setTimeout(async () => {
            if (!modalState || modalState.gravatarEmail.trim() !== val) return;
            const hash = await sha256Hex(val);
            if (!modalState || modalState.gravatarEmail.trim() !== val) return;
            modalState.gravatarHash = hash;
            const box = shadow.getElementById("ap-preview");
            if (box) {
                box.innerHTML = `<img src="${escapeHtml(getGravatarUrl(hash))}" alt="" />`;
                const img = box.querySelector("img");
                img?.addEventListener("error", () => {
                    box.textContent = modalState?.name.trim().slice(0, 2).toUpperCase() || "?";
                });
            }
        }, 300);
    });

    shadow.querySelectorAll<HTMLButtonElement>("[data-ap-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!modalState || modalState.submitting) return;
            modalState.iconMode = btn.dataset.apMode === "gravatar" ? "gravatar" : "avatar";
            renderAddProfileModal(false);
        });
    });

    shadow.querySelectorAll<HTMLButtonElement>("[data-av]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!modalState || modalState.submitting) return;
            const id = Number(btn.dataset.av);
            if (Number.isInteger(id) && id >= 0 && id <= 11) {
                modalState.selectedAvatar = id;
                modalState.iconMode = "avatar";
                renderAddProfileModal(false);
            }
        });
    });

    shadow.querySelectorAll<HTMLButtonElement>("[data-ap-toggle]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!modalState || modalState.submitting) return;
            if (btn.dataset.apToggle === "cloneAddons") modalState.cloneAddons = !modalState.cloneAddons;
            if (btn.dataset.apToggle === "canManageAddons") modalState.canManageAddons = !modalState.canManageAddons;
            renderAddProfileModal(false);
        });
    });

    shadow.querySelector("[data-ap-submit]")?.addEventListener("click", () => {
        void submitNewProfile();
    });
}

function mountAddProfileTile(container: HTMLElement): void {
    const wrapper = container.querySelector<HTMLElement>('[class*="profiles-wrapper-"]');
    const existing = document.getElementById(ADD_TILE_ID);
    if (!wrapper) {
        existing?.remove();
        return;
    }

    // Refresh limits asynchronously when stale so "+" respects maxProfiles cleanly
    if (!limitsCache || Date.now() - limitsFetchedAt > 4000) {
        void fetchProfilesLimits(false).then(() => scheduleSync());
    }

    const nativeProfileCards = Array.from(wrapper.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.id !== ADD_TILE_ID
    );
    const maxProfiles = limitsCache ? limitsCache.maxProfiles : 6;
    const atLimit = limitsCache ? limitsCache.count >= maxProfiles || maxProfiles <= 1 : false;

    if (atLimit) {
        existing?.remove();
        return;
    }

    if (existing && existing.parentElement === wrapper) {
        if (wrapper.lastElementChild !== existing) wrapper.appendChild(existing);
        return;
    }
    existing?.remove();

    const sample = nativeProfileCards[0] || null;
    const sampleClass = sample
        ? Array.from(sample.classList)
              .filter((c) => !/^(selected|locked|unavailable)/i.test(c))
              .join(" ")
        : "imberio-add-tile-fallback";
    const avatarWrapCls = sample?.querySelector<HTMLElement>('[class*="avatar-wrapper-"]')?.className || "";
    const avatarCls = sample?.querySelector<HTMLElement>('[class*="avatar-"]:not([class*="avatar-wrapper-"])')?.className || "";
    const contentCls = sample?.querySelector<HTMLElement>('[class*="content-"]')?.className || "";
    const headerCls = sample?.querySelector<HTMLElement>('[class*="header-"]')?.className || "";

    const tile = document.createElement("button");
    tile.type = "button";
    tile.id = ADD_TILE_ID;
    tile.className = sampleClass;
    tile.setAttribute("aria-label", "Add profile");
    tile.innerHTML = `
        <div${avatarWrapCls ? ` class="${avatarWrapCls}"` : ""}>
            <div class="${avatarCls ? `${avatarCls} ` : ""}imberio-add-circle">${PLUS_SVG}</div>
        </div>
        <div${contentCls ? ` class="${contentCls}"` : ""}>
            <div${headerCls ? ` class="${headerCls}"` : ""}>Add profile</div>
        </div>
    `;
    tile.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        void openAddProfileModal();
    });

    wrapper.appendChild(tile);
}

function syncEditProfilesButton(): void {
    const container = findVisibleProfilesContainer();
    const existingBtn = document.getElementById(BTN_ID);
    const existingTile = document.getElementById(ADD_TILE_ID);

    if (!container) {
        existingBtn?.remove();
        existingTile?.remove();
        if (modalState) closeAddProfileModal();
        return;
    }

    const onRoute = isOnUserProfilesRoute();
    const unlockedSelected = container.querySelector<HTMLElement>(
        '[class*="profiles-wrapper-"] [class*="selected-"]:not([class*="locked-"])'
    );

    // On startup PIN lock gate, do not expose edit/add shortcuts if the selected profile is PIN-locked
    if (!onRoute && !unlockedSelected) {
        existingBtn?.remove();
        existingTile?.remove();
        if (modalState) closeAddProfileModal();
        return;
    }

    ensureStyles();
    mountAddProfileTile(container);

    const actions = container.querySelector<HTMLElement>('[class*="actions-"]');
    if (!actions) {
        existingBtn?.remove();
        return;
    }

    if (existingBtn && existingBtn.parentElement === actions) return;
    existingBtn?.remove();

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
    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modalState && !modalState.submitting) {
            closeAddProfileModal();
        }
    });
}

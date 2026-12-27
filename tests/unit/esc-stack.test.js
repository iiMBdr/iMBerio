const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const distDir = path.resolve(__dirname, "../../dist");
const {
    EscKeyStack,
    selectHighestPriorityEscTarget,
} = require(path.join(distDir, "utils/EscKeyStack.js"));

test("EscKeyStack: dismisses layers in strict LIFO order one press at a time", () => {
    const stack = new EscKeyStack();
    const closed = [];
    const state = { popup: true, modal: true, dropdown: true };

    stack.push({
        id: "watch-party",
        tier: "popup",
        isOpen: () => state.popup,
        close: () => {
            state.popup = false;
            closed.push("watch-party");
        },
    });
    stack.push({
        id: "confirm-modal",
        tier: "modal",
        isOpen: () => state.modal,
        close: () => {
            state.modal = false;
            closed.push("confirm-modal");
        },
    });
    stack.push({
        id: "friend-menu",
        tier: "dropdown",
        isOpen: () => state.dropdown,
        close: () => {
            state.dropdown = false;
            closed.push("friend-menu");
        },
    });

    assert.equal(stack.dismissTop()?.id, "friend-menu");
    assert.deepEqual(closed, ["friend-menu"]);

    assert.equal(stack.dismissTop()?.id, "confirm-modal");
    assert.deepEqual(closed, ["friend-menu", "confirm-modal"]);

    assert.equal(stack.dismissTop()?.id, "watch-party");
    assert.deepEqual(closed, ["friend-menu", "confirm-modal", "watch-party"]);

    assert.equal(stack.dismissTop(), null);
});

test("EscKeyStack: re-opening an existing layer moves it to the top of the LIFO stack", () => {
    const stack = new EscKeyStack();
    let aOpen = true;
    let bOpen = true;

    stack.push({ id: "a", tier: "popup", isOpen: () => aOpen, close: () => { aOpen = false; } });
    stack.push({ id: "b", tier: "modal", isOpen: () => bOpen, close: () => { bOpen = false; } });
    // Re-push "a" so it becomes newest on top
    stack.push({ id: "a", tier: "popup", isOpen: () => aOpen, close: () => { aOpen = false; } });

    assert.equal(stack.dismissTop()?.id, "a");
    assert.equal(stack.dismissTop()?.id, "b");
    assert.equal(stack.dismissTop(), null);
});

test("EscKeyStack: skips stale closed entries and enforces fallback tier order", () => {
    const stack = new EscKeyStack();
    let open = true;

    stack.push({ id: "stale", tier: "dropdown", isOpen: () => false, close: () => { throw new Error("must not call"); } });
    stack.push({ id: "live", tier: "modal", isOpen: () => open, close: () => { open = false; } });

    assert.equal(stack.dismissTop()?.id, "live");
    assert.equal(stack.dismissTop(), null);

    // Fallback tier selection: dropdown -> modal -> popup -> settings -> fullscreen
    const target = selectHighestPriorityEscTarget([
        { id: "fs", tier: "fullscreen" },
        { id: "set", tier: "settings" },
        { id: "wp", tier: "popup" },
        { id: "dlg", tier: "modal" },
        { id: "dd", tier: "dropdown" },
    ]);
    assert.equal(target?.id, "dd");

    const nextTarget = selectHighestPriorityEscTarget([
        { id: "fs", tier: "fullscreen" },
        { id: "set", tier: "settings" },
        { id: "wp", tier: "popup" },
    ]);
    assert.equal(nextTarget?.id, "wp");
});

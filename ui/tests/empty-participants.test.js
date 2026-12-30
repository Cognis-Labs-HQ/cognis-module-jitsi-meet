import assert from "node:assert/strict";
import test from "node:test";

const resources = {
    "api-client.js": {},
    "popup.js": {},
    "value-normalizers.js": { normalizeUsername: String },
    "escape-html.js": { escapeHtml: String },
};
globalThis[Symbol.for("cognis.uiCtx")] = {
    capabilities: {
        get(id) {
            if (id === "ui:reuse")
                return { importModule: async (path) => resources[path] };
            if (id === "ui:profileAvatarRenderer")
                return { buildMarkup: () => "", hydrate: async () => {} };
            if (id === "ui:log") return () => {};
        },
    },
};
class Element {
    children = [];
    disabled = false;
    classList = { toggle() {} };
    setAttribute() {}
    appendChild(child) {
        this.children.push(child);
    }
    replaceChildren(...children) {
        this.children = children;
    }
}
globalThis.HTMLElement = Element;
globalThis.HTMLButtonElement = class extends Element {};
globalThis.window = new EventTarget();
globalThis.document = { createElement: () => new Element() };
const { createPreflightHandlers } = await import("../app/participants.js");

const { createMeetingHandlers } = await import("../app/meetings-list.js");

for (const alive of [true, false]) {
    test(`empty participants retain the finder and update Start after preflight (${alive})`, async () => {
        const pool = new Element();
        const finder = new HTMLButtonElement();
        pool.children = [finder];
        const controls = new Map([
            ["#jitsi-available-participants", pool],
            ["#jitsi-find-participants-btn", finder],
            ["#jitsi-staged-participants", new Element()],
            [".jitsi-participants-pane", new Element()],
        ]);
        const root = {
            querySelector: (selector) =>
                selector === "#jitsi-find-participants-btn"
                    ? pool.children.includes(finder)
                        ? finder
                        : null
                    : controls.get(selector),
        };
        const state = {
            allParticipants: [],
            availableParticipants: [],
            selectedParticipants: [],
            preflightPassed: false,
        };
        let directory = [];
        const overlays = [];
        const controller = new AbortController();
        const { lobbyMessageKey } = createMeetingHandlers({
            state,
            signal: controller.signal,
        });
        const handlers = createPreflightHandlers({
            root,
            state,
            signal: controller.signal,
            i18n: {
                translate: (key) =>
                    key.endsWith(".ready.to.start")
                        ? "Selected: {{count}}"
                        : key,
            },
            apiFetch: async (path) =>
                Response.json({
                    data: path.includes("directory=1") ? directory : { alive },
                }),
            callbacks: {
                lobbyMessageKey,
                renderActiveMeetings() {},
            },
            utils: {
                isMeetingActive: () => false,
                updateOverlay: (options) => overlays.push(options),
                setPreflightStatus: (status) => {
                    state.preflightStatus = status;
                    state.preflightPassed = status === "passed";
                },
            },
        });
        handlers.renderParticipants();
        assert.equal(overlays.at(-1).canStart, false);
        assert.equal(
            lobbyMessageKey(1),
            "module.jitsi.meet.overlay.select.participants",
        );
        assert.equal(await handlers.runPreflightCheck(), alive);
        assert.equal(
            overlays.at(-1).message,
            alive
                ? "module.jitsi.meet.overlay.ready.without.participants"
                : "module.jitsi.meet.overlay.preflight.required",
        );
        assert.equal(overlays.at(-1).canStart, alive);
        assert.equal(
            root.querySelector("#jitsi-find-participants-btn"),
            finder,
        );
        handlers.renderParticipants();
        assert.equal(overlays.at(-1).canStart, alive);
        assert.equal(finder.hidden, true);
        assert.equal(
            pool.children[1].textContent,
            "module.jitsi.meet.participants.available.none",
        );

        directory = Array.from({ length: 51 }, (_, index) => ({
            handle: `person-${String(index).padStart(2, "0")}`,
        }));
        await handlers.refreshAvailableParticipants();
        assert.equal(
            pool.children.length,
            51,
            "The preview is capped at 50 people plus the finder",
        );
        state.selectedParticipants = state.availableParticipants.slice(0, 50);
        state.availableParticipants = state.availableParticipants.slice(50);
        handlers.renderParticipants({ updateStage: false });
        assert.equal(finder.hidden, false);
        assert.equal(finder.disabled, false);
        assert.deepEqual(
            pool.children.map((child) => child.className),
            [undefined, "jitsi-participant-avatar"],
        );

        handlers.renderParticipants();
        assert.equal(
            overlays.at(-1).message,
            alive
                ? "Selected: 50"
                : "module.jitsi.meet.overlay.preflight.required",
        );

        state.availableParticipants = [];
        handlers.renderParticipants();
        assert.equal(finder.hidden, true);
        assert.equal(overlays.at(-1).canStart, alive);
        controller.abort();
    });
}

import test from "node:test";
import assert from "node:assert/strict";

const feedback = [];
let offline = false;
const reuseModules = {
    "api-client.js": {
        apiFetch: () => assert.fail("Use the injected API client"),
    },
    "value-normalizers.js": {
        normalizeUsername: (value) =>
            String(value ?? "")
                .trim()
                .toLowerCase(),
    },
    "escape-html.js": { escapeHtml: (value) => String(value ?? "") },
    "popup.js": { openPopup: () => assert.fail("No popup expected") },
};
globalThis[Symbol.for("cognis.uiCtx")] = {
    capabilities: {
        get: (capabilityId) =>
            capabilityId === "offline:state"
                ? { isOffline: () => offline }
                : capabilityId === "ui:reuse"
                  ? {
                        async importModule(path) {
                            assert.ok(Object.hasOwn(reuseModules, path), path);
                            return reuseModules[path];
                        },
                    }
                  : capabilityId === "ui:log" || capabilityId === "ui:showToast"
                    ? (...args) => feedback.push(args)
                    : undefined,
    },
};
globalThis.window = {
    location: { href: "http://localhost/meetings" },
    history: { replaceState() {} },
};
globalThis.HTMLElement = class {};
globalThis.HTMLButtonElement = class extends HTMLElement {};
const { createPreflightHandlers } = await import("../app/participants.js");
const { createMeetingHandlers } = await import("../app/meetings-list.js");

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((complete, fail) => {
        resolve = complete;
        reject = fail;
    });
    return { promise, resolve, reject };
}

for (const change of ["switch", "abort"]) {
    for (const status of [
        { endedAt: "2026-10-12" },
        { sessionActive: false },
    ]) {
        test(`late state response cannot reset a meeting after ${change}: ${JSON.stringify(status)}`, async () => {
            const pending = deferred();
            const controller = new AbortController();
            const state = { meeting: { id: "old-meeting" } };
            let resets = 0;
            const handlers = createPreflightHandlers({
                root: {},
                state,
                signal: controller.signal,
                apiFetch: () => pending.promise,
                callbacks: {
                    resetMeetingState: async () => {
                        resets += 1;
                    },
                },
            });
            const polling = handlers.loadMeetingState();
            if (change === "switch") state.meeting = { id: "new-meeting" };
            else controller.abort();
            pending.resolve({
                ok: true,
                json: async () => ({ data: { state: status, ...status } }),
            });
            await polling;
            assert.equal(resets, 0);
        });
    }
}

test("a superseded persisted response cannot overwrite newer lists while its body is loading", async () => {
    const oldBody = deferred();
    const bodyStarted = deferred();
    const state = { activeMeetings: [], persistedMeetings: [] };
    let requests = 0;
    const handlers = createMeetingHandlers({
        root: { querySelector: () => null },
        state,
        callbacks: {},
        utils: {},
        apiFetch: async () => {
            requests += 1;
            return {
                ok: true,
                json:
                    requests === 2
                        ? async () => {
                              bodyStarted.resolve();
                              return oldBody.promise;
                          }
                        : async () => ({
                              data: requests > 2 ? [{ id: "new-meeting" }] : [],
                          }),
            };
        },
    });
    const older = handlers.loadActiveMeetings({ resolveRequested: false });
    await bodyStarted.promise;
    await handlers.loadActiveMeetings({ resolveRequested: false });
    oldBody.resolve({ data: [{ id: "old-meeting" }] });
    await older;
    assert.deepEqual(state.persistedMeetings, [{ id: "new-meeting" }]);
    assert.deepEqual(state.activeMeetings, [{ id: "new-meeting" }]);
});

for (const outcome of ["auth", "failure", "cancel"]) {
    test(`meeting selection cannot replace an in-flight join: ${outcome}`, async () => {
        const pending = deferred();
        const state = {
            meeting: null,
            activeMeetings: [],
            persistedMeetings: [],
            allParticipants: [],
            selectedParticipants: [],
        };
        let requests = 0;
        const handlers = createMeetingHandlers({
            root: { querySelector: () => null },
            state,
            allowParticipantlessJoin: true,
            utils: { isMeetingActive: () => false, updateOverlay() {} },
            i18n: { translate: (key) => key },
            callbacks: {
                renderParticipants() {},
                updateCognisChat: async () => {},
                joinMeeting: async () => ({ trackingAllowed: false }),
            },
            apiFetch: () => {
                requests += 1;
                return pending.promise;
            },
        });
        const joining = handlers.joinMeetingById("first");
        await handlers.joinMeetingById("second");
        assert.equal(requests, 1);
        if (outcome === "cancel") state.meetingTransition = null;
        pending.resolve({
            ok: true,
            json: async () => ({
                data:
                    outcome === "failure"
                        ? null
                        : {
                              id: "first",
                              participants: [],
                              state: { authRequired: true },
                          },
            }),
        });
        await joining;
        assert.equal(state.meetingTransition, null);
        if (outcome === "auth") {
            await handlers.joinMeetingById("second");
            assert.equal(requests, 1);
            assert.equal(state.meeting.id, "first");
        } else assert.equal(state.meeting, null);
    });
}

test("failed meeting discovery stops polling and preserves previous results", async (context) => {
    const originalSetInterval = globalThis.setInterval;
    const originalClearInterval = globalThis.clearInterval;
    let timerCreated = 0;
    let timerCleared = 0;
    globalThis.setInterval = () => ++timerCreated;
    globalThis.clearInterval = () => {
        timerCleared += 1;
    };
    context.after(() => {
        globalThis.setInterval = originalSetInterval;
        globalThis.clearInterval = originalClearInterval;
    });
    const state = {
        activeMeetings: [{ id: "known-active" }],
        persistedMeetings: [{ id: "known-persisted" }],
        activeMeetingsRefreshTimer: null,
    };
    const handlers = createMeetingHandlers({
        root: { querySelector: () => null },
        state,
        callbacks: {},
        utils: {},
        i18n: { translate: (key) => key },
        apiFetch: async () => ({ ok: false, status: 400 }),
    });
    handlers.startActiveMeetingsPolling();
    await handlers.loadActiveMeetings({ resolveRequested: false });
    handlers.startActiveMeetingsPolling();
    assert.equal(timerCreated, 1);
    assert.equal(timerCleared, 1);
    assert.deepEqual(state.activeMeetings, [{ id: "known-active" }]);
    assert.deepEqual(state.persistedMeetings, [{ id: "known-persisted" }]);
    assert.ok(
        feedback.some(
            ([message]) => message === "module.jitsi.meet.meetings.load.failed",
        ),
    );
});

function alonePromptFixture({
    joined = true,
    participants = ["alice"],
    profile = { handle: "alice" },
} = {}) {
    const state = {
        meeting: { id: "meeting", participants, state: {} },
        currentProfile: profile,
        jitsiConferenceJoined: joined,
        alonePromptBlockedUntil: 0,
        alonePromptMeetingId: "",
        alonePromptDismissedMeetingId: "",
    };
    const presentations = [];
    const utils = {
        isMeetingActive: () => true,
        updateOverlay: (input) => presentations.push(input),
    };
    const handlers = createMeetingHandlers({
        root: {},
        state,
        callbacks: {},
        utils,
        i18n: { translate: (key) => key },
    });
    return { state, utils, handlers, presentations };
}

for (const participants of [[], ["alice"], ["alice", "bob"]]) {
    test(`confirmed lone participant gets the prompt with ${participants.length} membership records`, () => {
        const { handlers, presentations } = alonePromptFixture({
            participants,
        });
        assert.equal(
            handlers.updateAloneParticipantPrompt(["Alice", "alice"]),
            true,
        );
        assert.equal(presentations.at(-1).visible, true);
        assert.equal(presentations.at(-1).showAlonePrompt, true);
        assert.equal(presentations.at(-1).showAuth, false);
        assert.equal(presentations.at(-1).canStart, false);
    });
}

test("alone prompt respects confirmed entry, the grace period, dismissal and returning participants", () => {
    const { state, handlers, presentations } = alonePromptFixture({
        joined: false,
    });
    assert.equal(handlers.updateAloneParticipantPrompt(["alice"]), false);
    assert.equal(presentations.length, 0);
    state.jitsiConferenceJoined = true;
    state.alonePromptBlockedUntil = Date.now() + 60000;
    assert.equal(handlers.updateAloneParticipantPrompt(["alice"]), false);
    state.alonePromptBlockedUntil = 0;
    assert.equal(handlers.updateAloneParticipantPrompt(["alice"]), true);
    state.alonePromptDismissedMeetingId = "meeting";
    assert.equal(handlers.updateAloneParticipantPrompt(["alice"]), false);
    assert.equal(presentations.at(-1).visible, false);
    handlers.updateAloneParticipantPrompt(["alice", "bob"]);
    assert.equal(state.alonePromptDismissedMeetingId, "");
    assert.equal(handlers.updateAloneParticipantPrompt(["alice"]), true);
    assert.equal(
        handlers.updateAloneParticipantPrompt(["alice", "bob"]),
        false,
    );
    assert.equal(presentations.at(-1).visible, false);
});

test("alone prompt uses the local username fallback and never prompts for another account", () => {
    const { handlers } = alonePromptFixture({ profile: { username: "alice" } });
    assert.equal(handlers.shouldPromptLocalUserAlone(["bob"]), false);
    assert.equal(handlers.shouldPromptLocalUserAlone([]), false);
    assert.equal(handlers.shouldPromptLocalUserAlone(["alice"]), true);
});

for (const auth of [
    { authRequired: true },
    { authCompletedAt: "2026-10-14T00:00:00Z" },
]) {
    test(`confirmed conference polling keeps the alone prompt ahead of stale auth state ${JSON.stringify(auth)}`, async () => {
        const { state, handlers, presentations, utils } = alonePromptFixture();
        const polling = createPreflightHandlers({
            root: {},
            state,
            utils,
            i18n: { translate: (key) => key },
            apiFetch: async () => ({
                ok: true,
                json: async () => ({
                    data: { state: auth, activeParticipants: ["alice"] },
                }),
            }),
            callbacks: {
                updateAloneParticipantPrompt:
                    handlers.updateAloneParticipantPrompt,
            },
        });
        await polling.loadMeetingState();
        assert.equal(presentations.length, 1);
        assert.equal(presentations[0].showAlonePrompt, true);
        assert.equal(presentations[0].showAuth, false);
    });
}

test("confirmed entry resumes heartbeat and state polling despite stale authentication flags", (context) => {
    const originalInterval = globalThis.setInterval;
    const scheduled = [];
    globalThis.setInterval = (callback, delay) => {
        scheduled.push({ callback, delay });
        return scheduled.length;
    };
    context.after(() => {
        globalThis.setInterval = originalInterval;
    });
    const state = {
        meeting: {
            id: "same-meeting",
            waitingForAuthentication: true,
            state: { authRequired: true },
        },
        jitsiConferenceJoined: true,
        heartbeatTimer: null,
        stateRefreshTimer: null,
    };
    const handlers = createPreflightHandlers({
        root: {},
        state,
        callbacks: {},
        utils: {},
    });
    handlers.ensureMeetingTracking();
    handlers.ensureMeetingTracking();
    assert.equal(scheduled.length, 2);
    assert.notEqual(state.heartbeatTimer, null);
    assert.notEqual(state.stateRefreshTimer, null);
});

test("an available-meeting join cannot accept a different ID or start a replacement", async () => {
    let joins = 0;
    const requests = [];
    const state = {
        meeting: null,
        activeMeetings: [],
        persistedMeetings: [],
        allParticipants: [],
        selectedParticipants: [],
    };
    const handlers = createMeetingHandlers({
        root: { querySelector: () => null },
        state,
        allowParticipantlessJoin: true,
        i18n: { translate: (key) => key },
        utils: { isMeetingActive: () => false, updateOverlay() {} },
        callbacks: {
            joinMeeting: async () => {
                joins += 1;
            },
        },
        apiFetch: async (url, init) => {
            requests.push({ url, input: JSON.parse(init.body) });
            return {
                ok: true,
                json: async () => ({ data: { id: "different-meeting" } }),
            };
        },
    });
    await handlers.joinMeetingById("selected-meeting");
    assert.equal(joins, 0);
    assert.equal(state.meeting, null);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].input.meetingId, "selected-meeting");
    assert.ok(!requests[0].url.endsWith("/create"));
});

test("authorized authentication wait keeps its existing meeting alive and joins that ID on completion", async (context) => {
    const originalInterval = globalThis.setInterval;
    const timers = [];
    globalThis.setInterval = (callback) => {
        timers.push(callback);
        return timers.length;
    };
    context.after(() => {
        globalThis.setInterval = originalInterval;
    });
    const state = {
        meeting: {
            id: "existing",
            waitingForAuthentication: true,
            state: { authRequired: true },
        },
        heartbeatTimer: null,
        stateRefreshTimer: null,
    };
    const joined = [];
    const handlers = createPreflightHandlers({
        root: {},
        state,
        i18n: { translate: (key) => key },
        utils: {},
        apiFetch: async () => ({
            ok: true,
            json: async () => ({
                data: { state: { authCompletedAt: "2026-10-14T00:00:00Z" } },
            }),
        }),
        callbacks: {
            joinMeeting: async () => {
                joined.push(state.meeting.id);
                return { trackingAllowed: true };
            },
        },
    });
    handlers.ensureMeetingTracking({ pendingAuthentication: true });
    assert.equal(timers.length, 2);
    await handlers.loadMeetingState();
    assert.deepEqual(joined, ["existing"]);
    assert.equal(state.meeting.waitingForAuthentication, false);
    assert.equal(timers.length, 2);
});

test("an explicit deleted meeting selection recreates its known participant set and joins the canonical replacement", async () => {
    const calls = [];
    const joined = [];
    const state = {
        currentProfile: { handle: "alice" },
        meeting: null,
        activeMeetings: [],
        persistedMeetings: [
            {
                id: "deleted",
                participants: [{ username: "alice" }, { username: "bob" }],
            },
        ],
        allParticipants: [],
        selectedParticipants: [],
    };
    const handlers = createMeetingHandlers({
        root: { querySelector: () => null },
        state,
        i18n: { translate: (key) => key },
        utils: { isMeetingActive: () => false, updateOverlay() {} },
        callbacks: {
            renderParticipants() {},
            updateCognisChat: async () => {},
            joinMeeting: async () => {
                joined.push(state.meeting.id);
                return { trackingAllowed: false };
            },
        },
        apiFetch: async (url, options) => {
            calls.push({ url, input: JSON.parse(options.body) });
            return url.endsWith("/get")
                ? Response.json(
                      { error: { code: "not_found" } },
                      { status: 404 },
                  )
                : Response.json({
                      data: {
                          id: "replacement",
                          participants: ["alice", "bob"],
                          state: {},
                      },
                  });
        },
    });
    await handlers.joinMeetingById("deleted");
    assert.deepEqual(joined, ["replacement"]);
    assert.deepEqual(calls[1].input, {
        participants: ["alice", "bob"],
    });
    assert.equal(calls.length, 2);
});

for (const status of [403, 503]) {
    test(`meeting recovery never recreates a ${status} failure`, async () => {
        let requests = 0;
        const state = {
            currentProfile: { handle: "alice" },
            meeting: null,
            activeMeetings: [],
            persistedMeetings: [
                { id: "known", participants: ["alice", "bob"] },
            ],
            allParticipants: [],
            selectedParticipants: [],
        };
        const handlers = createMeetingHandlers({
            root: { querySelector: () => null },
            state,
            i18n: { translate: (key) => key },
            utils: { isMeetingActive: () => false, updateOverlay() {} },
            callbacks: {},
            apiFetch: async () => {
                requests += 1;
                return Response.json(
                    { error: { code: "forbidden" } },
                    { status },
                );
            },
        });
        await handlers.joinMeetingById("known");
        assert.equal(requests, 1);
    });
}

for (const outcome of ["failure", "success", "abort-rejection"]) {
    test(`leaving a direct Meetings page cancels polling and ignores late ${outcome}`, async (context) => {
        const controller = new AbortController();
        const originalInterval = globalThis.setInterval;
        const originalClear = globalThis.clearInterval;
        let scheduled = 0;
        let cleared = 0;
        globalThis.setInterval = () => ++scheduled;
        globalThis.clearInterval = () => cleared++;
        context.after(() => {
            globalThis.setInterval = originalInterval;
            globalThis.clearInterval = originalClear;
        });
        let resolve;
        let reject;
        const pending = new Promise((complete, fail) => {
            resolve = complete;
            reject = fail;
        });
        const state = {
            activeMeetings: [{ id: "known" }],
            persistedMeetings: [],
            activeMeetingsRefreshTimer: null,
        };
        let requests = 0;
        const handlers = createMeetingHandlers({
            root: {
                querySelector: () =>
                    assert.fail("Detached DOM must not be touched"),
            },
            signal: controller.signal,
            state,
            callbacks: {},
            utils: {},
            i18n: { translate: (key) => key },
            apiFetch: (_, options) => {
                assert.equal(options.signal, controller.signal);
                requests++;
                return pending;
            },
        });
        handlers.startActiveMeetingsPolling();
        const loading = handlers.loadActiveMeetings({
            resolveRequested: false,
        });
        const feedbackCount = feedback.length;
        controller.abort();
        if (outcome === "abort-rejection")
            reject(new DOMException("Aborted", "AbortError"));
        else
            resolve(
                Response.json(
                    { data: [{ id: "late" }] },
                    { status: outcome === "failure" ? 400 : 200 },
                ),
            );
        await loading;
        handlers.startActiveMeetingsPolling();
        await handlers.loadActiveMeetings();
        assert.equal(scheduled, 1);
        assert.equal(cleared, 1);
        assert.equal(state.activeMeetingsRefreshTimer, null);
        assert.equal(requests, 2);
        assert.equal(feedback.length, feedbackCount);
        assert.deepEqual(state.activeMeetings, [{ id: "known" }]);
    });
}

test("a preflight failure arriving after page disposal cannot show feedback", async () => {
    const controller = new AbortController();
    const pending = deferred();
    const presentations = [];
    const state = {};
    const handlers = createPreflightHandlers({
        root: { querySelector: () => assert.fail("Detached page") },
        signal: controller.signal,
        state,
        callbacks: {},
        i18n: { translate: (key) => key },
        utils: {
            setPreflightStatus: (...args) => presentations.push(args),
        },
        apiFetch: () => pending.promise,
    });
    const running = handlers.runPreflightCheck({ showErrors: true });
    const feedbackCount = feedback.length;
    controller.abort();
    pending.resolve({ ok: false, status: 400 });
    assert.equal(await running, false);
    assert.equal(await handlers.runPreflightCheck({ showErrors: true }), false);
    assert.equal(presentations.length, 1);
    assert.equal(feedback.length, feedbackCount);
});

test("deleted conversation calls recover through the existing Messages conversation", async () => {
    const { recoverDeletedMeeting } =
        await import("../app/reuse/meeting-recovery.js");
    const calls = [];
    const options = {
        meetingId: "deleted-call",
        currentUsername: "alice",
        apiFetch: async (url, input) => {
            calls.push([url, JSON.parse(input.body)]);
            return Response.json({ data: { id: "restored-call" } });
        },
        records: [
            {
                id: "deleted-call",
                disposable: true,
                chatRoomId: "conversation",
                participants: ["alice", "bob"],
            },
        ],
    };
    await recoverDeletedMeeting(options);
    assert.deepEqual(calls, [
        [
            "/api/v1/modules/jitsi-meet/meetings/voip-call",
            { roomId: "conversation" },
        ],
    ]);
    options.records[0].chatRoomId = null;
    assert.equal(await recoverDeletedMeeting(options), null);
    assert.equal(calls.length, 1);
});

for (const failure of ["offline_operation_unavailable", "connection_refused"]) {
    test(`meeting polling catches ${failure} and stops without losing results`, async (context) => {
        let tick;
        let clears = 0;
        const originalSet = globalThis.setInterval;
        const originalClear = globalThis.clearInterval;
        globalThis.setInterval = (callback) => {
            tick = callback;
            return 42;
        };
        globalThis.clearInterval = () => clears++;
        context.after(() => {
            globalThis.setInterval = originalSet;
            globalThis.clearInterval = originalClear;
        });
        const state = {
            activeMeetings: [{ id: "active" }],
            persistedMeetings: [{ id: "persisted" }],
            activeMeetingsRefreshTimer: null,
        };
        const start = feedback.length;
        const handlers = createMeetingHandlers({
            root: { querySelector: () => null },
            state,
            callbacks: {},
            utils: {},
            apiFetch: async () => {
                throw new Error(failure);
            },
        });
        handlers.startActiveMeetingsPolling();
        tick();
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(clears, 1);
        assert.equal(state.activeMeetingsRefreshTimer, null);
        handlers.startActiveMeetingsPolling();
        assert.equal(state.activeMeetingsRefreshTimer, null);
        assert.deepEqual(state.activeMeetings, [{ id: "active" }]);
        assert.deepEqual(state.persistedMeetings, [{ id: "persisted" }]);
        assert.equal(
            feedback
                .slice(start)
                .some(
                    ([message]) =>
                        message === "module.jitsi.meet.meetings.load.failed",
                ),
            false,
        );
    });
}

test("offline discovery skips all requests and cannot start a polling timer", async () => {
    offline = true;
    try {
        const state = { activeMeetingsRefreshTimer: null };
        const handlers = createMeetingHandlers({
            state,
            root: {},
            callbacks: {},
            utils: {},
            apiFetch: () =>
                assert.fail("Offline discovery must not request data"),
        });
        await handlers.loadActiveMeetings();
        handlers.startActiveMeetingsPolling();
        assert.equal(state.activeMeetingsRefreshTimer, null);
    } finally {
        offline = false;
    }
});

for (const operation of ["presence", "state"]) {
    test(`active meeting ${operation} polling handles network loss and stops both timers`, async (context) => {
        const timers = [];
        const cleared = [];
        const originalSet = globalThis.setInterval;
        const originalClear = globalThis.clearInterval;
        globalThis.setInterval = (callback) => {
            timers.push(callback);
            return timers.length;
        };
        globalThis.clearInterval = (id) => cleared.push(id);
        context.after(() => {
            globalThis.setInterval = originalSet;
            globalThis.clearInterval = originalClear;
        });
        const state = {
            meeting: { id: "active-meeting" },
            jitsiConferenceJoined: true,
            heartbeatTimer: null,
            stateRefreshTimer: null,
        };
        const handlers = createPreflightHandlers({
            root: {},
            state,
            callbacks: {},
            utils: {},
            apiFetch: async () => {
                throw new TypeError("network unavailable");
            },
        });
        handlers.ensureMeetingTracking();
        timers[operation === "presence" ? 0 : 1]();
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(cleared, [1, 2]);
        assert.equal(state.heartbeatTimer, null);
        assert.equal(state.stateRefreshTimer, null);
        assert.equal(state.meeting.id, "active-meeting");
    });
}

for (const operation of ["presence", "state"]) {
    for (const nextMeetingId of ["next-meeting", "old-meeting"]) {
        test(`late ${operation} failure preserves restarted tracking for ${nextMeetingId}`, async (context) => {
            const pending = deferred();
            const callbacks = [];
            const activeTimers = new Set();
            const originalSet = globalThis.setInterval;
            const originalClear = globalThis.clearInterval;
            globalThis.setInterval = (callback) => {
                callbacks.push(callback);
                activeTimers.add(callbacks.length);
                return callbacks.length;
            };
            globalThis.clearInterval = (timerId) =>
                activeTimers.delete(timerId);
            context.after(() => {
                globalThis.setInterval = originalSet;
                globalThis.clearInterval = originalClear;
            });
            const state = {
                meeting: { id: "old-meeting" },
                jitsiConferenceJoined: true,
                heartbeatTimer: null,
                stateRefreshTimer: null,
            };
            const requests = [];
            const handlers = createPreflightHandlers({
                root: {},
                state,
                callbacks: { updateAloneParticipantPrompt: () => false },
                utils: {},
                apiFetch: (path, options) => {
                    requests.push({ path, input: JSON.parse(options.body) });
                    if (requests.length === 1) return pending.promise;
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ data: { state: {} } }),
                    });
                },
            });
            handlers.ensureMeetingTracking();
            callbacks[operation === "presence" ? 0 : 1]();
            assert.equal(requests.length, 1);
            clearInterval(state.heartbeatTimer);
            clearInterval(state.stateRefreshTimer);
            state.heartbeatTimer = state.stateRefreshTimer = null;
            state.meeting = { id: nextMeetingId };
            handlers.ensureMeetingTracking();
            const currentTimers = [
                state.heartbeatTimer,
                state.stateRefreshTimer,
            ];
            assert.deepEqual([...activeTimers], currentTimers);
            pending.reject(new TypeError("old request failed"));
            await new Promise((resolve) => setImmediate(resolve));
            assert.deepEqual(
                [state.heartbeatTimer, state.stateRefreshTimer],
                currentTimers,
            );
            assert.deepEqual([...activeTimers], currentTimers);
            callbacks[0]();
            callbacks[1]();
            assert.equal(
                requests.length,
                1,
                "retired timer callbacks cannot send for the new session",
            );
            callbacks[currentTimers[0] - 1]();
            callbacks[currentTimers[1] - 1]();
            await new Promise((resolve) => setImmediate(resolve));
            assert.equal(requests.length, 3);
            assert.ok(
                requests
                    .slice(1)
                    .every(({ input }) => input.meetingId === nextMeetingId),
            );
            assert.deepEqual([...activeTimers], currentTimers);
        });
    }
}

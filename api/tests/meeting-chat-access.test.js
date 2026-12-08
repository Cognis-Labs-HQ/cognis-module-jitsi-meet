import test from "node:test";
import assert from "node:assert/strict";
import { registerMeetingChatAccess } from "../reuse/meeting-chat-access.js";

test("external chat authorization matches the meeting, its room, and the requested operation", async () => {
    let authorize;
    let grants = new Set(["chat:read"]);
    const source = { sourceType: "meeting", sourceId: "meeting" };
    const request = {};
    const claims = { sub: "visitor" };
    registerMeetingChatAccess({
        ctx: {
            flow: {
                exists: (id) => id === "social:messages:authorizeExternalRoom",
                extend(flow, stage, _details, callback) {
                    assert.equal(flow, "social:messages:authorizeExternalRoom");
                    assert.equal(stage, "authorize");
                    authorize = callback;
                },
            },
        },
        getGuestClaims: async (candidate) =>
            candidate === request ? claims : null,
        store: {
            async getMeetingById(id) {
                return id === "meeting"
                    ? { id, chatRoomId: "room" }
                    : id === "call"
                      ? { id, chatRoomId: "room", disposable: true }
                      : null;
            },
        },
        async resolveShareGuestMeetingAccess({
            claims: supplied,
            meetingId,
            requiredCapability,
        }) {
            assert.equal(supplied, claims);
            assert.equal(meetingId, "meeting");
            return { isGuest: true, allowed: grants.has(requiredCapability) };
        },
    });
    const check = (overrides = {}) =>
        authorize({
            input: {
                request,
                source,
                roomId: "room",
                operation: "read",
                ...overrides,
            },
        });
    assert.deepEqual(await check(), { subject: "visitor", ...source });
    assert.equal(await check({ operation: "write" }), null);
    assert.equal(await check({ request: {} }), null);
    assert.equal(await check({ roomId: "different" }), null);
    assert.equal(
        await check({ source: { ...source, sourceId: "call" } }),
        null,
    );
    grants = new Set(["chat:write"]);
    assert.equal(await check(), null);
    assert.deepEqual(await check({ operation: "write" }), {
        subject: "visitor",
        ...source,
    });
});

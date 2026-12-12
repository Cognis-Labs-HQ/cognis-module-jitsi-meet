import test from "node:test";
import assert from "node:assert/strict";
import { registerMeetingParticipantRoutes } from "../routes/participant/index.js";
import { profileIdentityFake } from "./profile-identity-fake.js";

test("meeting participant search preserves follow filtering and omits the current user", async () => {
    const routes = [];
    const searchCalls = [];
    const router = {
        get(path, handler) {
            routes.push({ path, handler });
        },
    };
    registerMeetingParticipantRoutes({
        router,
        normalizeHandleKey: (handle) =>
            profileIdentityFake.normalizeHandleKey(handle),
        requireAuth: () => ({ sub: "bob-account", role: "user" }),
        profileIdentity: profileIdentityFake,
        profileStore: {
            async searchProfiles(query, limit, options) {
                searchCalls.push({ query, limit, options });
                return [
                    {
                        accountId: "bob-account",
                        handle: "bob",
                        displayName: "Bob User",
                        avatarKey: "bob.png",
                        visibility: "community",
                    },
                    {
                        accountId: "alice-account",
                        handle: "alice",
                        displayName: "Alice Admin",
                        avatarKey: "alice.png",
                        visibility: "community",
                    },
                ];
            },
        },
        store: {
            async ensureSchema() {},
            async listReservedParticipantUsernames() {
                return [];
            },
        },
        sendJson: (_response, status, payload) => {
            assert.equal(status, 200);
            assert.deepEqual(payload.data, [
                {
                    handle: "alice",
                    displayName: "Alice Admin",
                    avatarKey: "alice.png",
                },
            ]);
        },
        sendError: () => assert.fail("participant search should not fail"),
        hasMinRole: () => false,
        resolveShareGuestMeetingAccess: async () => ({ isGuest: false }),
    });

    await routes[0].handler(
        { url: "/api/v1/modules/jitsi-meet/participants?q=ali" },
        {},
    );

    assert.deepEqual(searchCalls, [
        {
            query: "ali",
            limit: 51,
            options: {
                includeHidden: false,
                requesterAccountId: "bob-account",
                followingAccountId: "bob-account",
            },
        },
    ]);
});

test("participant search hides users active in another meeting", async () => {
    const routes = [];
    registerMeetingParticipantRoutes({
        router: { get: (path, handler) => routes.push({ path, handler }) },
        normalizeHandleKey: (handle) =>
            profileIdentityFake.normalizeHandleKey(handle),
        requireAuth: () => ({ sub: "bob-account", role: "user" }),
        profileStore: {
            async searchProfiles() {
                return [
                    { accountId: "alice-account", handle: "alice" },
                    { accountId: "carol-account", handle: "carol" },
                ];
            },
        },
        store: {
            async ensureSchema() {},
            async listReservedParticipantUsernames() {
                return ["alice"];
            },
        },
        sendJson: (_response, status, payload) => {
            assert.equal(status, 200);
            assert.deepEqual(payload.data, [
                {
                    handle: "carol",
                    displayName: "carol",
                    avatarKey: null,
                },
            ]);
        },
        sendError: () => assert.fail("participant search should not fail"),
        hasMinRole: () => false,
        resolveShareGuestMeetingAccess: async () => ({ isGuest: false }),
    });

    await routes[0].handler(
        { url: "/api/v1/modules/jitsi-meet/participants?q=" },
        {},
    );
});

test("participant search does not exclude an unauthorized meeting", async () => {
    const routes = [];
    const exclusions = [];
    registerMeetingParticipantRoutes({
        router: { get: (path, handler) => routes.push({ path, handler }) },
        requireAuth: () => ({ sub: "bob-account", role: "user" }),
        profileIdentity: profileIdentityFake,
        profileStore: {
            async getProfile() {
                return { handle: "bob" };
            },
            async searchProfiles() {
                return [];
            },
        },
        store: {
            async ensureSchema() {},
            async getMeetingById(id) {
                return { id, createdBy: "alice" };
            },
            async listReservedParticipantUsernames(excludedMeetingId) {
                exclusions.push(excludedMeetingId);
                return [];
            },
        },
        sendJson: (_response, status) => assert.equal(status, 200),
        sendError: () => assert.fail("participant search should not fail"),
        hasMinRole: () => false,
        resolveShareGuestMeetingAccess: async () => ({ isGuest: false }),
        canAccessMeeting: async () => false,
        listClassroomParticipantHandles: async () => [],
    });

    await routes[0].handler(
        {
            url: "/api/v1/modules/jitsi-meet/participants?q=&meetingId=private-meeting",
        },
        {},
    );

    assert.deepEqual(exclusions, [""]);
});

test("participant search excludes an authorized meeting using the requester Profile identity", async () => {
    const routes = [];
    const exclusions = [];
    registerMeetingParticipantRoutes({
        router: { get: (path, handler) => routes.push({ path, handler }) },
        requireAuth: () => ({ sub: "bob-account", role: "user" }),
        profileIdentity: profileIdentityFake,
        profileStore: {
            async getProfile(accountId) {
                assert.equal(accountId, "bob-account");
                return { handle: "@Bob" };
            },
            async searchProfiles() {
                return [];
            },
        },
        store: {
            async ensureSchema() {},
            async getMeetingById(id) {
                return { id, createdBy: "alice" };
            },
            async listReservedParticipantUsernames(excludedMeetingId) {
                exclusions.push(excludedMeetingId);
                return [];
            },
        },
        sendJson: (_response, status) => assert.equal(status, 200),
        sendError: () => assert.fail("participant search should not fail"),
        hasMinRole: () => false,
        resolveShareGuestMeetingAccess: async () => ({ isGuest: false }),
        canAccessMeeting: async ({ username, requesterAccountId }) => {
            assert.equal(username, "bob");
            assert.equal(requesterAccountId, "bob-account");
            return true;
        },
        listClassroomParticipantHandles: async () => [],
    });

    await routes[0].handler(
        {
            url: "/api/v1/modules/jitsi-meet/participants?q=&meetingId=authorized-meeting",
        },
        {},
    );

    assert.deepEqual(exclusions, ["authorized-meeting"]);
});

test("directory and bounded search find eligible users beyond reserved profiles", async () => {
    const reserved = Array.from(
        { length: 50 },
        (_, index) => `reserved-${index}`,
    );
    const eligible = Array.from(
        { length: 53 },
        (_, index) => `eligible-${index}`,
    );
    const profiles = [...reserved, "requester", ...eligible].map((handle) => ({
        accountId: handle,
        handle,
    }));
    let handler;
    let payload;
    registerMeetingParticipantRoutes({
        router: {
            get: (_path, callback) => {
                handler = callback;
            },
        },
        requireAuth: () => ({ sub: "requester", role: "user" }),
        profileStore: {
            searchProfiles: async (_query, limit) => profiles.slice(0, limit),
        },
        store: {
            async ensureSchema() {},
            async listReservedParticipantUsernames() {
                return reserved;
            },
        },
        normalizeHandleKey: String,
        hasMinRole: () => false,
        resolveShareGuestMeetingAccess: async () => ({ isGuest: false }),
        sendJson: (_response, status, result) => {
            assert.equal(status, 200);
            payload = result.data;
        },
    });

    await handler(
        { url: "/api/v1/modules/jitsi-meet/participants?directory=1" },
        {},
    );
    assert.deepEqual(
        payload.map(({ handle }) => handle),
        eligible,
    );
    await handler(
        { url: "/api/v1/modules/jitsi-meet/participants?q=eligible" },
        {},
    );
    assert.deepEqual(
        payload.map(({ handle }) => handle),
        eligible.slice(0, 50),
    );
});

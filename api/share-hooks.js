import { resolveStore } from "./reuse/store-runtime.js";
import { resolveRequesterUsername } from "./reuse/requester.js";
import {
    getFirstMatchingStageResult,
    getFirstStageResult,
} from "./reuse/flow-helpers.js";
/**
 * Determines whether an already-authenticated requester (identified by
 * their real account claims, not a share-guest token) already has direct
 * access to the meeting through their own account — either as the meeting
 * owner or as an invited participant. Used so that logged-in users who
 * follow a share link render the meeting through their own session instead
 * of being downgraded to a guest.
 *
 * @param {object} ctx
 * @param {{ sub?: string }} requesterClaims
 * @param {string} meetingId
 * @returns {Promise<boolean>}
 */
async function requesterHasDirectMeetingAccess(
    ctx,
    requesterClaims,
    meetingId,
) {
    const databaseExecutor = ctx.getCapability("db:executor");
    const profileStore = ctx.getCapability("social:profileStore");
    const log = ctx.getCapability("logging:log");
    if (!databaseExecutor || !profileStore || !meetingId) {
        return false;
    }
    const store = resolveStore(
        databaseExecutor,
        log,
        ctx.getCapability("reuse:generatePassphrase"),
        ctx.getCapability("social:profile:identity"),
    );
    await store.ensureSchema();
    const requesterUsername = await resolveRequesterUsername(
        profileStore,
        ctx.getCapability("social:profile:identity"),
        String(requesterClaims?.sub ?? ""),
    ).catch(() => "");
    if (!requesterUsername) {
        return false;
    }
    const meeting = await store.getMeetingById(meetingId);
    if (!meeting) {
        return false;
    }
    if (requesterUsername === meeting.createdBy) {
        return true;
    }
    const participants = await store
        .listParticipants(meeting.id)
        .catch(() => []);
    return participants.includes(requesterUsername);
}

async function resolveMeetingRequesterAccess({
    store,
    profileStore,
    profileIdentity,
    requesterAccountId,
    meeting,
}) {
    const requesterUsername = await resolveRequesterUsername(
        profileStore,
        profileIdentity,
        requesterAccountId,
    ).catch(() => "");
    if (!requesterUsername) {
        return { isParticipant: false };
    }
    const participantUsernames = await store
        .listParticipants(meeting.id)
        .catch(() => []);
    return {
        isParticipant:
            requesterUsername === meeting.createdBy ||
            participantUsernames.includes(requesterUsername),
    };
}

export function registerShareFlowHooks(ctx) {
    const resolveShareGuestId = (claims) =>
        ctx.getCapability("share:resolveGuestId")?.(claims) ?? "";
    if (ctx.flow.exists("share:guestSessionStatus")) {
        ctx.flow.extend(
            "share:guestSessionStatus",
            "resolve",
            { id: "jitsi-meet:resolve-shared-session-status" },
            async ({ input }) => {
                if (input?.resourceType !== "meeting") return null;
                const databaseExecutor = ctx.getCapability("db:executor");
                if (!databaseExecutor) return null;
                const store = resolveStore(
                    databaseExecutor,
                    ctx.getCapability("logging:log"),
                    ctx.getCapability("reuse:generatePassphrase"),
                    ctx.getCapability("social:profile:identity"),
                );
                await store.ensureSchema();
                const meeting = await store.getMeetingById(input.resourceId);
                if (!meeting) return { closed: true };
                const [state, presence] = await Promise.all([
                    store.getMeetingState(meeting.id),
                    store.listPresence(meeting.id),
                ]);
                const active = store.filterCurrentPresenceEntries(presence);
                return {
                    closed:
                        Boolean(state.endedAt) ||
                        (active.length > 0 &&
                            active.every(({ username }) =>
                                username.startsWith("guest:"),
                            )),
                };
            },
        );
    }
    if (
        !ctx.flow.exists("mint-share-token") ||
        !ctx.flow.exists("resolve-share-token")
    ) {
        return;
    }

    if (ctx.flow.exists("resolve-share-approval-targets")) {
        ctx.flow.extend(
            "resolve-share-approval-targets",
            "resolve-targets",
            { id: "jitsi-meet:resolve-meeting-share-approval-targets" },
            async (stageCtx) => {
                const input = stageCtx.input ?? {};
                if (String(input.resourceType ?? "") !== "meeting") {
                    return null;
                }
                const databaseExecutor = ctx.getCapability("db:executor");
                const profileStore = ctx.getCapability("social:profileStore");
                const log = ctx.getCapability("logging:log");
                if (!databaseExecutor || !profileStore) {
                    return { targetAccountIds: [] };
                }
                const store = resolveStore(
                    databaseExecutor,
                    log,
                    ctx.getCapability("reuse:generatePassphrase"),
                    ctx.getCapability("social:profile:identity"),
                );
                await store.ensureSchema();
                const meeting = await store.getMeetingById(
                    String(input.resourceId ?? ""),
                );
                if (!meeting) {
                    return { targetAccountIds: [] };
                }
                const usernames = await store.listParticipants(meeting.id);
                const presenceEntries = await store.listPresence(meeting.id);
                const activeUsernames = new Set(
                    store
                        .filterCurrentPresenceEntries(presenceEntries)
                        .map((entry) => entry.username),
                );
                const presentParticipants = usernames.filter((username) =>
                    activeUsernames.has(username),
                );
                const requesterAccountId = String(
                    input.requesterAccountId ?? "",
                );
                const profiles = await Promise.all(
                    presentParticipants.map((username) =>
                        profileStore
                            .getProfileByHandle(username)
                            .catch(() => null),
                    ),
                );
                const targetAccountIds = profiles
                    .map((profile) => profile?.accountId ?? "")
                    .filter(
                        (accountId) =>
                            Boolean(accountId) &&
                            accountId !== requesterAccountId,
                    );
                const requesterProfile = await profileStore
                    .getProfile(requesterAccountId)
                    .catch(() => null);
                return {
                    targetAccountIds,
                    requesterDisplayName:
                        requesterProfile?.displayName ??
                        requesterProfile?.handle ??
                        requesterAccountId,
                };
            },
        );
    }

    ctx.flow.extend(
        "mint-share-token",
        "validate-resource",
        { id: "jitsi-meet:validate-meeting-share-resource" },
        async (stageCtx) => {
            const input = stageCtx.input ?? {};
            if (String(input.resourceType ?? "") !== "meeting") {
                return { valid: false, reason: "unsupported_resource_type" };
            }
            const databaseExecutor = ctx.getCapability("db:executor");
            const profileStore = ctx.getCapability("social:profileStore");
            const log = ctx.getCapability("logging:log");
            if (!databaseExecutor || !profileStore) {
                return { valid: false, reason: "dependencies_unavailable" };
            }
            const store = resolveStore(
                databaseExecutor,
                log,
                ctx.getCapability("reuse:generatePassphrase"),
                ctx.getCapability("social:profile:identity"),
            );
            await store.ensureSchema();
            const meeting = await store.getMeetingById(
                String(input.resourceId ?? ""),
            );
            if (!meeting) {
                return { valid: false, reason: "resource_not_found" };
            }
            const requesterAccess = await resolveMeetingRequesterAccess({
                store,
                profileStore,
                profileIdentity: ctx.getCapability("social:profile:identity"),
                requesterAccountId: String(
                    input.claims?.sub ?? input.ownerAccountId ?? "",
                ),
                meeting,
            });
            if (!requesterAccess.isParticipant) {
                return { valid: false, reason: "forbidden" };
            }
            const state = await store.getMeetingState(meeting.id);
            return {
                valid: true,
                resourceType: "meeting",
                resourceId: meeting.id,
                ownerAccountId: String(
                    input.claims?.sub ?? input.ownerAccountId ?? "",
                ),
                meetingInstanceId: state.instanceId,
            };
        },
    );

    ctx.flow.extend(
        "mint-share-token",
        "authorize-minter",
        { id: "jitsi-meet:authorize-meeting-share-minter" },
        async (stageCtx) => {
            const resourceResult = getFirstMatchingStageResult(
                stageCtx.stageResults,
                "validate-resource",
                (result) =>
                    result?.valid === true &&
                    result?.resourceType === "meeting",
            );
            if (!resourceResult?.valid) {
                return {
                    authorized: false,
                    reason: resourceResult?.reason ?? "invalid_resource",
                };
            }
            return {
                authorized: true,
                ownerAccountId: resourceResult.ownerAccountId,
                meetingInstanceId: resourceResult.meetingInstanceId,
            };
        },
    );

    ctx.flow.extend(
        "resolve-share-token",
        "resolve-resource",
        { id: "jitsi-meet:resolve-meeting-share-resource" },
        async (stageCtx) => {
            const tokenResult = getFirstStageResult(
                stageCtx.stageResults,
                "validate-token",
            );
            const tokenRecord = tokenResult?.tokenRecord ?? null;
            if (
                !tokenResult?.valid ||
                tokenRecord?.resourceType !== "meeting"
            ) {
                return { resolved: false, reason: "unsupported_resource_type" };
            }
            const databaseExecutor = ctx.getCapability("db:executor");
            const profileStore = ctx.getCapability("social:profileStore");
            const log = ctx.getCapability("logging:log");
            if (!databaseExecutor || !profileStore) {
                return { resolved: false, reason: "dependencies_unavailable" };
            }
            const store = resolveStore(
                databaseExecutor,
                log,
                ctx.getCapability("reuse:generatePassphrase"),
                ctx.getCapability("social:profile:identity"),
            );
            await store.ensureSchema();
            const meeting = await store.getMeetingById(
                String(tokenRecord.resourceId ?? ""),
            );
            if (!meeting) {
                return { resolved: false, reason: "resource_not_found" };
            }
            const [storedState, activeMeetings] = await Promise.all([
                store.getMeetingState(meeting.id),
                store.listActiveMeetings(),
            ]);
            const state = activeMeetings.some(
                (activeMeeting) => activeMeeting.id === meeting.id,
            )
                ? { ...storedState, endedAt: null }
                : storedState;
            const ownerProfile = await profileStore
                .getProfileByHandle(meeting.createdBy)
                .catch(() => null);
            return {
                resolved: true,
                resourceType: "meeting",
                resourceId: meeting.id,
                payload: {
                    meetingId: meeting.id,
                    chatRoomId: meeting.chatRoomId,
                    title: meeting.meetingName,
                    scheduledAt: meeting.scheduledAt ?? meeting.createdAt,
                    duration: null,
                    hostDisplayName:
                        ownerProfile?.displayName ??
                        ownerProfile?.handle ??
                        meeting.createdBy,
                    joinUrl:
                        Array.isArray(tokenRecord.grantedCapabilities) &&
                        tokenRecord.grantedCapabilities.includes("meeting:join")
                            ? meeting.meetingUrl
                            : null,
                    endedAt: state.endedAt,
                    instanceId: state.instanceId,
                },
            };
        },
    );

    ctx.flow.extend(
        "resolve-share-token",
        "check-access",
        { id: "jitsi-meet:check-meeting-share-access" },
        async (stageCtx) => {
            const resourceResult = getFirstMatchingStageResult(
                stageCtx.stageResults,
                "resolve-resource",
                (result) =>
                    result?.resolved === true &&
                    result?.resourceType === "meeting",
            );
            if (!resourceResult?.resolved) {
                return {
                    allowed: false,
                    reason: resourceResult?.reason ?? "resource_not_found",
                };
            }
            const requesterClaims = stageCtx.input?.requesterClaims;
            if (requesterClaims?.sub) {
                const hasDirectAccess = await requesterHasDirectMeetingAccess(
                    ctx,
                    requesterClaims,
                    resourceResult.resourceId,
                );
                if (hasDirectAccess) {
                    return { allowed: true, directAccess: true };
                }
            }
            return { allowed: true };
        },
    );

    if (ctx.flow.exists("construct-share-page")) {
        ctx.flow.extend(
            "construct-share-page",
            "resolve-resource-renderer",
            { id: "jitsi-meet:share-renderer" },
            (stageCtx) => {
                const input = stageCtx.input ?? {};
                if (String(input.resourceType ?? "") !== "meeting") {
                    return null;
                }
                return {
                    mountScriptUrl: "/static/modules/jitsi-meet/app/index.js",
                    liveSession: true,
                    stringsBaseUrl: ["/static/modules/jitsi-meet/languages"],
                    stylesheetUrls: [
                        "/static/modules/jitsi-meet/styles/jitsi-meet.css",
                    ],
                };
            },
        );
    }

    if (ctx.flow.exists("revoke-share-token")) {
        ctx.flow.extend(
            "revoke-share-token",
            "authorize-revocation",
            { id: "jitsi-meet:authorize-share-revocation" },
            async (stageCtx) => {
                const input = stageCtx.input ?? {};
                if (String(input.resourceType ?? "") !== "meeting") {
                    return {
                        authorized: false,
                        reason: "unsupported_resource_type",
                    };
                }
                const databaseExecutor = ctx.getCapability("db:executor");
                const profileStore = ctx.getCapability("social:profileStore");
                const log = ctx.getCapability("logging:log");
                if (!databaseExecutor || !profileStore) {
                    return {
                        authorized: false,
                        reason: "dependencies_unavailable",
                    };
                }
                const store = resolveStore(
                    databaseExecutor,
                    log,
                    ctx.getCapability("reuse:generatePassphrase"),
                    ctx.getCapability("social:profile:identity"),
                );
                await store.ensureSchema();
                const meeting = await store.getMeetingById(
                    String(input.resourceId ?? ""),
                );
                if (!meeting) {
                    return { authorized: false, reason: "resource_not_found" };
                }
                if (
                    input.selfRevocation === true &&
                    resolveShareGuestId(input.claims) ===
                        String(input.shareId ?? "")
                ) {
                    return {
                        authorized: true,
                        shareId: String(input.shareId),
                        resourceType: "meeting",
                        resourceId: meeting.id,
                    };
                }
                const requesterAccess = await resolveMeetingRequesterAccess({
                    store,
                    profileStore,
                    profileIdentity: ctx.getCapability(
                        "social:profile:identity",
                    ),
                    requesterAccountId: String(
                        input.claims?.sub ?? input.ownerAccountId ?? "",
                    ),
                    meeting,
                });
                if (!requesterAccess.isParticipant) {
                    return { authorized: false, reason: "forbidden" };
                }
                return {
                    authorized: true,
                    shareId: String(input.shareId ?? ""),
                    resourceType: "meeting",
                    resourceId: meeting.id,
                };
            },
        );
    }
}

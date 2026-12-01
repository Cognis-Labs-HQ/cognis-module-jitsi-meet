import { registerMeetingMaintenance } from "./administration/meetings.js";
import path from "node:path";
import { registerMeetingRoutes } from "./routes/meetings/index.js";
import { registerMeetingPingRoute } from "./routes/config/index.js";
import { registerMeetingParticipantRoutes } from "./routes/participant/index.js";
import { registerMeetingLifecycleRoutes } from "./routes/meeting-lifecycle/index.js";
import { registerAdminMeetingRoutes } from "./routes/admin-meetings/index.js";
import { hasMinRole, readJson } from "./reuse/http.js";
import { checkHttpLiveness } from "./reuse/http-liveness.js";
import { normalizeHttpUrl, resolveExternalBaseUrl } from "./reuse/url-parts.js";
import { isModeratorRole } from "./meeting-values.js";
import {
    registerJitsiUiResourcesRoute,
    resolveMessagesUiResources,
} from "./ui-resources.js";
import { registerMeetingShareRoutes } from "./routes/share/index.js";
import { resolveRequesterUsername } from "./reuse/requester.js";
import { registerMeetingWhiteboardRoutes } from "./routes/whiteboard/index.js";
import { registerMeetingWhiteboardDelegationHook } from "./whiteboard-delegation.js";
import {
    canAccessMeeting,
    createShareGuestMeetingAccessResolver,
    createMeetingPayload,
    filterUsernamesForGuestVisibility,
    resolveMeetingPayloadOrReject,
    resolveRequestedParticipants,
    resolveShareGuestPresenceUsername,
} from "./reuse/meeting-access.js";
import {
    listPersistedMeetings,
    selectDistinctParticipantMeetings,
} from "./reuse/persisted-meetings.js";
import { registerPersistedMeetingRoutes } from "./routes/persisted-meeting/index.js";
import { createGetMeetingChatCapability } from "./meeting-chat-capability.js";
import { registerJitsiConfigurationApi } from "./reuse/configuration-api.js";
import { deleteMeetingResources } from "./reuse/meeting-resource-cleanup.js";

const LIVELINESS_TIMEOUT_MS = 5000;
const JITSI_PIP_MINIMUM_SIZE = Object.freeze({ width: 400, height: 225 });

function sendJson(res, status, payload) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(payload));
}

function sendError(res, status, code, message) {
    sendJson(res, status, {
        error: {
            code,
            message,
        },
    });
}

function buildMeetingChatTitle(meetingName) {
    return String(meetingName ?? "").trim();
}

function buildMeetingActionUrl(meetingId) {
    const normalizedMeetingId = String(meetingId ?? "").trim();
    if (!normalizedMeetingId) {
        return "/meetings";
    }
    return `/meetings?meetingId=${encodeURIComponent(normalizedMeetingId)}&start=1`;
}

function buildMeetingEmailLink(meetingId) {
    const actionUrl = buildMeetingActionUrl(meetingId);
    const externalHost = resolveExternalBaseUrl();
    return externalHost ? `${externalHost}${actionUrl}` : actionUrl;
}

function appendMeetingLinkToBody(body, meetingId) {
    const meetingLink = buildMeetingEmailLink(meetingId);
    if (!meetingLink) return body;
    return `${body}\n\nMeeting link: ${meetingLink}`;
}

export function registerUi(ctx) {
    ctx.registerCapabilityProvider({
        scriptUrl: "/static/modules/jitsi-meet/tutorials/details-provider.js",
        providesCapabilities: ["jitsi-meet:pageTutorials"],
        access: { minRole: "user" },
    });
    ctx.registerCapabilityProvider({
        scriptUrl: "/static/modules/jitsi-meet/tutorials/provider.js",
        providesCapabilities: ["jitsi-meet:tutorials"],
    });
    const moduleUiRoot = path.join(ctx.moduleRoot, "ui");
    ctx.registerStaticDirectory("", moduleUiRoot);
    ctx.registerNavbarPlugin({
        scriptUrl: "/static/modules/jitsi-meet/navbar.js",
        access: { minRole: "user" },
    });
    ctx.registerCapabilityProvider({
        scriptUrl: "/static/modules/jitsi-meet/voip-provider.js",
        providesCapabilities: ["voip:startCall"],
    });
    ctx.registerCapabilityProvider({
        scriptUrl:
            "/static/modules/jitsi-meet/administration/meetings-gateway.js",
        providesCapabilities: ["jitsi-meet:administration"],
        access: { minRole: "admin" },
    });
    ctx.registerCapabilityProvider({
        scriptUrl: "/static/modules/jitsi-meet/creation/provider.js",
        providesCapabilities: ["meetings:createMeeting"],
        access: { minRole: "user" },
    });
    const meetingsStylesheets = [
        "/static/modules/jitsi-meet/styles/jitsi-meet.css",
    ];
    for (const route of [
        {
            id: "module.jitsi.meet.meetings",
            pattern: "^/meetings$",
            base: "/meetings",
            componentPage: {
                labelKey: "module.jitsi.meet.page.title",
                descriptionKey: "module.jitsi.meet.description",
                modes: ["overlay", "fullscreen", "pip"],
                minSize: JITSI_PIP_MINIMUM_SIZE,
            },
        },
        {
            id: "module.jitsi.meet.meeting",
            pattern: "^/meeting$",
            base: "/meeting",
        },
    ]) {
        ctx.registerSpaRoute({
            ...route,
            scriptUrl: "/static/modules/jitsi-meet/app/index.js",
            stylesheets: meetingsStylesheets,
            access: { minRole: "user" },
        });
    }
    ctx.registerAdminSection({
        id: "module-jitsi-meet-meetings",
        label: "module.jitsi.meet.name",
        scriptUrl: "/static/modules/jitsi-meet/admin-meetings-section.js",
        access: { minRole: "admin" },
        stringsBaseUrl: "/static/modules/jitsi-meet/languages",
    });
}

export function registerApiRoutes(router, ctx) {
    const requireAuth = ctx.getCapability("auth:requireAuth");
    const getGuestClaims = ctx.getCapability("share:getGuestClaims");
    const resolveShareGuestId = (claims) =>
        ctx.getCapability("share:resolveGuestId")?.(claims) ?? "";
    if (typeof requireAuth !== "function") {
        throw new Error("Jitsi Meet requires the auth:requireAuth capability.");
    }
    const databaseExecutor = ctx.getCapability("db:executor");
    const generatePassphrase = ctx.getCapability("reuse:generatePassphrase");
    const requestShareApproval = ctx.getCapability("share:requestApproval");
    if (typeof requestShareApproval !== "function") {
        throw new Error(
            "Jitsi Meet requires the share:requestApproval capability.",
        );
    }
    const profileStore = ctx.getCapability("social:profileStore");
    const profileIdentity = ctx.getCapability("social:profile:identity");
    if (
        typeof profileIdentity?.normalizeHandleKey !== "function" ||
        typeof profileIdentity?.normalizeHandleKeys !== "function" ||
        typeof profileIdentity?.resolveAccountHandle !== "function"
    ) {
        throw new Error(
            "Jitsi Meet requires the social:profile:identity capability.",
        );
    }
    const normalizeHandleKey = (handle) =>
        profileIdentity.normalizeHandleKey(handle);
    const messagesUiResources = resolveMessagesUiResources(ctx);
    const resolveGroupChat = ctx.getCapability(
        "social:messages:resolveGroupChatUrl",
    );
    const groupChatMembership = ctx.getCapability("social:messages:membership");
    if (
        typeof groupChatMembership?.add !== "function" ||
        typeof groupChatMembership?.remove !== "function"
    ) {
        throw new Error(
            "Jitsi Meet requires the Messages room membership capability.",
        );
    }
    const resolveRoomMembership = ctx.getCapability(
        "social:messages:resolveRoomMembership",
    );
    if (typeof resolveRoomMembership !== "function") {
        throw new Error(
            "Jitsi Meet requires the Messages room resolver capability.",
        );
    }
    const listClassroomParticipantHandles =
        ctx.getCapability("study:classroom:listParticipantHandles") ??
        (async () => []);
    const dispatchNotification = ctx.getCapability("notify:dispatch");
    const registerNotificationCategory = ctx.getCapability(
        "notify:registerCategory",
    );
    const accountStore = ctx.getCapability("auth:accountStore");
    const listCalendarsByOwner = ctx.getCapability("calendar:listCalendars");
    const listCalendarEvents = ctx.getCapability("calendar:listEvents");
    const log = ctx.getCapability("logging:log");
    const fetchBoardData = (...args) => {
        const providerFetchBoardData = ctx.getCapability(
            "whiteboard:fetchBoardData",
        );
        if (typeof providerFetchBoardData !== "function") {
            throw new Error("Whiteboard provider verification is unavailable.");
        }
        return providerFetchBoardData(...args);
    };
    const isWhiteboardProviderAvailable = () =>
        typeof ctx.getCapability("whiteboard:fetchBoardData") === "function" &&
        typeof ctx.getCapability("whiteboard:sourceBinding")?.bind ===
            "function" &&
        typeof ctx.getCapability("whiteboard:sourceBinding")?.release ===
            "function";
    const resolveShareGuestMeetingAccess =
        createShareGuestMeetingAccessResolver((capabilityId) =>
            ctx.getCapability(capabilityId),
        );
    const resolveShareUserAccess = ctx.getCapability("share:resolveUserAccess");
    const deleteResourceShares = ctx.getCapability(
        "share:deleteResourceShares",
    );
    const deleteChatroom = ctx.getCapability("social:messages:deleteChatroom");
    if (typeof deleteChatroom !== "function") {
        throw new Error(
            "Jitsi Meet requires the authorized Messages chatroom deletion capability.",
        );
    }
    const chatSourceBinding = ctx.getCapability(
        "social:messages:sourceBinding",
    );
    if (
        typeof chatSourceBinding?.bind !== "function" ||
        typeof chatSourceBinding?.release !== "function"
    )
        throw new Error("Jitsi requires Messages source binding support.");
    const resolveMeetingPayload = (input) =>
        resolveMeetingPayloadOrReject({
            ...input,
            profileIdentity,
            sendError,
            resolveShareUserAccess,
        });
    const canAccessMeetingForRequester = (input) =>
        canAccessMeeting({
            ...input,
            profileIdentity,
            resolveShareUserAccess,
        });
    const resolveRequesterHandle = (profileStoreInput, accountId) =>
        resolveRequesterUsername(profileStoreInput, profileIdentity, accountId);
    const resolveParticipantHandles = (
        profileStoreInput,
        requestedHandles,
        options,
    ) =>
        resolveRequestedParticipants(
            profileStoreInput,
            profileIdentity,
            requestedHandles,
            options,
        );

    const configurationApi = registerJitsiConfigurationApi(router, ctx, {
        enabled: true,
    });
    const store = configurationApi?.store ?? null;
    if (store) {
        registerMeetingWhiteboardDelegationHook(ctx, { store });
    }

    if (typeof registerNotificationCategory === "function") {
        registerNotificationCategory("meetings", "Meetings");
    }

    if (
        !databaseExecutor ||
        !profileStore ||
        typeof generatePassphrase !== "function"
    ) {
        const unavailablePayload = (res) =>
            sendError(
                res,
                503,
                "service_unavailable",
                "Jitsi Meet dependencies are unavailable.",
            );
        router.get(
            "/api/v1/modules/jitsi-meet/admin/meetings",
            async (_request, res) => {
                unavailablePayload(res);
            },
        );
        router.get(
            "/api/v1/modules/jitsi-meet/admin/meetings/upcoming",
            async (_request, res) => {
                unavailablePayload(res);
            },
        );
        router.get(
            "/api/v1/modules/jitsi-meet/participants",
            async (_request, res) => {
                sendJson(res, 200, { data: [] });
            },
        );
        router.get(
            "/api/v1/modules/jitsi-meet/meetings/active",
            async (_request, res) => {
                sendJson(res, 200, { data: [] });
            },
        );
        router.get(
            "/api/v1/modules/jitsi-meet/meetings/persisted",
            async (_request, res) => {
                sendJson(res, 200, { data: [] });
            },
        );
        router.get("/api/v1/modules/jitsi-meet/ping", async (_request, res) => {
            sendJson(res, 200, {
                data: {
                    ready: false,
                    reason: "required_capabilities_missing",
                },
            });
        });
        registerJitsiUiResourcesRoute({
            requireAuth,
            router,
            sendJson,
            log: ctx.log,
            unavailable: true,
        });
        for (const routePath of [
            "/api/v1/modules/jitsi-meet/meetings/create",
            "/api/v1/modules/jitsi-meet/meetings/voip-call",
            "/api/v1/modules/jitsi-meet/meetings/get",
            "/api/v1/modules/jitsi-meet/meetings/preflight",
            "/api/v1/modules/jitsi-meet/meetings/probe",
            "/api/v1/modules/jitsi-meet/meetings/join",
            "/api/v1/modules/jitsi-meet/meetings/participants/add",
            "/api/v1/modules/jitsi-meet/meetings/participants/kicked",
            "/api/v1/modules/jitsi-meet/meetings/reclaim",
            "/api/v1/modules/jitsi-meet/meetings/presence",
            "/api/v1/modules/jitsi-meet/meetings/auth-required",
            "/api/v1/modules/jitsi-meet/meetings/auth-start",
            "/api/v1/modules/jitsi-meet/meetings/auth-complete",
            "/api/v1/modules/jitsi-meet/meetings/state",
        ]) {
            router.post(routePath, async (_request, res) => {
                unavailablePayload(res);
            });
        }
        return;
    }

    const registerKeyringOwner = ctx.getCapability(
        "auth:registerKeyringDataOwner",
    );
    if (typeof registerKeyringOwner === "function") {
        ctx.registerDisposer(
            registerKeyringOwner("module:jitsi-meet", async (accountId) => {
                const participantHandle =
                    await profileIdentity.resolveAccountHandle(accountId);
                await store.resetKeyringDelivery(participantHandle);
                ctx.log?.("info", "Meeting password delivery receipts reset.", {
                    component: "jitsi-meet-module",
                    operation: "reset_keyring_delivery",
                    accountId,
                });
            }),
        );
    }

    ctx.flow.extend(
        "deprovision-user",
        "cleanup-dependencies",
        { id: "jitsi-meet:delete-user-activity" },
        async (stageCtx) => {
            const input = stageCtx.input ?? {};
            const persistResult = stageCtx.stageResults["persist-state"] ?? [];
            if (
                input.action !== "delete" ||
                !input.username ||
                !persistResult[0]?.persisted
            ) {
                return { cleaned: false };
            }
            const accountId = String(input.username).trim();
            const participantHandle =
                await profileIdentity.resolveAccountHandle(accountId);
            let cleanup;
            try {
                cleanup = await store.removeDeletedAccountFromMeetings(
                    participantHandle,
                    {
                        beforeDeleteMeeting: async (meeting) => {
                            const ownerAccountId =
                                normalizeHandleKey(meeting.createdBy) ===
                                normalizeHandleKey(participantHandle)
                                    ? accountId
                                    : (
                                          await profileStore.getProfileByHandle(
                                              meeting.createdBy,
                                          )
                                      )?.accountId;
                            if (!ownerAccountId) {
                                throw new Error(
                                    "Meeting owner is unavailable for resource cleanup.",
                                );
                            }
                            await deleteMeetingResources({
                                meeting,
                                whiteboardId: meeting.whiteboardId,
                                ownerAccountId,
                                resolveWhiteboardDeletion: () =>
                                    ctx.getCapability(
                                        "whiteboard:deleteCanvas",
                                    ),
                                deleteChatroom,
                                deleteResourceShares,
                                log,
                            });
                        },
                    },
                );
            } catch (error) {
                ctx.log?.("error", "Deleted user meeting cleanup failed.", {
                    component: "jitsi-meet-module",
                    operation: "delete_user_meeting_resources",
                    accountId,
                    participantHandle,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
                throw error;
            }
            ctx.log?.("info", "Deleted user meeting activity.", {
                component: "jitsi-meet-module",
                operation: "delete_user_activity",
                accountId,
                participantHandle,
                updatedMeetingIds: cleanup.updatedMeetingIds,
                deletedMeetingIds: cleanup.deletedMeetingIds,
            });
            return { cleaned: true, accountId, ...cleanup };
        },
    );

    ctx.capabilities?.contribute?.(
        "jitsi-meet:getMeetingById",
        store.getMeetingById.bind(store),
    );
    ctx.contributePublicCapability(
        "jitsi-meet:getMeetingChat",
        createGetMeetingChatCapability({
            store,
            profileStore,
            profileIdentity,
            canAccessMeeting: canAccessMeetingForRequester,
            listClassroomParticipantHandles,
            log,
        }),
    );
    const registerExternalRoomAuthorizer = ctx.capabilities?.get?.(
        "social:messages:registerExternalRoomAuthorizer",
    );
    registerExternalRoomAuthorizer?.(
        async ({ claims, roomId, requiredCapability }) => {
            const meeting = await store.getMeetingByChatRoomId(roomId);
            if (!meeting) return { external: false, authorized: false };
            const access = await resolveShareGuestMeetingAccess({
                claims,
                meetingId: meeting.id,
                requiredCapability,
            });
            return {
                external: access.isGuest === true,
                authorized: access.allowed === true,
            };
        },
    );
    registerJitsiUiResourcesRoute({
        requireAuth,
        getGuestClaims,
        resolveShareGuestMeetingAccess,
        sendError,
        router,
        sendJson,
        log,
        messagesUiResources,
    });

    registerMeetingShareRoutes({
        router,
        ctx,
        requireAuth,
        profileStore,
        profileIdentity,
    });

    async function dispatchMeetingNotifications(
        recipientUsernames,
        {
            subject,
            body,
            metadata = {},
            senderName,
            meetingId = null,
            organizerUsername = "",
            excludeUsernames = [],
        },
    ) {
        if (typeof dispatchNotification !== "function") return;
        const notificationMeetingId = meetingId ?? metadata?.meetingId;
        if (notificationMeetingId) {
            const notificationMeeting = await store.getMeetingById(
                notificationMeetingId,
            );
            if (notificationMeeting?.disposable) return;
        }
        const excludedRecipients = new Set(
            [organizerUsername, ...excludeUsernames]
                .map((username) => normalizeHandleKey(username))
                .filter(Boolean),
        );
        const candidateRecipients = [];
        const seenRecipients = new Set();
        for (const candidate of Array.isArray(recipientUsernames)
            ? recipientUsernames
            : []) {
            const normalizedCandidate = normalizeHandleKey(candidate);
            if (
                !normalizedCandidate ||
                excludedRecipients.has(normalizedCandidate) ||
                seenRecipients.has(normalizedCandidate)
            ) {
                continue;
            }
            seenRecipients.add(normalizedCandidate);
            candidateRecipients.push(String(candidate).trim());
        }
        const organizerProfile = organizerUsername
            ? await profileStore
                  .getProfileByHandle(organizerUsername)
                  .catch(() => null)
            : null;
        const normalizedRecipients = [];
        for (const recipientUsername of candidateRecipients) {
            let recipientProfile = await profileStore
                .getProfileByHandle(recipientUsername)
                .catch(() => null);
            if (!recipientProfile?.accountId) {
                recipientProfile = await profileStore
                    .getProfile(recipientUsername)
                    .catch(() => null);
            }
            if (!recipientProfile?.accountId) {
                log?.(
                    "error",
                    "Failed to resolve meeting notification recipient.",
                    {
                        component: "jitsi-meet-module",
                        operation: "resolve_meeting_notification_recipient",
                        recipientUsername,
                    },
                );
                continue;
            }
            if (organizerProfile?.accountId) {
                if (
                    await profileStore.isBlocked(
                        organizerProfile.accountId,
                        recipientProfile.accountId,
                    )
                ) {
                    continue;
                }
            }
            normalizedRecipients.push({
                accountId: recipientProfile.accountId,
                username:
                    normalizeHandleKey(recipientProfile.handle) ||
                    recipientUsername,
            });
        }
        const notificationHasMeetingLink = metadata?.event !== "meeting_ended";
        const bodyWithMeetingLink = notificationHasMeetingLink
            ? appendMeetingLinkToBody(body, notificationMeetingId)
            : body;
        for (const recipient of normalizedRecipients) {
            try {
                await dispatchNotification({
                    category: "meetings",
                    recipientUsername: recipient.accountId,
                    subject,
                    body: bodyWithMeetingLink,
                    senderName,
                    ...(notificationHasMeetingLink
                        ? {
                              actionUrl: buildMeetingActionUrl(
                                  notificationMeetingId,
                              ),
                          }
                        : {}),
                    metadata,
                });
            } catch (error) {
                log?.("error", "Failed to dispatch meeting notification.", {
                    component: "jitsi-meet-module",
                    operation: "dispatch_meeting_notification",
                    recipientUsername: recipient.username,
                    recipientAccountId: recipient.accountId,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
            }
        }
    }

    async function resolveModeratorUsernames(meeting, participantUsernames) {
        const normalizedParticipants = Array.from(
            new Set(
                (Array.isArray(participantUsernames)
                    ? participantUsernames
                    : []
                )
                    .map((username) => normalizeHandleKey(username))
                    .filter(Boolean),
            ),
        );
        const moderatorSet = new Set([
            normalizeHandleKey(meeting?.createdBy ?? ""),
        ]);
        if (
            !accountStore ||
            typeof accountStore.list !== "function" ||
            normalizedParticipants.length === 0
        ) {
            return Array.from(moderatorSet).filter(Boolean);
        }
        const users = await accountStore.list().catch(() => []);
        for (const user of users) {
            const username = normalizeHandleKey(user?.username);
            if (!username || !normalizedParticipants.includes(username)) {
                continue;
            }
            if (isModeratorRole(user?.role) || user?.isFounder === true) {
                moderatorSet.add(username);
            }
        }
        return Array.from(moderatorSet).filter(Boolean);
    }

    const routeContext = {
        router,
        store,
        profileStore,
        profileIdentity,
        requireAuth,
        getGuestClaims,
        readJson,
        sendJson,
        sendError,
        hasMinRole,
        normalizeHttpUrl,
        normalizeHandleKey,
        log,
        resolveRequesterUsername: resolveRequesterHandle,
        resolveRequestedParticipants: resolveParticipantHandles,
        createMeetingPayload,
        resolveMeetingPayload,
        resolveShareGuestMeetingAccess,
        resolveShareGuestPresenceUsername: (claims) =>
            resolveShareGuestPresenceUsername(claims, resolveShareGuestId),
        listClassroomParticipantHandles,
        canAccessMeeting: canAccessMeetingForRequester,
        resolveGroupChat,
        groupChatMembership,
        resolveRoomMembership,
        resolveWhiteboardMembership: () =>
            ctx.getCapability("whiteboard:membership"),
        fetchBoardData,
        resolveWhiteboardDeletion: () =>
            ctx.getCapability("whiteboard:deleteCanvas"),
        buildMeetingChatTitle,
        dispatchMeetingNotifications,
        resolveModeratorUsernames,
        deleteResourceShares,
        deleteChatroom,
        releaseChatSource: (input) => chatSourceBinding.release(input),
        requestParticipantAdditionApproval: async ({
            meetingId,
            meetingName,
            participantUsername,
            requesterAccountId,
            requesterDisplayName,
        }) => {
            try {
                const result = await requestShareApproval({
                    resourceType: "meeting",
                    resourceId: meetingId,
                    requesterAccountId,
                    requesterDisplayName,
                    action: `add ${participantUsername} as a meeting participant`,
                    target: meetingName,
                });
                const approved = result === true || result?.approved === true;
                const declined = result === false || result?.approved === false;
                if (!approved && !declined) {
                    log?.(
                        "error",
                        "Share approval returned an invalid decision; participant addition is rejected.",
                        {
                            component: "jitsi-meet-module",
                            operation:
                                "approve_active_meeting_participant_addition",
                            meetingId,
                        },
                    );
                    return { approved: false, failOpen: false };
                }
                return { approved, failOpen: false };
            } catch (error) {
                log?.(
                    "error",
                    "Share approval failed; participant addition is rejected.",
                    {
                        component: "jitsi-meet-module",
                        operation:
                            "approve_active_meeting_participant_addition",
                        meetingId,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error),
                    },
                );
                return { approved: false, failOpen: false };
            }
        },
        revokeKickedGuestShare: async ({ claims, meetingId }) => {
            const shareId = resolveShareGuestId(claims);
            if (!shareId || !ctx.flow.exists("revoke-share-token")) {
                return false;
            }
            try {
                const result = await ctx.flow.run("revoke-share-token", {
                    claims,
                    shareId,
                    ownerAccountId: claims.sub,
                    resourceType: "meeting",
                    resourceId: meetingId,
                    selfRevocation: true,
                });
                return (
                    result.stageResults["delete-token"]?.[0]?.revoked === true
                );
            } catch (error) {
                log?.("error", "Kicked guest link invalidation failed.", {
                    component: "jitsi-meet-module",
                    operation: "invalidate_kicked_guest_share",
                    meetingId,
                    shareId,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
                return false;
            }
        },
    };

    registerMeetingPingRoute(routeContext);
    registerMeetingParticipantRoutes(routeContext);
    registerMeetingLifecycleRoutes(routeContext);
    registerPersistedMeetingRoutes(routeContext);
    registerMeetingWhiteboardRoutes({
        ...routeContext,
        ctx,
        listClassroomParticipantHandles,
        fetchBoardData,
        isWhiteboardProviderAvailable,
        requestWhiteboardOpenApproval: async ({
            meetingId,
            meetingName,
            requesterAccountId,
            requesterDisplayName,
        }) => {
            try {
                const result = await requestShareApproval({
                    resourceType: "meeting",
                    resourceId: meetingId,
                    requesterAccountId,
                    requesterDisplayName,
                    action: "open the meeting Whiteboard",
                    target: meetingName,
                });
                return {
                    approved: result === true || result?.approved === true,
                };
            } catch (error) {
                log?.("error", "Whiteboard consensus request failed.", {
                    component: "jitsi-meet-module",
                    operation: "request_whiteboard_open_approval",
                    meetingId,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
                return { approved: false };
            }
        },
    });

    registerMeetingRoutes({
        router,
        store,
        profileStore,
        profileIdentity,
        listCalendarsByOwner,
        listCalendarEvents,
        listPersistedMeetings: () =>
            listPersistedMeetings({
                db: databaseExecutor,
                getMeetingById: (id) => store.getMeetingById(id),
                listParticipants: (id) => store.listParticipants(id),
                listOriginalParticipants: (id) =>
                    store.listOriginalParticipants(id),
            }),
        selectDistinctParticipantMeetings: (meetings, activeMeetingIds) =>
            selectDistinctParticipantMeetings(meetings, {
                activeMeetingIds,
                normalizeHandleKeys: (handles) =>
                    profileIdentity.normalizeHandleKeys(handles),
            }),
        listClassroomParticipantHandles,
        resolveMeetingPayloadOrReject: resolveMeetingPayload,
        createMeetingPayload,
        resolveRequesterUsername,
        canAccessMeeting: canAccessMeetingForRequester,
        filterUsernamesForGuestVisibility: (usernames) =>
            filterUsernamesForGuestVisibility(
                profileStore,
                profileIdentity,
                usernames,
            ),
        requireAuth,
        getGuestClaims,
        readJson,
        sendJson,
        sendError,
        log,
        checkHttpLiveness,
        LIVELINESS_TIMEOUT_MS: LIVELINESS_TIMEOUT_MS,
        resolveShareGuestMeetingAccess,
    });

    registerAdminMeetingRoutes({
        router,
        maintenance: registerMeetingMaintenance(ctx, databaseExecutor),
        log,
        readJson,
        sendError,
        requireAuth,
        sendJson,
        profileStore,
    });
}

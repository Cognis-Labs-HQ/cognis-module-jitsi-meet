import { requireMeetingResourceClaims } from "../../reuse/resource-admission.js";
import { commitMeetingCanvasState } from "../../whiteboard/activation.js";
import { bindMeetingCanvasSource } from "../../reuse/whiteboard-source-binding.js";
import { registerFollowWhiteboard } from "../../reuse/follow-whiteboard.js";
import { resolveRequesterUsername } from "../../reuse/requester.js";
import { verifyMeetingWhiteboard } from "../../whiteboard-verification.js";
import { synchronizeMeetingWhiteboardMembers } from "../../reuse/whiteboard-membership.js";

function createMeetingStateSerializer() {
    const pendingUpdates = new Map();
    return async (meetingId, update) => {
        const previous = pendingUpdates.get(meetingId) ?? Promise.resolve();
        const current = previous.catch(() => {}).then(update);
        pendingUpdates.set(meetingId, current);
        try {
            return await current;
        } finally {
            if (pendingUpdates.get(meetingId) === current) {
                pendingUpdates.delete(meetingId);
            }
        }
    };
}

async function resolveAuthorizedMeeting({
    req,
    res,
    readJson,
    store,
    profileStore,
    profileIdentity,
    requireAuth,
    getGuestClaims,
    sendError,
    canAccessMeeting,
    resolveShareGuestMeetingAccess,
    resolveShareGuestPresenceUsername,
    listClassroomParticipantHandles,
}) {
    const claims =
        (await getGuestClaims?.(req)) ?? requireAuth(req, res, "user");
    if (!claims) return null;
    const body = await readJson(req);
    const meetingId = String(body.meetingId ?? "").trim();
    if (!meetingId) {
        sendError(res, 400, "bad_request", "meetingId is required.");
        return null;
    }
    await store.ensureSchema();
    const meeting = await store.getMeetingById(meetingId);
    if (!meeting) {
        sendError(res, 404, "not_found", "Meeting not found.");
        return null;
    }
    const shareGuestAccess = await resolveShareGuestMeetingAccess({
        claims,
        meetingId: meeting.id,
        requiredCapability: "meeting:join",
    });
    if (shareGuestAccess.isGuest && !shareGuestAccess.allowed) {
        sendError(res, 403, "forbidden", "Meeting access denied.");
        return null;
    }
    const requesterUsername = shareGuestAccess.isGuest
        ? resolveShareGuestPresenceUsername(claims)
        : await resolveRequesterUsername(
              profileStore,
              profileIdentity,
              claims.sub,
          ).catch((error) => {
              sendError(res, 409, "profile_required", error.message);
              return null;
          });
    if (!requesterUsername) return null;
    const authorized =
        shareGuestAccess.isGuest ||
        (await canAccessMeeting({
            store,
            meeting,
            username: requesterUsername,
            listClassroomParticipantHandles,
            profileStore,
            requesterAccountId: claims.sub,
        }));
    if (!authorized) {
        sendError(res, 403, "forbidden", "Meeting access denied.");
        return null;
    }
    return {
        body,
        meeting,
        requesterAccountId: claims.sub,
        requesterUsername,
        shareGuest: shareGuestAccess.isGuest,
    };
}

export function registerMeetingWhiteboardRoutes({
    router,
    ctx,
    store,
    profileStore,
    profileIdentity,
    requireAuth,
    getGuestClaims,
    readJson,
    sendJson,
    sendError,
    canAccessMeeting,
    resolveShareGuestMeetingAccess,
    resolveShareGuestPresenceUsername,
    listClassroomParticipantHandles,
    fetchBoardData,
    isWhiteboardProviderAvailable,
    requestWhiteboardOpenApproval,
    resolveWhiteboardMembership,
}) {
    const serializeMeetingStateUpdate = createMeetingStateSerializer();
    const followWhiteboard = registerFollowWhiteboard(ctx, {
        store,
        profileStore,
        resolveWhiteboardMembership,
        fetchBoardData,
    });
    router.get(
        "/api/v1/modules/jitsi-meet/whiteboard/availability",
        async (req, res) => {
            const claims = await requireMeetingResourceClaims(req, res, {
                requireAuth,
                getGuestClaims,
                resolveShareGuestMeetingAccess,
                sendError,
            });
            if (!claims) return;
            const providerAssurance = await ctx
                .getModuleAssurance?.("nextcloud-whiteboard")
                .catch((error) => {
                    ctx.log?.(
                        "error",
                        "jitsi_whiteboard_module_assurance_lookup_failed",
                        {
                            component: "jitsi-meet-module",
                            operation: "resolve_whiteboard_module_assurance",
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        },
                    );
                    return null;
                });
            res.setHeader?.("cache-control", "no-store");
            sendJson(res, 200, {
                data: {
                    available: isWhiteboardProviderAvailable?.() === true,
                    requiredCapability: "whiteboard:fetchBoardData",
                    testedProvider: "nextcloud-whiteboard@2.3.151",
                    provider: providerAssurance
                        ? {
                              version: providerAssurance.version ?? null,
                              integrity: providerAssurance.integrity,
                              privileged: providerAssurance.requested === true,
                              trustedSource:
                                  providerAssurance.trustedSource === true,
                          }
                        : null,
                },
            });
        },
    );

    router.post(
        "/api/v1/modules/jitsi-meet/screen-sharing",
        async (req, res) => {
            const resolved = await resolveAuthorizedMeeting({
                req,
                res,
                readJson,
                store,
                profileStore,
                profileIdentity,
                requireAuth,
                getGuestClaims,
                sendError,
                canAccessMeeting,
                resolveShareGuestMeetingAccess,
                resolveShareGuestPresenceUsername,
                listClassroomParticipantHandles,
            });
            if (!resolved) return;
            const { body } = resolved;
            if (typeof body.active !== "boolean") {
                sendError(res, 400, "bad_request", "active must be a boolean.");
                return;
            }
            const updates = {
                screenSharingActive: body.active,
                ...(body.active
                    ? {
                          whiteboardActive: false,
                          whiteboardOpenVotes: [],
                      }
                    : {}),
            };
            await store.updateMeetingState(resolved.meeting.id, updates);
            ctx.log?.("info", "Meeting screen-sharing state changed.", {
                component: "jitsi-meet-module",
                operation: "update_meeting_screen_sharing_state",
                meetingId: resolved.meeting.id,
                active: body.active,
                requestedBy: resolved.requesterUsername,
            });
            sendJson(res, 200, { data: updates });
        },
    );

    router.post(
        "/api/v1/modules/jitsi-meet/whiteboard/state",
        async (req, res) => {
            const resolved = await resolveAuthorizedMeeting({
                req,
                res,
                readJson,
                store,
                profileStore,
                profileIdentity,
                requireAuth,
                getGuestClaims,
                sendError,
                canAccessMeeting,
                resolveShareGuestMeetingAccess,
                resolveShareGuestPresenceUsername,
                listClassroomParticipantHandles,
            });
            if (!resolved) return;
            const { body } = resolved;
            if (typeof body.active !== "boolean") {
                sendError(res, 400, "bad_request", "active must be a boolean.");
                return;
            }
            if (
                body.followExisting !== undefined &&
                (typeof body.followExisting !== "boolean" ||
                    (body.followExisting && body.active !== true))
            ) {
                sendError(
                    res,
                    400,
                    "bad_request",
                    "followExisting requires an active Whiteboard.",
                );
                return;
            }
            const active = body.active;
            const whiteboardId = String(body.whiteboardId ?? "").trim();
            const whiteboardDisposable = body.disposable;
            if (active && !whiteboardId) {
                sendError(
                    res,
                    400,
                    "bad_request",
                    "whiteboardId is required when activating a whiteboard.",
                );
                return;
            }
            if (active && typeof whiteboardDisposable !== "boolean") {
                sendError(
                    res,
                    400,
                    "bad_request",
                    "disposable is required when activating a whiteboard.",
                );
                return;
            }
            if (body.followExisting === true) {
                try {
                    const data = await followWhiteboard({
                        ...resolved,
                        whiteboardId,
                        disposable: whiteboardDisposable,
                    });
                    sendJson(res, 200, { data });
                } catch (error) {
                    const stateChanged =
                        error.code === "whiteboard_state_changed";
                    const sourceConflict = error.code === "source_conflict";
                    ctx.log?.(
                        stateChanged ? "info" : "error",
                        "Meeting Whiteboard access could not be confirmed.",
                        {
                            operation: "follow_meeting_whiteboard",
                            meetingId: resolved.meeting.id,
                            whiteboardId,
                            errorName: error.name,
                        },
                    );
                    sendError(
                        res,
                        stateChanged || sourceConflict ? 409 : 503,
                        stateChanged || sourceConflict
                            ? error.code
                            : "whiteboard_membership_unavailable",
                        stateChanged
                            ? "The meeting Whiteboard is no longer open."
                            : "Whiteboard access could not be updated.",
                    );
                }
                return;
            }
            let currentState = await store.getMeetingState(resolved.meeting.id);
            if (active && currentState.screenSharingActive) {
                sendError(
                    res,
                    409,
                    "screen_sharing_active",
                    "Whiteboard cannot open while screen sharing is active.",
                );
                return;
            }
            if (
                resolved.shareGuest &&
                (!currentState.whiteboardId ||
                    whiteboardId !== currentState.whiteboardId ||
                    whiteboardDisposable !== currentState.whiteboardDisposable)
            ) {
                sendError(
                    res,
                    403,
                    "forbidden",
                    "Share guests may only update the mapped whiteboard.",
                );
                return;
            }
            const replacesMapping =
                active &&
                (currentState.whiteboardId !== whiteboardId ||
                    currentState.whiteboardDisposable !== whiteboardDisposable);
            const restoresMissingCanvas =
                active &&
                replacesMapping &&
                currentState.whiteboardActive === true &&
                currentState.whiteboardId &&
                !(await fetchBoardData(currentState.whiteboardId));
            if (!resolved.shareGuest && replacesMapping) {
                let verified = false;
                try {
                    verified = await verifyMeetingWhiteboard({
                        fetchBoardData,
                        meeting: resolved.meeting,
                        whiteboardId,
                        expectedCreatorAccountId: resolved.requesterAccountId,
                        expectedResourceReference: restoresMissingCanvas
                            ? {
                                  resourceType: "meeting",
                                  resourceId: resolved.meeting.id,
                              }
                            : null,
                    });
                } catch (error) {
                    ctx.log?.(
                        "error",
                        "jitsi_whiteboard_mapping_verification_failed",
                        {
                            component: "jitsi-meet-module",
                            operation: "verify_meeting_whiteboard_mapping",
                            meetingId: resolved.meeting.id,
                            whiteboardId,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        },
                    );
                    sendError(
                        res,
                        503,
                        "service_unavailable",
                        "Whiteboard verification is unavailable.",
                    );
                    return;
                }
                if (!verified) {
                    sendError(
                        res,
                        403,
                        "forbidden",
                        "Whiteboard does not belong to this meeting.",
                    );
                    return;
                }
            }
            const meetingParticipantUsernames = new Set(
                await store.listParticipants(resolved.meeting.id),
            );
            for (const entry of store.filterCurrentPresenceEntries(
                await store.listPresence(resolved.meeting.id),
            )) {
                meetingParticipantUsernames.add(entry.username);
            }
            meetingParticipantUsernames.add(resolved.meeting.createdBy);
            const consensusBypassed =
                restoresMissingCanvas ||
                resolved.meeting.disposable === true ||
                meetingParticipantUsernames.size <= 2;
            let consensusApproved = null;
            let approvalRequested = false;
            if (
                active &&
                !consensusBypassed &&
                !resolved.shareGuest &&
                resolved.requesterUsername !== resolved.meeting.createdBy
            ) {
                const activeUsernames = new Set(
                    store
                        .filterCurrentPresenceEntries(
                            await store.listPresence(resolved.meeting.id),
                        )
                        .map((entry) => entry.username),
                );
                activeUsernames.add(resolved.requesterUsername);
                if (activeUsernames.size > 1) {
                    approvalRequested = true;
                    const approval = await requestWhiteboardOpenApproval?.({
                        meetingId: resolved.meeting.id,
                        meetingName: resolved.meeting.meetingName,
                        requesterAccountId: resolved.requesterAccountId,
                        requesterDisplayName: resolved.requesterUsername,
                    });
                    consensusApproved = approval?.approved === true;
                }
            }
            if (approvalRequested && !consensusApproved) {
                sendError(
                    res,
                    409,
                    "whiteboard_open_declined",
                    "Current meeting participants declined the Whiteboard request.",
                );
                return;
            }
            let result;
            try {
                result = await serializeMeetingStateUpdate(
                    resolved.meeting.id,
                    async () => {
                        currentState = await store.getMeetingState(
                            resolved.meeting.id,
                        );
                        if (active && currentState.screenSharingActive) {
                            return { screenSharingActive: true };
                        }
                        let whiteboardOpen = false;
                        let whiteboardOpenVotes = [];
                        let votesRequired = 0;
                        const mappedParticipantCanvas =
                            active &&
                            currentState.whiteboardId === whiteboardId &&
                            currentState.whiteboardDisposable === false &&
                            (currentState.whiteboardOpenVotes ?? []).length ===
                                0 &&
                            (
                                await store.listParticipants(
                                    resolved.meeting.id,
                                )
                            ).some(
                                (username) =>
                                    username !== resolved.meeting.createdBy,
                            );
                        if (
                            active &&
                            resolved.requesterUsername ===
                                resolved.meeting.createdBy
                        ) {
                            whiteboardOpen = true;
                        } else if (active && consensusBypassed) {
                            whiteboardOpen = true;
                        } else if (mappedParticipantCanvas) {
                            whiteboardOpen = true;
                        } else if (active && consensusApproved === true) {
                            whiteboardOpen = true;
                        } else if (active) {
                            const currentParticipants = Array.from(
                                new Set(
                                    store
                                        .filterCurrentPresenceEntries(
                                            await store.listPresence(
                                                resolved.meeting.id,
                                            ),
                                        )
                                        .map((entry) => entry.username)
                                        .filter(
                                            (username) =>
                                                username !==
                                                resolved.meeting.createdBy,
                                        ),
                                ),
                            );
                            const eligibleVoters = new Set(currentParticipants);
                            eligibleVoters.add(resolved.requesterUsername);
                            whiteboardOpenVotes = Array.from(
                                new Set([
                                    ...(currentState.whiteboardOpenVotes ?? []),
                                    resolved.requesterUsername,
                                ]),
                            ).filter((username) =>
                                eligibleVoters.has(username),
                            );
                            votesRequired =
                                Math.floor(eligibleVoters.size / 2) + 1;
                            whiteboardOpen =
                                whiteboardOpenVotes.length >= votesRequired;
                        }
                        await commitMeetingCanvasState({
                            store,
                            meetingId: resolved.meeting.id,
                            previousState: currentState,
                            nextState: {
                                ...(whiteboardId ? { whiteboardId } : {}),
                                ...(whiteboardId &&
                                typeof whiteboardDisposable === "boolean"
                                    ? { whiteboardDisposable }
                                    : {}),
                                whiteboardActive: active && whiteboardOpen,
                                whiteboardOpenVotes:
                                    active && !whiteboardOpen
                                        ? whiteboardOpenVotes
                                        : [],
                            },
                            bindCanvas: () =>
                                bindMeetingCanvasSource(
                                    ctx,
                                    fetchBoardData,
                                    resolved.meeting.id,
                                    whiteboardId,
                                ),
                            synchronizeMembers:
                                whiteboardDisposable === false
                                    ? async () => {
                                          const presentUsernames = store
                                              .filterCurrentPresenceEntries(
                                                  await store.listPresence(
                                                      resolved.meeting.id,
                                                  ),
                                              )
                                              .map((entry) => entry.username);
                                          await synchronizeMeetingWhiteboardMembers(
                                              {
                                                  state: {
                                                      whiteboardId,
                                                      whiteboardDisposable: false,
                                                  },
                                                  usernames: [
                                                      ...(await store.listParticipants(
                                                          resolved.meeting.id,
                                                      )),
                                                      ...presentUsernames,
                                                  ],
                                                  profileStore,
                                                  resolveWhiteboardMembership,
                                                  fetchBoardData,
                                              },
                                          );
                                      }
                                    : undefined,
                            log: ctx.log,
                        });
                        return {
                            screenSharingActive: false,
                            whiteboardOpen,
                            whiteboardOpenVotes,
                            votesRequired,
                        };
                    },
                );
            } catch (error) {
                ctx.log?.("error", "jitsi_meeting_canvas_activation_failed", {
                    operation: "activate_meeting_canvas",
                    meetingId: resolved.meeting.id,
                    whiteboardId,
                    stage: error?.whiteboardStage,
                    errorName: error?.name,
                });
                sendError(
                    res,
                    error?.status === 409 ? 409 : 503,
                    error?.code === "source_conflict"
                        ? "source_conflict"
                        : error?.whiteboardStage === "membership"
                          ? "whiteboard_membership_unavailable"
                          : "source_binding_unavailable",
                    "Whiteboard activation could not be completed.",
                );
                return;
            }
            if (result.screenSharingActive) {
                sendError(
                    res,
                    409,
                    "screen_sharing_active",
                    "Whiteboard cannot open while screen sharing is active.",
                );
                return;
            }
            const { whiteboardOpen, whiteboardOpenVotes, votesRequired } =
                result;
            ctx.log?.("info", "Meeting whiteboard state changed.", {
                component: "jitsi-meet-module",
                operation: "update_meeting_whiteboard_state",
                meetingId: resolved.meeting.id,
                whiteboardId: whiteboardId || undefined,
                active: active && whiteboardOpen,
                requesterUsername: resolved.requesterUsername,
            });
            sendJson(res, 200, {
                data: {
                    whiteboardId: whiteboardId || null,
                    whiteboardDisposable:
                        typeof whiteboardDisposable === "boolean"
                            ? whiteboardDisposable
                            : currentState.whiteboardDisposable,
                    whiteboardOpen: active && whiteboardOpen,
                    pendingConsensus: active && !whiteboardOpen,
                    ...(active && !whiteboardOpen ? { approvalRequested } : {}),
                    voteCount: whiteboardOpenVotes.length,
                    votesRequired,
                },
            });
        },
    );
}

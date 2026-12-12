import { resolveRequesterUsername } from "./requester.js";

/**
 * Derives the synthetic presence username used to track a share guest's
 * attendance in `jitsi_meeting_presence`. Share guests have no account, so
 * without a stable identifier they never appear in `activeParticipants`,
 * which makes the meeting host's "alone in meeting" check fire even while a
 * guest is actively present. Prefixing with "guest:" keeps this identifier
 * out of any real username namespace.
 *
 * @param {{ sub?: string, purpose?: string } | undefined} claims
 * @param {(claims: object) => string} resolveShareGuestId Share-owned identity resolver.
 * @returns {string} The `guest:<id>` presence username, or `""` when the
 *   claims do not resolve to a share guest.
 */
export function resolveShareGuestPresenceUsername(claims, resolveShareGuestId) {
    const shareGuestId = resolveShareGuestId(claims);
    return shareGuestId ? `guest:${shareGuestId}` : "";
}

export async function resolveRequestedParticipants(
    profileStore,
    profileIdentity,
    requestedHandles,
    { includeHidden = false } = {},
) {
    const normalizeHandleKey =
        profileIdentity.normalizeHandleKey.bind(profileIdentity);
    const usernames = [];
    for (const candidate of Array.isArray(requestedHandles)
        ? requestedHandles
        : []) {
        const normalizedHandle = normalizeHandleKey(candidate);
        if (!normalizedHandle) continue;
        const profile = await profileStore.getProfileByHandle(normalizedHandle);
        if (!profile?.handle) continue;
        if (!includeHidden && profile.visibility === "hidden") continue;
        usernames.push(normalizeHandleKey(profile.handle));
    }
    return usernames;
}

/**
 * Filters a list of usernames down to only those whose profile visibility
 * preference permits anonymous/guest viewers. Share guests have no account
 * and can never be a "friend", so only `community`-visibility profiles are
 * shown to them; `hidden`, `private`, and `friends` profiles are omitted.
 *
 * @param {{ getProfileByHandle: (handle: string) => Promise<{ visibility?: string } | null> }} profileStore
 * @param {string[]} usernames
 * @returns {Promise<string[]>}
 */
export async function filterUsernamesForGuestVisibility(
    profileStore,
    profileIdentity,
    usernames,
) {
    const normalizeHandleKey =
        profileIdentity.normalizeHandleKey.bind(profileIdentity);
    const visibleUsernames = [];
    for (const candidate of Array.isArray(usernames) ? usernames : []) {
        const normalizedHandle = normalizeHandleKey(candidate);
        if (!normalizedHandle) continue;
        const profile = await profileStore
            .getProfileByHandle(normalizedHandle)
            .catch(() => null);
        if (profile?.visibility === "community") {
            visibleUsernames.push(normalizedHandle);
        }
    }
    return visibleUsernames;
}

export async function canAccessMeeting({
    profileIdentity,
    store,
    meeting,
    username,
    listClassroomParticipantHandles,
    profileStore = null,
    requesterAccountId = "",
    resolveShareUserAccess = null,
}) {
    const normalizeHandleKey =
        profileIdentity.normalizeHandleKey.bind(profileIdentity);
    const directParticipants = await store.listParticipants(meeting.id);
    const normalizedRequesterAccountId = normalizeHandleKey(requesterAccountId);
    let requesterMatchesParticipantAccount = directParticipants.includes(
        normalizedRequesterAccountId,
    );
    if (profileStore && requesterAccountId) {
        const possibleBlockingUsers = Array.from(
            new Set([meeting.createdBy, ...directParticipants]),
        ).filter(Boolean);
        for (const handle of possibleBlockingUsers) {
            const profile = await profileStore
                .getProfileByHandle(handle)
                .catch(() => null);
            if (
                profile?.accountId &&
                profile.accountId !== requesterAccountId &&
                (await profileStore.isBlocked(
                    profile.accountId,
                    requesterAccountId,
                ))
            ) {
                return false;
            }
            if (
                directParticipants.includes(handle) &&
                profile?.accountId === requesterAccountId
            ) {
                requesterMatchesParticipantAccount = true;
            }
        }
    }
    if (
        directParticipants.includes(username) ||
        requesterMatchesParticipantAccount
    ) {
        return true;
    }
    if (typeof resolveShareUserAccess === "function" && requesterAccountId) {
        const shareAccess = await resolveShareUserAccess({
            accountId: requesterAccountId,
            resourceType: "meeting",
            resourceId: meeting.id,
            requiredCapability: "meeting:join",
        }).catch(() => null);
        if (shareAccess?.authorized) return true;
    }
    if (!meeting.classroomId) {
        return false;
    }
    const classroomUsernames = await listClassroomParticipantHandles({
        classId: meeting.classroomId,
    });
    return classroomUsernames.includes(username);
}

export async function resolveMeetingPayloadOrReject({
    body,
    profileStore,
    profileIdentity,
    store,
    claims,
    sendError,
    res: res,
    listClassroomParticipantHandles,
    resolveShareUserAccess = null,
}) {
    const requesterUsername = await resolveRequesterUsername(
        profileStore,
        profileIdentity,
        claims.sub,
    ).catch((error) => {
        sendError(res, 409, "profile_required", error.message);
        return null;
    });
    if (!requesterUsername) return null;
    const meetingId = String(body.meetingId ?? "").trim();
    if (!meetingId) {
        sendError(res, 400, "bad_request", "meetingId is required.");
        return null;
    }
    const meeting = await store.getMeetingById(meetingId);
    if (!meeting) {
        sendError(res, 404, "not_found", "Meeting not found.");
        return null;
    }
    const authorized = await canAccessMeeting({
        profileIdentity,
        store,
        meeting,
        username: requesterUsername,
        listClassroomParticipantHandles,
        profileStore,
        requesterAccountId: claims.sub,
        resolveShareUserAccess,
    });
    if (!authorized) {
        sendError(
            res,
            403,
            "forbidden",
            "You are not listed as an allowed meeting participant.",
        );
        return null;
    }
    const participants = await store.listParticipants(meeting.id);
    if (
        typeof resolveShareUserAccess === "function" &&
        !participants.includes(requesterUsername)
    ) {
        const shareAccess = await resolveShareUserAccess({
            accountId: claims.sub,
            resourceType: "meeting",
            resourceId: meeting.id,
            requiredCapability: "meeting:join",
        }).catch(() => null);
        if (shareAccess?.authorized) participants.push(requesterUsername);
    }
    const state = await store.getMeetingState(meeting.id);
    return {
        meeting,
        participants,
        state,
        requesterUsername,
    };
}

export async function createMeetingPayload({
    store,
    meeting,
    state,
    participants,
    requesterUsername,
    chatUrl,
    includeChatRoom = true,
    requiresReclaim,
    meetingPassword = "",
    guest = false,
}) {
    return store.buildMeetingPayload(meeting, participants, state, {
        chatUrl,
        includeChatRoom,
        requiresReclaim,
        meetingPassword,
        canAuthenticate:
            !guest &&
            store.canCurrentUserInitiateAuth(state, requesterUsername) === true,
        waitingForAuthentication:
            state.authRequired &&
            !state.authCompletedAt &&
            (guest ||
                !store.canCurrentUserInitiateAuth(state, requesterUsername)),
    });
}

export function createShareGuestMeetingAccessResolver(resolveCapability) {
    return async ({ claims, meetingId, requiredCapability = "" }) => {
        const resolveGuestAccess = resolveCapability(
            "share:resolveGuestAccess",
        );
        if (typeof resolveGuestAccess !== "function") {
            return {
                isGuest: claims?.purpose === "share",
                allowed: false,
                tokenRecord: null,
            };
        }
        const access = await resolveGuestAccess({
            claims,
            resourceType: "meeting",
            resourceId: meetingId,
            requiredCapability,
        });
        return {
            isGuest: claims?.purpose === "share" || access?.shareGuest === true,
            allowed: access?.authorized === true,
            ...(access?.displayName ? { displayName: access.displayName } : {}),
            tokenRecord: null,
        };
    };
}

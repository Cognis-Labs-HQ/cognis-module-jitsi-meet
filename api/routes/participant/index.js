import { resolveRequesterUsername } from "../../reuse/requester.js";

const SEARCH_RESULT_LIMIT = 50;

export function registerMeetingParticipantRoutes({
    router,
    requireAuth,
    getGuestClaims,
    profileStore,
    profileIdentity,
    store,
    sendJson,
    sendError,
    hasMinRole,
    resolveShareGuestMeetingAccess,
    canAccessMeeting,
    listClassroomParticipantHandles,
    normalizeHandleKey,
}) {
    router.get("/api/v1/modules/jitsi-meet/participants", async (req, res) => {
        const claims =
            (await getGuestClaims?.(req)) ?? requireAuth(req, res, "user");
        if (!claims) return;
        await store.ensureSchema();
        const requestUrl = new URL(req.url, "http://localhost");
        const meetingId = String(
            requestUrl.searchParams.get("meetingId") ?? "",
        ).trim();
        const shareGuestAccess = await resolveShareGuestMeetingAccess({
            claims,
            meetingId,
            requiredCapability: "participants:read",
        });
        if (shareGuestAccess.isGuest) {
            if (!meetingId) {
                sendJson(res, 200, { data: [] });
                return;
            }
            if (!shareGuestAccess.allowed) {
                sendError(
                    res,
                    403,
                    "forbidden",
                    "Share guest access is not allowed for participants.",
                );
                return;
            }
            sendJson(res, 200, { data: [] });
            return;
        }
        const query = (requestUrl.searchParams.get("q") ?? "").trim();
        const fullDirectory = requestUrl.searchParams.get("directory") === "1";
        let authorizedMeetingId = "";
        if (meetingId) {
            const meeting = await store.getMeetingById(meetingId);
            const requesterUsername = await resolveRequesterUsername(
                profileStore,
                profileIdentity,
                claims.sub,
            ).catch(() => "");
            if (
                meeting &&
                requesterUsername &&
                (await canAccessMeeting({
                    store,
                    meeting,
                    username: requesterUsername,
                    listClassroomParticipantHandles,
                    profileStore,
                    requesterAccountId: claims.sub,
                }))
            ) {
                authorizedMeetingId = meeting.id;
            }
        }
        const reservedUsernames = new Set(
            await store.listReservedParticipantUsernames(authorizedMeetingId),
        );
        const includeHidden = hasMinRole(claims.role, "admin");
        // Bounded searches need room for every excluded handle and the requester.
        const candidateLimit = fullDirectory
            ? undefined
            : SEARCH_RESULT_LIMIT + reservedUsernames.size + 1;
        const candidates = await profileStore.searchProfiles(
            query,
            candidateLimit,
            {
                includeHidden,
                requesterAccountId: claims.sub,
                followingAccountId: claims.sub,
            },
        );
        const eligible = candidates.filter(
            (profile) =>
                profile.accountId !== claims.sub &&
                !reservedUsernames.has(normalizeHandleKey(profile.handle)),
        );
        const results = fullDirectory
            ? eligible
            : eligible.slice(0, SEARCH_RESULT_LIMIT);
        sendJson(res, 200, {
            data: results.map((profile) => ({
                handle: profile.handle,
                displayName: profile.displayName ?? profile.handle,
                avatarKey: profile.avatarKey ?? null,
            })),
        });
    });
}

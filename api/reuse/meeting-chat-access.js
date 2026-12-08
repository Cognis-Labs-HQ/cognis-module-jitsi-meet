export function registerMeetingChatAccess({
    ctx,
    store,
    getGuestClaims,
    resolveShareGuestMeetingAccess,
    log,
}) {
    const authorFlow = "social:messages:resolveExternalAuthors";
    if (ctx.flow.exists(authorFlow)) {
        ctx.flow.extend(
            authorFlow,
            "resolve",
            { id: "jitsi-meet:resolveMeetingChatAuthors" },
            async ({ input: { roomId, source, subjects } }) => {
                if (source.sourceType !== "meeting") return null;
                const lookup = ctx.getCapability(
                    "share:getGuestProfileForSubject",
                );
                if (!lookup) return null;
                const meeting = await store.getMeetingById(source.sourceId);
                if (
                    !meeting ||
                    meeting.disposable ||
                    meeting.chatRoomId !== roomId
                )
                    return null;
                return (
                    await Promise.all(
                        subjects.map(async (subject) => {
                            const profile = await lookup(subject);
                            return profile ? { subject, ...profile } : null;
                        }),
                    )
                ).filter(Boolean);
            },
        );
    }
    const flowId = "social:messages:authorizeExternalRoom";
    if (!ctx.flow.exists(flowId)) return;
    ctx.flow.extend(
        flowId,
        "authorize",
        { id: "jitsi-meet:authorizeMeetingChat" },
        async ({ input: { request, roomId, source, operation } }) => {
            if (source.sourceType !== "meeting") return null;
            try {
                const claims = await getGuestClaims?.(request);
                if (!claims) return null;
                const meeting = await store.getMeetingById(source.sourceId);
                if (
                    !meeting ||
                    meeting.disposable ||
                    meeting.chatRoomId !== roomId
                )
                    return null;
                const access = await resolveShareGuestMeetingAccess({
                    claims,
                    meetingId: meeting.id,
                    requiredCapability:
                        operation === "write" ? "chat:write" : "chat:read",
                });
                if (!access.isGuest || !access.allowed) return null;
                return {
                    subject: claims.sub,
                    ...source,
                    ...(access.displayName
                        ? { displayName: access.displayName }
                        : {}),
                };
            } catch (error) {
                log?.("error", "jitsi_meeting_chat_access_failed", {
                    component: "jitsi-meet-module",
                    operation: "authorizeMeetingChat",
                    meetingId: source.sourceId,
                    errorName: error?.name,
                });
                return null;
            }
        },
    );
}

export function registerMeetingChatAccess({
    ctx,
    store,
    getGuestClaims,
    resolveShareGuestMeetingAccess,
    log,
}) {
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
                return { subject: claims.sub, ...source };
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

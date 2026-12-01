export async function restoreMeetingChatMembership({
    meeting,
    userAccountId,
    groupChatMembership,
    log,
}) {
    if (!meeting.chatRoomId) return;
    try {
        await groupChatMembership.add({
            roomId: meeting.chatRoomId,
            actorAccountId: userAccountId,
            userAccountId,
        });
    } catch (error) {
        log?.("error", "jitsi_meeting_chat_membership_restore_failed", {
            component: "jitsi-meet-module",
            operation: "restore_joining_participant_chat",
            meetingId: meeting.id,
            chatRoomId: meeting.chatRoomId,
            userAccountId,
            error: error instanceof Error ? error.message : String(error),
        });
        throw error;
    }
}

export async function rollbackMeetingChatMembership({
    meeting,
    roomId,
    actorAccountId,
    userAccountId,
    username,
    groupChatMembership,
    log,
}) {
    try {
        await groupChatMembership.remove({
            roomId,
            actorAccountId,
            userAccountId,
        });
    } catch (error) {
        log?.("error", "jitsi_meeting_chat_membership_rollback_failed", {
            component: "jitsi-meet-module",
            operation: "rollback_active_meeting_participant_chat",
            meetingId: meeting.id,
            chatRoomId: roomId,
            username,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

import { buildMeetingName } from "../meeting-values.js";
import { readDatabaseTimestampValue } from "./timestamp.js";

/** Collect bounded upcoming meeting summaries with one read per relationship. */
export async function listUpcomingMeetingRows(db, isPresenceCurrent) {
    const meetingsResult = await db.executeCommand({
        option: "SELECT",
        table: "jitsi_meetings",
        orderBy: [{ column: "scheduled_at", direction: "ASC" }],
        limit: 100,
    });
    const meetings = (meetingsResult.rows ?? []).filter(
        (row) => row.meeting_url,
    );
    if (!meetings.length) return [];
    const where = [
        {
            column: "meeting_id",
            operator: "IN",
            value: meetings.map((row) => String(row.id)),
        },
    ];
    const [presence, participants, state] = await Promise.all([
        db.executeCommand({
            option: "SELECT",
            table: "jitsi_meeting_presence",
            columns: ["meeting_id", "active", "last_seen_at"],
            where,
        }),
        db.executeCommand({
            option: "SELECT",
            table: "jitsi_meeting_participants",
            columns: ["meeting_id"],
            where,
        }),
        db.executeCommand({
            option: "SELECT",
            table: "jitsi_meeting_state",
            columns: ["meeting_id", "ended_at"],
            where,
        }),
    ]);
    const referenceTime = Date.now();
    const unavailable = new Set(
        (state.rows ?? [])
            .filter((row) => readDatabaseTimestampValue(row.ended_at))
            .map((row) => String(row.meeting_id)),
    );
    for (const row of presence.rows ?? []) {
        if (
            isPresenceCurrent(
                {
                    active: Number(row.active ?? 0) === 1,
                    lastSeenAt: readDatabaseTimestampValue(row.last_seen_at),
                },
                referenceTime,
            )
        )
            unavailable.add(String(row.meeting_id));
    }
    const participantCounts = new Map();
    for (const row of participants.rows ?? []) {
        const id = String(row.meeting_id);
        participantCounts.set(id, (participantCounts.get(id) ?? 0) + 1);
    }
    return meetings
        .filter((row) => !unavailable.has(String(row.id)))
        .map((row) => {
            const id = String(row.id);
            const createdAt = readDatabaseTimestampValue(row.created_at);
            const participantCount = participantCounts.get(id) ?? 0;
            return {
                id,
                meetingUrl: String(row.meeting_url),
                meetingName: buildMeetingName(row.meeting_name),
                createdBy: String(row.created_by),
                scheduledAt:
                    readDatabaseTimestampValue(row.scheduled_at) ?? createdAt,
                createdAt,
                participantCount,
                invitedParticipantCount: participantCount,
                activeParticipantCount: 0,
            };
        })
        .sort((left, right) =>
            String(left.scheduledAt ?? "").localeCompare(
                String(right.scheduledAt ?? ""),
            ),
        );
}

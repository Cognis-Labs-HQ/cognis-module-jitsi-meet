import test from "node:test";
import assert from "node:assert/strict";
import { JitsiMeetStore } from "../store.js";
import { profileIdentityFake } from "./profile-identity-fake.js";

test("upcoming meetings batch participant, presence and end-state reads", async () => {
    const commands = [];
    const now = new Date().toISOString();
    const meetings = ["planned", "active", "ended", "unconfigured", "empty"];
    const rows = {
        jitsi_meetings: meetings.map((id) => ({
            id,
            meeting_url:
                id === "unconfigured" ? "" : "https://meet.example.test/room",
            meeting_name: id,
            created_by: "owner",
            created_at: now,
        })),
        jitsi_meeting_presence: [
            { meeting_id: "active", active: 1, last_seen_at: now },
            {
                meeting_id: "planned",
                active: 1,
                last_seen_at: "2000-01-01T00:00:00Z",
            },
            { meeting_id: "empty", active: 0, last_seen_at: now },
        ],
        jitsi_meeting_participants: [
            { meeting_id: "planned" },
            { meeting_id: "planned" },
            { meeting_id: "ended" },
        ],
        jitsi_meeting_state: [{ meeting_id: "ended", ended_at: now }],
    };
    const store = new JitsiMeetStore({
        profileIdentity: profileIdentityFake,
        db: {
            async executeCommand(command) {
                commands.push(command);
                return { rows: rows[command.table] };
            },
        },
    });
    assert.deepEqual(
        (await store.listUpcomingMeetings()).map(
            ({ id, invitedParticipantCount, activeParticipantCount }) => [
                id,
                invitedParticipantCount,
                activeParticipantCount,
            ],
        ),
        [
            ["planned", 2, 0],
            ["empty", 0, 0],
        ],
    );
    assert.equal(commands[0].limit, 100);
    assert.equal(commands.length, 4);
    for (const command of commands.slice(1)) {
        assert.equal(command.option, "SELECT");
        assert.deepEqual(command.where, [
            {
                column: "meeting_id",
                operator: "IN",
                value: ["planned", "active", "ended", "empty"],
            },
        ]);
    }
});

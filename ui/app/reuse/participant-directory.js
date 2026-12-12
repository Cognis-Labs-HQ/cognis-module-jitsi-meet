import { importReuseModule } from "../../reuse/resources.js";
import { logUi } from "../../reuse/feedback.js";

const { normalizeUsername } = await importReuseModule("value-normalizers.js");

export async function loadParticipantDirectory(
    apiFetch,
    { meetingId, signal } = {},
) {
    const params = new URLSearchParams({ directory: "1" });
    if (meetingId) params.set("meetingId", meetingId);
    try {
        const response = await apiFetch(
            `/api/v1/modules/jitsi-meet/participants?${params}`,
            { signal },
        );
        if (!response.ok) throw new Error("participant_directory_unavailable");
        const { data } = await response.json();
        if (!Array.isArray(data))
            throw new Error("participant_directory_invalid");
        return data
            .map((entry) => ({
                username: normalizeUsername(
                    entry?.handle ?? entry?.username ?? "",
                ),
                displayName: String(entry?.displayName ?? entry?.handle ?? ""),
                avatarKey:
                    typeof entry?.avatarKey === "string"
                        ? entry.avatarKey
                        : null,
            }))
            .filter((entry) => entry.username)
            .sort((left, right) => left.username.localeCompare(right.username));
    } catch (error) {
        if (signal?.aborted) return null;
        void logUi("error", "jitsi_participant_directory_load_failed", {
            operation: "loadParticipantDirectory",
            errorName: error?.name,
        });
        return null;
    }
}

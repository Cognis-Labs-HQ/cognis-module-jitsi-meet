# Usage

Join and host video meetings from Cognis.

## Prerequisites

A compatible Cognis host must expose the Auth account-deletion outcome contract and the verified Share guest-admission capabilities before an administrator enables Jitsi Meet.

An administrator must configure a reachable Jitsi server and enable Meetings. Allow camera and microphone access when needed. Shared links follow their access and password requirements.

## Examples

1. As an administrator, open Jitsi Meet Settings, enter the HTTP(S) address of your Jitsi instance, run its enablement check and enable the module. Changing an existing instance clears this module's saved meeting data, so review that consequence before saving a replacement.
2. Open Meetings and wait for the connection check to pass. Select people for a retained meeting and check the count before you start. Leave the selection empty for a standalone meeting and invite people by link.
3. Join with the requested browser permissions. Use the meeting's sharing action to invite others; guests must satisfy the link's password and access requirements.
4. If Whiteboard is available, choose it from the active meeting. The organizer can open it directly; other participants may need approval. Screen sharing prevents opening a board. Link guests follow the organizer's board state.
5. Leave when finished. The retained meeting and its conversation can be reopened; disposable meetings are cleaned up when ended.

Administrators can inspect all saved records under Administration → Meetings. Use the troubled-meetings filter to investigate conflicting references. Terminate active meetings before deleting their stored record.

Installed commands support connection and meeting inspection:

```sh
cognisctl modules:jitsi-meet:ping
cognisctl modules:jitsi-meet:meetings
cognisctl modules:jitsi-meet:meetings:upcoming
```

The participants command also takes the selected meeting ID; its complete syntax is in Technical.

## Expected Results

A successful preparation opens the meeting. An empty participant directory still permits a standalone meeting when the connection check succeeds.

## Troubleshooting

For failed preparation, check the Jitsi address, network access and browser permissions. Ask the meeting owner about denied shared links; selecting participants does not repair a failed server check.

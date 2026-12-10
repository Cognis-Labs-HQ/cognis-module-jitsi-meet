# Participant Search

**Feature Branch:** fix-participant-search-empty-state

## Show Search When Available

The participant search button appears only when the Available Participants list contains someone eligible. The empty state still permits standalone meetings. Search availability uses the full eligible directory, so the finder stays available when the preview is exhausted. The preparation tutorial offers search only while the finder is visible.

## Open Shared Meetings

Guests see any required checks before a link-password prompt. Once admitted, the meeting password and chat key are loaded automatically for the authorized room.

## Use the Meeting’s Loaded Profile Resources

The guest profile reuses the avatar namespace loaded for the authorized meeting and issues no second request for meeting UI resources.

## Live Guest Sessions

The provider checks current presence for shared sessions and reports closure when only guests remain. Cognis Share owns the sign-in and registration prompt.

## Show Guest Chat Names

Meeting chat uses the guest name generated for the authorized share session. New messages retain that name after the temporary profile expires.

## Align conference avatars

When a participant has no profile image, the Jitsi embed receives a PNG generated from the Cognis profile renderer’s initials and color. Account avatars use the account handle as the color seed, and guest avatars use their generated display name. Jitsi receives a 384 × 384 pixel PNG for generated avatars. For a guest name such as `Guest #854000`, the initials omit the number marker and read `G8`. The meeting label retains the full name.

## Offer direct chat to account participants

Meeting Chat offers direct conversations with visible participants from the account directory. Share guests can use the room chat without seeing or appearing as direct-chat candidates.

## Localize participant fallback names

Generated conference avatars use localized names when the profile supplies no name.

## Guest avatar initialization

The embed initializes the guest’s avatar from the current Share profile before joining, so other participants receive the image paired with the active display name.

## Commits

- [652f993](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/652f993b0a4028c55ebf7a38710bcf48dfb84dc4)
- [7ecbd10](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/7ecbd1051ae9ce5813f8801b7133ab62f3aed7b0)
- [5ba4d46](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/5ba4d46314d2a51892e6cd89925bb0c999af2c7a)
- [ce3c659](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/ce3c6592a8a805e03e02d80841fa33d3ad407ec6)
- [002f88b](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/002f88bbd0a9fe89b473e5614d6ee5d8687ba9c4)
- [0a2e133](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/0a2e133f5d700389ab19bf00a3bf8f82a37d9f70)
- [1ee3eb0](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/1ee3eb0e680ac40af6b4cee8beeb11921db50002)
- [849bff5](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/849bff5e51a201d5ac984e8f1f6f5091b0866dfd)
- [bf8a8aa](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/bf8a8aad10203c1d0c884ce17f3ea234823dff0c)
- [6db1633](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/6db163364c9ebe3b16b6eb52ff9a250fcb43c981)

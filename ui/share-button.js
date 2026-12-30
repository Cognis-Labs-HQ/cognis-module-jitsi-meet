import { uiCtx } from "./reuse/resources.js";

const mountedShareTriggers = new WeakMap();

export function syncShareButtonAvailability({ root, state }) {
    const mountedTrigger = mountedShareTriggers.get(root);
    if (mountedTrigger?.button) {
        mountedTrigger.button.disabled = !state.jitsiConferenceJoined;
    }
}

/**
 * Wires the Jitsi Meet "share meeting" button.
 *
 * The button is contributed only when the Share popup capability is active.
 */

export async function openMeetingSharePopup({
    state,
    i18n,
    deferAloneParticipantPrompt,
}) {
    if (!state.meeting?.id || !state.jitsiConferenceJoined) return;
    const openSharePopup = uiCtx.capabilities.get("share:openPopup");
    if (typeof openSharePopup !== "function") return;
    deferAloneParticipantPrompt?.();
    try {
        await openSharePopup({
            resourceType: "meeting",
            resourceId: state.meeting.id,
            contentUrl: `/meetings?meetingId=${encodeURIComponent(state.meeting.id)}&start=1`,
            grantedCapabilities: [
                "meeting:join",
                "participants:read",
                "chat:read",
                "chat:write",
            ],
            allowedMethodIds: ["link"],
            supportsReadOnly: false,
            title: i18n.translate("module.jitsi.meet.share.popup.title"),
            labels: {
                empty: i18n.translate("module.jitsi.meet.share.empty"),
                untitled: i18n.translate("module.jitsi.meet.share.untitled"),
                copyLink: i18n.translate("module.jitsi.meet.share.copy.link"),
                revoke: i18n.translate("module.jitsi.meet.share.revoke"),
                shareOptions: i18n.translate(
                    "module.jitsi.meet.share.share.options.label",
                ),
                mail: i18n.translate("ui.reuse.mail"),
                emailRecipients: i18n.translate(
                    "module.jitsi.meet.share.email.recipients",
                ),
                label: i18n.translate("module.jitsi.meet.share.label"),
                labelPlaceholder: i18n.translate(
                    "module.jitsi.meet.share.label.placeholder",
                ),
                expiryLabel: i18n.translate(
                    "module.jitsi.meet.share.expiry.label",
                ),
                password: i18n.translate(
                    "module.jitsi.meet.share.password.optional",
                ),
                passwordPopupTitle: i18n.translate(
                    "module.jitsi.meet.share.password.title",
                ),
                passwordPopupLabel: i18n.translate(
                    "module.jitsi.meet.share.password.instruction",
                ),
                passwordPlaceholder: i18n.translate(
                    "module.jitsi.meet.share.password.placeholder",
                ),
                statusActive: i18n.translate(
                    "module.jitsi.meet.share.status.active",
                ),
                statusExpired: i18n.translate(
                    "module.jitsi.meet.share.status.expired",
                ),
                expiresAtLabel: i18n.translate(
                    "module.jitsi.meet.share.expires.at.label",
                ),
                expiredAtLabel: i18n.translate(
                    "module.jitsi.meet.share.expired.at.label",
                ),
                generateLink: i18n.translate(
                    "module.jitsi.meet.share.generate.link",
                ),
                close: i18n.translate("ui.reuse.close"),
                cancel: i18n.translate("ui.reuse.cancel"),
                confirm: i18n.translate("module.jitsi.meet.share.revoke"),
                deleteConfirmMessage: i18n.translate(
                    "module.jitsi.meet.share.delete.prompt",
                ),
                createFailed: i18n.translate(
                    "module.jitsi.meet.share.create.failed",
                ),
                copySuccess: i18n.translate(
                    "module.jitsi.meet.share.copy.success",
                ),
                copyFailed: i18n.translate(
                    "module.jitsi.meet.share.copy.failed",
                ),
                deleteFailed: i18n.translate(
                    "module.jitsi.meet.share.delete.failed",
                ),
            },
        });
    } finally {
        deferAloneParticipantPrompt?.();
    }
}

export async function bindShareButton({
    root,
    signal,
    state,
    i18n,
    deferAloneParticipantPrompt,
}) {
    const shareButtonSlot = root.querySelector("#jitsi-share-button-slot");
    if (!(shareButtonSlot instanceof HTMLElement)) {
        mountedShareTriggers.get(root)?.destroy();
        mountedShareTriggers.delete(root);
        return;
    }
    const mountedTrigger = mountedShareTriggers.get(root);
    if (mountedTrigger?.slot === shareButtonSlot) {
        if (mountedTrigger.button) {
            mountedTrigger.button.disabled = !state.jitsiConferenceJoined;
        }
        return;
    }
    mountedTrigger?.destroy();
    mountedShareTriggers.delete(root);
    if (signal?.aborted) return;

    const shareUiGateway = uiCtx.capabilities.get("share:uiGateway");
    const { button, destroy } = shareUiGateway.mountTrigger(shareButtonSlot, {
        onActivate: () =>
            openMeetingSharePopup({
                state,
                i18n,
                deferAloneParticipantPrompt,
            }),
        signal,
    });
    if (button) {
        button.disabled = !state.jitsiConferenceJoined;
    }
    const trigger = { button, destroy, slot: shareButtonSlot };
    mountedShareTriggers.set(root, trigger);
    signal?.addEventListener(
        "abort",
        () => {
            if (mountedShareTriggers.get(root) !== trigger) return;
            destroy();
            mountedShareTriggers.delete(root);
        },
        { once: true },
    );
}

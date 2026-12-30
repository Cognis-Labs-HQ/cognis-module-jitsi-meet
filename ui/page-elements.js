import {
    buildChatMarkup,
    buildParticipantsMarkup,
    buildStageMarkup,
} from "./templates/markup.js";

export function createMeetingPageElements(
    i18n,
    inShareView,
    { includeChat = true } = {},
) {
    const elements = [];
    if (!inShareView) {
        elements.push({
            id: "jitsi-participants",
            label: i18n.translate("module.jitsi.meet.participants.heading"),
            pinned: true,
            gridSize: {
                default: [12, 2],
                min: [8, 2],
                max: "full",
            },
            render: () => buildParticipantsMarkup(i18n),
        });
    }
    elements.push({
        id: "jitsi-stage",
        label: i18n.translate("module.jitsi.meet.overlay.title"),
        pinned: true,
        gridSize: {
            default: [includeChat ? 6 : 12, 5],
            min: [includeChat ? 6 : 8, 4],
            ...(includeChat ? {} : { max: "full" }),
        },
        render: () => buildStageMarkup(i18n),
    });
    if (includeChat) {
        elements.push({
            id: "jitsi-chat",
            label: i18n.translate("module.jitsi.meet.chat.heading"),
            pinned: true,
            gridSize: {
                default: [3, 5],
                min: [3, 4],
            },
            render: () => buildChatMarkup(i18n),
        });
    }
    return elements;
}

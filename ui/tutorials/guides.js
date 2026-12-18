import { enableMeetingResizePractice } from "../meeting-window.js";

const meetingPage = ({ pathname }) => /^\/meetings?$/.test(pathname);
const floatingMeeting = "#jitsi-meeting-frame.floating-window:not([hidden])";
const openWhiteboard =
    '#jitsi-whiteboard-button-slot button[aria-pressed="true"]';

export const guides = [
    {
        owner: "module.jitsi-meet.details",
        definitions: [
            {
                id: "meeting",
                page: meetingPage,
                titleKey: "module.jitsi.meet.tutorial.more.meeting.title",
                steps: [
                    {
                        highlightNext: true,
                        id: "in-call-controls",
                        selector: ".jitsi-stage-frame-wrap",
                        titleKey:
                            "module.jitsi.meet.tutorial.more.meeting.in.call.controls.title",
                        bodyKey:
                            "module.jitsi.meet.tutorial.more.meeting.in.call.controls.body",
                    },
                    {
                        highlightNext: true,
                        id: "meeting-chat",
                        when: ({ targetAvailable }) => targetAvailable,
                        selector: ".jitsi-chat-pane",
                        titleKey:
                            "module.jitsi.meet.tutorial.more.meeting.meeting.chat.title",
                        bodyKey:
                            "module.jitsi.meet.tutorial.more.meeting.meeting.chat.body",
                    },
                    {
                        highlightNext: true,
                        id: "sharing-and-whiteboard",
                        selector: ".jitsi-stage-actions",
                        titleKey:
                            "module.jitsi.meet.tutorial.more.meeting.sharing.and.whiteboard.title",
                        bodyKey:
                            "module.jitsi.meet.tutorial.more.meeting.sharing.and.whiteboard.body",
                    },
                ],
                scope: ".jitsi-route-root",
                visibleWhen:
                    "#jitsi-meeting-frame:not([hidden], .floating-window)",
            },
            {
                id: "whiteboard-pip",
                page: meetingPage,
                automatic: false,
                titleKey: "module.jitsi.meet.tutorial.pip.title",
                scope: `.jitsi-route-root:has(${openWhiteboard}):has(.jitsi-whiteboard-component-shell:not([hidden]))`,
                visibleWhen: floatingMeeting,
                steps: [
                    {
                        id: "board",
                        selector: ".jitsi-whiteboard-component-host",
                        highlightNext: true,
                        titleKey: "module.jitsi.meet.tutorial.pip.board.title",
                        bodyKey: "module.jitsi.meet.tutorial.pip.board.body",
                    },
                    {
                        id: "floating-meeting",
                        selector: floatingMeeting,
                        layer: "overlay",
                        // The live frame contains an iframe, which cannot use target-only interaction.
                        interaction: "free",
                        enter: enableMeetingResizePractice,
                        highlightNext: true,
                        titleKey: "module.jitsi.meet.tutorial.pip.window.title",
                        bodyKey: "module.jitsi.meet.tutorial.pip.window.body",
                    },
                    {
                        id: "return-to-meeting",
                        selector: openWhiteboard,
                        when: ({ targetAvailable }) => targetAvailable,
                        highlightNext: true,
                        titleKey: "module.jitsi.meet.tutorial.pip.return.title",
                        bodyKey: "module.jitsi.meet.tutorial.pip.return.body",
                    },
                ],
            },
        ],
    },
    {
        owner: "module.jitsi-meet.administration",
        definitions: [
            {
                id: "administration",
                page: "/administration",
                titleKey:
                    "module.jitsi.meet.tutorial.more.administration.title",
                steps: [
                    {
                        highlightNext: true,
                        id: "meeting-status",
                        selector: ".jitsi-admin-filters",
                        titleKey:
                            "module.jitsi.meet.tutorial.more.administration.meeting.status.title",
                        bodyKey:
                            "module.jitsi.meet.tutorial.more.administration.meeting.status.body",
                    },
                    {
                        highlightNext: true,
                        id: "terminate-or-delete",
                        selector: "button[data-meeting-action]:not(:disabled)",
                        targetMatch: "first",
                        titleKey:
                            "module.jitsi.meet.tutorial.more.administration.terminate.or.delete.title",
                        bodyKey:
                            "module.jitsi.meet.tutorial.more.administration.terminate.or.delete.body",
                    },
                ],
                scope: "#jitsi-admin-meetings-root",
            },
        ],
        minRole: "admin",
    },
];

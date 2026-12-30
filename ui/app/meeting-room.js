import {
    claimMeetingTransition,
    isMeetingSelectionLocked,
} from "./reuse/meeting-transition.js";
import { logUi, showToast } from "../reuse/feedback.js";
import { importReuseModule, uiCtx } from "../reuse/resources.js";
import { clearJitsiAuthenticationSession } from "../reuse/jitsi-storage.js";
import {
    loadJitsiExternalApi,
    resolveJitsiDefaultBackground,
    resolveRoomName,
    resolveThemeMode,
} from "../meeting-embed.js";
import { JITSI_TOOLBAR_BUTTONS, MEETING_SUBJECT } from "../constants.js";

const [{ escapeHtml }, { openPopup }, { resolveUrlHost }] = await Promise.all([
    importReuseModule("escape-html.js"),
    importReuseModule("popup.js"),
    importReuseModule("value-normalizers.js"),
]);

export function createEmbedHandlers({
    root,
    signal,
    state,
    i18n,
    apiFetch,
    callbacks,
    utils,
}) {
    async function openMeetingEmbed() {
        if (!state.meeting?.meetingUrl) return;
        const meetingId = state.meeting.id;
        const transitionToken = state.meetingTransition;
        const isCurrent = () =>
            !signal?.aborted &&
            state.meeting?.id === meetingId &&
            state.meetingTransition === transitionToken;
        const frame = root.querySelector("#jitsi-meeting-frame");
        if (!(frame instanceof HTMLElement)) return;

        callbacks.closeMeetingEmbed();
        await loadJitsiExternalApi(
            state.meeting.instanceUrl || state.meeting.meetingUrl,
        );

        if (!isCurrent()) return;
        const meetingHost = resolveUrlHost(
            state.meeting.instanceUrl || state.meeting.meetingUrl,
        );
        const roomName = resolveRoomName(state.meeting);
        if (!meetingHost || !roomName) {
            showToast(i18n.translate("module.jitsi.meet.overlay.join.failed"), {
                variant: "error",
            });
            return;
        }
        if (typeof window.JitsiMeetExternalAPI !== "function") {
            showToast(i18n.translate("module.jitsi.meet.overlay.join.failed"), {
                variant: "error",
            });
            return;
        }

        const createKeyringScope = uiCtx.capabilities.get(
            "keyring:forComponent",
        );
        const meetingKeyring = state.shareAccessToken
            ? null
            : createKeyringScope?.(i18n.translate("ui.reuse.meetings"));
        const meetingKeyringId = `meeting:${state.meeting.id}:password`;
        const meetingProcess = i18n
            .translate("module.jitsi.meet.keyring.request.process")
            .replace(
                "{{meeting}}",
                state.meeting.meetingName || state.meeting.id,
            );
        const suppliedMeetingPassword = String(
            state.meeting.meetingPassword ?? "",
        ).trim();
        let meetingPassword = state.shareAccessToken
            ? suppliedMeetingPassword
            : String(
                  (await meetingKeyring?.resolve(meetingKeyringId, {
                      fallback: () => suppliedMeetingPassword || null,
                      request: {
                          action: i18n.translate("ui.reuse.join"),
                          process: meetingProcess,
                      },
                      metadata: {
                          label:
                              state.meeting.meetingName ||
                              i18n.translate("ui.reuse.meeting"),
                      },
                  })) || suppliedMeetingPassword,
              ).trim();
        if (!isCurrent()) return;
        if (
            meetingKeyring &&
            suppliedMeetingPassword &&
            meetingPassword &&
            !state.shareAccessToken
        ) {
            const acknowledgeResponse = await apiFetch(
                "/api/v1/modules/jitsi-meet/meetings/password/acknowledge",
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ meetingId: state.meeting.id }),
                },
            );
            if (!isCurrent()) return;
            if (!acknowledgeResponse.ok) {
                showToast(
                    i18n.translate("module.jitsi.meet.overlay.join.failed"),
                    {
                        variant: "error",
                    },
                );
                return;
            }
        }
        let submittedStoredPassword = false;
        const themeMode = resolveThemeMode();
        const defaultBackground = resolveJitsiDefaultBackground(themeMode);
        let jitsiStorage = null;
        try {
            jitsiStorage = window.localStorage;
        } catch (error) {
            void logUi("error", "jitsi_embed_storage_unavailable", {
                component: "module:jitsi-meet",
                operation: "access_jitsi_authentication_session_storage",
                meetingId: state.meeting.id,
                errorName: error?.name,
            });
        }
        const sessionCleanup = clearJitsiAuthenticationSession(
            jitsiStorage,
            state.shareAccessToken ? (state.currentProfile ?? {}) : null,
        );
        if (sessionCleanup.unavailable && jitsiStorage) {
            void logUi("error", "jitsi_embed_storage_unavailable", {
                component: "module:jitsi-meet",
                operation: "read_jitsi_authentication_session_storage",
                meetingId: state.meeting.id,
            });
        } else if (sessionCleanup.malformed) {
            void logUi("error", "jitsi_embed_storage_invalid", {
                component: "module:jitsi-meet",
                operation: "clear_stale_jitsi_authentication_session",
                meetingId: state.meeting.id,
            });
        }

        if (!isCurrent()) return;
        const apiInstance = new window.JitsiMeetExternalAPI(meetingHost, {
            roomName,
            parentNode: frame,
            configOverwrite: {
                ...(state.shareAccessToken
                    ? { useHostPageLocalStorage: true }
                    : {}),
                prejoinConfig: {
                    enabled: false,
                },
                requireDisplayName: false,
                disableDeepLinking: true,
                subject: state.meetingSubject || MEETING_SUBJECT,
                preferredTheme: themeMode,
                toolbarButtons: JITSI_TOOLBAR_BUTTONS,
            },
            interfaceConfigOverwrite: {
                DEFAULT_BACKGROUND: defaultBackground,
            },
            userInfo: {
                displayName: state.currentProfile?.displayName ?? "",
                email: state.currentProfile?.email ?? "",
                avatarUrl: state.currentProfile?.avatarUrl ?? "",
            },
        });
        state.jitsiApi = apiInstance;
        state.jitsiParticipantId = "";
        state.jitsiConferenceJoined = false;
        state.jitsiModerator = false;
        state.jitsiThemeMode = themeMode;
        utils.syncShareButtonAvailability();
        const applyPrivilegedMeetingSettings = () => {
            if (state.jitsiApi !== apiInstance) return;
            if (!callbacks.currentUserIsJitsiModerator(apiInstance)) return;
            callbacks.executeJitsiCommandIfSupported(
                apiInstance,
                "subject",
                state.meetingSubject || MEETING_SUBJECT,
            );
            if (meetingPassword) {
                callbacks.executeJitsiCommandIfSupported(
                    apiInstance,
                    "password",
                    meetingPassword,
                );
            }
        };
        const submitMeetingPassword = () => {
            if (state.jitsiApi !== apiInstance || !meetingPassword) return;
            callbacks.executeJitsiCommandIfSupported(
                apiInstance,
                "password",
                meetingPassword,
            );
            submittedStoredPassword = true;
        };
        const promptForCurrentMeetingPassword = async ({ invalid }) => {
            let passwordInput = null;
            const result = await openPopup({
                title: i18n.translate("module.jitsi.meet.keyring.prompt.title"),
                body: `<label class="stack"><span>${escapeHtml(i18n.translate(invalid ? "module.jitsi.meet.keyring.invalid" : "module.jitsi.meet.keyring.prompt"))}</span><input id="jitsi-keyring-password" type="password" autocomplete="off" required></label>`,
                actions: [
                    {
                        id: "save",
                        label: i18n.translate("ui.reuse.save"),
                        variant: "confirm",
                    },
                    {
                        id: "cancel",
                        label: i18n.translate("ui.reuse.cancel"),
                        variant: "cancel",
                    },
                ],
                onOpen: (overlay) => {
                    passwordInput = overlay.querySelector(
                        "#jitsi-keyring-password",
                    );
                    passwordInput?.focus();
                },
                onAction: (actionId) =>
                    actionId !== "save" || Boolean(passwordInput?.value),
            });
            return result === "save" ? (passwordInput?.value ?? null) : null;
        };
        const applyParticipantProfile = () => {
            if (state.jitsiApi !== apiInstance) return;
            if (state.currentProfile?.displayName) {
                callbacks.executeJitsiCommandIfSupported(
                    apiInstance,
                    "displayName",
                    state.currentProfile.displayName,
                );
            }
            if (state.currentProfile?.email) {
                callbacks.executeJitsiCommandIfSupported(
                    apiInstance,
                    "email",
                    state.currentProfile.email,
                );
            }
            if (state.currentProfile?.avatarUrl) {
                callbacks.executeJitsiCommandIfSupported(
                    apiInstance,
                    "avatarUrl",
                    state.currentProfile.avatarUrl,
                );
            }
        };
        const isLocalParticipantKick = (event) => {
            const kickedParticipant = event?.kicked ?? event?.participant;
            const kickedParticipantId = callbacks.getParticipantId(
                kickedParticipant ?? event,
            );
            if (kickedParticipant?.local === true || event?.local === true) {
                return true;
            }
            if (kickedParticipantId) {
                return kickedParticipantId === state.jitsiParticipantId;
            }
            return [event?.reason, event?.message, event?.name]
                .map((value) => String(value ?? "").toLowerCase())
                .some((value) => value.includes("kick"));
        };
        const handleLocalParticipantKicked = async (event) => {
            if (!isLocalParticipantKick(event)) return;
            const meetingId = state.meeting?.id;
            if (!meetingId || state.kickReportedMeetingId === meetingId) return;
            state.kickReportedMeetingId = meetingId;
            const response = await apiFetch(
                "/api/v1/modules/jitsi-meet/meetings/participants/kicked",
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ meetingId }),
                    accessToken: state.shareAccessToken || undefined,
                    suppressAccessDeniedEvent: true,
                },
            );
            if (!response.ok) {
                state.kickReportedMeetingId = "";
                showToast(
                    i18n.translate(
                        "module.jitsi.meet.overlay.kick.sync.failed",
                    ),
                    {
                        variant: "error",
                    },
                );
                return;
            }
            await callbacks.resetMeetingState({
                overlayMessageKey: "module.jitsi.meet.overlay.kicked",
                toastMessageKey: "module.jitsi.meet.overlay.kicked",
                toastVariant: "warning",
                skipPresenceUpdate: true,
            });
            await callbacks.closeComponentWindow();
        };
        const handleMeetingLeft = async (event) => {
            if (state.jitsiApi !== apiInstance) return;
            if (isLocalParticipantKick(event)) {
                void handleLocalParticipantKicked(event);
                return;
            }
            await callbacks.handleMeetingExit({
                fallbackOverlayMessageKey:
                    "module.jitsi.meet.overlay.meeting.left",
                honorMeetingClosed: false,
            });
            await callbacks.closeComponentWindow();
        };
        const handleMeetingTerminated = async () => {
            if (state.jitsiApi !== apiInstance) return;
            await callbacks.handleMeetingExit({
                fallbackOverlayMessageKey:
                    "module.jitsi.meet.overlay.meeting.closed",
                forceClosedOverlay: true,
                reportTerminated: true,
            });
            await callbacks.closeComponentWindow();
        };
        const handleRequiredParticipantLeft = () => {
            if (
                state.jitsiApi !== apiInstance ||
                !state.jitsiConferenceJoined ||
                !state.allParticipantsRequired
            ) {
                return;
            }
            void handleMeetingTerminated();
        };
        const reportScreenSharingState = async (event) => {
            if (state.jitsiApi !== apiInstance || !state.meeting?.id) return;
            const active = Array.isArray(event?.data) && event.data.length > 0;
            if (Boolean(state.meeting.state?.screenSharingActive) === active)
                return;
            state.meeting.state = {
                ...(state.meeting.state ?? {}),
                screenSharingActive: active,
                ...(active ? { whiteboardOpen: false } : {}),
            };
            callbacks.syncMeetingWhiteboardComponent?.();
            const response = await apiFetch(
                "/api/v1/modules/jitsi-meet/screen-sharing",
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                        meetingId: state.meeting.id,
                        active,
                    }),
                    accessToken: state.shareAccessToken || undefined,
                    suppressAccessDeniedEvent: true,
                },
            );
            if (!response.ok) {
                await logUi("error", "Screen-sharing state sync failed.", {
                    component: "module:jitsi-meet",
                    operation: "sync_meeting_screen_sharing_state",
                    meetingId: state.meeting?.id,
                    active,
                });
            }
        };
        apiInstance.addEventListener("videoConferenceJoined", (event) => {
            if (state.jitsiApi !== apiInstance) return;
            submittedStoredPassword = false;
            state.jitsiParticipantId = callbacks.getParticipantId(event);
            state.jitsiConferenceJoined = true;
            state.jitsiModerator =
                callbacks.currentUserIsJitsiModerator(apiInstance);
            applyParticipantProfile();
            applyPrivilegedMeetingSettings();
            utils.syncShareButtonAvailability();
            void callbacks.keepPresenceAlive(true);
            callbacks.ensureMeetingTracking();
            if (state.promptShareOnJoin) {
                state.promptShareOnJoin = false;
                void callbacks.openMeetingSharePopup?.();
            }
        });
        apiInstance.addEventListener("participantRoleChanged", (event) => {
            const participantId = callbacks.getParticipantId(event);
            if (participantId && participantId !== state.jitsiParticipantId) {
                return;
            }
            state.jitsiModerator =
                callbacks.getParticipantRole(event) === "moderator";
            applyPrivilegedMeetingSettings();
        });
        apiInstance.addEventListener(
            "contentSharingParticipantsChanged",
            (event) => void reportScreenSharingState(event),
        );
        apiInstance.addEventListener("participantKickedOut", (event) => {
            void handleLocalParticipantKicked(event);
        });
        apiInstance.addEventListener("passwordRequired", async () => {
            utils.deferAloneParticipantPrompt();
            if (
                state.shareAccessToken &&
                (submittedStoredPassword || !meetingPassword)
            ) {
                void logUi("error", "jitsi_guest_meeting_password_rejected", {
                    component: "module:jitsi-meet",
                    operation: "submitGuestMeetingPassword",
                    meetingId,
                    credentialSupplied: Boolean(meetingPassword),
                });
                showToast(
                    i18n.translate("module.jitsi.meet.overlay.join.failed"),
                    {
                        variant: "error",
                    },
                );
                return;
            }
            if (submittedStoredPassword) {
                const replacement = await meetingKeyring.resolve(
                    meetingKeyringId,
                    {
                        validate: () => false,
                        prompt: promptForCurrentMeetingPassword,
                        request: {
                            action: i18n.translate(
                                "module.jitsi.meet.keyring.request.action.update",
                            ),
                            process: meetingProcess,
                        },
                        metadata: {
                            label:
                                state.meeting.meetingName ||
                                i18n.translate("ui.reuse.meeting"),
                        },
                    },
                );
                if (!replacement) return;
                meetingPassword = replacement;
                submittedStoredPassword = false;
            }
            submitMeetingPassword();
            applyPrivilegedMeetingSettings();
        });
        apiInstance.addEventListener("notificationTriggered", (event) => {
            if (!callbacks.isMeetingTerminatedNotice(event)) return;
            handleMeetingTerminated();
        });
        apiInstance.addEventListener("errorOccurred", (event) => {
            if (isLocalParticipantKick(event)) {
                void handleLocalParticipantKicked(event);
                return;
            }
            if (!callbacks.isMeetingTerminatedNotice(event)) return;
            handleMeetingTerminated();
        });
        apiInstance.addEventListener("videoConferenceLeft", handleMeetingLeft);
        apiInstance.addEventListener("readyToClose", handleMeetingLeft);
        apiInstance.addEventListener(
            "participantLeft",
            handleRequiredParticipantLeft,
        );
        callbacks.renderParticipants();

        frame.hidden = false;
        utils.updateOverlay({
            message: i18n.translate("module.jitsi.meet.overlay.in.meeting"),
            canStart: false,
            showAuth: false,
            showReclaim: false,
            visible: false,
        });
    }

    async function performJoinMeeting() {
        const meetingId = state.meeting?.id;
        const transitionToken = state.meetingTransition;
        const isCurrent = () =>
            !signal?.aborted &&
            state.meeting?.id === meetingId &&
            state.meetingTransition === transitionToken;
        if (!state.meeting?.id) return;
        const joinResponse = await apiFetch(
            "/api/v1/modules/jitsi-meet/meetings/join",
            {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                },
                body: JSON.stringify({
                    meetingId: state.meeting.id,
                    sessionId: state.sessionId,
                    includeChat: state.includeMeetingChat,
                }),
                accessToken: state.shareAccessToken || undefined,
                suppressAccessDeniedEvent: true,
            },
        );
        if (!isCurrent()) return;
        if (!joinResponse.ok) {
            showToast(i18n.translate("module.jitsi.meet.overlay.join.failed"), {
                variant: "error",
            });
            return;
        }

        const joinPayload = await joinResponse.json();
        if (!isCurrent()) return;
        state.meeting = joinPayload?.data ?? state.meeting;
        utils.deferAloneParticipantPrompt();
        await callbacks.updateCognisChat();

        if (!isCurrent()) return;
        if (state.meeting.requiresReclaim) {
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.reclaim.prompt",
                ),
                showReclaim: true,
                visible: true,
            });
            return { trackingAllowed: false };
        }

        if (state.meeting.waitingForAuthentication) {
            callbacks.ensureMeetingTracking({ pendingAuthentication: true });
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.auth.waiting.other",
                ),
                visible: true,
            });
            return { trackingAllowed: false };
        }

        if (
            state.meeting.state?.authRequired &&
            !state.meeting.state?.authCompletedAt
        ) {
            callbacks.ensureMeetingTracking({ pendingAuthentication: true });
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.auth.required.description",
                ),
                showAuth: Boolean(state.meeting.canAuthenticate),
                visible: true,
            });
            return { trackingAllowed: false };
        }

        await openMeetingEmbed();
        return { trackingAllowed: true };
    }

    async function joinMeeting() {
        if (state.joinMeetingPromise) return state.joinMeetingPromise;
        const transition = state.meetingTransition
            ? null
            : claimMeetingTransition(state, signal);
        const pending = performJoinMeeting().finally(() => {
            if (state.joinMeetingPromise === pending)
                state.joinMeetingPromise = null;
            transition?.release();
        });
        state.joinMeetingPromise = pending;
        return pending;
    }

    async function prepareMeetingStart() {
        if (isMeetingSelectionLocked(state)) return;
        const transition = claimMeetingTransition(state, signal);
        if (!transition) return;
        let finishPageLoading;
        try {
            finishPageLoading = callbacks.beginPageLoading();
            if (!state.preflightPassed) {
                const passed = await callbacks.runPreflightCheck({
                    showErrors: true,
                });
                if (!passed || !transition.isCurrent()) return;
            }

            const selected = utils.selectedUsernames();
            utils.updateOverlay({
                message: i18n.translate("module.jitsi.meet.overlay.creating"),
                loading: true,
                canStart: false,
                visible: true,
            });

            const createResponse = await apiFetch(
                "/api/v1/modules/jitsi-meet/meetings/create",
                {
                    method: "POST",
                    headers: {
                        "content-type": "application/json",
                    },
                    body: JSON.stringify({
                        participants: selected,
                    }),
                },
            );

            if (!transition.isCurrent()) return;
            if (!createResponse.ok) {
                const message =
                    createResponse.status === 409
                        ? i18n.translate(
                              "module.jitsi.meet.overlay.config.required",
                          )
                        : i18n.translate(
                              "module.jitsi.meet.overlay.create.failed",
                          );
                utils.updateOverlay({
                    message,
                    loading: false,
                    canStart: state.preflightPassed,
                    visible: true,
                });
                showToast(message, { variant: "error" });
                return;
            }

            const createPayload = await createResponse
                .json()
                .catch(() => ({ data: null }));
            if (!transition.isCurrent()) return;
            state.meeting = createPayload?.data;
            state.promptShareOnJoin =
                Boolean(state.meeting?.id) &&
                selected.length === 0 &&
                !Array.isArray(state.persistedMeetingSelectionUsernames);
            state.chatMode = "meeting";
            state.privateChatUsername = "";
            await callbacks.updateCognisChat();

            utils.updateOverlay({
                message: i18n.translate("module.jitsi.meet.overlay.joining"),
                loading: false,
                canStart: false,
                visible: true,
            });

            const joinState = await joinMeeting();
            if (joinState?.trackingAllowed) {
                callbacks.ensureMeetingTracking();
            }
            void callbacks.loadActiveMeetings({ resolveRequested: false });
        } finally {
            transition.release();
            finishPageLoading?.();
        }
    }

    return {
        joinMeeting,
        openMeetingEmbed,
        prepareMeetingStart,
    };
}

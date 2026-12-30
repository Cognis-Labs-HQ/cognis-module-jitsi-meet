import { loadParticipantDirectory } from "./reuse/participant-directory.js";
import {
    bindMeetingPolling,
    isMeetingOffline,
    runMeetingPoll,
} from "./reuse/polling-lifecycle.js";
import { logUi, showToast } from "../reuse/feedback.js";
import { importReuseModule } from "../reuse/resources.js";
import {
    HEARTBEAT_INTERVAL_MS,
    MEETING_DESTROYED_TEXT,
    MEETING_TERMINATED_TEXT,
    STATE_REFRESH_INTERVAL_MS,
} from "../constants.js";
import { createParticipantAvatarElement } from "../jitsi-helpers.js";
import { placeMeetingOverlayForActiveWindow } from "../whiteboard-control.js";
import { hydrateProfileAvatars } from "./profile-avatars.js";

export function bindDragCleanup({ signal, cancel }) {
    document.addEventListener("dragend", cancel, { capture: true, signal });
    document.addEventListener("drop", cancel, { capture: true, signal });
    document.addEventListener("mouseup", cancel, { capture: true, signal });
    document.addEventListener("pointerup", cancel, { capture: true, signal });
    window.addEventListener("blur", cancel, { signal });
    document.addEventListener(
        "keydown",
        (event) => {
            if (event.key === "Escape") cancel();
        },
        { signal },
    );
}

const PARTICIPANT_PREVIEW_LIMIT = 50;

const { normalizeUsername } = await importReuseModule("value-normalizers.js");

export function createPreflightHandlers({
    root,
    signal,
    state,
    i18n,
    apiFetch,
    callbacks,
    utils,
}) {
    let participantRefreshSequence = 0;
    let stateRefreshSequence = 0;
    let trackingGeneration = 0;
    let trackingMeetingId = null;

    function stopTracking() {
        trackingGeneration++;
        trackingMeetingId = null;
        if (state.heartbeatTimer !== null) clearInterval(state.heartbeatTimer);
        if (state.stateRefreshTimer !== null)
            clearInterval(state.stateRefreshTimer);
        state.heartbeatTimer = state.stateRefreshTimer = null;
    }

    bindMeetingPolling(signal, stopTracking);

    if (!(state.pendingParticipantUsernames instanceof Set)) {
        state.pendingParticipantUsernames = new Set();
    }

    async function runPreflightCheck({ showErrors = false } = {}) {
        // Existing guest meetings are checked by their target-scoped get/join routes.
        if (state.shareAccessToken) return false;
        if (signal?.aborted || state.preflightStatus === "running") {
            return false;
        }
        utils.setPreflightStatus(
            "running",
            i18n.translate("module.jitsi.meet.overlay.loading"),
        );
        const response = await apiFetch(
            "/api/v1/modules/jitsi-meet/meetings/preflight",
            {
                method: "POST",
            },
        );
        if (signal?.aborted) return false;
        if (!response.ok) {
            state.preflightNeedsConfig = response.status === 409;
            const message =
                response.status === 409
                    ? i18n.translate(
                          "module.jitsi.meet.overlay.config.required",
                      )
                    : i18n.translate("module.jitsi.meet.overlay.probe.failed");
            utils.setPreflightStatus("failed", message);
            renderParticipants();
            if (showErrors) {
                showToast(message, { variant: "error" });
            }
            return false;
        }
        const payload = await response.json().catch(() => ({ data: null }));
        if (signal?.aborted) return false;
        state.preflightNeedsConfig = false;
        const isAlive = payload?.data?.alive === true;
        if (!isAlive) {
            const message = i18n.translate(
                "module.jitsi.meet.overlay.probe.failed",
            );
            utils.setPreflightStatus("failed", message);
            renderParticipants();
            if (showErrors) {
                showToast(message, { variant: "error" });
            }
            return false;
        }
        utils.setPreflightStatus(
            "passed",
            i18n.translate("module.jitsi.meet.overlay.probe.done"),
        );
        renderParticipants();
        return true;
    }

    function renderParticipants({ updateStage = true } = {}) {
        const availablePool = root.querySelector(
            "#jitsi-available-participants",
        );
        const stagedArea = root.querySelector("#jitsi-staged-participants");
        const participantsPane = root.querySelector(".jitsi-participants-pane");
        const findButton = root.querySelector("#jitsi-find-participants-btn");
        if (
            !(availablePool instanceof HTMLElement) ||
            !(stagedArea instanceof HTMLElement) ||
            !(findButton instanceof HTMLButtonElement)
        ) {
            return;
        }

        findButton.hidden = state.availableParticipants.length === 0;
        if (findButton.hidden) {
            const emptyMessage = document.createElement("p");
            emptyMessage.className =
                "jitsi-active-meetings-empty jitsi-participants-empty";
            emptyMessage.textContent = i18n.translate(
                state.participantDirectoryUnavailable
                    ? "ui.reuse.load_failed"
                    : "module.jitsi.meet.participants.available.none",
            );
            availablePool.replaceChildren(findButton, emptyMessage);
        } else {
            availablePool.replaceChildren(
                findButton,
                ...state.availableParticipants
                    .slice(0, PARTICIPANT_PREVIEW_LIMIT)
                    .map((entry) => createParticipantAvatarElement(entry)),
            );
        }
        void hydrateProfileAvatars(availablePool).catch((error) =>
            logUi(
                "error",
                "[jitsi-meet] participant availability hydration failed:",
                error,
            ),
        );

        const stagedEntries = utils.isMeetingActive()
            ? []
            : state.selectedParticipants;
        if (updateStage) {
            stagedArea.replaceChildren(
                ...stagedEntries.map((entry) =>
                    createParticipantAvatarElement(entry),
                ),
            );
            void hydrateProfileAvatars(stagedArea).catch((error) =>
                logUi(
                    "error",
                    "[jitsi-meet] staged participant hydration failed:",
                    error,
                ),
            );
        }

        const participantSelectionLocked =
            utils.isMeetingActive() && !state.meeting?.hasInvitedParticipants;
        if (participantsPane instanceof HTMLElement) {
            participantsPane.classList.toggle(
                "jitsi-participants-disabled",
                participantSelectionLocked,
            );
        }
        findButton.disabled = utils.isMeetingActive();

        const participantCount = state.selectedParticipants.length;
        if (updateStage && !utils.isMeetingActive() && !state.meeting?.id) {
            utils.updateOverlay({
                message: i18n
                    .translate(callbacks.lobbyMessageKey(participantCount))
                    .replace("{{count}}", String(participantCount)),
                canStart: state.preflightPassed && !state.meeting?.id,
            });
        }
        callbacks.renderActiveMeetings();
    }

    async function refreshAvailableParticipants() {
        if (signal?.aborted || state.shareAccessToken) return;
        const requestSequence = ++participantRefreshSequence;
        const meetingId = String(state.meeting?.id ?? "").trim();
        const refreshedParticipants = await loadParticipantDirectory(apiFetch, {
            meetingId,
            signal,
        });
        if (
            signal?.aborted ||
            !refreshedParticipants ||
            requestSequence !== participantRefreshSequence ||
            state.meeting?.id !== (meetingId || undefined)
        )
            return;
        const selectedByUsername = new Map(
            state.selectedParticipants.map((entry) => [entry.username, entry]),
        );
        const participantSignature = (entries) =>
            entries
                .map(
                    ({ username, displayName, avatarKey }) =>
                        `${username}\u0000${displayName}\u0000${avatarKey ?? ""}`,
                )
                .join("\u0001");
        if (
            !state.participantDirectoryUnavailable &&
            participantSignature(refreshedParticipants) ===
                participantSignature(state.allParticipants)
        ) {
            return;
        }
        state.participantDirectoryUnavailable = false;
        state.allParticipants = refreshedParticipants;
        state.selectedParticipants = state.selectedParticipants.map(
            (entry) =>
                state.allParticipants.find(
                    (candidate) => candidate.username === entry.username,
                ) ?? selectedByUsername.get(entry.username),
        );
        const selectedUsernames = new Set(
            state.selectedParticipants.map((entry) => entry.username),
        );
        for (const username of state.pendingParticipantUsernames) {
            selectedUsernames.add(username);
        }
        for (const username of state.meeting?.participants ?? []) {
            selectedUsernames.add(normalizeUsername(username));
        }
        state.availableParticipants = state.allParticipants.filter(
            (entry) => !selectedUsernames.has(entry.username),
        );
        renderParticipants({ updateStage: false });
    }

    function removeParticipant(username) {
        state.selectedParticipants = state.selectedParticipants.filter(
            (entry) => entry.username !== username,
        );
    }

    function addParticipant(entry) {
        if (
            state.selectedParticipants.some(
                (item) => item.username === entry.username,
            )
        ) {
            return;
        }
        state.selectedParticipants.push(entry);
        state.selectedParticipants.sort((left, right) =>
            left.username.localeCompare(right.username),
        );
    }

    function setActiveParticipantDropzoneVisible(visible) {
        if (
            visible &&
            (!utils.isMeetingActive() || !state.meeting?.hasInvitedParticipants)
        ) {
            return;
        }
        const overlay =
            placeMeetingOverlayForActiveWindow(root) ??
            root.querySelector("#jitsi-overlay");
        if (!(overlay instanceof HTMLElement)) return;
        overlay.classList.toggle("jitsi-drop-active", visible);
        if (visible) overlay.hidden = false;
        const message = overlay.querySelector("#jitsi-overlay-message");
        if (visible) {
            overlay.dataset.dropLabel = i18n.translate(
                "module.jitsi.meet.participants.drop.to.invite",
            );
            if (message instanceof HTMLElement) {
                overlay.dataset.dropPreviousMessage = message.textContent ?? "";
                message.textContent = overlay.dataset.dropLabel;
            }
            overlay.setAttribute("aria-label", overlay.dataset.dropLabel);
            return;
        }
        if (
            message instanceof HTMLElement &&
            typeof overlay.dataset.dropPreviousMessage === "string"
        ) {
            message.textContent = overlay.dataset.dropPreviousMessage;
        }
        delete overlay.dataset.dropPreviousMessage;
        delete overlay.dataset.dropLabel;
        overlay.removeAttribute("aria-label");
        if (state.overlayPresentation) {
            utils.updateOverlay(state.overlayPresentation);
        }
    }

    async function applyDrop(username, targetZone) {
        if (!username) return;
        const normalized = normalizeUsername(username);
        if (!normalized) return;

        const fromAvailable = state.availableParticipants.find(
            (entry) => entry.username === normalized,
        );
        const fromSelected = state.selectedParticipants.find(
            (entry) => entry.username === normalized,
        );

        if (targetZone === "stage" && fromAvailable) {
            if (utils.isMeetingActive()) {
                if (!state.meeting?.hasInvitedParticipants) return;
                state.availableParticipants =
                    state.availableParticipants.filter(
                        (entry) => entry.username !== normalized,
                    );
                state.pendingParticipantUsernames.add(normalized);
                addParticipant(fromAvailable);
                renderParticipants();
                let response = null;
                try {
                    response = await apiFetch(
                        "/api/v1/modules/jitsi-meet/meetings/participants/add",
                        {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({
                                meetingId: state.meeting.id,
                                username: normalized,
                            }),
                        },
                    );
                } catch (error) {
                    await logUi("error", "Active meeting invitation failed.", {
                        component: "module:jitsi-meet",
                        operation: "invite_active_meeting_participant",
                        meetingId: state.meeting.id,
                        username: normalized,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error),
                    });
                }
                if (!response?.ok) {
                    const errorPayload = response
                        ? await response.json().catch(() => ({ error: null }))
                        : { error: null };
                    removeParticipant(normalized);
                    state.pendingParticipantUsernames.delete(normalized);
                    if (
                        !state.availableParticipants.some(
                            (entry) => entry.username === normalized,
                        )
                    ) {
                        state.availableParticipants.push(fromAvailable);
                        state.availableParticipants.sort((left, right) =>
                            left.username.localeCompare(right.username),
                        );
                    }
                    renderParticipants();
                    showToast(
                        i18n.translate(
                            errorPayload?.error?.code ===
                                "participant_addition_declined"
                                ? "module.jitsi.meet.participants.invite.rejected"
                                : "module.jitsi.meet.overlay.invite.failed",
                        ),
                        {
                            variant:
                                errorPayload?.error?.code ===
                                "participant_addition_declined"
                                    ? "warning"
                                    : "error",
                        },
                    );
                    return;
                }
                const payload = await response
                    .json()
                    .catch(() => ({ data: null }));
                if (payload?.data) {
                    state.meeting = payload.data;
                    await callbacks.updateCognisChat();
                    await callbacks.syncMeetingWhiteboardComponent?.();
                    if (signal?.aborted || state.meeting?.id !== meetingId)
                        return;
                }
                showToast(
                    i18n
                        .translate(
                            "module.jitsi.meet.participants.invite.success",
                        )
                        .replace(
                            "{{participant}}",
                            fromAvailable.displayName || normalized,
                        ),
                    { variant: "success" },
                );
                return;
            }
            state.availableParticipants = state.availableParticipants.filter(
                (entry) => entry.username !== normalized,
            );
            addParticipant(fromAvailable);
        }

        if (
            !utils.isMeetingActive() &&
            targetZone === "available" &&
            fromSelected
        ) {
            removeParticipant(normalized);
            if (
                !state.availableParticipants.some(
                    (entry) => entry.username === normalized,
                )
            ) {
                state.availableParticipants.push(fromSelected);
            }
            state.availableParticipants.sort((left, right) =>
                left.username.localeCompare(right.username),
            );
        }

        renderParticipants();
    }

    function returnSelectedParticipant(event) {
        if (utils.isMeetingActive() || event.target.closest("a")) return;
        const avatar = event.target.closest(
            "#jitsi-staged-participants [data-username]",
        );
        if (!(avatar instanceof HTMLElement)) return;
        void applyDrop(avatar.dataset.username, "available");
    }

    function bindParticipantReturnClick(signal) {
        const stagedArea = root.querySelector("#jitsi-staged-participants");
        if (!(stagedArea instanceof HTMLElement)) return;
        stagedArea.addEventListener("click", returnSelectedParticipant, {
            signal,
        });
    }

    async function loadMeetingState() {
        const meetingId = state.meeting?.id;
        if (!meetingId || signal?.aborted || isMeetingOffline()) return;
        const requestSequence = ++stateRefreshSequence;
        const response = await apiFetch(
            "/api/v1/modules/jitsi-meet/meetings/state",
            {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                },
                body: JSON.stringify({
                    meetingId,
                    sessionId: state.sessionId,
                    includeChat: state.includeMeetingChat,
                }),
                accessToken: state.shareAccessToken || undefined,
                suppressAccessDeniedEvent: true,
            },
        );
        if (!response.ok) return;
        const payload = await response.json().catch(() => ({ data: null }));
        if (
            signal?.aborted ||
            requestSequence !== stateRefreshSequence ||
            state.meeting?.id !== meetingId
        )
            return;
        const latestState = payload?.data?.state;
        if (!latestState) return;
        if (latestState.endedAt) {
            await callbacks.resetMeetingState({
                overlayMessageKey: "module.jitsi.meet.overlay.meeting.closed",
            });
            return;
        }
        if (payload?.data?.sessionActive === false) {
            await callbacks.resetMeetingState({
                overlayMessageKey:
                    "module.jitsi.meet.overlay.reclaimed.elsewhere",
                toastMessageKey:
                    "module.jitsi.meet.overlay.reclaimed.elsewhere",
                toastVariant: "warning",
            });
            return;
        }
        const previousParticipants = Array.isArray(state.meeting.participants)
            ? state.meeting.participants
            : [];
        const previousActiveParticipants = Array.isArray(
            state.meeting.activeParticipants,
        )
            ? state.meeting.activeParticipants
            : [];
        const previousChatRoomId = state.meeting.chatRoomId;
        state.meeting.state = latestState;
        if (Array.isArray(payload?.data?.activeParticipants)) {
            state.meeting.activeParticipants = payload.data.activeParticipants;
        }
        if (Array.isArray(payload?.data?.participants)) {
            const currentUsername = normalizeUsername(
                state.currentProfile?.handle ?? state.currentProfile?.username,
            );
            const participantUsernames = new Set(
                payload.data.participants
                    .map((participant) => normalizeUsername(participant))
                    .filter(
                        (username) => username && username !== currentUsername,
                    ),
            );
            for (const username of participantUsernames) {
                state.pendingParticipantUsernames.delete(username);
            }
            for (const username of state.pendingParticipantUsernames) {
                participantUsernames.add(username);
            }
            state.selectedParticipants = state.allParticipants.filter((entry) =>
                participantUsernames.has(entry.username),
            );
            state.availableParticipants = state.allParticipants.filter(
                (entry) => !participantUsernames.has(entry.username),
            );
            state.meeting.participants = payload.data.participants;
            const membershipChanged =
                previousParticipants.join("\u0000") !==
                    payload.data.participants.join("\u0000") ||
                previousActiveParticipants.join("\u0000") !==
                    (state.meeting.activeParticipants ?? []).join("\u0000") ||
                previousChatRoomId !== payload.data.chatRoomId;
            if (typeof payload.data.chatRoomId === "string") {
                state.meeting.chatRoomId = payload.data.chatRoomId;
            }
            if (membershipChanged) {
                renderParticipants();
                await callbacks.updateCognisChat();
            }
        }
        await callbacks.syncMeetingWhiteboardComponent?.();
        if (
            state.meeting.waitingForAuthentication &&
            latestState.authCompletedAt
        ) {
            state.meeting.waitingForAuthentication = false;
            const joined = await callbacks.joinMeeting();
            if (joined?.trackingAllowed) ensureMeetingTracking();
            return;
        }
        if (
            !state.jitsiConferenceJoined &&
            latestState.authRequired &&
            !latestState.authCompletedAt
        ) {
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.auth.waiting",
                ),
                showAuth: true,
                visible: true,
            });
            return;
        }
        if (!state.jitsiConferenceJoined && latestState.authCompletedAt) {
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.auth.completed",
                ),
                canStart: false,
                showAuth: false,
                visible: true,
            });
        }
        if (
            callbacks.updateAloneParticipantPrompt(
                payload?.data?.activeParticipants,
            )
        ) {
            return;
        }
    }

    async function keepPresenceAlive(
        active = true,
        { terminated = false } = {},
    ) {
        if (!state.meeting?.id || signal?.aborted || isMeetingOffline())
            return null;
        const response = await apiFetch(
            "/api/v1/modules/jitsi-meet/meetings/presence",
            {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                },
                body: JSON.stringify({
                    meetingId: state.meeting.id,
                    sessionId: state.sessionId,
                    active,
                    terminated,
                }),
                accessToken: state.shareAccessToken || undefined,
                suppressAccessDeniedEvent: true,
            },
        );
        if (!response.ok) return null;
        const payload = await response.json().catch(() => ({ data: null }));
        return payload?.data ?? null;
    }

    function shouldTrackMeetingPresence() {
        if (!state.meeting?.id) return false;
        if (state.jitsiConferenceJoined) return true;
        if (state.meeting.waitingForAuthentication) return false;
        return (
            state.meeting.state?.authCompletedAt ||
            state.meeting.state?.authRequired !== true
        );
    }

    function ensureMeetingTracking({ pendingAuthentication = false } = {}) {
        if (signal?.aborted || isMeetingOffline()) return;
        if (!state.meeting?.id || state.meeting.requiresReclaim) return;
        if (!shouldTrackMeetingPresence() && !pendingAuthentication) return;
        const meetingId = state.meeting.id;
        if (
            trackingMeetingId === meetingId &&
            state.heartbeatTimer !== null &&
            state.stateRefreshTimer !== null
        )
            return;
        stopTracking();
        trackingMeetingId = meetingId;
        const generation = trackingGeneration;
        const isCurrentTracking = () =>
            generation === trackingGeneration &&
            state.meeting?.id === meetingId &&
            !signal?.aborted;
        function pollCurrentMeeting(operation, task) {
            if (!isCurrentTracking()) return;
            void runMeetingPoll(operation, task, () => {
                if (isCurrentTracking()) stopTracking();
            });
        }
        state.heartbeatTimer = setInterval(() => {
            pollCurrentMeeting("pollMeetingPresence", () =>
                keepPresenceAlive(true),
            );
        }, HEARTBEAT_INTERVAL_MS);
        state.stateRefreshTimer = setInterval(() => {
            pollCurrentMeeting("pollMeetingState", loadMeetingState);
        }, STATE_REFRESH_INTERVAL_MS);
    }

    function getParticipantId(candidate) {
        return String(candidate?.id ?? candidate?.participantId ?? "").trim();
    }

    function getParticipantRole(candidate) {
        return String(candidate?.role ?? "")
            .trim()
            .toLowerCase();
    }

    function getLocalParticipantInfo(apiInstance) {
        if (
            !apiInstance ||
            typeof apiInstance.getParticipantsInfo !== "function"
        ) {
            return null;
        }
        const participants = apiInstance.getParticipantsInfo();
        if (!Array.isArray(participants)) return null;
        return (
            participants.find((participant) => participant?.local === true) ??
            participants.find(
                (participant) =>
                    state.jitsiParticipantId &&
                    getParticipantId(participant) === state.jitsiParticipantId,
            ) ??
            null
        );
    }

    function executeJitsiCommandIfSupported(apiInstance, command, ...args) {
        if (!apiInstance || typeof apiInstance.executeCommand !== "function") {
            return;
        }
        if (typeof apiInstance.getSupportedCommands === "function") {
            const supportedCommands = apiInstance.getSupportedCommands();
            if (
                Array.isArray(supportedCommands) &&
                !supportedCommands.includes(command)
            ) {
                return;
            }
        }
        apiInstance.executeCommand(command, ...args);
    }

    function isMeetingTerminatedNotice(event) {
        const message = [
            event?.title,
            event?.description,
            event?.message,
            event?.name,
            event?.notification?.title,
            event?.notification?.description,
            event?.details?.message,
            event?.error?.name,
            event?.error?.message,
        ]
            .map((value) => String(value ?? "").toLowerCase())
            .join(" ");
        return (
            message.includes(MEETING_TERMINATED_TEXT) ||
            message.includes(MEETING_DESTROYED_TEXT)
        );
    }

    function currentUserIsJitsiModerator(apiInstance) {
        if (state.jitsiModerator) return true;
        if (
            apiInstance &&
            typeof apiInstance.isParticipantModerator === "function"
        ) {
            try {
                return apiInstance.isParticipantModerator() === true;
            } catch (error) {
                void logUi(
                    "warn",
                    "[jitsi-meet] failed to check Jitsi moderator status:",
                    error,
                );
                return false;
            }
        }
        return (
            getParticipantRole(getLocalParticipantInfo(apiInstance)) ===
            "moderator"
        );
    }

    function recoverMeetingSessionAfterComposerRender() {
        if (state.recoveringMeetingSession || !utils.isMeetingEmbedMissing())
            return;
        const staleApi = state.jitsiApi;
        state.jitsiApi = null;
        state.jitsiParticipantId = "";
        state.jitsiConferenceJoined = false;
        state.jitsiModerator = false;
        utils.syncShareButtonAvailability();
        try {
            staleApi?.dispose?.();
        } catch (error) {
            void logUi(
                "warn",
                "[jitsi-meet] failed to dispose stale meeting session during recovery:",
                error,
            );
        }
        state.recoveringMeetingSession = true;
        void callbacks
            .joinMeeting()
            .catch(() => {
                showToast(
                    i18n.translate("module.jitsi.meet.overlay.join.failed"),
                    {
                        variant: "error",
                    },
                );
            })
            .finally(() => {
                state.recoveringMeetingSession = false;
                renderParticipants();
            });
    }

    return {
        addParticipant,
        applyDrop,
        bindParticipantReturnClick,
        currentUserIsJitsiModerator,
        ensureMeetingTracking,
        executeJitsiCommandIfSupported,
        getLocalParticipantInfo,
        getParticipantId,
        getParticipantRole,
        isMeetingTerminatedNotice,
        keepPresenceAlive,
        loadMeetingState,
        recoverMeetingSessionAfterComposerRender,
        removeParticipant,
        renderParticipants,
        refreshAvailableParticipants,
        runPreflightCheck,
        setActiveParticipantDropzoneVisible,
    };
}

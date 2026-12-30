import {
    bindMeetingPolling,
    isMeetingOffline,
    runMeetingPoll,
} from "./reuse/polling-lifecycle.js";
import {
    claimMeetingTransition,
    isMeetingSelectionLocked,
} from "./reuse/meeting-transition.js";
import { recoverDeletedMeeting } from "./reuse/meeting-recovery.js";
import { logUi, showToast } from "../reuse/feedback.js";
import { importReuseModule } from "../reuse/resources.js";
import { closeMeetingWhiteboard } from "../whiteboard-control.js";
import { ACTIVE_MEETINGS_REFRESH_INTERVAL_MS } from "../constants.js";
import { normalizeMeetingId } from "../jitsi-helpers.js";
import {
    buildProfileAvatarMarkup,
    getProfileInitials as getInitialsText,
    getProfileInitialsColor as pickInitialsColor,
    hydrateProfileAvatars,
} from "./profile-avatars.js";

const [{ escapeHtml }, { openPopup }, { normalizeUsername }] =
    await Promise.all([
        importReuseModule("escape-html.js"),
        importReuseModule("popup.js"),
        importReuseModule("value-normalizers.js"),
    ]);

export function createMeetingHandlers({
    root,
    signal,
    state,
    i18n,
    apiFetch,
    callbacks,
    utils,
    allowParticipantlessJoin = false,
}) {
    let meetingExitPromise = null;
    let activeMeetingsRequestSequence = 0;
    let activeMeetingsPollingSuspended = false;
    let persistedMeetingHoldTimer = null;
    let suppressPersistedMeetingClick = false;

    bindMeetingPolling(signal, stopActiveMeetingsPolling);

    function selectPersistedMeeting(meeting) {
        if (isMeetingSelectionLocked(state)) return;
        state.requestedMeetingId = normalizeMeetingId(meeting.id);
        const currentUsername = normalizeUsername(
            state.currentProfile?.handle ?? state.currentProfile?.username,
        );
        state.selectedParticipants = meeting.participants
            .map((participant) => {
                const username = normalizeUsername(participant.username);
                if (!username || username === currentUsername) return null;
                return (
                    state.allParticipants.find(
                        (candidate) => candidate.username === username,
                    ) ?? {
                        username,
                        displayName: participant.displayName ?? username,
                        avatarKey: participant.avatarKey ?? null,
                    }
                );
            })
            .filter(Boolean);
        state.availableParticipants = state.allParticipants.filter(
            (candidate) =>
                !state.selectedParticipants.some(
                    (participant) =>
                        participant.username === candidate.username,
                ),
        );
        state.persistedMeetingSelectionUsernames = state.selectedParticipants
            .map((participant) => participant.username)
            .sort();
        callbacks.renderParticipants();
        renderPersistedMeetings();
        renderActiveMeetings();
        root.querySelector(".jitsi-meeting-stage")?.scrollIntoView({
            behavior: "smooth",
            block: "start",
        });
    }

    async function confirmPersistedMeetingRemoval(meeting, card) {
        card.classList.add("jitsi-persisted-meeting-card-held");
        const action = await openPopup({
            title: i18n.translate(
                "module.jitsi.meet.participants.previous.remove.title",
            ),
            body: `<p>${escapeHtml(i18n.translate("module.jitsi.meet.participants.previous.remove.body"))}</p>`,
            actions: [
                {
                    id: "remove",
                    label: i18n.translate(
                        "module.jitsi.meet.participants.previous.remove.confirm",
                    ),
                    variant: "cancel",
                },
                {
                    id: "cancel",
                    label: i18n.translate("ui.reuse.cancel"),
                    variant: "neutral",
                },
            ],
        });
        card.classList.remove("jitsi-persisted-meeting-card-held");
        if (action !== "remove") return;
        const response = await apiFetch(
            "/api/v1/modules/jitsi-meet/meetings/persisted/leave",
            {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ meetingId: meeting.id }),
            },
        );
        showToast(
            i18n.translate(
                response.ok
                    ? "module.jitsi.meet.participants.previous.remove.success"
                    : "module.jitsi.meet.participants.previous.remove.failed",
            ),
            { variant: response.ok ? "info" : "error" },
        );
        if (response.ok) {
            await loadActiveMeetings({ resolveRequested: false });
        }
    }

    function renderPersistedMeetings() {
        const persistedMeetingsElement = root.querySelector(
            "#jitsi-persisted-meetings",
        );
        if (!(persistedMeetingsElement instanceof HTMLElement)) return;
        const persistedMeetingsLocked = isMeetingSelectionLocked(state);
        persistedMeetingsElement.classList.toggle(
            "jitsi-persisted-meetings-disabled",
            persistedMeetingsLocked,
        );
        persistedMeetingsElement.setAttribute(
            "aria-disabled",
            String(persistedMeetingsLocked),
        );

        if (!state.persistedMeetings.length) {
            persistedMeetingsElement.innerHTML = `<p class="jitsi-active-meetings-empty">${escapeHtml(i18n.translate("module.jitsi.meet.participants.persisted.none"))}</p>`;
            return;
        }
        persistedMeetingsElement.replaceChildren(
            ...state.persistedMeetings.map((meeting) => {
                const card = document.createElement("article");
                card.className = "jitsi-persisted-meeting-card";
                card.inert = persistedMeetingsLocked;
                if (meeting.active) {
                    card.classList.add("jitsi-persisted-meeting-card-active");
                }
                if (
                    (state.meeting?.id || state.requestedMeetingId) ===
                    normalizeMeetingId(meeting.id)
                ) {
                    card.classList.add("jitsi-persisted-meeting-card-selected");
                }
                card.setAttribute("role", "listitem");
                card.tabIndex = persistedMeetingsLocked ? -1 : 0;
                card.setAttribute(
                    "aria-disabled",
                    String(persistedMeetingsLocked),
                );
                card.setAttribute(
                    "aria-label",
                    `${meeting.meetingName}. ${i18n.translate("module.jitsi.meet.participants.previous.select")}`,
                );
                const title = document.createElement("h4");
                title.className = "jitsi-persisted-meeting-title";
                title.textContent = meeting.meetingName;
                const avatars = document.createElement("div");
                avatars.className = "jitsi-persisted-meeting-avatars";
                avatars.replaceChildren(
                    ...meeting.participants.slice(0, 10).map((participant) => {
                        const avatar = document.createElement("span");
                        avatar.className = "jitsi-persisted-meeting-avatar";
                        avatar.dataset.username = participant.username;
                        avatar.innerHTML = buildProfileAvatarMarkup({
                            avatarKey: participant.avatarKey,
                            label:
                                participant.displayName ?? participant.username,
                            colorSeed: participant.username,
                            avatarClass: "jitsi-persisted-meeting-avatar-link",
                            imageClass: "jitsi-persisted-meeting-avatar-image",
                            fallbackClass:
                                "jitsi-persisted-meeting-avatar-fallback",
                            profileHandle: participant.username,
                        });
                        return avatar;
                    }),
                );
                card.append(title, avatars);
                const cancelHold = () => {
                    if (persistedMeetingHoldTimer !== null) {
                        clearTimeout(persistedMeetingHoldTimer);
                        persistedMeetingHoldTimer = null;
                    }
                    card.classList.remove(
                        "jitsi-persisted-meeting-card-holding",
                    );
                };
                card.addEventListener("pointerdown", (event) => {
                    if (isMeetingSelectionLocked(state)) return;
                    if (event.target.closest("a")) return;
                    if (event.button !== 0) return;
                    suppressPersistedMeetingClick = false;
                    cancelHold();
                    card.classList.add("jitsi-persisted-meeting-card-holding");
                    persistedMeetingHoldTimer = setTimeout(() => {
                        persistedMeetingHoldTimer = null;
                        suppressPersistedMeetingClick = true;
                        card.classList.remove(
                            "jitsi-persisted-meeting-card-holding",
                        );
                        if (!isMeetingSelectionLocked(state))
                            void confirmPersistedMeetingRemoval(meeting, card);
                    }, 3000);
                });
                card.addEventListener("pointerup", cancelHold);
                card.addEventListener("pointercancel", cancelHold);
                card.addEventListener("pointerleave", cancelHold);
                card.addEventListener("click", (event) => {
                    if (isMeetingSelectionLocked(state)) return;
                    if (event.target.closest("a")) return;
                    if (suppressPersistedMeetingClick) {
                        suppressPersistedMeetingClick = false;
                        return;
                    }
                    selectPersistedMeeting(meeting);
                });
                card.addEventListener("keydown", (event) => {
                    if (isMeetingSelectionLocked(state)) return;
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    selectPersistedMeeting(meeting);
                });
                return card;
            }),
        );
        if (persistedMeetingsLocked) return;
        void hydrateProfileAvatars(persistedMeetingsElement).catch((error) =>
            logUi("error", "Persisted meeting avatar hydration failed.", {
                component: "module:jitsi-meet",
                operation: "hydrate_persisted_meeting_avatars",
                error: error instanceof Error ? error.message : String(error),
            }),
        );
    }

    function renderActiveMeetings({ loading = false } = {}) {
        const activeMeetingsElement = root.querySelector(
            "#jitsi-active-meetings",
        );
        if (!(activeMeetingsElement instanceof HTMLElement)) {
            return;
        }
        const activeMeetingsLocked = Boolean(isMeetingSelectionLocked(state));
        const activeMeetingsSection = activeMeetingsElement.closest(
            ".jitsi-overlay-active-meetings",
        );
        if (activeMeetingsSection instanceof HTMLElement) {
            activeMeetingsSection.hidden = activeMeetingsLocked;
        }
        activeMeetingsElement.classList.toggle(
            "jitsi-active-meetings-disabled",
            activeMeetingsLocked,
        );
        activeMeetingsElement.setAttribute(
            "aria-disabled",
            String(activeMeetingsLocked),
        );
        if (
            !Array.isArray(state.activeMeetings) ||
            state.activeMeetings.length === 0
        ) {
            const emptyMessage = loading
                ? i18n.translate(
                      "module.jitsi.meet.participants.active.loading",
                  )
                : i18n.translate("module.jitsi.meet.participants.active.none");
            activeMeetingsElement.innerHTML = `<p class="jitsi-active-meetings-empty">${escapeHtml(emptyMessage)}</p>`;
            return;
        }
        activeMeetingsElement.replaceChildren(
            ...state.activeMeetings.map((meeting) => {
                const meetingId = normalizeMeetingId(meeting?.id);
                const startedByDisplayName = String(
                    meeting?.startedBy?.displayName ??
                        meeting?.startedBy?.username ??
                        "",
                ).trim();
                const fallbackLabel = String(
                    meeting?.meetingName ?? i18n.translate("ui.reuse.meeting"),
                ).trim();
                const badgeLabel = startedByDisplayName || fallbackLabel;
                const badgeColor = pickInitialsColor(meetingId || badgeLabel);
                const badgeInitials = getInitialsText(badgeLabel);
                const button = document.createElement("button");
                button.type = "button";
                button.disabled = activeMeetingsLocked;
                button.className = "jitsi-active-meeting-item";
                if (
                    (state.meeting?.id || state.requestedMeetingId) ===
                    meetingId
                ) {
                    button.classList.add("jitsi-active-meeting-item-selected");
                }
                button.dataset.meetingId = meetingId;
                button.dataset.searchCategory = "Meetings";
                button.dataset.searchLabel = fallbackLabel;
                button.dataset.searchDescription = [
                    meeting?.scheduledAt ?? meeting?.createdAt,
                    startedByDisplayName,
                ]
                    .filter(Boolean)
                    .join(" · ");
                button.dataset.searchText = [
                    fallbackLabel,
                    startedByDisplayName,
                    meeting?.scheduledAt ?? meeting?.createdAt,
                    meeting?.meetingUrl,
                ]
                    .filter(Boolean)
                    .join(" ");
                button.setAttribute("role", "gridcell");
                button.innerHTML = `
          <span class="jitsi-active-meeting-avatar" style="--initials-bg: ${escapeHtml(badgeColor)}">${escapeHtml(badgeInitials)}</span>
          <span class="jitsi-active-meeting-meta">
            <span class="jitsi-active-meeting-title">${escapeHtml(fallbackLabel)}</span>
            <span class="jitsi-active-meeting-owner">${escapeHtml(startedByDisplayName || i18n.translate("ui.reuse.system"))}</span>
          </span>
        `;
                return button;
            }),
        );
    }

    async function switchAwayFromActiveMeeting() {
        if (!utils.isMeetingActive()) return;
        await callbacks.keepPresenceAlive(false).catch(() => undefined);
        utils.clearTimers();
        const whiteboardCleanup = closeMeetingWhiteboard(root);
        state.meeting = null;
        state.meetingTransition = null;
        closeMeetingEmbed();
        state.alonePromptMeetingId = "";
        state.alonePromptDismissedMeetingId = "";
        state.alonePromptBlockedUntil = 0;
        state.pendingParticipantUsernames.clear();
        state.kickReportedMeetingId = "";
        callbacks.deactivateMeetingChat();
        await callbacks.updateCognisChat();
        void whiteboardCleanup?.then(() => {
            if (state.overlayPresentation) {
                utils.updateOverlay(state.overlayPresentation);
            }
        });
    }

    function clearRequestedMeetingParameters() {
        const url = new URL(window.location.href);
        url.searchParams.delete("meetingId");
        url.searchParams.delete("start");
        window.history.replaceState(null, "", url);
    }

    async function joinMeetingById(meetingId, { autoStart = true } = {}) {
        const normalizedMeetingId = normalizeMeetingId(meetingId);
        if (!normalizedMeetingId || isMeetingSelectionLocked(state)) return;
        const transition = claimMeetingTransition(state, signal);
        if (!transition) return;
        try {
            state.requestedMeetingId = "";
            state.requestedMeetingStart = false;
            clearRequestedMeetingParameters();
            if (
                utils.isMeetingActive() &&
                state.meeting?.id === normalizedMeetingId
            ) {
                return;
            }
            renderPersistedMeetings();
            renderActiveMeetings();
            utils.updateOverlay({
                message: i18n.translate("module.jitsi.meet.overlay.joining"),
                loading: false,
                canStart: false,
                showAuth: false,
                showReclaim: false,
                visible: true,
            });
            let getResponse = await apiFetch(
                "/api/v1/modules/jitsi-meet/meetings/get",
                {
                    method: "POST",
                    headers: {
                        "content-type": "application/json",
                    },
                    body: JSON.stringify({
                        meetingId: normalizedMeetingId,
                        includeChat: state.includeMeetingChat,
                    }),
                    accessToken: state.shareAccessToken || undefined,
                    suppressAccessDeniedEvent: true,
                },
            );
            if (!transition.isCurrent()) return;
            let recovered = false;
            let failurePayload = null;
            if (getResponse.status === 404)
                failurePayload = await getResponse.json().catch(() => null);
            if (
                getResponse.status === 404 &&
                failurePayload?.error?.code === "not_found" &&
                !state.shareAccessToken
            ) {
                const replacement = await recoverDeletedMeeting({
                    apiFetch,
                    meetingId: normalizedMeetingId,
                    records: [
                        ...(state.persistedMeetings ?? []),
                        state.meeting,
                        ...(state.activeMeetings ?? []),
                    ],
                    currentUsername:
                        state.currentProfile?.handle ??
                        state.currentProfile?.username,
                    signal,
                });
                if (!transition.isCurrent()) return;
                if (replacement) {
                    getResponse = replacement;
                    recovered = true;
                }
            }
            if (!getResponse.ok) {
                state.meeting = null;
                const errorPayload = recovered
                    ? await getResponse.json().catch(() => ({ error: null }))
                    : (failurePayload ??
                      (await getResponse
                          .json()
                          .catch(() => ({ error: null }))));
                utils.updateOverlay({
                    message: i18n.translate(
                        getResponse.status === 404 ||
                            errorPayload?.error?.code === "meeting_closed"
                            ? "module.jitsi.meet.overlay.meeting.closed"
                            : "module.jitsi.meet.overlay.join.failed",
                    ),
                    canStart: false,
                    showAuth: false,
                    showReclaim: false,
                    visible: true,
                });
                if (
                    getResponse.status === 404 ||
                    errorPayload?.error?.code === "not_found"
                ) {
                    clearRequestedMeetingParameters();
                    showToast(
                        i18n.translate("module.jitsi.meet.meeting.not.found"),
                        {
                            variant: "warning",
                        },
                    );
                }
                return;
            }
            const meetingPayload = await getResponse
                .json()
                .catch(() => ({ data: null }));
            if (!transition.isCurrent()) return;
            if (
                !normalizeMeetingId(meetingPayload?.data?.id) ||
                (!recovered &&
                    normalizeMeetingId(meetingPayload.data.id) !==
                        normalizedMeetingId) ||
                (autoStart && meetingPayload?.data?.state?.endedAt)
            ) {
                state.meeting = null;
                utils.updateOverlay({
                    message: i18n.translate(
                        "module.jitsi.meet.overlay.meeting.closed",
                    ),
                    canStart: false,
                    showAuth: false,
                    showReclaim: false,
                    visible: true,
                });
                return;
            }
            if (recovered) {
                showToast(
                    i18n.translate(
                        "module.jitsi.meet.overlay.meeting.recreated",
                    ),
                    { variant: "success" },
                );
            }
            if (
                utils.isMeetingActive() &&
                state.meeting?.id !== normalizedMeetingId
            ) {
                await switchAwayFromActiveMeeting();
            }
            if (state.meeting?.id !== meetingPayload.data.id) {
                state.alonePromptMeetingId = "";
                state.alonePromptDismissedMeetingId = "";
                state.alonePromptBlockedUntil = 0;
            }
            state.meeting = meetingPayload.data;
            const currentUsername = normalizeUsername(
                state.currentProfile?.handle ?? state.currentProfile?.username,
            );
            const meetingParticipantNames = Array.isArray(
                meetingPayload.data.participants,
            )
                ? meetingPayload.data.participants
                : [];
            state.selectedParticipants = meetingParticipantNames
                .map((participant) => {
                    const username = normalizeUsername(
                        typeof participant === "string"
                            ? participant
                            : (participant?.username ?? participant?.handle),
                    );
                    if (!username || username === currentUsername) return null;
                    return (
                        state.allParticipants.find(
                            (candidate) => candidate.username === username,
                        ) ?? {
                            username,
                            displayName: String(
                                participant?.displayName ?? username,
                            ),
                            avatarKey: participant?.avatarKey ?? null,
                        }
                    );
                })
                .filter(Boolean);
            state.availableParticipants = state.allParticipants.filter(
                (candidate) =>
                    !state.selectedParticipants.some(
                        (participant) =>
                            participant.username === candidate.username,
                    ),
            );
            state.persistedMeetingSelectionUsernames =
                state.selectedParticipants
                    .map((participant) => participant.username)
                    .sort();
            if (!autoStart) {
                state.meeting = null;
                callbacks.renderParticipants();
                return;
            }
            callbacks.renderParticipants();
            const meetingHasActiveSession = state.activeMeetings.some(
                (activeMeeting) =>
                    normalizeMeetingId(activeMeeting?.id) ===
                    normalizedMeetingId,
            );
            if (
                !allowParticipantlessJoin &&
                state.selectedParticipants.length === 0 &&
                !meetingHasActiveSession
            ) {
                return;
            }
            state.chatMode = "meeting";
            state.privateChatUsername = "";
            await callbacks.updateCognisChat();
            if (!transition.isCurrent()) return;
            const joinState = await callbacks.joinMeeting();
            if (joinState?.trackingAllowed) {
                callbacks.ensureMeetingTracking();
            }
        } finally {
            transition.release();
            if (!signal?.aborted) {
                renderPersistedMeetings();
                renderActiveMeetings();
            }
        }
    }

    async function loadActiveMeetings({ resolveRequested = true } = {}) {
        if (signal?.aborted || isMeetingOffline()) return;
        const requestSequence = ++activeMeetingsRequestSequence;
        if (
            resolveRequested &&
            state.activeMeetings.length === 0 &&
            state.persistedMeetings.length === 0
        ) {
            renderActiveMeetings({ loading: true });
        }
        let response;
        let persistedResponse;
        try {
            [response, persistedResponse] = await Promise.all([
                apiFetch("/api/v1/modules/jitsi-meet/meetings/active", {
                    signal,
                }),
                apiFetch("/api/v1/modules/jitsi-meet/meetings/persisted", {
                    signal,
                }),
                callbacks.refreshAvailableParticipants?.(),
            ]);
        } catch (error) {
            if (signal?.aborted) return;
            activeMeetingsPollingSuspended = true;
            stopActiveMeetingsPolling();
            const offline =
                isMeetingOffline() ||
                error?.message === "offline_operation_unavailable";
            logUi(
                offline ? "info" : "error",
                "Meeting discovery interrupted; polling stopped.",
                {
                    component: "module:jitsi-meet",
                    operation: "loadActiveMeetings",
                    errorName: error?.name,
                },
            );
            if (offline || !resolveRequested || error?.name === "AbortError")
                return;
            throw error;
        }
        if (!response.ok || !persistedResponse.ok) {
            if (
                signal?.aborted ||
                requestSequence !== activeMeetingsRequestSequence
            )
                return;
            activeMeetingsPollingSuspended = true;
            stopActiveMeetingsPolling();
            logUi("error", "Meeting discovery failed; polling stopped.", {
                component: "module:jitsi-meet",
                operation: "load_active_meetings",
                activeStatus: response.status,
                persistedStatus: persistedResponse.status,
            });
            showToast(
                i18n.translate("module.jitsi.meet.meetings.load.failed"),
                {
                    variant: "error",
                },
            );
            return;
        }
        activeMeetingsPollingSuspended = false;
        const payload = await response.json().catch(() => ({ data: [] }));
        if (
            signal?.aborted ||
            requestSequence !== activeMeetingsRequestSequence
        )
            return;
        const nextActiveMeetings = Array.isArray(payload?.data)
            ? payload.data
            : [];
        const persistedPayload = persistedResponse.ok
            ? await persistedResponse.json().catch(() => ({ data: [] }))
            : { data: [] };
        if (
            signal?.aborted ||
            requestSequence !== activeMeetingsRequestSequence
        )
            return;
        const nextPersistedMeetings = Array.isArray(persistedPayload.data)
            ? persistedPayload.data
            : [];
        const activeMeetingsChanged =
            JSON.stringify(nextActiveMeetings) !==
            JSON.stringify(state.activeMeetings);
        const persistedMeetingsChanged =
            JSON.stringify(nextPersistedMeetings) !==
            JSON.stringify(state.persistedMeetings);
        state.activeMeetings = nextActiveMeetings;
        state.persistedMeetings = nextPersistedMeetings;
        if (resolveRequested || activeMeetingsChanged) renderActiveMeetings();
        if (resolveRequested || persistedMeetingsChanged)
            renderPersistedMeetings();
        const requestedMeetingId = resolveRequested
            ? normalizeMeetingId(state.requestedMeetingId)
            : "";
        if (!requestedMeetingId) return;
        state.requestedMeetingId = "";
        const requestedMeeting = state.activeMeetings.find(
            (meeting) => normalizeMeetingId(meeting?.id) === requestedMeetingId,
        );
        if (!requestedMeeting) {
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.meeting.closed",
                ),
                canStart: false,
                showAuth: false,
                showReclaim: false,
                visible: true,
            });
            return;
        }
        await joinMeetingById(requestedMeeting.id);
    }

    function stopActiveMeetingsPolling() {
        if (state.activeMeetingsRefreshTimer === null) return;
        clearInterval(state.activeMeetingsRefreshTimer);
        state.activeMeetingsRefreshTimer = null;
    }

    function startActiveMeetingsPolling() {
        if (signal?.aborted || isMeetingOffline()) return;
        if (activeMeetingsPollingSuspended) return;
        if (state.activeMeetingsRefreshTimer !== null) return;
        state.activeMeetingsRefreshTimer = setInterval(() => {
            void runMeetingPoll(
                "pollActiveMeetings",
                () => loadActiveMeetings({ resolveRequested: false }),
                stopActiveMeetingsPolling,
            );
        }, ACTIVE_MEETINGS_REFRESH_INTERVAL_MS);
    }

    function closeMeetingEmbed() {
        if (state.jitsiApi) {
            const activeApi = state.jitsiApi;
            state.jitsiApi = null;
            state.jitsiParticipantId = "";
            state.jitsiConferenceJoined = false;
            state.jitsiModerator = false;
            activeApi.dispose();
        }
        utils.syncShareButtonAvailability();
        const frame = root.querySelector("#jitsi-meeting-frame");
        if (!(frame instanceof HTMLElement)) return;
        frame.hidden = true;
        frame.replaceChildren();
    }

    function isDisposableLinkShareMeeting() {
        if (!state.shareAccessToken || !state.meeting?.id) return false;
        if (state.meeting.disposable) return true;
        const participants = Array.isArray(state.meeting.participants)
            ? state.meeting.participants
            : [];
        return (
            participants.length > 0 &&
            participants.every(
                (username) => username === state.meeting.createdBy,
            )
        );
    }

    async function resetMeetingState({
        overlayMessageKey = null,
        toastMessageKey = null,
        toastVariant = "info",
        skipPresenceUpdate = false,
        retainMeetingOverlay = isDisposableLinkShareMeeting(),
    } = {}) {
        state.meetingTransition = null;
        state.joinMeetingPromise = null;
        if (!skipPresenceUpdate) {
            await callbacks.keepPresenceAlive(false).catch(() => undefined);
        }
        utils.clearTimers();
        const whiteboardCleanup = closeMeetingWhiteboard(root);
        state.meeting = null;
        closeMeetingEmbed();
        state.alonePromptMeetingId = "";
        state.alonePromptDismissedMeetingId = "";
        state.alonePromptBlockedUntil = 0;
        state.pendingParticipantUsernames.clear();
        state.kickReportedMeetingId = "";
        callbacks.deactivateMeetingChat();
        utils.resetParticipantSelection();
        callbacks.renderParticipants();
        if (overlayMessageKey) {
            utils.updateOverlay({
                message: i18n.translate(overlayMessageKey),
                canStart: state.preflightPassed,
                showAuth: false,
                showReclaim: false,
                visible: true,
            });
        }
        await callbacks.updateCognisChat();
        if (!retainMeetingOverlay) {
            await loadActiveMeetings({ resolveRequested: false });
        }
        void whiteboardCleanup?.then(() => {
            if (state.overlayPresentation) {
                utils.updateOverlay(state.overlayPresentation);
            }
        });
        if (toastMessageKey) {
            showToast(i18n.translate(toastMessageKey), {
                variant: toastVariant,
            });
        }
    }

    async function handleMeetingExit({
        fallbackOverlayMessageKey,
        forceClosedOverlay = false,
        honorMeetingClosed = true,
        reportTerminated = false,
    }) {
        if (meetingExitPromise) return meetingExitPromise;
        const exitPromise = performMeetingExit({
            fallbackOverlayMessageKey,
            forceClosedOverlay,
            honorMeetingClosed,
            reportTerminated,
        });
        meetingExitPromise = exitPromise;
        try {
            return await exitPromise;
        } finally {
            if (meetingExitPromise === exitPromise) {
                meetingExitPromise = null;
            }
        }
    }

    async function performMeetingExit({
        fallbackOverlayMessageKey,
        forceClosedOverlay,
        honorMeetingClosed,
        reportTerminated,
    }) {
        const leaveStatePromise = callbacks
            .keepPresenceAlive(false, {
                terminated: reportTerminated,
            })
            .catch(() => null);
        const initialOverlayMessageKey = forceClosedOverlay
            ? "module.jitsi.meet.overlay.meeting.closed"
            : fallbackOverlayMessageKey;
        await resetMeetingState({
            overlayMessageKey: initialOverlayMessageKey,
            skipPresenceUpdate: true,
        });
        const leaveState = await leaveStatePromise;
        if (
            !forceClosedOverlay &&
            honorMeetingClosed &&
            leaveState?.meetingClosed
        ) {
            utils.updateOverlay({
                message: i18n.translate(
                    "module.jitsi.meet.overlay.meeting.closed",
                ),
                canStart: state.preflightPassed,
                showAuth: false,
                showReclaim: false,
                visible: true,
            });
        }
    }

    function shouldPromptLocalUserAlone(activeParticipants) {
        if (
            !utils.isMeetingActive() ||
            !state.jitsiConferenceJoined ||
            !state.meeting?.id ||
            state.alonePromptDismissedMeetingId === state.meeting.id ||
            Date.now() < state.alonePromptBlockedUntil
        ) {
            return false;
        }
        const localUsername = normalizeUsername(
            state.currentProfile?.handle ??
                state.currentProfile?.username ??
                "",
        );
        if (!localUsername) return false;
        const uniqueActiveParticipants = Array.from(
            new Set(
                (Array.isArray(activeParticipants) ? activeParticipants : [])
                    .map((entry) => normalizeUsername(entry))
                    .filter(Boolean),
            ),
        );
        return (
            uniqueActiveParticipants.length === 1 &&
            uniqueActiveParticipants[0] === localUsername
        );
    }

    function updateAloneParticipantPrompt(activeParticipants) {
        if (!state.meeting?.id) return false;
        if (!shouldPromptLocalUserAlone(activeParticipants)) {
            if (state.alonePromptMeetingId === state.meeting.id) {
                state.alonePromptMeetingId = "";
                utils.updateOverlay({
                    message: i18n.translate(
                        "module.jitsi.meet.overlay.in.meeting",
                    ),
                    canStart: false,
                    showAuth: false,
                    showReclaim: false,
                    showAlonePrompt: false,
                    visible: false,
                });
            }
            const uniqueActiveParticipants = new Set(
                (Array.isArray(activeParticipants) ? activeParticipants : [])
                    .map((entry) => normalizeUsername(entry))
                    .filter(Boolean),
            );
            if (uniqueActiveParticipants.size > 1) {
                state.alonePromptDismissedMeetingId = "";
            }
            return false;
        }
        state.alonePromptMeetingId = state.meeting.id;
        utils.updateOverlay({
            message: i18n.translate("module.jitsi.meet.overlay.alone.prompt"),
            canStart: false,
            showAuth: false,
            showReclaim: false,
            showAlonePrompt: true,
            visible: true,
        });
        return true;
    }

    function lobbyMessageKey(participantCount) {
        if (state.preflightStatus === "running") {
            return "module.jitsi.meet.overlay.preflight.running";
        }
        if (state.preflightStatus === "failed") {
            if (state.preflightNeedsConfig) {
                return "module.jitsi.meet.overlay.config.required";
            }
            return "module.jitsi.meet.overlay.preflight.required";
        }
        if (state.preflightPassed && participantCount === 0) {
            return "module.jitsi.meet.overlay.ready.without.participants";
        }
        if (state.preflightPassed && participantCount > 0) {
            return "module.jitsi.meet.overlay.ready.to.start";
        }
        return "module.jitsi.meet.overlay.select.participants";
    }

    return {
        closeMeetingEmbed,
        handleMeetingExit,
        joinMeetingById,
        loadActiveMeetings,
        lobbyMessageKey,
        renderActiveMeetings,
        resetMeetingState,
        shouldPromptLocalUserAlone,
        startActiveMeetingsPolling,
        stopActiveMeetingsPolling,
        switchAwayFromActiveMeeting,
        updateAloneParticipantPrompt,
    };
}

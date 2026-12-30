import { resolveMeetingSurface } from "./reuse/meeting-surface.js";
import { isMeetingSelectionLocked } from "./reuse/meeting-transition.js";
import { normalizeMeetingId } from "../jitsi-helpers.js";
import { buildMeetingJoinUrl, resolveThemeMode } from "../meeting-embed.js";
import { messagesClient } from "../reuse/gateway-clients.js";
import { bindDragCleanup } from "./participants.js";

export function createInteractiveHandlersBinder({
    root,
    signal,
    state,
    i18n,
    apiFetch,
    openSearchPopup,
    normalizeUsername,
    showToast,
    isMeetingActive,
    recoverMeetingSessionAfterComposerRender,
    addParticipant,
    renderParticipants,
    setActiveParticipantDropzoneVisible,
    applyDrop,
    preflightHandlers,
    joinMeetingById,
    activatePrivateChatForParticipant,
    messageReactions,
    toggleReaction,
    openEmojiPickerPopup,
    refreshChatAfterSend,
    encryptChatMessage,
    getChatRoomKey,
    stopCognisChatPolling,
    activateMeetingChat,
    bindShareButton,
    callbacks,
    runPreflightCheck,
    prepareMeetingStart,
    deferAloneParticipantPrompt,
    executeJitsiCommandIfSupported,
    updateOverlay,
    openMeetingEmbed,
    ensureMeetingTracking,
    loadActiveMeetings,
    resetMeetingState,
}) {
    let bindController = null;
    const canNavigateDuringMeeting = () =>
        state.allowNavigation && root.closest(".floating-window") !== null;
    return function bindInteractiveHandlers() {
        if (signal?.aborted) return;
        if (bindController) {
            bindController.abort();
        }
        bindController = new AbortController();
        if (signal) {
            signal.addEventListener(
                "abort",
                () => {
                    bindController?.abort();
                    bindController = null;
                },
                { once: true },
            );
        }
        const bindSignal = bindController.signal;
        recoverMeetingSessionAfterComposerRender();
        const container = root;
        const { query } = resolveMeetingSurface(root, state);
        const findButton = query("#jitsi-find-participants-btn");
        const startButton = query("#jitsi-start-btn");
        const authButton = query("#jitsi-auth-btn");
        const reclaimButton = query("#jitsi-reclaim-btn");
        const chatForm = query("#jitsi-chat-form");
        const chatInput = query("#jitsi-chat-input");
        const chatThread = query("#jitsi-chat-thread");
        const chatParticipantStrip = query("#jitsi-chat-participant-strip");
        const chatReturnButton = query("#jitsi-chat-return-btn");
        const activeMeetingsElement = query("#jitsi-active-meetings");
        if (findButton instanceof HTMLButtonElement) {
            findButton.addEventListener(
                "click",
                () => {
                    if (
                        isMeetingActive() &&
                        !state.meeting?.hasInvitedParticipants
                    )
                        return;
                    openSearchPopup({
                        endpoint: "/api/v1/modules/jitsi-meet/participants",
                        category: "user",
                        typeFilter: "user",
                        ariaLabel: i18n.translate(
                            "module.jitsi.meet.participants.search",
                        ),
                        noResultsText: i18n.translate(
                            "module.jitsi.meet.participants.none",
                        ),
                        confirmLabel: i18n.translate(
                            "module.jitsi.meet.participants.add.selected",
                        ),
                        multiSelect: true,
                        onSelectMultiple: (results) => {
                            for (const result of results) {
                                const username = normalizeUsername(
                                    result?.handle ?? result?.username ?? "",
                                );
                                const displayName = String(
                                    result?.displayName ?? result?.handle ?? "",
                                );
                                if (!username) continue;
                                if (
                                    state.selectedParticipants.some(
                                        (entry) => entry.username === username,
                                    )
                                ) {
                                    continue;
                                }
                                const participantEntry = {
                                    username,
                                    displayName,
                                    avatarKey:
                                        typeof result?.avatarKey === "string"
                                            ? result.avatarKey
                                            : null,
                                };
                                state.availableParticipants =
                                    state.availableParticipants.filter(
                                        (entry) => entry.username !== username,
                                    );
                                addParticipant(participantEntry);
                            }
                            renderParticipants();
                        },
                    });
                },
                { signal: bindSignal },
            );
        }
        container.addEventListener(
            "dragstart",
            (event) => {
                if (
                    isMeetingActive() &&
                    !state.meeting?.hasInvitedParticipants
                ) {
                    event.preventDefault();
                    return;
                }
                const avatar = event.target.closest(
                    "[draggable][data-username]",
                );
                if (!(avatar instanceof HTMLElement)) return;
                state.dragUsername = avatar.dataset.username ?? null;
                event.dataTransfer?.setData(
                    "text/plain",
                    state.dragUsername ?? "",
                );
                if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = "move";
                }
                setActiveParticipantDropzoneVisible(true);
            },
            { signal: bindSignal },
        );
        const overlay = query("#jitsi-overlay");
        const availablePool = query("#jitsi-available-participants");
        preflightHandlers.bindParticipantReturnClick(bindSignal);
        const clearActiveParticipantDrag = () => {
            if (state.dragUsername === null) return;
            state.dragUsername = null;
            setActiveParticipantDropzoneVisible(false);
        };
        if (overlay instanceof HTMLElement) {
            overlay.addEventListener(
                "dragover",
                (event) => {
                    if (
                        isMeetingActive() &&
                        !state.meeting?.hasInvitedParticipants
                    )
                        return;
                    const username =
                        state.dragUsername ??
                        event.dataTransfer?.types?.includes("text/plain");
                    if (!username) return;
                    event.preventDefault();
                    overlay.classList.add("jitsi-drop-active");
                },
                { signal: bindSignal },
            );
            overlay.addEventListener(
                "drop",
                (event) => {
                    if (
                        isMeetingActive() &&
                        !state.meeting?.hasInvitedParticipants
                    )
                        return;
                    setActiveParticipantDropzoneVisible(false);
                    const username =
                        state.dragUsername ??
                        event.dataTransfer?.getData("text/plain");
                    state.dragUsername = null;
                    event.preventDefault();
                    void applyDrop(username, "stage");
                },
                { signal: bindSignal },
            );
        }
        bindDragCleanup({
            signal: bindSignal,
            cancel: clearActiveParticipantDrag,
        });
        if (availablePool instanceof HTMLElement) {
            availablePool.addEventListener(
                "dragover",
                (event) => {
                    if (isMeetingActive()) return;
                    const username =
                        state.dragUsername ??
                        event.dataTransfer?.types?.includes("text/plain");
                    if (!username) return;
                    event.preventDefault();
                },
                { signal: bindSignal },
            );
            availablePool.addEventListener(
                "drop",
                (event) => {
                    if (isMeetingActive()) return;
                    const username =
                        state.dragUsername ??
                        event.dataTransfer?.getData("text/plain");
                    state.dragUsername = null;
                    event.preventDefault();
                    void applyDrop(username, "available");
                },
                { signal: bindSignal },
            );
        }
        if (activeMeetingsElement instanceof HTMLElement) {
            activeMeetingsElement.addEventListener(
                "click",
                (event) => {
                    if (isMeetingSelectionLocked(state)) return;
                    const button = event.target.closest(
                        ".jitsi-active-meeting-item[data-meeting-id]",
                    );
                    if (!(button instanceof HTMLButtonElement)) return;
                    const meetingId = normalizeMeetingId(
                        button.dataset.meetingId,
                    );
                    if (!meetingId) return;
                    void joinMeetingById(meetingId);
                },
                { signal: bindSignal },
            );
        }
        if (chatParticipantStrip instanceof HTMLElement) {
            chatParticipantStrip.addEventListener(
                "click",
                (event) => {
                    const button = event.target.closest(
                        ".jitsi-chat-participant-item[data-username]",
                    );
                    if (!(button instanceof HTMLButtonElement)) return;
                    if (state.shareAccessToken) return;
                    const username = normalizeUsername(button.dataset.username);
                    if (!username) return;
                    void activatePrivateChatForParticipant(username);
                },
                { signal: bindSignal },
            );
        }
        if (chatReturnButton instanceof HTMLButtonElement) {
            chatReturnButton.addEventListener(
                "click",
                () => {
                    if (!state.lastMeetingChatRoomId) return;
                    void activateMeetingChat();
                },
                { signal: bindSignal },
            );
        }
        if (chatThread instanceof HTMLElement) {
            chatThread.addEventListener(
                "click",
                async (clickEvent) => {
                    messageReactions.hideReactionHoverPopup();
                    const moreButton = clickEvent.target.closest(
                        "[data-reaction-more]",
                    );
                    if (moreButton instanceof HTMLButtonElement) {
                        const messageId =
                            moreButton.getAttribute("data-message-id");
                        const roomId = state.chatRoomId;
                        if (messageId && roomId) {
                            await openEmojiPickerPopup(roomId, messageId);
                        }
                        return;
                    }
                    const reactionButton = clickEvent.target.closest(
                        "[data-message-id][data-emoji]",
                    );
                    if (!(reactionButton instanceof HTMLButtonElement)) {
                        return;
                    }
                    const roomId = state.chatRoomId;
                    const messageId =
                        reactionButton.getAttribute("data-message-id");
                    const emoji = reactionButton.getAttribute("data-emoji");
                    if (!roomId || !messageId || !emoji) return;
                    if (
                        reactionButton.classList.contains(
                            "messages-reaction-add-btn",
                        )
                    ) {
                        messageReactions.recordEmojiUsage(emoji);
                    }
                    await toggleReaction(roomId, messageId, emoji);
                },
                { signal: bindSignal },
            );
            chatThread.addEventListener(
                "mouseover",
                (mouseEvent) => {
                    const hoveredElement = mouseEvent.target;
                    if (!(hoveredElement instanceof Element)) return;
                    const reactionChipButton = hoveredElement.closest(
                        ".messages-reaction-chip",
                    );
                    if (!(reactionChipButton instanceof HTMLButtonElement))
                        return;
                    const relatedElement = mouseEvent.relatedTarget;
                    if (
                        relatedElement instanceof Element &&
                        reactionChipButton.contains(relatedElement)
                    ) {
                        return;
                    }
                    messageReactions.showReactionHoverPopup(reactionChipButton);
                },
                { signal: bindSignal },
            );
            chatThread.addEventListener(
                "mouseout",
                (mouseEvent) => {
                    const originElement = mouseEvent.target;
                    if (!(originElement instanceof Element)) return;
                    const reactionChipButton = originElement.closest(
                        ".messages-reaction-chip",
                    );
                    if (!(reactionChipButton instanceof HTMLButtonElement))
                        return;
                    const relatedElement = mouseEvent.relatedTarget;
                    if (
                        relatedElement instanceof Element &&
                        reactionChipButton.contains(relatedElement)
                    ) {
                        return;
                    }
                    messageReactions.hideReactionHoverPopup();
                },
                { signal: bindSignal },
            );
            chatThread.addEventListener(
                "focusin",
                (focusEvent) => {
                    const focusedElement = focusEvent.target;
                    if (!(focusedElement instanceof Element)) return;
                    const reactionChipButton = focusedElement.closest(
                        ".messages-reaction-chip",
                    );
                    if (!(reactionChipButton instanceof HTMLButtonElement))
                        return;
                    messageReactions.showReactionHoverPopup(reactionChipButton);
                },
                { signal: bindSignal },
            );
            chatThread.addEventListener(
                "focusout",
                (focusEvent) => {
                    const blurredElement = focusEvent.target;
                    if (!(blurredElement instanceof Element)) return;
                    const reactionChipButton = blurredElement.closest(
                        ".messages-reaction-chip",
                    );
                    if (!(reactionChipButton instanceof HTMLButtonElement))
                        return;
                    const nextFocusedElement = focusEvent.relatedTarget;
                    if (
                        nextFocusedElement instanceof Element &&
                        reactionChipButton.contains(nextFocusedElement)
                    ) {
                        return;
                    }
                    messageReactions.hideReactionHoverPopup();
                },
                { signal: bindSignal },
            );
            window.addEventListener(
                "resize",
                () => {
                    messageReactions.repositionReactionHoverPopup();
                },
                { signal: bindSignal },
            );
        }
        if (startButton instanceof HTMLButtonElement) {
            startButton.addEventListener(
                "click",
                () => {
                    if (isMeetingActive()) return;
                    void prepareMeetingStart();
                },
                { signal: bindSignal },
            );
        }
        const syncJitsiTheme = (event) => {
            const nextThemeMode = resolveThemeMode(event?.detail?.theme);
            const themeChanged = nextThemeMode !== state.jitsiThemeMode;
            if (!themeChanged && !state.jitsiApi) return;
            state.jitsiThemeMode = nextThemeMode;
            if (!state.jitsiApi) return;
            executeJitsiCommandIfSupported(state.jitsiApi, "overwriteConfig", {
                preferredTheme: nextThemeMode,
            });
            // Jitsi only accepts interfaceConfigOverwrite at API creation, so
            // reload the embed to apply DEFAULT_BACKGROUND to toolbar and
            // participant surfaces when the Cognis theme changes.
            if (themeChanged) void openMeetingEmbed();
        };
        const themeObserver = new MutationObserver(syncJitsiTheme);
        themeObserver.observe(document.body, {
            attributes: true,
            attributeFilter: ["data-theme", "class"],
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-theme", "class"],
        });
        const appShell = document.querySelector(".app-shell");
        if (appShell instanceof HTMLElement) {
            themeObserver.observe(appShell, {
                attributes: true,
                attributeFilter: ["data-theme", "class"],
            });
        }
        signal?.addEventListener("abort", () => themeObserver.disconnect(), {
            once: true,
        });
        window.addEventListener("cognis:themechange", syncJitsiTheme, {
            signal: bindSignal,
        });
        window.addEventListener("storage", syncJitsiTheme, {
            signal: bindSignal,
        });
        window.addEventListener(
            "beforeunload",
            (event) => {
                if (!isMeetingActive() || canNavigateDuringMeeting()) return;
                event.preventDefault();
                event.returnValue = "";
            },
            { signal: bindSignal },
        );
        window.addEventListener(
            "click",
            (event) => {
                if (!isMeetingActive() || canNavigateDuringMeeting()) return;
                const target = event.target;
                if (!(target instanceof Element)) return;
                const linkElement = target.closest("a[href]");
                if (!(linkElement instanceof HTMLAnchorElement)) return;
                const href = String(linkElement.getAttribute("href") ?? "");
                if (!href || href.startsWith("#")) return;
                const targetUrl = new URL(
                    linkElement.href,
                    window.location.origin,
                );
                if (targetUrl.origin !== window.location.origin) return;
                const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
                const nextPath = `${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`;
                if (currentPath === nextPath) return;
                event.preventDefault();
                event.stopPropagation();
                showToast(
                    i18n.translate("module.jitsi.meet.overlay.leave.blocked"),
                    {
                        variant: "warning",
                    },
                );
            },
            { capture: true, signal: bindSignal },
        );
        window.addEventListener(
            "popstate",
            () => {
                if (!isMeetingActive() || canNavigateDuringMeeting()) return;
                history.pushState(history.state, "", window.location.href);
                showToast(
                    i18n.translate("module.jitsi.meet.overlay.leave.blocked"),
                    {
                        variant: "warning",
                    },
                );
            },
            { signal: bindSignal },
        );
        if (authButton instanceof HTMLButtonElement) {
            authButton.addEventListener(
                "click",
                async () => {
                    if (!state.meeting?.id) return;
                    deferAloneParticipantPrompt();
                    await apiFetch(
                        "/api/v1/modules/jitsi-meet/meetings/auth-start",
                        {
                            method: "POST",
                            headers: {
                                "content-type": "application/json",
                            },
                            body: JSON.stringify({
                                meetingId: state.meeting.id,
                            }),
                        },
                    );
                    updateOverlay({
                        message: i18n.translate(
                            "module.jitsi.meet.overlay.auth.in.progress",
                        ),
                        showAuth: true,
                        visible: true,
                    });
                    window.open(
                        buildMeetingJoinUrl(
                            state.meeting.meetingUrl,
                            state.currentProfile,
                            state.meetingSubject,
                        ),
                        "_blank",
                        "noopener,noreferrer",
                    );
                },
                { signal: bindSignal },
            );
        }
        const leaveAloneButton = query("#jitsi-leave-alone-btn");
        const remainAloneButton = query("#jitsi-remain-alone-btn");
        if (leaveAloneButton instanceof HTMLButtonElement) {
            leaveAloneButton.addEventListener(
                "click",
                async () => {
                    state.alonePromptMeetingId = "";
                    state.alonePromptDismissedMeetingId = "";
                    await resetMeetingState({
                        overlayMessageKey:
                            "module.jitsi.meet.overlay.meeting.left",
                    });
                },
                { signal: bindSignal },
            );
        }
        if (remainAloneButton instanceof HTMLButtonElement) {
            remainAloneButton.addEventListener(
                "click",
                () => {
                    state.alonePromptDismissedMeetingId =
                        state.meeting?.id ?? "";
                    state.alonePromptMeetingId = "";
                    updateOverlay({
                        message: i18n.translate(
                            "module.jitsi.meet.overlay.in.meeting",
                        ),
                        canStart: false,
                        showAuth: false,
                        showReclaim: false,
                        showAlonePrompt: false,
                        visible: false,
                    });
                },
                { signal: bindSignal },
            );
        }
        if (reclaimButton instanceof HTMLButtonElement) {
            reclaimButton.addEventListener(
                "click",
                async () => {
                    if (!state.meeting?.id) return;
                    await apiFetch(
                        "/api/v1/modules/jitsi-meet/meetings/reclaim",
                        {
                            method: "POST",
                            headers: {
                                "content-type": "application/json",
                            },
                            body: JSON.stringify({
                                meetingId: state.meeting.id,
                                sessionId: state.sessionId,
                            }),
                        },
                    );
                    updateOverlay({
                        message: i18n.translate(
                            "module.jitsi.meet.overlay.reclaim.done",
                        ),
                        showReclaim: false,
                        visible: true,
                    });
                    await openMeetingEmbed();
                    ensureMeetingTracking();
                    void loadActiveMeetings({ resolveRequested: false });
                },
                { signal: bindSignal },
            );
        }
        if (
            chatForm instanceof HTMLFormElement &&
            chatInput instanceof HTMLTextAreaElement
        ) {
            chatInput.addEventListener(
                "keydown",
                (event) => {
                    if (
                        event.key !== "Enter" ||
                        event.shiftKey ||
                        event.isComposing
                    ) {
                        return;
                    }
                    event.preventDefault();
                    chatForm.requestSubmit();
                },
                { signal: bindSignal },
            );
            chatForm.addEventListener(
                "submit",
                async (event) => {
                    event.preventDefault();
                    const roomId = state.chatRoomId;
                    if (!roomId) return;
                    const messageText = chatInput.value.trim();
                    if (!messageText) return;
                    const roomKey = await getChatRoomKey(roomId);
                    if (!roomKey) return;
                    const encrypted = await encryptChatMessage(
                        messageText,
                        roomKey,
                    );
                    const response = await messagesClient().sendRoomMessage(
                        roomId,
                        {
                            ...encrypted,
                            contentType: "text/plain",
                            accessToken: state.shareAccessToken || undefined,
                            suppressAccessDeniedEvent: true,
                        },
                    );
                    if (!response.ok) {
                        showToast(
                            i18n.translate(
                                "module.jitsi.meet.chat.send.failed",
                            ),
                            {
                                variant: "error",
                            },
                        );
                        return;
                    }
                    chatInput.value = "";
                    await refreshChatAfterSend();
                },
                { signal: bindSignal },
            );
        }
        renderParticipants();
    };
}

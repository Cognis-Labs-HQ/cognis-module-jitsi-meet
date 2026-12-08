import { logUi } from "../reuse/feedback.js";
import { messagesClient } from "../reuse/gateway-clients.js";
import { deactivateMeetingChatState } from "./chat-state.js";
import { showToast } from "../reuse/feedback.js";
import { importReuseModule, uiCtx } from "../reuse/resources.js";
import { TEXT_ENCODER, CHAT_REFRESH_INTERVAL_MS } from "../constants.js";

import {
    createChatParticipantAvatarButton,
    normalizeChatRoomId,
    resolveMeetingChatRoomId,
} from "../jitsi-helpers.js";
import { hydrateProfileAvatars } from "./profile-avatars.js";

const [
    { bytesToHex, hexToBytes },
    { escapeHtml },
    { renderMarkdown },
    { formatTime },
    { normalizeUsername },
] = await Promise.all([
    importReuseModule("crypto-utils.js"),
    importReuseModule("escape-html.js"),
    importReuseModule("markdown-renderer.js"),
    importReuseModule("timestamp.js"),
    importReuseModule("value-normalizers.js"),
]);

export function createChatHandlers({
    root,
    state,
    i18n,
    apiFetch,
    messageReactions,
    loadChatRoomKey,
}) {
    async function getChatRoomKey(roomId) {
        if (!roomId) return null;
        if (state.chatRoomKey && state.chatRoomId === roomId) {
            return state.chatRoomKey;
        }
        if (typeof loadChatRoomKey !== "function") return null;
        const roomKey = await loadChatRoomKey(roomId, {
            recoverMissing: true,
            accessToken: state.shareAccessToken,
        }).catch((error) => {
            if (!state.shareAccessToken) throw error;
            void logUi("error", "jitsi_guest_chat_key_load_failed", {
                component: "module:jitsi-meet",
                operation: "loadGuestChatKey",
                roomId,
                errorName: error?.name,
            });
            showToast(i18n.t("module.jitsi.meet.chat.unavailable"), {
                variant: "error",
            });
            return null;
        });
        if (state.chatRoomId !== roomId) return null;
        state.chatRoomKey = roomKey;
        return roomKey;
    }

    async function decryptChatMessage(message, key) {
        if (!key) return null;
        const initializationVectorHex = String(message?.iv ?? "").trim();
        const cipherHex = String(message?.ciphertext ?? "").trim();
        const authTag = String(message?.authTag ?? "").trim();
        if (!initializationVectorHex || !cipherHex) return null;
        try {
            const decrypted = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: hexToBytes(initializationVectorHex) },
                key,
                hexToBytes(`${cipherHex}${authTag}`),
            );
            return new TextDecoder().decode(decrypted);
        } catch {
            return null;
        }
    }

    async function encryptChatMessage(text, key) {
        const initializationVector = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv: initializationVector },
            key,
            TEXT_ENCODER.encode(text),
        );
        return {
            iv: bytesToHex(initializationVector),
            ciphertext: bytesToHex(new Uint8Array(encrypted)),
        };
    }

    function renderChatMessages(messages) {
        const chatThread = root.querySelector("#jitsi-chat-thread");
        if (!(chatThread instanceof HTMLElement)) return;
        messageReactions.hideReactionHoverPopup();
        if (!Array.isArray(messages) || messages.length === 0) {
            chatThread.innerHTML = `<p class="jitsi-chat-empty">${escapeHtml(i18n.t("module.jitsi.meet.chat.empty"))}</p>`;
            return;
        }
        chatThread.innerHTML = messages
            .map((message) => {
                const isOwn =
                    String(message?.senderId ?? "") ===
                    String(localStorage.getItem("cognis_account") ?? "");
                const messageClass = isOwn
                    ? "jitsi-chat-message jitsi-chat-message-own"
                    : "jitsi-chat-message";
                const sender =
                    String(message?.senderDisplayName ?? "").trim() ||
                    String(message?.senderHandle ?? "").trim() ||
                    (String(message?.senderId ?? "").startsWith("share:")
                        ? i18n.t("module.jitsi.meet.chat.guest")
                        : String(message?.senderId ?? "").trim()) ||
                    i18n.t("ui.reuse.unknown");
                const createdAt = String(message?.createdAt ?? "").trim();
                const safeTime = formatTime(createdAt, "");
                const body = renderMarkdown(
                    String(message?.text ?? i18n.t("ui.reuse.unknown")),
                    { softBreaks: true },
                );
                return `<article class="${messageClass}">
          <header class="jitsi-chat-message-head">
            <strong>${escapeHtml(sender)}</strong>
            <time>${escapeHtml(safeTime)}</time>
          </header>
          <div class="jitsi-chat-message-body">${body}</div>
          ${messageReactions.renderReactionRow(message)}
        </article>`;
            })
            .join("");
    }

    async function toggleReaction(roomId, messageId, emoji) {
        await messageReactions.toggleReaction(roomId, messageId, emoji);
    }

    async function openEmojiPickerPopup(roomId, messageId) {
        await messageReactions.openEmojiPickerPopup(roomId, messageId);
    }

    function clearCognisChatThread() {
        const chatThread = root.querySelector("#jitsi-chat-thread");
        if (chatThread instanceof HTMLElement) {
            chatThread.replaceChildren();
        }
    }

    function setCognisChatReady(ready) {
        const chatPane = root.querySelector(".jitsi-chat-pane");
        const chatThread = root.querySelector("#jitsi-chat-thread");
        const chatForm = root.querySelector("#jitsi-chat-form");
        const chatInput = root.querySelector("#jitsi-chat-input");
        if (chatPane instanceof HTMLElement) {
            chatPane.classList.toggle("jitsi-chat-disabled", !ready);
            chatPane.setAttribute("aria-disabled", String(!ready));
        }
        if (chatThread instanceof HTMLElement) {
            chatThread.setAttribute("aria-busy", String(!ready));
        }
        if (chatForm instanceof HTMLFormElement) {
            chatForm.hidden = !ready;
        }
        if (chatInput instanceof HTMLTextAreaElement) {
            chatInput.disabled = !ready;
        }
    }

    function stopCognisChatPolling() {
        if (state.chatRefreshTimer === null) return;
        clearInterval(state.chatRefreshTimer);
        state.chatRefreshTimer = null;
    }

    function deactivateMeetingChat() {
        deactivateMeetingChatState(state, stopCognisChatPolling);
        renderChatParticipantStrip();
        setCognisChatReady(false);
        clearCognisChatThread();
    }

    function applyActiveChatRoom(roomId) {
        if (state.chatRoomId === roomId) return;
        state.chatRoomId = roomId;
        state.chatRoomKey = null;
        stopCognisChatPolling();
    }

    function resolveParticipantChatEntries() {
        if (!state.meeting?.id) return [];
        if (state.shareAccessToken && state.chatParticipantEntries.length > 0) {
            return state.chatParticipantEntries;
        }
        const localHandle = normalizeUsername(
            state.currentProfile?.handle ?? "",
        );
        return Array.from(
            new Set(
                state.lastMeetingParticipants
                    .map((entry) => normalizeUsername(entry))
                    .filter(Boolean)
                    .filter((entry) => entry !== localHandle),
            ),
        )
            .map((username) => {
                const participant = state.allParticipants.find(
                    (entry) => normalizeUsername(entry?.username) === username,
                );
                return {
                    username,
                    displayName: participant?.displayName || username,
                    avatarKey: participant?.avatarKey ?? null,
                };
            })
            .sort((left, right) => left.username.localeCompare(right.username));
    }

    function renderChatParticipantStrip() {
        const strip = root.querySelector("#jitsi-chat-participant-strip");
        const returnButton = root.querySelector("#jitsi-chat-return-btn");
        const heading = root.querySelector("#jitsi-chat-heading");
        if (!(strip instanceof HTMLElement)) {
            return;
        }
        const entries = resolveParticipantChatEntries();
        const privateParticipant = entries.find(
            (entry) => entry.username === state.privateChatUsername,
        );
        if (heading instanceof HTMLElement) {
            if (state.chatMode === "private" && privateParticipant) {
                const privateHeadingTemplate = i18n.t(
                    "module.jitsi.meet.chat.heading.private",
                );
                heading.textContent = privateHeadingTemplate.replace(
                    "{{displayName}}",
                    privateParticipant.displayName,
                );
            } else {
                heading.textContent = i18n.t("module.jitsi.meet.chat.heading");
            }
        }
        strip.hidden = entries.length === 0;
        strip.replaceChildren(
            ...entries.map((entry) =>
                createChatParticipantAvatarButton({
                    ...entry,
                    selected:
                        state.chatMode === "private" &&
                        state.privateChatUsername === entry.username,
                }),
            ),
        );
        void hydrateProfileAvatars(strip).catch((error) =>
            logUi(
                "error",
                "[jitsi-meet] chat participant hydration failed:",
                error,
            ),
        );
        if (returnButton instanceof HTMLButtonElement) {
            returnButton.hidden =
                state.chatMode !== "private" || !state.lastMeetingChatRoomId;
            returnButton.disabled = !state.lastMeetingChatRoomId;
        }
    }

    async function refreshCognisChat() {
        if (uiCtx.capabilities.get("keyring:isAccessSuppressed")?.() === true)
            return;
        const roomId = state.chatRoomId;
        if (!roomId) {
            setCognisChatReady(false);
            clearCognisChatThread();
            return;
        }
        const roomKey = await getChatRoomKey(roomId);
        if (!roomKey) {
            setCognisChatReady(false);
            clearCognisChatThread();
            return;
        }
        const response = await messagesClient().listRoomMessages(roomId, {
            accessToken: state.shareAccessToken || undefined,
            suppressAccessDeniedEvent: true,
        });
        if (!response.ok) {
            setCognisChatReady(false);
            clearCognisChatThread();
            return;
        }
        const payload = await response.json().catch(() => ({ data: [] }));
        const ordered = Array.isArray(payload?.data)
            ? payload.data
                  .slice()
                  .reverse()
                  .filter(
                      (message) =>
                          message?.contentType !==
                          "application/vnd.cognis.room-event+json",
                  )
            : [];
        const decoded = await Promise.all(
            ordered.map(async (message) => ({
                ...message,
                text: await decryptChatMessage(message, roomKey),
            })),
        );
        renderChatMessages(decoded);
        setCognisChatReady(true);
    }

    function startCognisChatPolling() {
        if (uiCtx.capabilities.get("keyring:isAccessSuppressed")?.() === true)
            return;
        if (!state.chatRoomId || state.chatRefreshTimer !== null) return;
        state.chatRefreshTimer = setInterval(() => {
            void refreshCognisChat();
        }, CHAT_REFRESH_INTERVAL_MS);
    }

    function handleKeyringAccessState(event) {
        if (event.detail?.suppressed === true) {
            stopCognisChatPolling();
            return;
        }
        startCognisChatPolling();
    }

    window.addEventListener(
        "cognis:keyring-access-state",
        handleKeyringAccessState,
    );

    function cleanupChatHandlers() {
        window.removeEventListener(
            "cognis:keyring-access-state",
            handleKeyringAccessState,
        );
        stopCognisChatPolling();
    }

    async function activateMeetingChat() {
        state.chatMode = "meeting";
        state.privateChatUsername = "";
        applyActiveChatRoom(state.lastMeetingChatRoomId);
        renderChatParticipantStrip();
        await refreshCognisChat();
        startCognisChatPolling();
    }

    async function activatePrivateChatForParticipant(username) {
        const normalizedUsername = normalizeUsername(username);
        if (!normalizedUsername) {
            void logUi(
                "warn",
                "[jitsi-meet] invalid participant username for private chat",
                {
                    operation: "open_private_chat",
                    rawUsername: username,
                },
            );
            showToast(
                i18n.t("module.jitsi.meet.chat.private.open.unavailable"),
                {
                    variant: "warning",
                },
            );
            return;
        }
        const response = await messagesClient().openPrivateRoom({
            handles: [normalizedUsername],
        });
        if (!response.ok) {
            const payload = await response.json().catch(() => null);
            const errorCode = String(payload?.error?.code ?? "").trim();
            const errorMessageKey =
                response.status === 401 ||
                response.status === 403 ||
                errorCode === "forbidden"
                    ? "module.jitsi.meet.chat.private.open.forbidden"
                    : "module.jitsi.meet.chat.private.open.unavailable";
            void logUi(
                "error",
                "[jitsi-meet] failed to open private chat room",
                {
                    operation: "open_private_chat",
                    targetUsername: normalizedUsername,
                    status: response.status,
                    errorCode,
                    errorMessage:
                        typeof payload?.error?.message === "string"
                            ? payload.error.message
                            : null,
                },
            );
            showToast(i18n.t(errorMessageKey), {
                variant: "error",
            });
            return;
        }
        const payload = await response.json().catch(() => ({ data: null }));
        const roomId = normalizeChatRoomId(payload?.data?.id);
        if (!roomId) {
            void logUi(
                "error",
                "[jitsi-meet] private chat room response missing room id",
                {
                    operation: "open_private_chat",
                    targetUsername: normalizedUsername,
                    payload,
                },
            );
            showToast(
                i18n.t("module.jitsi.meet.chat.private.open.invalid.response"),
                {
                    variant: "error",
                },
            );
            return;
        }
        state.chatMode = "private";
        state.privateChatUsername = normalizedUsername;
        applyActiveChatRoom(roomId);
        renderChatParticipantStrip();
        await refreshCognisChat();
        startCognisChatPolling();
    }

    async function updateCognisChat() {
        const meetingChatRoomId = resolveMeetingChatRoomId(state.meeting);
        if (meetingChatRoomId) {
            state.lastMeetingChatRoomId = meetingChatRoomId;
        } else if (state.meeting?.id) {
            state.lastMeetingChatRoomId = "";
        }
        const visibleParticipants = state.jitsiConferenceJoined
            ? state.meeting?.activeParticipants
            : state.meeting?.participants;
        if (Array.isArray(visibleParticipants)) {
            state.lastMeetingParticipants = visibleParticipants.slice();
        }
        if (state.chatMode !== "private") {
            applyActiveChatRoom(state.lastMeetingChatRoomId);
        }
        renderChatParticipantStrip();
        await refreshCognisChat();
        startCognisChatPolling();
    }

    return {
        activateMeetingChat,
        activatePrivateChatForParticipant,
        cleanupChatHandlers,
        deactivateMeetingChat,
        encryptChatMessage,
        getChatRoomKey,
        openEmojiPickerPopup,
        refreshCognisChat,
        startCognisChatPolling,
        stopCognisChatPolling,
        toggleReaction,
        updateCognisChat,
    };
}

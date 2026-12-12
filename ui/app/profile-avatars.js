import { uiCtx } from "../reuse/resources.js";

function profileAvatarRenderer() {
    const renderer = uiCtx.capabilities.get("ui:profileAvatarRenderer");
    if (!renderer) {
        throw new Error("Profile avatar capability unavailable");
    }
    return renderer;
}

export function buildProfileAvatarMarkup(options) {
    return profileAvatarRenderer().buildMarkup(options);
}

export function getProfileInitials(label) {
    return profileAvatarRenderer().getInitials(label);
}

export function getProfileInitialsColor(seed) {
    return profileAvatarRenderer().getInitialsColor(seed);
}

// The conference iframe needs an image URL for the host's initials avatar.
export function buildConferenceInitialsAvatar(label, colorSeed) {
    const canvas = globalThis.document?.createElement("canvas");
    if (!canvas) return "";
    const avatarSize = 96;
    const resolutionScale = 4;
    canvas.width = avatarSize * resolutionScale;
    canvas.height = avatarSize * resolutionScale;
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.scale(resolutionScale, resolutionScale);
    context.fillStyle = getProfileInitialsColor(colorSeed || label);
    context.fillRect(0, 0, avatarSize, avatarSize);
    context.fillStyle = "#fff";
    context.font = "bold 44px system-ui";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(getProfileInitials(label), avatarSize / 2, avatarSize / 2);
    return canvas.toDataURL("image/png");
}

export function handleProfileAvatarError(event) {
    return profileAvatarRenderer().handleError(event);
}

export async function hydrateProfileAvatars(container) {
    const ensureProvidersLoaded = uiCtx.capabilities.get(
        "ui:ensureProvidersLoaded",
    );
    if (typeof ensureProvidersLoaded === "function") {
        await ensureProvidersLoaded();
    }
    await profileAvatarRenderer().hydrate(container);
    const availabilityRenderer = uiCtx.capabilities.get(
        "ui:availabilityRenderer",
    );
    if (typeof availabilityRenderer?.refresh === "function") {
        await availabilityRenderer.refresh(container);
    }
}

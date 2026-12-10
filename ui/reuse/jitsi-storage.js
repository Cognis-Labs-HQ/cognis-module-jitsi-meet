const JITSI_STORAGE_KEY = "jitsiLocalStorage";
const JITSI_SETTINGS_KEY = "features/base/settings";

function parseSettings(serialized) {
    const value = JSON.parse(serialized || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
}

export function clearJitsiAuthenticationSession(storage, guestProfile) {
    let serializedSettings;
    try {
        serializedSettings = storage?.getItem?.(JITSI_STORAGE_KEY);
    } catch {
        return { cleared: false, malformed: false, unavailable: true };
    }
    let settings;
    let malformed = false;
    try {
        settings = parseSettings(serializedSettings);
    } catch {
        if (!guestProfile)
            return { cleared: false, malformed: true, unavailable: false };
        settings = {};
        malformed = true;
    }

    const cleared = Object.hasOwn(settings, "sessionId");
    if (!cleared && !guestProfile)
        return { cleared: false, malformed: false, unavailable: false };
    delete settings.sessionId;

    if (guestProfile) {
        // Jitsi reads avatarURL from persisted Redux settings before it joins.
        // Its userInfo URL options populate the display name and email only.
        let profileSettings;
        try {
            profileSettings = parseSettings(settings[JITSI_SETTINGS_KEY]);
        } catch {
            profileSettings = {};
            malformed = true;
        }
        delete settings.displayname;
        delete settings.email;
        delete profileSettings.displayName;
        delete profileSettings.email;
        profileSettings.avatarURL = guestProfile.avatarUrl ?? "";
        settings[JITSI_SETTINGS_KEY] = JSON.stringify(profileSettings);
    }

    try {
        storage?.setItem(JITSI_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        return { cleared: false, malformed, unavailable: true };
    }
    return { cleared, malformed, unavailable: false };
}

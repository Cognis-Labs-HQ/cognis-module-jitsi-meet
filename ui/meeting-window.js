export function floatMeetingWindow(
    frame,
    overlay,
    makeFloatingWindow,
    options,
) {
    const release = makeFloatingWindow(frame, {
        ...options,
        portal: false,
        topLayer: true,
    });
    frame.append(overlay);
    return release;
}

export function enableMeetingResizePractice({ target, signal }) {
    const button = target.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "jitsi-pip-resize btn-neutral";
    button.textContent = target.dataset.resizeLabel;
    let original = null;

    button.addEventListener(
        "click",
        () => {
            if (original) {
                Object.assign(target.style, original);
                original = null;
                button.textContent = target.dataset.resizeLabel;
                return;
            }
            const { width, height } = target.getBoundingClientRect();
            const viewport = target.ownerDocument.defaultView;
            const minimum = viewport.getComputedStyle(target);
            const canShrink =
                width > Number.parseFloat(minimum.minWidth) + 1 ||
                height > Number.parseFloat(minimum.minHeight) + 1;
            const scale =
                canShrink &&
                (width > viewport.innerWidth * 0.6 ||
                    height > viewport.innerHeight * 0.6)
                    ? 0.8
                    : 1.25;
            const { left, top } = target.style;
            original = {
                width: target.style.width,
                height: target.style.height,
                left,
                top,
            };
            target.style.width = `${Math.round(width * scale)}px`;
            target.style.height = `${Math.round(height * scale)}px`;
            // Leave room for the tutorial controls below the resized window.
            const bounds = target.getBoundingClientRect();
            const availableTop = viewport.innerHeight - bounds.height - 96;
            target.style.top = `${Math.max(0, Math.min(bounds.top, availableTop))}px`;
            button.textContent = target.dataset.restoreLabel;
        },
        { signal },
    );
    target.append(button);
    return () => button.remove();
}

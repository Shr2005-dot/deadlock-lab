import * as React from "react";

/**
 * Decide whether a keydown should act as the app-wide Space shortcut
 * (play/pause). Guards:
 * - only the Space key, never auto-repeat, never with Ctrl/Meta/Alt
 *   (so browser/OS shortcuts keep working),
 * - never while typing in an input, textarea, select, or editable
 *   element (Space must remain a character there).
 */
export function isSpaceShortcut(e: KeyboardEvent): boolean {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.code !== "Space" && e.key !== " ") return false;
  const target = e.target as HTMLElement | null;
  if (target) {
    const tag = target.tagName;
    const editableAttr = target.getAttribute?.("contenteditable");
    if (
      tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
      target.isContentEditable || editableAttr === "true" || editableAttr === ""
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Register the Space = play/pause shortcut for the current view.
 *
 * Space activates a focused button on *keyup* (native click), so we also
 * suppress the keyup default for a keydown we handled — otherwise
 * pressing Space with the Play button focused would toggle twice.
 */
export function useSpacePlaybackShortcut(onToggle: () => void): void {
  const toggleRef = React.useRef(onToggle);
  toggleRef.current = onToggle;

  React.useEffect(() => {
    let handledSpaceDown = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isSpaceShortcut(e)) return;
      e.preventDefault();
      handledSpaceDown = true;
      toggleRef.current();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!handledSpaceDown) return;
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        handledSpaceDown = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);
}

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { isSpaceShortcut, useSpacePlaybackShortcut } from "./keyboard";

afterEach(() => cleanup());

function spaceEvent(target?: HTMLElement, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true, ...init });
  if (target) Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("isSpaceShortcut", () => {
  it("accepts a plain Space press", () => {
    expect(isSpaceShortcut(spaceEvent())).toBe(true);
  });

  it("rejects other keys, repeats, and modifier combos", () => {
    expect(isSpaceShortcut(new KeyboardEvent("keydown", { code: "Enter", key: "Enter" }))).toBe(false);
    expect(isSpaceShortcut(spaceEvent(undefined, { repeat: true }))).toBe(false);
    expect(isSpaceShortcut(spaceEvent(undefined, { ctrlKey: true }))).toBe(false);
    expect(isSpaceShortcut(spaceEvent(undefined, { metaKey: true }))).toBe(false);
    expect(isSpaceShortcut(spaceEvent(undefined, { altKey: true }))).toBe(false);
  });

  it("never hijacks Space while typing in form fields", () => {
    for (const tag of ["input", "textarea", "select"] as const) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      expect(isSpaceShortcut(spaceEvent(el))).toBe(false);
      el.remove();
    }
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    expect(isSpaceShortcut(spaceEvent(editable))).toBe(false);
    editable.remove();
  });
});

describe("useSpacePlaybackShortcut", () => {
  it("toggles once per Space press and prevents the default scroll", () => {
    const onToggle = vi.fn();
    renderHook(() => useSpacePlaybackShortcut(onToggle));

    const down = new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true, cancelable: true });
    window.dispatchEvent(down);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(down.defaultPrevented).toBe(true);

    // keyup is also swallowed so a focused button cannot re-fire a click.
    const up = new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true, cancelable: true });
    window.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("ignores Space originating from an input", () => {
    const onToggle = vi.fn();
    renderHook(() => useSpacePlaybackShortcut(onToggle));
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
    });
    expect(onToggle).not.toHaveBeenCalled();
    input.remove();
  });

  it("stops listening after unmount", () => {
    const onToggle = vi.fn();
    const { unmount } = renderHook(() => useSpacePlaybackShortcut(onToggle));
    unmount();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
    expect(onToggle).not.toHaveBeenCalled();
  });
});

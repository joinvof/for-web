import { createSignal, onCleanup, onMount } from "solid-js";

/**
 * Wait this long after a text box loses focus, so nothing moves under a
 * finger that is tapping Send
 */
const SETTLE_MS = 200;

/**
 * Height change that can only be an on-screen keyboard
 */
const KEYBOARD_MIN_PX = 120;

/**
 * Input types which don't bring up a keyboard
 */
const NOT_TEXT = ["button", "checkbox", "color", "file", "radio", "range"];

/**
 * Whether an element takes typed text
 */
export function takesText(target: EventTarget | null) {
  if (target instanceof HTMLInputElement)
    return !NOT_TEXT.includes(target.type);
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * VOF: whether the member is typing on a phone. Closing the keyboard with the
 * phone's back button leaves the text box focused, so the keyboard itself is
 * watched as well.
 */
export function useTyping() {
  const [typing, setTyping] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const set = (value: boolean) => {
    clearTimeout(timer);
    if (value) setTyping(true);
    else timer = setTimeout(() => setTyping(false), SETTLE_MS);
  };

  onMount(() => {
    const events = new AbortController();
    const options = { signal: events.signal };

    // composedPath sees inside the web components used for text fields
    const onFocus = (e: Event) => takesText(e.composedPath()[0]);
    document.addEventListener(
      "focusin",
      (e) => onFocus(e) && set(true),
      options,
    );
    document.addEventListener(
      "focusout",
      (e) => onFocus(e) && set(false),
      options,
    );

    const viewport = window.visualViewport;
    let width = viewport?.width;
    let height = viewport?.height;
    viewport?.addEventListener(
      "resize",
      () => {
        const change = viewport.height - height!;
        // a different width means the phone was turned, not a keyboard
        const turned = viewport.width !== width;
        width = viewport.width;
        height = viewport.height;
        if (!turned && change > KEYBOARD_MIN_PX) set(false);
        if (!turned && change < -KEYBOARD_MIN_PX) set(true);
      },
      options,
    );

    // installed app on Android: the keyboard covers the page, no resize
    const keyboard = navigator.virtualKeyboard as
      | (EventTarget & { boundingRect: DOMRect })
      | undefined;
    keyboard?.addEventListener?.(
      "geometrychange",
      () => set(keyboard.boundingRect.height > 0),
      options,
    );

    onCleanup(() => {
      clearTimeout(timer);
      events.abort();
    });
  });

  return typing;
}

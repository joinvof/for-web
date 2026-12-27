import { Show, createSignal } from "solid-js";

import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import { symbolSize } from "@revolt/ui";

import MdRefresh from "@material-symbols/svg-400/outlined/refresh.svg?component-solid";

import { applyUpdate, updateReady } from "../serviceWorkerInterface";

/**
 * "New version, tap to update" across the top of the app. Updating reloads the
 * page, which would hang up a call, so it waits until the call is over.
 */
export function UpdateBar() {
  const voice = useVoice();
  const [updating, setUpdating] = createSignal(false);

  function update() {
    setUpdating(true);
    void applyUpdate();
  }

  return (
    <Show when={updateReady() && !voice.room()}>
      <Bar type="button" disabled={updating()} onClick={update}>
        <MdRefresh {...symbolSize(20)} />
        {updating() ? "Updating…" : "New version, tap to update"}
      </Bar>
    </Show>
  );
}

const Bar = styled("button", {
  base: {
    flexShrink: 0,
    minHeight: "44px",
    // the app is two screens wide while the phone menu is open
    width: "100%",
    maxWidth: "100vw",

    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "center",
    justifyContent: "center",

    border: "none",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "16px",
    fontWeight: 600,

    color: "var(--md-sys-color-on-primary)",
    fill: "var(--md-sys-color-on-primary)",
    background: "var(--md-sys-color-primary)",

    _disabled: {
      cursor: "default",
    },
    _focusVisible: {
      outline: "2px solid var(--md-sys-color-on-primary)",
      outlineOffset: "-4px",
    },
  },
});

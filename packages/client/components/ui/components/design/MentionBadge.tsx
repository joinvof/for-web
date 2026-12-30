import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

/**
 * VOF: someone tagged or answered the member here. An @ like Telegram's, with
 * the number behind it when there is more than one.
 */
export function MentionBadge(props: { count: number }) {
  const { t } = useLingui();

  return (
    <Base role="img" aria-label={t`Someone tagged or answered you`}>
      <span>@</span>
      <Show when={props.count > 1}>
        <span>{props.count > 99 ? "99+" : props.count}</span>
      </Show>
    </Base>
  );
}

const Base = styled("span", {
  base: {
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    minWidth: "20px",
    height: "20px",
    padding: "0 5px",
    borderRadius: "10px",
    fontSize: "12px",
    fontWeight: 700,
    lineHeight: "20px",
    whiteSpace: "nowrap",
    // the selected tab recolours the text inside it
    "&, & span": { color: "var(--md-sys-color-on-error) !important" },
    background: "var(--md-sys-color-error)",
  },
});

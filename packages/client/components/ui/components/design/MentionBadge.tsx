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

/**
 * VOF: posts of the member here got new reactions
 */
export function HeartBadge() {
  const { t } = useLingui();

  return (
    <Heart role="img" aria-label={t`New reactions to your posts`}>
      <HeartIcon size={18} />
    </Heart>
  );
}

export function HeartIcon(props: { size: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      style={{ display: "block" }}
      aria-hidden="true"
    >
      <path
        fill="#FF4D67"
        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z"
      />
    </svg>
  );
}

const Heart = styled("span", { base: { display: "block" } });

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

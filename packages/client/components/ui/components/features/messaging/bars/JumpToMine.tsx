import { JSX, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { HeartIcon } from "../../../design/MentionBadge";
import { Ripple } from "../../../design/Ripple";

interface Props {
  /**
   * Messages that tag or answer the member and weren't on screen yet
   */
  mentions: number;

  /**
   * The member's own posts with reactions they haven't seen
   */
  hearts: number;

  onMention: () => void;
  onHeart: () => void;
}

/**
 * VOF: round buttons over the chat, like Telegram's: an @ that goes to the next
 * message for the member, and a heart that goes to their next post with new
 * reactions
 */
export function JumpToMine(props: Props) {
  const { t } = useLingui();

  return (
    <Show when={props.mentions || props.hearts}>
      <Buttons>
        <Show when={props.hearts}>
          <Jump
            label={t`Go to your post with new reactions`}
            count={props.hearts}
            onClick={props.onHeart}
          >
            <HeartIcon size={24} />
          </Jump>
        </Show>
        <Show when={props.mentions}>
          <Jump
            label={t`Go to the message for you`}
            count={props.mentions}
            onClick={props.onMention}
          >
            @
          </Jump>
        </Show>
      </Buttons>
    </Show>
  );
}

function Jump(props: {
  label: string;
  count: number;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <Button
      type="button"
      title={props.label}
      aria-label={props.label}
      // keeps the phone's keyboard as it is
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => props.onClick()}
    >
      <Ripple />
      {props.children}
      <Count>{props.count > 99 ? "99+" : props.count}</Count>
    </Button>
  );
}

/** Lets taps beside the button through to the messages */
const Buttons = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    // the count sits on top of its button
    gap: "18px",
    marginBottom: "var(--gap-md)",
    paddingInlineEnd: "var(--gap-md)",
    pointerEvents: "none",
  },
});

const Button = styled("button", {
  base: {
    // for <Ripple />:
    position: "relative",
    display: "grid",
    placeItems: "center",
    pointerEvents: "auto",
    width: "46px",
    height: "46px",
    borderRadius: "50%",
    border: "1px solid var(--md-sys-color-outline-variant)",
    cursor: "pointer",
    fontSize: "22px",
    fontWeight: 600,
    lineHeight: 1,
    color: "var(--md-sys-color-primary)",
    background: "var(--md-sys-color-surface-container-highest)",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.4)",
  },
});

const Count = styled("span", {
  base: {
    position: "absolute",
    top: "-11px",
    left: "50%",
    transform: "translateX(-50%)",
    minWidth: "20px",
    height: "20px",
    padding: "0 5px",
    borderRadius: "10px",
    fontSize: "12px",
    fontWeight: 700,
    lineHeight: "20px",
    color: "var(--md-sys-color-on-error)",
    background: "var(--md-sys-color-error)",
  },
});

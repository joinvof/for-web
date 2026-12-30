import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { Ripple } from "../../../design/Ripple";

/**
 * VOF: round @ button over the chat, like Telegram's. Each tap goes to the next
 * message that tags or answers the member.
 */
export function JumpToMention(props: { count: number; onClick: () => void }) {
  const { t } = useLingui();

  return (
    <Row>
      <Button
        type="button"
        title={t`Go to the message for you`}
        aria-label={t`Go to the message for you`}
        // keeps the phone's keyboard as it is
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => props.onClick()}
      >
        <Ripple />@<Count>{props.count > 99 ? "99+" : props.count}</Count>
      </Button>
    </Row>
  );
}

/** Lets taps beside the button through to the messages */
const Row = styled("div", {
  base: {
    display: "flex",
    justifyContent: "flex-end",
    marginBottom: "var(--gap-md)",
    paddingInlineEnd: "var(--gap-md)",
    pointerEvents: "none",
  },
});

const Button = styled("button", {
  base: {
    // for <Ripple />:
    position: "relative",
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

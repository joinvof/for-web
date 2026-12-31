import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { Button } from "@revolt/ui";

interface Props {
  /**
   * Email as typed
   */
  typed: string;

  /**
   * Email they most likely meant
   */
  meant: string;

  onUse: () => void;
  onKeep: () => void;
}

/**
 * VOF: asks about a likely typo in an email before it uses up a sign-up code
 */
export function EmailTypoPrompt(props: Props) {
  return (
    <Card
      role="alert"
      // on phones it can open out of view, above or below the keyboard
      ref={(el: HTMLDivElement) =>
        requestAnimationFrame(() =>
          el.scrollIntoView({ block: "nearest", behavior: "smooth" }),
        )
      }
    >
      <p>
        <Trans>
          Did you mean <strong>{props.meant}</strong>?
        </Trans>
      </p>
      <p>
        <Trans>
          You typed {props.typed}. We'll email you a link you need to get in, so
          this has to be right.
        </Trans>
      </p>
      <Button type="button" size="sm" onPress={props.onUse}>
        <Trans>Yes, fix it</Trans>
      </Button>
      <Button type="button" size="sm" variant="text" onPress={props.onKeep}>
        <Trans>No, what I typed is right</Trans>
      </Button>
    </Card>
  );
}

const Card = styled("div", {
  base: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "14px",
    borderRadius: "14px",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    border: "2px solid var(--md-sys-color-primary)",
    fontSize: "0.95rem",
    lineHeight: 1.45,
    overflowWrap: "anywhere",

    "& p": { margin: 0 },
    "& strong": { fontWeight: 700 },
  },
});

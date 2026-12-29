import { Accessor, Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";
import { decodeTime } from "ulid";

import { useTime } from "@revolt/i18n";
import { Ripple } from "@revolt/ui/components/design";
import { iconSize } from "@revolt/ui/components/utils";

import MdClose from "@material-design-icons/svg/filled/close.svg?component-solid";

import { FloatingIndicator } from "./FloatingIndicator";

interface Props {
  /**
   * The last Id of the message the user read
   */
  lastId: Accessor<string | undefined>;

  /**
   * Jump back to the last message
   */
  jumpBack: () => void;

  /**
   * Dismiss the message
   */
  dismiss: () => void;
}

/**
 * Component indicating to user there were new messages in chat
 */
export function NewMessages(props: Props) {
  // TODO: hook escape button

  const dayjs = useTime();

  /**
   * Remove the message
   */
  function onCancel(e: MouseEvent) {
    e.stopPropagation();
    props.dismiss();
  }

  return (
    <Show when={props.lastId()}>
      <FloatingIndicator position="top" onClick={props.jumpBack}>
        <Ripple />
        <Texts>
          <span class={css({ flexGrow: 1 })}>
            <Trans>
              New messages since {dayjs(decodeTime(props.lastId()!)).fromNow()}
            </Trans>
          </span>
          <span>
            <Trans>Jump to the beginning</Trans>
          </span>
        </Texts>
        <CancelIcon onClick={onCancel}>
          <MdClose {...iconSize(16)} />
        </CancelIcon>
      </FloatingIndicator>
    </Show>
  );
}

/**
 * VOF: one text above the other on phones, side by side elsewhere
 */
const Texts = styled("div", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
    gap: "var(--gap-md)",

    _phone: { flexDirection: "column", gap: "0" },
  },
});

const CancelIcon = styled("div", {
  base: {
    height: "16px",
  },
});

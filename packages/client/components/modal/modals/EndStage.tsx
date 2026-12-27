import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import { useVoice } from "@revolt/rtc";
import { Dialog, DialogProps } from "@revolt/ui";

import { Modals } from "../types";

/**
 * Modal to end the Live Stage show
 */
export function EndStageModal(
  props: DialogProps & Modals & { type: "end_stage" },
) {
  const voice = useVoice();

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>End the show?</Trans>}
      actions={[
        { text: <Trans>Cancel</Trans> },
        ...(props.leaving
          ? [
              {
                text: <Trans>Just leave</Trans>,
                onClick: () => voice.disconnect(),
              },
            ]
          : []),
        {
          text: <Trans>End for everyone</Trans>,
          onClick: () => voice.endStage(),
        },
      ]}
    >
      <Trans>Everyone leaves the Live Stage, and nobody can join again.</Trans>
      <Show when={props.leaving}>
        <br />
        <Trans>
          If you just leave, the show ends by itself after about 5 minutes
          unless you or another admin comes back.
        </Trans>
      </Show>
    </Dialog>
  );
}

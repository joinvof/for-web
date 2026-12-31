import { Trans } from "@lingui/solid/macro";

import { useVoice } from "@revolt/rtc";
import { Dialog, DialogProps } from "@revolt/ui";

import { Modals } from "../types";

/**
 * Modal to take someone out of the Live Stage show
 */
export function RemoveFromStageModal(
  props: DialogProps & Modals & { type: "remove_from_stage" },
) {
  const voice = useVoice();

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>Remove {props.name} from the show?</Trans>}
      actions={[
        { text: <Trans>Cancel</Trans> },
        {
          text: <Trans>Remove</Trans>,
          onClick: () => voice.stageAction("remove", props.userId),
        },
      ]}
    >
      <Trans>
        They leave the Live Stage and can't join again until the show ends or
        staff let them back in. They stay a member and can still write in the
        chat.
      </Trans>
    </Dialog>
  );
}

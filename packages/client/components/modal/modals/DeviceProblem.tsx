import { Match, Switch } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import { Dialog, DialogProps } from "@revolt/ui";

import { Modals } from "../types";

/**
 * Modal to explain why the microphone or camera didn't turn on
 */
export function DeviceProblemModal(
  props: DialogProps & Modals & { type: "device_problem" },
) {
  const mic = () => props.device === "microphone";

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={
        mic() ? (
          <Trans>Your microphone didn't turn on</Trans>
        ) : (
          <Trans>Your camera didn't turn on</Trans>
        )
      }
      actions={[{ text: <Trans>OK</Trans> }]}
    >
      <Switch>
        <Match when={props.problem === "blocked" && mic()}>
          <Trans>
            Your browser or device is blocking it. Tap the icon next to the web
            address, set Microphone to Allow, then reload the page. If that
            doesn't help, allow the microphone for your browser in your device's
            settings.
          </Trans>
        </Match>
        <Match when={props.problem === "blocked"}>
          <Trans>
            Your browser or device is blocking it. Tap the icon next to the web
            address, set Camera to Allow, then reload the page. If that doesn't
            help, allow the camera for your browser in your device's settings.
          </Trans>
        </Match>
        <Match when={props.problem === "missing"}>
          <Trans>
            We couldn't find one on this device. Plug it in, or pick another one
            under Settings, Voice.
          </Trans>
        </Match>
        <Match when={props.problem === "busy"}>
          <Trans>
            Another app may be using it, such as Zoom, Telegram or a phone call.
            Close that app, then try again.
          </Trans>
        </Match>
      </Switch>
    </Dialog>
  );
}

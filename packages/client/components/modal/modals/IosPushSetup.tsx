import { createSignal, onCleanup } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { Dialog, DialogProps, iconSize } from "@revolt/ui";

import MdNotifications from "@material-design-icons/svg/outlined/notifications.svg?component-solid";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * VOF: iPhones and iPads only allow push once the app is on the Home Screen,
 * so walk the member through adding it.
 *
 * Keep the steps in line with public/legal/guides/start.html#phone
 */
export function IosPushSetupModal(
  props: DialogProps & Modals & { type: "ios_push_setup" },
) {
  const { showError } = useModals();
  const [copied, setCopied] = createSignal(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(copyTimer));

  const isIPhone = /iphone|ipod/i.test(navigator.userAgent);
  const address = window.location.host;

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      showError(err);
    }
  }

  return (
    <Dialog
      icon={<MdNotifications {...iconSize(24)} />}
      show={props.show}
      onClose={props.onClose}
      title={
        isIPhone ? (
          <Trans>One more step for iPhone</Trans>
        ) : (
          <Trans>One more step for iPad</Trans>
        )
      }
      actions={[
        {
          text: (
            <>
              {copied() ? <Trans>Copied</Trans> : <Trans>Copy address</Trans>}
            </>
          ),
          onClick: () => {
            copyAddress();
            // keep the steps open
            return false;
          },
        },
        { text: <Trans>Got it</Trans> },
      ]}
    >
      <Trans>
        Notifications only work here once VOF is on your Home Screen.
      </Trans>
      <Steps>
        <li>
          <Trans>
            Open <strong>{address}</strong> in <strong>Safari</strong>.
          </Trans>
        </li>
        <li>
          <Trans>
            Tap the <strong>Share</strong> button (a square with an arrow
            pointing up). Don't see it? Tap the <strong>three lines</strong> to
            the left of the address first, or the <strong>three dots</strong> on
            older versions.
          </Trans>
        </li>
        <li>
          <Trans>
            Scroll down and tap <strong>Add to Home Screen</strong> (not in the
            list? Tap <strong>View More</strong> first), then{" "}
            <strong>Add</strong>. If you see <strong>Open as Web App</strong>,
            leave it on.
          </Trans>
        </li>
        <li>
          <Trans>Open VOF from the new icon and log in.</Trans>
        </li>
        <li>
          <Trans>
            Go to <strong>Settings</strong>, then <strong>Notifications</strong>
            , and turn on <strong>Enable Push Notifications</strong>.
          </Trans>
        </li>
      </Steps>
    </Dialog>
  );
}

const Steps = styled("ol", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    marginBlockStart: "12px",
    paddingInlineStart: "24px",
    listStyle: "decimal",

    "& strong": {
      fontWeight: 600,
      color: "var(--md-sys-color-on-surface)",
    },
  },
});

import { Show, createSignal, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { AgreeBox, fetchToAccept, sendAccepted } from "@revolt/auth";
import { useClient, useClientLifecycle } from "@revolt/client";
import { Button } from "@revolt/ui";

/**
 * VOF: asks members who joined before sign-up had the box to accept the Terms,
 * once. New members already did, so VOF Guard says there is nothing to ask.
 */
export function AcceptTerms() {
  const client = useClient();
  const { logout } = useClientLifecycle();
  const { t } = useLingui();
  const [ask, setAsk] = createSignal<"adult" | "teen">();
  const [ticked, setTicked] = createSignal(false);
  const [missed, setMissed] = createSignal(false);
  const [saving, setSaving] = createSignal(false);

  onMount(async () =>
    setAsk(
      await fetchToAccept(
        client().options.baseURL,
        client().authenticationHeader,
      ),
    ),
  );

  async function accept() {
    if (!ticked()) return setMissed(true);

    setSaving(true);
    try {
      await sendAccepted(
        client().options.baseURL,
        client().authenticationHeader,
        ask()!,
      );
    } catch (error) {
      // Our problem, not theirs: let them in, they are asked again next time
      console.error("Could not save that the Terms were accepted", error);
    }
    setAsk(undefined);
  }

  return (
    <Show when={ask()}>
      <Portal>
        {/* counts as part of the tour, so other prompts wait for it too */}
        <Backdrop data-vof-tour>
          <Panel
            role="dialog"
            aria-modal="true"
            aria-label={t`One quick thing`}
          >
            <Title>
              <Trans>One quick thing</Trans>
            </Title>
            <p>
              <Trans>
                We now ask everyone on VOF to confirm their age and accept our
                Terms. You only do this once.
              </Trans>
            </p>
            <AgreeBox
              teen={ask() === "teen"}
              onChange={(checked) => {
                setTicked(checked);
                if (checked) setMissed(false);
              }}
            />
            <div aria-live="polite">
              <Show when={missed()}>
                <Missed>
                  <Trans>Please tick the box first.</Trans>
                </Missed>
              </Show>
            </div>
            <Button size="md" onPress={accept} isDisabled={saving()}>
              <Trans>Continue</Trans>
            </Button>
            <Button variant="text" onPress={() => logout()}>
              <Trans>Log out</Trans>
            </Button>
          </Panel>
        </Backdrop>
      </Portal>
    </Show>
  );
}

const Backdrop = styled("div", {
  base: {
    position: "fixed",
    inset: 0,
    // above the welcome tour, below the pop-up with the Terms
    zIndex: 1001,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
    background: "rgba(3, 9, 21, 0.85)",
  },
});

const Panel = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    width: "min(420px, 100%)",
    maxHeight: "100%",
    overflowY: "auto",
    padding: "28px 24px 16px",
    borderRadius: "24px",
    lineHeight: 1.5,
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 10px 40px rgba(0, 0, 0, 0.5)",
  },
});

const Title = styled("h2", {
  base: { fontSize: "22px", fontWeight: 700 },
});

const Missed = styled("p", {
  base: { color: "var(--md-sys-color-error)", fontWeight: 600 },
});

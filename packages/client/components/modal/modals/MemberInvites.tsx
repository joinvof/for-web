import {
  For,
  Match,
  Show,
  Switch,
  createResource,
  createSignal,
} from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  getMemberInvites,
  stopMemberInvites,
} from "@revolt/common/lib/friendInvites";
import { Column, Dialog, DialogProps, Text, Time } from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * VOF: admins see who invited a member and whom they invited, and can stop
 * that member's invites
 */
export function MemberInvitesModal(
  props: DialogProps & Modals & { type: "member_invites" },
) {
  const client = useClient();
  const { showError } = useModals();
  const [busy, setBusy] = createSignal(false);

  const auth = () => client().authenticationHeader;
  const [data, { mutate }] = createResource(
    () => props.user.id,
    (id) => getMemberInvites(auth(), id),
  );

  // reading a failed resource throws, so check first
  const invites = () => (data.error ? undefined : data());

  async function toggle() {
    setBusy(true);
    try {
      mutate(
        await stopMemberInvites(auth(), props.user.id, !invites()!.stopped),
      );
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>Invites: {props.user.displayName}</Trans>}
      isDisabled={busy()}
      actions={[
        { text: <Trans>Close</Trans> },
        ...(invites()
          ? [
              {
                text: invites()!.stopped ? (
                  <Trans>Allow invites again</Trans>
                ) : (
                  <Trans>Stop their invites</Trans>
                ),
                onClick: () => {
                  toggle();
                  return false as const;
                },
              },
            ]
          : []),
      ]}
    >
      <Switch fallback={<Trans>Loading…</Trans>}>
        <Match when={data.error}>{(data.error as Error).message}</Match>
        <Match when={invites()}>
          {(info) => (
            <Column gap="lg">
              <Show when={info().stopped}>
                <strong>
                  <Trans>
                    Invites stopped by {info().stoppedBy?.name}{" "}
                    <Time format="relative" value={info().stoppedAt!} />
                  </Trans>
                </strong>
              </Show>
              <Text>
                <Show
                  when={info().invitedBy}
                  fallback={
                    <Trans>
                      Didn't join with a friend's invite (Telegram move or a
                      code from an admin).
                    </Trans>
                  }
                >
                  {(by) => (
                    <Trans>
                      Invited by {by().name} ({by().username ?? by().id}){" "}
                      <Time format="relative" value={by().at} />
                    </Trans>
                  )}
                </Show>
              </Text>
              <Text>
                <Trans>
                  Invites used: {info().used}. Links waiting for a friend:{" "}
                  {info().open}.
                </Trans>
              </Text>
              <Show when={info().invited.length}>
                <div>
                  <Text class="label">
                    <Trans>People they invited</Trans>
                  </Text>
                  <People>
                    <For each={info().invited}>
                      {(person) => (
                        <li>
                          {person.name} ({person.username ?? person.id}),{" "}
                          <Time format="relative" value={person.at} />
                        </li>
                      )}
                    </For>
                  </People>
                </div>
              </Show>
              <Show when={!info().stopped}>
                <Text class="label" size="small">
                  <Trans>
                    Stopping also cancels links they've sent that nobody has
                    used yet. People who already joined stay.
                  </Trans>
                </Text>
              </Show>
            </Column>
          )}
        </Match>
      </Switch>
    </Dialog>
  );
}

const People = styled("ul", {
  base: {
    margin: 0,
    paddingInlineStart: "1.2em",
    maxHeight: "30vh",
    overflowY: "auto",
    overflowWrap: "anywhere",
  },
});

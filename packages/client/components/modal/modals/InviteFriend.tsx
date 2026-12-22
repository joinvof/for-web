import {
  For,
  Match,
  Show,
  Switch,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  FriendInvites,
  FriendLink,
  cancelFriendLink,
  createFriendLink,
  getFriendInvites,
  pauseFriendInvites,
} from "@revolt/common/lib/friendInvites";
import {
  Button,
  Column,
  Dialog,
  DialogProps,
  Row,
  Symbol,
  Text,
  Time,
} from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * VOF: a member's own invite links for friends and family
 */
export function InviteFriendModal(
  props: DialogProps & Modals & { type: "invite_friend" },
) {
  const client = useClient();
  const { showError } = useModals();

  const [data, setData] = createSignal<FriendInvites>();
  const [failed, setFailed] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [copied, setCopied] = createSignal<string>();
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(copyTimer));

  const auth = () => client().authenticationHeader;

  onMount(() =>
    getFriendInvites(auth())
      .then(setData)
      .catch((err: Error) => setFailed(err.message)),
  );

  /**
   * Run one change at a time and show the result
   */
  async function run(change: () => Promise<FriendInvites>) {
    if (busy()) return;
    setBusy(true);
    try {
      setData(await change());
    } catch (err) {
      showError(err);
      // the list may be out of date (e.g. the link was just used)
      await getFriendInvites(auth())
        .then(setData)
        .catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function copy(link: FriendLink) {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(link.code);
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => setCopied(undefined), 2000);
    } catch (err) {
      showError(err);
    }
  }

  function share(link: FriendLink) {
    navigator
      .share({
        title: "Join me on VOF",
        text: "Here's my personal invite to VOF. It works once, so please don't pass it on.",
        url: link.url,
      })
      .catch(() => {}); // they closed the share sheet
  }

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>Invite a friend</Trans>}
      actions={[{ text: <Trans>Close</Trans> }]}
    >
      <Switch fallback={<Trans>Loading your invites…</Trans>}>
        <Match when={failed()}>{failed()}</Match>
        <Match when={data()}>
          {(invites) => (
            <Column gap="lg">
              <Text>
                <Trans>
                  Make a personal link for a friend or family member. It makes
                  one account and lasts {invites().linkHours} hours. Send it
                  privately: the first person to sign up with it gets in. VOF is
                  for adults 18 and over.
                </Trans>
              </Text>

              <Show
                when={invites().canInvite}
                fallback={
                  <Notice role="status">
                    <Symbol size={20}>info</Symbol>
                    <span>
                      {invites().message}
                      <Show when={invites().opensAt}>
                        {" "}
                        <Trans>
                          Yours open{" "}
                          <Time format="relative" value={invites().opensAt!} />.
                        </Trans>
                      </Show>
                    </span>
                  </Notice>
                }
              >
                <Row align gap="md" wrap>
                  <Button
                    onPress={() => run(() => createFriendLink(auth()))}
                    isDisabled={busy()}
                  >
                    <Trans>Make a link</Trans>
                  </Button>
                  <Text class="label">
                    <Show
                      when={!invites().unlimited}
                      fallback={<Trans>No limit for staff</Trans>}
                    >
                      <Trans>
                        {invites().left} of {invites().limit} invites left
                      </Trans>
                    </Show>
                  </Text>
                </Row>
              </Show>

              <Show when={invites().links.length}>
                <Links>
                  <For each={invites().links}>
                    {(link) => (
                      <LinkCard>
                        <Switch>
                          <Match when={link.state === "joined"}>
                            <Row align gap="md">
                              <Symbol size={20}>check_circle</Symbol>
                              <span>
                                <Trans>{link.friend} joined VOF</Trans>
                              </span>
                            </Row>
                          </Match>
                          <Match when={link.state === "claimed"}>
                            <Row align gap="md">
                              <Symbol size={20}>hourglass_top</Symbol>
                              <span>
                                <Trans>
                                  Used. Waiting for your friend to finish
                                  signing up.
                                </Trans>
                              </span>
                            </Row>
                          </Match>
                          <Match when={true}>
                            <LinkText>{link.url}</LinkText>
                            <Text class="label" size="small">
                              <Show
                                when={link.state === "open"}
                                fallback={
                                  <Trans>
                                    On hold while invites are switched off
                                  </Trans>
                                }
                              >
                                <Trans>
                                  Runs out{" "}
                                  <Time
                                    format="relative"
                                    value={link.expiresAt}
                                  />
                                </Trans>
                              </Show>
                            </Text>
                            <Row gap="sm" wrap>
                              <Show when={link.state === "open"}>
                                <Button
                                  size="sm"
                                  variant="filled"
                                  onPress={() => copy(link)}
                                >
                                  <Show
                                    when={copied() === link.code}
                                    fallback={<Trans>Copy link</Trans>}
                                  >
                                    <Trans>Copied</Trans>
                                  </Show>
                                </Button>
                                <Show when={"share" in navigator}>
                                  <Button
                                    size="sm"
                                    variant="outlined"
                                    onPress={() => share(link)}
                                  >
                                    <Trans>Share</Trans>
                                  </Button>
                                </Show>
                              </Show>
                              <Button
                                size="sm"
                                variant="text"
                                isDisabled={busy()}
                                onPress={() =>
                                  run(() => cancelFriendLink(auth(), link.code))
                                }
                              >
                                <Trans>Cancel link</Trans>
                              </Button>
                            </Row>
                          </Match>
                        </Switch>
                      </LinkCard>
                    )}
                  </For>
                </Links>
              </Show>

              <Show when={invites().canPause}>
                <LinkCard>
                  <strong>
                    <Show
                      when={invites().paused}
                      fallback={<Trans>Invites are on for everyone</Trans>}
                    >
                      <Trans>Invites are off for everyone</Trans>
                    </Show>
                  </strong>
                  <Text class="label" size="small">
                    <Show
                      when={invites().paused}
                      fallback={
                        <Trans>
                          Switching them off also stops links already sent,
                          until you switch back on. Only platform admins see
                          this.
                        </Trans>
                      }
                    >
                      <Trans>
                        Members don't see the invite button. Links that haven't
                        run out work again once you switch on. Only platform
                        admins see this.
                      </Trans>
                    </Show>
                  </Text>
                  <Row>
                    <Button
                      size="sm"
                      variant={invites().paused ? "filled" : "outlined"}
                      isDisabled={busy()}
                      onPress={() =>
                        run(() => pauseFriendInvites(auth(), !invites().paused))
                      }
                    >
                      <Show
                        when={invites().paused}
                        fallback={<Trans>Switch off all invites</Trans>}
                      >
                        <Trans>Switch on invites</Trans>
                      </Show>
                    </Button>
                  </Row>
                </LinkCard>
              </Show>
            </Column>
          )}
        </Match>
      </Switch>
    </Dialog>
  );
}

const Links = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    maxHeight: "45vh",
    overflowY: "auto",
  },
});

const LinkCard = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-lg)",
    borderRadius: "var(--borderRadius-md)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
  },
});

const LinkText = styled("code", {
  base: {
    userSelect: "all",
    overflowWrap: "anywhere",
    fontFamily: "var(--fonts-monospace)",
  },
});

const Notice = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "flex-start",
    padding: "var(--gap-lg)",
    borderRadius: "var(--borderRadius-md)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
  },
});

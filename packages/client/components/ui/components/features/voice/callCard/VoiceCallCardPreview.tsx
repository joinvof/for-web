import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  on,
  onCleanup,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { Channel } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useUsers } from "@revolt/markdown/users";
import { canStart, checkStages, isLive, isStage, useVoice } from "@revolt/rtc";
import { Avatar, Ripple, Text, typography } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { css } from "styled-system/css";

/**
 * Call card (preview)
 */
export function VoiceCallCardPreview(props: { channel: Channel }) {
  const voice = useVoice();
  const client = useClient();
  const { t } = useLingui();

  const staged = () => isStage(props.channel.id);
  const count = () => props.channel.voiceParticipants.size;

  const closed = () => staged() && !isLive(props.channel.id);

  // The host comes in when a show starts, and everyone leaves when it ends.
  // Those can be missed, so also look now and then.
  createEffect(
    on([staged, () => (closed() ? count() : count() > 0)], ([stage]) => {
      if (!stage) return;
      const check = () => void checkStages(true);
      check();
      const timer = setInterval(check, 20_000);
      onCleanup(() => clearInterval(timer));
    }),
  );
  const starting = () => closed() && canStart(props.channel, client().user);

  // A stage can have a big audience, so a few faces are enough
  const ids = () => {
    const all = [...props.channel.voiceParticipants.keys()];
    return staged() ? all.slice(0, 5) : all;
  };
  const users = useUsers(ids);

  function subtext() {
    if (starting()) return t`Opens it to everyone. Your mic starts off.`;
    if (closed())
      return voice.endedStage() === props.channel.id
        ? t`The show has ended. Thanks for coming!`
        : t`MarkZ or an admin opens it for a show.`;
    if (voice.removedStage() === props.channel.id)
      return t`Staff removed you from this show. You can join the next one.`;
    if (staged())
      return count()
        ? t`${count()} here now. Raise a hand to talk.`
        : t`Listen in. Raise a hand to talk.`;

    const names = users()
      .map((user) => user?.username)
      .filter((x) => x);

    if (names.length > 3) {
      return t`with ${names.length} others`;
    } else if (names.length && names.length !== 0) {
      return t`with ${names.join(", ")}`;
    } else {
      return t`Start the call`;
    }
  }

  function open() {
    if (starting()) voice.startStage(props.channel);
    // It may have started since the last check
    else if (closed()) void checkStages(true);
    else voice.connect(props.channel);
  }

  return (
    <Preview onClick={open}>
      <Show when={!closed() || starting()}>
        <Ripple />
      </Show>
      <Avatars>
        <For each={users()} fallback={<Symbol size={24}>voice_chat</Symbol>}>
          {(user) => (
            <Avatar size={24} src={user?.avatar} fallback={user?.username} />
          )}
        </For>
      </Avatars>
      <Text class="title" size="large">
        <Switch fallback={<Trans>Join the voice channel</Trans>}>
          <Match when={starting()}>
            <Trans>Start the Live Stage</Trans>
          </Match>
          <Match when={closed()}>
            <Trans>The Live Stage is closed</Trans>
          </Match>
          <Match when={voice.state() !== "READY"}>
            <Trans>Switch to this voice channel</Trans>
          </Match>
          <Match when={staged()}>
            <Trans>Join the Live Stage</Trans>
          </Match>
        </Switch>
      </Text>
      <p class={css(typography.raw({ class: "body" }), LineClampText)}>
        {subtext()}
      </p>
    </Preview>
  );
}

const Preview = styled("div", {
  base: {
    position: "relative", // <Ripple />
    borderRadius: "var(--borderRadius-lg)",

    height: "100%",
    justifyContent: "center",

    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-lg)",

    color: "var(--md-sys-color-on-surface)",
  },
});

const Avatars = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    height: "fit-content",

    "& :not(:first-child)": {
      marginInlineStart: "-9px",
    },
  },
});

const LineClampText = css.raw({
  lineClamp: "2",
  overflow: "hidden",
  display: "-webkit-box",
});

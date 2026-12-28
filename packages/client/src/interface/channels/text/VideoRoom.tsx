import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Channel } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { Button, IconButton, TextField } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { scrollableStyles } from "@revolt/ui/directives";

import {
  type Auth,
  type Replay,
  type StreamSetup,
  type VideoRoomState,
  VideoRefusal,
  checkVideoRooms,
  clockLength,
  deleteReplay,
  fetchRoom,
  fetchSetup,
  fetchWatch,
  isVideoRoom,
  renameReplay,
} from "./videoRooms";

const CHECK_MS = 15_000;
/** A new link is fetched this long before the old one stops working */
const RENEW_MS = 5 * 60_000;
/** Below this many minutes of recording space, the host is warned */
const LOW_SPACE = 300;

interface Playing {
  id: string;
  live: boolean;
  url: string;
  expires: number;
}

/**
 * The show and its replays above a video room's chat. Nothing in other rooms.
 */
export function VideoRoom(props: { channel: Channel }) {
  createEffect(
    on(
      () => props.channel.id,
      () => void checkVideoRooms(),
    ),
  );

  return (
    <Show when={isVideoRoom(props.channel.id) && props.channel.id} keyed>
      {(id) => <VideoPanel channelId={id} />}
    </Show>
  );
}

function VideoPanel(props: { channelId: string }) {
  const { t } = useLingui();
  const client = useClient();
  const auth = () => client().authenticationHeader as Auth;

  const [room, setRoom] = createSignal<VideoRoomState>();
  const [playing, setPlaying] = createSignal<Playing>();
  const [notice, setNotice] = createSignal("");
  const [listOpen, setListOpen] = createSignal(true);
  const [setupOpen, setSetupOpen] = createSignal(false);
  /** The video last asked for, so a slow answer can't replace a newer one */
  let wanted: string | undefined;

  const title = (replay?: Replay) =>
    replay?.title ||
    new Date(replay?.date ?? 0).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });

  function stop(why = "") {
    wanted = undefined;
    setPlaying();
    setNotice(why);
  }

  async function play(id: string, live: boolean) {
    wanted = id;
    try {
      const link = await fetchWatch(auth(), props.channelId, id);
      if (wanted !== id) return;
      setNotice("");
      setPlaying({ id, live, ...link });
    } catch (err) {
      if (wanted !== id) return;
      // While something plays, the next check tries again
      if (err instanceof VideoRefusal || !playing())
        stop((err as Error).message);
    }
  }

  async function check() {
    let now: VideoRoomState;
    try {
      now = await fetchRoom(auth(), props.channelId, !!playing());
    } catch (err) {
      if (err instanceof VideoRefusal) {
        setRoom();
        stop(err.message);
      } else if (!room()) setNotice((err as Error).message);
      return;
    }

    const first = !room();
    setRoom(now);
    if (first && !playing()) setNotice("");

    const current = playing();
    if (!current) return;
    const ending = current.expires - Date.now() < RENEW_MS;
    if (current.live) {
      if (!now.live)
        stop(
          now.hasReplays
            ? t`The show has ended. The replay will be here in a few minutes.`
            : t`The show has ended. Thanks for watching!`,
        );
      // StreamYard reconnected, which starts a new video, or the link is old
      else if (now.live.id !== current.id || ending)
        await play(now.live.id, true);
    } else if (!now.replays.some((r) => r.id === current.id))
      stop(t`That replay isn't here any more.`);
    else if (current.expires < Date.now())
      stop(
        t`That replay was open for a long time. Press play to open it again.`,
      );
  }

  function checkIfSeen() {
    // Someone can listen with the page hidden, and still counts as watching
    if (document.visibilityState === "visible" || playing()) void check();
  }

  void check();
  const timer = setInterval(checkIfSeen, CHECK_MS);
  document.addEventListener("visibilitychange", checkIfSeen);
  onCleanup(() => {
    wanted = undefined;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", checkIfSeen);
  });

  /** A room of replays shows its list until something plays */
  const canFold = () => !!room()?.hasLive || !!playing();
  const showList = () => !!room()?.replays.length && (listOpen() || !canFold());

  const replayPlaying = () =>
    room()?.replays.find((r) => r.id === playing()?.id);

  return (
    <Base>
      <Row>
        <Heading>
          <Switch fallback={<Trans>No show on right now</Trans>}>
            <Match when={room() && !room()!.hasLive && !playing()}>
              <Show
                when={room()!.replays.length}
                fallback={<Trans>No replays yet</Trans>}
              >
                <Show when={room()!.audio} fallback={<Trans>Replays</Trans>}>
                  <Trans>Audio replays</Trans>
                </Show>
              </Show>
            </Match>
            <Match when={playing() && !playing()!.live}>
              {title(replayPlaying())}
            </Match>
            <Match when={room()?.live}>
              <LiveDot />
              <Trans>Live now</Trans>
            </Match>
            <Match when={!room()}>
              <Trans>Shows</Trans>
            </Match>
          </Switch>
          <Show when={room()?.watching}>
            <Small>
              <Trans>{room()!.watching} watching</Trans>
            </Small>
          </Show>
        </Heading>
        <Show when={room()?.live && !playing()?.live}>
          <Button size="xs" onPress={() => play(room()!.live!.id, true)}>
            <Symbol>play_arrow</Symbol>
            <Trans>Watch live</Trans>
          </Button>
        </Show>
        <Show when={room()?.replays.length && canFold()}>
          <Button
            size="xs"
            variant="tonal"
            aria-expanded={listOpen()}
            onPress={() => setListOpen((open) => !open)}
          >
            <Trans>Replays ({room()!.replays.length})</Trans>
            <Symbol>{listOpen() ? "expand_less" : "expand_more"}</Symbol>
          </Button>
        </Show>
        <Show when={room()?.canSetUp}>
          <Button
            size="xs"
            variant="tonal"
            aria-expanded={setupOpen()}
            onPress={() => setSetupOpen((open) => !open)}
          >
            <Trans>StreamYard setup</Trans>
          </Button>
        </Show>
        <Show when={playing()}>
          <IconButton
            size="xs"
            variant="standard"
            aria-label={t`Close the video`}
            onPress={() => stop()}
          >
            <Symbol>close</Symbol>
          </IconButton>
        </Show>
      </Row>

      <div role="status">
        <Show when={notice()}>
          <Note>{notice()}</Note>
        </Show>
      </div>

      <Show when={room()?.canSetUp && setupOpen()}>
        <Setup auth={auth()} channelId={props.channelId} />
      </Show>

      <Show when={playing()?.url} keyed>
        {(url) => (
          <Show
            when={!playing()!.live && room()?.audio}
            fallback={
              <Frame
                src={url}
                title={playing()!.live ? t`Live show` : title(replayPlaying())}
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowfullscreen
              />
            }
          >
            <audio
              src={url}
              controls
              autoplay
              controlslist="nodownload"
              aria-label={title(replayPlaying())}
              style={{ width: "100%" }}
              onError={() =>
                stop(t`The audio stopped. Press play to open it again.`)
              }
            />
          </Show>
        )}
      </Show>

      <Show when={showList()}>
        <List class={scrollableStyles()}>
          <For each={room()!.replays.map((r) => r.id)}>
            {(id) => {
              // Checks bring new objects, but the row and what's typed in it stay.
              // The last one is kept while the row goes.
              const replay = createMemo<Replay>(
                (last) => room()?.replays.find((r) => r.id === id) ?? last,
                { id, title: "", date: "", seconds: 0, ready: false },
              );
              return (
                <ReplayRow
                  replay={replay()}
                  title={title(replay())}
                  host={!!room()?.canEdit}
                  playing={playing()?.id === id}
                  onPlay={() => {
                    setListOpen(false);
                    void play(id, false);
                  }}
                  onRename={async (name) => {
                    await renameReplay(auth(), props.channelId, id, name);
                    await check();
                  }}
                  onDelete={async () => {
                    await deleteReplay(auth(), props.channelId, id);
                    await check();
                  }}
                />
              );
            }}
          </For>
        </List>
      </Show>
    </Base>
  );
}

function ReplayRow(props: {
  replay: Replay;
  title: string;
  host: boolean;
  playing: boolean;
  onPlay: () => void;
  onRename: (title: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [mode, setMode] = createSignal<"rename" | "delete">();
  const [name, setName] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setMode();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <Item>
      <Row>
        <Switch>
          <Match when={mode() === "rename"}>
            <Grow>
              <TextField
                label={t`Name of this replay`}
                value={name()}
                maxlength={100}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </Grow>
            <Button
              size="xs"
              isDisabled={busy()}
              onPress={() => run(() => props.onRename(name()))}
            >
              <Trans>Save</Trans>
            </Button>
          </Match>
          <Match when={mode() === "delete"}>
            <Grow>
              <Trans>Delete "{props.title}" for everyone, for good?</Trans>
            </Grow>
            <Button
              size="xs"
              variant="_error"
              isDisabled={busy()}
              onPress={() => run(props.onDelete)}
            >
              <Trans>Delete</Trans>
            </Button>
          </Match>
          <Match when={!mode()}>
            <IconButton
              size="xs"
              variant={props.playing ? "filled" : "tonal"}
              aria-label={t`Play ${props.title}`}
              isDisabled={!props.replay.ready}
              onPress={props.onPlay}
            >
              <Symbol>play_arrow</Symbol>
            </IconButton>
            <Grow>
              <Name>{props.title}</Name>
              <Small>
                <Show when={props.replay.title}>
                  {new Date(props.replay.date).toLocaleDateString()}
                  {" · "}
                </Show>
                <Show
                  when={props.replay.ready}
                  fallback={<Trans>Getting the audio ready…</Trans>}
                >
                  {clockLength(props.replay.seconds)}
                </Show>
              </Small>
            </Grow>
            <Show when={props.host}>
              <IconButton
                size="xs"
                variant="standard"
                aria-label={t`Rename ${props.title}`}
                onPress={() => {
                  setName(props.replay.title);
                  setMode("rename");
                }}
              >
                <Symbol>edit</Symbol>
              </IconButton>
              <IconButton
                size="xs"
                variant="standard"
                aria-label={t`Delete ${props.title}`}
                onPress={() => setMode("delete")}
              >
                <Symbol>delete</Symbol>
              </IconButton>
            </Show>
          </Match>
        </Switch>
        <Show when={mode()}>
          <Button
            size="xs"
            variant="text"
            isDisabled={busy()}
            onPress={() => {
              setError("");
              setMode();
            }}
          >
            <Trans>Cancel</Trans>
          </Button>
        </Show>
      </Row>
      <Show when={error()}>
        <Note role="alert">{error()}</Note>
      </Show>
    </Item>
  );
}

/**
 * What the host pastes into StreamYard
 */
function Setup(props: { auth: Auth; channelId: string }) {
  const { t } = useLingui();
  const [setup, setSetup] = createSignal<StreamSetup>();
  const [error, setError] = createSignal("");
  const [shown, setShown] = createSignal(false);

  fetchSetup(props.auth, props.channelId).then(setSetup, (err) =>
    setError(err.message),
  );

  const hours = () => Math.floor((setup()?.minutesLeft ?? 0) / 60);

  return (
    <Card>
      <Show
        when={setup()}
        fallback={<Note>{error() || <Trans>One moment…</Trans>}</Note>}
      >
        {(info) => (
          <>
            <Trans>
              In StreamYard, go to Destinations, add a Custom RTMP destination
              and paste these two in. You only do this once.
            </Trans>
            <Field label={t`RTMP server address`} value={info().server} />
            <Field
              label={t`Stream key`}
              value={info().key}
              hidden={!shown()}
              onToggle={() => setShown((s) => !s)}
            />
            <Trans>
              For a members-only show, choose only this destination. Anywhere
              else you choose will show it too. Keep the key private: anyone who
              has it can broadcast here.
            </Trans>
            <Show when={info().minutesLeft !== null}>
              <Show
                when={info().minutesLeft! < LOW_SPACE}
                fallback={
                  <Small>
                    <Trans>Space left for recordings: {hours()} hours</Trans>
                  </Small>
                }
              >
                <Note role="alert">
                  <Trans>
                    Only {hours()} hours of recording space left. When it runs
                    out, new shows can't start. Delete old replays or ask VOF
                    for more.
                  </Trans>
                </Note>
              </Show>
            </Show>
          </>
        )}
      </Show>
    </Card>
  );
}

function Field(props: {
  label: string;
  value: string;
  hidden?: boolean;
  onToggle?: () => void;
}) {
  const { t } = useLingui();
  const [copied, setCopied] = createSignal(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Not allowed here: show it, so it can be copied by hand
      if (props.hidden) props.onToggle?.();
    }
  }

  return (
    <Row>
      <Grow>
        <Small>{props.label}</Small>
        <Code>{props.hidden ? "••••••••••••••••" : props.value}</Code>
      </Grow>
      <Show when={props.onToggle}>
        <Button
          size="xs"
          variant="text"
          aria-label={props.hidden ? t`Show the key` : t`Hide the key`}
          onPress={props.onToggle}
        >
          {props.hidden ? <Trans>Show</Trans> : <Trans>Hide</Trans>}
        </Button>
      </Show>
      <Button
        size="xs"
        variant="tonal"
        aria-label={t`Copy: ${props.label}`}
        onPress={copy}
      >
        {copied() ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
      </Button>
    </Row>
  );
}

const Base = styled("section", {
  base: {
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    marginBlock: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "var(--gap-md)",
  },
});

const Heading = styled("div", {
  base: {
    flexGrow: 1,
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    fontWeight: 600,
  },
});

const LiveDot = styled("span", {
  base: {
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    background: "var(--md-sys-color-error)",
  },
});

/** Wide as fits, but always leaves room for the chat */
const Frame = styled("iframe", {
  base: {
    border: "none",
    aspectRatio: "16 / 9",
    width: "min(100%, 50dvh * 16 / 9)",
    alignSelf: "center",
    borderRadius: "var(--borderRadius-md)",
    background: "black",
  },
});

const List = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    maxHeight: "30dvh",
  },
});

const Item = styled("div", {
  base: { flexShrink: 0, paddingBlock: "var(--gap-sm)" },
});

const Grow = styled("div", {
  base: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: "120px",
    display: "flex",
    flexDirection: "column",
  },
});

const Name = styled("span", { base: { overflowWrap: "anywhere" } });

const Small = styled("span", {
  base: { fontSize: "0.85em", color: "var(--md-sys-color-on-surface-variant)" },
});

const Note = styled("p", {
  base: { margin: 0, color: "var(--md-sys-color-on-surface-variant)" },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-lg)",
    fontSize: "0.9em",
    borderRadius: "var(--borderRadius-md)",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const Code = styled("code", {
  base: { userSelect: "text", overflowWrap: "anywhere" },
});

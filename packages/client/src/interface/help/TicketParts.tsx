import {
  For,
  JSX,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  createUniqueId,
  on,
  onCleanup,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  type Auth,
  type TicketMessage,
  MAX_PICTURES,
  fetchPicture,
  shrinkPicture,
  toBase64,
} from "@revolt/common/lib/help";
import { Button, IconButton, Time } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

const MAX_TEXT = 2000;

/** How long ago, kept right while you look at it */
export function Ago(props: { at: number }) {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(timer));

  return (
    <Time
      format="relative"
      value={props.at}
      // the server's clock may be ahead of this one
      referenceTime={Math.max(now(), props.at)}
    />
  );
}

/**
 * VOF: the messages of a help ticket, for the member and for staff
 * @param mine whose messages sit on the right
 */
export function TicketMessages(props: {
  messages: TicketMessage[];
  mine: "member" | "staff";
  memberName?: string;
}) {
  const { t } = useLingui();
  let end: HTMLDivElement | undefined;

  // Messages never change, so one that is already on the page stays as it is.
  // Otherwise its pictures would load again with every new message.
  const messages = createMemo<TicketMessage[]>(
    (before) =>
      props.messages.map((message, i) =>
        JSON.stringify(before[i]) === JSON.stringify(message)
          ? before[i]
          : message,
      ),
    [],
  );

  // show the newest when the ticket opens and when something is added
  createEffect(
    on(
      () => messages().length,
      () =>
        requestAnimationFrame(() => end?.scrollIntoView({ block: "nearest" })),
    ),
  );

  const author = (message: TicketMessage) => {
    if (props.mine === "member")
      return message.from === "member" ? t`You` : t`VOF staff`;
    return message.from === "member" ? props.memberName : message.by;
  };

  return (
    <Thread aria-live="polite">
      <For each={messages()}>
        {(message) => (
          <Show
            when={message.from !== "event"}
            fallback={
              <Event>
                <EventText message={message} /> · <Ago at={message.at} />
              </Event>
            }
          >
            <Bubble
              side={message.from === "note" ? "note" : side(message)}
              data-from={message.from}
            >
              <Author>
                <Show when={message.from === "staff"}>
                  <Symbol size={16} fill>
                    verified_user
                  </Symbol>
                </Show>
                <Show when={message.from === "note"}>
                  <Symbol size={16}>lock</Symbol>
                </Show>
                {author(message)}
                <Show when={message.from === "note"}>
                  <span>
                    <Trans>· staff only</Trans>
                  </span>
                </Show>
                <When>
                  <Ago at={message.at} />
                </When>
              </Author>
              <Show when={message.text}>
                <Words>{message.text}</Words>
              </Show>
              <Show when={message.images.length}>
                <Pictures>
                  <For each={message.images}>{(id) => <Picture id={id} />}</For>
                </Pictures>
              </Show>
            </Bubble>
          </Show>
        )}
      </For>
      <div ref={end} />
    </Thread>
  );

  function side(message: TicketMessage) {
    return message.from === props.mine ? "mine" : "theirs";
  }
}

/** What happened to a ticket, for staff */
function EventText(props: { message: TicketMessage }) {
  return (
    <Switch fallback={props.message.text}>
      <Match when={props.message.text === "claimed"}>
        <Trans>{props.message.by} has it</Trans>
      </Match>
      <Match when={props.message.text === "released"}>
        <Trans>{props.message.by} let it go</Trans>
      </Match>
      <Match when={props.message.text === "solved"}>
        <Trans>{props.message.by} marked it solved</Trans>
      </Match>
      <Match when={props.message.text === "reopened"}>
        <Trans>{props.message.by} opened it again</Trans>
      </Match>
      <Match when={props.message.text === "passed_on"}>
        <Trans>{props.message.by} passed it to the admins</Trans>
      </Match>
      <Match when={props.message.text === "given_back"}>
        <Trans>{props.message.by} gave it back to the moderators</Trans>
      </Match>
      <Match when={props.message.text === "kept"}>
        <Trans>{props.message.by} is keeping it as evidence</Trans>
      </Match>
      <Match when={props.message.text === "not_kept"}>
        <Trans>{props.message.by} stopped keeping it as evidence</Trans>
      </Match>
    </Switch>
  );
}

/** A picture in a ticket. Tap it to see it full size. */
function Picture(props: { id: string }) {
  const { t } = useLingui();
  const client = useClient();
  const [large, setLarge] = createSignal(false);
  const [url] = createResource(
    () => props.id,
    async (id) => {
      const blob = await fetchPicture(
        client().authenticationHeader as Auth,
        id,
      );
      const made = URL.createObjectURL(blob);
      if (gone) URL.revokeObjectURL(made);
      return made;
    },
  );
  let gone = false;
  onCleanup(() => {
    gone = true;
    if (!url.error && url()) URL.revokeObjectURL(url()!);
  });

  return (
    <Show
      when={!url.error}
      fallback={
        <When>
          <Trans>This picture didn't load.</Trans>
        </When>
      }
    >
      <Show when={url()}>
        <PictureButton
          type="button"
          large={large()}
          aria-label={large() ? t`Make smaller` : t`Make larger`}
          onClick={() => setLarge((is) => !is)}
        >
          <img src={url()} alt={t`Picture in this ticket`} />
        </PictureButton>
      </Show>
    </Show>
  );
}

/**
 * VOF: box to write in, with pictures
 * @param onSend throws to keep what was typed
 */
export function TicketComposer(props: {
  label: string;
  placeholder?: string;
  sendLabel: JSX.Element;
  pictures?: boolean;
  tone?: "note";
  rows?: number;
  /** Text to put in the box, such as a ready-made answer */
  fill?: { text: string };
  onSend: (sent: { text: string; images: string[] }) => Promise<unknown>;
  /** Shown next to the send button */
  children?: JSX.Element;
}) {
  const { t } = useLingui();
  const id = createUniqueId();
  const [text, setText] = createSignal("");
  const [pictures, setPictures] = createSignal<{ url: string; blob: Blob }[]>(
    [],
  );
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let chooser: HTMLInputElement | undefined;
  let box: HTMLTextAreaElement | undefined;

  createEffect(
    on(
      () => props.fill,
      (fill) => {
        if (!fill) return;
        setText((now) => (now.trim() ? `${now.trim()}\n\n` : "") + fill.text);
        box?.focus();
      },
      { defer: true },
    ),
  );

  function clearPictures() {
    for (const { url } of pictures()) URL.revokeObjectURL(url);
    setPictures([]);
  }
  onCleanup(clearPictures);

  async function add(files: Iterable<File>) {
    setError("");
    for (const file of files) {
      if (!file.type.startsWith("image/")) {
        setError(t`Only pictures can be added here.`);
        continue;
      }
      if (pictures().length >= MAX_PICTURES) {
        setError(t`You can add up to ${MAX_PICTURES} pictures at a time.`);
        return;
      }
      try {
        const blob = await shrinkPicture(file);
        setPictures((list) => [
          ...list,
          { blob, url: URL.createObjectURL(blob) },
        ]);
      } catch {
        setError(t`That picture couldn't be opened. Try another one.`);
      }
    }
  }

  function drop(url: string) {
    URL.revokeObjectURL(url);
    setPictures((list) => list.filter((picture) => picture.url !== url));
  }

  const ready = () => !busy() && (!!text().trim() || pictures().length > 0);

  async function send() {
    if (!ready()) return;
    setBusy(true);
    setError("");
    try {
      await props.onSend({
        text: text().trim(),
        images: await Promise.all(pictures().map(({ blob }) => toBase64(blob))),
      });
      setText("");
      clearPictures();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <Composer tone={props.tone}>
      <label for={id}>{props.label}</label>
      <textarea
        id={id}
        ref={box}
        rows={props.rows ?? 3}
        maxLength={MAX_TEXT}
        placeholder={props.placeholder}
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        // the app sends keys pressed anywhere to the message box
        onKeyDown={(event) => {
          if (event.key !== "Escape") event.stopPropagation();
        }}
        onPaste={(event) => {
          const files = [...(event.clipboardData?.files ?? [])];
          if (!props.pictures || !files.length) return;
          event.preventDefault();
          void add(files);
        }}
      />
      <Show when={pictures().length}>
        <Pictures>
          <For each={pictures()}>
            {(picture) => (
              <Chosen>
                <img src={picture.url} alt="" />
                <IconButton
                  size="xs"
                  variant="filled"
                  aria-label={t`Take this picture out`}
                  onPress={() => drop(picture.url)}
                >
                  <Symbol size={16}>close</Symbol>
                </IconButton>
              </Chosen>
            )}
          </For>
        </Pictures>
      </Show>
      <div role="alert">
        <Show when={error()}>
          <Problem>{error()}</Problem>
        </Show>
      </div>
      <Buttons>
        <Show when={props.pictures}>
          <input
            ref={chooser}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              void add([...(event.currentTarget.files ?? [])]);
              event.currentTarget.value = "";
            }}
          />
          <Button
            size="sm"
            variant="text"
            isDisabled={busy() || pictures().length >= MAX_PICTURES}
            onPress={() => chooser?.click()}
          >
            <Symbol size={18} marginInlineEnd="6px">
              add_photo_alternate
            </Symbol>
            <Trans>Add a picture</Trans>
          </Button>
        </Show>
        {props.children}
        <Button size="sm" isDisabled={!ready()} onPress={send}>
          <Show when={!busy()} fallback={<Trans>Sending…</Trans>}>
            {props.sendLabel}
          </Show>
        </Button>
      </Buttons>
    </Composer>
  );
}

const Thread = styled("div", {
  base: { display: "flex", flexDirection: "column", gap: "10px" },
});

const Bubble = styled("div", {
  base: {
    maxWidth: "min(88%, 560px)",
    padding: "10px 14px",
    borderRadius: "16px",
    lineHeight: 1.45,
    color: "var(--md-sys-color-on-surface)",
  },
  variants: {
    side: {
      mine: {
        alignSelf: "flex-end",
        borderBottomRightRadius: "4px",
        background:
          "color-mix(in srgb, var(--md-sys-color-primary) 18%, var(--md-sys-color-surface-container-highest))",
      },
      theirs: {
        alignSelf: "flex-start",
        borderBottomLeftRadius: "4px",
        background: "var(--md-sys-color-surface-container-highest)",
      },
      note: {
        alignSelf: "stretch",
        maxWidth: "none",
        border: "1px dashed var(--md-sys-color-outline)",
        background: "transparent",
      },
    },
  },
});

const Author = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "5px",
    marginBottom: "2px",
    fontSize: "12px",
    fontWeight: 650,
    color: "var(--md-sys-color-primary)",
  },
});

const When = styled("span", {
  base: {
    fontSize: "12px",
    fontWeight: 400,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Words = styled("p", {
  base: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    userSelect: "text",
  },
});

const Event = styled("div", {
  base: {
    textAlign: "center",
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Pictures = styled("div", {
  base: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "6px" },
});

const PictureButton = styled("button", {
  base: {
    padding: 0,
    border: "none",
    background: "transparent",
    cursor: "zoom-in",
    "& img": { display: "block", borderRadius: "8px", maxWidth: "100%" },
  },
  variants: {
    large: {
      true: { cursor: "zoom-out" },
      false: { "& img": { maxHeight: "160px" } },
    },
  },
});

const Chosen = styled("div", {
  base: {
    position: "relative",
    "& img": {
      display: "block",
      width: "84px",
      height: "84px",
      objectFit: "cover",
      borderRadius: "8px",
    },
    "& button": { position: "absolute", top: "4px", right: "4px" },
  },
});

const Composer = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    "& label": { fontSize: "13px", fontWeight: 600 },
    "& textarea": {
      width: "100%",
      resize: "vertical",
      padding: "12px",
      borderRadius: "12px",
      border: "1px solid var(--md-sys-color-outline)",
      // under 16px, iPhones zoom the page in when it's tapped
      fontSize: "16px",
      lineHeight: 1.4,
      fontFamily: "inherit",
      color: "var(--md-sys-color-on-surface)",
      background: "var(--md-sys-color-surface-container-lowest)",
      "&:focus": {
        outline: "2px solid var(--md-sys-color-primary)",
        outlineOffset: "-1px",
      },
    },
  },
  variants: {
    tone: { note: { "& textarea": { borderStyle: "dashed" } } },
  },
});

const Buttons = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "8px",
  },
});

const Problem = styled("p", {
  base: { color: "var(--md-sys-color-error)", fontWeight: 600 },
});

/** Where a ticket stands */
export const Pill = styled("em", {
  base: {
    flexShrink: 0,
    padding: "3px 10px",
    borderRadius: "999px",
    fontSize: "12px",
    fontWeight: 650,
    fontStyle: "normal",
    whiteSpace: "nowrap",
  },
  variants: {
    tone: {
      now: {
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
      },
      quiet: { border: "1px solid var(--md-sys-color-outline)" },
      done: {
        color: "var(--md-sys-color-on-surface-variant)",
        background: "var(--md-sys-color-surface-container-low)",
      },
    },
  },
});

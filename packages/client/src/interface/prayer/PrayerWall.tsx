import {
  For,
  JSX,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  on,
  onCleanup,
  onMount,
} from "solid-js";

import { Plural, Trans, useLingui } from "@lingui/solid/macro";
import type { Channel, Message } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  type Auth,
  type PrayerCard,
  type PrayerRequest,
  type PrayerWallList,
  type ReportReason,
  PrayerRefusal,
  askForPrayer,
  changePrayer,
  deletePrayer,
  fetchPrayer,
  fetchStaffWall,
  fetchWall,
  keepOrder,
  prayerOverview,
  reportPrayer,
  setPrayerTab,
  setPraying,
} from "@revolt/common/lib/prayer";
import { useLocation, useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { Avatar, Button, Checkbox, IconButton } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Ago, Pill } from "../help/TicketParts";

/** The bot's lines already announce new requests; this catches the rest */
const LOOK_MS = 60_000;
/** Everyone on the wall hears of a new request at once, so don't all ask at once */
const SPREAD_MS = 2500;

const MAX_TITLE = 80;
const MAX_TEXT = 1500;

type View = "wall" | "answered" | "mine" | "reported" | "removed";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** What someone was writing stays when they look at something else first */
const [draft, setDraft] = createSignal({
  title: "",
  text: "",
  hidden: false,
  notes: true,
});
/** They wrote something that sounds like they may be in danger */
const [care, setCare] = createSignal(false);

/**
 * VOF: what the Prayer Requests room shows in front of its chat. Which request
 * is open is in the address (?prayer=12), so a link can open one and the
 * phone's back button goes back to the list.
 */
export function PrayerWall(props: { channel: Channel }) {
  const client = useClient();
  const location = useLocation();
  const navigate = useNavigate();
  const auth = () => client().authenticationHeader as Auth;

  const [wall, setWall] = createSignal<PrayerWallList>();
  const [forStaff, setForStaff] = createSignal<{
    reported: PrayerCard[];
    removed: PrayerCard[];
  }>();
  const [problem, setProblem] = createSignal("");
  const [view, setView] = createSignal<View>("wall");

  const page = () => location.query.prayer as string | undefined;
  const openId = () =>
    /^\d+$/.test(page() ?? "") ? Number(page()) : undefined;

  // whether the list is under what's open, so Back can go there
  let fromList = false;
  const go = (to: string) => {
    fromList = true;
    navigate(`${location.pathname}?prayer=${to}`);
  };
  const back = () => {
    if (fromList) history.back();
    else navigate(location.pathname, { replace: true });
    fromList = false;
  };
  createEffect(
    on(page, (now) => {
      if (!now) fromList = false;
    }),
  );

  async function look() {
    if (document.visibilityState !== "visible") return;
    try {
      const now = await fetchWall(auth());
      const before = wall();
      if (before) now.requests = keepOrder(before.requests, now.requests);
      if (!same(now, before)) setWall(now);
      setProblem("");
      if (now.staff) {
        const staff = await fetchStaffWall(auth());
        if (!same(staff, forStaff())) setForStaff(staff);
      }
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  onMount(() => {
    void look();
    const timer = setInterval(look, LOOK_MS);
    let soon: ReturnType<typeof setTimeout> | undefined;
    const onPost = (message: Message) => {
      if (
        message.channelId !== props.channel.id ||
        message.authorId !== prayerOverview()?.bot
      )
        return;
      clearTimeout(soon);
      soon = setTimeout(look, 300 + Math.random() * SPREAD_MS);
    };
    const current = client();
    current.addListener("messageCreate", onPost);
    document.addEventListener("visibilitychange", look);
    onCleanup(() => {
      clearInterval(timer);
      clearTimeout(soon);
      current.removeListener("messageCreate", onPost);
      document.removeEventListener("visibilitychange", look);
    });
  });

  /** Change a card in every list it's in */
  function patch(id: number, fields: Partial<PrayerCard>) {
    const fix = (list: PrayerCard[]) =>
      list.map((card) => (card.id === id ? { ...card, ...fields } : card));
    setWall(
      (now) =>
        now && {
          ...now,
          requests: fix(now.requests),
          answered: fix(now.answered),
          mine: fix(now.mine),
        },
    );
  }

  /** Count someone in right away, and put it back if that fails */
  async function pray(card: PrayerCard) {
    const on = !card.prayed;
    patch(card.id, { prayed: on, count: card.count + (on ? 1 : -1) });
    try {
      const { prayed, count } = await setPraying(auth(), card.id, on);
      patch(card.id, { prayed, count });
      return { prayed, count };
    } catch (err) {
      patch(card.id, { prayed: card.prayed, count: card.count });
      setProblem((err as Error).message);
      if (err instanceof PrayerRefusal) void look();
    }
  }

  const shown = createMemo(() => {
    switch (view()) {
      case "answered":
        return wall()?.answered ?? [];
      case "mine":
        return wall()?.mine ?? [];
      case "reported":
        return forStaff()?.reported ?? [];
      case "removed":
        return forStaff()?.removed ?? [];
      default:
        return wall()?.requests ?? [];
    }
  });

  return (
    <Scroll>
      <Column>
        <Show when={problem()}>
          <Problem role="alert">{problem()}</Problem>
        </Show>
        <Switch>
          <Match when={page() === "ask"}>
            <Ask
              wall={wall()}
              onBack={back}
              onDone={(id) => {
                void look();
                navigate(`${location.pathname}?prayer=${id}`, {
                  replace: true,
                });
              }}
            />
          </Match>
          <Match when={openId()} keyed>
            {(id) => (
              <One
                id={id}
                channel={props.channel}
                wallDays={wall()?.wallDays ?? 14}
                onPray={pray}
                onChanged={look}
                onBack={back}
              />
            )}
          </Match>
          <Match when={true}>
            <Show when={wall()}>
              {(now) => (
                <>
                  <List
                    wall={now()}
                    forStaff={forStaff()}
                    view={view()}
                    setView={setView}
                    cards={shown()}
                    onAsk={() => go("ask")}
                    onOpen={(id) => go(String(id))}
                    onPray={pray}
                  />
                </>
              )}
            </Show>
          </Match>
        </Switch>
      </Column>
    </Scroll>
  );
}

function List(props: {
  wall: PrayerWallList;
  forStaff?: { reported: PrayerCard[]; removed: PrayerCard[] };
  view: View;
  setView: (view: View) => void;
  cards: PrayerCard[];
  onAsk: () => void;
  onOpen: (id: number) => void;
  onPray: (card: PrayerCard) => Promise<unknown>;
}) {
  const { t } = useLingui();
  const fresh = () =>
    props.wall.mine.reduce((sum, card) => sum + (card.fresh ?? 0), 0);

  const Chip = (chip: { at: View; count?: string; children: JSX.Element }) => (
    <ChipButton
      type="button"
      aria-pressed={props.view === chip.at}
      onClick={() => props.setView(chip.at)}
    >
      {chip.children}
      <Show when={chip.count}>
        <span>{chip.count}</span>
      </Show>
    </ChipButton>
  );

  return (
    <>
      <AskBar>
        <p>
          <Trans>Need prayer? This community is here for you.</Trans>
        </p>
        <Button isDisabled={!props.wall.canAsk} onPress={props.onAsk}>
          <Symbol size={20} marginInlineEnd="6px">
            add
          </Symbol>
          <Trans>Ask for prayer</Trans>
        </Button>
      </AskBar>
      <Show when={!props.wall.canAsk}>
        <Small>
          <Trans>
            You have {props.wall.maxOpen} requests on the wall. To ask for
            something new, mark one as answered first.
          </Trans>
        </Small>
      </Show>

      <Chips role="group" aria-label={t`Which requests to show`}>
        <Chip at="wall">
          <Trans>Needs prayer</Trans>
        </Chip>
        <Chip at="answered">
          <Trans>Answered</Trans>
        </Chip>
        <Show when={props.wall.mine.length}>
          <Chip at="mine" count={fresh() ? `+${fresh()}` : ""}>
            <Trans>Mine</Trans>
          </Chip>
        </Show>
        <Show when={props.forStaff?.reported.length}>
          {(count) => (
            <Chip at="reported" count={String(count())}>
              <Trans>Reported</Trans>
            </Chip>
          )}
        </Show>
        <Show when={props.forStaff?.removed.length}>
          <Chip at="removed">
            <Trans>Taken down</Trans>
          </Chip>
        </Show>
      </Chips>

      <For each={props.cards} fallback={<Nothing view={props.view} />}>
        {(card) => (
          <RequestCard
            card={card}
            onOpen={() => props.onOpen(card.id)}
            onPray={() => props.onPray(card)}
          />
        )}
      </For>

      <Small>
        <Trans>
          Nobody from VOF will ever message you privately for money. If someone
          does, it's a scam.
        </Trans>
      </Small>
    </>
  );
}

function Nothing(props: { view: View }) {
  return (
    <Empty>
      <Symbol size={44}>volunteer_activism</Symbol>
      <p>
        <Switch>
          <Match when={props.view === "wall"}>
            <Trans>
              No requests right now. If something is on your heart, tap{" "}
              <strong>Ask for prayer</strong>.
            </Trans>
          </Match>
          <Match when={props.view === "answered"}>
            <Trans>Good news will show here when a prayer is answered.</Trans>
          </Match>
          <Match when={props.view === "mine"}>
            <Trans>You haven't asked for prayer yet.</Trans>
          </Match>
          <Match when={true}>
            <Trans>Nothing here.</Trans>
          </Match>
        </Switch>
      </p>
    </Empty>
  );
}

/** Name and picture of who asked, unless they'd rather not say */
function By(props: { card: PrayerCard; size?: number }) {
  const client = useClient();
  const user = () =>
    props.card.by ? client().users.get(props.card.by.id) : undefined;

  return (
    <Who>
      <Show
        when={props.card.by}
        fallback={
          <>
            <Symbol size={props.size ?? 22}>person</Symbol>
            <Show
              when={props.card.mine}
              fallback={<Trans>A member, name hidden</Trans>}
            >
              <Trans>You, name hidden</Trans>
            </Show>
          </>
        }
      >
        {(by) => (
          <>
            <Avatar
              size={props.size ?? 22}
              src={user()?.avatarURL}
              fallback={by().name}
            />
            <span>{by().name}</span>
          </>
        )}
      </Show>
    </Who>
  );
}

function PrayButton(props: {
  card: PrayerCard;
  large?: boolean;
  onPray: () => Promise<unknown>;
}) {
  const [busy, setBusy] = createSignal(false);
  return (
    <Pray
      type="button"
      large={props.large}
      aria-pressed={props.card.prayed}
      disabled={busy()}
      onClick={async () => {
        setBusy(true);
        await props.onPray();
        setBusy(false);
      }}
    >
      <Symbol size={props.large ? 24 : 20} fill={props.card.prayed}>
        volunteer_activism
      </Symbol>
      <Show when={props.card.prayed} fallback={<Trans>I'm praying</Trans>}>
        <Trans>You're praying</Trans>
      </Show>
    </Pray>
  );
}

/** How many people are praying, in words that fit any number */
function Count(props: { card: PrayerCard }) {
  return (
    <CountText>
      <Switch
        fallback={
          <Plural
            value={props.card.count}
            one="# person praying"
            other="# people praying"
          />
        }
      >
        <Match when={props.card.state === "answered"}>
          <Plural
            value={props.card.count}
            one="# person prayed"
            other="# people prayed"
          />
        </Match>
        <Match when={!props.card.count && props.card.mine}>
          <Trans>Waiting for the first prayer</Trans>
        </Match>
        <Match when={!props.card.count}>
          <Trans>Be the first to pray</Trans>
        </Match>
      </Switch>
      <Show when={props.card.fresh}>
        {(fresh) => (
          <Pill tone="now">
            <Trans>{fresh()} new</Trans>
          </Pill>
        )}
      </Show>
    </CountText>
  );
}

function RequestCard(props: {
  card: PrayerCard;
  onOpen: () => void;
  onPray: () => Promise<unknown>;
}) {
  return (
    <Card data-done={props.card.prayed ? "" : undefined}>
      <OpenButton type="button" onClick={() => props.onOpen()}>
        <Title>{props.card.title}</Title>
        <Show when={props.card.answered || props.card.preview}>
          <Preview>
            <Show when={props.card.answered}>✨ </Show>
            {props.card.answered || props.card.preview}
          </Preview>
        </Show>
        <Line>
          <By card={props.card} />
          <Faint>
            · <Ago at={props.card.answeredAt ?? props.card.at} />
          </Faint>
          <State card={props.card} />
        </Line>
      </OpenButton>
      <Foot>
        <Count card={props.card} />
        <Show when={props.card.onWall && !props.card.mine}>
          <PrayButton card={props.card} onPray={props.onPray} />
        </Show>
      </Foot>
    </Card>
  );
}

function State(props: { card: PrayerCard }) {
  return (
    <Switch>
      <Match when={props.card.state === "removed"}>
        <Pill tone="quiet">
          <Trans>Taken down</Trans>
        </Pill>
      </Match>
      <Match when={props.card.state === "answered"}>
        <Pill tone="now">
          <Trans>Answered</Trans>
        </Pill>
      </Match>
      <Match when={props.card.mine && !props.card.onWall}>
        <Pill tone="quiet">
          <Trans>Off the wall</Trans>
        </Pill>
      </Match>
      <Match when={props.card.mine}>
        <Pill tone="quiet">
          <Trans>Yours</Trans>
        </Pill>
      </Match>
      <Match when={props.card.reported}>
        <Pill tone="quiet">
          <Trans>Reported</Trans>
        </Pill>
      </Match>
    </Switch>
  );
}

function Top(props: { onBack: () => void; children: JSX.Element }) {
  const { t } = useLingui();
  return (
    <TopBar>
      <IconButton onPress={props.onBack} aria-label={t`Back`}>
        <Symbol>arrow_back</Symbol>
      </IconButton>
      <h2>{props.children}</h2>
    </TopBar>
  );
}

/** Always with the form, and in full when what they wrote sounds like it */
function Care() {
  return (
    <CareBox role="alert">
      <Symbol size={26} fill>
        favorite
      </Symbol>
      <div>
        <strong>
          <Trans>
            You matter, and you don't have to go through this alone.
          </Trans>
        </strong>
        <p>
          <Trans>
            If you or someone you know is thinking about suicide, you can talk
            to someone right now, day or night, for free in the US. Call or text{" "}
            <a href="tel:988">988</a>. If someone is in danger, call{" "}
            <a href="tel:911">911</a>.
          </Trans>
        </p>
        <p>
          <Trans>We've also let our moderators know, so they can help.</Trans>
        </p>
        <Button size="sm" variant="text" onPress={() => setCare(false)}>
          <Trans>Close</Trans>
        </Button>
      </div>
    </CareBox>
  );
}

function Field(props: {
  label: string;
  hint?: string;
  rows?: number;
  max: number;
  value: string;
  onInput: (value: string) => void;
}) {
  const id = createUniqueId();
  const common = () => ({
    id,
    maxLength: props.max,
    placeholder: props.hint,
    value: props.value,
    // the app sends keys pressed anywhere to the message box
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Escape") event.stopPropagation();
    },
  });
  return (
    <FieldBox>
      <label for={id}>{props.label}</label>
      <Show
        when={props.rows}
        fallback={
          <input
            type="text"
            autocomplete="off"
            {...common()}
            onInput={(event) => props.onInput(event.currentTarget.value)}
          />
        }
      >
        <textarea
          rows={props.rows}
          {...common()}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
      </Show>
    </FieldBox>
  );
}

function Ask(props: {
  wall?: PrayerWallList;
  onBack: () => void;
  onDone: (id: number) => void;
}) {
  const { t } = useLingui();
  const client = useClient();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const write = (fields: Partial<ReturnType<typeof draft>>) =>
    setDraft((now) => ({ ...now, ...fields }));

  async function send() {
    setBusy(true);
    setError("");
    try {
      const { request, care } = await askForPrayer(
        client().authenticationHeader as Auth,
        draft(),
      );
      setDraft({ title: "", text: "", hidden: false, notes: true });
      setCare(care);
      props.onDone(request.id);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <Top onBack={props.onBack}>
        <Trans>Ask for prayer</Trans>
      </Top>
      <Field
        label={t`What do you need prayer for?`}
        hint={t`For example: My dad's surgery on Tuesday`}
        max={MAX_TITLE}
        value={draft().title}
        onInput={(title) => write({ title })}
      />
      <Field
        label={t`Tell us more, if you like`}
        rows={5}
        max={MAX_TEXT}
        value={draft().text}
        onInput={(text) => write({ text })}
      />
      <Option>
        <Checkbox
          checked={draft().hidden}
          onChange={(event) => write({ hidden: event.currentTarget.checked })}
        >
          <Trans>Hide my name</Trans>
        </Checkbox>
        <Small>
          <Trans>
            Other members won't see who asked. Our moderators can, to keep
            everyone safe.
          </Trans>
        </Small>
      </Option>
      <Option>
        <Checkbox
          checked={draft().notes}
          onChange={(event) => write({ notes: event.currentTarget.checked })}
        >
          <Trans>Tell me when people are praying</Trans>
        </Checkbox>
        <Small>
          <Trans>At most one private message a day, from VOF Guard.</Trans>
        </Small>
      </Option>
      <Box>
        <p>
          <Trans>
            Every member can read this, so leave out phone numbers, addresses
            and other people's full names.
          </Trans>
        </p>
        <p>
          <Trans>
            In an emergency, call <a href="tel:911">911</a>. If you're thinking
            about suicide, call or text <a href="tel:988">988</a> any time.
          </Trans>
        </p>
      </Box>
      <Show when={error()}>
        <Problem role="alert">{error()}</Problem>
      </Show>
      <Button isDisabled={busy() || !draft().title.trim()} onPress={send}>
        <Show when={!busy()} fallback={<Trans>Sending…</Trans>}>
          <Trans>Put it on the Prayer Wall</Trans>
        </Show>
      </Button>
      <Small>
        <Trans>
          It stays up for {props.wall?.wallDays ?? 14} days. You can keep it
          longer, or take it down any time.
        </Trans>
      </Small>
    </>
  );
}

type Panel = "update" | "answered" | "report" | "delete" | "takedown";

function One(props: {
  id: number;
  channel: Channel;
  wallDays: number;
  onPray: (
    card: PrayerCard,
  ) => Promise<{ prayed: boolean; count: number } | undefined>;
  onChanged: () => Promise<void>;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const client = useClient();
  const state = useState();
  const auth = () => client().authenticationHeader as Auth;

  const [request, setRequest] = createSignal<PrayerRequest>();
  const [problem, setProblem] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [panel, setPanel] = createSignal<Panel>();
  const [text, setText] = createSignal("");
  let gone = false;
  onCleanup(() => {
    gone = true;
    setCare(false);
  });

  const show = (found: PrayerRequest) => {
    if (gone) return;
    // opening it counted the new ones as seen; keep saying so while it's open
    const fresh = found.fresh || request()?.fresh;
    setRequest({ ...found, fresh });
  };

  onMount(async () => {
    try {
      show((await fetchPrayer(auth(), props.id)).request);
      if (request()?.fresh) void props.onChanged();
    } catch (err) {
      setProblem((err as Error).message);
    }
  });

  const toggle = (which: Panel) => {
    setText("");
    setProblem("");
    setPanel((now) => (now === which ? undefined : which));
  };

  /** Run one change, then show how things are after it */
  async function change(
    action: Parameters<typeof changePrayer>[2],
    body?: Parameters<typeof changePrayer>[3],
  ) {
    setBusy(true);
    setProblem("");
    try {
      const now = await changePrayer(auth(), props.id, action, body);
      show(now.request);
      if (now.care) setCare(true);
      setPanel();
      setText("");
      void props.onChanged();
    } catch (err) {
      setProblem((err as Error).message);
    }
    setBusy(false);
  }

  async function remove() {
    setBusy(true);
    try {
      await deletePrayer(auth(), props.id);
      void props.onChanged();
      props.onBack();
    } catch (err) {
      setProblem((err as Error).message);
    }
    setBusy(false);
  }

  async function report(why: ReportReason) {
    setBusy(true);
    try {
      await reportPrayer(auth(), props.id, why);
      setRequest((now) => now && { ...now, reportedByMe: true });
      setPanel();
    } catch (err) {
      setProblem((err as Error).message);
    }
    setBusy(false);
  }

  /** To the chat, answering the bot's line about this request */
  async function encourage(line: string | null) {
    const me = client().user!.id;
    const draftBefore = state.draft.getDraft(props.channel.id).replies ?? [];
    if (line && !draftBefore.some((reply) => reply.id === line)) {
      try {
        const message = await props.channel.fetchMessage(line);
        state.draft.addReply(message, me);
        // the bot doesn't need to be told
        state.draft.toggleReplyMention(props.channel.id, line);
      } catch {
        /* staff deleted that line: they can still write */
      }
    }
    setPrayerTab("chat");
  }

  const reasons: { why: ReportReason; label: () => string }[] = [
    { why: "danger", label: () => t`Someone may be in danger` },
    { why: "money", label: () => t`Asking for money, or a scam` },
    { why: "private", label: () => t`Shares someone's private details` },
    { why: "unkind", label: () => t`Unkind, or not a prayer` },
  ];

  return (
    <>
      <Top onBack={props.onBack}>
        <Trans>Prayer request</Trans>
      </Top>
      <Show when={care()}>
        <Care />
      </Show>
      <Show when={problem()}>
        <Problem role="alert">{problem()}</Problem>
      </Show>
      <Show when={request()}>
        {(now) => (
          <>
            <Article>
              <h3>{now().title}</h3>
              <Line>
                <By card={now()} size={28} />
                <Faint>
                  · <Ago at={now().at} />
                </Faint>
                <State card={now()} />
              </Line>
              <Show when={now().text}>
                <Words>{now().text}</Words>
              </Show>
              <For each={now().updates}>
                {(update) => (
                  <Update>
                    <Faint>
                      <Trans>Update</Trans> · <Ago at={update.at} />
                    </Faint>
                    <Words>{update.text}</Words>
                  </Update>
                )}
              </For>
              <Show when={now().answeredAt}>
                {(at) => (
                  <Update good>
                    <strong>
                      ✨ <Trans>Answered prayer</Trans>
                    </strong>{" "}
                    <Faint>
                      · <Ago at={at()} />
                    </Faint>
                    <Show when={now().answered}>
                      <Words>{now().answered}</Words>
                    </Show>
                  </Update>
                )}
              </Show>
              <Count card={now()} />
            </Article>

            <Show when={now().onWall && !now().mine}>
              <PrayButton
                large
                card={now()}
                onPray={async () => {
                  const after = await props.onPray(now());
                  if (after) setRequest((r) => r && { ...r, ...after });
                }}
              />
            </Show>

            <Show when={now().mine}>
              <Mine
                request={now()}
                busy={busy()}
                wallDays={props.wallDays}
                panel={panel()}
                onPanel={toggle}
                onChange={change}
              />
            </Show>

            <Show when={panel() === "update" || panel() === "answered"}>
              <Box ref={reveal}>
                <Field
                  label={
                    panel() === "update"
                      ? t`How are things going?`
                      : t`Share the good news, if you like`
                  }
                  rows={4}
                  max={MAX_TEXT}
                  value={text()}
                  onInput={setText}
                />
                <Line>
                  <Button
                    isDisabled={
                      busy() || (panel() === "update" && !text().trim())
                    }
                    onPress={() =>
                      change(panel() as "update" | "answered", {
                        text: text(),
                      })
                    }
                  >
                    <Show
                      when={panel() === "update"}
                      fallback={<Trans>Mark as answered</Trans>}
                    >
                      <Trans>Add update</Trans>
                    </Show>
                  </Button>
                  <Button variant="text" onPress={() => setPanel()}>
                    <Trans>Cancel</Trans>
                  </Button>
                </Line>
              </Box>
            </Show>
            <Show when={panel() === "delete"}>
              <Box ref={reveal}>
                <p>
                  <Trans>
                    Delete this request? It's gone for everyone, and you can't
                    get it back.
                  </Trans>
                </p>
                <Line>
                  <Button isDisabled={busy()} onPress={remove}>
                    <Trans>Yes, delete it</Trans>
                  </Button>
                  <Button variant="text" onPress={() => setPanel()}>
                    <Trans>Cancel</Trans>
                  </Button>
                </Line>
              </Box>
            </Show>

            {/* with a hidden name, writing there would give them away */}
            <Show
              when={now().state !== "removed" && !(now().mine && now().hidden)}
            >
              <Button variant="tonal" onPress={() => encourage(now().line)}>
                <Symbol size={20} marginInlineEnd="6px">
                  chat
                </Symbol>
                <Show
                  when={now().mine}
                  fallback={<Trans>Write encouragement in Chat</Trans>}
                >
                  <Trans>Say something in Chat</Trans>
                </Show>
              </Button>
            </Show>

            <Show when={!now().mine && now().state !== "removed"}>
              <Show
                when={!now().reportedByMe}
                fallback={
                  <Small>
                    <Trans>
                      Thank you. Our moderators will take a look. Nobody is told
                      who reported it.
                    </Trans>
                  </Small>
                }
              >
                <Button
                  size="sm"
                  variant="text"
                  onPress={() => toggle("report")}
                >
                  <Symbol size={18} marginInlineEnd="6px">
                    flag
                  </Symbol>
                  <Trans>Report this to our moderators</Trans>
                </Button>
              </Show>
              <Show when={panel() === "report"}>
                <Box ref={reveal}>
                  <strong>
                    <Trans>What's wrong?</Trans>
                  </strong>
                  <For each={reasons}>
                    {({ why, label }) => (
                      <Choice
                        type="button"
                        disabled={busy()}
                        onClick={() => report(why)}
                      >
                        {label()}
                      </Choice>
                    )}
                  </For>
                </Box>
              </Show>
            </Show>

            <Show when={now().staff}>
              {(staff) => (
                <StaffBox>
                  <strong>
                    <Symbol size={18}>shield_person</Symbol>
                    <Trans>Only staff see this</Trans>
                  </strong>
                  <p>
                    <Trans>
                      Asked by {staff().by.name} ({staff().by.username})
                    </Trans>
                  </p>
                  <Show when={staff().hidden}>
                    <Small>
                      <Trans>
                        They chose to hide their name. Please don't tell anyone.
                      </Trans>
                    </Small>
                  </Show>
                  <For each={staff().reports}>
                    {(report) => (
                      <p>
                        🚩 {reasons.find((r) => r.why === report.why)?.label()}{" "}
                        <Faint>
                          · <Ago at={report.at} />
                        </Faint>
                      </p>
                    )}
                  </For>
                  <Show when={staff().removedBy}>
                    {(name) => (
                      <p>
                        <Trans>Taken down by {name()}</Trans>
                      </p>
                    )}
                  </Show>
                  <Line>
                    <Show
                      when={now().state !== "removed"}
                      fallback={
                        <Button
                          size="sm"
                          variant="tonal"
                          isDisabled={busy()}
                          onPress={() => change("putback")}
                        >
                          <Trans>Put it back</Trans>
                        </Button>
                      }
                    >
                      <Show when={staff().reports.length}>
                        <Button
                          size="sm"
                          variant="tonal"
                          isDisabled={busy()}
                          onPress={() => change("dismiss")}
                        >
                          <Trans>It's fine</Trans>
                        </Button>
                      </Show>
                      <Button
                        size="sm"
                        variant="tonal"
                        isDisabled={busy()}
                        onPress={() => toggle("takedown")}
                      >
                        <Trans>Take it down</Trans>
                      </Button>
                    </Show>
                  </Line>
                  <Show when={panel() === "takedown"}>
                    <p>
                      <Trans>
                        Take it off the wall? The member gets a message that
                        staff did this, without your name.
                      </Trans>
                    </p>
                    <Line>
                      <Button
                        size="sm"
                        isDisabled={busy()}
                        onPress={() => change("takedown")}
                      >
                        <Trans>Yes, take it down</Trans>
                      </Button>
                      <Button
                        size="sm"
                        variant="text"
                        onPress={() => setPanel()}
                      >
                        <Trans>Cancel</Trans>
                      </Button>
                    </Line>
                  </Show>
                </StaffBox>
              )}
            </Show>
          </>
        )}
      </Show>
    </>
  );
}

/** Something that opened may be below the edge of a phone's screen */
const reveal = (el: HTMLElement) =>
  requestAnimationFrame(() =>
    el.scrollIntoView({ block: "nearest", behavior: "smooth" }),
  );

/** What the writer can do with their own request */
function Mine(props: {
  request: PrayerRequest;
  busy: boolean;
  wallDays: number;
  panel?: Panel;
  onPanel: (panel: Panel) => void;
  onChange: (
    action: Parameters<typeof changePrayer>[2],
    body?: Parameters<typeof changePrayer>[3],
  ) => Promise<void>;
}) {
  const open = () => props.request.state === "open";
  return (
    <>
      <Show when={props.request.state === "removed"}>
        <Box>
          <Trans>
            Staff took this down. Tap Get help if you have a question about it.
          </Trans>
        </Box>
      </Show>
      <Show when={props.request.canRenew}>
        <Box>
          <p>
            <Show
              when={props.request.onWall}
              fallback={
                <Trans>
                  This left the wall after {props.wallDays} days. Do you still
                  need prayer?
                </Trans>
              }
            >
              <Trans>
                This leaves the wall soon. Do you still need prayer?
              </Trans>
            </Show>
          </p>
          <Button
            isDisabled={props.busy}
            onPress={() => props.onChange("renew")}
          >
            <Trans>Still need prayer</Trans>
          </Button>
        </Box>
      </Show>
      <Line>
        <Show when={open()}>
          <Button onPress={() => props.onPanel("answered")}>
            <Symbol size={20} marginInlineEnd="6px">
              celebration
            </Symbol>
            <Trans>It's answered</Trans>
          </Button>
          <Show when={props.request.canUpdate}>
            <Button variant="tonal" onPress={() => props.onPanel("update")}>
              <Trans>Add an update</Trans>
            </Button>
          </Show>
        </Show>
        <Button variant="text" onPress={() => props.onPanel("delete")}>
          <Trans>Delete</Trans>
        </Button>
      </Line>
      <Show when={open() && !props.panel}>
        <Checkbox
          checked={props.request.notes}
          onChange={(event) =>
            props.onChange("notes", { on: event.currentTarget.checked })
          }
        >
          <Trans>Tell me when people are praying</Trans>
        </Checkbox>
      </Show>
    </>
  );
}

/**
 * The two sides of the room. Chat gets a dot when members wrote something that
 * hasn't been read.
 */
export function PrayerTabs(props: {
  tab: "wall" | "chat";
  unread: boolean;
  onPick: (tab: "wall" | "chat") => void;
}) {
  const { t } = useLingui();
  return (
    <TabRow role="tablist" aria-label={t`Prayer Wall or chat`}>
      <TabButton
        type="button"
        role="tab"
        aria-selected={props.tab === "wall"}
        onClick={() => props.onPick("wall")}
      >
        <Symbol size={20}>volunteer_activism</Symbol>
        <Trans>Prayer Wall</Trans>
      </TabButton>
      <TabButton
        type="button"
        role="tab"
        aria-selected={props.tab === "chat"}
        onClick={() => props.onPick("chat")}
      >
        <Symbol size={20}>chat</Symbol>
        <Trans>Chat</Trans>
        <Show when={props.unread}>
          <Dot aria-label={t`unread`} />
        </Show>
      </TabButton>
    </TabRow>
  );
}

const Scroll = styled("div", {
  base: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    color: "var(--md-sys-color-on-surface)",
    lineHeight: 1.45,
  },
});

const Column = styled("div", {
  base: {
    width: "100%",
    maxWidth: "680px",
    marginInline: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "14px 8px 28px",
    "& a": {
      color: "var(--md-sys-color-primary)",
      textDecoration: "underline",
    },
  },
});

const AskBar = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    fontWeight: 600,
    // every line counts there
    _phone: { "& > p": { display: "none" }, "& > button": { flex: 1 } },
  },
});

const Chips = styled("div", {
  base: { display: "flex", flexWrap: "wrap", gap: "6px" },
});

const ChipButton = styled("button", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "40px",
    padding: "4px 14px",
    borderRadius: "20px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "transparent",
    "&[aria-pressed=true]": {
      borderColor: "transparent",
      color: "var(--md-sys-color-on-primary)",
      background: "var(--md-sys-color-primary)",
    },
  },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    borderRadius: "16px",
    background: "var(--md-sys-color-surface-container-high)",
    // prayed for: still there, but the others stand out
    "&[data-done]": {
      background: "var(--md-sys-color-surface-container-low)",
    },
  },
});

const OpenButton = styled("button", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "14px 16px 6px",
    border: "none",
    borderRadius: "16px",
    textAlign: "start",
    cursor: "pointer",
    color: "inherit",
    background: "transparent",
    "&:hover h3": { textDecoration: "underline" },
  },
});

const Title = styled("h3", {
  base: { fontSize: "17px", fontWeight: 650, overflowWrap: "anywhere" },
});

const Preview = styled("span", {
  base: {
    fontSize: "15px",
    lineClamp: 1,
    overflowWrap: "anywhere",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Line = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
    fontSize: "14px",
  },
});

const Who = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "14px",
    fontWeight: 600,
    overflowWrap: "anywhere",
  },
});

const Faint = styled("span", {
  base: {
    fontSize: "13px",
    fontWeight: 400,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Foot = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    minHeight: "44px",
    padding: "2px 12px 12px 16px",
  },
});

const CountText = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "14px",
    fontWeight: 600,
    color: "var(--md-sys-color-primary)",
  },
});

const Pray = styled("button", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    minHeight: "44px",
    padding: "8px 18px",
    borderRadius: "22px",
    border: "1px solid transparent",
    fontSize: "15px",
    fontWeight: 650,
    cursor: "pointer",
    color: "var(--md-sys-color-on-primary)",
    background: "var(--md-sys-color-primary)",
    "&[aria-pressed=true]": {
      color: "var(--md-sys-color-primary)",
      borderColor: "var(--md-sys-color-primary)",
      background: "transparent",
    },
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-on-surface)",
      outlineOffset: "2px",
    },
  },
  variants: {
    large: {
      true: { minHeight: "54px", borderRadius: "27px", fontSize: "18px" },
    },
  },
});

const Small = styled("p", {
  base: { fontSize: "13px", color: "var(--md-sys-color-on-surface-variant)" },
});

const Empty = styled("div", {
  base: {
    padding: "40px 16px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
    textAlign: "center",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const TopBar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    "& h2": { fontSize: "18px", fontWeight: 650 },
  },
});

const Article = styled("article", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "18px",
    borderRadius: "16px",
    background: "var(--md-sys-color-surface-container-high)",
    "& > h3": {
      fontSize: "21px",
      fontWeight: 650,
      lineHeight: 1.3,
      overflowWrap: "anywhere",
    },
  },
});

const Words = styled("p", {
  base: {
    fontSize: "16px",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    userSelect: "text",
  },
});

const Update = styled("div", {
  base: {
    paddingInlineStart: "12px",
    borderInlineStart: "3px solid var(--md-sys-color-outline-variant)",
  },
  variants: {
    good: {
      true: { borderInlineStartColor: "var(--md-sys-color-primary)" },
    },
  },
});

const Option = styled("div", {
  base: { "& > p": { paddingInlineStart: "42px", marginTop: "-6px" } },
});

const Box = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: "10px",
    padding: "14px 16px",
    borderRadius: "14px",
    fontSize: "14px",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const StaffBox = styled(Box, {
  base: {
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-primary) 45%, transparent)",
    background:
      "color-mix(in srgb, var(--md-sys-color-primary) 8%, transparent)",
    "& > strong": {
      display: "flex",
      alignItems: "center",
      gap: "6px",
      color: "var(--md-sys-color-primary)",
    },
  },
});

const CareBox = styled("div", {
  base: {
    display: "flex",
    gap: "12px",
    padding: "16px",
    borderRadius: "16px",
    fontSize: "16px",
    border: "2px solid var(--md-sys-color-primary)",
    background:
      "color-mix(in srgb, var(--md-sys-color-primary) 10%, transparent)",
    "& > :first-child": {
      flexShrink: 0,
      color: "var(--md-sys-color-primary)",
    },
    "& > div": { display: "flex", flexDirection: "column", gap: "8px" },
    "& button": { alignSelf: "flex-start" },
  },
});

const Choice = styled("button", {
  base: {
    minHeight: "46px",
    padding: "8px 14px",
    borderRadius: "12px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    fontSize: "15px",
    textAlign: "start",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "transparent",
    "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
  },
});

const FieldBox = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    "& label": { fontSize: "15px", fontWeight: 650 },
    "& input, & textarea": {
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
});

const Problem = styled("p", {
  base: { color: "var(--md-sys-color-error)", fontWeight: 600 },
});

const TabRow = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    gap: "4px",
    width: "100%",
    maxWidth: "680px",
    marginInline: "auto",
    marginTop: "8px",
    padding: "4px",
    borderRadius: "26px",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const TabButton = styled("button", {
  base: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    minHeight: "44px",
    border: "none",
    borderRadius: "22px",
    fontSize: "15px",
    fontWeight: 650,
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface-variant)",
    background: "transparent",
    "&[aria-selected=true]": {
      color: "var(--md-sys-color-primary)",
      background: "var(--md-sys-color-surface-container-lowest)",
    },
  },
});

const Dot = styled("span", {
  base: {
    width: "9px",
    height: "9px",
    borderRadius: "50%",
    background: "var(--md-sys-color-primary)",
  },
});

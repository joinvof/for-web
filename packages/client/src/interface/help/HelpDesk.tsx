import {
  For,
  JSX,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Channel, Message } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  type Auth,
  type DeskAction,
  type DeskOverview,
  type DeskSummary,
  type DeskTicket,
  HelpRefusal,
  deskAction,
  fetchDesk,
  fetchDeskTicket,
} from "@revolt/common/lib/help";
import { Avatar, Button, IconButton, Time } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Ago, Pill, TicketComposer, TicketMessages } from "./TicketParts";
import { topicIcon, topicTitle } from "./topics";

/** The bot's posts already announce most changes; this catches the rest */
const LOOK_MS = 10_000;

const FILTERS = ["waiting", "mine", "answered", "solved"] as const;
type Filter = (typeof FILTERS)[number];

const fits: Record<Filter, (ticket: DeskSummary) => boolean> = {
  waiting: (ticket) => ticket.state === "open" && ticket.waiting === "staff",
  mine: (ticket) => ticket.state === "open" && ticket.mine,
  answered: (ticket) => ticket.state === "open" && ticket.waiting === "member",
  solved: (ticket) => ticket.state === "solved",
};

/** Same thing as before? Then leave the page alone, so pictures don't reload */
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * VOF: what staff see in the Help Desk room instead of messages. The service
 * decides who may see and do what; a button shown here is only an offer.
 */
export function HelpDesk(props: { channel: Channel }) {
  const { t } = useLingui();
  const client = useClient();
  const auth = () => client().authenticationHeader as Auth;

  const [desk, setDesk] = createSignal<DeskOverview>();
  const [problem, setProblem] = createSignal("");
  const [filter, setFilter] = createSignal<Filter>("waiting");
  const [selected, setSelected] = createSignal<number>();

  const all = () => desk()?.tickets ?? [];
  const shown = createMemo(() => {
    const list = all().filter(fits[filter()]);
    if (filter() === "solved")
      return list.sort((a, b) => (b.solvedAt ?? 0) - (a.solvedAt ?? 0));
    // whoever waited longest comes first, a scam report before anything else
    return list.sort(
      (a, b) =>
        Number(b.urgent && b.waiting === "staff") -
          Number(a.urgent && a.waiting === "staff") ||
        a.waitingSince - b.waitingSince,
    );
  });

  async function look() {
    if (document.visibilityState !== "visible") return;
    try {
      const now = await fetchDesk(auth());
      setProblem("");
      if (!same(now, desk())) setDesk(now);
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  onMount(() => {
    void look();
    const timer = setInterval(look, LOOK_MS);
    const onPost = (message: Message) => {
      if (message.channelId === props.channel.id) void look();
    };
    const current = client();
    current.addListener("messageCreate", onPost);
    document.addEventListener("visibilitychange", look);
    onCleanup(() => {
      clearInterval(timer);
      current.removeListener("messageCreate", onPost);
      document.removeEventListener("visibilitychange", look);
    });
  });

  const label = (key: Filter) =>
    ({
      waiting: t`Waiting`,
      mine: t`Mine`,
      answered: t`Answered`,
      solved: t`Solved`,
    })[key];

  return (
    <Board data-open={selected() ? "" : undefined}>
      <List>
        <Filters role="group" aria-label={t`Which tickets to show`}>
          <For each={FILTERS}>
            {(key) => (
              <FilterButton
                type="button"
                aria-pressed={filter() === key}
                onClick={() => setFilter(key)}
              >
                {label(key)}
                <Show when={key !== "solved" && desk()}>
                  <span>{all().filter(fits[key]).length}</span>
                </Show>
              </FilterButton>
            )}
          </For>
        </Filters>
        <Show when={problem()}>
          <p role="alert">{problem()}</p>
        </Show>
        <Show when={desk()}>
          <For each={shown()} fallback={<Nothing filter={filter()} />}>
            {(ticket) => (
              <TicketRow
                ticket={ticket}
                selected={selected() === ticket.id}
                onClick={() => setSelected(ticket.id)}
              />
            )}
          </For>
        </Show>
      </List>
      <Detail>
        <Show
          when={selected()}
          keyed
          fallback={
            <Empty>
              <Symbol size={48}>support_agent</Symbol>
              <p>
                <Trans>Pick a ticket to read it.</Trans>
              </p>
            </Empty>
          }
        >
          {(id) => (
            <OneTicket
              id={id}
              quickReplies={desk()?.quickReplies ?? []}
              // the list knows first when something about this ticket changed
              summary={all().find((ticket) => ticket.id === id)}
              onChanged={look}
              onOpen={setSelected}
              onBack={() => setSelected()}
            />
          )}
        </Show>
      </Detail>
    </Board>
  );
}

function Nothing(props: { filter: Filter }) {
  return (
    <Empty>
      <Symbol size={40}>
        {props.filter === "waiting" ? "task_alt" : "inbox"}
      </Symbol>
      <p>
        <Switch>
          <Match when={props.filter === "waiting"}>
            <Trans>All caught up. Nobody is waiting for an answer.</Trans>
          </Match>
          <Match when={props.filter === "mine"}>
            <Trans>
              Nothing here. Open a waiting ticket and tap{" "}
              <strong>I've got it</strong>.
            </Trans>
          </Match>
          <Match when={props.filter === "answered"}>
            <Trans>No tickets are waiting for the member.</Trans>
          </Match>
          <Match when={props.filter === "solved"}>
            <Trans>No solved tickets yet.</Trans>
          </Match>
        </Switch>
      </p>
    </Empty>
  );
}

function TicketRow(props: {
  ticket: DeskSummary;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Row
      type="button"
      aria-current={props.selected}
      urgent={props.ticket.urgent && fits.waiting(props.ticket)}
      onClick={() => props.onClick()}
    >
      <TitleLine>
        <Symbol size={20}>{topicIcon(props.ticket.topic)}</Symbol>
        <strong>{topicTitle(props.ticket.topic)}</strong>
      </TitleLine>
      <Preview>
        {props.ticket.previewFrom === "staff" ? (
          <Trans>Staff:</Trans>
        ) : (
          <b>{props.ticket.by.name}:</b>
        )}{" "}
        {props.ticket.preview || <Trans>A picture</Trans>}
      </Preview>
      <Line>
        <Small>
          #{props.ticket.id} ·{" "}
          <Ago
            at={
              fits.waiting(props.ticket)
                ? props.ticket.waitingSince
                : props.ticket.updatedAt
            }
          />
        </Small>
        <Pills ticket={props.ticket} />
      </Line>
    </Row>
  );
}

function Pills(props: { ticket: DeskSummary }) {
  return (
    <>
      <Show when={props.ticket.kept}>
        <Pill tone="now">
          <Trans>Evidence</Trans>
        </Pill>
      </Show>
      <Show when={props.ticket.level === "admins" && !props.ticket.kept}>
        <Pill tone="now">
          <Trans>Admins</Trans>
        </Pill>
      </Show>
      <Show
        when={props.ticket.state === "open"}
        fallback={
          <Pill tone="done">
            <Trans>Solved</Trans>
          </Pill>
        }
      >
        <Pill tone="quiet">
          <Switch fallback={<Trans>Nobody has it yet</Trans>}>
            <Match when={props.ticket.mine}>
              <Trans>You have it</Trans>
            </Match>
            <Match when={props.ticket.claimedBy}>
              {(who) => <Trans>{who().name} has it</Trans>}
            </Match>
          </Switch>
        </Pill>
      </Show>
    </>
  );
}

function OneTicket(props: {
  id: number;
  quickReplies: DeskOverview["quickReplies"];
  summary: DeskSummary | undefined;
  onChanged: () => Promise<void>;
  onOpen: (id: number) => void;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const client = useClient();
  const auth = () => client().authenticationHeader as Auth;

  const [ticket, setTicket] = createSignal<DeskTicket>();
  const [problem, setProblem] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  /** Which box to write in is open */
  const [writing, setWriting] = createSignal<"reply" | "note" | "pass">(
    "reply",
  );
  const [askKeep, setAskKeep] = createSignal(false);
  const [fill, setFill] = createSignal<{ text: string }>();
  let gone = false;
  onCleanup(() => (gone = true));

  const show = (found: DeskTicket) => {
    if (!gone && !same(found, ticket())) setTicket(found);
  };

  async function look() {
    if (document.visibilityState !== "visible") return;
    try {
      show((await fetchDeskTicket(auth(), props.id)).ticket);
      setProblem("");
    } catch (err) {
      // deleted, or not ours to see any more
      if (err instanceof HelpRefusal) setTicket();
      setProblem((err as Error).message);
    }
  }

  onMount(() => {
    const timer = setInterval(look, LOOK_MS);
    onCleanup(() => clearInterval(timer));
  });
  createEffect(on(() => JSON.stringify(props.summary), look));

  /** Throws when the service says no, for the boxes that keep what was typed */
  async function change(
    action: DeskAction,
    body?: Parameters<typeof deskAction>[3],
  ) {
    setBusy(true);
    setProblem("");
    try {
      show((await deskAction(auth(), props.id, action, body)).ticket);
      void props.onChanged();
    } finally {
      setBusy(false);
    }
  }

  const press = (action: DeskAction, body?: Parameters<typeof deskAction>[3]) =>
    change(action, body).catch(async (err: Error) => {
      // most likely someone else was quicker: show that too
      await look();
      setProblem(err.message);
    });

  return (
    <>
      <Top>
        <BackButton>
          <IconButton onPress={() => props.onBack()} aria-label={t`Back`}>
            <Symbol>arrow_back</Symbol>
          </IconButton>
        </BackButton>
        <Heading>
          <Trans>Ticket #{props.id}</Trans>
        </Heading>
        <Show when={ticket()}>{(now) => <Pills ticket={now()} />}</Show>
      </Top>
      <Show when={problem()}>
        <Problem role="alert">{problem()}</Problem>
      </Show>
      <Show when={ticket()}>
        {(now) => {
          const open = () => now().state === "open";
          /** Someone else said they have it */
          const taken = () => open() && !!now().claimedBy && !now().mine;
          const mayAnswer = () => now().canAct && !taken();

          return (
            <>
              <Member ticket={now()} onOpen={props.onOpen} />

              <Actions>
                <Show when={now().canAct && open()}>
                  <Show when={!now().claimedBy}>
                    <Button
                      size="sm"
                      isDisabled={busy()}
                      onPress={() => press("claim")}
                    >
                      <Trans>I've got it</Trans>
                    </Button>
                  </Show>
                  <Show when={taken()}>
                    <Button
                      size="sm"
                      variant="tonal"
                      isDisabled={busy()}
                      onPress={() => press("claim", { takeOver: true })}
                    >
                      <Trans>Take over</Trans>
                    </Button>
                  </Show>
                  <Show when={now().mine}>
                    <Button
                      size="sm"
                      variant="text"
                      isDisabled={busy()}
                      onPress={() => press("release")}
                    >
                      <Trans>Let it go</Trans>
                    </Button>
                  </Show>
                  <Show when={mayAnswer()}>
                    <Button
                      size="sm"
                      variant="tonal"
                      isDisabled={busy()}
                      onPress={() => press("solve")}
                    >
                      <Symbol size={18} marginInlineEnd="6px">
                        check
                      </Symbol>
                      <Trans>Solved</Trans>
                    </Button>
                  </Show>
                </Show>
                <Show when={now().canAct && !open()}>
                  <Button
                    size="sm"
                    variant="tonal"
                    isDisabled={busy()}
                    onPress={() => press("reopen")}
                  >
                    <Trans>Open again</Trans>
                  </Button>
                </Show>
                <Show
                  when={
                    now().admin &&
                    open() &&
                    now().level === "admins" &&
                    !now().hidden
                  }
                >
                  <Button
                    size="sm"
                    variant="text"
                    isDisabled={busy()}
                    onPress={() => press("back")}
                  >
                    <Trans>Give back to moderators</Trans>
                  </Button>
                </Show>
                {/* "kept" is missing if the service is older than the app */}
                <Show when={now().admin && now().kept !== undefined}>
                  <Button
                    size="sm"
                    variant="text"
                    isDisabled={busy()}
                    onPress={() => setAskKeep((is) => !is)}
                  >
                    <Show
                      when={now().kept}
                      fallback={<Trans>Keep as evidence</Trans>}
                    >
                      <Trans>Stop keeping</Trans>
                    </Show>
                  </Button>
                </Show>
              </Actions>

              <Show when={askKeep()}>
                <Card>
                  <p>
                    <Show
                      when={now().kept}
                      fallback={
                        <Trans>
                          <strong>Keep this as evidence?</strong> It won't be
                          deleted, even if the member solves it or deletes their
                          account. Only admins will see it, and nobody can open
                          its pictures, not even you.
                        </Trans>
                      }
                    >
                      <Trans>
                        <strong>Stop keeping this?</strong> Its pictures open
                        again, and it's deleted like any other ticket. If it was
                        solved more than 90 days ago, that happens right away.
                      </Trans>
                    </Show>
                  </p>
                  <Actions>
                    <Button
                      size="sm"
                      isDisabled={busy()}
                      onPress={async () => {
                        await press(now().kept ? "unkeep" : "keep");
                        setAskKeep(false);
                      }}
                    >
                      <Show
                        when={now().kept}
                        fallback={<Trans>Yes, keep it</Trans>}
                      >
                        <Trans>Yes, stop keeping it</Trans>
                      </Show>
                    </Button>
                    <Button
                      size="sm"
                      variant="text"
                      onPress={() => setAskKeep(false)}
                    >
                      <Trans>Cancel</Trans>
                    </Button>
                  </Actions>
                </Card>
              </Show>

              <Show when={now().kept}>
                <Small>
                  <Trans>
                    Kept as evidence. Only admins can see this ticket, and it's
                    never deleted. Pictures locked away: {now().lockedPictures}
                  </Trans>
                </Small>
              </Show>

              <Show when={now().hidden && !now().kept}>
                <Small>
                  <Trans>
                    Only admins can see this ticket. Moderators only see that
                    there is one for admins.
                  </Trans>
                </Small>
              </Show>

              <TicketMessages
                messages={now().messages}
                mine="staff"
                memberName={now().by.name}
              />

              <Show when={!now().canAct}>
                <Small>
                  <Trans>
                    The admins have this one now. You can still add a note for
                    them.
                  </Trans>
                </Small>
              </Show>
              <Show when={now().canAct && taken()}>
                <Small>
                  <Trans>
                    {now().claimedBy!.name} is answering this one. Tap Take over
                    if they can't finish it.
                  </Trans>
                </Small>
              </Show>

              <Tabs>
                <Show when={mayAnswer()}>
                  <Tab at="reply" icon="reply">
                    <Trans>Answer</Trans>
                  </Tab>
                </Show>
                <Tab at="note" icon="lock">
                  <Trans>Staff note</Trans>
                </Tab>
                <Show when={mayAnswer() && open() && now().level === "mods"}>
                  <Tab at="pass" icon="shield_person">
                    <Trans>Pass to an admin</Trans>
                  </Tab>
                </Show>
              </Tabs>

              <Switch>
                <Match when={writing() === "reply" && mayAnswer()}>
                  <Quick>
                    <For each={props.quickReplies}>
                      {(quick) => (
                        <QuickButton
                          type="button"
                          title={quick.text}
                          onClick={() => setFill({ text: quick.text })}
                        >
                          {quick.title}
                        </QuickButton>
                      )}
                    </For>
                  </Quick>
                  <TicketComposer
                    label={t`Answer ${now().by.name}`}
                    placeholder={t`They see this as "VOF staff", without your name.`}
                    sendLabel={<Trans>Send answer</Trans>}
                    fill={fill()}
                    rows={4}
                    pictures
                    onSend={(sent) => change("reply", sent)}
                  />
                </Match>
                <Match
                  when={
                    writing() === "pass" &&
                    mayAnswer() &&
                    open() &&
                    now().level === "mods"
                  }
                >
                  <TicketComposer
                    tone="note"
                    label={t`What should the admins know?`}
                    placeholder={t`Only staff can read this.`}
                    sendLabel={<Trans>Pass to an admin</Trans>}
                    onSend={async ({ text }) => {
                      await change("pass", { text });
                      setWriting("reply");
                    }}
                  />
                </Match>
                <Match when={true}>
                  <TicketComposer
                    tone="note"
                    label={t`Note for staff`}
                    placeholder={t`The member never sees this.`}
                    sendLabel={<Trans>Save note</Trans>}
                    onSend={({ text }) => change("note", { text })}
                  />
                </Match>
              </Switch>
            </>
          );

          function Tab(tab: {
            at: "reply" | "note" | "pass";
            icon: string;
            children: JSX.Element;
          }) {
            const active = () =>
              writing() === tab.at || (tab.at === "note" && !mayAnswer());
            return (
              <FilterButton
                type="button"
                aria-pressed={active()}
                onClick={() => setWriting(tab.at)}
              >
                <Symbol size={18}>{tab.icon}</Symbol>
                {tab.children}
              </FilterButton>
            );
          }
        }}
      </Show>
    </>
  );
}

/** Who is asking, with what helps to answer them */
function Member(props: { ticket: DeskTicket; onOpen: (id: number) => void }) {
  const client = useClient();
  const user = () => client().users.get(props.ticket.by.id);

  return (
    <Card>
      <Line>
        <Avatar
          size={40}
          src={user()?.animatedAvatarURL}
          fallback={props.ticket.by.name}
        />
        <div>
          <strong>{props.ticket.by.name}</strong>
          <Small>{props.ticket.by.username}</Small>
        </div>
      </Line>
      <Facts>
        <span>{topicTitle(props.ticket.topic)}</span>
        <Show
          when={props.ticket.member.here}
          fallback={
            <span>
              <Trans>Not in this community anymore</Trans>
            </span>
          }
        >
          <Show when={props.ticket.member.joinedAt}>
            <span>
              <Trans>
                Joined <Ago at={props.ticket.member.joinedAt} />
              </Trans>
            </span>
          </Show>
          <For each={props.ticket.member.roles}>
            {(role) => <span>{role}</span>}
          </For>
        </Show>
        <Show when={props.ticket.member.timeoutUntil > Date.now()}>
          <span>
            <Trans>
              In timeout until{" "}
              <Time
                format="datetime"
                value={props.ticket.member.timeoutUntil}
              />
            </Trans>
          </span>
        </Show>
      </Facts>
      <Show when={props.ticket.member.otherTickets.length}>
        <Facts>
          <Small>
            <Trans>Their other tickets:</Trans>
          </Small>
          <For each={props.ticket.member.otherTickets}>
            {(other) => (
              <QuickButton type="button" onClick={() => props.onOpen(other.id)}>
                #{other.id} {topicTitle(other.topic)}
                <Show when={other.state === "solved"}>
                  {" "}
                  <Trans>(solved)</Trans>
                </Show>
              </QuickButton>
            )}
          </For>
        </Facts>
      </Show>
    </Card>
  );
}

const Board = styled("div", {
  base: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    containerType: "inline-size",
    color: "var(--md-sys-color-on-surface)",
    lineHeight: 1.45,
  },
});

/** Too narrow for both sides: show the list, or the ticket that's open */
const NARROW = "@container (max-width: 720px)";

const List = styled("div", {
  base: {
    width: "340px",
    flexShrink: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px",
    "& > *": { flexShrink: 0 },
    [NARROW]: {
      width: "100%",
      "[data-open] > &": { display: "none" },
    },
  },
});

const Detail = styled("div", {
  base: {
    flex: 1,
    minWidth: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "12px 16px 24px",
    borderInlineStart: "1px solid var(--md-sys-color-outline-variant)",
    "& > *": { flexShrink: 0 },
    [NARROW]: {
      display: "none",
      borderInlineStart: "none",
      "[data-open] > &": { display: "flex" },
    },
  },
});

const Filters = styled("div", {
  base: { display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "4px" },
});

const FilterButton = styled("button", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "36px",
    padding: "4px 12px",
    borderRadius: "18px",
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

const Tabs = Filters;

const Row = styled("button", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    width: "100%",
    padding: "12px 14px",
    textAlign: "start",
    borderRadius: "14px",
    border: "1px solid transparent",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
    "&[aria-current=true]": { borderColor: "var(--md-sys-color-primary)" },
  },
  variants: {
    urgent: {
      true: { borderInlineStart: "4px solid var(--md-sys-color-error)" },
    },
  },
});

const Line = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
});

const TitleLine = styled("div", {
  base: { display: "flex", gap: "8px", "& > :first-child": { flexShrink: 0 } },
});

const Preview = styled("div", {
  base: {
    fontSize: "14px",
    lineClamp: 2,
    overflowWrap: "anywhere",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Small = styled("p", {
  base: { fontSize: "13px", color: "var(--md-sys-color-on-surface-variant)" },
});

const Empty = styled("div", {
  base: {
    margin: "auto",
    padding: "32px 16px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
    textAlign: "center",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Top = styled("div", {
  base: { display: "flex", alignItems: "center", gap: "8px" },
});

const BackButton = styled("div", {
  base: { display: "none", [NARROW]: { display: "block" } },
});

const Heading = styled("h2", {
  base: { fontSize: "18px", fontWeight: 650, marginInlineEnd: "auto" },
});

const Problem = styled("p", {
  base: { color: "var(--md-sys-color-error)", fontWeight: 600 },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "12px 14px",
    borderRadius: "14px",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const Facts = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px",
    fontSize: "13px",
    "& > span": {
      padding: "2px 10px",
      borderRadius: "10px",
      background: "var(--md-sys-color-surface-container-highest)",
    },
  },
});

const Actions = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    "&:empty": { display: "none" },
  },
});

const Quick = styled("div", {
  base: { display: "flex", flexWrap: "wrap", gap: "6px" },
});

const QuickButton = styled("button", {
  base: {
    minHeight: "32px",
    padding: "2px 10px",
    borderRadius: "8px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    fontSize: "13px",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "transparent",
    "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
  },
});

import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";

import { Trans, useLingui } from "@lingui/solid/macro";
import { useNavigate } from "@solidjs/router";
import type { Message } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  type Auth,
  type HelpTopic,
  type Ticket,
  type TicketSummary,
  canGetHelp,
  checkHelp,
  closeGetHelp,
  fetchTicket,
  helpOverview,
  helpWindowOpen,
  markSolved,
  openTicket,
  replyToTicket,
  resetHelp,
} from "@revolt/common/lib/help";
import { useModals } from "@revolt/modal";
import { LegalLink } from "@revolt/modal/LegalLink";
import { useState } from "@revolt/state";
import { Button, IconButton } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Ago, Pill, TicketComposer, TicketMessages } from "./TicketParts";
import { TOPICS, TOPIC_KEYS, topicIcon, topicTitle } from "./topics";

/** How often an open ticket looks for an answer */
const LOOK_MS = 10_000;

/**
 * VOF: finds out whether this person can get help, keeps the number of unread
 * answers right, and shows the window when a button asks for it
 */
export function GetHelpHost() {
  const client = useClient();
  // A link can open the window before we know about any tickets
  const [asked, setAsked] = createSignal(false);

  const check = async () => {
    const current = client();
    await checkHelp(
      current.authenticationHeader as Auth,
      () => current === client(),
    );
    setAsked(true);
  };

  createEffect(
    on(client, () => {
      resetHelp();
      void check();
    }),
  );

  // The bot writes to the member privately when there's an answer
  const onMessage = (message: Message) => {
    if (message.channel?.type === "DirectMessage" && message.author?.bot)
      void check();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void check();
  };

  createEffect(
    on(client, (current) => {
      current.addListener("messageCreate", onMessage);
      onCleanup(() => current.removeListener("messageCreate", onMessage));
    }),
  );
  document.addEventListener("visibilitychange", onVisible);
  onCleanup(() => {
    document.removeEventListener("visibilitychange", onVisible);
    resetHelp();
  });

  return (
    <Show when={helpWindowOpen() && asked()}>
      <HelpWindow check={check} />
    </Show>
  );
}

type Page =
  | { at: "list" }
  | { at: "topics" }
  | { at: "write"; topic: HelpTopic }
  | { at: "ticket"; id: number };

function HelpWindow(props: { check: () => Promise<void> }) {
  const { t } = useLingui();
  const client = useClient();
  const auth = () => client().authenticationHeader as Auth;
  let panel: HTMLDivElement | undefined;

  const tickets = () => helpOverview()?.tickets ?? [];
  const openCount = () => tickets().filter((x) => x.state === "open").length;

  /** An answer waiting to be read comes first, then the list, then the topics */
  function start(): Page {
    const unread = tickets().find((ticket) => ticket.unread);
    if (unread) return { at: "ticket", id: unread.id };
    return { at: tickets().length ? "list" : "topics" };
  }
  const [page, setPage] = createSignal<Page>(start());
  const [ticket, setTicket] = createSignal<Ticket>();
  const [problem, setProblem] = createSignal("");

  const ticketId = () => {
    const now = page();
    return now.at === "ticket" ? now.id : undefined;
  };
  const topic = () => {
    const now = page();
    return now.at === "write" ? now.topic : undefined;
  };

  async function look() {
    const id = ticketId();
    if (!id || document.visibilityState !== "visible") return;
    try {
      const { ticket: found } = await fetchTicket(auth(), id);
      if (ticketId() !== id) return;
      const wasUnread = tickets().some((x) => x.id === id && x.unread);
      show(found);
      if (wasUnread) void props.check();
    } catch (err) {
      if (ticketId() === id && !ticket()) setProblem((err as Error).message);
    }
  }

  /** Leaves the page alone when nothing is new, so pictures don't load again */
  function show(found: Ticket) {
    setProblem("");
    if (JSON.stringify(found) !== JSON.stringify(ticket())) setTicket(found);
  }

  createEffect(
    on(ticketId, (id) => {
      setTicket();
      setProblem("");
      if (!id) return;
      void look();
      const timer = setInterval(look, LOOK_MS);
      onCleanup(() => clearInterval(timer));
    }),
  );

  const canGoBack = () =>
    page().at === "write" || (page().at !== "list" && tickets().length > 0);
  const back = () =>
    setPage(page().at === "write" ? { at: "topics" } : { at: "list" });

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel?.focus();
    // told again, in case an answer came since the app was opened
    void props.check();

    const onKeyDown = (event: KeyboardEvent) => {
      // not while a Help page is open on top of this
      if (event.key === "Escape" && panel?.contains(document.activeElement))
        closeGetHelp();
    };
    // The phone's back button should close this, not leave the room under it
    let onStack = true;
    history.pushState({ ...history.state, vofGetHelp: true }, "");
    const onPopState = () => {
      // a Help page on top of this was closed
      if (history.state?.vofGetHelp) return;
      onStack = false;
      closeGetHelp();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    onCleanup(() => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      if (onStack) history.back();
      opener?.focus();
    });
  });

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Backdrop onClick={closeGetHelp}>
        <Panel
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label={t`Get help`}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
        >
          <Bar>
            <Show
              when={canGoBack()}
              fallback={<Symbol fill>support_agent</Symbol>}
            >
              <IconButton onPress={back} aria-label={t`Back`}>
                <Symbol>arrow_back</Symbol>
              </IconButton>
            </Show>
            <Title>
              <Show when={ticketId()} fallback={<Trans>Get help</Trans>}>
                <Trans>Ticket #{ticketId()}</Trans>
              </Show>
            </Title>
            <Button size="sm" onPress={closeGetHelp}>
              <Symbol size={18} marginInlineEnd="6px">
                close
              </Symbol>
              <Trans>Close</Trans>
            </Button>
          </Bar>

          <Body>
            <Show
              when={canGetHelp()}
              fallback={
                <p>
                  <Trans>
                    Get help isn't available right now. Please email{" "}
                    <a href="mailto:joinvof@gmail.com">joinvof@gmail.com</a>.
                  </Trans>
                </p>
              }
            >
              <Switch>
                <Match when={page().at === "list"}>
                  <Safety />
                  <NotHere />
                  <Button
                    isDisabled={openCount() >= helpOverview()!.maxOpen}
                    onPress={() => setPage({ at: "topics" })}
                  >
                    <Symbol size={20} marginInlineEnd="6px">
                      add
                    </Symbol>
                    <Trans>Ask something new</Trans>
                  </Button>
                  <Show when={openCount() >= helpOverview()!.maxOpen}>
                    <Small>
                      <Trans>
                        You can have {helpOverview()!.maxOpen} open tickets at a
                        time. Write in one of these, or mark one as solved
                        first.
                      </Trans>
                    </Small>
                  </Show>
                  <Heading>
                    <Trans>Your tickets</Trans>
                  </Heading>
                  <For each={tickets()}>
                    {(item) => (
                      <TicketCard
                        ticket={item}
                        onClick={() => setPage({ at: "ticket", id: item.id })}
                      />
                    )}
                  </For>
                  <Small>
                    <Trans>
                      Solved tickets are deleted after{" "}
                      {helpOverview()!.keepDays} days.
                    </Trans>
                  </Small>
                </Match>

                <Match when={page().at === "topics"}>
                  <Safety />
                  <NotHere />
                  <Heading>
                    <Trans>What do you need help with?</Trans>
                  </Heading>
                  <For each={TOPIC_KEYS}>
                    {(key) => (
                      <Choice
                        type="button"
                        onClick={() => setPage({ at: "write", topic: key })}
                      >
                        <Symbol size={24}>{topicIcon(key)}</Symbol>
                        <span data-grow>{topicTitle(key)}</span>
                        <Symbol size={20}>chevron_right</Symbol>
                      </Choice>
                    )}
                  </For>
                </Match>

                <Match when={topic()} keyed>
                  {(chosen) => (
                    <>
                      <Heading>{topicTitle(chosen)}</Heading>
                      <Show when={TOPICS[chosen].pages.length}>
                        <Card>
                          <strong>
                            <Trans>This may answer it right away:</Trans>
                          </strong>
                          <For each={TOPICS[chosen].pages}>
                            {(help) => (
                              <LegalLink href={help.href}>
                                {help.title()}
                              </LegalLink>
                            )}
                          </For>
                        </Card>
                      </Show>
                      <Show when={chosen === "other"}>
                        <NotHere />
                      </Show>
                      <Show when={chosen === "person"}>
                        <Card>
                          <p>
                            <Trans>
                              <strong>Is it about a message?</strong> Press and
                              hold that message (right-click on a computer) and
                              tap <strong>Report message</strong> too. That
                              saves a copy for staff, even if it's deleted.
                            </Trans>
                          </p>
                          <p>
                            <Trans>
                              If someone is in danger, call 911 first.
                            </Trans>
                          </p>
                        </Card>
                      </Show>
                      <TicketComposer
                        label={t`Tell us what's going on`}
                        placeholder={t`A sentence or two is enough.`}
                        sendLabel={<Trans>Send to staff</Trans>}
                        rows={5}
                        pictures
                        onSend={async (sent) => {
                          const { ticket: made } = await openTicket(
                            auth(),
                            chosen,
                            sent,
                          );
                          await props.check();
                          setPage({ at: "ticket", id: made.id });
                          show(made);
                        }}
                      />
                      <Small>
                        <Show
                          when={chosen === "staff"}
                          fallback={
                            <Trans>
                              Only you and our staff can read this. Never put a
                              password in it.
                            </Trans>
                          }
                        >
                          <Trans>
                            Only you and the VOF admins can read this.
                            Moderators can't.
                          </Trans>
                        </Show>
                      </Small>
                    </>
                  )}
                </Match>

                <Match when={ticketId()}>
                  <Show when={problem()}>
                    <p role="alert">{problem()}</p>
                  </Show>
                  <Show when={ticket()}>
                    {(open) => (
                      <>
                        <StatusLine>
                          <Status ticket={open()} />
                          <span>{topicTitle(open().topic)}</span>
                        </StatusLine>
                        <TicketMessages
                          messages={open().messages}
                          mine="member"
                        />
                        <Show
                          when={open().canReply}
                          fallback={
                            <Small>
                              <Trans>
                                This was solved a while ago. If you need more
                                help, please start a new ticket.
                              </Trans>
                            </Small>
                          }
                        >
                          <Show
                            when={
                              open().state === "open" &&
                              open().waiting === "staff"
                            }
                          >
                            <Small>
                              <Trans>
                                Staff will answer here, and you'll get a message
                                from VOF Guard when they do. You can close this
                                window.
                              </Trans>
                            </Small>
                          </Show>
                          <TicketComposer
                            label={
                              open().state === "solved"
                                ? t`Still need help? Write here to open it again`
                                : t`Your message`
                            }
                            sendLabel={<Trans>Send</Trans>}
                            pictures
                            onSend={async (sent) => {
                              show(
                                (await replyToTicket(auth(), open().id, sent))
                                  .ticket,
                              );
                              void props.check();
                            }}
                          >
                            <Show when={open().state === "open"}>
                              <Button
                                size="sm"
                                variant="tonal"
                                onPress={async () => {
                                  try {
                                    show(
                                      (await markSolved(auth(), open().id))
                                        .ticket,
                                    );
                                  } catch (err) {
                                    setProblem((err as Error).message);
                                  }
                                  void props.check();
                                }}
                              >
                                <Symbol size={18} marginInlineEnd="6px">
                                  check
                                </Symbol>
                                <Trans>This is solved</Trans>
                              </Button>
                            </Show>
                          </TicketComposer>
                        </Show>
                      </>
                    )}
                  </Show>
                </Match>
              </Switch>
            </Show>
          </Body>
        </Panel>
      </Backdrop>
    </Portal>
  );
}

/** The rule that makes a fake "support" account easy to spot */
function Safety() {
  return (
    <SafetyBox>
      <Symbol size={22} fill>
        verified_user
      </Symbol>
      <p>
        <Trans>
          <strong>Real help only happens here.</strong> Staff never message you
          first, and never ask for your password, a code or money.
        </Trans>
      </p>
    </SafetyBox>
  );
}

/** What staff don't answer, with the room where people do talk about it */
function NotHere() {
  const client = useClient();
  const navigate = useNavigate();
  const { closeAll } = useModals();
  const state = useState();
  const room = () =>
    client()
      .servers.get(helpOverview()!.server)
      ?.channels.find((channel) => /\bRV Discussion\b/i.test(channel.name));

  function go() {
    const path = room()!.path;
    // closing the window goes back one page, so leave after that
    window.addEventListener(
      "popstate",
      () => {
        closeAll(); // Settings may be open under it
        navigate(path);
        state.appDrawer()?.setShown(true); // on phones: show the room, not the list
      },
      { once: true },
    );
    history.back();
  }

  return (
    <Card>
      <p>
        <Trans>
          <strong>
            Get help is for problems with VOF, your account or your safety.
          </strong>{" "}
          Staff can't answer RV, currency or investment questions here.
        </Trans>
      </p>
      <Show when={room()}>
        <Button size="sm" variant="text" onPress={go}>
          <Trans>Go to RV Discussion</Trans>
          <Symbol size={18} marginInlineStart="6px">
            arrow_forward
          </Symbol>
        </Button>
      </Show>
    </Card>
  );
}

function TicketCard(props: { ticket: TicketSummary; onClick: () => void }) {
  return (
    <Choice type="button" onClick={() => props.onClick()}>
      <Symbol size={24}>{topicIcon(props.ticket.topic)}</Symbol>
      <CardText data-grow>
        <strong>{topicTitle(props.ticket.topic)}</strong>
        <Preview>
          <Show when={props.ticket.previewFrom === "staff"}>
            <Trans>Staff:</Trans>{" "}
          </Show>
          {props.ticket.preview || <Trans>A picture</Trans>}
        </Preview>
        <Small>
          <Trans>Ticket #{props.ticket.id}</Trans> ·{" "}
          <Ago at={props.ticket.updatedAt} />
        </Small>
      </CardText>
      <Status ticket={props.ticket} />
    </Choice>
  );
}

function Status(props: { ticket: TicketSummary }) {
  return (
    <Switch
      fallback={
        <Pill tone="quiet">
          <Trans>Sent to staff</Trans>
        </Pill>
      }
    >
      <Match when={props.ticket.state === "solved"}>
        <Pill tone="done">
          <Trans>Solved</Trans>
        </Pill>
      </Match>
      <Match when={props.ticket.unread}>
        <Pill tone="now">
          <Trans>New answer</Trans>
        </Pill>
      </Match>
      <Match when={props.ticket.waiting === "member"}>
        <Pill tone="now">
          <Trans>Answered</Trans>
        </Pill>
      </Match>
    </Switch>
  );
}

const Backdrop = styled("div", {
  base: {
    position: "fixed",
    inset: 0,
    zIndex: 100,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "all",
    background: "rgba(0, 0, 0, 0.6)",
    animation: "scrimFadeIn 0.1s forwards",
  },
});

const Panel = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    width: "min(560px, calc(100vw - 48px))",
    height: "min(88vh, 780px)",
    borderRadius: "20px",
    overflow: "hidden",
    outline: "none",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 20px 60px rgba(0,0,0,.5)",
    _phone: {
      width: "100vw",
      height: "100dvh",
      borderRadius: 0,
      paddingTop: "var(--inset-top, 0px)",
      paddingBottom: "var(--inset-bottom, 0px)",
    },
  },
});

const Bar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    minHeight: "56px",
    padding: "8px 12px 8px 18px",
    flexShrink: 0,
  },
});

const Title = styled("div", {
  base: { flex: 1, fontWeight: 650, fontSize: "18px" },
});

const Body = styled("div", {
  base: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "4px 18px 20px",
    lineHeight: 1.45,
    "& > *": { flexShrink: 0 },
    "& a": {
      color: "var(--md-sys-color-primary)",
      textDecoration: "underline",
    },
  },
});

const Heading = styled("h2", {
  base: { fontSize: "16px", fontWeight: 650, marginTop: "4px" },
});

const Small = styled("p", {
  base: { fontSize: "13px", color: "var(--md-sys-color-on-surface-variant)" },
});

const SafetyBox = styled("div", {
  base: {
    display: "flex",
    gap: "10px",
    padding: "12px 14px",
    borderRadius: "14px",
    fontSize: "14px",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-primary) 45%, transparent)",
    background:
      "color-mix(in srgb, var(--md-sys-color-primary) 8%, transparent)",
    "& > :first-child": {
      flexShrink: 0,
      color: "var(--md-sys-color-primary)",
    },
  },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "8px",
    padding: "12px 14px",
    borderRadius: "14px",
    fontSize: "14px",
    background: "var(--md-sys-color-surface-container-highest)",
  },
});

const Choice = styled("button", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    width: "100%",
    minHeight: "56px",
    padding: "10px 14px",
    border: "none",
    borderRadius: "14px",
    textAlign: "start",
    fontSize: "15px",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    "& > [data-grow]": { flex: 1, minWidth: 0 },
    "&:hover, &:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
    },
  },
});

const CardText = styled("span", {
  base: { display: "flex", flexDirection: "column", gap: "2px" },
});

const Preview = styled("span", {
  base: {
    fontSize: "14px",
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const StatusLine = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "10px",
    fontSize: "14px",
  },
});

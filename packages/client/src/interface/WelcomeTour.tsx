import {
  For,
  JSX,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";

import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { LegalLink } from "@revolt/modal";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";

import MdChatBubble from "@material-design-icons/svg/outlined/chat_bubble.svg?component-solid";
import MdGroup from "@material-design-icons/svg/outlined/group.svg?component-solid";
import MdMenu from "@material-design-icons/svg/outlined/menu.svg?component-solid";
import MdSettings from "@material-design-icons/svg/outlined/settings.svg?component-solid";
import MdViewSidebar from "@material-design-icons/svg/outlined/view_sidebar.svg?component-solid";

import {
  CommunityTour,
  TourStep,
  boldParts,
  fetchCommunityTour,
} from "./communityTour";
import { landingPath } from "./landing";

/**
 * Layout key remembering that this device has finished the tour
 */
const SEEN_KEY = "VOF_TOUR_SEEN";

/**
 * Opened with ?tour (the Help page's "Take the tour" link)
 */
const FORCED = new URLSearchParams(location.search).has("tour");

interface Card {
  /**
   * Name a community's own tour uses to replace this card's text
   */
  id?: keyof CommunityTour;
  icon: string;
  title: JSX.Element;
  body: JSX.Element;
  /**
   * The real button or area this card talks about (spotlit when on screen)
   */
  target?: string;
  /**
   * Small picture of that button, shown on the card
   */
  hint?: JSX.Element;
}

/**
 * Tour cards (a function so it runs after the styled parts below exist)
 */
const cards = (): Card[] => [
  {
    id: "welcome",
    icon: "/assets/web/android-chrome-192x192.png",
    title: (
      <>
        Welcome to <Gold>VOF</Gold>
      </>
    ),
    body: (
      <>
        <p>
          You're in the <b>MarkZ Show Community</b>, the new home of Voices of
          Freedom from Telegram.
        </p>
        <ul>
          <li>Built for members, invite only.</li>
          <li>No outside ad networks. Your data is never sold.</li>
          <li>Chat, live shows and voice rooms in one place.</li>
        </ul>
      </>
    ),
  },
  {
    icon: "/emoji-anim/1f4ac.webp",
    title: "Find your channel",
    target: '[data-channel="all"]',
    hint: (
      <>
        <Chip>💬 All</Chip>
        <Chip>
          <MdViewSidebar viewBox="0 0 24 24" /> Tabs on top / left
        </Chip>
      </>
    ),
    body: (
      <ul>
        <li>
          <b>💬 All</b> at the top shows new messages from every channel. Tap a
          message's label to jump to it.
        </li>
        <li>
          <b>Pinned channels</b> stay in the box. Busy channels move up.
        </li>
        <li>
          The <b>panel button</b> puts the tabs on top or down the left side.
        </li>
      </ul>
    ),
  },
  {
    icon: "/emoji-anim/1f3af.webp",
    title: "See every room",
    target: '[data-tour="rooms"]',
    hint: (
      <Chip>
        <MdMenu viewBox="0 0 24 24" style={{ color: "#E3B93C" }} /> Rooms
      </Chip>
    ),
    body: (
      <ul>
        <li>
          <b>On a computer</b>, the gold <b>☰ Rooms</b> button at the top opens
          the full list of rooms in place of the tabs.
        </li>
        <li>
          It stays <Gold>solid gold</Gold> while the list is open. Click it
          again to go back to the tabs.
        </li>
        <li>
          <b>On a phone</b>, tap <b>Rooms</b> at the bottom.
        </li>
      </ul>
    ),
  },
  {
    icon: "/emoji-anim/1f4ac.webp",
    title: "Messages and friends",
    target: '[data-tour="messages"]',
    hint: (
      <>
        <Chip>
          <MdChatBubble viewBox="0 0 24 24" /> Messages <Mentions>2</Mentions>
        </Chip>
        <Chip>
          <MdGroup viewBox="0 0 24 24" /> Friends <Mentions>1</Mentions>
        </Chip>
      </>
    ),
    body: (
      <ul>
        <li>
          <b>Messages</b> opens your private messages. <b>Friends</b> opens your
          friends and friend requests.
        </li>
        <li>
          <b>On a computer</b> they're at the top left. <b>On a phone</b>{" "}
          they're at the bottom.
        </li>
        <li>
          A <b>red number</b> means something is waiting for you there.
        </li>
      </ul>
    ),
  },
  {
    id: "unread",
    icon: "/emoji-anim/1f440.webp",
    title: "Spot new messages",
    target: "[data-unread]",
    hint: (
      <>
        <Chip>
          Daily Links <Gold>●</Gold>
        </Chip>
        <Chip>
          Prayer Requests <Mentions>@</Mentions>
        </Chip>
      </>
    ),
    body: (
      <ul>
        <li>
          A <Gold>gold dot</Gold> means a channel has messages you haven't read.
        </li>
        <li>
          A red <b>@</b> means someone tagged you or answered you there.
        </li>
        <li>
          In the room, tap the round <b>@</b> button to go to that message.
        </li>
        <li>
          In the full channel list, unread channels are also <b>bright white</b>
          . Ones you've read are gray.
        </li>
        <li>Open the channel and the mark goes away.</li>
      </ul>
    ),
  },
  {
    id: "safe",
    icon: "/emoji-anim/1f6a8.webp",
    title: "Stay safe",
    target: '[data-tour="members"]',
    hint: (
      <Chip>
        <MdGroup viewBox="0 0 24 24" /> Member list
      </Chip>
    ),
    body: (
      <>
        <Box>
          <b>Mods and admins will NEVER DM you first.</b> Anyone who does is an
          impostor.
        </Box>
        <ul>
          <li>No one from VOF will ask for money, passwords or codes.</li>
          <li>
            Real staff are listed under Admin and Moderator in the member list.
          </li>
          <li>
            See something off? Open the message menu and tap{" "}
            <b>Report message</b>.
          </li>
        </ul>
      </>
    ),
  },
  {
    icon: "/emoji-anim/1f4a1.webp",
    title: "Put VOF on your phone",
    body: (
      <>
        <Box>
          <b>iPhone:</b> open in Safari, tap <b>Share</b>, then{" "}
          <b>Add to Home Screen</b>. No Share button? Tap the <b>three lines</b>{" "}
          left of the address first.
        </Box>
        <Box>
          <b>Android:</b> open in Chrome, tap <b>⋮</b>, then <b>Install app</b>{" "}
          or <b>Add to Home screen</b>.
        </Box>
        <p>It opens full screen like a normal app.</p>
      </>
    ),
  },
  {
    icon: "/emoji-anim/1f514.webp",
    title: "Your notifications",
    target: '[data-tour="settings"]',
    hint: (
      <Chip>
        <MdSettings viewBox="0 0 24 24" /> Settings
      </Chip>
    ),
    body: (
      <ul>
        <li>
          Busy channel? Right-click or long-press its tab to <b>mute</b> it.
        </li>
        <li>
          Sounds and alerts live in <b>Settings → Notifications</b>.
        </li>
      </ul>
    ),
  },
];

/**
 * Text from a community's tour, with **bold** parts
 */
function Bold(props: { text: string }) {
  return (
    <For each={boldParts(props.text)}>
      {(part) => (part.bold ? <b>{part.text}</b> : part.text)}
    </For>
  );
}

/**
 * A card with a community's own words. Buttons and pictures stay the same,
 * except the first card, which shows the community's icon.
 */
function communityCard(card: Card, step: TourStep, icon?: string): Card {
  return {
    ...card,
    icon: (card.id === "welcome" && icon) || card.icon,
    title: step.title ?? card.title,
    hint: step.rooms ? (
      <For each={step.rooms}>
        {(room, i) => (
          <Chip>
            {room} {i() ? <Mentions>@</Mentions> : <Gold>●</Gold>}
          </Chip>
        )}
      </For>
    ) : (
      card.hint
    ),
    body: step.points ? (
      <>
        <Show when={step.intro}>
          {(text) => (
            <p>
              <Bold text={text()} />
            </p>
          )}
        </Show>
        <Show when={step.warning}>
          {(text) => (
            <Box>
              <Bold text={text()} />
            </Box>
          )}
        </Show>
        <ul>
          <For each={step.points}>
            {(text) => (
              <li>
                <Bold text={text} />
              </li>
            )}
          </For>
        </ul>
      </>
    ) : (
      card.body
    ),
  };
}

/**
 * First-visit welcome tour. Shows once per device; /?tour=1 shows it again.
 */
export function WelcomeTour() {
  const state = useState();
  const client = useClient();
  const navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const [index, setIndex] = createSignal(0);
  const [community, setCommunity] =
    createSignal<Awaited<ReturnType<typeof fetchCommunityTour>>>();
  const deck = createMemo(() => {
    const own = community();
    if (!own) return cards();
    const icon = client().servers.get(own.server)?.iconURL;
    return cards().map((card) => {
      const step = card.id && own.tour[card.id];
      return step ? communityCard(card, step, icon) : card;
    });
  });
  let touchX: number | undefined;

  onMount(async () => {
    if (FORCED || !state.layout.getSectionState(SEEN_KEY, false)) {
      // VOF: people who joined through another community may have their own tour
      setCommunity(
        await fetchCommunityTour(
          client().options.baseURL,
          client().authenticationHeader,
        ),
      );
      setOpen(true);
    }
  });

  const close = () => {
    state.layout.setSectionState(SEEN_KEY, true, false);
    setOpen(false);

    // VOF: after the cards, take new members to the Community Lounge
    if (!FORCED) {
      const first = state.ordering.orderedServers(client())[0];
      if (first) navigate(landingPath(first));
    }
  };

  /**
   * Where the current card's button is on screen, if it is visible
   */
  const [spot, setSpot] = createSignal<DOMRect>();

  function measure() {
    const selector = open() ? deck()[index()].target : undefined;
    const el = selector
      ? [...document.querySelectorAll<HTMLElement>(selector)].find((e) => {
          // bring it into view inside scrolling tab bars
          e.scrollIntoView({ block: "nearest", inline: "nearest" });
          const r = e.getBoundingClientRect();
          if (
            r.width <= 0 ||
            r.height <= 0 ||
            r.top < 0 ||
            r.left < 0 ||
            r.bottom > innerHeight ||
            r.right > innerWidth
          )
            return false;

          // it must really be on top (not hidden behind a phone drawer);
          // the tour itself sits above, so look past it
          const hits = document.elementsFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          const top = hits.find((h) => !h.closest("[data-vof-tour]"));
          return !!top && (e === top || e.contains(top));
        })
      : undefined;
    setSpot(el?.getBoundingClientRect());
  }

  createEffect(
    on([open, index], () => {
      setSpot(undefined);
      // let the layout settle before measuring
      setTimeout(measure, 150);
    }),
  );

  onMount(() => window.addEventListener("resize", measure));
  onCleanup(() => window.removeEventListener("resize", measure));

  /**
   * Put the card on the opposite half of the screen from the spotlight
   */
  const cardAt = () => {
    const r = spot();
    if (!r) return "center";
    return r.top + r.height / 2 < innerHeight / 2 ? "flex-end" : "flex-start";
  };

  const last = () => index() === deck().length - 1;
  const next = () => (last() ? close() : setIndex(index() + 1));
  const back = () => setIndex(Math.max(0, index() - 1));

  return (
    <Show when={open()}>
      <Portal>
        <Show when={spot()}>
          {(r) => (
            <>
              <Spotlight
                style={{
                  top: `${r().top - 6}px`,
                  left: `${r().left - 6}px`,
                  width: `${r().width + 12}px`,
                  height: `${r().height + 12}px`,
                }}
              />
              <Arrow
                aria-hidden
                data-up={cardAt() === "flex-end" ? "" : undefined}
                style={{
                  left: `${Math.max(4, r().left + r().width / 2 - 18)}px`,
                  top:
                    cardAt() === "flex-end"
                      ? `${r().bottom + 10}px`
                      : `${r().top - 50}px`,
                }}
              >
                <svg viewBox="0 0 24 24" width="36" height="36">
                  <path
                    fill="currentColor"
                    d="M11 4h2v12l5.5-5.5 1.42 1.42L12 19.84l-7.92-7.92L5.5 10.5 11 16z"
                  />
                </svg>
              </Arrow>
            </>
          )}
        </Show>
        <Backdrop
          data-vof-tour
          data-spot={spot() ? "" : undefined}
          style={{ "align-items": cardAt() }}
          role="dialog"
          aria-modal="true"
          aria-label={community()?.tour.welcome?.title ?? "Welcome to VOF"}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") next();
            if (e.key === "ArrowLeft") back();
            if (e.key === "Escape") close();
          }}
        >
          <Panel
            onTouchStart={(e) => (touchX = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchX === undefined) return;
              const dx = e.changedTouches[0].clientX - touchX;
              touchX = undefined;
              if (dx < -50) next();
              if (dx > 50) back();
            }}
          >
            <Step>
              {index() + 1} of {deck().length}
            </Step>
            <Icon
              src={deck()[index()].icon}
              alt=""
              data-logo={index() === 0 ? "" : undefined}
            />
            <Title>{deck()[index()].title}</Title>
            <Show when={deck()[index()].hint}>
              <Hints>
                <span>Look for</span>
                {deck()[index()].hint}
              </Hints>
            </Show>
            <Body>{deck()[index()].body}</Body>
            <Dots>
              <For each={deck()}>
                {(_, i) => (
                  <Dot
                    data-on={i() === index() ? "" : undefined}
                    onClick={() => setIndex(i())}
                  />
                )}
              </For>
            </Dots>
            <Buttons>
              <Show when={!last()}>
                <Secondary type="button" onClick={index() ? back : close}>
                  {index() ? "Back" : "Skip"}
                </Secondary>
              </Show>
              <Primary type="button" onClick={next} autofocus>
                {last() ? "Got it, let's go" : "Next"}
              </Primary>
            </Buttons>
            <Show when={last()}>
              <Links>
                <LegalLink href="/legal/terms.html">Terms</LegalLink>
                {" · "}
                <LegalLink href="/legal/privacy.html">Privacy</LegalLink>
                {" · "}
                <LegalLink href="/legal/help.html">Help &amp; tips</LegalLink>
              </Links>
            </Show>
          </Panel>
        </Backdrop>
      </Portal>
    </Show>
  );
}

function Gold(props: { children: JSX.Element }) {
  return <span style={{ color: "#E3B93C" }}>{props.children}</span>;
}

const Mentions = styled("span", {
  base: {
    minWidth: "16px",
    padding: "0 4px",
    borderRadius: "8px",
    fontSize: "11px",
    lineHeight: "16px",
    textAlign: "center",
    color: "#fff",
    background: "#D93A4A",
  },
});

const Backdrop = styled("div", {
  base: {
    position: "fixed",
    inset: 0,
    zIndex: 1000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
    background: "rgba(3, 9, 21, 0.72)",
    // the spotlight's shadow dims the screen instead
    "&[data-spot]": { background: "transparent" },
  },
});

const Spotlight = styled("div", {
  base: {
    position: "fixed",
    zIndex: 1000,
    pointerEvents: "none",
    borderRadius: "14px",
    border: "2px solid #E3B93C",
    boxShadow: "0 0 0 9999px rgba(3, 9, 21, 0.72), 0 0 18px #E3B93C",
    transition: "all 0.25s ease",
    animation: "vofSpotPulse 1.6s ease-in-out infinite",
  },
});

const Arrow = styled("div", {
  base: {
    position: "fixed",
    zIndex: 1001,
    pointerEvents: "none",
    color: "#E3B93C",
    filter: "drop-shadow(0 0 6px rgba(227,185,60,0.6))",
    animation: "vofArrowDown 1s ease-in-out infinite",
    "&[data-up]": {
      transform: "rotate(180deg)",
      animation: "vofArrowUp 1s ease-in-out infinite",
    },
    "@media (prefers-reduced-motion: reduce)": { animation: "none" },
  },
});

const Hints = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    margin: "-4px 0 10px",
    fontSize: "12px",
    color: "#7f8bab",
  },
});

const Chip = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "4px 10px",
    borderRadius: "999px",
    fontSize: "12.5px",
    fontWeight: 600,
    color: "#E8ECF7",
    background: "#16295C",
    border: "1px solid #E3B93C55",
    "& svg": { width: "16px", height: "16px", fill: "currentColor" },
  },
});

const Panel = styled("div", {
  base: {
    position: "relative",
    width: "100%",
    maxWidth: "360px",
    maxHeight: "100%",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    padding: "28px 24px 20px",
    borderRadius: "24px",
    color: "#E8ECF7",
    background: "#0E1C40",
    border: "1px solid #1D3470",
    boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
  },
});

const Step = styled("div", {
  base: {
    position: "absolute",
    top: "16px",
    right: "20px",
    fontSize: "12px",
    color: "#7f8bab",
  },
});

const Icon = styled("img", {
  base: {
    width: "80px",
    height: "80px",
    margin: "8px auto 16px",
    objectFit: "contain",
    "&[data-logo]": { borderRadius: "20px" },
  },
});

const Title = styled("h2", {
  base: {
    margin: "0 0 12px",
    textAlign: "center",
    fontSize: "22px",
    fontWeight: 700,
  },
});

const Body = styled("div", {
  base: {
    minHeight: "190px",
    fontSize: "14.5px",
    lineHeight: 1.5,
    color: "#c9d1e6",
    "& p": { margin: "6px 0" },
    "& ul": { margin: "6px 0", paddingLeft: "18px", listStyle: "disc" },
    "& li": { margin: "4px 0" },
    "& b": { color: "#fff" },
  },
});

const Box = styled("div", {
  base: {
    margin: "6px 0",
    padding: "10px 12px",
    borderRadius: "12px",
    background: "#16295C",
  },
});

const Dots = styled("div", {
  base: {
    display: "flex",
    justifyContent: "center",
    gap: "7px",
    margin: "14px 0",
  },
});

const Dot = styled("span", {
  base: {
    width: "7px",
    height: "7px",
    borderRadius: "4px",
    cursor: "pointer",
    background: "#2c3d6e",
    "&[data-on]": { width: "20px", background: "#E3B93C" },
  },
});

const Buttons = styled("div", {
  base: { display: "flex", gap: "10px" },
});

const Primary = styled("button", {
  base: {
    flex: 1,
    padding: "12px",
    border: "none",
    borderRadius: "999px",
    cursor: "pointer",
    fontSize: "14px",
    fontWeight: 700,
    color: "#0E214D",
    background: "#E3B93C",
  },
});

const Secondary = styled("button", {
  base: {
    padding: "12px 8px",
    border: "none",
    cursor: "pointer",
    fontSize: "14px",
    fontWeight: 700,
    color: "#9aa6c4",
    background: "transparent",
  },
});

const Links = styled("div", {
  base: {
    marginTop: "12px",
    textAlign: "center",
    fontSize: "12.5px",
    color: "#7f8bab",
    "& a": { color: "#E3B93C", textDecoration: "none" },
  },
});

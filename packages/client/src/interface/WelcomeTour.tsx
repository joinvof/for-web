import { For, JSX, Show, createSignal, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";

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
  icon: string;
  title: JSX.Element;
  body: JSX.Element;
}

/**
 * Tour cards (a function so it runs after the styled parts below exist)
 */
const cards = (): Card[] => [
  {
    icon: "/assets/web/android-chrome-192x192.png",
    title: (
      <>
        Welcome to <Gold>VOF</Gold>
      </>
    ),
    body: (
      <>
        <p>
          The home of the <b>Voices of Freedom</b> community, from the MarkZ
          Telegram family.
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
    icon: "/emoji-anim/1f6a8.webp",
    title: "Stay safe",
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
          <b>Add to Home Screen</b>.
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
    body: (
      <ul>
        <li>
          Busy channel? Right-click or long-press its tab to <b>mute</b> it.
        </li>
        <li>
          A <Gold>gold dot</Gold> means new messages. A red number means someone
          mentioned you.
        </li>
        <li>
          Sounds and alerts live in <b>Settings → Notifications</b>.
        </li>
      </ul>
    ),
  },
];

/**
 * First-visit welcome tour. Shows once per device; /?tour=1 shows it again.
 */
export function WelcomeTour() {
  const state = useState();
  const client = useClient();
  const navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const [index, setIndex] = createSignal(0);
  const CARDS = cards();
  let touchX: number | undefined;

  onMount(() => {
    if (FORCED || !state.layout.getSectionState(SEEN_KEY, false)) {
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

  const last = () => index() === CARDS.length - 1;
  const next = () => (last() ? close() : setIndex(index() + 1));
  const back = () => setIndex(Math.max(0, index() - 1));

  return (
    <Show when={open()}>
      <Portal>
        <Backdrop
          role="dialog"
          aria-modal="true"
          aria-label="Welcome to VOF"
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
              {index() + 1} of {CARDS.length}
            </Step>
            <Icon
              src={CARDS[index()].icon}
              alt=""
              data-logo={index() === 0 ? "" : undefined}
            />
            <Title>{CARDS[index()].title}</Title>
            <Body>{CARDS[index()].body}</Body>
            <Dots>
              <For each={CARDS}>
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
                <a href="/legal/terms.html" target="_blank">
                  Terms
                </a>
                {" · "}
                <a href="/legal/privacy.html" target="_blank">
                  Privacy
                </a>
                {" · "}
                <a href="/legal/help.html" target="_blank">
                  Help &amp; tips
                </a>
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

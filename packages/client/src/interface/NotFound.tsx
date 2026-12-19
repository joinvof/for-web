import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { Button } from "@revolt/ui";

import { landingPath } from "./landing";

/**
 * Full-height centred layout
 */
const Base = styled("div", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "12px",
    padding: "32px 20px",
    textAlign: "center",
    overflowY: "auto",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Mascot = styled("img", {
  base: {
    width: "min(360px, 70vw)",
    height: "auto",
    filter: "drop-shadow(0 12px 24px rgba(0, 0, 0, 0.35))",
    userSelect: "none",
  },
});

const Code = styled("div", {
  base: {
    fontSize: "64px",
    fontWeight: 800,
    lineHeight: 1,
    letterSpacing: "0.04em",
    color: "var(--md-sys-color-primary)",
  },
});

const Title = styled("h1", {
  base: {
    margin: 0,
    fontSize: "24px",
    fontWeight: 700,
  },
});

const Body = styled("p", {
  base: {
    margin: 0,
    maxWidth: "420px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Actions = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: "8px",
    marginTop: "8px",
  },
});

/**
 * VOF: shown for any address inside the app that doesn't exist
 */
export function NotFoundPage() {
  const client = useClient();
  const state = useState();
  const navigate = useNavigate();

  /**
   * Back to the member's community (their first server), or Home
   */
  function goHome() {
    const first = state.ordering.orderedServers(client())[0];
    navigate(first ? landingPath(first) : "/app", { replace: true });
  }

  return (
    <Base>
      <Mascot
        src="/vof/mascot-404.webp"
        alt="The VOF night patrol driver leaning on his car"
        draggable={false}
      />
      <Code>404</Code>
      <Title>Looks like you've been HasselVOF'd.</Title>
      <Body>
        This page doesn't exist, or it was moved. The night patrol will give
        you a lift back to the community.
      </Body>
      <Actions>
        <Button onPress={goHome}>Back to the community</Button>
        <Button variant="tonal" onPress={() => history.back()}>
          Go back
        </Button>
      </Actions>
    </Base>
  );
}

import { Show, createEffect } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { Button, Header, Symbol, main } from "@revolt/ui";

import { HeaderIcon } from "./common/CommonHeader";
import { MESSAGES_PATH, usePlaces, useSlideTo } from "./navigation/places";

/**
 * VOF: Messages, when no conversation is open. Computers go on to a
 * conversation, phones show the list. Members without any see how to start.
 */
export function MessagesPage() {
  const { layout } = useDevice();
  const navigate = useNavigate();
  const state = useState();
  const places = usePlaces();
  const slideTo = useSlideTo();

  const hasConversations = () => places.conversationPath() !== MESSAGES_PATH;

  createEffect(() => {
    if (layout() === "phone") {
      if (state.appDrawer()) slideTo("menu");
    } else if (hasConversations()) {
      navigate(places.conversationPath(), { replace: true });
    }
  });

  return (
    <Base>
      <Header placement="primary">
        <HeaderIcon>
          <Symbol>chat_bubble</Symbol>
        </HeaderIcon>
        <Trans>Messages</Trans>
      </Header>
      <main class={main()}>
        <Empty>
          <Symbol size={48}>chat_bubble</Symbol>
          <Show
            when={hasConversations()}
            fallback={
              <>
                <p>
                  <Trans>
                    No messages yet. You can message anyone on your friends
                    list.
                  </Trans>
                </p>
                <Button onPress={() => navigate("/friends")}>
                  <Trans>See my friends</Trans>
                </Button>
              </>
            }
          >
            <p>
              <Trans>Pick someone to read your messages with them.</Trans>
            </p>
            <Button onPress={() => slideTo("menu")}>
              <Trans>Show my messages</Trans>
            </Button>
          </Show>
        </Empty>
      </main>
    </Base>
  );
}

const Base = styled("div", {
  base: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Empty = styled("div", {
  base: {
    margin: "auto",
    padding: "var(--gap-lg)",
    maxWidth: "320px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-lg)",
    textAlign: "center",
  },
});

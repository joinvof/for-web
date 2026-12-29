import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Server } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useDevice } from "@revolt/common";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import {
  Button,
  IconButton,
  MenuButton,
  OverflowingText,
  Tooltip,
} from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { setAllOpen } from "./channels/text/allFeed";
import { ModGuide, fetchModGuide, parseGuideRequest } from "./modGuide";

const [guide, setGuide] = createSignal<ModGuide>();
const [open, setOpen] = createSignal(false);

/**
 * VOF: gets the moderators' guide and shows it when a button asks for it. Only
 * asked for when someone can time out members somewhere, and VOF Guard has the
 * final say on who gets it.
 */
export function ModGuideHost() {
  const client = useClient();

  const load = async () => {
    const current = client();
    const found = await fetchModGuide(
      current.options.baseURL,
      current.authenticationHeader,
    );
    // keep the one we have if this try failed
    if (found && current === client()) setGuide(found);
  };

  const moderator = createMemo(() =>
    client()
      .servers.toList()
      .some((server) => server.havePermission("TimeoutMembers")),
  );

  createEffect(
    on([client, moderator], () => {
      setOpen(false);
      setGuide(undefined);
      if (moderator()) load();
    }),
  );

  onCleanup(() => {
    setOpen(false);
    setGuide(undefined);
  });

  return (
    <Show when={open() && client().servers.get(guide()?.server ?? "")}>
      {(server) => (
        <GuideWindow
          html={guide()!.html}
          server={server()}
          onClose={() => {
            setOpen(false);
            // picks up new wording for the next time
            load();
          }}
        />
      )}
    </Show>
  );
}

/**
 * VOF: opens the guide from the top of the room list
 */
export function ModGuideButton(props: { server: Server }) {
  return (
    <Show when={guide()?.server === props.server.id}>
      <MenuButton
        size="normal"
        noDrawer
        icon={<Symbol>shield_person</Symbol>}
        onClick={() => setOpen(true)}
      >
        <OverflowingText>
          <Trans>Mod Guide</Trans>
        </OverflowingText>
      </MenuButton>
    </Show>
  );
}

/**
 * VOF: the same, as an icon above a room. The room list is often closed on
 * computers; phones have no space for it.
 */
export function ModGuideIcon(props: { serverId?: string }) {
  const { t } = useLingui();
  const { layout } = useDevice();

  return (
    <Show when={layout() !== "phone" && guide()?.server === props.serverId}>
      <Show when={guide()}>
        <Tooltip placement="bottom" content={t`Mod Guide`}>
          <IconButton onPress={() => setOpen(true)} aria-label={t`Mod Guide`}>
            <Symbol>shield_person</Symbol>
          </IconButton>
        </Tooltip>
      </Show>
    </Show>
  );
}

function GuideWindow(props: {
  html: string;
  server: Server;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const state = useState();
  const navigate = useNavigate();
  let frame: HTMLIFrameElement | undefined;

  // Read once: a new page would throw away what they were doing in it
  // eslint-disable-next-line solid/reactivity
  const page = props.html.replace(
    'data-theme="dark"',
    `data-theme="${state.theme.activeTheme.darkMode ? "dark" : "light"}"`,
  );

  function openRoom(name: string) {
    const room = props.server.channels.find((channel) =>
      channel.name?.toLowerCase().includes(name.toLowerCase()),
    );
    if (!room) return;
    leaveTo = `/server/${props.server.id}/channel/${room.id}`;
    props.onClose();
  }

  let leaveTo: string | undefined;

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame?.contentWindow) return;
      const request = parseGuideRequest(event.data);
      if (!request) return;
      if ("close" in request) props.onClose();
      else openRoom(request.open);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };

    // The phone's back button should close this, not leave the room under it
    let onStack = true;
    history.pushState(history.state, "");
    const onPopState = () => {
      onStack = false;
      props.onClose();
    };

    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);

    onCleanup(() => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      const go = () => {
        if (!leaveTo) return;
        setAllOpen(false);
        navigate(leaveTo);
        state.appDrawer()?.setShown(true);
      };
      if (onStack) {
        // going back takes a moment, and would undo a move made before it
        window.addEventListener("popstate", () => setTimeout(go), {
          once: true,
        });
        history.back();
      } else go();
      opener?.focus();
    });
  });

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Backdrop onClick={() => props.onClose()}>
        <Panel
          role="dialog"
          aria-modal="true"
          aria-label={t`Mod Guide`}
          onClick={(event) => event.stopPropagation()}
        >
          <Bar>
            <Symbol>shield_person</Symbol>
            <Title>
              <Trans>Mod Guide</Trans>
            </Title>
            <Button size="sm" onPress={() => props.onClose()}>
              <Symbol size={18} marginInlineEnd="6px">
                close
              </Symbol>
              <Trans>Close</Trans>
            </Button>
          </Bar>
          <Frame
            ref={frame}
            // its own origin, so it can't reach the account or saved data
            sandbox="allow-scripts"
            allow="clipboard-write"
            srcdoc={page}
            title={t`Mod Guide`}
            onLoad={() => frame?.focus()}
          />
        </Panel>
      </Backdrop>
    </Portal>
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
    width: "min(920px, calc(100vw - 48px))",
    height: "min(90vh, 960px)",
    borderRadius: "20px",
    overflow: "hidden",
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

const Frame = styled("iframe", {
  base: { flex: 1, minHeight: 0, width: "100%", border: "none" },
});

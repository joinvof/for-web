import { Show, createEffect, onCleanup } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { useModals } from "@revolt/modal";
import { useLocation } from "@revolt/routing";

import { PlaceButton } from "./PlaceButton";
import { MESSAGES_PATH, usePlaces, useSlideTo } from "./places";
import { useTyping } from "./typing";

/**
 * CSS variable with the space the bar takes, for things floating above it
 */
const HEIGHT_VAR = "--vof-phone-bar-height";

/**
 * VOF: bar along the bottom of the screen on phones. It tucks away while the
 * member is typing.
 */
export function PhoneBar() {
  const { t } = useLingui();
  const { layout } = useDevice();
  const { openModal } = useModals();
  const location = useLocation();
  const places = usePlaces();
  const slideTo = useSlideTo();
  const typing = useTyping();

  const shown = () => layout() === "phone" && !typing();

  createEffect(() =>
    document.documentElement.style.setProperty(
      HEIGHT_VAR,
      shown() ? "60px" : "0px",
    ),
  );
  onCleanup(() => document.documentElement.style.removeProperty(HEIGHT_VAR));

  return (
    <Show when={shown()}>
      <Bar aria-label={t`Main menu`}>
        <PlaceButton
          icon="menu"
          label={t`Rooms`}
          tour="rooms"
          // one mark fits: answers matter more than likes
          count={places.roomMentions() || places.roomHearts()}
          mark={places.roomMentions() ? "@" : "♥\uFE0E"}
          selected={places.current() === "rooms"}
          // already in a server: only bring its list of rooms in
          href={
            places.current() === "rooms"
              ? location.pathname
              : places.roomsPath()
          }
          onClick={() => slideTo("menu")}
        />
        <PlaceButton
          icon="chat_bubble"
          label={t`Messages`}
          tour="messages"
          count={places.unreadMessages()}
          selected={places.current() === "messages"}
          href={MESSAGES_PATH}
          onClick={() => slideTo("menu")}
        />
        <PlaceButton
          icon="group"
          label={t`Friends`}
          count={places.friendRequests()}
          selected={places.current() === "friends"}
          href="/friends"
          onClick={() => slideTo("page")}
        />
        <PlaceButton
          icon="settings"
          label={t`Settings`}
          tour="settings"
          onClick={() => openModal({ type: "settings", config: "user" })}
        />
      </Bar>
    </Show>
  );
}

const Bar = styled("nav", {
  base: {
    // the app is two screens wide while the menu is open
    width: "100vw",
    height: "var(--vof-phone-bar-height)",
    flexShrink: 0,
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    alignItems: "center",
    // above the sliding page
    position: "relative",
    zIndex: 2,
    borderTop: "1px solid var(--md-sys-color-outline-variant)",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

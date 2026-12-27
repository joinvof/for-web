import { Show, createEffect, createMemo, createSignal, on } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { User } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient, useFriendRequests, useSound } from "@revolt/client";
import Instance from "@revolt/instance/Instance";
import { useModals } from "@revolt/modal";
import { useLocation, useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { Avatar, Button, IconButton, useSnackbar } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { newRequests, requestsToShow } from "./friendRequestQueue";

import { useSlideTo } from "./navigation/places";

/**
 * Prefix of the layout keys remembering requests this device set aside
 */
const LATER_KEY = "VOF_FRIEND_REQUEST_LATER:";

/**
 * Card shown on every page while a friend request is waiting for an answer
 */
export function FriendRequestAlert() {
  const { t } = useLingui();
  const state = useState();
  const client = useClient();
  const sound = useSound();
  const navigate = useNavigate();
  const slideTo = useSlideTo();
  const location = useLocation();
  const snackbar = useSnackbar();
  const { openModal } = useModals();
  const { addFriend, removeRequest } = useFriendRequests();

  const [arrivals, setArrivals] = createSignal<string[]>([]);
  const [accepting, setAccepting] = createSignal(false);

  const waiting = createMemo(() =>
    client()
      .users.filter((user) => user.relationship === "Incoming")
      .map((user) => user.id),
  );

  const isLater = (id: string) => state.layout.getSectionState(LATER_KEY + id);

  const queue = createMemo(() =>
    requestsToShow(waiting(), arrivals(), isLater),
  );

  /**
   * The request on the card. The Friends page lists them all with the same
   * buttons, which the card would cover.
   */
  const current = () => {
    if (Instance.relPath(location.pathname) === "/friends") return;

    const id = queue()[0];
    return id ? client().users.get(id) : undefined;
  };

  createEffect(
    on(waiting, (ids, before) => {
      // Forget requests that are gone, so a new one from the same person
      // shows the card again
      state.layout.forgetSections(LATER_KEY, (id) => ids.includes(id));

      const arrived = newRequests(ids, before);
      setArrivals((list) => [
        ...list.filter((id) => ids.includes(id) && !arrived.includes(id)),
        ...arrived,
      ]);

      for (const id of arrived) {
        const user = client().users.get(id);
        if (user) announce(user);
      }
    }),
  );

  /**
   * Play a sound, and notify the desktop if VOF is in the background
   */
  function announce(user: User) {
    const presence = client().user?.status?.presence;
    if (presence === "Busy" || presence === "Focus") return;

    sound.playSound("message");

    if (
      document.hasFocus() ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted" ||
      state.settings.desktopNotificationsState !== "allowed"
    )
      return;

    try {
      const notification = new Notification(t`New friend request`, {
        body: t`${user.displayName} (${user.username}#${user.discriminator}) wants to be friends.`,
        icon: user.avatarURL,
        tag: `friend-request-${user.id}`,
        badge: "/assets/web/android-chrome-512x512.png",
        silent: true,
      });

      notification.addEventListener("click", () => {
        window.focus();
        navigate("/friends");
      });
    } catch {
      // Android browsers only allow notifications from a service worker
    }
  }

  /**
   * Accept the request on the card
   */
  async function accept(user: User) {
    setAccepting(true);
    await addFriend(user);
    setAccepting(false);
  }

  /**
   * Put the card away without answering, along with any others waiting
   */
  function later() {
    for (const id of queue()) {
      state.layout.setSectionState(LATER_KEY + id, true);
    }

    snackbar.show({
      message: t`Saved for later. You can answer any time under Friends.`,
    });
  }

  return (
    <Place role="region" aria-live="polite" aria-label={t`Friend requests`}>
      <Show when={current()} keyed>
        {(user) => (
          <Card>
            <Top>
              <Person
                type="button"
                onClick={() => openModal({ type: "user_profile", user })}
              >
                <Avatar size={44} src={user.avatarURL} />
                <Words>
                  <Label>
                    <Trans>New friend request</Trans>
                  </Label>
                  <Name>{user.displayName}</Name>
                  <Tag>
                    {user.username}#{user.discriminator}
                  </Tag>
                </Words>
              </Person>
              <IconButton
                size="xs"
                aria-label={t`Decide later`}
                onPress={later}
              >
                <Symbol>close</Symbol>
              </IconButton>
            </Top>
            <Buttons>
              <Button
                variant="tonal"
                isDisabled={accepting()}
                onPress={() => removeRequest(user)}
              >
                <Trans>Decline</Trans>
              </Button>
              <Button isDisabled={accepting()} onPress={() => accept(user)}>
                <Trans>Accept</Trans>
              </Button>
            </Buttons>
            <Show when={waiting().length > 1}>
              <Button
                variant="text"
                size="sm"
                onPress={() => {
                  navigate("/friends?tab=pending");
                  // on a phone the menu may be covering the page
                  slideTo("page");
                }}
              >
                <Trans>See all {waiting().length} requests</Trans>
              </Button>
            </Show>
          </Card>
        )}
      </Show>
    </Place>
  );
}

/**
 * Spot below the header: top right on a computer, full width on a phone.
 * Sits above the page and below dialogs and menus.
 */
const Place = styled("div", {
  base: {
    position: "fixed",
    zIndex: 95,
    top: "calc(var(--inset-top) + 64px)",
    right: "calc(var(--inset-right) + 16px)",
    width: "340px",
    pointerEvents: "none",

    _phone: {
      left: "calc(var(--inset-left) + 12px)",
      right: "calc(var(--inset-right) + 12px)",
      width: "auto",
    },

    // the welcome tour points at buttons this could cover
    "body:has([data-vof-tour]) &": { display: "none" },
  },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-lg)",
    padding: "var(--gap-lg)",
    pointerEvents: "auto",
    borderRadius: "var(--borderRadius-lg)",
    border: "2px solid var(--md-sys-color-primary)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container)",
    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.45)",
  },
});

const Top = styled("div", {
  base: {
    display: "flex",
    alignItems: "flex-start",
    gap: "var(--gap-md)",
  },
});

const Person = styled("button", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-lg)",
    textAlign: "start",
    cursor: "pointer",
  },
});

const Words = styled("div", {
  base: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    lineHeight: 1.35,
  },
});

const Label = styled("span", {
  base: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--md-sys-color-primary)",
  },
});

const Name = styled("span", {
  base: {
    fontSize: "16px",
    fontWeight: 600,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
});

/**
 * Permanent username#tag, so an impostor using a staff display name can be
 * told apart
 */
const Tag = styled("span", {
  base: {
    fontSize: "13px",
    opacity: 0.75,
    overflowWrap: "anywhere",
  },
});

const Buttons = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "var(--gap-md)",
  },
});

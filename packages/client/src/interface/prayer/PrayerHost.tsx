import { Show, createEffect, createSignal, on, onCleanup } from "solid-js";

import { useClient } from "@revolt/client";
import {
  type Auth,
  checkPrayer,
  prayerAsked,
  prayerOverview,
  prayerPath,
  resetPrayer,
} from "@revolt/common/lib/prayer";
import { Navigate, useParams } from "@revolt/routing";
import { useState } from "@revolt/state";

/** Coming back to the app doesn't ask again this soon */
const REST_MS = 5 * 60_000;
/** Spread out, so everyone reconnecting together doesn't ask together */
const SPREAD_MS = 3000;

/** VOF: finds out which room has the Prayer Wall */
export function PrayerHost() {
  const client = useClient();
  let askedAt = 0;

  const check = () => {
    const current = client();
    askedAt = Date.now();
    void checkPrayer(
      current.authenticationHeader as Auth,
      () => current === client(),
    );
  };

  createEffect(
    on(client, () => {
      resetPrayer();
      check();
    }),
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const onVisible = () => {
    if (
      document.visibilityState !== "visible" ||
      Date.now() - askedAt < REST_MS
    )
      return;
    clearTimeout(timer);
    timer = setTimeout(check, Math.random() * SPREAD_MS);
  };
  document.addEventListener("visibilitychange", onVisible);
  onCleanup(() => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    resetPrayer();
  });

  return null;
}

/**
 * VOF: /pray/12, the address in the bot's messages. Opens that request on the
 * wall, or the last place when there is no wall (any more).
 */
export function PrayerRedirect() {
  const params = useParams();
  const state = useState();
  // in case the service can't be reached at all
  const [waited, setWaited] = createSignal(false);
  const timer = setTimeout(() => setWaited(true), 10_000);
  onCleanup(() => clearTimeout(timer));

  const path = () =>
    prayerOverview()?.room && /^\d{1,9}$/.test(params.id ?? "")
      ? prayerPath(params.id!)
      : undefined;

  function Go(props: { href: string }) {
    // on phones: show the room, not the list of rooms
    onCleanup(() => setTimeout(() => state.appDrawer()?.setShown(true), 50));
    return <Navigate href={props.href} />;
  }

  return (
    <Show
      when={path()}
      fallback={
        <Show when={prayerAsked() || waited()}>
          <Navigate href={state.layout.getLastActivePath()} />
        </Show>
      }
    >
      {(href) => <Go href={href()} />}
    </Show>
  );
}

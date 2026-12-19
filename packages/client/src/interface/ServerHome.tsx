import { Component, Match, Switch, createMemo } from "solid-js";

import { useClient } from "@revolt/client";
import { Navigate, useParams } from "@revolt/routing";

import { landingChannel } from "./landing";

/**
 * Server home component
 */
export const ServerHome: Component = () => {
  const params = useParams();
  const client = useClient();
  const server = createMemo(() => client()!.servers.get(params.server)!);

  return (
    // TODO: port the nice fallback
    <Switch fallback="No channels!">
      <Match when={!server()}>
        <Navigate href={"/"} />
      </Match>
      {/* VOF: first visit to a server opens its lounge / welcome channel */}
      <Match when={landingChannel(server())}>
        <Navigate href={`channel/${landingChannel(server())!.id}`} />
      </Match>
    </Switch>
  );
};

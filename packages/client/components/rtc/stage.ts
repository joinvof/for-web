/**
 * VOF Live Stage: a voice room where members listen and staff bring them up to
 * talk. The VOF Stage service decides who may do what and enforces it in the
 * voice server. It marks each person with attributes everyone in the room sees.
 */
import { createSignal } from "solid-js";

import type { Participant, Room } from "livekit-client";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-stage";

type Auth = [string, string];

export type StageAction = "up" | "down" | "lower" | "mute";

/** What can be open next to the video */
export type StageView = "people" | "chat";

const [channels, setChannels] = createSignal<readonly string[]>([]);
let checked = false;

/** Whether a room is a stage. Without the service, no room is. */
export const isStage = (channelId?: string) =>
  !!channelId && channels().includes(channelId);

async function call<T>(path: string, auth?: Auth, body?: object) {
  let data: (T & { ok?: boolean; message?: string }) | undefined;

  try {
    const res = await fetch(`${PATH}${path}`, {
      method: body ? "POST" : "GET",
      headers: auth ? { [auth[0]]: auth[1] } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit",
    });

    // without the service, this address answers with the app's own page
    if (res.headers.get("content-type")?.includes("json"))
      data = await res.json();
  } catch {
    /* offline */
  }

  if (!data?.ok)
    throw new Error(
      data?.message ?? "The Live Stage isn't answering. Try again in a moment.",
    );

  return data;
}

/**
 * Find out which rooms are stages, unless we already know
 */
export async function checkStages() {
  if (checked) return;
  try {
    setChannels((await call<{ channels: string[] }>("/status")).channels);
    checked = true;
  } catch {
    /* not installed, or offline: ask again when joining a room */
  }
}

export const setHand = (auth: Auth, channel: string, up: boolean) =>
  call("/hand", auth, { channel, up });

/** Tell the service my roles changed, so new staff don't have to rejoin */
export const refreshStage = (auth: Auth, channel: string) =>
  call("/refresh", auth, { channel });

export const runStage = (
  auth: Auth,
  action: StageAction,
  channel: string,
  user: string,
) => call(`/${action}`, auth, { channel, user });

export const onStage = (p: Participant) => !!p.attributes.stage;
export const isStageStaff = (p: Participant) => p.attributes.staff === "1";

/** Name to show for someone whose account may not be loaded here */
export function participantName(p: Participant) {
  try {
    const user = JSON.parse(p.metadata ?? "");
    return (user.display_name || user.username) as string;
  } catch {
    return p.name || "Member";
  }
}

export interface StagePeople {
  me: Participant;
  onStage: Participant[];
  /** Longest wait first */
  hands: Participant[];
  /** In the audience without a hand up */
  listening: Participant[];
}

/**
 * Sort everyone in the room by where they are
 */
export function stagePeople(room: Room): StagePeople {
  const all: Participant[] = [
    room.localParticipant,
    ...room.remoteParticipants.values(),
  ];
  const audience = all.filter((p) => !onStage(p));
  return {
    me: room.localParticipant,
    onStage: all.filter(onStage),
    hands: audience
      .filter((p) => p.attributes.hand)
      .sort((a, b) => Number(a.attributes.hand) - Number(b.attributes.hand)),
    listening: audience.filter((p) => !p.attributes.hand),
  };
}

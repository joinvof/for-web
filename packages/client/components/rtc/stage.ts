/**
 * VOF Live Stage: a voice room where members listen and staff bring them up to
 * talk. The VOF Stage service decides who may do what and enforces it in the
 * voice server. It marks each person with attributes everyone in the room sees.
 */
import { batch, createSignal } from "solid-js";

import type { Participant, Room } from "livekit-client";
import type { Channel, User } from "stoat.js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-stage";

type Auth = [string, string];

export type StageAction =
  | "up"
  | "down"
  | "lower"
  | "mute"
  /** Out of the room until the show ends */
  | "remove"
  /** Let someone who was removed join again */
  | "back";

export type RemovedPerson = { id: string; name: string };

/** What can be open next to the video */
export type StageView = "people" | "chat";

const [channels, setChannels] = createSignal<readonly string[]>([]);
const [live, setLive] = createSignal<readonly string[]>([]);
const [startRoles, setStartRoles] = createSignal<readonly string[]>([]);
const [staffRoles, setStaffRoles] = createSignal<readonly string[]>([]);
/** When each show that is on started */
const [since, setSince] = createSignal<Readonly<Record<string, number>>>({});
/** The bot that sends the invites, if they are set up */
const [inviteBot, setInviteBot] = createSignal<string>();
let checked = false;

/** Whether a show is on, as of the last check */
export const isLive = (channelId: string) => live().includes(channelId);

/** All the stages we know of */
export const stageChannels = channels;

/** When the show that is on started, which tells it from the next one */
export const showSince = (channelId: string) => since()[channelId];

export { inviteBot };

const holds = (roles: readonly string[], channel: Channel, me?: User) =>
  !!me?.privileged ||
  !!channel.server?.member?.roles.some((role) => roles.includes(role));

/** Whether I may start and end shows here. The service has the final say. */
export const canStart = (channel: Channel, me?: User) =>
  holds(startRoles(), channel, me);

/** Whether I may ask someone to come to the show. Only when that is set up. */
export const canInvite = (channel: Channel, me?: User) =>
  !!inviteBot() && holds(staffRoles(), channel, me);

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
export async function checkStages(again = false) {
  if (checked && !again) return;
  try {
    const status = await call<{
      channels: string[];
      live?: string[];
      startRoles?: string[];
      staffRoles?: string[];
      since?: Record<string, number>;
      bot?: string | null;
    }>("/status");
    batch(() => {
      if (!checked) setChannels(status.channels);
      setLive(status.live ?? []);
      setStartRoles(status.startRoles ?? []);
      setStaffRoles(status.staffRoles ?? []);
      setSince(status.since ?? {});
      setInviteBot(status.bot ?? undefined);
    });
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

/** Open the stage, or close it and take everyone out */
export const setShow = (auth: Auth, channel: string, on: boolean) =>
  call(on ? "/start" : "/end", auth, { channel });

export const runStage = (
  auth: Auth,
  action: StageAction,
  channel: string,
  user: string,
) => call(`/${action}`, auth, { channel, user });

/** Staff: ask someone who is online to come to the show */
export const inviteToStage = (auth: Auth, channel: string, user: string) =>
  call("/invite", auth, { channel, user });

/** Who was removed from this show. Only staff may ask. */
export const removedFromStage = (auth: Auth, channel: string) =>
  call<{ removed: RemovedPerson[] }>("/removed", auth, { channel }).then(
    (data) => data.removed,
  );

export const onStage = (p: Participant) => !!p.attributes.stage;
export const isStageStaff = (p: Participant) => p.attributes.staff === "1";

/** MarkZ or an admin, who started the show or could have */
export const isStarter = (p: Participant) => p.attributes.starter === "1";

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

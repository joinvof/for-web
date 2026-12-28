/**
 * VOF video rooms: private rooms where a host goes live from StreamYard. The
 * VOF Video service decides who may watch, by asking whether they can see the
 * room, and hands out links that only work for a few hours.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-video";

export type Auth = [string, string];

export interface Replay {
  id: string;
  /** Empty until the host names it */
  title: string;
  date: string;
  seconds: number;
  /** False while its sound is still being made */
  ready: boolean;
}

export interface VideoRoomState {
  live: { id: string; since: string } | null;
  /** Newest first */
  replays: Replay[];
  /** What this room is for: shows, replays or both */
  hasLive: boolean;
  hasReplays: boolean;
  /** Replays here are sound only */
  audio: boolean;
  /** I may see the stream key */
  canSetUp: boolean;
  /** I may name and delete replays */
  canEdit: boolean;
  /** How many are watching, for hosts */
  watching?: number;
}

export interface StreamSetup {
  server: string;
  key: string;
  /** Recording space, if known. New shows can't start without any. */
  minutesLeft: number | null;
}

/** An answer from the service, as opposed to not reaching it */
export class VideoRefusal extends Error {}

const [rooms, setRooms] = createSignal<readonly string[]>([]);
let checked = false;

/** Whether a room has video. Without the service, no room has. */
export const isVideoRoom = (channelId: string) => rooms().includes(channelId);

async function call<T>(
  action: string,
  auth?: Auth,
  params: Record<string, string> = {},
  method: "GET" | "POST" = "GET",
) {
  const post = method === "POST";
  let data:
    | (T & { ok?: boolean; reason?: string; message?: string })
    | undefined;

  try {
    const query = post ? "" : `?${new URLSearchParams(params)}`;
    const res = await fetch(`${PATH}/${action}${query}`, {
      method,
      headers: auth ? { [auth[0]]: auth[1] } : {},
      body: post ? JSON.stringify(params) : undefined,
      credentials: "omit",
    });

    // without the service, this address answers with the app's own page
    if (res.headers.get("content-type")?.includes("json"))
      data = await res.json();
  } catch {
    /* offline */
  }

  if (data?.ok) return data as T;
  if (data?.message && !["busy", "error"].includes(data.reason!))
    throw new VideoRefusal(data.message);
  throw new Error(
    data?.message ?? "The video room isn't answering. Try again in a moment.",
  );
}

/**
 * Find out which rooms have video, unless we already know
 */
export async function checkVideoRooms() {
  if (checked) return;
  try {
    const { channels } = await call<{ channels: string[] }>("status");
    checked = true;
    setRooms(channels);
  } catch {
    /* not installed, or offline: ask again when opening another room */
  }
}

/** @param watching keeps my place, as a room can have a limit on viewers */
export const fetchRoom = (auth: Auth, channel: string, watching = false) =>
  call<VideoRoomState>("room", auth, {
    channel,
    ...(watching && { watching: "1" }),
  });

/** A private link to one video, and when it stops working */
export const fetchWatch = (auth: Auth, channel: string, video: string) =>
  call<{ url: string; expires: number }>("watch", auth, { channel, video });

export const fetchSetup = (auth: Auth, channel: string) =>
  call<StreamSetup>("setup", auth, { channel });

export const renameReplay = (
  auth: Auth,
  channel: string,
  video: string,
  title: string,
) => call("rename", auth, { channel, video, title }, "POST");

export const deleteReplay = (auth: Auth, channel: string, video: string) =>
  call("delete", auth, { channel, video }, "POST");

/** 5025 seconds is "1:23:45" */
export function clockLength(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours
    ? `${hours}:${pad(minutes % 60)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

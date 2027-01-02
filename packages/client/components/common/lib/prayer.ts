/**
 * VOF Prayer Wall: members ask for prayer, others say they're praying. The
 * Prayer Wall service keeps the requests and decides who may see or do what;
 * this only talks to it. Without the service the room is a normal chat.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-prayer";

export type Auth = [string, string];

export interface PrayerOverview {
  canUse: boolean;
  staff: boolean;
  server: string;
  /** The room with the wall, unless members can't see it right now */
  room: string | null;
  /** Who posts the lines about new requests in the room */
  bot: string | null;
}

export interface PrayerCard {
  id: number;
  title: string;
  preview: string;
  /** Nobody when they'd rather not say who they are */
  by: { id: string; name: string } | null;
  state: "open" | "answered" | "removed";
  onWall: boolean;
  count: number;
  /** I'm praying for this */
  prayed: boolean;
  at: number;
  answeredAt: number | null;
  /** The good news; the start of it in lists */
  answered: string;
  /** Only on my own */
  mine?: boolean;
  hidden?: boolean;
  /** People praying since I last looked */
  fresh?: number;
  until?: number;
  /** Only told to staff */
  reported?: boolean;
}

export type ReportReason = "danger" | "money" | "private" | "unkind";

export interface PrayerRequest extends PrayerCard {
  text: string;
  updates: { text: string; at: number }[];
  /** The bot's message about it in the room */
  line: string | null;
  reportedByMe: boolean;
  /** Only on my own */
  notes?: boolean;
  canUpdate?: boolean;
  canRenew?: boolean;
  /** Only told to staff */
  staff?: {
    by: { id: string; name: string; username: string };
    hidden: boolean;
    reports: { why: ReportReason; at: number }[];
    removedBy: string | null;
  };
}

export interface PrayerWallList {
  staff: boolean;
  requests: PrayerCard[];
  answered: PrayerCard[];
  mine: PrayerCard[];
  canAsk: boolean;
  maxOpen: number;
  wallDays: number;
  keepDays: number;
}

/** An answer from the service, as opposed to not reaching it */
export class PrayerRefusal extends Error {
  constructor(
    public reason: string,
    message: string,
  ) {
    super(message);
  }
}

const UNREACHABLE =
  "The Prayer Wall isn't answering right now. Try again in a moment.";

async function call<T>(auth: Auth, path: string, body?: object) {
  let data: (T & { ok?: boolean; reason?: string; message?: string }) | null =
    null;

  try {
    const res = await fetch(`${PATH}${path}`, {
      method: body ? "POST" : "GET",
      headers: { [auth[0]]: auth[1] },
      body: body ? JSON.stringify(body) : undefined,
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
    throw new PrayerRefusal(data.reason!, data.message);
  throw new Error(data?.message ?? UNREACHABLE);
}

const [overview, setOverview] = createSignal<PrayerOverview>();
const [asked, setAsked] = createSignal(false);
const [tab, setTab] = createSignal<"wall" | "chat">("wall");

/** What the service said about me, or undefined while it isn't there */
export const prayerOverview = overview;

/** Whether we know by now if there is a wall */
export const prayerAsked = asked;

/** Whether this room has the wall */
export const isPrayerRoom = (channelId: string) =>
  overview()?.room === channelId;

/** Which side of the room is showing. It opens on the wall. */
export const prayerTab = tab;
export const setPrayerTab = setTab;

/** Forget everything, when someone else signs in */
export function resetPrayer() {
  setOverview();
  setAsked(false);
  setTab("wall");
}

/** Ask the service about me. What we knew stays if it can't be reached. */
export async function checkPrayer(auth: Auth, still = () => true) {
  let now: PrayerOverview | undefined;
  try {
    now = await call<PrayerOverview>(auth, "/me");
  } catch {
    /* not installed, or offline: asked again later */
  }
  if (!still()) return;
  if (now) setOverview(now);
  setAsked(true);
}

/** Where a request opens, also from a link in a message */
export const prayerPath = (id: number | string) => {
  const { server, room } = overview()!;
  return `/server/${server}/channel/${room}?prayer=${id}`;
};

type One = { request: PrayerRequest };

export const fetchWall = (auth: Auth) => call<PrayerWallList>(auth, "/wall");
export const fetchStaffWall = (auth: Auth) =>
  call<{ reported: PrayerCard[]; removed: PrayerCard[] }>(auth, "/staff");
export const fetchPrayer = (auth: Auth, id: number) =>
  call<One>(auth, `/requests/${id}`);
export const askForPrayer = (
  auth: Auth,
  request: { title: string; text: string; hidden: boolean; notes: boolean },
) => call<One & { care: boolean }>(auth, "/requests", request);
export const setPraying = (auth: Auth, id: number, on: boolean) =>
  call<{ prayed: boolean; count: number }>(
    auth,
    `/requests/${id}/${on ? "pray" : "unpray"}`,
    {},
  );
export const reportPrayer = (auth: Auth, id: number, why: ReportReason) =>
  call(auth, `/requests/${id}/report`, { why });
export const deletePrayer = (auth: Auth, id: number) =>
  call(auth, `/requests/${id}/delete`, {});
export const changePrayer = (
  auth: Auth,
  id: number,
  action:
    | "update"
    | "answered"
    | "renew"
    | "notes"
    | "takedown"
    | "putback"
    | "dismiss",
  body: { text?: string; on?: boolean } = {},
) => call<One & { care?: boolean }>(auth, `/requests/${id}/${action}`, body);

/**
 * The newest list in the order already on screen, so cards don't jump away
 * under someone's finger. New requests go on top, where they're seen.
 */
export function keepOrder(before: PrayerCard[], now: PrayerCard[]) {
  const place = new Map(before.map((card, i) => [card.id, i]));
  return [...now].sort(
    (a, b) => (place.get(a.id) ?? -1) - (place.get(b.id) ?? -1),
  );
}

/**
 * Whether everything unread in the room is the bot's news about the wall.
 * Someone looking at the wall has seen that already.
 */
export const onlyWallNews = (
  authors: (string | undefined)[],
  bot: string | null | undefined,
) => !!bot && authors.length > 0 && authors.every((author) => author === bot);

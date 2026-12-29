/**
 * VOF "Get help": private tickets between a member and staff. The VOF Help
 * service keeps the tickets and decides who may see or do what; this only talks
 * to it. Nothing private belongs in this file, as this code is public.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-help";

export type Auth = [string, string];

/** What a ticket can be about. The service has the same keys. */
export type HelpTopic =
  | "account"
  | "verified"
  | "person"
  | "broken"
  | "staff"
  | "other";

export interface TicketSummary {
  id: number;
  topic: HelpTopic;
  state: "open" | "solved";
  /** Who owes the next message */
  waiting: "staff" | "member";
  /** Staff answered and it hasn't been opened yet */
  unread: boolean;
  createdAt: number;
  updatedAt: number;
  preview: string;
  previewFrom: "member" | "staff";
  canReply: boolean;
}

export interface TicketMessage {
  from: "member" | "staff" | "note" | "event";
  text: string;
  /** Ids for fetchPicture */
  images: string[];
  at: number;
  /** Only told to staff */
  by?: string;
}

export interface Ticket extends TicketSummary {
  messages: TicketMessage[];
}

export interface HelpOverview {
  /** Get help is for me */
  canAsk: boolean;
  /** Server whose staff answer */
  server: string;
  /** The staff room showing all tickets, if I am staff */
  desk: string | null;
  maxOpen: number;
  keepDays: number;
  tickets: TicketSummary[];
}

export interface HelpPerson {
  id: string;
  name: string;
  username: string;
}

export interface DeskSummary {
  id: number;
  topic: HelpTopic;
  state: "open" | "solved";
  waiting: "staff" | "member";
  waitingSince: number;
  level: "mods" | "admins";
  /** Moderators can't see this one */
  hidden: boolean;
  /** Kept as evidence: never deleted, and nobody can open its pictures */
  kept?: boolean;
  urgent: boolean;
  by: HelpPerson;
  claimedBy: HelpPerson | null;
  /** I said "I've got it" */
  mine: boolean;
  /** I may answer it, and not only read it */
  canAct: boolean;
  createdAt: number;
  updatedAt: number;
  solvedAt: number | null;
  solvedBy: "member" | "staff" | "auto" | null;
  preview: string;
  previewFrom: "member" | "staff";
}

export interface DeskTicket extends DeskSummary {
  admin: boolean;
  /** How many pictures are locked away, when it's kept as evidence */
  lockedPictures?: number;
  member: {
    here: boolean;
    joinedAt: number;
    roles: string[];
    timeoutUntil: number;
    otherTickets: {
      id: number;
      topic: HelpTopic;
      state: "open" | "solved";
      createdAt: number;
    }[];
  };
  messages: TicketMessage[];
}

export interface DeskOverview {
  admin: boolean;
  tickets: DeskSummary[];
  quickReplies: { title: string; text: string }[];
}

/** An answer from the service, as opposed to not reaching it */
export class HelpRefusal extends Error {
  constructor(
    public reason: string,
    message: string,
  ) {
    super(message);
  }
}

const UNREACHABLE = "Help isn't answering right now. Try again in a moment.";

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
    throw new HelpRefusal(data.reason!, data.message);
  throw new Error(data?.message ?? UNREACHABLE);
}

const [overview, setOverview] = createSignal<HelpOverview>();
const [windowOpen, setWindowOpen] = createSignal(false);

/** What the service said about me, or undefined while it isn't there */
export const helpOverview = overview;

/** Whether the Get help window is showing */
export const helpWindowOpen = windowOpen;

/** Whether to show the Get help buttons, in this server or at all */
export const canGetHelp = (serverId?: string) =>
  !!overview()?.canAsk && (!serverId || overview()!.server === serverId);

/** Tickets with an answer I haven't read */
export const unreadHelp = () =>
  overview()?.tickets.filter((ticket) => ticket.unread).length ?? 0;

/** Whether this room shows the tickets */
export const isHelpDesk = (channelId: string) => overview()?.desk === channelId;

export const openGetHelp = () => setWindowOpen(true);
export const closeGetHelp = () => setWindowOpen(false);

/** Forget everything, when someone else signs in */
export function resetHelp() {
  setWindowOpen(false);
  setOverview();
}

/** Ask the service about me. What we knew stays if it can't be reached. */
export async function checkHelp(auth: Auth, still = () => true) {
  try {
    const now = await call<HelpOverview>(auth, "/me");
    if (still()) setOverview(now);
  } catch {
    /* not installed, or offline: asked again later */
  }
}

type Sent = { text: string; images: string[] };
type One = { ticket: Ticket };
type DeskOne = { ticket: DeskTicket };

export const openTicket = (auth: Auth, topic: HelpTopic, sent: Sent) =>
  call<One>(auth, "/tickets", { topic, ...sent });
export const fetchTicket = (auth: Auth, id: number) =>
  call<One>(auth, `/tickets/${id}`);
export const replyToTicket = (auth: Auth, id: number, sent: Sent) =>
  call<One>(auth, `/tickets/${id}/reply`, sent);
export const markSolved = (auth: Auth, id: number) =>
  call<One>(auth, `/tickets/${id}/solved`, {});

export const fetchDesk = (auth: Auth) => call<DeskOverview>(auth, "/desk");
export const fetchDeskTicket = (auth: Auth, id: number) =>
  call<DeskOne>(auth, `/desk/${id}`);

export type DeskAction =
  | "claim"
  | "release"
  | "reply"
  | "note"
  | "solve"
  | "reopen"
  | "pass"
  | "back"
  | "keep"
  | "unkeep";
export const deskAction = (
  auth: Auth,
  id: number,
  action: DeskAction,
  body: Partial<Sent> & { takeOver?: boolean } = {},
) => call<DeskOne>(auth, `/desk/${id}/${action}`, body);

/** A picture in a ticket. They only open for people who may see the ticket. */
export async function fetchPicture(auth: Auth, id: string) {
  const res = await fetch(`${PATH}/images/${id}`, {
    headers: { [auth[0]]: auth[1] },
    credentials: "omit",
  });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/"))
    throw new Error(UNREACHABLE);
  return res.blob();
}

/** How many pictures fit in one message */
export const MAX_PICTURES = 3;
const MAX_BYTES = 1_400_000;

/**
 * Make a picture small enough to send. Drawing it again also leaves out what
 * the phone hid in it, such as where it was taken.
 */
export async function shrinkPicture(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    for (const [side, quality] of [
      [2000, 0.85],
      [1600, 0.75],
      [1100, 0.6],
    ]) {
      const scale = Math.min(
        1,
        side / Math.max(image.naturalWidth, image.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d")!;
      // JPEG has no see-through parts; without this they turn black
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= MAX_BYTES) return blob;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error("That picture is too big.");
}

/** The way pictures travel to the service */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

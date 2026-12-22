/**
 * VOF "Invite a friend": talks to the VOF Invites service, which makes the
 * one-use links and enforces who may invite and how many.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-invites";

type Auth = [string, string];

export interface FriendLink {
  code: string;
  url: string;
  state: "open" | "on_hold" | "claimed" | "joined";
  createdAt: number;
  expiresAt: number;
  joinedAt?: number;
  friend?: string;
}

export interface FriendInvites {
  canInvite: boolean;
  reason?: string;
  message?: string;
  /** When a new member's wait is over */
  opensAt?: number;
  /** Moderators and admins have no limit */
  unlimited: boolean;
  limit: number;
  left: number;
  linkHours: number;
  paused: boolean;
  canPause: boolean;
  links: FriendLink[];
}

interface Person {
  id: string;
  name: string;
  username?: string;
}

export interface MemberInvites {
  user: Person;
  invitedBy: (Person & { at: number }) | null;
  stopped: boolean;
  stoppedBy?: Person;
  stoppedAt?: number;
  paused: boolean;
  limit: number;
  used: number;
  open: number;
  invited: (Person & { at: number; finished: boolean })[];
}

const [status, setStatus] = createSignal<"on" | "paused" | "unavailable">(
  "unavailable",
);

/**
 * Whether invites are on for everyone, switched off, or not installed
 */
export const friendInvitesStatus = status;

/**
 * Call the service. Refusals are thrown with a message made for the member.
 */
async function call<T>(auth: Auth | null, path: string, body?: object) {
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
      data?.message ?? "Invites aren't available right now. Try again soon.",
    );

  return data;
}

/**
 * Remember what a reply says about the main switch
 */
function seen(data: FriendInvites) {
  setStatus(data.paused ? "paused" : "on");
  return data;
}

/**
 * Find out whether to show the invite button
 */
export async function checkFriendInvites() {
  try {
    const { on } = await call<{ on: boolean }>(null, "/status");
    setStatus(on ? "on" : "paused");
  } catch {
    setStatus("unavailable");
  }
}

export const getFriendInvites = (auth: Auth) =>
  call<FriendInvites>(auth, "/me").then(seen);

export const createFriendLink = (auth: Auth) =>
  call<FriendInvites>(auth, "/create", {}).then(seen);

export const cancelFriendLink = (auth: Auth, code: string) =>
  call<FriendInvites>(auth, "/cancel", { code }).then(seen);

export const pauseFriendInvites = (auth: Auth, paused: boolean) =>
  call<FriendInvites>(auth, "/pause", { paused }).then(seen);

export const getMemberInvites = (auth: Auth, userId: string) =>
  call<MemberInvites>(auth, `/member/${userId}`);

export const stopMemberInvites = (
  auth: Auth,
  userId: string,
  stopped: boolean,
) => call<MemberInvites>(auth, `/member/${userId}`, { stopped });

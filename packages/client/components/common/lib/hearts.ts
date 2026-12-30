/**
 * VOF: posts of this member that got reactions they haven't seen. The VOF Hearts
 * service keeps count of what they saw, also while the app is closed; this asks
 * it, and tells it which posts were on screen. Without the service, or with it
 * switched off, there are simply no hearts.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-hearts";

/** How long to collect seen posts before telling the service */
const TELL_MS = 2000;

/** How often to ask when the service doesn't say, and never more often */
const EVERY_SECONDS = 300;
const LEAST_SECONDS = 5;

type Auth = [string, string];

export interface HeartedPost {
  id: string;
  channel: string;
  /** How many reactions are new */
  fresh: number;
}

interface Answer {
  ok: true;
  on: boolean;
  every?: number;
  posts?: HeartedPost[];
}

const [posts, setPosts] = createSignal<HeartedPost[]>([]);
const [on, setOn] = createSignal(false);

/** Seen, but the service doesn't know yet */
const untold = new Set<string>();
let tellTimer: ReturnType<typeof setTimeout> | undefined;
let auth: (() => Auth) | undefined;
/** Goes up when someone else signs in, so late answers are dropped */
let turn = 0;

/** Whether hearts are switched on */
export const heartsOn = on;

/** Ids of posts in this room with new reactions, oldest first */
export const unseenHearts = (channel: string) =>
  posts()
    .filter((post) => post.channel === channel)
    .map((post) => post.id)
    // ids are ULIDs, so sorting puts the oldest first
    .sort();

export const hasUnseenHeart = (id: string) =>
  posts().some((post) => post.id === id);

/** Start for this member, or stop without one */
export function resetHearts(next?: () => Auth) {
  turn++;
  auth = next;
  clearTimeout(tellTimer);
  untold.clear();
  setPosts([]);
  setOn(false);
}

async function ask(ids?: string[]): Promise<Answer | undefined> {
  const mine = turn;
  if (!auth) return;
  const [name, value] = auth();
  try {
    const res = await fetch(`${PATH}${ids ? "/seen" : "/mine"}`, {
      method: ids ? "POST" : "GET",
      headers: { [name]: value },
      body: ids && JSON.stringify({ ids }),
      credentials: "omit",
    });
    // without the service, this address answers with the app's own page
    if (!res.headers.get("content-type")?.includes("json")) return;
    const answer = (await res.json()) as Answer;
    if (!answer.ok || mine !== turn) return;
    setOn(answer.on);
    setPosts((answer.posts ?? []).filter((post) => !untold.has(post.id)));
    return answer;
  } catch {
    /* offline: asked again later, and what we knew stays */
  }
}

/**
 * Ask for new hearts
 * @returns Seconds until it is worth asking again
 */
export async function checkHearts() {
  const every = (await ask())?.every;
  return Math.max(LEAST_SECONDS, every || EVERY_SECONDS);
}

async function tell() {
  const ids = [...untold].slice(0, 100);
  const mine = turn;
  // an answer to this already leaves them out
  for (const id of ids) untold.delete(id);
  if (!(await ask(ids)) && mine === turn)
    // sent along with the next one
    for (const id of ids) untold.add(id);
}

/** The post was on screen */
export function markHeartSeen(id: string) {
  if (!hasUnseenHeart(id)) return;
  setPosts((now) => now.filter((post) => post.id !== id));
  untold.add(id);
  clearTimeout(tellTimer);
  tellTimer = setTimeout(tell, TELL_MS);
}

/** Someone reacted just now, while the app is open */
export function addHeart(channel: string, id: string) {
  if (!on()) return;
  untold.delete(id);
  setPosts((now) =>
    now.some((post) => post.id === id)
      ? now.map((post) =>
          post.id === id ? { ...post, fresh: post.fresh + 1 } : post,
        )
      : [...now, { id, channel, fresh: 1 }],
  );
}

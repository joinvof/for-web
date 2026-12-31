/**
 * VOF big files: in rooms set up for it, files over the chat limit go straight
 * to separate storage in parts, and the message gets a link instead. The VOF
 * Files service decides who may send and fetch, and in which rooms.
 */
import { createSignal } from "solid-js";

/** Where the service lives (same origin, behind Caddy) */
const PATH = "/vof-files";

export type Auth = [string, string];

export interface BigUpload {
  key: number;
  channelId: string;
  name: string;
  size: number;
  sent: number;
  cancel: () => void;
}

/** An answer meant for the person, as opposed to something breaking */
export class BigFileRefusal extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}

const AT_ONCE = 3;
const TRIES = 8;

const [uploads, setUploads] = createSignal<readonly BigUpload[]>([]);

export const bigUploads = (channelId: string) =>
  uploads().filter((upload) => upload.channelId === channelId);

async function call<T>(action: string, auth: Auth, body: object): Promise<T> {
  const res = await fetch(`${PATH}/${action}`, {
    method: "POST",
    headers: { [auth[0]]: auth[1] },
    body: JSON.stringify(body),
    credentials: "omit",
  });
  // without the service, this address answers with the app's own page
  if (!res.headers.get("content-type")?.includes("json"))
    throw new BigFileRefusal("no_room", "");
  const data = await res.json();
  if (!data.ok) {
    if (["busy", "error"].includes(data.reason)) throw new Error(data.message);
    throw new BigFileRefusal(data.reason, data.message);
  }
  return data;
}

function sendPart(
  url: string,
  part: Blob,
  signal: AbortSignal,
  onProgress: (sent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const fail = () => reject(new Error("part failed"));
    signal.addEventListener("abort", abort);
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status === 200 ? resolve() : fail());
    xhr.onerror = xhr.onabort = xhr.ontimeout = fail;
    // A phone that switches networks can leave a part hanging
    xhr.timeout = 10 * 60_000;
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    xhr.send(part);
  });
}

/** Tries again for a few minutes, so a short loss of signal doesn't end it */
async function retry<T>(signal: AbortSignal, action: () => Promise<T>) {
  for (let left = TRIES; ; left--) {
    signal.throwIfAborted();
    try {
      return await action();
    } catch (error) {
      if (!left || signal.aborted || error instanceof BigFileRefusal)
        throw error;
      await new Promise((r) =>
        setTimeout(r, Math.min(30_000, 1000 * 2 ** (TRIES - left))),
      );
    }
  }
}

const stay = (event: BeforeUnloadEvent) => event.preventDefault();
let lastKey = 0;

/**
 * Send a file, showing it in `bigUploads` until it's done
 * @returns the link to post, or undefined if it was cancelled
 */
export async function sendBigFile(auth: Auth, channelId: string, file: File) {
  const started = await call<{
    id: string;
    upload: string;
    partSize: number;
    parts: number;
  }>("start", auth, { channel: channelId, name: file.name, size: file.size });

  const at = { channel: channelId, id: started.id, upload: started.upload };
  const stop = new AbortController();
  const key = ++lastKey;
  const sent: number[] = new Array(started.parts).fill(0);
  let cancelled = false;

  setUploads((all) => [
    ...all,
    {
      key,
      channelId,
      name: file.name,
      size: file.size,
      sent: 0,
      cancel: () => {
        cancelled = true;
        stop.abort();
      },
    },
  ]);
  window.addEventListener("beforeunload", stay);

  const progress = (index: number, bytes: number) => {
    sent[index] = bytes;
    const total = Math.min(
      file.size,
      sent.reduce((a, b) => a + b, 0),
    );
    setUploads((all) =>
      all.map((u) => (u.key === key ? { ...u, sent: total } : u)),
    );
  };

  let next = 0;
  const worker = async () => {
    while (next < started.parts) {
      const index = next++;
      const from = index * started.partSize;
      const part = file.slice(from, from + started.partSize);
      await retry(stop.signal, async () => {
        progress(index, 0);
        const { links } = await call<{ links: string[] }>("links", auth, {
          ...at,
          parts: [index + 1],
        });
        await sendPart(links[0], part, stop.signal, (n) => progress(index, n));
      });
      progress(index, part.size);
    }
  };

  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    return await retry(stop.signal, () =>
      call<{ link: string; until: number }>("finish", auth, {
        ...at,
        size: file.size,
      }),
    );
  } catch (error) {
    stop.abort();
    call("cancel", auth, at).catch(() => {});
    if (cancelled) return undefined;
    throw error;
  } finally {
    setUploads((all) => all.filter((u) => u.key !== key));
    if (!uploads().length) window.removeEventListener("beforeunload", stay);
  }
}

/** The room and file in a link to a big file on this site */
export function bigFileFrom(url: URL) {
  if (url.origin !== location.origin) return undefined;
  const match = /^\/vof-files\/f\/([0-9A-Z]{26})\/([0-9a-f]{32})$/.exec(
    url.pathname,
  );
  return match ? { channel: match[1], id: match[2] } : undefined;
}

/** Start the download. The browser saves it, so the app stays open. */
export async function downloadBigFile(
  auth: Auth,
  file: { channel: string; id: string },
) {
  const { url } = await call<{ url: string }>("get", auth, file);
  // Not leaving the app, so don't ask about files still being sent
  window.removeEventListener("beforeunload", stay);
  location.assign(url);
  setTimeout(() => {
    if (uploads().length) window.addEventListener("beforeunload", stay);
  }, 3000);
}

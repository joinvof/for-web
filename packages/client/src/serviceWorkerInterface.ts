import { createSignal } from "solid-js";

import { registerSW } from "virtual:pwa-register";

import { isNewVersion } from "./appVersion";

/** How often to look for a new version while VOF is on screen */
const CHECK_EVERY_MS = 5 * 60_000;
/** Shortest wait between two checks, for people who switch apps a lot */
const CHECK_GAP_MS = 30_000;

const [updateReady, setUpdateReady] = createSignal(false);

/** Whether the server has a newer version than the one on screen */
export { updateReady };

let registration: ServiceWorkerRegistration | undefined;

const activateWaitingWorker = registerSW({
  onNeedRefresh() {
    // A page that is already current has no use for the old worker's files. An
    // outdated one still does, so there the worker waits for the button.
    void checkForUpdate(true).then((current) => {
      if (current) void activateWaitingWorker();
    });
  },
  // Never reload by surprise: applyUpdate does it when someone asks
  onNeedReload() {},
  onOfflineReady() {
    console.info("Ready to work offline =)");
    // toast to users
  },
  onRegistered(r) {
    registration = r;
    // Check for updates every hour
    if (r) setInterval(() => void r.update().catch(() => {}), 36e5);
  },
});

/**
 * Load the new version
 */
export async function applyUpdate() {
  await activateWaitingWorker();
  window.location.reload();
}

/** Scripts and stylesheets this page started with */
const loaded = [
  ...document.querySelectorAll("script[src], link[rel=stylesheet]"),
].map((el) => el.getAttribute("src") ?? el.getAttribute("href")!);

let lastCheck = 0;

/**
 * Compare this page with what the server has now. This doesn't rely on the
 * service worker, because phones keep an open app in memory for days and
 * some browsers don't have one.
 * @param force Check even if we just did
 * @returns Whether this page is known to be current
 */
async function checkForUpdate(force = false) {
  if (import.meta.env.DEV || updateReady()) return false;
  if (!force && Date.now() - lastCheck < CHECK_GAP_MS) return false;
  lastCheck = Date.now();

  try {
    const res = await fetch(import.meta.env.BASE_URL, { cache: "no-store" });
    if (!res.ok) return false;

    if (!isNewVersion(await res.text(), loaded)) return true;

    setUpdateReady(true);
    // Start fetching the new files, so the button is quick
    void registration?.update().catch(() => {});
  } catch {
    // offline, the next check will tell
  }
  return false;
}

function checkIfVisible() {
  if (document.visibilityState === "visible") void checkForUpdate();
}

checkIfVisible();
setInterval(checkIfVisible, CHECK_EVERY_MS);
document.addEventListener("visibilitychange", checkIfVisible);
window.addEventListener("pageshow", checkIfVisible);
window.addEventListener("online", checkIfVisible);

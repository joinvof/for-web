import { useLingui } from "@lingui/solid/macro";

import { Client } from "stoat.js";

import { useDevice } from "@revolt/common";
import { useModals } from "@revolt/modal";
import { useState } from "@revolt/state";

import { IS_DEV, useClient } from ".";
import pushWorker from "/src/pushWorker?worker&url";

const PushPrefix = "/?@";
const pwPath = pushWorker.slice(0, pushWorker.lastIndexOf("/")) + PushPrefix;

export function useNotifications() {
  const { settings, auth } = useState();
  const { t } = useLingui();
  const getClient = useClient();
  const { openModal, showError } = useModals();
  const { isIOSTouch, isPWA } = useDevice();

  const supportsNotification = "Notification" in window;

  const onDeny = async (showModal?: boolean) => {
    settings.resetNotificationsState("denied");
    if (showModal) {
      showError(
        t`Failed to enable notifications. VOF does not have notification permission.`,
      );
    }
    await killServiceWorkerSubscription(getClient());
  };

  const notificationStateMismatch = async () => {
    const pushAllowed = settings.pushNotificationsState === "allowed";
    const areNotificationsAllowed =
      settings.desktopNotificationsState === "allowed" || pushAllowed;

    const notificationPermissionGranted =
      !supportsNotification || Notification.permission === "granted";

    return (
      areNotificationsAllowed &&
      // VOF: a missing push worker only matters if push is on. Without this,
      // members whose browser refuses push were set up again on every visit
      (!notificationPermissionGranted ||
        (pushAllowed && !(await getPushWorker(getClient()))))
    );
  };

  const initNotifications = async () => {
    if (
      settings.desktopNotificationsState === "default" ||
      (await notificationStateMismatch())
    ) {
      // We do this before permission checking because the constructor will still work fine if we don't have permission.
      if (supportsNotification) {
        try {
          const noti = new Notification(
            "This is what notifications will look like. You shouldn't see this for long.",
            { silent: true },
          );
          // Close the notification just after showing
          // On very slow desktop systems, 100 ms just isn't long enough. Skill issue I guess.
          noti.addEventListener("show", () =>
            setTimeout(() => noti.close(), 100),
          );
        } catch {
          // An error means not supported.
          settings.desktopNotificationsState = "unsupported";
        }
      } else {
        settings.desktopNotificationsState = "unsupported";
      }

      if (supportsNotification) {
        if ((await Notification.requestPermission()) === "granted") {
          settings.desktopNotificationsState = "allowed";
          await enablePushSubscription();
        } else {
          await onDeny();
        }
      } else {
        await enablePushSubscription();
      }
    }

    //Unproductive workers will not be tolerated in Soviet Russia
    const sesList = auth.getSessions().map((s) => pwPath + s.userId);
    for (const worker of await navigator.serviceWorker.getRegistrations()) {
      if (worker.scope.indexOf(PushPrefix) !== -1) {
        const wUrl = new URL(worker.scope);
        if (!sesList.includes(wUrl.pathname + wUrl.search)) {
          console.warn(
            `[push] Unregistered dead worker for ${wUrl.search.slice(1)}`,
          );
          worker.unregister();
        }
      }
    }
  };

  const toggleNotificationPermission = async (modalOnDeny?: boolean) => {
    if (settings.desktopNotificationsState !== "allowed") {
      if ((await Notification.requestPermission()) === "granted") {
        settings.desktopNotificationsState = "allowed";
      } else {
        await onDeny(modalOnDeny);
      }
    } else {
      settings.desktopNotificationsState = "denied";
    }
  };

  /**
   * Explain why push couldn't be turned on, and what still works
   */
  const pushFailureMessage = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);

    if (!("PushManager" in window)) {
      // VOF: Home Screen apps can receive push from iOS 16.4 onwards
      if (isIOSTouch) {
        return t`Your iPhone or iPad needs a newer version of iOS to receive notifications. Open the Settings app, tap General, then Software Update. Then try again.`;
      }

      return t`This browser can't receive notifications while VOF is closed. Try again in Chrome, Edge, Firefox or Safari.`;
    }

    if ("brave" in navigator) {
      return t`Brave blocks push notifications by default. In Brave, open Settings, then Privacy and security, turn on "Use Google services for push messaging", restart Brave and try again.`;
    }

    return t`Your browser refused to turn on push notifications. This happens in private windows and in some browsers. Desktop notifications can still work while VOF is open. (Reason: ${reason})`;
  };

  /**
   * @param asked Whether the member just switched push on themselves
   */
  const enablePushSubscription = async (asked?: boolean) => {
    settings.pushNotificationsState = "allowed";
    try {
      await setUpServiceWorkerSubscription(getClient());
    } catch (e) {
      console.error(e);
      settings.pushNotificationsState = "default";
      // VOF: stay quiet when this ran by itself in the background
      if (asked) showError(new Error(pushFailureMessage(e)));
    }
  };

  const togglePushPermission = async (modalOnDeny?: boolean) => {
    if (settings.pushNotificationsState !== "allowed") {
      // VOF: iOS only has push for apps on the Home Screen, so show how
      if (isIOSTouch && !isPWA && !("PushManager" in window)) {
        openModal({ type: "ios_push_setup" });
        return;
      }

      if (supportsNotification) {
        if ((await Notification.requestPermission()) === "granted") {
          await enablePushSubscription(true);
        } else {
          await onDeny(modalOnDeny);
        }
      } else {
        // On safari mobile, just enable push notifications.
        await enablePushSubscription(true);
      }
    } else {
      settings.pushNotificationsState = "denied";
      await killServiceWorkerSubscription(getClient());
    }
  };

  return {
    toggleNotificationPermission,
    togglePushPermission,
    initNotifications,
  };
}

async function setUpServiceWorkerSubscription(client: Client) {
  if (IS_DEV) {
    console.log("Skipping push worker in dev.");
    return;
  }

  if (!client.ready() || !client.user) {
    throw "Client not configured";
  }

  const worker = await navigator.serviceWorker.register(pushWorker, {
    scope: pwPath + client.user.id,
    type: "module",
  });

  if (!worker) {
    throw "Failed to add push worker";
  }

  if (!worker.active)
    await new Promise<void>((res, rej) => {
      const sw = (worker.installing || worker.waiting)!;
      sw.addEventListener("statechange", () => {
        if (sw.state === "activated") res();
        if (sw.state === "redundant") rej("Failed to activate push worker");
      });
    });

  const subscription =
    (await worker.pushManager.getSubscription()) ||
    (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: client.configuration!.vapid,
    }));

  await client.api.post("/push/subscribe", {
    endpoint: subscription.endpoint,
    p256dh: arrayBufferToBase64URL(
      subscription.getKey("p256dh") || new ArrayBuffer(),
    ),
    auth: arrayBufferToBase64URL(
      subscription.getKey("auth") || new ArrayBuffer(),
    ),
  });
}

function arrayBufferToBase64URL(buffer: ArrayBuffer): string {
  const intArray = new Uint8Array(buffer);
  // VOF: Uint8Array.toBase64 only exists in newer browsers; older Chrome
  // threw here, which showed "Failed to enable push notifications"
  if (typeof intArray.toBase64 === "function") {
    return intArray.toBase64({ alphabet: "base64url" });
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function getPushWorker(client: Client) {
  const scope = client.user && pwPath + client.user.id;
  if (!scope) return;
  const worker = await navigator.serviceWorker.getRegistration(scope);
  if (!worker) return;
  const wUrl = new URL(worker.scope);
  //Check if scope *actually* matches, because root worker may be returned
  if (wUrl.pathname + wUrl.search === scope) return worker;
}

/** Exported for the client controller. Don't use this unless you have to. */
export async function killServiceWorkerSubscription(
  client: Client,
  loggingOut?: boolean,
) {
  if (IS_DEV) {
    console.log("Skipping killing push worker in dev.");
    return;
  }

  const worker = await getPushWorker(client);
  if (!worker) return;
  const subscription = await worker.pushManager.getSubscription();
  if ((await subscription?.unsubscribe()) && !loggingOut) {
    await client.api.post("/push/unsubscribe");
  }
  await worker.unregister();
}

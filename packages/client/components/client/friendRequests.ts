import { useLingui } from "@lingui/solid/macro";
import type { ServerMember, User } from "stoat.js";

import { useModals } from "@revolt/modal";
import { useSnackbar } from "@revolt/ui";

import { useClient } from ".";

/**
 * Send, accept or remove friend requests, telling the member what happened
 */
export function useFriendRequests() {
  const { t } = useLingui();
  const client = useClient();
  const snackbar = useSnackbar();
  const { openModal, showError } = useModals();

  /**
   * Send a friend request, or accept the one this user sent us
   */
  async function addFriend(user: User) {
    const accepting = user.relationship === "Incoming";

    try {
      if (accepting) {
        // VOF Guard lets anyone accept a request, but only through this
        // route: the one used for sending is for Verified members
        await client().api.put(`/users/${user.id as ""}/friend`);
      } else {
        await user.addFriend();
      }
    } catch (error) {
      showError(error);
      return;
    }

    snackbar.show({
      message: accepting
        ? t`You and ${user.displayName} are now friends.`
        : t`Friend request sent to ${user.displayName}.`,
    });
  }

  /**
   * Decline a request, or take back one we sent, after checking they meant to
   */
  function removeRequest(user: User) {
    openModal({ type: "remove_friend_request", user });
  }

  /**
   * Whether to offer sending this user a friend request. Only admins can send MarkZ
   * one. VOF keeps that name for MarkZ, and of the staff roles only ADMIN can ban, so
   * that is how we tell. VOF Guard has the final say (markz_friends in its server.mjs).
   */
  function canRequest(user: User, member?: ServerMember) {
    return (
      user.relationship === "None" &&
      !user.bot &&
      (user.username.toLowerCase() !== "markz" ||
        !!client().user?.privileged ||
        !!member?.server?.havePermission("BanMembers"))
    );
  }

  return { addFriend, removeRequest, canRequest };
}

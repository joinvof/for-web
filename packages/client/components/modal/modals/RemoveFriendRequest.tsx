import { Trans } from "@lingui/solid/macro";
import { useMutation } from "@tanstack/solid-query";

import { Avatar, Column, Dialog, DialogProps, Text } from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * Check before declining a friend request, or taking back one we sent
 */
export function RemoveFriendRequestModal(
  props: DialogProps & Modals & { type: "remove_friend_request" },
) {
  const { showError } = useModals();

  // Remembered from when the dialog opened, so the wording doesn't change
  // while it closes
  // eslint-disable-next-line solid/reactivity
  const relationship = props.user.relationship;
  const incoming = relationship === "Incoming";

  const remove = useMutation(() => ({
    mutationFn: async () => {
      // The same route also ends friendships, so do nothing if the request
      // was answered elsewhere while we were asking
      if (props.user.relationship === relationship) {
        await props.user.removeFriend();
      }
    },
    onError: showError,
  }));

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={
        incoming ? (
          <Trans>Decline friend request?</Trans>
        ) : (
          <Trans>Cancel friend request?</Trans>
        )
      }
      actions={[
        { text: <Trans>Keep request</Trans> },
        {
          text: incoming ? (
            <Trans>Yes, decline</Trans>
          ) : (
            <Trans>Yes, cancel it</Trans>
          ),
          onClick: remove.mutateAsync,
        },
      ]}
      isDisabled={remove.isPending}
    >
      <Column align>
        <Avatar src={props.user.animatedAvatarURL} size={64} />
        <Text>
          {incoming ? (
            <Trans>
              This deletes the request from {props.user.displayName} (
              {props.user.username}#{props.user.discriminator}). To be friends
              later, one of you would have to send a new one.
            </Trans>
          ) : (
            <Trans>
              This takes back the request you sent to {props.user.displayName} (
              {props.user.username}#{props.user.discriminator}).
            </Trans>
          )}
        </Text>
      </Column>
    </Dialog>
  );
}

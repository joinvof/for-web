import { Trans, useLingui } from "@lingui/solid/macro";
import { useMutation } from "@tanstack/solid-query";
import { createFormControl, createFormGroup } from "solid-forms";

import { useClient } from "@revolt/client";
import { MAX_REASON, withReason } from "@revolt/common";
import { Avatar, Column, Dialog, DialogProps, Form2, Text } from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * Kick a server member
 */
export function KickMemberModal(
  props: DialogProps & Modals & { type: "kick_member" },
) {
  const { t } = useLingui();
  const client = useClient();
  const { showError } = useModals();

  const form = createFormGroup({
    reason: createFormControl("", { required: true }),
  });

  const kick = useMutation(() => ({
    // VOF: not member.kick(), which hides a refusal and can't carry a reason
    mutationFn: () =>
      client().api.delete(
        `/servers/${props.member.id.server as ""}/members/${props.member.id.user as ""}`,
        undefined,
        withReason(form.controls.reason.value),
      ),
    onError: showError,
  }));

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>Kick Member</Trans>}
      actions={[
        { text: <Trans>Cancel</Trans> },
        {
          text: <Trans>Kick</Trans>,
          onClick: () => kick.mutateAsync(),
          isDisabled: !form.controls.reason.value.trim(),
        },
      ]}
      isDisabled={kick.isPending}
    >
      <Column align>
        <Avatar src={props.member.user?.animatedAvatarURL} size={64} />
        <Text>
          <Trans>You are about to kick {props.member.user?.username}</Trans>
        </Text>
        <Form2.TextField
          autofocus
          maxlength={MAX_REASON}
          counter
          name="reason"
          control={form.controls.reason}
          label={t`Reason`}
          placeholder={t`Staff will see this`}
        />
      </Column>
    </Dialog>
  );
}

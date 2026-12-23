import { Trans, useLingui } from "@lingui/solid/macro";
import { Show } from "solid-js";

import { useApi, useClientLifecycle } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { A, useNavigate, useParams } from "@revolt/routing";
import { Button, Text } from "@revolt/ui";

import { FlowTitle } from "./Flow";
import { Fields, Form } from "./Form";
import { emailFromHash } from "./welcomeLink";

/**
 * VOF: first visit to an account we set up for someone. They choose a password
 * and are logged straight in.
 */
export default function FlowWelcome() {
  const api = useApi();
  const { t } = useLingui();
  const modals = useModals();
  const navigate = useNavigate();
  const { token } = useParams();
  const { login } = useClientLifecycle();

  const knownEmail = emailFromHash(location.hash);

  /**
   * Save the password, then log in with it
   * @param data Form Data
   */
  async function start(data: FormData) {
    const email = knownEmail ?? (data.get("email") as string);
    const password = data.get("new-password") as string;

    try {
      await api.patch("/auth/account/reset_password", {
        password,
        token,
        remove_sessions: true,
      });
    } catch (err) {
      // The API client throws the reply as an object or as unparsed JSON
      const reply = typeof err === "string" ? err : JSON.stringify(err);
      if (reply?.includes('"InvalidToken"'))
        throw new Error(
          t`This link was already used or has expired. If you chose a password before, log in below. If not, ask for a new link.`,
        );
      throw err;
    }

    // The link is used up now, so if this fails they carry on from the login page
    try {
      await login({ email, password }, modals);
    } finally {
      navigate("/login/auth", { replace: true });
    }
  }

  return (
    <>
      <FlowTitle
        subtitle={
          <Trans>Your account is ready. Choose a password and you're in.</Trans>
        }
      >
        <Trans>Welcome to VOF</Trans>
      </FlowTitle>
      <Form onSubmit={start}>
        <Show when={knownEmail} fallback={<Fields fields={["email"]} />}>
          <Text>
            <Trans>
              You'll log in with <b>{knownEmail}</b>
            </Trans>
          </Text>
          {/* so password managers save the email with the password */}
          <input
            type="email"
            autocomplete="username"
            value={knownEmail}
            readOnly
            hidden
          />
        </Show>
        <Fields fields={["new-password"]} />
        <Button type="submit" size="md">
          <Trans>Let's go</Trans>
        </Button>
      </Form>
      <A href="/login/auth">
        <Button variant="text">
          <Trans>Already chose a password? Log in</Trans>
        </Button>
      </A>
    </>
  );
}

import { Trans, useLingui } from "@lingui/solid/macro";
import { Show, createSignal } from "solid-js";
import { styled } from "styled-system/jsx";

import { useApi, useClientLifecycle } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { useModals } from "@revolt/modal";
import { A, useNavigate, useParams } from "@revolt/routing";
import { Button, iconSize } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import MdArrowBack from "@material-design-icons/svg/filled/arrow_back.svg?component-solid";

import { AgreeBox } from "../AgreeBox";
import { EmailTypoPrompt } from "./EmailTypoPrompt";
import { FlowTitle } from "./Flow";
import { setFlowCheckEmail } from "./FlowCheck";
import { Fields, Form, passwordsMatch } from "./Form";
import { acceptedHeader } from "./accepted";
import { likelyEmail } from "./emailTypo";

const BackAction = styled("div", {
  base: {
    width: "100%",

    "& a, & button": {
      width: "100%",
    },

    "& button": {
      gap: "4px",
    },
  },
});

/**
 * Reassurance shown while typing an email address to sign up with
 */
function EmailPrivacyHint() {
  return (
    <>
      <Symbol size={20}>lock</Symbol>
      <div>
        <strong>
          <Trans>Your email stays private</Trans>
        </strong>
        <p>
          <Trans>
            We only use it to verify your account and help you get back in if
            you're ever locked out. We'll never sell it or send you spam.
          </Trans>
        </p>
        <a
          href="/legal/privacy.html"
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={-1} // redundant for kb nav -> another link in footer
        >
          <Trans>Privacy policy</Trans>
        </a>
      </div>
    </>
  );
}

/**
 * Start of the sign-up codes handed out for the private family server, the only
 * place the Terms let people aged 13 to 17 join
 */
const FAMILY_KID_PREFIX = "CLUBKID-";

/**
 * Flow for creating a new account
 */
export default function FlowCreate() {
  const api = useApi();
  const { t } = useLingui();
  const navigate = useNavigate();
  const { code } = useParams();
  const modals = useModals();
  const { login } = useClientLifecycle();
  const { config, isStoat } = useInstance();

  const [invite, setInvite] = createSignal(code ?? "");
  const isFamilyKid = () => invite().startsWith(FAMILY_KID_PREFIX);

  let emailArea: HTMLDivElement | undefined;
  const [typo, setTypo] = createSignal<{ typed: string; meant: string }>();
  // The address they said is right, so we don't ask about it again
  let keptEmail = "";

  /**
   * Ask about a likely typo in the email
   * @param email Email as typed
   * @returns Whether we're asking
   */
  function askAboutTypo(email: string) {
    const meant = email === keptEmail ? undefined : likelyEmail(email);
    if (!meant) setTypo(undefined);
    else if (typo()?.typed !== email) setTypo({ typed: email, meant });
    return !!meant;
  }

  /**
   * The email field (an mdui element, which keeps its own value)
   */
  const emailField = () =>
    emailArea!.querySelector<HTMLElement & { value: string }>(
      "mdui-text-field",
    )!;

  /**
   * Create an account
   * @param data Form Data
   */
  async function create(data: FormData) {
    if (!passwordsMatch(data)) {
      throw new Error(t`The two passwords don't match. Please check them.`);
    }

    if (!data.get("agree")) {
      throw new Error(
        isFamilyKid()
          ? t`Please tick the box to say your parent or guardian agreed.`
          : t`Please tick the box to say you're at least 18 and agree to the Terms.`,
      );
    }

    const email = data.get("email") as string;
    if (askAboutTypo(email)) {
      emailArea?.scrollIntoView({ block: "center", behavior: "smooth" });
      return false;
    }

    const password = data.get("new-password") as string;
    const captcha = data.get("captcha") as string;
    const invite = data.get("invite") as string;

    await api.post(
      "/auth/account/create",
      { email, password, captcha, ...(invite ? { invite } : {}) },
      { headers: acceptedHeader(isFamilyKid() ? "teen" : "adult") },
    );

    if (!config.features.email) {
      await login({ email, password }, modals);
      navigate("/login/auth", { replace: true });
    } else {
      setFlowCheckEmail(email);
      navigate("/login/check", { replace: true });
    }
  }

  return (
    <>
      <FlowTitle
        subtitle={<Trans>Set up your account and make yourself at home.</Trans>}
      >
        <Trans>Join VOF</Trans>
      </FlowTitle>
      <Form onSubmit={create} captcha={config.features.captcha.key}>
        <div
          ref={emailArea}
          onFocusOut={() => askAboutTypo(emailField().value)}
          onInput={() => setTypo(undefined)}
        >
          <Fields
            fields={[
              // Stoat's privacy policy doesn't cover third party instances
              isStoat
                ? { field: "email", hint: <EmailPrivacyHint /> }
                : "email",
            ]}
          />
        </div>
        <Show when={typo()} keyed>
          {({ typed, meant }) => (
            <EmailTypoPrompt
              typed={typed}
              meant={meant}
              onUse={() => {
                emailField().value = meant;
                setTypo(undefined);
              }}
              onKeep={() => {
                keptEmail = typed;
                setTypo(undefined);
              }}
            />
          )}
        </Show>
        <Fields fields={["new-password", "confirm-password"]} />
        <Show when={config.features.invite_only}>
          <div
            onInput={(event) =>
              setInvite((event.target as HTMLInputElement).value)
            }
          >
            <Fields fields={[{ field: "invite", value: code }]} />
          </div>
        </Show>
        <AgreeBox teen={isFamilyKid()} />
        <Button type="submit" size="md">
          <Trans>Create account</Trans>
        </Button>
        <BackAction>
          <A href="..">
            <Button variant="text">
              <MdArrowBack {...iconSize("1.2em")} /> <Trans>Back</Trans>
            </Button>
          </A>
        </BackAction>
      </Form>
      {import.meta.env.DEV && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            background: "white",
            color: "black",
            cursor: "pointer",
          }}
          onClick={() => {
            setFlowCheckEmail("insert@stoat.chat");
            navigate("/login/check", { replace: true });
          }}
        >
          Mock Submission
        </div>
      )}
    </>
  );
}

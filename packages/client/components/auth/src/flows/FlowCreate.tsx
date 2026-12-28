import { Trans, useLingui } from "@lingui/solid/macro";
import { Show, createSignal } from "solid-js";
import { styled } from "styled-system/jsx";

import { useApi, useClientLifecycle } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { LegalLink, useModals } from "@revolt/modal";
import { A, useNavigate, useParams } from "@revolt/routing";
import { Button, Checkbox, iconSize } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import MdArrowBack from "@material-design-icons/svg/filled/arrow_back.svg?component-solid";

import { FlowTitle } from "./Flow";
import { setFlowCheckEmail } from "./FlowCheck";
import { Fields, Form, passwordsMatch } from "./Form";
import { acceptedHeader } from "./accepted";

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

const Agreement = styled("div", {
  base: {
    width: "100%",
    fontSize: "0.95rem",
    lineHeight: 1.45,

    // the label wraps on phones, so the box can't have a fixed height
    "& mdui-checkbox": {
      height: "auto",
      alignItems: "center",
    },

    "& a": {
      color: "var(--md-sys-color-primary)",
      textDecoration: "underline",
      fontWeight: 650,
    },
  },
});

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
        <Fields
          fields={[
            // Stoat's privacy policy doesn't cover third party instances
            isStoat ? { field: "email", hint: <EmailPrivacyHint /> } : "email",
            "new-password",
            "confirm-password",
          ]}
        />
        <Show when={config.features.invite_only}>
          <div
            onInput={(event) =>
              setInvite((event.target as HTMLInputElement).value)
            }
          >
            <Fields fields={[{ field: "invite", value: code }]} />
          </div>
        </Show>
        <Agreement>
          {/* two separate boxes, so a tick never carries over to the other */}
          <Show
            when={isFamilyKid()}
            fallback={
              <Checkbox name="agree">
                <span>
                  <Trans>
                    I'm at least 18 and I agree to the{" "}
                    <LegalLink href="/legal/terms.html">Terms</LegalLink> and{" "}
                    <LegalLink href="/legal/privacy.html">
                      Privacy Policy
                    </LegalLink>
                    .
                  </Trans>
                </span>
              </Checkbox>
            }
          >
            <Checkbox name="agree">
              <span>
                <Trans>
                  I'm 13 to 17, my parent or guardian said I can join, and we
                  agree to the{" "}
                  <LegalLink href="/legal/terms.html">Terms</LegalLink> and{" "}
                  <LegalLink href="/legal/privacy.html">
                    Privacy Policy
                  </LegalLink>
                  .
                </Trans>
              </span>
            </Checkbox>
          </Show>
        </Agreement>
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

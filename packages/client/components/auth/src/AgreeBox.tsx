import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { LegalLink } from "@revolt/modal";
import { Checkbox } from "@revolt/ui";

interface Props {
  /**
   * Whether this is one of the children on the family server, the only place
   * the Terms let people aged 13 to 17 join
   */
  teen: boolean;
  onChange?: (checked: boolean) => void;
}

/**
 * VOF: the box people tick to say how old they are and accept the Terms
 */
export function AgreeBox(props: Props) {
  const onChange = (event: { currentTarget: { checked: boolean } }) =>
    props.onChange?.(event.currentTarget.checked);

  return (
    <Agreement>
      {/* two separate boxes, so a tick never carries over to the other */}
      <Show
        when={props.teen}
        fallback={
          <Checkbox name="agree" onChange={onChange}>
            <span>
              <Trans>
                I'm at least 18 and I agree to the{" "}
                <LegalLink href="/legal/terms.html">Terms</LegalLink> and{" "}
                <LegalLink href="/legal/privacy.html">Privacy Policy</LegalLink>
                .
              </Trans>
            </span>
          </Checkbox>
        }
      >
        <Checkbox name="agree" onChange={onChange}>
          <span>
            <Trans>
              I'm 13 to 17, my parent or guardian said I can join, and we agree
              to the <LegalLink href="/legal/terms.html">Terms</LegalLink> and{" "}
              <LegalLink href="/legal/privacy.html">Privacy Policy</LegalLink>.
            </Trans>
          </span>
        </Checkbox>
      </Show>
    </Agreement>
  );
}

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

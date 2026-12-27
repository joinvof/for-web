import { JSX, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useSmartParams } from "@revolt/routing";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { usePrimarySidebar } from "../channels/text/channelTabsLayout";

/**
 * Wrapper for header icons which adds the VOF "Rooms" button in front.
 * On desktop it opens and closes the full list and stays lit while the list
 * is open; on phones it is a larger icon that slides the menu in.
 */
export function HeaderIcon(props: { children: JSX.Element }) {
  const state = useState();
  const params = useSmartParams();
  const primarySidebar = usePrimarySidebar();
  const { t } = useLingui();

  const phone = () => !!state.appDrawer();
  const open = () => !phone() && primarySidebar.open();
  const inServer = () => !!params().serverId;

  const label = () => {
    if (inServer()) return open() ? t`Hide all rooms` : t`Show all rooms`;
    return open() ? t`Hide conversations` : t`Show conversations`;
  };

  return (
    <>
      <RoomsButton
        type="button"
        // phones have a Rooms button in the bottom bar to point at
        data-tour={phone() ? undefined : "rooms"}
        phone={phone()}
        open={open()}
        aria-label={label()}
        aria-expanded={open()}
        onClick={() => {
          const drawer = state.appDrawer();
          if (drawer) drawer.setShown(false);
          else primarySidebar.toggle();
        }}
        use:floating={{
          tooltip: {
            placement: "bottom",
            content: label(),
          },
        }}
      >
        <Symbol size={phone() ? 30 : 22}>menu</Symbol>
        <Show when={!phone() && inServer()}>
          <span>{t`Rooms`}</span>
        </Show>
      </RoomsButton>
      <Show when={!phone()}>{props.children}</Show>
    </>
  );
}

const RoomsButton = styled("button", {
  base: {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    cursor: "pointer",
    fontWeight: 700,
    // gold in the dark theme, navy in the light one
    color: "var(--md-sys-color-primary)",
    background: "transparent",
    _focusVisible: {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "-4px",
    },
  },
  variants: {
    phone: {
      true: {
        width: "44px",
        height: "44px",
        border: "none",
      },
      false: {
        height: "34px",
        paddingInline: "10px",
        fontSize: "14px",
        border: "2px solid #E3B93C",
        borderRadius: "var(--borderRadius-full)",
        transition: "background 0.15s ease",
        _hover: { background: "#E3B93C33" },
      },
    },
    open: {
      true: {
        color: "#0E214D",
        background: "#E3B93C",
        _hover: { background: "#F0CB5A" },
      },
    },
  },
});

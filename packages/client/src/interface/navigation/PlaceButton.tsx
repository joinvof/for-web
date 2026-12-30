import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { Ripple, Symbol } from "@revolt/ui";

interface Props {
  /**
   * Material symbol name
   */
  icon: string;

  /**
   * Word under the icon
   */
  label: string;

  /**
   * How much is waiting there, shown as a red number
   */
  count?: number;

  /**
   * Shown in red instead of the number
   */
  mark?: string;

  /**
   * Whether the member is in this place
   */
  selected?: boolean;

  /**
   * Where it leads; without this it's a plain button
   */
  href?: string;

  /**
   * Called when tapped, before following the link
   */
  onClick?: () => void;

  /**
   * Name the welcome tour uses to point at this button
   */
  tour?: string;
}

/**
 * VOF: icon with a word under it and a red number when something is waiting
 */
export function PlaceButton(props: Props) {
  const { t } = useLingui();

  const count = () => props.count ?? 0;
  const shownCount = () => (count() > 99 ? "99+" : `${count()}`);

  return (
    <Base
      href={props.href}
      role={props.href ? undefined : "button"}
      tabindex="0"
      draggable="false"
      data-tour={props.tour}
      aria-label={
        count() ? t`${props.label}, ${shownCount()} waiting` : props.label
      }
      aria-current={props.selected ? "page" : undefined}
      selected={!!props.selected}
      onClick={() => props.onClick?.()}
      onKeyDown={(e) => {
        if (!props.href && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          props.onClick?.();
        }
      }}
    >
      <Pill data-pill>
        <Ripple />
        <Symbol size={24} fill={props.selected}>
          {props.icon}
        </Symbol>
      </Pill>
      <Show when={count()}>
        <Count aria-hidden="true">{props.mark ?? shownCount()}</Count>
      </Show>
      <Label>{props.label}</Label>
    </Base>
  );
}

const Base = styled("a", {
  base: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    width: "100%",
    height: "56px",
    cursor: "pointer",
    userSelect: "none",
    textDecoration: "none",
    color: "var(--md-sys-color-on-surface)",
    fill: "currentColor",
    _focusVisible: {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "-2px",
      borderRadius: "var(--borderRadius-md)",
    },
  },
  variants: {
    selected: {
      true: {
        "& [data-pill]": {
          color: "var(--md-sys-color-on-primary)",
          background: "var(--md-sys-color-primary)",
        },
      },
      false: {},
    },
  },
});

const Pill = styled("span", {
  base: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    width: "48px",
    height: "32px",
    overflow: "hidden",
    borderRadius: "var(--borderRadius-full)",
    transition: "background 0.15s ease",
  },
});

const Label = styled("span", {
  base: {
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: "14px",
    letterSpacing: "-0.2px",
    whiteSpace: "nowrap",
  },
});

const Count = styled("span", {
  base: {
    position: "absolute",
    top: "2px",
    left: "calc(50% + 6px)",
    minWidth: "18px",
    height: "18px",
    paddingInline: "5px",
    borderRadius: "9px",
    fontSize: "11px",
    fontWeight: 700,
    lineHeight: "18px",
    textAlign: "center",
    pointerEvents: "none",
    // the theme's error colour is pink in the dark theme
    color: "#fff",
    background: "#D32F3F",
  },
});

import { JSX, Match, Switch } from "solid-js";

import { css } from "styled-system/css";

import { themedRoleColour } from "./readableColour";

/**
 * Coloured text
 */
export function ColouredText(props: {
  colour?: string;
  children?: string | JSX.Element;
}) {
  const colour = () => themedRoleColour(props.colour);

  return (
    <Switch
      fallback={<span style={{ color: colour() }} children={props.children} />}
    >
      <Match when={props.colour?.includes("gradient")}>
        <span
          style={{
            background: props.colour!,
          }}
          class={css({
            backgroundClip: "text !important",
            WebkitTextFillColor: "transparent",
            textDecoration: "none",
          })}
          children={props.children}
        />
      </Match>
    </Switch>
  );
}

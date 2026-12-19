import { Show } from "solid-js";

import { Channel } from "stoat.js";

/**
 * VOF: servers whose channels get a faint, repeating brand stamp over the
 * message area, so any screenshot shared elsewhere credits where it came from.
 */
const WATERMARKED_SERVERS: Record<string, string> = {
  // MarkZ
  "01MA15BH5YSRENYH3VDMBNZ1YG": "Shared from VOF · MarkZ · chat.joinvof.com",
};

const TILE_WIDTH = 400;
const TILE_HEIGHT = 220;

function tileMask(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${TILE_WIDTH}' height='${TILE_HEIGHT}'>` +
    `<text x='${TILE_WIDTH / 2}' y='${TILE_HEIGHT / 2 + 5}' text-anchor='middle' ` +
    `font-family='Inter, Arial, sans-serif' font-size='14' font-weight='700' fill='black' ` +
    `transform='rotate(-28 ${TILE_WIDTH / 2} ${TILE_HEIGHT / 2})'>${escaped}</text></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

/**
 * Overlay that sits on top of the channel content without catching clicks.
 * The text colour follows the theme, so it works in dark and light mode.
 */
export function ChannelWatermark(props: { channel: Channel }) {
  const text = () =>
    props.channel.serverId
      ? WATERMARKED_SERVERS[props.channel.serverId]
      : undefined;

  return (
    <Show when={text()}>
      {(label) => {
        const mask = tileMask(label());
        return (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              "z-index": 10,
              "pointer-events": "none",
              "user-select": "none",
              opacity: 0.07,
              background: "var(--md-sys-color-on-surface)",
              "mask-image": mask,
              "-webkit-mask-image": mask,
              "mask-repeat": "repeat",
              "-webkit-mask-repeat": "repeat",
            }}
          />
        );
      }}
    </Show>
  );
}

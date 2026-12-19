import type { Channel, Server } from "stoat.js";

import { setAllOpen } from "./channels/text/allFeed";

/**
 * VOF: channel names that make a good first stop in a server, best first
 */
const LANDING_NAMES = [
  /community\s+lounge/i,
  /\blounge\b/i,
  /welcome/i,
  /general/i,
];

/**
 * VOF: the channel members land in on their first visit to a server:
 * a lounge, then a welcome channel, then general, then the first channel
 */
export function landingChannel(server: Server): Channel | undefined {
  const text = server.orderedChannels
    .flatMap((category) => category.channels)
    .filter((channel) => channel.type === "TextChannel");

  for (const pattern of LANDING_NAMES) {
    const match = text.find((channel) => pattern.test(channel.name ?? ""));
    if (match) return match;
  }

  return server.defaultChannel ?? text[0];
}

/**
 * VOF: path of a server's landing channel (opened as the channel itself,
 * not the All tab)
 */
export function landingPath(server: Server) {
  const channel = landingChannel(server);
  if (!channel) return `/server/${server.id}`;

  setAllOpen(false);
  return `/server/${server.id}/channel/${channel.id}`;
}

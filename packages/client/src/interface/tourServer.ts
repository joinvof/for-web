import type { Server } from "stoat.js";

/**
 * VOF: the MarkZ server, home of the standard welcome tour
 */
const MARKZ_SERVER_ID = "01MA15BH5YSRENYH3VDMBNZ1YG";

/**
 * VOF: name of the ZuvoMed server, as its setup script creates it
 */
const ZUVOMED_NAME = "ZuvoMed Community";

/**
 * VOF: the ZuvoMed server, for members who should get its version of the
 * welcome tour. Anyone who is also in the MarkZ server gets the standard one.
 */
export function zuvomedTourServer<T extends Pick<Server, "id" | "name">>(
  servers: T[],
): T | undefined {
  if (servers.some((server) => server.id === MARKZ_SERVER_ID)) return;
  return servers.find((server) => server.name === ZUVOMED_NAME);
}

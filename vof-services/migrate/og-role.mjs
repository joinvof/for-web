// Make (or update) the "Telegram OG" role in the MarkZ server: gold, with the badge icon.
// Runs inside the vof-migrate container, as the VOF Verify bot (needs Manage Roles):
//   curl -fsSL <raw url of this file> | docker compose exec -T vof-migrate node --input-type=module -
import { VofClient } from '/app/poster/vof.mjs';

const S = process.env.VOF_SERVER_ID || '01MA15BH5YSRENYH3VDMBNZ1YG';
const NAME = process.env.OG_ROLE_NAME || 'Telegram OG';
const COLOUR = process.env.OG_ROLE_COLOUR || '#C9A227';
const ICON = process.env.OG_ICON_URL || 'https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/migrate/og-badge-256.png';

const vof = new VofClient({ name: 'og-role', serverId: S });
const res = await fetch(ICON);
if (!res.ok) throw new Error(`Couldn't download the icon (${res.status})`);
const data = Buffer.from(await res.arrayBuffer());
const iconId = await vof.upload({ data, name: 'telegram-og.png', type: 'image/png' }, 'icons');

const server = await vof.request('GET', `/servers/${S}`);
let id = Object.entries(server.roles ?? {}).find(([, r]) => r?.name?.toLowerCase() === NAME.toLowerCase())?.[0];
if (id) console.log(`Found role ${NAME} (${id})`);
else {
  id = (await vof.request('POST', `/servers/${S}/roles`, { name: NAME })).id;
  console.log(`Made role ${NAME} (${id})`);
}
await vof.request('PATCH', `/servers/${S}/roles/${id}`, { colour: COLOUR, hoist: false, icon: iconId });
console.log(`Done: ${NAME} is gold (${COLOUR}) with the badge icon. The move bot will use it.`);

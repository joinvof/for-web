import { useSmartParams } from "@revolt/routing";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";

/**
 * Layout key for the full channel list while inside a server
 */
const SERVER_CHANNEL_LIST = "VOF_SERVER_CHANNEL_LIST";

/**
 * VOF: inside a server the channel tabs replace the channel list (like
 * Telegram topics), so on desktop the list starts closed and the header's
 * Rooms button opens it. The tabs hide while the list is open, so rooms are never
 * listed twice. Elsewhere, and on phones, nothing changes.
 */
export function usePrimarySidebar() {
  const state = useState();
  const params = useSmartParams();

  const inServer = () => !!params().serverId && !state.appDrawer();

  const open = () =>
    inServer()
      ? state.layout.getSectionState(SERVER_CHANNEL_LIST, false)
      : state.layout.getSectionState(LAYOUT_SECTIONS.PRIMARY_SIDEBAR, true);

  /** Whether the full channel list is standing in for the tabs */
  const replacesTabs = () => inServer() && open();

  const toggle = () =>
    inServer()
      ? state.layout.toggleSectionState(SERVER_CHANNEL_LIST, false)
      : state.layout.toggleSectionState(LAYOUT_SECTIONS.PRIMARY_SIDEBAR, true);

  return { open, replacesTabs, toggle };
}

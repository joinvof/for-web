import type { JSX } from "solid-js";

import { useModals } from ".";
import type { LegalPath } from "./types";

/**
 * VOF: link to the Terms, Privacy or Help page that opens it on top of the
 * current page, so nobody loses their place or what they typed
 */
export function LegalLink(props: { href: LegalPath; children: JSX.Element }) {
  const { openModal } = useModals();

  return (
    <a
      href={props.href}
      target="_blank"
      onClick={(event) => {
        // still allow opening a real tab on purpose
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        openModal({ type: "legal", href: props.href });
      }}
    >
      {props.children}
    </a>
  );
}

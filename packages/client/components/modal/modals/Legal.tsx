import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { canGetHelp, openGetHelp } from "@revolt/common/lib/help";
import { Button, Dialog, DialogProps, IconButton } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Modals } from "../types";

/**
 * VOF: Terms, Privacy and Help shown on top of the current page.
 *
 * The pages are plain HTML files, so they're shown in a frame. Links between
 * them stay in the frame; every other link opens in a new tab.
 */
export function LegalModal(props: DialogProps & Modals & { type: "legal" }) {
  const { t } = useLingui();
  const [title, setTitle] = createSignal("");
  const [loaded, setLoaded] = createSignal(false);
  // pages to go back to, as the frame's own history is kept empty
  const [previous, setPrevious] = createSignal<string[]>([]);
  let frame: HTMLIFrameElement | undefined;
  let panel: HTMLDivElement | undefined;

  /**
   * Show another page in the frame, without adding to the browser's history
   */
  function show(href: string) {
    frame!.contentWindow!.location.replace(href);
  }

  function back() {
    const href = previous().at(-1);
    if (!href) return;
    setPrevious((pages) => pages.slice(0, -1));
    show(href);
  }

  function onLoad() {
    const page = frame?.contentDocument;
    if (!page) return;

    setTitle(page.title.split(" · ")[0]);

    // the bar above the frame takes the place of the page's own navigation
    const style = page.createElement("style");
    style.textContent = "body > header, body > footer { display: none }";
    page.head.append(style);

    page.addEventListener("click", (event) => {
      const link = (event.target as Element).closest?.("a");
      if (!link || link.protocol === "mailto:") return;

      // VOF: the Help pages point here for anything they don't answer
      if (
        link.origin === location.origin &&
        link.pathname === "/get-help" &&
        canGetHelp()
      ) {
        event.preventDefault();
        // going back closes this; opening sooner would close that window too
        window.addEventListener("popstate", openGetHelp, { once: true });
        history.back();
        return;
      }

      if (
        link.origin !== location.origin ||
        !link.pathname.startsWith("/legal/")
      ) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        return;
      }

      event.preventDefault();
      const current = page.location.href;
      setPrevious((pages) => [...pages, current]);
      show(link.href);
    });

    // key presses inside the frame don't reach the app
    page.addEventListener("keydown", (event) => {
      if (event.key === "Escape") props.onClose();
    });

    setLoaded(true);
  }

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel?.focus();

    // The phone's back button should close this, not leave the page under it
    let onStack = true;
    history.pushState(history.state, "");
    const onPopState = () => {
      onStack = false;
      props.onClose();
    };
    window.addEventListener("popstate", onPopState);

    onCleanup(() => {
      window.removeEventListener("popstate", onPopState);
      if (onStack) history.back();
      opener?.focus();
    });
  });

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Dialog.Scrim
        show={props.show}
        padding={false}
        overflow={false}
        onClick={props.onClose}
        style={{
          "--background": "rgba(from var(--md-sys-color-scrim) r g b / 0.6)",
          // above the welcome tour, which links here
          "z-index": 1002,
        }}
      >
        <Presence>
          <Show when={props.show}>
            <Motion.div
              class={css({
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                width: "100%",
                height: "100%",
              })}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.25, easing: [0.05, 0.7, 0.1, 1.0] }}
            >
              <Panel
                ref={panel}
                role="dialog"
                aria-modal="true"
                aria-label={title()}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
              >
                <Bar>
                  <Show when={previous().length}>
                    <IconButton onPress={back} aria-label={t`Back`}>
                      <Symbol>arrow_back</Symbol>
                    </IconButton>
                  </Show>
                  <Title>{title()}</Title>
                  <Button size="sm" onPress={props.onClose}>
                    <Symbol size={18} marginInlineEnd="6px">
                      close
                    </Symbol>
                    <Trans>Close</Trans>
                  </Button>
                </Bar>
                <Frame
                  ref={frame}
                  src={props.href}
                  title={title()}
                  onLoad={onLoad}
                  style={{ opacity: loaded() ? 1 : 0 }}
                />
              </Panel>
            </Motion.div>
          </Show>
        </Presence>
      </Dialog.Scrim>
    </Portal>
  );
}

const Panel = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    width: "min(760px, calc(100vw - 48px))",
    height: "min(88vh, 900px)",
    borderRadius: "20px",
    overflow: "hidden",
    outline: "none",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 20px 60px rgba(0,0,0,.5)",
    // on phones, leave a strip of the page showing so it's clearly on top of it
    _phone: {
      width: "calc(100vw - 20px)",
      height:
        "calc(100dvh - var(--inset-top, 0px) - var(--inset-bottom, 0px) - 48px)",
    },
  },
});

const Bar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minHeight: "56px",
    padding: "8px 12px 8px 18px",
    flexShrink: 0,
  },
});

const Title = styled("div", {
  base: {
    flex: 1,
    minWidth: 0,
    fontWeight: 650,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const Frame = styled("iframe", {
  base: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    border: "none",
    // the pages are always light
    background: "#f7f8fc",
    transition: "opacity 120ms ease",
  },
});

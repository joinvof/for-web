import {
  For,
  JSX,
  Match,
  Show,
  Switch,
  createResource,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  ReaderBlock,
  ReaderSegment,
  fetchArticle,
  otherSourcesUrl,
} from "@revolt/common/lib/reader";
import { Button, Dialog, DialogProps, IconButton } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * VOF instant read: a clean, in-app view of a news article with a clear
 * source credit and a button to the original page.
 */
export function ReaderModal(props: DialogProps & Modals & { type: "reader" }) {
  const client = useClient();
  const { openModal } = useModals();
  const { t } = useLingui();
  const [copied, setCopied] = createSignal(false);

  const href = () => props.url.toString();
  const host = () => props.url.hostname.replace(/^www\./, "");

  const [article] = createResource(href, (url) =>
    fetchArticle(url, client().authenticationHeader),
  );

  const loaded = () => {
    const a = article();
    return a && a.ok ? a : undefined;
  };
  const failed = () => {
    const a = article();
    return a && !a.ok ? a : undefined;
  };

  // the link text, unless it's just the address itself
  const linkText = () => {
    const d = props.display?.replace(/…$/, "").trim();
    if (!d || d.length < 8 || /^https?:\/\//.test(d)) return undefined;
    return d;
  };
  const title = () =>
    loaded()?.title ||
    failed()?.title ||
    props.preview?.title ||
    linkText() ||
    host();
  const siteName = () =>
    loaded()?.siteName || failed()?.siteName || props.preview?.siteName;
  const proxied = (src?: string) =>
    src ? (client().proxyFile(src) ?? src) : undefined;

  const published = () => {
    const raw = loaded()?.published;
    if (!raw) return undefined;
    const date = new Date(raw);
    if (isNaN(date.getTime())) return undefined;
    return date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  function openOriginal() {
    window.open(href(), "_blank", "noopener,noreferrer");
  }

  function openOtherSources() {
    window.open(otherSourcesUrl(title()), "_blank", "noopener,noreferrer");
  }

  function copyLink() {
    navigator.clipboard?.writeText(href()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  function openInnerLink(event: MouseEvent, link: string) {
    event.preventDefault();
    try {
      openModal({
        type: "link_warning",
        url: new URL(link),
        display: (event.currentTarget as HTMLElement).innerText,
      });
    } catch {
      /* ignore bad links */
    }
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  /** Inline text with bold, italic and links */
  const Inline = (p: { segs: ReaderSegment[] }) => (
    <For each={p.segs}>
      {(seg) => {
        let node: JSX.Element = seg.x;
        if (seg.b) node = <strong>{node}</strong>;
        if (seg.i) node = <em>{node}</em>;
        if (seg.h) {
          const link = seg.h;
          node = (
            <a
              href={link}
              rel="noopener noreferrer"
              target="_blank"
              onClick={(e) => openInnerLink(e, link)}
            >
              {node}
            </a>
          );
        }
        return node;
      }}
    </For>
  );

  const Block = (p: { block: ReaderBlock }) => (
    <Switch>
      <Match when={p.block.t === "p" && p.block}>
        {(b) => (
          <p>
            <Inline segs={(b() as { c: ReaderSegment[] }).c} />
          </p>
        )}
      </Match>
      <Match when={p.block.t === "quote" && p.block}>
        {(b) => (
          <blockquote>
            <Inline segs={(b() as { c: ReaderSegment[] }).c} />
          </blockquote>
        )}
      </Match>
      <Match when={p.block.t === "h" && p.block}>
        {(b) => {
          const h = b() as { l: 2 | 3 | 4; c: ReaderSegment[] };
          return (
            <Switch>
              <Match when={h.l === 2}>
                <h2>
                  <Inline segs={h.c} />
                </h2>
              </Match>
              <Match when={h.l !== 2}>
                <h3>
                  <Inline segs={h.c} />
                </h3>
              </Match>
            </Switch>
          );
        }}
      </Match>
      <Match when={(p.block.t === "ul" || p.block.t === "ol") && p.block}>
        {(b) => {
          const list = b() as { t: "ul" | "ol"; items: ReaderSegment[][] };
          const items = (
            <For each={list.items}>
              {(item) => (
                <li>
                  <Inline segs={item} />
                </li>
              )}
            </For>
          );
          return list.t === "ol" ? <ol>{items}</ol> : <ul>{items}</ul>;
        }}
      </Match>
      <Match when={p.block.t === "img" && p.block}>
        {(b) => {
          const img = b() as { src: string; alt?: string; cap?: string };
          return (
            <figure>
              <img
                src={proxied(img.src)}
                alt={img.alt ?? ""}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={(e) =>
                  ((
                    e.currentTarget.parentElement as HTMLElement
                  ).style.display = "none")
                }
              />
              <Show when={img.cap}>
                <figcaption>{img.cap}</figcaption>
              </Show>
            </figure>
          );
        }}
      </Match>
      <Match when={p.block.t === "pre" && p.block}>
        {(b) => <pre>{(b() as { x: string }).x}</pre>}
      </Match>
    </Switch>
  );

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Dialog.Scrim
        show={props.show}
        padding={false}
        overflow={false}
        onClick={props.onClose}
        style={{
          "--background": "rgba(from var(--md-sys-color-scrim) r g b / 0.6)",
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
                role="dialog"
                aria-label={t`Instant read`}
                onClick={(e) => e.stopPropagation()}
              >
                <Bar>
                  <Show when={props.preview?.icon}>
                    <Favicon
                      src={props.preview!.icon}
                      onError={(e) => (e.currentTarget.style.display = "none")}
                    />
                  </Show>
                  <Source title={href()}>
                    {host()}
                    <Show when={siteName()}>
                      <span class={css({ _phone: { display: "none" } })}>
                        {" · "}
                        {siteName()}
                      </span>
                    </Show>
                  </Source>
                  <Button size="sm" onPress={openOriginal}>
                    <Symbol size={18} marginInlineEnd="6px">
                      open_in_new
                    </Symbol>
                    <span class={css({ _phone: { display: "none" } })}>
                      <Trans>Open original</Trans>
                    </span>
                    <span
                      class={css({
                        display: "none",
                        _phone: { display: "inline" },
                      })}
                    >
                      <Trans>Open</Trans>
                    </span>
                  </Button>
                  <IconButton onPress={copyLink} aria-label={t`Copy link`}>
                    <Symbol>{copied() ? "check" : "content_copy"}</Symbol>
                  </IconButton>
                  <IconButton onPress={props.onClose} aria-label={t`Close`}>
                    <Symbol>close</Symbol>
                  </IconButton>
                </Bar>

                <Body
                  lang={loaded()?.lang}
                  dir={loaded()?.dir}
                  class="vof-reader"
                >
                  <h1>{title()}</h1>

                  <Switch>
                    {/* Loading: show what the link card already knows */}
                    <Match when={article.loading}>
                      <Meta>
                        <Trans>Loading article…</Trans>
                      </Meta>
                      <Show when={props.preview?.image}>
                        <figure>
                          <img src={props.preview!.image} alt="" />
                        </figure>
                      </Show>
                      <Show when={props.preview?.description}>
                        <p>{props.preview!.description}</p>
                      </Show>
                      <Skeleton />
                      <Skeleton />
                      <Skeleton short />
                    </Match>

                    <Match when={loaded()}>
                      {(a) => (
                        <>
                          <Meta>
                            {[
                              a().byline,
                              published(),
                              t`${a().minutes} min read`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </Meta>
                          <Show when={a().partial}>
                            <Notice>
                              <span>
                                <Trans>
                                  This looks like a preview only. The site may
                                  need a subscription for the full story.
                                </Trans>
                              </span>
                              <NoticeActions>
                                <Button size="sm" onPress={openOriginal}>
                                  <Trans>Open original</Trans>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="tonal"
                                  onPress={openOtherSources}
                                >
                                  <Trans>Same story, other sources</Trans>
                                </Button>
                              </NoticeActions>
                            </Notice>
                          </Show>
                          <Show when={a().image}>
                            <figure>
                              <img
                                src={proxied(a().image)}
                                alt=""
                                referrerPolicy="no-referrer"
                                onError={(e) =>
                                  ((
                                    e.currentTarget.parentElement as HTMLElement
                                  ).style.display = "none")
                                }
                              />
                            </figure>
                          </Show>
                          <For each={a().blocks}>
                            {(block) => <Block block={block} />}
                          </For>
                          <Show when={a().truncated}>
                            <Notice>
                              <Trans>
                                This article is long, so only the first part is
                                shown here.
                              </Trans>
                            </Notice>
                          </Show>
                        </>
                      )}
                    </Match>

                    {/* Blocked, paywalled or not an article */}
                    <Match when={failed()}>
                      {(f) => (
                        <>
                          <Show when={props.preview?.image}>
                            <figure>
                              <img src={props.preview!.image} alt="" />
                            </figure>
                          </Show>
                          <Show
                            when={props.preview?.description || f().excerpt}
                          >
                            <p>{props.preview?.description || f().excerpt}</p>
                          </Show>
                          <Notice>
                            <span>
                              {f().message ||
                                t`This site doesn't allow instant read.`}
                            </span>
                            <NoticeActions>
                              <Button size="sm" onPress={openOriginal}>
                                <Symbol size={18} marginInlineEnd="6px">
                                  open_in_new
                                </Symbol>
                                <Trans>Open original on {host()}</Trans>
                              </Button>
                              <Show when={title() !== host()}>
                                <Button
                                  size="sm"
                                  variant="tonal"
                                  onPress={openOtherSources}
                                >
                                  <Symbol size={18} marginInlineEnd="6px">
                                    search
                                  </Symbol>
                                  <Trans>Same story, other sources</Trans>
                                </Button>
                              </Show>
                            </NoticeActions>
                          </Notice>
                        </>
                      )}
                    </Match>
                  </Switch>
                </Body>

                <Foot>
                  <span>
                    <Trans>
                      Instant read by VOF. Article © {siteName() || host()}. Not
                      stored.
                    </Trans>
                  </span>
                  <a
                    href={href()}
                    target="_blank"
                    rel="noopener noreferrer"
                    class={css({ _phone: { display: "none" } })}
                  >
                    <Trans>Read the full page on {host()}</Trans> ↗
                  </a>
                </Foot>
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
    height: "min(92vh, 1000px)",
    borderRadius: "20px",
    overflow: "hidden",
    userSelect: "text",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 20px 60px rgba(0,0,0,.5)",
    // a fixed height (not 100%) so the article area scrolls instead of growing
    _phone: {
      width: "100vw",
      height: "calc(100dvh - var(--inset-top, 0px) - var(--inset-bottom, 0px))",
      borderRadius: 0,
    },
  },
});

const Bar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "10px 12px 10px 18px",
    borderBottom: "1px solid var(--md-sys-color-outline-variant)",
    flexShrink: 0,
  },
});

const Favicon = styled("img", {
  base: { width: "18px", height: "18px", borderRadius: "3px", flexShrink: 0 },
});

const Source = styled("div", {
  base: {
    flex: 1,
    minWidth: 0,
    fontSize: "14px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Body = styled("div", {
  base: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    touchAction: "pan-y",
    padding: "24px 40px 40px",
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontSize: "17px",
    lineHeight: 1.65,
    _phone: { padding: "16px 20px 32px", fontSize: "16px" },

    "& h1": {
      maxWidth: "none",
      fontSize: "28px",
      lineHeight: 1.25,
      margin: "0 0 8px",
      fontWeight: 700,
      _phone: { fontSize: "23px" },
    },
    "& h2": { fontSize: "21px", margin: "28px 0 10px", fontWeight: 700 },
    "& h3": { fontSize: "18px", margin: "22px 0 8px", fontWeight: 700 },
    "& p": { margin: "0 0 14px" },
    "& ul, & ol": { margin: "0 0 14px", paddingInlineStart: "24px" },
    "& li": { marginBottom: "6px" },
    "& blockquote": {
      margin: "0 0 14px",
      padding: "4px 0 4px 16px",
      borderInlineStart: "3px solid var(--md-sys-color-primary)",
      fontStyle: "italic",
      color: "var(--md-sys-color-on-surface-variant)",
    },
    "& figure": { margin: "8px 0 18px" },
    "& figure img": {
      display: "block",
      width: "100%",
      maxHeight: "520px",
      objectFit: "contain",
      borderRadius: "10px",
      background: "var(--md-sys-color-surface-container)",
    },
    "& figcaption": {
      fontFamily: "var(--fonts-primary, sans-serif)",
      fontSize: "12px",
      marginTop: "6px",
      color: "var(--md-sys-color-on-surface-variant)",
    },
    "& pre": {
      whiteSpace: "pre-wrap",
      fontSize: "14px",
      padding: "12px",
      borderRadius: "8px",
      background: "var(--md-sys-color-surface-container)",
    },
    "& a": {
      color: "var(--md-sys-color-primary)",
      textDecoration: "underline",
      textUnderlineOffset: "2px",
    },
  },
});

const Meta = styled("div", {
  base: {
    fontFamily: "var(--fonts-primary, sans-serif)",
    fontSize: "13px",
    marginBottom: "18px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Notice = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    margin: "8px 0 20px",
    padding: "14px 16px",
    borderRadius: "12px",
    fontFamily: "var(--fonts-primary, sans-serif)",
    fontSize: "14px",
    lineHeight: 1.45,
    color: "var(--md-sys-color-on-secondary-container)",
    background: "var(--md-sys-color-secondary-container)",
  },
});

const NoticeActions = styled("div", {
  base: { display: "flex", flexWrap: "wrap", gap: "8px" },
});

const Skeleton = styled("div", {
  base: {
    height: "14px",
    margin: "12px 0",
    borderRadius: "7px",
    background: "var(--md-sys-color-surface-container-highest)",
  },
  variants: {
    short: { true: { width: "60%" } },
  },
});

const Foot = styled("div", {
  base: {
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    padding: "10px 18px",
    paddingBottom: "max(10px, var(--inset-bottom, 0px))",
    fontSize: "12px",
    flexShrink: 0,
    borderTop: "1px solid var(--md-sys-color-outline-variant)",
    color: "var(--md-sys-color-on-surface-variant)",
    "& a": { color: "var(--md-sys-color-primary)", whiteSpace: "nowrap" },
  },
});

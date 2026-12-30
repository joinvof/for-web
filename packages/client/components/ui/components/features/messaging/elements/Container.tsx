import { JSX, Match, Show, Switch } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useMessage } from "@revolt/app";
import { useDevice } from "@revolt/common";
import { Ripple, typography } from "@revolt/ui/components/design";
import { Column, Row } from "@revolt/ui/components/layout";
import {
  NonBreakingText,
  OverflowingText,
  Symbol,
  Time,
} from "@revolt/ui/components/utils";

import { MessageToolbar } from "./MessageToolbar";

interface CommonProps {
  /**
   * Whether this is the tail of another message
   */
  tail?: boolean;

  /**
   * Whether to move the username and related to the left
   *
   * If you want to hide it completely, add a <Match when={true} /> to infoMatch
   */
  compact?: boolean;

  /**
   * Whether this message should be treated as a link
   */
  isLink?: boolean | "hide";
}

type Props = CommonProps & {
  /**
   * Avatar URL
   */
  avatar: JSX.Element;

  /**
   * Pronouns
   */
  pronouns?: string;

  /**
   * Username element
   */
  username: JSX.Element;

  /**
   * Message content
   */
  children: JSX.Element;

  /**
   * Message header
   */
  header?: JSX.Element;

  /**
   * Message info line
   */
  info?: JSX.Element;

  /**
   * Timestamp message was sent at
   */
  timestamp: Date | JSX.Element;

  /**
   * Date message was edited at
   */
  edited?: Date;

  /**
   * Whether this message mentions the user
   */
  mentioned?: boolean;

  /**
   * Whether this message should be highlighted
   */
  highlight?: boolean;

  /**
   * Whether this message is being edited
   */
  editing?: boolean;

  /**
   * Send status of this message
   */
  sendStatus?: "sending" | "failed";

  /**
   * Whether we are hovering this message
   */
  onHover?: (hovering: boolean) => void;

  /**
   * Component to render message context menu
   */
  contextMenu?: () => JSX.Element;

  ref?: HTMLDivElement;

  /**
   * Additional match cases for the inline-start information element
   */
  infoMatch?: JSX.Element;

  /**
   * Reference time to render timestamps from
   */
  _referenceTime?: number;
};

/**
 * Message container layout
 */
const base = cva({
  base: {
    position: "relative",

    display: "flex",
    flexDirection: "column",

    padding: "2px 0",
    background: "transparent",
    borderRadius: "var(--borderRadius-md)",
    minHeight: "1em",

    transition: "background-color var(--transitions-fast)",

    "& a:hover": {
      textDecoration: "underline",
    },

    "&:hover .Toolbar": {
      display: "flex",
    },
  },
  variants: {
    tail: {
      true: {
        marginTop: 0,
      },
    },
    mentioned: {
      true: {
        background: "var(--md-sys-color-primary-container)",
      },
    },
    highlight: {
      true: {
        animation: "highlightMessage 3s",
      },
    },
    sendStatus: {
      failed: {
        color: "var(--md-sys-color-error)",
      },
      sending: {
        color: "var(--md-sys-color-outline)",
      },
      sent: {
        color: "var(--md-sys-color-on-surface)",
      },
    },
    isLink: {
      true: {
        cursor: "pointer",
        userSelect: "none",
        position: "relative",

        "& *": {
          pointerEvents: "none",
        },
      },
      false: {
        marginTop: "var(--message-group-spacing) !important",
      },
      hide: {},
    },
    /**
     * VOF: each message sits in its own card, sized to its text. The row stops
     * at the widest a card can be, plus room for the toolbar beside it.
     */
    card: {
      true: {
        "--message-card-width": "calc(var(--message-size) * 42)",
        maxWidth: "calc(var(--message-card-width) + 66px + 148px)",
        "&:hover .MessageCard": {
          borderColor: "var(--md-sys-color-outline)",
        },
      },
      false: {
        // hover/mention highlight stops with the text instead of filling
        // the whole window
        maxWidth: "980px",
      },
    },
    iOSTouch: {
      true: {
        "-webkit-touch-callout": "none",
        "-webkit-user-select": "none",
        "user-select": "none",
      },
    },
  },
  compoundVariants: [
    {
      card: false,
      isLink: false,
      css: {
        "&:hover": {
          background: "var(--md-sys-color-surface-container)",
        },
      },
    },
    {
      card: true,
      mentioned: true,
      css: {
        background: "transparent",
        "& .MessageCard": {
          borderInlineStart: "3px solid var(--md-sys-color-primary)",
        },
      },
    },
    {
      card: true,
      highlight: true,
      css: {
        animation: "none",
        "& .MessageCard": {
          animation: "highlightMessageCard 3s",
        },
      },
    },
  ],
  defaultVariants: {
    card: false,
    isLink: false,
    sendStatus: "sent",
  },
});

/**
 * Left-side information or avatar
 */
const Info = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    justifyContent: "end",
    padding: "2px var(--gap-sm)",
  },
  variants: {
    tail: {
      true: {
        padding: 0,
      },
    },
    compact: {
      true: {},
      false: {
        width: "54px",
        // VOF: narrower avatar column on phones so text gets more room
        _phone: { width: "44px", paddingInline: "4px" },
      },
    },
  },
  defaultVariants: {
    compact: false,
  },
});

/**
 * Right-side message content
 */
const Body = styled("div", {
  base: {
    flexGrow: 1,
    display: "flex",
    flexDirection: "column",

    minWidth: 0,
    overflow: "hidden",
    paddingInlineEnd: "var(--gap-lg)",
  },
  variants: {
    editing: {
      true: {
        flexGrow: 1,
        overflow: "visible",
      },
    },
    card: {
      true: {
        flexGrow: 0,
        gap: "2px",
        maxWidth: "var(--message-card-width)",
        padding: "7px 14px 9px",
        marginInlineEnd: "var(--gap-md)",
        borderRadius: "4px 16px 16px 16px",
        border: "1px solid var(--md-sys-color-outline-variant)",
        background: "var(--md-sys-color-surface-container)",
        transition: "border-color var(--transitions-fast)",
      },
    },
  },
  compoundVariants: [
    {
      card: true,
      editing: true,
      // outgrows the toolbar slot, so the editor gets the free space first
      css: { flexGrow: 1000 },
    },
  ],
});

/**
 * VOF: takes the free space right of a card, without ever narrowing the card,
 * so the toolbar can sit against the card. When a long message leaves too
 * little room, the toolbar goes back over the card's top right edge.
 */
const ToolbarSlot = styled("div", {
  base: {
    flex: "1 1 0",
    minWidth: 0,
    // widest toolbar: five 28px buttons
    maxWidth: "140px",
    height: 0,
    position: "relative",
    containerType: "inline-size",
    // the card already keeps a gap on its right
    marginInlineStart: "calc(-1 * var(--gap-md))",

    "& .Toolbar": {
      insetInlineEnd: 0,

      "@container (min-width: 140px)": {
        top: 0,
        insetInlineStart: 0,
        insetInlineEnd: "auto",
      },
    },
  },
});

const Content = styled("div", {
  base: {
    minWidth: 0,
    // VOF: keep long messages at a comfortable reading width on wide screens
    maxWidth: "900px",
    overflowWrap: "anywhere",
    display: "flex",
    gap: "var(--gap-sm)",
    flexDirection: "column",

    ...typography.raw({ class: "_messages" }),
  },
});

/**
 * Information text
 */
const infoText = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",

    color: "var(--md-sys-color-outline)",

    ...typography.raw({ class: "body", size: "small" }),
  },
  variants: {
    card: {
      true: {
        color: "var(--md-sys-color-on-surface-variant)",
      },
    },
    prefix: {
      true: {
        width: "calc(7ch * var(--gap-sm))",
        fontSize: "0.7em",

        overflow: "hidden",
        overflowWrap: "none",

        display: "block",
        textAlign: "right",
        marginTop: "0.15em",
      },
    },
    hidden: {
      true: {
        opacity: 0,
        transition: "var(--transitions-fast) opacity",

        _groupHover: {
          opacity: 1,
        },
      },
    },
    shrink: {
      true: {
        flexGrow: 1,
        flexBasis: 0,
        maxWidth: "fit-content",
      },
    },
  },
});

/**
 * Name, badges and time above a message
 */
const nameLine = css({ rowGap: "0" });

/**
 * Additional styles for compact mode
 */
const CompactInfo = styled(Row, {
  base: {
    flexShrink: 0,
    marginTop: "-2px",
    height: "fit-content",
    paddingInline: "var(--gap-lg) 0",
  },
});

/**
 * Component to show avatar, username, timestamp and content
 */
export function MessageContainer(props: Props) {
  const { t } = useLingui();
  const { message } = useMessage();
  const { isMobile, isIOSTouch } = useDevice();

  /**
   * Whether to draw the message as a card (not compact, system or link rows)
   */
  const card = () => !props.compact && props.isLink !== true;

  /**
   * Whether to offer the hover toolbar
   */
  const toolbar = () => !isMobile && !!message && !props.isLink;

  return (
    <div
      id={message?.id}
      ref={props.ref}
      onMouseEnter={() => props.onHover && props.onHover(true)}
      onMouseLeave={() => props.onHover && props.onHover(false)}
      class={
        "group " +
        base({
          tail: props.tail,
          mentioned: props.mentioned,
          highlight: props.highlight,
          sendStatus: props.sendStatus,
          isLink: props.isLink,
          card: card(),
          iOSTouch: isIOSTouch,
        })
      }
      use:floating={{ contextMenu: props.contextMenu }}
    >
      <Show when={toolbar() && !card()}>
        <MessageToolbar />
      </Show>

      <Show when={props.isLink}>
        <Ripple />
      </Show>

      <Show when={!card()}>{props.header}</Show>
      <Row>
        <Info tail={props.tail} compact={props.compact}>
          <Switch fallback={props.avatar}>
            {props.infoMatch ?? <Match when={false} children={null} />}
            <Match when={props.compact}>
              <CompactInfo gap="sm" align>
                <div
                  class={infoText()}
                  use:floating={{
                    tooltip: {
                      placement: "top",
                      content: () => (
                        <Column>
                          <span>
                            {t`Sent`}{" "}
                            <Time
                              format="datetime"
                              value={props.timestamp}
                              referenceTime={props._referenceTime}
                            />
                          </span>
                          <Show when={props.edited}>
                            <span>
                              {t`Edited`}{" "}
                              <Time
                                format="datetime"
                                value={props.edited}
                                referenceTime={props._referenceTime}
                              />
                            </span>
                          </Show>
                        </Column>
                      ),
                      aria: "",
                    },
                  }}
                >
                  <Time
                    format="time"
                    value={props.timestamp}
                    referenceTime={props._referenceTime}
                  />
                </div>
                {props.username}
                {props.info}
                <Show when={props.edited}>
                  <Symbol size={16}>edit</Symbol>
                </Show>
              </CompactInfo>
            </Match>
            <Match when={props.tail}>
              <div
                class={infoText({ hidden: !props.edited, prefix: true })}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: () => (
                      <Column>
                        <span>
                          {t`Sent`}{" "}
                          <Time
                            format="datetime"
                            value={props.timestamp}
                            referenceTime={props._referenceTime}
                          />
                        </span>
                        <Show when={props.edited}>
                          <span>
                            {t`Edited`}{" "}
                            <Time
                              format="datetime"
                              value={props.edited}
                              referenceTime={props._referenceTime}
                            />
                          </span>
                        </Show>
                      </Column>
                    ),
                    aria: "",
                  },
                }}
              >
                <Show
                  when={props.edited}
                  fallback={
                    <Time
                      value={props.timestamp}
                      format="time"
                      referenceTime={props._referenceTime}
                    />
                  }
                >
                  (edited)
                </Show>
              </div>
            </Match>
          </Switch>
        </Info>
        <Body
          class={card() ? "MessageCard" : undefined}
          card={card()}
          editing={props.editing}
        >
          <Show when={!props.tail && !props.compact}>
            {/* VOF: badges, then the time, drop to a second line before the
                name is ever cut short */}
            <Row gap="sm" align wrap class={nameLine}>
              <OverflowingText>{props.username}</OverflowingText>
              <NonBreakingText class={infoText({ card: card() })}>
                {props.info}
              </NonBreakingText>
              <Show when={props.pronouns}>
                <OverflowingText
                  class={infoText({ card: card(), shrink: true })}
                >
                  <span>{props.pronouns}</span>
                  <span>·</span>
                </OverflowingText>
              </Show>
              <NonBreakingText class={infoText({ card: card() })}>
                <Show
                  when={props.timestamp instanceof Date}
                  fallback={props.timestamp as JSX.Element}
                >
                  <span
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: () => (
                          <>
                            {t`Sent`}{" "}
                            <Time
                              format="datetime"
                              value={props.timestamp}
                              referenceTime={props._referenceTime}
                            />
                          </>
                        ),
                        aria: "",
                      },
                    }}
                  >
                    <Time
                      format="calendar"
                      value={props.timestamp}
                      referenceTime={props._referenceTime}
                    />
                  </span>
                </Show>
                <Show when={props.edited}>
                  <span
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: () => (
                          <>
                            {t`Edited`}{" "}
                            <Time
                              format="datetime"
                              value={props.edited}
                              referenceTime={props._referenceTime}
                            />
                          </>
                        ),
                        aria: "",
                      },
                    }}
                  >
                    (edited)
                  </span>
                </Show>
              </NonBreakingText>
            </Row>
          </Show>
          <Show when={card()}>{props.header}</Show>
          <Content>{props.children}</Content>
        </Body>
        <Show when={toolbar() && card()}>
          <ToolbarSlot>
            <MessageToolbar />
          </ToolbarSlot>
        </Show>
      </Row>
    </div>
  );
}

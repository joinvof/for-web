import type { JSX } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import type { HelpTopic } from "@revolt/common/lib/help";
import type { LegalPath } from "@revolt/modal/types";

interface TopicInfo {
  icon: string;
  title: () => JSX.Element;
  /** Pages that may answer it right away */
  pages: { href: LegalPath; title: () => JSX.Element }[];
}

/**
 * VOF: what someone can ask for help with, in the order it's offered
 */
export const TOPICS: Record<HelpTopic, TopicInfo> = {
  account: {
    icon: "person",
    title: () => <Trans>My account or login</Trans>,
    pages: [
      {
        href: "/legal/guides/faq.html#change-email",
        title: () => <Trans>Change my email or password</Trans>,
      },
      {
        href: "/legal/guides/faq.html#name",
        title: () => <Trans>Why can't I use the name I want?</Trans>,
      },
    ],
  },
  verified: {
    icon: "verified",
    title: () => <Trans>Verified, pictures or links</Trans>,
    pages: [
      {
        href: "/legal/guides/faq.html#pictures",
        title: () => <Trans>Why can't I post pictures or links?</Trans>,
      },
      {
        href: "/legal/guides/faq.html#verified",
        title: () => <Trans>What is Verified?</Trans>,
      },
    ],
  },
  person: {
    icon: "gpp_maybe",
    title: () => <Trans>A scammer, or someone bothering me</Trans>,
    pages: [
      {
        href: "/legal/guides/safety.html#block",
        title: () => <Trans>Block someone</Trans>,
      },
      {
        href: "/legal/guides/safety.html#real-staff",
        title: () => <Trans>Check if someone is real staff</Trans>,
      },
    ],
  },
  broken: {
    icon: "build",
    title: () => <Trans>Something isn't working</Trans>,
    pages: [
      {
        href: "/legal/guides/everyday.html#alerts",
        title: () => <Trans>I'm not getting alerts</Trans>,
      },
      {
        href: "/legal/guides/everyday.html#voice",
        title: () => <Trans>Nobody can hear me in a voice room</Trans>,
      },
      {
        href: "/legal/guides/everyday.html#text-size",
        title: () => <Trans>The writing is too small</Trans>,
      },
    ],
  },
  staff: {
    icon: "shield_person",
    title: () => <Trans>A problem with a moderator</Trans>,
    pages: [],
  },
  other: {
    icon: "chat",
    title: () => <Trans>Something else</Trans>,
    pages: [{ href: "/legal/help.html", title: () => <Trans>All help</Trans> }],
  },
};

export const TOPIC_KEYS = Object.keys(TOPICS) as HelpTopic[];

/** A topic's title, also for one this version of the app doesn't know */
export const topicTitle = (topic: HelpTopic) =>
  (TOPICS[topic] ?? TOPICS.other).title();
export const topicIcon = (topic: HelpTopic) =>
  (TOPICS[topic] ?? TOPICS.other).icon;

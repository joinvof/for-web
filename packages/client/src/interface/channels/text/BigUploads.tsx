import { For } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { bigUploads } from "@revolt/common/lib/bigFiles";
import { humanFileSize, IconButton } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * VOF: big files on their way from this room
 */
export function BigUploads(props: { channelId: string }) {
  const { t } = useLingui();
  const keys = () => bigUploads(props.channelId).map((upload) => upload.key);

  return (
    <For each={keys()}>
      {(key) => {
        const upload = () =>
          bigUploads(props.channelId).find((u) => u.key === key);
        const percent = () => {
          const u = upload();
          return u ? Math.floor((u.sent / u.size) * 100) : 100;
        };

        return (
          <Row>
            <Info>
              <Name>{upload()?.name}</Name>
              <span>
                {percent()}% · {humanFileSize(upload()?.size ?? 0)} ·{" "}
                {t`Keep VOF open until it's sent`}
              </span>
              <Track
                role="progressbar"
                aria-label={upload()?.name}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent()}
              >
                <Bar style={{ width: `${percent()}%` }} />
              </Track>
            </Info>
            <IconButton
              aria-label={t`Cancel`}
              onPress={() => upload()?.cancel()}
            >
              <Symbol>close</Symbol>
            </IconButton>
          </Row>
        );
      }}
    </For>
  );
}

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md) var(--gap-lg)",
    marginBlockEnd: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const Info = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    gap: "var(--gap-sm)",
    fontSize: "13px",
  },
});

const Name = styled("span", {
  base: {
    fontSize: "15px",
    fontWeight: 600,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
});

const Track = styled("div", {
  base: {
    height: "6px",
    borderRadius: "3px",
    overflow: "hidden",
    background: "var(--md-sys-color-outline-variant)",
  },
});

const Bar = styled("div", {
  base: {
    height: "100%",
    background: "var(--md-sys-color-primary)",
    transition: "width 0.3s",
  },
});

import { T, useGT } from "gt-react";
import { ArrowUpToLineIcon, ChevronDownIcon, PaperclipIcon } from "lucide-react";
import { type Ref, useImperativeHandle, useState } from "react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

/**
 * Sits `bottom` pixels up, clear of the composer and its attached banners. The summary names
 * what waits at the end of the timeline, which is out of view while it shows.
 */
export function ScrollToEndButton(props: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly onScrollToEnd: () => void;
}) {
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex select-none justify-center py-1.5"
      style={{ bottom: props.bottom }}
    >
      <Button
        data-scroll-to-end="true"
        onPointerDown={(event) => event.preventDefault()}
        onClick={props.onScrollToEnd}
        className="pointer-events-auto"
        size="xs"
        variant="glass"
      >
        <ChevronDownIcon className="size-3.5" />
        <T>Scroll to end</T>
        {props.summary === null ? null : (
          <span className="text-muted-foreground">
            <span aria-hidden>· </span>
            {props.summary}
          </span>
        )}
      </Button>
    </div>
  );
}

/**
 * The way back to where the last answer begins, for as long as that is above the view. It keeps
 * to the end of the lane, beside the line that closes an answer. Its visibility lives here, so
 * scrolling and streaming do not render the timeline.
 */
export function AnswerStartButton({
  ref,
  bottom,
  onScrollToStart,
}: {
  readonly ref: Ref<{ setShown(shown: boolean): void }>;
  readonly bottom: number;
  readonly onScrollToStart: () => void;
}) {
  const gt = useGT();
  const [shown, setShown] = useState(false);
  useImperativeHandle(ref, () => ({ setShown }), []);
  if (!shown) return null;
  const label = gt`Go to the start of the answer`;
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 py-1.5"
      style={{ bottom }}
    >
      <div className="messages-timeline-row-frame">
        <div className="chat-content-lane flex justify-end max-sm:pe-3">
          <SharedTooltipTrigger
            side="left"
            label={label}
            render={
              <Button
                data-answer-start="true"
                aria-label={label}
                onPointerDown={(event) => event.preventDefault()}
                onClick={onScrollToStart}
                className="pointer-events-auto"
                size="icon-xs"
                variant="glass"
              />
            }
          >
            <ArrowUpToLineIcon aria-hidden />
          </SharedTooltipTrigger>
        </div>
      </div>
    </div>
  );
}

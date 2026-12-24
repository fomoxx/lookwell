import { useState, type ReactNode } from "react";

import type { PendingUserInput } from "../../session-logic";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Letters, because digits already pick a project. */
const OPTION_KEYS = ["A", "B", "C", "D"];

/** One question with ready answers takes one press. Anything longer belongs in the thread. */
export function isQuickQuestion({ questions }: PendingUserInput) {
  const [question] = questions;
  return (
    questions.length === 1 &&
    question !== undefined &&
    question.options.length > 0 &&
    !question.multiSelect
  );
}

/** The agent's open question and its ready answers. */
export function GateQuestion({
  input,
  responding,
  disabled,
  current,
  onSelect,
  onAdvance,
  children,
}: {
  input: PendingUserInput;
  responding: boolean;
  disabled: boolean;
  /** Only the thread the keys act on shows them. */
  current: boolean;
  onSelect: (questionId: string, value: string) => boolean;
  onAdvance: () => void;
  /** What else the row of buttons holds. */
  children: ReactNode;
}) {
  const [shownAt] = useState(() => performance.now());
  const question = input.questions[0]!;
  const quick = isQuickQuestion(input);
  return (
    <div data-shown-at={shownAt} className="flex min-w-0 flex-col gap-2">
      <p dir="auto" className="flex items-baseline gap-2 text-xs font-medium">
        <span className="line-clamp-2 min-w-0 wrap-anywhere">{question.question}</span>
        {input.questions.length > 1 ? (
          <span className="shrink-0 text-2xs font-normal text-muted-foreground tabular-nums">
            1/{input.questions.length}
          </span>
        ) : null}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {quick
          ? question.options.map((option, index) => {
              const value = option.value ?? option.label;
              const shortcut = OPTION_KEYS[index];
              return (
                <SharedTooltipTrigger
                  key={value}
                  label={option.description}
                  render={
                    <Button
                      size="xs-multiline"
                      variant="outline"
                      disabled={disabled || responding}
                      aria-keyshortcuts={shortcut}
                      onClick={() => {
                        if (onSelect(question.id, value)) onAdvance();
                      }}
                    />
                  }
                >
                  <span dir="auto" className="min-w-0 text-start wrap-anywhere">
                    {option.label}
                  </span>
                  {current && shortcut ? (
                    <Kbd aria-hidden variant="button">
                      {shortcut}
                    </Kbd>
                  ) : null}
                </SharedTooltipTrigger>
              );
            })
          : null}
        {children}
      </div>
    </div>
  );
}

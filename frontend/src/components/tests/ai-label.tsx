import type { ReactNode } from "react";

/**
 * The one quiet label for text the tagging model wrote (a solution, a transcribed question):
 * plain text, no pill and no vendor name. Values from the printed paper (answer keys, years, papers)
 * get none. Other groups import it read-only.
 */
export function AiLabel({ children = "Generated" }: { children?: ReactNode }) {
  return (
    <span
      title="Written automatically from the printed question and not checked by a teacher. The answer key comes from the printed paper."
      className="whitespace-nowrap text-xs font-normal text-fg-muted"
    >
      {children}
    </span>
  );
}

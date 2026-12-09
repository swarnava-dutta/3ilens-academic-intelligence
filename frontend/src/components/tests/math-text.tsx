import katex from "katex";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** An unescaped $, then maths up to the next unescaped $ (captured). */
const INLINE_MATH = /(?<!\\)\$((?:\\[\s\S]|[^\\$])+)\$/;

/** Text with inline $...$ maths as HTML: maths through KaTeX, everything else escaped, newlines as <br>. */
function mathHtml(text: string): string {
  return text
    .split(INLINE_MATH)
    .map((part, i) =>
      i % 2
        ? katex.renderToString(part, { throwOnError: false })
        : part
            .replace(/\\\$/g, "$")
            .replace(/[&<>"']/g, (c) => ESCAPES[c])
            .replace(/\r?\n/g, "<br>"),
    )
    .join("");
}

export function MathText({ text, className }: { text: string; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: mathHtml(text) }} />;
}

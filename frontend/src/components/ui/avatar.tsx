import { UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A person's picture, or their initials on the shared avatar gradient. Pass `decorative` when
 * the name is already written beside it.
 */
export function Avatar({
  name,
  src,
  size = 46,
  decorative = false,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  decorative?: boolean;
  className?: string;
}) {
  const label = decorative ? undefined : name;
  // Initials from the name's words only: "Dr. A. Rao (demo)" -> "AR" (titles and bracketed notes skipped).
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word && !/^(dr|mr|mrs|ms|prof)$/i.test(word));
  const initials = [words[0] ?? "", words.length > 1 ? words[words.length - 1] : ""]
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toLocaleUpperCase();
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={label}
      aria-hidden={decorative || undefined}
      style={{ width: size, height: size }}
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full border-2 border-accent-50 bg-avatar font-extrabold text-white", className)}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- small remote or blob pictures; next/image needs configured hosts
        <img src={src} alt="" width={size} height={size} className="size-full object-cover" />
      ) : (
        <span aria-hidden className="grid size-full place-items-center bg-ink-900/60" style={{ fontSize: Math.max(12, Math.round(size * 18 / 46)) }}>
          {initials || <UserRound style={{ width: size * 0.56, height: size * 0.56 }} strokeWidth={1.8} />}
        </span>
      )}
    </span>
  );
}

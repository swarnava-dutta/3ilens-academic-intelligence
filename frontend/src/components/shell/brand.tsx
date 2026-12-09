import Link from "next/link";
import { Logo } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The logo on a navy surface (rail, top bars, auth panel). A link to the signed-in user's home where
 * `href` is given, plain otherwise. Includes the platform tagline and a full touch target.
 */
export function Brand({ href, label, size = "md", className }: { href?: string; label?: string; size?: "sm" | "md"; className?: string }) {
  const classes = cn("inline-flex min-h-11 min-w-0 items-center rounded-control", className);
  const content = <Logo tone="ink" size={size} tagline />;
  return href ? (
    <Link href={href} aria-label={label ?? "3iLens home"} className={classes}>
      {content}
    </Link>
  ) : (
    <span className={classes}>
      {content}
    </span>
  );
}

"use client";

import Link from "next/link";
import { LoaderCircle, RotateCw } from "lucide-react";
import type { ButtonHTMLAttributes, ComponentProps, MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { renderIcon, type IconProp } from "./icon";
import { buttonClass, iconBtn, type ButtonSize, type ButtonVariant } from "./styles";

type ButtonOwnProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 16 px lucide icon before the label. */
  icon?: IconProp;
  /** Icon after the label (a chevron, an external-link mark). */
  iconEnd?: IconProp;
  /**
   * Working: shows a spinner over the label, keeps the button's width and colour, sets aria-busy and
   * aria-disabled, and ignores clicks and form submits. The button stays focusable.
   */
  busy?: boolean;
};

export type ButtonProps = ButtonOwnProps & ButtonHTMLAttributes<HTMLButtonElement>;

function Label({ busy, icon, iconEnd, children }: { busy: boolean; icon?: IconProp; iconEnd?: IconProp; children: ReactNode }) {
  // opacity, not visibility: the label stays the button's accessible name while the spinner shows.
  return (
    <>
      <span className={cn("inline-flex min-w-0 items-center gap-2", busy && "opacity-0")}>
        {icon ? <span aria-hidden className="inline-flex shrink-0">{renderIcon(icon)}</span> : null}
        {children !== undefined && children !== null ? <span className="truncate">{children}</span> : null}
        {iconEnd ? <span aria-hidden className="inline-flex shrink-0">{renderIcon(iconEnd)}</span> : null}
      </span>
      {busy ? (
        <span aria-hidden className="absolute inset-0 grid place-items-center">
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} />
        </span>
      ) : null}
    </>
  );
}

/**
 * The button. `variant`: primary (one per screen), secondary (white, bordered; the default for
 * everything else), quiet (inline), danger (only to confirm a destructive action). `size`: sm, md
 * (default) or lg; every size is a 44 px touch target below 640 px. Defaults to type="button".
 */
export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconEnd,
  busy = false,
  type = "button",
  className,
  onClick,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const guard = (e: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      e.preventDefault(); // also stops a submit button from submitting again
      return;
    }
    onClick?.(e);
  };
  return (
    <button
      {...rest}
      title={rest.title ?? (typeof children === "string" || typeof children === "number" ? String(children) : undefined)}
      type={type}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-disabled={busy || rest["aria-disabled"] || undefined}
      onClick={guard}
      className={cn(buttonClass(variant, size), "relative", className)}
    >
      <Label busy={busy} icon={icon} iconEnd={iconEnd}>
        {children}
      </Label>
    </button>
  );
}

export type LinkButtonProps = ButtonOwnProps & ComponentProps<typeof Link>;

/** A link that looks like a button (navigation, downloads). Same variants and sizes as `Button`. */
export function LinkButton({
  variant = "secondary",
  size = "md",
  icon,
  iconEnd,
  busy = false,
  className,
  children,
  ...rest
}: LinkButtonProps) {
  return (
    <Link {...rest} title={rest.title ?? (typeof children === "string" || typeof children === "number" ? String(children) : undefined)} aria-busy={busy || undefined} className={cn(buttonClass(variant, size), "relative", className)}>
      <Label busy={busy} icon={icon} iconEnd={iconEnd}>
        {children}
      </Label>
    </Link>
  );
}

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: IconProp;
  /** Required: the accessible name (aria-label) and the tooltip. */
  label: string;
  /** 44 px at every width (top bars, sheets, the test player); otherwise 44 px only below 640 px. */
  touch?: boolean;
  /** Use on navy surfaces (rail, top bars, summary band). */
  onInk?: boolean;
};

/** Square icon-only button. Its `label` is required and becomes the aria-label and title. */
export function IconButton({ icon, label, touch = false, onInk = false, type = "button", className, title, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cn(
        iconBtn,
        touch && "sm:size-11",
        onInk && "border-white/30 bg-white/10 text-secondary-muted interactive:hover:border-ring-on-ink interactive:hover:bg-secondary-hover interactive:hover:text-white",
        className,
      )}
    >
      {renderIcon(icon)}
    </button>
  );
}

/**
 * The one Refresh control on staff pages: an icon button named "Refresh" (its tooltip may say more),
 * placed in PageHeader `controls`. While `busy` the icon spins and clicks are ignored.
 */
export function RefreshButton({ onRefresh, busy = false, title, className }: { onRefresh: () => void; busy?: boolean; title?: string; className?: string }) {
  return (
    <IconButton
      icon={<RotateCw className={cn("size-4 shrink-0", busy && "animate-spin motion-reduce:animate-none")} strokeWidth={1.75} aria-hidden />}
      label="Refresh"
      title={title ?? (busy ? "Refreshing" : "Refresh")}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={() => { if (!busy) onRefresh(); }}
      className={className}
    />
  );
}

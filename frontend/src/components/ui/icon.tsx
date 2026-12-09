import { isValidElement, type ReactElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * An icon prop: a lucide component (`FileUp`) from client code, or an element (`<FileUp />`) from a
 * Server Component, which cannot pass a component to a client one.
 */
export type IconProp = LucideIcon | ReactElement;

/** Renders an IconProp at 16 px, stroke 1.75, hidden from assistive tech (the text beside it names it). */
export function renderIcon(icon: IconProp | undefined, className = "size-4 shrink-0"): ReactNode {
  if (!icon) return null;
  if (isValidElement(icon)) return icon;
  const Icon = icon as LucideIcon;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}

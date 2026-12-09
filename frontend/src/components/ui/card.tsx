import type { ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { panel } from "./styles";

/**
 * A soft gradient panel for forms and other single blocks that need no title row.
 */
export function Card({
  as: Tag = "div",
  padded = true,
  className,
  children,
}: {
  /** The element: div (default), section or article. Put a form inside, not as the Card. */
  as?: ElementType;
  /** 16 px padding (12 px below 640 px); false for a flush table or list. */
  padded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cn(panel, padded && "p-3 sm:p-4", className)}>{children}</Tag>;
}

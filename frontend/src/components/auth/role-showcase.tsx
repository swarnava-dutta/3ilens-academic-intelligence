"use client";

import { useRole } from "./role-context";
import { ROLE_SLIDES, ShowcaseSlide } from "./showcase";

/**
 * The navy rail of /login and /signup: the slide for the chosen role. A change cross-fades (opacity
 * only, 180 ms): the new slide fades in while the old one, laid over it, fades out and is then
 * dropped. The first paint does not animate, and reduced motion skips the fade (auth.css).
 */
export function RoleShowcase() {
  const { role, previous, changed, settle } = useRole();
  return (
    <div className="relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
      <ShowcaseSlide key={role} slide={ROLE_SLIDES[role]} className={changed ? "auth-fade" : undefined} />
      {previous ? <ShowcaseSlide key={`out-${previous}`} slide={ROLE_SLIDES[previous]} leaving onLeft={settle} /> : null}
    </div>
  );
}

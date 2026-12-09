"use client";

import { useSearchParams } from "next/navigation";

/**
 * Carries ?next= (the page a signed-out visitor asked for) into a sign-in form, so a deep link such as
 * /report/12?view=teacher survives sign-in. The server actions accept only a path on this site.
 * Reads the URL, so render it inside <Suspense>.
 */
export function NextField() {
  const next = useSearchParams().get("next");
  return next ? <input type="hidden" name="next" value={next} /> : null;
}

/** Same rule as sign-up and the assessment API. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const EMAIL_MAX = 160;
export const MAX_RECIPIENTS = 100;

export const normalizeEmail = (value: string) => value.trim().toLowerCase();

/** Split pasted or typed text on commas, semicolons, spaces and new lines. */
export function splitEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const token of text.split(/[,;\s]+/).filter(Boolean)) {
    const email = normalizeEmail(token);
    (email.length <= EMAIL_MAX && EMAIL_PATTERN.test(email) ? emails : invalid).push(email);
  }
  return { emails, invalid };
}

export function recipientsLabel(emails: readonly string[], shown = 2): string {
  const count = Math.max(1, shown);
  const label = emails.slice(0, count).join(", ");
  return emails.length > count ? `${label} (+${emails.length - count})` : label;
}

export interface StudentLookup {
  email: string;
  known: boolean;
  role: "student" | "faculty" | "admin" | null;
  name: string | null;
  batch_id: number | null;
  batch_label: string | null;
}

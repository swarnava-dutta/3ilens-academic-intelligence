import type { Metadata, Viewport } from "next";
import { Fira_Code } from "next/font/google";
import { themeColor } from "@/theme";
import "./globals.css";

const firaCode = Fira_Code({
  variable: "--font-fira-code",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "3iLens",
    template: "%s | 3iLens",
  },
  description:
    "NEET answer sheets graded against a key drafted from the paper, mock tests from past papers, and each student's report and study plan.",
};

/** Phone browsers tint their toolbar to match the navy top bar (secondary); light only in this phase. */
export const viewport: Viewport = {
  themeColor,
  colorScheme: "light",
};

/**
 * The one root layout: <html>, <body> and the fonts. Each area brings its own frame (AuthShell for
 * sign-in and sign-up, AppShell for /student and /institute), so moving between them never reloads
 * the page.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: browser extensions (password managers, Grammarly, Edge's built-in
    // assistants) add attributes to <html>/<body> before React hydrates. Only these two elements'
    // own attributes are exempt; mismatches anywhere below are still reported.
    <html
      lang="en"
      className={`${firaCode.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col bg-app font-sans text-fg" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}

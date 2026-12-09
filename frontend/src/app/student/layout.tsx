import { HealthProvider } from "@/components/shell/health";
import { ToastProvider } from "@/components/ui";

/**
 * The student area (/student/**). src/proxy.ts admits only a signed-in student; the (shell) frame
 * (the rail on every page, sitting a test included) checks the session again inside its Suspense
 * boundary. Health is polled once for the whole area; toasts ("Your report is ready") show everywhere.
 */
export default function StudentLayout({ children }: LayoutProps<"/student">) {
  return (
    <HealthProvider>
      <ToastProvider>{children}</ToastProvider>
    </HealthProvider>
  );
}

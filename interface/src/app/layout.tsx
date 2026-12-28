import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { ToastProvider } from "@/components/shared/ToastProvider";

export const metadata: Metadata = {
  title: {
    default: "Schedule Responsibility",
    template: "%s · Schedule Responsibility",
  },
  description:
    "Plan tasks in plain English or add them manually. Schedule Responsibility turns deadlines into a clear daily plan.",
  keywords: [
    "schedule assistant",
    "task manager",
    "calendar planner",
    "student planner",
    "deadline tracker",
  ],
  applicationName: "Schedule Responsibility",
  openGraph: {
    title: "Schedule Responsibility",
    description:
      "Chat or create tasks manually — get a schedule that respects your hours and deadlines.",
    type: "website",
    siteName: "Schedule Responsibility",
  },
  twitter: {
    card: "summary",
    title: "Schedule Responsibility",
    description:
      "Chat or create tasks manually — get a schedule that respects your hours and deadlines.",
  },
  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full scroll-smooth" suppressHydrationWarning>
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 antialiased">
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}

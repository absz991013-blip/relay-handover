import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Relay — shift handover for the plant floor",
  description:
    "Relay turns a shift's shorthand notes into a prioritized handover brief, keeps open items on a carry-over ledger, and surfaces the failures that keep coming back. Built on AWS Amplify Gen 3.",
  openGraph: {
    title: "Relay — shift handover for the plant floor",
    description:
      "A prioritized handover brief, a carry-over ledger, and a recurrence radar for technicians on rotating shifts.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#11151a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WorkPing",
  description: "Daily task reports, polished by AI and sent to your WhatsApp group.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

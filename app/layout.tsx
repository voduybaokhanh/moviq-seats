import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Seats",
  description: "Event sign-up with limited capacity and an automatic waitlist",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link href="/" className="brand">
            Seats
          </Link>
        </header>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KEYSNITCH — Don't Ship Leaked Keys",
  description:
    "Live security & API key leak scanner for vibe-coded web apps. Catch leaked OpenAI, Stripe, & Supabase keys, open .env files, public source maps, and AI-coded vulnerabilities in 3 seconds.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans bg-obsidian text-[#F4F6FA] selection:bg-crimson/30">
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "KEYSNITCH",
  description: "Live security & API key leak scanner for vibe-coded web apps.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

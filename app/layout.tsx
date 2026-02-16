import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ระบบลงเทียบ Limitless Club",
  description: "ยินดีต้อนรับสู่ระบบลงเทียบ Limitless Club",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}


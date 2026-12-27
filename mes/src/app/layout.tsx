import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "江西巧途 MES",
  description: "江西巧途数字化生产追溯",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

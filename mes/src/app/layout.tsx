import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "球车车间 MES",
  description: "江西代工厂高尔夫球车生产执行",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

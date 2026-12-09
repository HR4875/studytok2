import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "StudyTok — 전공 PDF 도파민 썰 쇼츠",
  description: "대학 전공 PDF를 1쪽씩 잘라 3-Beat 썰 쇼츠와 인터랙티브 비주얼로 공부하는 웹앱",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}

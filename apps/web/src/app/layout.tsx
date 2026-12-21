import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "O.V.I. Desktop",
  description: "Omnipresent Voice Intelligence",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {process.env.NEXT_PUBLIC_OVI_LOCAL !== "1" && (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
            <link
              href="https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap"
              rel="stylesheet"
            />
          </>
        )}
      </head>
      <body className="font-sans text-ink antialiased overflow-hidden">
        <div className="wallpaper" />
        {children}
      </body>
    </html>
  );
}

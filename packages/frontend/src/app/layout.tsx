import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { CartProvider } from "../lib/cart";
import { customerSignedIn } from "../lib/auth.server";
import { backendOrigin } from "../lib/server";
import { SessionProvider } from "../lib/session";
import { Nav } from "../components/Nav";
import { SwRegister } from "../components/SwRegister";
import { InstallBanner } from "../components/InstallBanner";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Orderlah - order from your favourite cafes", template: "%s · Orderlah" },
  description: "Order coffee, pastries and brunch ahead from local cafes. Skip the queue, pay at the counter.",
  applicationName: "Orderlah",
  appleWebApp: { capable: true, title: "Orderlah", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#f9622b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const signedIn = await customerSignedIn().catch(() => false);
  let rekaWeb = false;
  try {
    const response = await fetch(`${backendOrigin()}/v1/auth`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) });
    if (response.ok) rekaWeb = (await response.json())?.reka === true;
  } catch {
    // Backend down: treat as not-required; the order POST still enforces server-side.
  }
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="min-h-dvh font-sans">
        <SessionProvider value={{ signedIn, rekaWeb }}>
          <CartProvider>
            <Nav />
            {children}
          </CartProvider>
        </SessionProvider>
        <SwRegister />
        <InstallBanner />
      </body>
    </html>
  );
}

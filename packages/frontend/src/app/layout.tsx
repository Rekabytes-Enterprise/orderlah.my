import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { CartProvider } from "../lib/cart";
import { Nav } from "../components/Nav";
import { SwRegister } from "../components/SwRegister";
import { InstallBanner } from "../components/InstallBanner";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: "orderlah.my - order from your favourite cafes", template: "%s · orderlah.my" },
  description: "Order coffee, pastries and brunch ahead from local cafes. Skip the queue, pay at the counter.",
  applicationName: "orderlah.my",
  appleWebApp: { capable: true, title: "orderlah.my", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#f9622b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="min-h-dvh font-sans">
        <CartProvider>
          <Nav />
          {children}
        </CartProvider>
        <SwRegister />
        <InstallBanner />
      </body>
    </html>
  );
}

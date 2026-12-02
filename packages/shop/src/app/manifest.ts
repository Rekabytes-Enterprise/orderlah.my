import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Shop Orderlah - seller console",
    short_name: "Shop Orderlah",
    description: "Manage cafes, menus and incoming orders.",
    id: "/",
    start_url: "/orders",
    scope: "/",
    display: "standalone",
    // Status bar stays visible; the bottom is handled edge-to-edge:
    // navigation_bar_color (cream) blends it on older Android, and Chrome on
    // Android 15+ renders the gesture area fully transparent so the page —
    // and the floating pill — draw behind it.
    background_color: "#f6f4f2",
    theme_color: "#ffffff",
    // Chrome 135+: the system navigation bar matches the white tab bar.
    ...({ navigation_bar_color: "#f6f4f2" } as Partial<MetadataRoute.Manifest>),
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

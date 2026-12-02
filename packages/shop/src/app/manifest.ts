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
    // Immersive edge-to-edge on Chrome Android: no system status or nav bar.
    // The floating pill and the white header own the edges; safe-area insets
    // still apply so content never hides under the gesture area.
    display_override: ["fullscreen", "standalone"],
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

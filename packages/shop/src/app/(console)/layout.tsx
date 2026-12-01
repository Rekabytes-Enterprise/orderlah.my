import { requireShopPage } from "../../lib/shop.server";
import { Shell } from "../../components/Shell";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireShopPage();
  return <Shell shopUrl={process.env.SHOP_URL || "http://localhost:50211"}>{children}</Shell>;
}

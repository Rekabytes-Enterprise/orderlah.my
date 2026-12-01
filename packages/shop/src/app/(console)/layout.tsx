import { requireShopPage, shopUrl } from "../../lib/shop.server";
import { Shell } from "../../components/Shell";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireShopPage();
  return <Shell shopUrl={shopUrl()}>{children}</Shell>;
}

import { requireShopPage, serverApi, shopUrl } from "../../lib/shop.server";
import type { Order } from "../../lib/types";
import { AutoGuide } from "../../components/guides/AutoGuide";
import { InstallBanner } from "../../components/InstallBanner";
import { Shell } from "../../components/Shell";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireShopPage();
  // The pending badge arrives with the first HTML; Shell keeps it fresh.
  const pending = await serverApi<Order[]>("/orders?status=pending").catch(() => []);
  return (
    <Shell shopUrl={shopUrl()} initialPending={pending.length}>
      {children}
      <InstallBanner />
      <AutoGuide />
    </Shell>
  );
}

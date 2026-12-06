import { requireAdminPage } from "../../lib/admin.server";
import { Shell } from "../../components/Shell";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdminPage();
  return <Shell>{children}</Shell>;
}

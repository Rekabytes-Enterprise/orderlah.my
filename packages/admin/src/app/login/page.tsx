import { redirect } from "next/navigation";
import { adminConfig, adminToken } from "../../lib/admin.server";
import { LoginForm } from "../../components/LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Page() {
  if (!adminConfig().configured) redirect("/");
  if (await adminToken()) redirect("/");
  return <LoginForm />;
}

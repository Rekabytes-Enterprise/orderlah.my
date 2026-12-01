import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/LoginForm";
import { rekaEnabled, shopConfig, verifyToken } from "../../lib/shop.server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ reka?: string }> }) {
  const config = shopConfig();
  if (!config.configured) redirect("/");
  // Already signed in? Straight to the console.
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (verifyToken(token, config.tokenSecret)) redirect("/");
  const { reka } = await searchParams;
  return <LoginForm mode="login" reka={await rekaEnabled()} notice={reka} />;
}

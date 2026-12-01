import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/LoginForm";
import { shopConfig, verifyToken } from "../../lib/shop.server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Page() {
  const config = shopConfig();
  if (!config.configured) redirect("/");
  // Already signed in? Straight to the console.
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (verifyToken(token, config.tokenSecret)) redirect("/");
  // Ask the backend whether Reka Bytes sign-in is enabled for this deployment.
  let reka = false;
  try {
    const response = await fetch(`${config.backend}/v1/shop/auth`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) reka = (await response.json())?.reka === true;
  } catch {
    // Backend down: the email form below still works.
  }
  return <LoginForm reka={reka} />;
}

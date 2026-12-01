import { notFound } from "next/navigation";
import { LoginForm } from "../../components/LoginForm";
import { shopConfig } from "../../lib/shop.server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Page() {
  const config = shopConfig();
  if (!config.configured) notFound();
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
    // Backend down: the form below still renders.
  }
  return <LoginForm reka={reka} />;
}

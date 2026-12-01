import { customerSignedIn, webAuthConfig } from "../../lib/auth.server";
import { backendOrigin } from "../../lib/server";
import { CheckoutForm } from "../../components/CheckoutForm";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  let rekaWeb = false;
  try {
    const response = await fetch(`${backendOrigin()}/v1/auth`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) rekaWeb = (await response.json())?.reka === true;
  } catch {
    // Backend down: the form still renders and the order will fail clearly.
  }
  const signedIn = webAuthConfig().tokenSecret ? await customerSignedIn() : false;
  return <CheckoutForm signedIn={signedIn} rekaWeb={rekaWeb} />;
}

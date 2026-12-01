import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RegisterForm } from "../../components/RegisterForm";
import { shopConfig, verifyToken } from "../../lib/shop.server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Become a seller" };

export default async function Page() {
  const config = shopConfig();
  if (!config.configured) redirect("/");
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (verifyToken(token, config.tokenSecret)) redirect("/");
  return <RegisterForm />;
}

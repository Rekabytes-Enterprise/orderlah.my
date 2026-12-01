import { notFound } from "next/navigation";
import { LoginForm } from "../../components/LoginForm";
import { shopConfig, safeEqual } from "../../lib/shop.server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const config = shopConfig();
  const { key } = await searchParams;
  if (!config.configured || typeof key !== "string" || !safeEqual(key, config.urlKey)) notFound();
  return <LoginForm urlKey={key} />;
}

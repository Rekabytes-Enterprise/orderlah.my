import { serverApi } from "../../../lib/shop.server";
import { PageTitle } from "../../../components/ui";
import { ProfileSettings } from "../../../components/ProfileSettings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profile" };

type Seller = { name: string; email: string };

export default async function Page() {
  const me = await serverApi<Seller>("/profile");
  return (
    <>
      <PageTitle title="Profile" subtitle="Your seller account on this device." />
      <section className="card flex max-w-2xl items-center gap-4 p-5">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-ink text-2xl font-extrabold text-white">
          {me.name.trim().slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-extrabold">{me.name}</p>
          <p className="truncate text-sm text-mute">{me.email}</p>
        </div>
        <ProfileSettings />
      </section>
    </>
  );
}

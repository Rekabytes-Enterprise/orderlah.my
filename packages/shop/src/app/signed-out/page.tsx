import { LockKeyhole } from "lucide-react";
import { Logo } from "../../components/Logo";

export const metadata = { title: "Signed out" };

export default function SignedOut() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <Logo suffix="shop" />
        <span className="mx-auto mt-10 grid h-16 w-16 place-items-center rounded-2xl bg-white text-brand-500 shadow-card"><LockKeyhole size={28} /></span>
        <h1 className="mt-5 text-xl font-extrabold">You are signed out</h1>
        <p className="mt-2 text-sm text-mute">Open your private shop sign-in link to continue. Sessions last 8 hours.</p>
      </div>
    </main>
  );
}

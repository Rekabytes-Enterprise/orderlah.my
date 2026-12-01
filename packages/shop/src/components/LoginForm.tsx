import Link from "next/link";
import { Logo } from "./Logo";

const NOTICES: Record<string, string> = {
  failed: "Reka Bytes sign-in did not finish. Please try again.",
  down: "The sign-in service is not answering. Please try again in a moment.",
};

const COPY = {
  login: {
    title: "Seller sign in",
    lead: "Run your shops on orderlah.my.",
    button: "Continue with Reka Bytes",
    switchText: "New here?",
    switchLink: "Create a seller account",
    switchHref: "/register",
  },
  register: {
    title: "Become a seller",
    lead: "Open your shop on orderlah.my with your Reka Bytes account.",
    button: "Sign up with Reka Bytes",
    switchText: "Already selling?",
    switchLink: "Sign in",
    switchHref: "/login",
  },
};

/**
 * Seller sign-in and sign-up. Both go through Reka Bytes, where the seller
 * picks Google, GitHub or email; the first sign-in creates the seller account.
 */
export function LoginForm({ mode, reka, notice }: { mode: "login" | "register"; reka: boolean; notice?: string }) {
  const copy = COPY[mode];
  const message = notice ? NOTICES[notice] : undefined;
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Logo light />
        <div className="relative z-10 max-w-md">
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight">Every order, every cafe, one counter.</h2>
          <p className="mt-4 text-white/70">Update menus, upload photos and move orders from sent to ready in a tap.</p>
        </div>
        <div className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="absolute top-1/3 -left-24 h-72 w-72 rounded-full bg-brand-500/10 blur-3xl" />
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="lg:hidden"><Logo suffix="shop" /></div>
          <h1 className="mt-8 text-2xl font-extrabold tracking-tight lg:mt-0">{copy.title}</h1>
          <p className="mt-1 text-sm text-mute">{copy.lead}</p>
          {message && <p role="alert" className="mt-6 rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{message}</p>}
          {reka ? (
            <>
              <a href="/auth/start" className="btn-primary mt-8 flex w-full items-center justify-center gap-2 py-3">
                {copy.button}
              </a>
              <p className="mt-3 text-center text-xs text-mute">Use Google, GitHub or email on the Reka Bytes page.</p>
            </>
          ) : (
            <p role="alert" className="mt-8 rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-800">
              Seller sign-in is not available right now. Please try again later.
            </p>
          )}
          <p className="mt-6 text-center text-sm text-mute">
            {copy.switchText} <Link href={copy.switchHref} className="font-bold text-brand-600 hover:underline">{copy.switchLink}</Link>
          </p>
          <p className="mt-2 text-center text-xs text-mute">Sessions last 8 hours.</p>
        </div>
      </section>
    </main>
  );
}

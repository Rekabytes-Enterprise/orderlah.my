"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { shopApi } from "../lib/api";
import { Logo } from "./Logo";

export function RegisterForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function register(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await shopApi("/register", "POST", { name, email, password });
      router.replace("/");
      router.refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Registration failed.");
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Logo light />
        <div className="relative z-10 max-w-md">
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight">Sell on orderlah.my.</h2>
          <p className="mt-4 text-white/70">Open an account, add your cafes and start taking orders the same day.</p>
        </div>
        <div className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="absolute top-1/3 -left-24 h-72 w-72 rounded-full bg-brand-500/10 blur-3xl" />
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="lg:hidden"><Logo suffix="shop" /></div>
          <h1 className="mt-8 text-2xl font-extrabold tracking-tight lg:mt-0">Become a seller</h1>
          <p className="mt-1 text-sm text-mute">One account, up to two shops.</p>
          <form onSubmit={register} className="mt-8">
            <label className="label" htmlFor="name">Your name</label>
            <input id="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
            <label className="label mt-4" htmlFor="email">Email</label>
            <input id="email" type="email" className="input" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required />
            <label className="label mt-4" htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={200} required />
            <p className="mt-1.5 text-xs text-mute">At least 8 characters.</p>
            {notice && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{notice}</p>}
            <button disabled={busy} className="btn-primary mt-6 w-full py-3">
              {busy && <Loader2 size={16} className="animate-spin" />} {busy ? "Creating account…" : "Create account"}
            </button>
          </form>
          <p className="mt-5 text-center text-sm text-mute">
            Already selling? <Link href="/login" className="font-bold text-brand-600 hover:underline">Sign in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

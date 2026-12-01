"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { shopApi } from "../lib/api";
import { Logo } from "./Logo";

export function LoginForm({ urlKey }: { urlKey: string }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await shopApi("/session", "POST", { username, password, urlKey });
      router.replace("/");
      router.refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Sign-in failed.");
      setPassword("");
      setBusy(false);
    }
  }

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
        <form onSubmit={login} className="w-full max-w-sm">
          <div className="lg:hidden"><Logo suffix="shop" /></div>
          <h1 className="mt-8 text-2xl font-extrabold tracking-tight lg:mt-0">Welcome back</h1>
          <p className="mt-1 text-sm text-mute">Sign in to manage your cafes.</p>
          <label className="label mt-8" htmlFor="username">Username</label>
          <input id="username" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={100} required />
          <label className="label mt-4" htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required />
          {notice && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{notice}</p>}
          <button disabled={busy} className="btn-primary mt-6 w-full py-3">
            {busy && <Loader2 size={16} className="animate-spin" />} {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="mt-4 text-center text-xs text-mute">Sessions last 8 hours.</p>
        </form>
      </section>
    </main>
  );
}

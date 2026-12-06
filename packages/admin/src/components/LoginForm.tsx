"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { adminApi } from "../lib/api";

export function LoginForm() {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await adminApi("/auth/login", "POST", { key: key.trim() });
      router.replace("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-8">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-ink text-white"><ShieldCheck size={26} /></span>
        <h1 className="mt-5 text-xl font-extrabold tracking-tight">Orderlah Admin</h1>
        <p className="mt-1 text-sm text-mute">Platform console. Enter the admin key to continue.</p>
        <label className="mt-6 block">
          <span className="mb-1.5 block text-[13px] font-semibold text-stone-700">Admin key</span>
          <div className="relative">
            <KeyRound size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-mute" />
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value.slice(0, 128))}
              autoFocus
              autoComplete="off"
              placeholder="••••••••••••"
              className="input pl-10"
            />
          </div>
        </label>
        {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
        <button disabled={busy || !key.trim()} className="btn-primary mt-5 w-full">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
          {busy ? "Checking…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

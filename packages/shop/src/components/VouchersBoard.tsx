"use client";
import { useState } from "react";
import { Pencil, Plus, TicketPercent, Trash2 } from "lucide-react";
import { shopApi } from "../lib/api";
import { rm } from "../lib/format";
import type { Voucher, VoucherDraft } from "../lib/types";
import { Confirm, Empty, ErrorNote } from "./ui";

const blank = (): VoucherDraft => ({
  shopId: 0,
  code: "",
  kind: "fixed",
  value: "",
  cap: "",
  minSpend: "",
  maxUses: "",
  perCustomerOnce: true,
  validTo: "",
  isActive: true,
});

const discountLabel = (v: Voucher) =>
  v.kind === "percent" ? `${v.value}% off${v.cap ? ` (max ${rm(v.cap)})` : ""}` : `${rm(v.value)} off`;

const toEpochEnd = (date: string) => (date ? Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000) : null);

/** Voucher management, embedded in the shop editor — codes belong to one shop. */
export function VouchersPanel({ shopId, initialList }: { shopId: number; initialList: Voucher[] }) {
  const [list, setList] = useState(initialList);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<VoucherDraft | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Voucher | null>(null);

  const set = <K extends keyof VoucherDraft>(key: K, value: VoucherDraft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  async function save() {
    if (!draft) return;
    const value = draft.kind === "percent" ? Number(draft.value) : Math.round(Number(draft.value || 0) * 100);
    if (!Number.isFinite(value) || value <= 0) return setError(draft.kind === "percent" ? "Enter a percent like 15" : "Enter an amount like 5.00");
    const payload = {
      shopId,
      code: draft.code.trim().toUpperCase(),
      kind: draft.kind,
      value,
      cap: draft.kind === "percent" && draft.cap ? Math.round(Number(draft.cap) * 100) : null,
      minSpend: draft.minSpend ? Math.round(Number(draft.minSpend) * 100) : 0,
      maxUses: draft.maxUses ? Number(draft.maxUses) : null,
      perCustomerOnce: draft.perCustomerOnce,
      validTo: toEpochEnd(draft.validTo),
      isActive: draft.isActive,
    };
    setBusy("save");
    setError("");
    try {
      if (editingId === null) {
        const v = await shopApi<Voucher>("/vouchers", "POST", payload);
        setList((l) => [v, ...l]);
      } else {
        const v = await shopApi<Voucher>(`/vouchers/${editingId}`, "PUT", payload);
        setList((l) => l.map((x) => (x.id === v.id ? v : x)));
      }
      setDraft(null);
      setEditingId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the voucher.");
    } finally {
      setBusy("");
    }
  }

  async function toggleActive(v: Voucher) {
    setBusy(String(v.id));
    setError("");
    try {
      const next = await shopApi<Voucher>(`/vouchers/${v.id}`, "PUT", {
        shopId: v.shopId,
        code: v.code,
        kind: v.kind,
        value: v.value,
        cap: v.cap,
        minSpend: v.minSpend,
        maxUses: v.maxUses,
        perCustomerOnce: v.perCustomerOnce,
        validTo: v.validTo,
        isActive: !v.isActive,
      });
      setList((l) => l.map((x) => (x.id === next.id ? next : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusy("");
    }
  }

  function edit(v: Voucher) {
    setEditingId(v.id);
    setDraft({
      shopId: v.shopId,
      code: v.code,
      kind: v.kind,
      value: v.kind === "percent" ? String(v.value) : (v.value / 100).toFixed(2),
      cap: v.cap ? (v.cap / 100).toFixed(2) : "",
      minSpend: v.minSpend ? (v.minSpend / 100).toFixed(2) : "",
      maxUses: v.maxUses ? String(v.maxUses) : "",
      perCustomerOnce: v.perCustomerOnce,
      validTo: v.validTo ? new Date(v.validTo * 1000).toISOString().slice(0, 10) : "",
      isActive: v.isActive,
    });
  }

  return (
    <section className="card mt-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-extrabold"><TicketPercent size={18} className="text-brand-600" /> Vouchers</h2>
          <p className="mt-0.5 text-sm text-mute">Discount codes customers enter at checkout.</p>
        </div>
        <button type="button" onClick={() => { setEditingId(null); setDraft(blank()); setError(""); }} className="btn-primary">
          <Plus size={16} /> New voucher
        </button>
      </div>
      <ErrorNote message={error} />

      {list.length === 0 && !draft ? (
        <p className="mt-4 text-sm text-mute">No vouchers yet. Create a code like LEBARAN5 and share it with your regulars.</p>
      ) : (
        <>
          {/* Mobile: one card per voucher, no sideways scrolling. */}
          <ul className="mt-4 space-y-3 md:hidden">
            {list.map((v) => {
              const spentOut = v.maxUses !== null && v.used >= v.maxUses;
              const expired = v.validTo !== null && v.validTo < Date.now() / 1000;
              const dim = !v.isActive || spentOut || expired;
              return (
                <li key={v.id} className={`rounded-2xl border border-line bg-white p-4 shadow-card ${dim ? "opacity-60" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-base font-extrabold">{v.code}</p>
                    <button
                      type="button"
                      onClick={() => toggleActive(v)}
                      disabled={busy === String(v.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${v.isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}
                    >
                      {v.isActive ? "active" : "paused"}
                    </button>
                  </div>
                  <p className="mt-1 text-sm font-bold">{discountLabel(v)}</p>
                  <p className="mt-0.5 text-xs text-mute">
                    {[
                      v.minSpend ? `min ${rm(v.minSpend)}` : null,
                      v.maxUses !== null ? `used ${v.used}/${v.maxUses}` : `used ${v.used}`,
                      v.validTo ? `till ${new Date(v.validTo * 1000).toLocaleDateString("en-MY", { day: "numeric", month: "short" })}` : null,
                      v.perCustomerOnce ? "once per customer" : null,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => edit(v)} className="btn-ghost flex-1 py-2 text-xs"><Pencil size={13} /> Edit</button>
                    <button type="button" onClick={() => setDeleting(v)} className="btn flex-1 border border-rose-200 bg-white py-2 text-xs text-rose-700 hover:bg-rose-50"><Trash2 size={13} /> Delete</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {/* Desktop: the compact table. */}
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="table">
              <thead>
                <tr><th>Code</th><th>Discount</th><th>Min order</th><th>Used</th><th>Until</th><th>State</th><th /></tr>
              </thead>
              <tbody>
                {list.map((v) => {
                  const spentOut = v.maxUses !== null && v.used >= v.maxUses;
                  const expired = v.validTo !== null && v.validTo < Date.now() / 1000;
                  return (
                    <tr key={v.id} className={v.isActive && !spentOut && !expired ? "" : "opacity-60"}>
                      <td className="font-mono font-extrabold">{v.code}</td>
                      <td>
                        <p className="font-semibold">{discountLabel(v)}</p>
                        <p className="text-xs text-mute">{v.perCustomerOnce ? "once per customer" : "unlimited per customer"}</p>
                      </td>
                      <td className="text-mute">{v.minSpend ? rm(v.minSpend) : "—"}</td>
                      <td className="font-bold">{v.used}{v.maxUses !== null && <span className="font-normal text-mute"> / {v.maxUses}</span>}</td>
                      <td className="text-mute">{v.validTo ? new Date(v.validTo * 1000).toLocaleDateString("en-MY", { day: "numeric", month: "short" }) : "—"}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() => toggleActive(v)}
                          disabled={busy === String(v.id)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${v.isActive ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-stone-100 text-stone-500 hover:bg-stone-200"}`}
                        >
                          {v.isActive ? "active" : "paused"}
                        </button>
                      </td>
                      <td className="text-right">
                        <button type="button" onClick={() => edit(v)} aria-label={`Edit ${v.code}`} className="grid h-8 w-8 place-items-center rounded-full hover:bg-stone-100"><Pencil size={14} /></button>
                        <button type="button" onClick={() => setDeleting(v)} aria-label={`Delete ${v.code}`} className="grid h-8 w-8 place-items-center rounded-full text-rose-600 hover:bg-rose-50"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {draft && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40" onClick={() => setDraft(null)}>
          <div className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-float" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><TicketPercent size={20} /></span>
              <h2 className="text-xl font-extrabold">{editingId === null ? "New voucher" : `Edit ${draft.code}`}</h2>
            </div>

            <label className="label mt-6 block" htmlFor="v-code">Code</label>
            <input id="v-code" className="input font-mono font-bold uppercase" value={draft.code} onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))} placeholder="LEBARAN5" maxLength={10} />

            <div className="mt-4 flex gap-2">
              {(["fixed", "percent"] as const).map((k) => (
                <button key={k} type="button" onClick={() => set("kind", k)} className={`flex-1 rounded-xl border-2 px-3 py-2 text-sm font-bold transition ${draft.kind === k ? "border-brand-500 bg-brand-50 text-brand-600" : "border-line bg-white text-stone-500"}`}>
                  {k === "fixed" ? "RM off" : "% off"}
                </button>
              ))}
            </div>

            <label className="label mt-4 block" htmlFor="v-value">{draft.kind === "percent" ? "Percent off" : "Amount off (RM)"}</label>
            <input id="v-value" className="input" value={draft.value} onChange={(e) => set("value", e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder={draft.kind === "percent" ? "15" : "5.00"} />

            {draft.kind === "percent" && (
              <>
                <label className="label mt-4 block" htmlFor="v-cap">Max discount (RM, optional)</label>
                <input id="v-cap" className="input" value={draft.cap} onChange={(e) => set("cap", e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="8.00" />
              </>
            )}

            <label className="label mt-4 block" htmlFor="v-min">Minimum order (RM, optional)</label>
            <input id="v-min" className="input" value={draft.minSpend} onChange={(e) => set("minSpend", e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="20.00" />

            <label className="label mt-4 block" htmlFor="v-uses">Total uses (blank = unlimited)</label>
            <input id="v-uses" className="input" value={draft.maxUses} onChange={(e) => set("maxUses", e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="100" />

            <label className="label mt-4 block" htmlFor="v-until">Valid until (optional)</label>
            <input id="v-until" type="date" className="input" value={draft.validTo} onChange={(e) => set("validTo", e.target.value)} />

            <div className="mt-4 space-y-3">
              {[
                { key: "perCustomerOnce" as const, label: "Once per customer" },
                { key: "isActive" as const, label: "Active now" },
              ].map(({ key, label }) => (
                <div key={key} className="flex items-center justify-between rounded-xl border border-line bg-canvas px-4 py-3">
                  <span className="text-sm font-semibold">{label}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft[key]}
                    aria-label={label}
                    onClick={() => set(key, !draft[key])}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${draft[key] ? "bg-emerald-500" : "bg-stone-200"}`}
                  >
                    <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${draft[key] ? "left-6" : "left-0.5"}`} />
                  </button>
                </div>
              ))}
            </div>

            <button onClick={save} disabled={busy === "save" || !draft.code || !draft.value} className="btn-primary mt-6 w-full">
              {editingId === null ? "Create voucher" : "Save changes"}
            </button>
          </div>
        </div>
      )}

      {deleting && (
        <Confirm
          title={`Delete ${deleting.code}?`}
          body="Customers who already used it keep their order history, but the code stops working."
          confirm="Delete voucher"
          busy={busy === String(deleting.id)}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            setBusy(String(deleting.id));
            try {
              await shopApi(`/vouchers/${deleting.id}`, "DELETE");
              setList((l) => l.filter((v) => v.id !== deleting.id));
              setDeleting(null);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Delete failed.");
            } finally {
              setBusy("");
            }
          }}
        />
      )}
    </section>
  );
}

"use client";
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { shopApi } from "../lib/api";
import { rm } from "../lib/format";
import type { Bundle } from "../lib/types";
import { Img } from "./Img";
import { Confirm, Empty, Toggle } from "./ui";

export function BundleList({ bundles, searching, showShop, onChange, onError, onReload, onAdd, onEdit }: { bundles: Bundle[]; searching: boolean; showShop: boolean; onChange: (update: (list: Bundle[]) => Bundle[]) => void; onError: (message: string) => void; onReload: () => void; onAdd: () => void; onEdit: (b: Bundle) => void }) {
  const [deleting, setDeleting] = useState<Bundle | null>(null);

  async function toggle(b: Bundle, isAvailable: boolean) {
    onChange((list) => list.map((x) => (x.id === b.id ? { ...x, isAvailable } : x)));
    try {
      await shopApi(`/bundles/${b.id}`, "PATCH", { isAvailable });
    } catch (e) {
      onError(e instanceof Error ? e.message : "Update failed.");
      onReload();
    }
  }

  async function remove(b: Bundle) {
    try {
      await shopApi(`/bundles/${b.id}`, "DELETE");
      onChange((list) => list.filter((x) => x.id !== b.id));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Delete failed.");
    }
    setDeleting(null);
  }

  if (!bundles.length) {
    return searching
      ? <Empty title="No bundles found" body="Try a different search." />
      : <Empty title="No bundles yet" body="Sell a set meal, a mix and match, or let customers pick anything from a category." action={<button onClick={onAdd} className="btn-primary">Add bundle</button>} />;
  }

  return (
    <>
      <div className="card divide-y divide-line overflow-hidden">
        {bundles.map((b) => (
          <div key={b.id} className="flex items-center gap-3.5 px-4 py-3.5 lg:px-5">
            <Img src={b.image} alt="" className={`h-14 w-14 shrink-0 rounded-xl ${b.isAvailable ? "" : "grayscale opacity-60"}`} iconSize={18} />
            <div className="min-w-0 flex-1">
              <p className="font-bold">{b.name}</p>
              <p className="truncate text-xs text-mute">{[...(showShop ? [b.shopName] : []), ...b.choices.map((c) => c.name)].join(" · ")}</p>
              <p className="mt-0.5 text-sm font-bold">{rm(b.price)}</p>
            </div>
            <Toggle checked={b.isAvailable} onChange={(v) => toggle(b, v)} label={`${b.name} available`} />
            <div className="flex">
              <button onClick={() => onEdit(b)} aria-label={`Edit ${b.name}`} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-stone-100"><Pencil size={16} /></button>
              <button onClick={() => setDeleting(b)} aria-label={`Delete ${b.name}`} className="grid h-9 w-9 place-items-center rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
            </div>
          </div>
        ))}
      </div>
      {deleting && (
        <Confirm title={`Delete ${deleting.name}?`} body="It disappears from the menu right away. Past orders keep their copy." confirm="Delete" onCancel={() => setDeleting(null)} onConfirm={() => remove(deleting)} />
      )}
    </>
  );
}

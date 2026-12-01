"use client";
import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { uploadImage } from "../lib/api";
import { Img } from "./Img";

/** Upload by click or drop. Stores the returned image URL (CDN or /uploads). */
export function ImageField({ value, onChange, label, aspect = "aspect-[4/3]", hint }: { value: string | null; onChange: (url: string | null) => void; label: string; aspect?: string; hint?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);

  async function take(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Choose an image file.");
    setBusy(true);
    setError("");
    try {
      onChange(await uploadImage(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <span className="label">{label}</span>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
        className={`group relative overflow-hidden rounded-2xl border-2 border-dashed transition ${over ? "border-brand-500 bg-brand-50" : "border-line bg-stone-50"} ${aspect}`}
      >
        {value ? (
          <>
            <Img src={value} alt="" className="h-full w-full" />
            <div className="absolute inset-0 flex items-end justify-end gap-2 bg-gradient-to-t from-black/50 to-transparent p-3 opacity-100 transition lg:opacity-0 lg:group-hover:opacity-100">
              <button type="button" onClick={() => input.current?.click()} className="btn bg-white/95 px-3 py-2 text-xs text-ink">Replace</button>
              <button type="button" onClick={() => onChange(null)} aria-label="Remove image" className="btn bg-white/95 px-2.5 py-2 text-rose-600"><Trash2 size={14} /></button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => input.current?.click()} className="flex h-full w-full flex-col items-center justify-center gap-2 text-mute">
            <ImagePlus size={28} strokeWidth={1.6} />
            <span className="text-sm font-semibold text-ink">Upload a photo</span>
            <span className="text-xs">{hint ?? "Drag and drop, or click. JPG, PNG or WebP up to 5 MB."}</span>
          </button>
        )}
        {busy && <div className="absolute inset-0 grid place-items-center bg-white/70"><Loader2 className="animate-spin text-brand-500" /></div>}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="hidden" onChange={(e) => take(e.target.files?.[0])} />
      {error && <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}

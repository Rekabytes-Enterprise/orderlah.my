"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Loader2, Printer, X } from "lucide-react";
import { A5_HEIGHT_MM, PAPER, receiptFileName, receiptPdf, receiptRows, savePaperSize, savedPaperSize, type PaperSize, type ReceiptRow } from "../lib/receipt";
import type { Order, Shop } from "../lib/types";

const SIZES: PaperSize[] = ["58", "80", "a5"];

/** Screen preview sizes, and the real sizes used on paper. */
const PREVIEW: Record<PaperSize, React.CSSProperties> = {
  "58": { width: 220, fontSize: 11 },
  "80": { width: 290, fontSize: 12 },
  a5: { width: "100%", maxWidth: 400, fontSize: 12 },
};
const PRINT: Record<PaperSize, React.CSSProperties> = {
  "58": { width: "52mm", fontSize: "8.5pt" },
  "80": { width: "72mm", fontSize: "10pt" },
  a5: { width: "124mm", fontSize: "11pt" },
};

const PX_PER_MM = 96 / 25.4;

export function ReceiptPaper({ rows, size, style }: { rows: ReceiptRow[]; size: PaperSize; style: React.CSSProperties }) {
  const thermal = PAPER[size].thermal;
  const rule = thermal ? "border-t border-dashed border-black" : "border-t border-black/70";
  return (
    <div style={style} className={`bg-white leading-[1.4] text-black ${thermal ? "font-mono" : "font-sans"}`}>
      {rows.map((row, i) => {
        switch (row.t) {
          case "title":
            return <p key={i} className="mb-[0.2em] text-center text-[1.35em] leading-tight font-extrabold">{row.text}</p>;
          case "center":
            return <p key={i} className="text-center break-words">{row.text}</p>;
          case "pair":
            return (
              <p key={i} className={`flex justify-between gap-[1em] ${row.strong ? "font-bold" : ""}`}>
                <span className="min-w-0 break-words">{row.left}</span>
                <span className="shrink-0 text-right">{row.right}</span>
              </p>
            );
          case "total":
            return (
              <p key={i} className="my-[0.25em] flex justify-between gap-[1em] text-[1.2em] font-extrabold">
                <span>{row.left}</span>
                <span>{row.right}</span>
              </p>
            );
          case "item":
            return (
              <div key={i} className="mb-[0.15em]">
                <p className="flex gap-[0.5em] font-bold">
                  <span className="shrink-0">{row.qty}x</span>
                  <span className="min-w-0 flex-1 break-words">{row.name}</span>
                  <span className="shrink-0 font-normal">{row.amount}</span>
                </p>
                {row.picks.map((pick, n) => <p key={n} className="pl-[2.2em] break-words">{pick}</p>)}
                {row.note && <p className="pl-[2.2em] text-[0.92em] break-words text-black/65">{row.note}</p>}
              </div>
            );
          case "text":
            return (
              <p key={i} className="break-words whitespace-pre-line">
                <span className="font-bold">{row.label}: </span>
                {row.text}
              </p>
            );
          case "rule":
            return <hr key={i} className={`my-[0.5em] ${rule}`} />;
        }
      })}
    </div>
  );
}

/**
 * Prints one receipt: the receipt is copied into a print-only layer on the
 * page, every other element is hidden for print, and @page matches the paper.
 * Thermal pages are exactly as long as the receipt.
 */
function PrintLayer(props: { rows: ReceiptRow[]; size: PaperSize }) {
  // Frozen at mount, so changing the size afterwards does not print again.
  const [{ rows, size }] = useState(props);
  const ref = useRef<HTMLDivElement>(null);
  const [pageCss, setPageCss] = useState("");
  const paper = PAPER[size];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const heightMm = paper.thermal ? Math.ceil(el.offsetHeight / PX_PER_MM + paper.marginMm * 2) : A5_HEIGHT_MM;
    setPageCss(`@page { size: ${paper.widthMm}mm ${heightMm}mm; margin: ${paper.marginMm}mm; }`);
  }, [paper]);

  useEffect(() => {
    if (!pageCss) return;
    // Let the browser apply the @page rule before the dialog opens. The layer
    // stays mounted afterwards: phone browsers render the page after print()
    // returns, and the layer is invisible on screen.
    const timer = window.setTimeout(() => window.print(), 50);
    return () => window.clearTimeout(timer);
  }, [pageCss]);

  return createPortal(
    <div id="receipt-print" aria-hidden className="pointer-events-none fixed top-0 left-[-10000px]">
      <style>{`${pageCss}
@media print {
  body > *:not(#receipt-print) { display: none !important; }
  html, body { background: #fff !important; min-height: 0 !important; }
  #receipt-print { position: static !important; left: 0 !important; }
  #receipt-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`}</style>
      <div ref={ref}>
        <ReceiptPaper rows={rows} size={size} style={PRINT[size]} />
      </div>
    </div>,
    document.body,
  );
}

export function ReceiptSheet({ order, shop, onClose }: { order: Order; shop?: Shop; onClose: () => void }) {
  const [size, setSize] = useState<PaperSize>("80");
  const [remember, setRemember] = useState(true);
  const [printJob, setPrintJob] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rows = receiptRows(order, shop);

  useEffect(() => {
    const saved = savedPaperSize(order.shopId);
    if (saved) setSize(saved);
  }, [order.shopId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function keep() {
    if (remember) savePaperSize(order.shopId, size);
  }

  function print() {
    keep();
    setError("");
    setPrintJob((n) => n + 1);
  }

  async function download() {
    keep();
    setError("");
    setSaving(true);
    try {
      const bytes = await receiptPdf(rows, size);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = receiptFileName(order);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError("Could not make the PDF. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 animate-fade sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-title"
        className="flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-float animate-sheet sm:max-w-md sm:rounded-3xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-stone-200 sm:hidden" />
        <div className="flex items-center justify-between px-5 pt-3 pb-3 sm:pt-5">
          <div>
            <h2 id="receipt-title" className="text-lg font-extrabold">Receipt for <span className="font-mono">{order.code}</span></h2>
            <p className="text-xs text-mute">{order.shopName}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full hover:bg-stone-100"><X size={18} /></button>
        </div>

        <div className="px-5">
          <p className="label">Paper size</p>
          <div role="radiogroup" aria-label="Paper size" className="grid grid-cols-3 gap-1 rounded-2xl bg-stone-100 p-1">
            {SIZES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                onClick={() => setSize(s)}
                className={`rounded-xl px-2 py-2 text-center transition ${size === s ? "bg-white shadow-card" : "text-stone-600 hover:text-ink"}`}
              >
                <span className="block text-sm font-bold">{PAPER[s].label}</span>
                <span className={`block text-[11px] ${size === s ? "text-brand-600" : "text-mute"}`}>{PAPER[s].hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto bg-canvas px-5 py-5">
          <div className="flex justify-center">
            <div className="rounded-sm bg-white p-4 shadow-card">
              <ReceiptPaper rows={rows} size={size} style={PREVIEW[size]} />
            </div>
          </div>
        </div>

        <div className="border-t border-line px-5 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]">
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-brand-500" />
            Use this size for {order.shopName} next time
          </label>
          {error && <p role="alert" className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={download} disabled={saving} className="btn-ghost">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Download PDF
            </button>
            <button type="button" onClick={print} className="btn-primary">
              <Printer size={16} /> Print
            </button>
          </div>
        </div>
      </div>
      {printJob > 0 && <PrintLayer key={printJob} rows={rows} size={size} />}
    </div>
  );
}

import { rm } from "./format";
import type { Order, Shop } from "./types";

export type PaperSize = "58" | "80" | "a5";

export const PAPER: Record<PaperSize, { label: string; hint: string; widthMm: number; marginMm: number; thermal: boolean }> = {
  "58": { label: "58 mm", hint: "Portable", widthMm: 58, marginMm: 3, thermal: true },
  "80": { label: "80 mm", hint: "Receipt printer", widthMm: 80, marginMm: 4, thermal: true },
  a5: { label: "A5", hint: "Office printer", widthMm: 148, marginMm: 12, thermal: false },
};

export const A5_HEIGHT_MM = 210;

export function isPaperSize(value: unknown): value is PaperSize {
  return value === "58" || value === "80" || value === "a5";
}

const sizeKey = (shopId: number) => `orderlah.receipt.size.${shopId}`;

/** The paper size a shop chose last time, kept on this device. */
export function savedPaperSize(shopId: number): PaperSize | null {
  try {
    const value = localStorage.getItem(sizeKey(shopId));
    return isPaperSize(value) ? value : null;
  } catch {
    return null;
  }
}

export function savePaperSize(shopId: number, size: PaperSize) {
  try {
    localStorage.setItem(sizeKey(shopId), size);
  } catch {}
}

/** One printed line. HTML and PDF both draw from this list. */
export type ReceiptRow =
  | { t: "title"; text: string }
  | { t: "center"; text: string }
  | { t: "pair"; left: string; right: string; strong?: boolean }
  | { t: "total"; left: string; right: string }
  | { t: "item"; qty: number; name: string; amount: string; picks: string[]; note: string }
  | { t: "text"; label: string; text: string }
  | { t: "rule" };

const TYPE_LABEL: Record<Order["type"], string> = { pickup: "Pickup", dine_in: "Dine in", delivery: "Delivery" };

function paymentLabel(order: Order): string {
  const method = order.paymentMethod === "counter" ? "at counter" : order.paymentMethod === "qr" ? "by QR" : order.paymentMethod;
  return order.paymentStatus === "paid" ? `Paid ${method}`.trim() : `Unpaid${method ? ` (${method})` : ""}`;
}

export function receiptDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function receiptRows(order: Order, shop?: Pick<Shop, "phone"> | null): ReceiptRow[] {
  const rows: ReceiptRow[] = [{ t: "title", text: order.shopName }];
  if (order.shopAddress) rows.push({ t: "center", text: order.shopAddress });
  if (shop?.phone) rows.push({ t: "center", text: `Tel ${shop.phone}` });
  rows.push({ t: "rule" });
  rows.push({ t: "pair", left: "Order", right: order.code, strong: true });
  rows.push({ t: "pair", left: "Date", right: receiptDate(order.createdAt) });
  rows.push({ t: "pair", left: "Type", right: order.type === "dine_in" && order.tableNo ? `Dine in, table ${order.tableNo}` : TYPE_LABEL[order.type] });
  rows.push({ t: "pair", left: "Customer", right: order.customerName });
  if (order.customerPhone) rows.push({ t: "pair", left: "Phone", right: order.customerPhone });
  if (order.type === "delivery" && order.deliveryAddress) rows.push({ t: "text", label: "Deliver to", text: order.deliveryAddress });
  rows.push({ t: "rule" });
  for (const item of order.items) rows.push({ t: "item", qty: item.qty, name: item.name, amount: rm(item.price * item.qty), picks: item.picks.map((p) => `${p.qty * item.qty}x ${p.name}`), note: item.note });
  rows.push({ t: "rule" });
  rows.push({ t: "pair", left: "Subtotal", right: rm(order.subtotal) });
  if (order.voucherCode && order.voucherDiscount > 0) rows.push({ t: "pair", left: `Voucher ${order.voucherCode}`, right: `-${rm(order.voucherDiscount)}` });
  if (order.pointsDiscount > 0) rows.push({ t: "pair", left: `Cashback (${order.pointsUsed.toLocaleString("en-MY")} pts)`, right: `-${rm(order.pointsDiscount)}` });
  rows.push({ t: "total", left: "Total", right: rm(order.payable) });
  rows.push({ t: "pair", left: "Payment", right: paymentLabel(order) });
  if (order.note) rows.push({ t: "text", label: "Note", text: order.note });
  rows.push({ t: "rule" });
  rows.push({ t: "center", text: "Thank you!" });
  rows.push({ t: "center", text: "Ordered on orderlah.my" });
  return rows;
}

export function receiptFileName(order: Order): string {
  return `orderlah-${order.code.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
}

// ---------------------------------------------------------------- PDF

const PT_PER_MM = 72 / 25.4;

/** The standard PDF fonts only cover WinAnsi; swap what they cannot draw. */
function ansi(text: string): string {
  return text
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[  ]/g, " ")
    .replace(/[^\x20-\x7e\xa1-\xff]/g, "?");
}

/** Builds the receipt as a PDF in the chosen paper size. */
export async function receiptPdf(rows: ReceiptRow[], size: PaperSize): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const paper = PAPER[size];
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(paper.thermal ? StandardFonts.Courier : StandardFonts.Helvetica);
  const bold = await doc.embedFont(paper.thermal ? StandardFonts.CourierBold : StandardFonts.HelveticaBold);
  type Font = typeof regular;

  const width = paper.widthMm * PT_PER_MM;
  const margin = paper.marginMm * PT_PER_MM;
  const inner = width - margin * 2;
  // Thermal: about 32 columns on 58 mm and 42 on 80 mm, like a real printer.
  const base = paper.thermal ? inner / ((size === "58" ? 32 : 42) * 0.6) : 10;
  const titleSize = base * (paper.thermal ? 1.35 : 1.8);
  const totalSize = base * (paper.thermal ? 1.2 : 1.4);
  const lineGap = 1.35;
  const ink = rgb(0, 0, 0);
  const mute = rgb(0.35, 0.35, 0.35);

  const wrap = (text: string, font: Font, fontSize: number, maxWidth: number): string[] => {
    const lines: string[] = [];
    for (const paragraph of ansi(text).split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, fontSize) <= maxWidth) { line = next; continue; }
        if (line) lines.push(line);
        // A single word wider than the line is cut by characters.
        let rest = word;
        while (font.widthOfTextAtSize(rest, fontSize) > maxWidth && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), fontSize) > maxWidth) cut--;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  };

  // Lay out first, so thermal pages can be exactly as long as the receipt.
  type Draw = { text: string; x: number; y: number; font: Font; size: number; color?: typeof ink } | { rule: true; y: number };
  const draws: Draw[] = [];
  let y = 0;
  const line = (fontSize: number) => { y += fontSize * lineGap; return y; };
  const left = (text: string, font: Font, fontSize: number, color = ink, indent = 0) =>
    draws.push({ text, x: margin + indent, y: line(fontSize), font, size: fontSize, color });

  const pair = (l: string, r: string, font: Font, fontSize: number) => {
    const right = ansi(r);
    const rightWidth = font.widthOfTextAtSize(right, fontSize);
    const gap = font.widthOfTextAtSize("  ", fontSize);
    const leftLines = wrap(l, font, fontSize, Math.max(inner - rightWidth - gap, inner * 0.35));
    if (rightWidth + gap + font.widthOfTextAtSize(leftLines[0] ?? "", fontSize) > inner) {
      // Too long for one line: label on its own line, value right-aligned below.
      leftLines.forEach((t) => left(t, font, fontSize));
      for (const t of wrap(r, font, fontSize, inner)) draws.push({ text: t, x: margin + inner - font.widthOfTextAtSize(t, fontSize), y: line(fontSize), font, size: fontSize });
      return;
    }
    leftLines.forEach((t, i) => {
      const at = line(fontSize);
      draws.push({ text: t, x: margin, y: at, font, size: fontSize });
      if (i === 0) draws.push({ text: right, x: margin + inner - rightWidth, y: at, font, size: fontSize });
    });
  };

  y = margin * 0.6;
  for (const row of rows) {
    switch (row.t) {
      case "title":
        for (const t of wrap(row.text, bold, titleSize, inner)) draws.push({ text: t, x: margin + (inner - bold.widthOfTextAtSize(t, titleSize)) / 2, y: line(titleSize), font: bold, size: titleSize });
        y += base * 0.2;
        break;
      case "center":
        for (const t of wrap(row.text, regular, base, inner)) draws.push({ text: t, x: margin + (inner - regular.widthOfTextAtSize(t, base)) / 2, y: line(base), font: regular, size: base });
        break;
      case "pair":
        pair(row.left, row.right, row.strong ? bold : regular, base);
        break;
      case "total":
        y += base * 0.2;
        pair(row.left, row.right, bold, totalSize);
        y += base * 0.2;
        break;
      case "item": {
        const qty = `${row.qty}x `;
        const indent = bold.widthOfTextAtSize(qty, base);
        const amountWidth = regular.widthOfTextAtSize(row.amount, base);
        const names = wrap(row.name, bold, base, inner - indent - amountWidth - regular.widthOfTextAtSize("  ", base));
        names.forEach((t, i) => {
          const at = line(base);
          if (i === 0) {
            draws.push({ text: qty, x: margin, y: at, font: bold, size: base });
            draws.push({ text: row.amount, x: margin + inner - amountWidth, y: at, font: regular, size: base });
          }
          draws.push({ text: t, x: margin + indent, y: at, font: bold, size: base });
        });
        for (const pick of row.picks) for (const t of wrap(pick, regular, base, inner - indent)) left(t, regular, base, ink, indent);
        if (row.note) for (const t of wrap(row.note, regular, base * 0.92, inner - indent)) left(t, regular, base * 0.92, mute, indent);
        break;
      }
      case "text":
        left(`${row.label}:`, bold, base);
        for (const t of wrap(row.text, regular, base, inner)) left(t, regular, base);
        break;
      case "rule":
        y += base * 0.5;
        draws.push({ rule: true, y });
        y += base * 0.3;
        break;
    }
  }
  y += margin;

  const height = paper.thermal ? y : A5_HEIGHT_MM * PT_PER_MM;
  const pageHeight = height;
  let page = doc.addPage([width, pageHeight]);
  let offset = 0;
  for (const d of draws) {
    // A5 receipts longer than one sheet continue on the next page.
    if (!paper.thermal && d.y - offset > pageHeight - margin) {
      page = doc.addPage([width, pageHeight]);
      offset = d.y - margin - base;
    }
    const top = pageHeight - (d.y - offset);
    if ("rule" in d) {
      page.drawLine({ start: { x: margin, y: top }, end: { x: width - margin, y: top }, thickness: 0.6, color: ink, dashArray: paper.thermal ? [2, 2] : undefined });
    } else {
      page.drawText(d.text, { x: d.x, y: top, font: d.font, size: d.size, color: d.color ?? ink });
    }
  }
  doc.setTitle(ansi(rows[0]?.t === "title" ? `Receipt ${rows[0].text}` : "Receipt"));
  doc.setCreator("orderlah.my");
  return doc.save();
}

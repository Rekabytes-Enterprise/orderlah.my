"use client";
import { Coffee } from "lucide-react";
import { useState } from "react";

/** Image with a soft placeholder when the source is missing or broken. */
export function Img({ src, alt, className = "", iconSize = 28 }: { src: string | null; alt: string; className?: string; iconSize?: number }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className={`flex items-center justify-center bg-gradient-to-br from-brand-50 to-stone-100 text-brand-200 ${className}`} aria-label={alt} role="img">
        <Coffee size={iconSize} strokeWidth={1.5} />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} className={`object-cover ${className}`} />;
}

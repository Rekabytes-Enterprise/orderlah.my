"use client";
import { useState } from "react";
import { Settings, X } from "lucide-react";
import { AlertToggle } from "./AlertBell";

/** The Settings button on the Profile card; opens the device settings as a
 *  modal so the profile page stays the single landing spot. */
export function ProfileSettings() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-ghost shrink-0">
        <Settings size={16} /> Settings
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4 animate-fade" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-float" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-extrabold">Settings</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close settings" className="grid h-8 w-8 place-items-center rounded-full bg-stone-100 hover:bg-stone-200">
                <X size={16} />
              </button>
            </div>
            <AlertToggle />
          </div>
        </div>
      )}
    </>
  );
}

import { WifiOff } from "lucide-react";

export const metadata = { title: "Offline" };

export default function Offline() {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center px-6 pt-28 text-center">
      <span className="grid h-24 w-24 place-items-center rounded-full bg-brand-50 text-brand-500"><WifiOff size={40} strokeWidth={1.6} /></span>
      <h1 className="mt-6 text-xl font-extrabold">You are offline</h1>
      <p className="mt-2 text-mute">Your basket is saved. Reconnect to browse menus and place your order.</p>
    </main>
  );
}

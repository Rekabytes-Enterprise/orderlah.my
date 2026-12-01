import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center px-6 pt-28 text-center">
      <p className="text-6xl font-extrabold text-brand-500">404</p>
      <h1 className="mt-4 text-xl font-extrabold">We could not find that page</h1>
      <p className="mt-2 text-mute">The cafe or item may have moved.</p>
      <Link href="/" className="btn-primary mt-8 px-8">Back to home</Link>
    </main>
  );
}

"use client";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center px-6 pt-28 text-center">
      <h1 className="text-xl font-extrabold">Something went wrong</h1>
      <p className="mt-2 text-mute">{error.message || "Please try again."}</p>
      <button onClick={reset} className="btn-primary mt-8 px-8">Try again</button>
    </main>
  );
}

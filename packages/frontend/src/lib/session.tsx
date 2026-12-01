"use client";
import { createContext, useContext } from "react";

type Session = { signedIn: boolean; rekaWeb: boolean };

const SessionContext = createContext<Session>({ signedIn: false, rekaWeb: false });

/** Server-rendered session flags for the client components that gate actions. */
export function SessionProvider({ value, children }: { value: Session; children: React.ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

/** True when the app must require a Reka Bytes session before ordering. */
export function useLoginRequired() {
  const { signedIn, rekaWeb } = useSession();
  return rekaWeb && !signedIn;
}

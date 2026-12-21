import { createContext, useContext, type ReactNode } from "react";
import { mockBackend } from "./mock";
import type { Backend } from "./types";

export type { Backend } from "./types";

const BackendContext = createContext<Backend>(mockBackend);

// Swap the mock for the server here when it's wired up.
export function BackendProvider({ backend = mockBackend, children }: { backend?: Backend; children: ReactNode }) {
  return <BackendContext.Provider value={backend}>{children}</BackendContext.Provider>;
}

export const useBackend = () => useContext(BackendContext);

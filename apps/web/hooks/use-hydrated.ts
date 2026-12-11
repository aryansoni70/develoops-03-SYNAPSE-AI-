import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/** False while the server HTML hydrates, true after: for UI that only the client can know. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

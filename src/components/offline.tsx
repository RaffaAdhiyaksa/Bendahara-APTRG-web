"use client";
import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  addEventListener("online", cb); addEventListener("offline", cb);
  return () => { removeEventListener("online", cb); removeEventListener("offline", cb); };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
export function OfflineBar() {
  if (useOnline()) return null;
  return <p role="status" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-wait-bg px-4 py-2 text-sm font-medium text-wait"><WifiOff size={16} aria-hidden />Kamu sedang offline. Isian tetap ada, kirim lagi setelah tersambung.</p>;
}

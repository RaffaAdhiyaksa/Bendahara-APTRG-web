import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { AppError } from "./http";
import { sessionClient } from "./supabase";

export type Staff = { id: string; name: string; username: string; role: "B1" | "B2" | "LIHAT"; permissions: string[]; mfa: "tidak_ada" | "perlu_kode" | "terverifikasi" };

export const getStaff = cache(async (): Promise<Staff | null> => {
  const db = await sessionClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data: p } = await db.from("profiles").select("username, display_name, role, active").eq("user_id", user.id).maybeSingle();
  if (!p?.active) return null;
  const [{ data: perms }, { data: aal }] = await Promise.all([
    db.from("role_permissions").select("permission").eq("role", p.role), db.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  return {
    id: user.id, name: p.display_name, username: p.username, role: p.role, permissions: (perms ?? []).map((x) => x.permission),
    mfa: aal?.currentLevel === "aal2" ? "terverifikasi" : aal?.nextLevel === "aal2" ? "perlu_kode" : "tidak_ada",
  };
});
export async function requireStaffPage(): Promise<Staff> {
  return (await getStaff()) ?? redirect("/masuk");
}
/** Untuk tindakan milik semua bendahara. Akun tanpa satu pun hak, yaitu peran lihat saja, ditolak. */
export async function requireTreasurer(): Promise<Staff> {
  const s = await requireStaff();
  if (!s.permissions.length) throw new AppError("TIDAK_BERWENANG", "Akunmu hanya bisa melihat.", 403);
  return s;
}
export async function requireStaff(permission?: string): Promise<Staff> {
  const s = await getStaff();
  if (!s) throw new AppError("SESI_BERAKHIR", "Sesi berakhir. Masuk lagi.", 401);
  if (permission && !s.permissions.includes(permission)) throw new AppError("TIDAK_BERWENANG", "Akun kamu tidak punya hak untuk tindakan ini.", 403);
  return s;
}

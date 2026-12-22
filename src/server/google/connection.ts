import "server-only";
import { decrypt, encrypt } from "../crypto";
import { env } from "../env";
import { serviceClient } from "../supabase";
import { exchangeToken, GoogleApi, GoogleError, SCOPE_MASTERAN } from "./api";

export const GOOGLE_CONTEXT = "google-refresh";
export type Connection = { refresh_cipher: string; scopes: string; account_email: string; spreadsheet_id: string | null; root_folder_id: string | null; connected_at: string };
export const googleConfigured = () => !!(env().GOOGLE_CLIENT_ID && env().GOOGLE_CLIENT_SECRET);
export const redirectUri = () => new URL("/api/google/callback", env().APP_URL).toString();

export async function getConnection(): Promise<Connection | null> {
  return (await serviceClient().from("google_connection").select("*").maybeSingle()).data;
}
export async function saveConnection(refreshToken: string, scopes: string, email: string) {
  const { error } = await serviceClient().from("google_connection").upsert({ id: true, refresh_cipher: encrypt(refreshToken, GOOGLE_CONTEXT), scopes, account_email: email, connected_at: new Date().toISOString() });
  if (error) throw new Error("Gagal menyimpan koneksi Google");
}
export function googleApi(c: Connection): GoogleApi {
  let token: Promise<string> | undefined;
  return new GoogleApi(() => (token ??= exchangeToken({
    grant_type: "refresh_token", refresh_token: decrypt(c.refresh_cipher, GOOGLE_CONTEXT), client_id: env().GOOGLE_CLIENT_ID ?? "", client_secret: env().GOOGLE_CLIENT_SECRET ?? "",
  }).then((t) => t.access_token)));
}
export const canReadMasteran = (c: Connection | null) => !!c && !!env().GOOGLE_MASTERAN_ID && c.scopes.split(" ").includes(SCOPE_MASTERAN);

/** Data keuangan hanya boleh masuk file yang tidak dibagikan ke publik atau satu domain. */
export async function assertPrivate(api: GoogleApi, id: string) {
  const open = (await api.permissions(id)).filter((p) => p.type === "anyone" || p.type === "domain");
  if (open.length) throw new GoogleError("Tujuan staging tidak privat. Cabut akses link di Google Drive dulu.", 403);
}

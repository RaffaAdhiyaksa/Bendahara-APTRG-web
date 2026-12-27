import "server-only";
import { must } from "./http";
import { notaReady } from "./nota";
import { serviceClient } from "./supabase";

/** Data acuan yang boleh dilihat tamu. */
export async function publicConfig() {
  const db = serviceClient();
  const [teams, period, settings] = await Promise.all([
    must(db.from("teams").select("id, name").eq("active", true).order("position")), must(db.from("periods").select("label").eq("active", true).single()),
    must(db.from("settings").select("late_policy").single()),
  ]);
  return { teams: teams as { id: string; name: string }[], period: period.label as string, latePolicy: settings.late_policy as string | null, nota: notaReady() };
}

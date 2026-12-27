import type { Metadata } from "next";
import { MfaSetup } from "@/components/mfa";
import { PushCard } from "@/components/push";
import { ActionDialog } from "@/components/staff-client";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { daysBetween, PERMISSION, ROLE, STORAGE_LIMIT, type StorageUsage, waktu, wibDate } from "@/lib/domain";
import { must } from "@/server/http";
import { pushKey } from "@/server/push";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Pengaturan" };
export default async function Page() {
  const staff = await requireStaffPage();
  const can = staff.permissions.includes("konfigurasi");
  const db = await sessionClient();
  const [s, teams, people, perms] = await Promise.all([
    must(db.from("settings").select("*").single()), must(db.from("teams").select("*").order("position")),
    must(db.from("profiles").select("user_id, username, display_name, role, active").order("role")), must(db.from("role_permissions").select("role, permission")),
  ]);
  const usage: StorageUsage = await must(db.rpc("storage_usage"));
  const has = (r: string, p: string) => perms.some((x) => x.role === r && x.permission === p);
  return (
    <>
      <PageTitle>Pengaturan</PageTitle>
      <div className="space-y-5">
        <Card id="mfa" title="Keamanan akunmu"><MfaSetup state={staff.mfa} /></Card>
        {staff.role !== "LIHAT" && <PushCard publicKey={pushKey()} staff />}
        <Card title="Pengajuan dan pembayaran" action={can && <ActionDialog action="settings" label="Ubah" title="Ubah pengaturan" fields={[
          { name: "p_wa", label: "WhatsApp bendahara", value: s.treasurer_wa ?? "", optional: true, hint: "Tujuan tombol WhatsApp di tanda terima. Pastikan pemilik nomornya setuju." }, { name: "p_late_policy", label: "Kebijakan keterlambatan", type: "textarea", value: s.late_policy ?? "", optional: true, hint: "Teks ini tampil ke pemohon yang terlambat." },
          { name: "p_mfa", label: "Wajibkan MFA untuk semua tindakan sensitif", type: "checkbox", value: s.mfa_required }, { name: "p_form_b1", label: "Aktifkan mode form bukti transfer B1", type: "checkbox", value: s.form_b1_enabled }]} />}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-body">WhatsApp bendahara</dt><dd className="tabular font-semibold">{s.treasurer_wa ? `+${s.treasurer_wa}` : "Belum diatur"}</dd></div><div><dt className="text-body">MFA untuk semua</dt><dd className="font-semibold">{s.mfa_required ? "Wajib" : "Tidak wajib"}</dd></div>
            <div><dt className="text-body">Kebijakan keterlambatan</dt><dd className="font-semibold">{s.late_policy ?? "Belum ditulis"}</dd></div><div><dt className="text-body">Mode form B1</dt><dd className="font-semibold">{s.form_b1_enabled ? "Aktif" : "Nonaktif"}</dd></div></dl>
          {!s.treasurer_wa && <div className="mt-4"><Notice tone="tunggu">Tombol WhatsApp belum muncul di tanda terima sampai nomornya diisi.</Notice></div>}
        </Card>
        <Card title="Tim dan divisi" action={can && <ActionDialog action="team" label="Tambah tim" title="Tambah tim" args={{ p_id: null }} fields={[{ name: "p_name", label: "Nama tim" }, { name: "p_position", label: "Urutan", type: "number", value: teams.length + 1 }, { name: "p_active", label: "Aktif", type: "checkbox", value: true }]} />}>
          <ul className="divide-y divide-line">{teams.map((t) => <li key={t.id} className="flex min-h-14 items-center justify-between gap-3 py-1.5"><span><span className="font-semibold">{t.name}</span> {!t.active && <Badge tone="netral">Nonaktif</Badge>}</span>{can && <ActionDialog action="team" label={<>Ubah<span className="sr-only"> {t.name}</span></>} title={`Ubah ${t.name}`} args={{ p_id: t.id }} fields={[{ name: "p_name", label: "Nama tim", value: t.name }, { name: "p_position", label: "Urutan", type: "number", value: t.position }, { name: "p_active", label: "Aktif", type: "checkbox", value: t.active }]} variant="halus" />}</li>)}</ul>
        </Card>
        <Card title="Penyimpanan bukti">
          <p className="tabular font-semibold">{(usage.bytes / 1024 ** 2).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB dari 1 GB terpakai</p>
          <progress className="mt-2 h-2 w-full accent-primary" aria-label="Penyimpanan terpakai" max={STORAGE_LIMIT} value={usage.bytes} />
          <p className="mt-2 text-sm text-body">{usage.files ? `${usage.files} berkas, rata-rata ${Math.ceil(usage.bytes / usage.files / 1024)} KB. Dengan ukuran segini masih muat sekitar ${Math.max(0, Math.floor((STORAGE_LIMIT - usage.bytes) / (usage.bytes / usage.files))).toLocaleString("id-ID")} berkas lagi.` : "Belum ada berkas. Foto dikecilkan otomatis sebelum disimpan."}</p>
          <p className="mt-2 text-sm text-body">{s.cleaned_at ? `Pembersihan otomatis terakhir ${waktu(s.cleaned_at)}.` : "Pembersihan otomatis jalan tiap malam. Waktu terakhirnya muncul di sini."}</p>
          {s.cleaned_at && daysBetween(wibDate(new Date(s.cleaned_at)), wibDate()) > 3 && <div className="mt-3"><Notice tone="tunggu" title="Pembersihan otomatis berhenti">Sudah lebih dari 3 hari tidak jalan. Kabari pengelola web.</Notice></div>}
        </Card>
        <Card title="Akun dan hak akses">
          <ul className="mb-6 divide-y divide-line text-sm">{people.map((p) => <li key={p.user_id} className="flex items-center justify-between gap-3 py-3 first:pt-0"><span><span className="block font-semibold">{p.display_name}</span><span className="text-body">{p.username}</span></span><span className="flex flex-wrap justify-end gap-2"><Badge tone="info">{ROLE[p.role]}</Badge>{!p.active && <Badge tone="netral">Nonaktif</Badge>}</span></li>)}</ul>
          <ul className="divide-y divide-line text-sm">{Object.entries(PERMISSION).map(([p, l]) => <li key={p} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-semibold">{l}</span><span className="flex gap-2">{(["B1", "B2"] as const).map((r) => can
            ? <ActionDialog key={r} action="permission" label={<><span className="sr-only">{l}, </span>{r}: {has(r, p) ? "ya" : "tidak"}</>} title={has(r, p) ? `Cabut hak ${r}?` : `Beri hak ke ${r}?`} description={l} args={{ p_role: r, p_permission: p, p_enabled: !has(r, p) }} submit={has(r, p) ? "Cabut" : "Beri"} variant={has(r, p) ? "gelap" : "garis"} /> : <Badge key={r} tone={has(r, p) ? "baik" : "netral"}>{r}: {has(r, p) ? "ya" : "tidak"}</Badge>)}</span></li>)}</ul>
          <p className="mt-4 text-sm text-body">Akun baru dibuat pengelola lewat perintah undangan. Tidak ada pendaftaran publik.</p>
        </Card>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { IntegrationActions } from "@/components/integration";
import { Badge, buttonClass, Card, Notice, PageTitle } from "@/components/ui";
import { SYNC, waktu } from "@/lib/domain";
import { env } from "@/server/env";
import { canReadMasteran, getConnection, googleConfigured } from "@/server/google/connection";
import { must } from "@/server/http";
import { notaReady } from "@/server/nota";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Integrasi" };
const HASIL: Record<string, ["baik" | "buruk", string]> = {
  terhubung: ["baik", "Google terhubung. Lanjutkan dengan Siapkan staging."], dibatalkan: ["buruk", "Penghubungan dibatalkan atau kedaluwarsa. Coba lagi."], ditolak: ["buruk", "Akunmu tidak punya hak konfigurasi."],
  "tanpa-izin": ["buruk", "Google tidak memberi izin yang dibutuhkan. Hubungkan ulang dan setujui semua izinnya."], "akun-salah": ["buruk", "Akun Google itu bukan akun keuangan yang ditentukan."], gagal: ["buruk", "Google menolak penghubungan. Coba lagi."],
};
export default async function Page({ searchParams }: { searchParams: Promise<{ hasil?: string }> }) {
  const staff = await requireStaffPage();
  const [c, jobs] = await Promise.all([getConnection(), must((await sessionClient()).from("outbox").select("kind, status, last_error, synced_at").order("synced_at", { ascending: false, nullsFirst: false }).limit(1000))]);
  const hasil = HASIL[(await searchParams).hasil ?? ""];
  const count = (s: string) => jobs.filter((j) => j.status === s).length;
  const ready = !!(c?.spreadsheet_id && c.root_folder_id), manage = staff.permissions.includes("konfigurasi"), masteran = canReadMasteran(c);
  const errors = [...new Set(jobs.map((j) => j.last_error).filter(Boolean))].slice(0, 5);
  return (
    <>
      <PageTitle sub="Aplikasi ini sumber datanya. Google hanya menerima salinan.">Integrasi</PageTitle>
      <div className="space-y-5">
        {hasil && <Notice tone={hasil[0]}>{hasil[1]}</Notice>}
        <Card title="Staging Sheets dan Drive" action={ready ? <Badge tone="baik">Terhubung</Badge> : <Badge tone="tunggu">{c ? "Staging belum disiapkan" : "Belum terhubung"}</Badge>}>
          <div className="space-y-5">
            {c ? <p className="text-sm">Akun <strong>{c.account_email}</strong>, terhubung {waktu(c.connected_at)}.</p>
              : <p className="text-sm text-body">Setelah terhubung, aplikasi membuat spreadsheet dan folder Drive privat miliknya sendiri. Aplikasi hanya bisa mengubah file buatannya, bukan Masteran atau file lain.</p>}
            {ready && <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold"><a className="inline-flex min-h-11 items-center underline underline-offset-4" target="_blank" rel="noopener noreferrer" href={`https://docs.google.com/spreadsheets/d/${c!.spreadsheet_id}`}>Buka spreadsheet staging</a><a className="inline-flex min-h-11 items-center underline underline-offset-4" target="_blank" rel="noopener noreferrer" href={`https://drive.google.com/drive/folders/${c!.root_folder_id}`}>Buka folder bukti</a></p>}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{(["MENUNGGU", "DIKERJAKAN", "SELESAI", "GAGAL"] as const).map((s) => <div key={s} className="rounded-xl bg-canvas px-4 py-3"><dt className="text-sm text-body">{SYNC[s]!.label}</dt><dd className="tabular font-display text-2xl font-bold">{count(s)}</dd></div>)}</dl>
            <p className="text-sm text-body">Terakhir tersinkron: {jobs[0]?.synced_at ? waktu(jobs[0].synced_at) : "belum pernah"}.</p>
            {errors.length > 0 && <Notice tone="buruk" title="Penyebab kegagalan terakhir">{errors.join(". ")}</Notice>}
            {!c && manage && (googleConfigured() ? <a href="/api/google/hubungkan" className={buttonClass()}>Hubungkan Google</a> : <Notice tone="tunggu">Kredensial OAuth Google belum diisi di server. Langkahnya ada di docs/INTEGRASI-GOOGLE.md.</Notice>)}
            {staff.permissions.length > 0 && <IntegrationActions connected={!!c} ready={ready} masteran={masteran} manage={manage} pay={staff.permissions.includes("bayar")} />}
          </div>
        </Card>
        <Card title="Masteran lama" action={<Badge tone="tunggu">Menunggu integrasi Masteran</Badge>}>
          <div className="space-y-4 text-sm"><p>Aplikasi tidak menulis ke Masteran. Menulis lewat API tidak menjalankan proses Google Forms, jadi jalurnya baru dibuka setelah script dan trigger lama diperiksa pemiliknya.</p>
            {c && !masteran && manage && (env().GOOGLE_MASTERAN_ID ? <a href="/api/google/hubungkan?masteran=1" className={buttonClass("garis")}>Beri izin baca Masteran</a> : <p className="text-body">Isi GOOGLE_MASTERAN_ID di server untuk mengaktifkan mode baca.</p>)}{masteran && <p>Izin baca aktif. Hanya tab Form_Bendahara1 yang dibaca, untuk transaksi yang memilih mode form B1.</p>}</div>
        </Card>
        <Card title="Pembaca nota (AI)" action={notaReady() ? <Badge tone="baik">Aktif</Badge> : <Badge tone="tunggu">Belum terhubung</Badge>}><p className="text-sm">Mengisi daftar barang dari foto nota, lalu membandingkannya untuk peninjau. {notaReady() ? "Fotonya dikirim ke layanan AI hanya saat tombolnya ditekan, paling banyak 300 foto sehari." : "Tombolnya baru muncul setelah model AI dipilih di server. Langkahnya ada di docs/DEPLOY.md."}</p></Card>
        <Card title="Transfer otomatis" action={<Badge tone="netral">Nonaktif</Badge>}><p className="text-sm">Semua transfer dilakukan manual di aplikasi bank. Kerangka payout hanya diuji dengan simulator dan tidak terpasang di aplikasi ini.</p></Card>
      </div>
    </>
  );
}

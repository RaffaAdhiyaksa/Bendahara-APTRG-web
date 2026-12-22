"use client";
import { Button, Card } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main id="isi" className="mx-auto max-w-lg px-4 py-20"><Card title="Halaman ini gagal dimuat"><p className="mb-5 text-body">Datamu tidak berubah. Periksa koneksi, lalu coba lagi.</p><Button onClick={reset}>Coba lagi</Button></Card></main>;
}

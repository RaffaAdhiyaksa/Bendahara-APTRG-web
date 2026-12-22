import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";

export default function NotFound() {
  return <main id="isi" className="mx-auto max-w-lg px-4 py-20"><Card title="Halaman tidak ditemukan"><p className="mb-5 text-body">Alamatnya salah atau datanya sudah tidak ada.</p><Link href="/" className={buttonClass()}>Ke form pengajuan</Link></Card></main>;
}

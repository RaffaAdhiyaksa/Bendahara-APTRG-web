#!/usr/bin/env bash
# Cadangkan database Supabase ke satu berkas. Jalankan: SUPABASE_DB_URL=... bash scripts/cadangkan.sh
# Hasilnya berisi data pribadi dan rekening terenkripsi. Simpan terpisah dari ACCOUNT_ENC_KEY.
set -euo pipefail
: "${SUPABASE_DB_URL:?Isi SUPABASE_DB_URL dengan connection string database}"
mkdir -p backup
OUT="backup/aptrg-$(date -u +%Y%m%dT%H%M%SZ).dump"
MSYS_NO_PATHCONV=1 docker run --rm --entrypoint "" -e SUPABASE_DB_URL public.ecr.aws/supabase/postgres:17.12.0.009 \
  sh -c 'pg_dump "$SUPABASE_DB_URL" -Fc --no-owner --schema=public --schema=app --schema=auth' > "$OUT"
[ -s "$OUT" ] || { echo "Cadangan kosong"; exit 1; }
echo "$OUT"

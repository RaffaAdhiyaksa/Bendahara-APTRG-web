process.loadEnvFile(".env.local");
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.SUPABASE_URL!).hostname)) throw new Error("Tes ini hanya untuk Supabase lokal.");

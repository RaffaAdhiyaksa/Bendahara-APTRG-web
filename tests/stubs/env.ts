// Nilai uji saja, bukan rahasia.
Object.assign(process.env, {
  APP_URL: "http://localhost:3000", SUPABASE_URL: "http://127.0.0.1:1", SUPABASE_ANON_KEY: "x".repeat(24), SUPABASE_SERVICE_ROLE_KEY: "x".repeat(24),
  ACCOUNT_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), TOKEN_SECRET: Buffer.alloc(32, 2).toString("base64"),
});

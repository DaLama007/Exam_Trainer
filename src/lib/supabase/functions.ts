export function getSupabaseFunctionsBaseUrl() {
  // Prefer an explicit functions base URL if provided, otherwise fall back
  // to the public Supabase URL. This makes it easy to override the
  // functions endpoint via a .env file (e.g. NEXT_PUBLIC_SUPABASE_FUNCTIONS_BASE_URL).
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_FUNCTIONS_BASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return baseUrl.replace(/\/$/, '');
}

import { createClient } from '@supabase/supabase-js';
import { encryptSecret } from '@/lib/server/encryption';

export async function POST(request: Request) {
  const authHeader = request.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';

  if (!token) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server configuration missing', { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    return new Response('Unauthorized', { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { apiKey?: string };
  const value = String(body.apiKey ?? '').trim();
  if (!value) {
    return new Response('Missing apiKey', { status: 400 });
  }

  const encryptedKey = await encryptSecret(value, process.env.API_KEY_ENCRYPTION_SECRET ?? '');

  const upsertResult = await supabase.from('api_keys').upsert({
    user_id: userResult.user.id,
    encrypted_key: encryptedKey,
    updated_at: new Date().toISOString()
  });

  if (upsertResult.error) {
    return new Response(upsertResult.error.message, { status: 500 });
  }

  return Response.json({ ok: true });
}

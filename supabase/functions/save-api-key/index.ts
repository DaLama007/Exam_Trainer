import { createServiceClient } from '../_shared/supabase.ts';
import { encryptSecret } from '../_shared/crypto.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';

Deno.serve(async (request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';

  if (!token) {
    return new Response('Unauthorized', { status: 401, headers: corsHeaders });
  }

  const supabase = createServiceClient();
  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    return new Response('Unauthorized', { status: 401, headers: corsHeaders });
  }

  const { apiKey } = await request.json();
  const value = String(apiKey ?? '').trim();
  if (!value) {
    return new Response('Missing apiKey', { status: 400, headers: corsHeaders });
  }

  const encryptedKey = await encryptSecret(value, Deno.env.get('API_KEY_ENCRYPTION_SECRET') ?? '');

  const upsertResult = await supabase.from('api_keys').upsert({
    user_id: userResult.user.id,
    encrypted_key: encryptedKey,
    updated_at: new Date().toISOString()
  });

  if (upsertResult.error) {
    return new Response(upsertResult.error.message, { status: 500, headers: corsHeaders });
  }

  return Response.json({ ok: true }, { headers: corsHeaders });
});
import { createClient } from '@supabase/supabase-js';
import {
  generateSystemIndexMarkdown,
  createDefaultSystemArchitecture,
  saveSystemIndexToDatabase,
  loadSystemIndexFromDatabase,
} from '@/lib/indexing/system-index-generator';

export async function GET(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server configuration missing', { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  try {
    // Try to load cached index from database
    const cached = await loadSystemIndexFromDatabase(supabase);
    if (cached) {
      return new Response(cached, {
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': 'public, max-age=3600', // Cache for 1 hour
          'X-Source': 'cached',
        },
      });
    }

    // Generate fresh index
    const architecture = createDefaultSystemArchitecture();
    const markdown = generateSystemIndexMarkdown(architecture);

    // Save to database for caching
    await saveSystemIndexToDatabase(supabase, markdown);

    return new Response(markdown, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Source': 'generated',
      },
    });
  } catch (error) {
    console.error('System index generation failed:', error);
    return new Response(`System index generation failed: ${String(error)}`, { status: 500 });
  }
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server configuration missing', { status: 500 });
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';

  if (!token) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // Verify admin
  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    return new Response('Unauthorized', { status: 401 });
  }

  const { data: profile } = await supabase
    .from('users')
    .select('is_admin')
    .eq('id', userResult.user.id)
    .single();

  if (!profile?.is_admin) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    // Regenerate system index
    const architecture = createDefaultSystemArchitecture();
    const markdown = generateSystemIndexMarkdown(architecture);

    // Save to database
    await saveSystemIndexToDatabase(supabase, markdown);

    return Response.json({
      success: true,
      message: 'System index regenerated',
      timestamp: new Date().toISOString(),
      contentLength: markdown.length,
    });
  } catch (error) {
    console.error('System index regeneration failed:', error);
    return new Response(`System index regeneration failed: ${String(error)}`, { status: 500 });
  }
}

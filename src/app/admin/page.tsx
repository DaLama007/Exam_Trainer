import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { DocumentManager } from '@/components/DocumentManager';

export default async function AdminPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    redirect('/login');
  }

  const { data: profile } = await supabase.from('users').select('is_admin').eq('id', data.user.id).single();

  if (!profile?.is_admin) {
    redirect('/dashboard');
  }

  const { data: subjects } = await supabase.from('subjects').select('id, name').order('sort_order', { ascending: true });

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-6 py-10">
      <h1 className="text-4xl font-semibold text-ink-900">Admin Dashboard</h1>
      <p className="mt-2 text-slate-600">Manage subject knowledge, exams, and retrieval content.</p>
      <div className="mt-8 space-y-6">
        {subjects?.map((subject) => (
          <DocumentManager key={subject.id} subject={subject} />
        ))}
      </div>
    </main>
  );
}
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { subjects } from '@/lib/subjects';
import { SubjectCard } from '@/components/SubjectCard';
import { APIKeyForm } from '@/components/APIKeyForm';

export default async function DashboardPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    redirect('/login');
  }

  const { data: subjectRows } = await supabase.from('subjects').select('id, name, system_prompt').order('sort_order', { ascending: true });
  const { data: profile } = await supabase.from('users').select('is_admin').eq('id', data.user.id).single();

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-6 py-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold text-ink-900">Subject Dashboard</h1>
          <p className="mt-2 text-slate-600">Choose a workspace. Each subject keeps separate memory and context.</p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/admin" className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-ink-800">Admin</Link>
          <Link href="/login" className="rounded-2xl bg-ink-800 px-4 py-3 text-sm font-medium text-white">Account</Link>
        </div>
      </div>

      <div className="mt-8 rounded-3xl border border-amber-200 bg-amber-50/50 p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-amber-900">⚙️ Setup Required</h2>
        <p className="mt-2 text-sm text-amber-800">Add your OpenRouter API key to enable AI chat across all subjects. Your key is encrypted and never exposed.</p>
        <div className="mt-4">
          <APIKeyForm />
        </div>
      </div>

      <section className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {(subjectRows ?? subjects.map((subjectId) => ({ id: subjectId, name: subjectId, system_prompt: '' }))).map((subject) => (
          <SubjectCard key={subject.id} subject={subject} />
        ))}
      </section>

      <p className="mt-8 text-sm text-slate-600">{profile?.is_admin ? 'You can manage documents in the admin dashboard.' : 'Ask an admin to upload subject documents and exams.'}</p>
    </main>
  );
}
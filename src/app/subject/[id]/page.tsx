import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ChatWindow } from '@/components/ChatWindow';

export default async function SubjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    redirect('/login');
  }

  const { data: subject } = await supabase.from('subjects').select('id, name, system_prompt').eq('id', id).single();

  if (!subject) {
    redirect('/dashboard');
  }

  const { data: chat } = await supabase.from('chats').select('id').eq('user_id', data.user.id).eq('subject_id', id).maybeSingle();

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-6 py-8">
      <ChatWindow subject={subject} chatId={chat?.id ?? null} />
    </main>
  );
}
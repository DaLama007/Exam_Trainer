import Link from 'next/link';
import { cn } from '@/lib/utils';

export function SubjectCard({ subject }: { subject: { id: string; name: string; system_prompt?: string } }) {
  return (
    <Link href={`/subject/${subject.id}`} className={cn('group rounded-3xl border border-slate-200 bg-white/90 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-glow')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.28em] text-slate-500">Subject</p>
          <h2 className="mt-2 text-2xl font-semibold text-ink-900">{subject.name}</h2>
        </div>
        <div className="rounded-full bg-ink-100 px-3 py-1 text-xs font-medium text-ink-700">Open</div>
      </div>
      <p className="mt-4 text-sm leading-6 text-slate-600">Persistent memory, curated documents, and subject-specific context.</p>
    </Link>
  );
}
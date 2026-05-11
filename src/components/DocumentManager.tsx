"use client";

import { useEffect, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseFunctionsBaseUrl } from '@/lib/supabase/functions';

export function DocumentManager({ subject }: { subject: { id: string; name: string } }) {
  const supabase = createSupabaseBrowserClient();
  const [documents, setDocuments] = useState<Array<{ id: string; title: string; type: string; tags: string[] }>>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [docType, setDocType] = useState('lesson');
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    async function load() {
      const { data } = await supabase.from('documents').select('id, title, type, tags').eq('subject_id', subject.id).order('created_at', { ascending: false });
      setDocuments((data ?? []) as Array<{ id: string; title: string; type: string; tags: string[] }>);
    }
    void load();
  }, [subject.id, supabase]);

  const saveDocument = async () => {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return;

    const formData = new FormData();
    formData.append('subjectId', subject.id);
    formData.append('title', title || file?.name || 'Untitled document');
    formData.append('type', docType);
    formData.append('tags', JSON.stringify([docType]));
    formData.append('content', content);
    if (file) formData.append('file', file);

    await fetch(`${getSupabaseFunctionsBaseUrl()}/functions/v1/process-document`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`
      },
      body: formData
    });
    setTitle('');
    setContent('');
    setFile(null);
    const { data: documentsData } = await supabase.from('documents').select('id, title, type, tags').eq('subject_id', subject.id).order('created_at', { ascending: false });
    setDocuments((documentsData ?? []) as Array<{ id: string; title: string; type: string; tags: string[] }>);
  };

  return (
    <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-ink-900">{subject.name}</h2>
          <p className="text-sm text-slate-600">Upload lessons, exams, and supporting material.</p>
        </div>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <input className="rounded-2xl border border-slate-200 px-4 py-3" placeholder="Document title" value={title} onChange={(event) => setTitle(event.target.value)} />
        <select className="rounded-2xl border border-slate-200 px-4 py-3" value={docType} onChange={(event) => setDocType(event.target.value)}>
          <option value="lesson">lesson</option>
          <option value="exam">exam</option>
          <option value="exercise">exercise</option>
          <option value="reference">reference</option>
          <option value="summary">summary</option>
        </select>
        <button className="rounded-2xl bg-ink-800 px-4 py-3 font-medium text-white" onClick={() => void saveDocument()}>Save</button>
      </div>
      <input className="mt-3 w-full rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      <textarea className="mt-3 min-h-40 w-full rounded-3xl border border-slate-200 px-4 py-3" placeholder="Paste document text here..." value={content} onChange={(event) => setContent(event.target.value)} />
      <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {documents.map((document) => (
          <article key={document.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs uppercase tracking-[0.26em] text-slate-500">{document.type}</p>
            <h3 className="mt-2 text-lg font-semibold text-ink-900">{document.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{document.tags.join(', ')}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
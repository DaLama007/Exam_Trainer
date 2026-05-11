"use client";

import { useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const supabase = createSupabaseBrowserClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const handleAuth = async (mode: 'signIn' | 'signUp') => {
    setStatus('Processing...');
    const action = mode === 'signIn'
      ? supabase.auth.signInWithPassword({ email, password })
      : supabase.auth.signUp({ email, password });
    const { error } = await action;
    setStatus(error ? error.message : 'Success. Redirecting...');
    if (!error) window.location.href = '/dashboard';
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6">
      <div className="w-full rounded-3xl border border-slate-200/80 bg-white/90 p-8 shadow-glow backdrop-blur">
        <h1 className="text-3xl font-semibold text-ink-900">Exam Trainer</h1>
        <p className="mt-2 text-sm text-slate-600">Sign in to access your subject workspaces.</p>
        <div className="mt-6 space-y-3">
          <input className="w-full rounded-2xl border border-slate-200 px-4 py-3" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} />
          <input className="w-full rounded-2xl border border-slate-200 px-4 py-3" placeholder="Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button className="rounded-2xl bg-ink-800 px-4 py-3 font-medium text-white" onClick={() => void handleAuth('signIn')}>Log in</button>
          <button className="rounded-2xl border border-ink-200 px-4 py-3 font-medium text-ink-800" onClick={() => void handleAuth('signUp')}>Sign up</button>
        </div>
        {status ? <p className="mt-4 text-sm text-slate-600">{status}</p> : null}
      </div>
    </main>
  );
}
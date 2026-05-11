"use client";

import { useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

export function APIKeyForm() {
  const supabase = createSupabaseBrowserClient();
  const [apiKey, setApiKey] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [showHelp, setShowHelp] = useState(false);

  const saveKey = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setStatus('error');
      setMessage('Please enter your OpenRouter API key.');
      return;
    }

    setStatus('saving');
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) {
      setStatus('error');
      setMessage('Not authenticated. Please log in again.');
      return;
    }

    try {
      const response = await fetch('/api/save-api-key', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ apiKey: trimmed })
      });

      if (response.ok) {
        setStatus('success');
        setMessage('API key saved securely ✓');
        setApiKey('');
        setTimeout(() => setStatus('idle'), 3000);
      } else {
        setStatus('error');
        setMessage('Failed to save key. Please try again.');
      }
    } catch (error) {
      setStatus('error');
      setMessage(`Error: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  if (status === 'success') {
    return (
      <div className="rounded-2xl border border-green-200 bg-green-50 p-4">
        <p className="text-sm font-medium text-green-800">✓ OpenRouter API key configured</p>
        <p className="mt-1 text-xs text-green-700">You can now use all subject workspaces with AI chat.</p>
        <button
          className="mt-3 rounded-xl border border-green-300 bg-white px-3 py-1.5 text-xs font-medium text-green-800 hover:bg-green-50"
          onClick={() => setStatus('idle')}
        >
          Update key
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-600">Need a key first?</p>
        <button
          type="button"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          onClick={() => setShowHelp(true)}
        >
          How to get API key
        </button>
      </div>

      <div className="flex gap-2">
        <input
          className="flex-1 rounded-2xl border border-slate-300 px-4 py-2.5 text-sm placeholder-slate-400 focus:border-ink-400 focus:outline-none"
          placeholder="sk-... (from openrouter.ai)"
          type="password"
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
            setStatus('idle');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void saveKey();
          }}
        />
        <button
          className="rounded-2xl bg-ink-800 px-5 py-2.5 font-medium text-white transition hover:bg-ink-700 disabled:opacity-50"
          onClick={() => void saveKey()}
          disabled={status === 'saving'}
        >
          {status === 'saving' ? 'Saving...' : 'Save'}
        </button>
      </div>
      {message ? (
        <p
          className={`text-xs font-medium ${
            status === 'error'
              ? 'text-red-700'
              : 'text-slate-600'
          }`}
        >
          {message}
        </p>
      ) : null}

      {showHelp ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="api-key-help-title"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="api-key-help-title" className="text-base font-semibold text-slate-900">
                How to get your OpenRouter API key
              </h3>
              <button
                type="button"
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                onClick={() => setShowHelp(false)}
              >
                Close
              </button>
            </div>

            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>Go to openrouter.ai and sign in (or create an account).</li>
              <li>Open your account settings, then API Keys.</li>
              <li>Create a new key and copy it.</li>
              <li>Click Save.</li>
            </ol>

            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-block text-sm font-medium text-ink-800 underline hover:text-ink-700"
            >
              Open OpenRouter keys page
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
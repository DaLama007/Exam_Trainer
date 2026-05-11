"use client";

import { useEffect, useMemo, useState, useTransition } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { MessageBubble } from './MessageBubble';

type Message = { id?: string; role: 'user' | 'assistant' | 'system'; content: string };

export function ChatWindow({ subject, chatId }: { subject: { id: string; name: string; system_prompt: string }; chatId: string | null }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [currentChatId, setCurrentChatId] = useState(chatId);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    async function load() {
      if (!currentChatId) return;
      const { data } = await supabase.from('messages').select('id, role, content').eq('chat_id', currentChatId).order('created_at', { ascending: true });
      setMessages((data ?? []) as Message[]);
    }
    void load();
  }, [currentChatId, supabase]);

  const sendMessage = async () => {
    const trimmed = input.trim();
    if (!trimmed) return;

    try {
      console.log('[chat-ui] Sending message', { subjectId: subject.id, messageLength: trimmed.length, currentChatId });
      setInput('');
      setMessages((previous) => [...previous, { role: 'user', content: trimmed }]);

      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        console.error('[chat-ui] Missing access token. User may be logged out.');
        return;
      }

      const requestTimeoutMs = 65000;
      const abortController = new AbortController();
      const timeoutHandle = setTimeout(() => {
        abortController.abort();
      }, requestTimeoutMs);

      let response: Response;
      try {
        response = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ subjectId: subject.id, message: trimmed }),
          signal: abortController.signal
        });
      } finally {
        clearTimeout(timeoutHandle);
      }

      console.log('[chat-ui] /api/chat response', { status: response.status, ok: response.ok });
      if (!response.ok) {
        const errorText = await response.text();
        console.error('[chat-ui] /api/chat failed', { status: response.status, errorText });
        setMessages((previous) => [...previous, { role: 'assistant', content: `Request failed (${response.status}): ${errorText}` }]);
        return;
      }

      if (!response.body) {
        console.error('[chat-ui] Response has no body stream');
        setMessages((previous) => [...previous, { role: 'assistant', content: 'No response stream from server.' }]);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let assistantMessage = '';
      let bufferedChunk = '';

      setMessages((previous) => [...previous, { role: 'assistant', content: '' }]);

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bufferedChunk += decoder.decode(value, { stream: true });

        while (true) {
          const separatorIndex = bufferedChunk.indexOf('\n\n');
          if (separatorIndex === -1) break;

          const rawEvent = bufferedChunk.slice(0, separatorIndex).trim();
          bufferedChunk = bufferedChunk.slice(separatorIndex + 2);

          if (!rawEvent) continue;

          const dataLine = rawEvent
            .split('\n')
            .find((line) => line.startsWith('data: '));

          if (!dataLine) continue;

          const data = JSON.parse(dataLine.slice(6)) as { type: string; token?: string; chatId?: string; content?: string; message?: string };

          if (data.type === 'token' && data.token) {
            assistantMessage += data.token;
            setMessages((previous) => {
              const next = [...previous];
              next[next.length - 1] = { role: 'assistant', content: assistantMessage };
              return next;
            });
          }

          if (data.type === 'error') {
            const streamErrorMessage = data.message ?? 'Unknown stream error';
            console.error('[chat-ui] Stream returned error event', streamErrorMessage);
            assistantMessage = `Stream error: ${streamErrorMessage}`;
            setMessages((previous) => {
              const next = [...previous];
              next[next.length - 1] = { role: 'assistant', content: assistantMessage };
              return next;
            });
          }

          if (data.type === 'done') {
            console.log('[chat-ui] Stream done event', { chatId: data.chatId, contentLength: data.content?.length ?? 0 });
            if (data.content && data.content !== assistantMessage) {
              assistantMessage = data.content;
              setMessages((previous) => {
                const next = [...previous];
                next[next.length - 1] = { role: 'assistant', content: assistantMessage };
                return next;
              });
            }

            if (!assistantMessage) {
              assistantMessage = 'Model returned no text output for this request.';
              setMessages((previous) => {
                const next = [...previous];
                next[next.length - 1] = { role: 'assistant', content: assistantMessage };
                return next;
              });
            }

            if (data.chatId) {
              startTransition(() => setCurrentChatId(data.chatId ?? currentChatId));
            }
          }
        }
      }

      const trailingEvent = bufferedChunk.trim();
      if (trailingEvent.startsWith('data: ')) {
        const data = JSON.parse(trailingEvent.slice(6)) as { type: string; token?: string; chatId?: string; content?: string };
        if (data.type === 'done' && data.content && data.content !== assistantMessage) {
          assistantMessage = data.content;
          setMessages((previous) => {
            const next = [...previous];
            next[next.length - 1] = { role: 'assistant', content: assistantMessage };
            return next;
          });
        }
      }

      if (!assistantMessage) {
        assistantMessage = 'No assistant response was returned.';
        setMessages((previous) => {
          const next = [...previous];
          next[next.length - 1] = { role: 'assistant', content: assistantMessage };
          return next;
        });
      }
    } catch (error) {
      console.error('[chat-ui] sendMessage failed', error);
      const errorMessage = error instanceof Error && error.name === 'AbortError'
        ? 'Request timed out while waiting for model response.'
        : `Unexpected client error: ${String(error)}`;
      setMessages((previous) => [...previous, { role: 'assistant', content: errorMessage }]);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <aside className="rounded-3xl border border-slate-200 bg-white/90 p-5 shadow-sm">
        <p className="text-xs uppercase tracking-[0.3em] text-slate-500">Workspace</p>
        <h1 className="mt-2 text-3xl font-semibold text-ink-900">{subject.name}</h1>
        <p className="mt-4 text-sm leading-6 text-slate-600">{subject.system_prompt}</p>
        <div className="mt-6 rounded-2xl bg-ink-50 p-4 text-sm text-ink-800">
          Messages are summarized automatically to keep token usage low.
        </div>
      </aside>

      <section className="flex min-h-[78vh] flex-col rounded-3xl border border-slate-200 bg-white/90 shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <p className="text-sm font-medium text-slate-600">Persistent subject chat</p>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-6">
          {messages.map((message, index) => (
            <MessageBubble key={`${message.role}-${index}`} role={message.role} content={message.content} />
          ))}
        </div>
        <div className="border-t border-slate-200 p-4">
          <textarea className="min-h-28 w-full rounded-3xl border border-slate-200 bg-white px-5 py-4 text-sm outline-none ring-0 focus:border-ink-400" placeholder={`Ask ${subject.name} something...`} value={input} onChange={(event) => setInput(event.target.value)} />
          <button className="mt-3 rounded-2xl bg-ink-800 px-5 py-3 font-medium text-white disabled:opacity-50" onClick={() => void sendMessage()} disabled={isPending || !input.trim()}>Send</button>
        </div>
      </section>
    </div>
  );
}
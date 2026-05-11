import { createServiceClient } from '../_shared/supabase.ts';
import { decryptSecret } from '../_shared/crypto.ts';
import { subjectPrompts } from '../_shared/prompts.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';

const encoder = new TextEncoder();

function sse(data: unknown) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

type OpenRouterStreamResponse = {
  choices?: Array<{
    delta?: {
      content?: string;
    };
  }>;
}

async function buildContext(subjectId: string, chatId: string, supabase: ReturnType<typeof createServiceClient>) {
  const [subjectResult, summaryResult, messagesResult, documentsResult] = await Promise.all([
    supabase.from('subjects').select('id, name, system_prompt').eq('id', subjectId).single(),
    supabase.from('summaries').select('summary_text').eq('chat_id', chatId).maybeSingle(),
    supabase.from('messages').select('role, content, created_at').eq('chat_id', chatId).order('created_at', { ascending: true }).limit(12),
    supabase.from('documents').select('id, title, content, type, tags').eq('subject_id', subjectId).order('type', { ascending: true })
  ]);

  const chunksResult = await supabase
    .from('document_chunks')
    .select('document_id, chunk_index, content')
    .eq('subject_id', subjectId)
    .order('chunk_index', { ascending: true });

  if (subjectResult.error) throw subjectResult.error;
  if (messagesResult.error) throw messagesResult.error;
  if (documentsResult.error) throw documentsResult.error;
  if (chunksResult.error) throw chunksResult.error;

  const topK = Number(Deno.env.get('RAG_TOP_K') ?? 4);
  const latestUserMessage = [...(messagesResult.data ?? [])].reverse().find((entry) => entry.role === 'user')?.content ?? '';
  const chunksByDocument = new Map<string, Array<{ chunk_index: number; content: string }>>();

  for (const chunk of chunksResult.data ?? []) {
    const existing = chunksByDocument.get(chunk.document_id) ?? [];
    existing.push({ chunk_index: chunk.chunk_index, content: chunk.content });
    chunksByDocument.set(chunk.document_id, existing);
  }

  const documents = (documentsResult.data ?? [])
    .map((document) => {
      const chunks = chunksByDocument.get(document.id) ?? [];
      const haystack = `${document.title} ${document.content} ${(document.tags ?? []).join(' ')}`.toLowerCase();
      const queryTerms = latestUserMessage.toLowerCase().split(/\s+/).filter(Boolean);
      const score = queryTerms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0) + (document.type === 'exam' ? 2 : 0);

      return {
        ...document,
        chunks,
        score
      };
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, topK)
    .map((document) => ({
      ...document,
      content: document.chunks.slice(0, 2).map((chunk) => chunk.content).join('\n\n') || document.content
    }));

  const summaryText = summaryResult.data?.summary_text ?? '';
  const messages = messagesResult.data ?? [];

  return {
    subject: subjectResult.data,
    summaryText,
    messages,
    documents
  };
}

async function maybeRefreshSummary(chatId: string, supabase: ReturnType<typeof createServiceClient>) {
  const threshold = Number(Deno.env.get('SUMMARY_THRESHOLD') ?? 12);
  const { data: messages } = await supabase.from('messages').select('id, role, content, created_at').eq('chat_id', chatId).order('created_at', { ascending: true });
  const eligibleMessages = (messages ?? []).filter((entry) => entry.role !== 'system');

  if (eligibleMessages.length <= threshold) {
    return;
  }

  const targetMessages = eligibleMessages.slice(0, eligibleMessages.length - threshold);
  const summaryText = targetMessages
    .map((entry) => `${entry.role.toUpperCase()}: ${entry.content}`)
    .join('\n');

  const { data: currentSummary } = await supabase.from('summaries').select('summary_text').eq('chat_id', chatId).maybeSingle();
  const mergedSummary = [currentSummary?.summary_text ?? '', summaryText].filter(Boolean).join('\n\n');
  const summarizedMessageId = targetMessages[targetMessages.length - 1]?.id ?? null;

  await supabase.from('summaries').upsert({
    chat_id: chatId,
    summary_text: mergedSummary,
    summarized_message_id: summarizedMessageId,
    updated_at: new Date().toISOString()
  });
}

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
  const payload = await request.json();
  const subjectId = String(payload.subjectId ?? '');
  const message = String(payload.message ?? '').trim();

  if (!subjectId || !message) {
    return new Response('Missing subjectId or message', { status: 400, headers: corsHeaders });
  }

  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    return new Response('Unauthorized', { status: 401, headers: corsHeaders });
  }

  const userId = userResult.user.id;
  const [{ data: profile }, { data: apiKeyRow }] = await Promise.all([
    supabase.from('users').select('id, is_admin').eq('id', userId).single(),
    supabase.from('api_keys').select('encrypted_key').eq('user_id', userId).maybeSingle()
  ]);

  if (!apiKeyRow?.encrypted_key) {
    return new Response('OpenRouter key missing', { status: 400, headers: corsHeaders });
  }

  let chatId: string;
  const existingChat = await supabase.from('chats').select('id').eq('user_id', userId).eq('subject_id', subjectId).maybeSingle();
  if (existingChat.data?.id) {
    chatId = existingChat.data.id;
  } else {
    const insertedChat = await supabase.from('chats').insert({ user_id: userId, subject_id: subjectId, title: subjectId }).select('id').single();
    if (insertedChat.error) throw insertedChat.error;
    chatId = insertedChat.data.id;
  }

  const userMessage = await supabase.from('messages').insert({ chat_id: chatId, role: 'user', content: message }).select('id').single();
  if (userMessage.error) throw userMessage.error;

  const context = await buildContext(subjectId, chatId, supabase);
  const systemPrompt = subjectPrompts[subjectId] ?? context.subject.system_prompt;
  const apiKey = await decryptSecret(apiKeyRow.encrypted_key, Deno.env.get('API_KEY_ENCRYPTION_SECRET') ?? '');

  const promptText = [
    systemPrompt,
    context.summaryText ? `Conversation summary:\n${context.summaryText}` : '',
    context.documents.length
      ? `Relevant subject documents:\n${context.documents.map((doc) => `### ${doc.title} (${doc.type})\n${doc.content}`).join('\n\n')}`
      : '',
    ...context.messages.map((entry) => `${entry.role.toUpperCase()}: ${entry.content}`),
    `USER: ${message}`
  ].filter(Boolean).join('\n\n');

  const openrouterResponse = await fetch(`${Deno.env.get('OPENROUTER_BASE_URL') ?? 'https://openrouter.ai/api/v1'}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': request.headers.get('origin') ?? 'http://localhost',
      'X-Title': 'Exam Trainer'
    },
    // Support per-subject model selection via OPENROUTER_MODEL_BY_SUBJECT env (JSON mapping)
    body: JSON.stringify({
      model: (() => {
        try {
          const mappingRaw = Deno.env.get('OPENROUTER_MODEL_BY_SUBJECT');
          const defaultModel = Deno.env.get('OPENROUTER_MODEL') ?? 'anthropic/claude-3.5-sonnet';
          if (!mappingRaw) return defaultModel;
          const mapping = JSON.parse(mappingRaw);
          if (mapping && typeof mapping === 'object' && mapping[subjectId]) return mapping[subjectId];
          return defaultModel;
        } catch (e) {
          console.warn('Failed to parse OPENROUTER_MODEL_BY_SUBJECT', e);
          return Deno.env.get('OPENROUTER_MODEL') ?? 'anthropic/claude-3.5-sonnet';
        }
      })(),
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: promptText }
      ],
      temperature: 0.2
    })
  });

  if (!openrouterResponse.ok || !openrouterResponse.body) {
    const errorText = await openrouterResponse.text();
    return new Response(errorText, { status: openrouterResponse.status, headers: corsHeaders });
  }

  const stream = new ReadableStream({
    async start(controller) {
      const reader = openrouterResponse.body!.getReader();
      const decoder = new TextDecoder();
      let assistantText = '';
      let bufferedChunk = '';

      try {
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

            const data = dataLine.slice(6).trim();
            if (data === '[DONE]') continue;

            const parsed = JSON.parse(data) as OpenRouterStreamResponse;
            const token = parsed.choices?.[0]?.delta?.content ?? '';
            if (token) {
              assistantText += token;
              controller.enqueue(encoder.encode(sse({ type: 'token', token })));
            }
          }
        }

        const finalContent = assistantText || 'Model returned no text output for this request.';
        await supabase.from('messages').insert({ chat_id: chatId, role: 'assistant', content: finalContent });
        await maybeRefreshSummary(chatId, supabase);
        controller.enqueue(encoder.encode(sse({ type: 'done', chatId, content: finalContent })));
        controller.close();
      } catch (error) {
        controller.enqueue(encoder.encode(sse({ type: 'error', message: String(error) })));
        controller.error(error);
      }
    }
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    }
  });
});
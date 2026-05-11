import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret } from '@/lib/server/encryption';
import { subjectPrompts } from '@/lib/prompts/subjects';
import { retrieveContextChunks } from '@/lib/ai/retrieval';
import { buildOptimizedContext, type OptimizedContext } from '@/lib/context/context-builder';

type MessageRow = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: string;
};

type SubjectRow = {
  id: string;
  name: string;
  system_prompt: string;
};

type SummaryRow = { summary_text: string };

const encoder = new TextEncoder();

function sse(data: unknown) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

/**
 * Build optimized context with hybrid retrieval (vector + keyword)
 */
async function buildOptimizedChatContext(
  subjectId: string,
  chatId: string,
  userMessage: string,
  supabase: SupabaseClient
): Promise<OptimizedContext> {
  // Fetch recent messages for context
  const { data: messages } = await supabase
    .from('messages')
    .select('role, content, created_at')
    .eq('chat_id', chatId)
    .order('created_at', { ascending: true })
    .limit(12);

  // Fetch summary for long sessions
  const { data: summaryData } = await supabase
    .from('summaries')
    .select('summary_text')
    .eq('chat_id', chatId)
    .maybeSingle();

  // Retrieve relevant chunks using hybrid retrieval
  const retrievalResult = await retrieveContextChunks(
    userMessage,
    subjectId,
    supabase,
    {
      topK: Number(process.env.RAG_TOP_K ?? 5),
      vectorWeight: 0.7,
      keywordWeight: 0.3
    }
  );

  // Get subject info
  const { data: subject } = await supabase
    .from('subjects')
    .select('id, name, system_prompt')
    .eq('id', subjectId)
    .single();

  // Build optimized context with token budget
  const chatHistory = ((messages || []) as MessageRow[]).map(m => ({ role: m.role, content: m.content }));
  const optimizedContext = await buildOptimizedContext(
    subjectId,
    userMessage,
    chatHistory,
    retrievalResult,
    supabase,
    { tokenBudget: 8000 }
  );

  return optimizedContext;
}

async function maybeRefreshSummary(chatId: string, supabase: SupabaseClient) {
  const threshold = Number(process.env.SUMMARY_THRESHOLD ?? 12);
  const { data: messages } = await supabase.from('messages').select('id, role, content, created_at').eq('chat_id', chatId).order('created_at', { ascending: true });
  const eligibleMessages = ((messages ?? []) as Array<{ id: string; role: 'user' | 'assistant' | 'system'; content: string; created_at: string }>).filter((entry) => entry.role !== 'system');

  if (eligibleMessages.length <= threshold) {
    return;
  }

  const targetMessages = eligibleMessages.slice(0, eligibleMessages.length - threshold);
  const summaryText = targetMessages.map((entry) => `${entry.role.toUpperCase()}: ${entry.content}`).join('\n');

  const { data: currentSummary } = await supabase.from('summaries').select('summary_text').eq('chat_id', chatId).maybeSingle();
  const mergedSummary = [(currentSummary as SummaryRow | null)?.summary_text ?? '', summaryText].filter(Boolean).join('\n\n');
  const summarizedMessageId = targetMessages[targetMessages.length - 1]?.id ?? null;

  await supabase.from('summaries').upsert({
    chat_id: chatId,
    summary_text: mergedSummary,
    summarized_message_id: summarizedMessageId,
    updated_at: new Date().toISOString()
  });
}


export async function POST(request: Request) {
  const requestId = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const authHeader = request.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';

  console.log(`[chat][${requestId}] Incoming request`, {
    hasAuthHeader: Boolean(authHeader),
    hasBearerToken: Boolean(token)
  });

  if (!token) {
    console.warn(`[chat][${requestId}] Missing bearer token`);
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server configuration missing', { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const payload = (await request.json().catch(() => ({}))) as { subjectId?: string; message?: string };
  const subjectId = String(payload.subjectId ?? '');
  const message = String(payload.message ?? '').trim();

  console.log(`[chat][${requestId}] Parsed payload`, {
    subjectId,
    messageLength: message.length
  });

  if (!subjectId || !message) {
    console.warn(`[chat][${requestId}] Invalid payload`);
    return new Response('Missing subjectId or message', { status: 400 });
  }

  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    console.error(`[chat][${requestId}] Auth lookup failed`, {
      userError: userError?.message
    });
    return new Response('Unauthorized', { status: 401 });
  }

  const userId = userResult.user.id;
  console.log(`[chat][${requestId}] Authenticated user`, { userId, subjectId });
  const [{ data: apiKeyRow }, existingChat] = await Promise.all([
    supabase.from('api_keys').select('encrypted_key').eq('user_id', userId).maybeSingle(),
    supabase.from('chats').select('id').eq('user_id', userId).eq('subject_id', subjectId).maybeSingle()
  ]);

  if (!apiKeyRow?.encrypted_key) {
    console.warn(`[chat][${requestId}] Missing OpenRouter key for user`, { userId });
    return new Response('OpenRouter key missing', { status: 400 });
  }

  let chatId: string;
  if (existingChat.data?.id) {
    chatId = existingChat.data.id;
  } else {
    const insertedChat = await supabase.from('chats').insert({ user_id: userId, subject_id: subjectId, title: subjectId }).select('id').single();
    if (insertedChat.error) {
      console.error(`[chat][${requestId}] Failed to create chat`, {
        error: insertedChat.error.message,
        userId,
        subjectId
      });
      return new Response(insertedChat.error.message, { status: 500 });
    }
    chatId = insertedChat.data.id;
  }

  console.log(`[chat][${requestId}] Using chat`, { chatId, isExisting: Boolean(existingChat.data?.id) });

  const userMessage = await supabase.from('messages').insert({ chat_id: chatId, role: 'user', content: message }).select('id').single();
  if (userMessage.error) {
    console.error(`[chat][${requestId}] Failed to store user message`, {
      error: userMessage.error.message,
      chatId
    });
    return new Response(userMessage.error.message, { status: 500 });
  }

  // Build optimized context using hybrid retrieval
  let optimizedContext: OptimizedContext;
  try {
    optimizedContext = await buildOptimizedChatContext(subjectId, chatId, message, supabase);
  } catch (error) {
    console.error(`[chat][${requestId}] Context building failed`, error);
    return new Response(`Context building failed: ${String(error)}`, { status: 500 });
  }

  console.log(`[chat][${requestId}] Context ready`, {
    tokenCount: optimizedContext.tokenCount,
    promptLength: optimizedContext.fullPrompt.length
  });

  const systemPrompt = subjectPrompts[subjectId as keyof typeof subjectPrompts] ?? optimizedContext.systemPrompt;
  const apiKey = await decryptSecret(apiKeyRow.encrypted_key, process.env.API_KEY_ENCRYPTION_SECRET ?? '');

  const promptMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: optimizedContext.fullPrompt }
  ];

  const openrouterTimeoutMs = Number(process.env.OPENROUTER_TIMEOUT_MS ?? 45000);
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => {
    abortController.abort();
  }, openrouterTimeoutMs);

  console.log(`[chat][${requestId}] Calling OpenRouter`, {
    model: process.env.OPENROUTER_MODEL ?? 'anthropic/claude-3.5-sonnet',
    timeoutMs: openrouterTimeoutMs,
    promptMessages: promptMessages.length
  });

  let openrouterResponse: Response;
  try {
    // Allow overriding the model on a per-subject basis using a JSON mapping
    // in the `OPENROUTER_MODEL_BY_SUBJECT` env var. Example:
    // OPENROUTER_MODEL_BY_SUBJECT={"THAI":"<model-for-thai>","FRANC":"<model-for-french>"}
    let model = process.env.OPENROUTER_MODEL ?? 'anthropic/claude-3.5-sonnet';
    try {
      const mapping = process.env.OPENROUTER_MODEL_BY_SUBJECT ? JSON.parse(process.env.OPENROUTER_MODEL_BY_SUBJECT) : null;
      if (mapping && typeof mapping === 'object' && mapping[subjectId]) {
        model = mapping[subjectId];
      }
    } catch (e) {
      console.warn(`[chat][${requestId}] Failed to parse OPENROUTER_MODEL_BY_SUBJECT`, e);
    }

    openrouterResponse = await fetch(`${process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1'}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': request.headers.get('origin') ?? 'http://localhost',
        'X-Title': 'Exam Trainer'
      },
      body: JSON.stringify({
        model,
        stream: true,
        messages: promptMessages,
        temperature: 0.2
      }),
      signal: abortController.signal
    });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const errorMessage = isAbort
      ? `OpenRouter request timed out after ${openrouterTimeoutMs}ms`
      : `OpenRouter request failed: ${String(error)}`;

    console.error(`[chat][${requestId}] OpenRouter fetch error`, {
      isAbort,
      error: String(error)
    });

    return new Response(errorMessage, { status: isAbort ? 504 : 502 });
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!openrouterResponse.ok || !openrouterResponse.body) {
    const errorText = await openrouterResponse.text();
    console.error(`[chat][${requestId}] OpenRouter request failed`, {
      status: openrouterResponse.status,
      hasBody: Boolean(openrouterResponse.body),
      errorText
    });
    return new Response(errorText, { status: openrouterResponse.status });
  }

  console.log(`[chat][${requestId}] OpenRouter stream accepted`, {
    status: openrouterResponse.status
  });

  const stream = new ReadableStream({
    async start(controller) {
      const reader = openrouterResponse.body!.getReader();
      const decoder = new TextDecoder();
      let assistantText = '';
      let bufferedChunk = '';
      let tokenCount = 0;
      let streamClosed = false;
      const streamReadTimeoutMs = Number(process.env.OPENROUTER_STREAM_TIMEOUT_MS ?? 20000);

      const enqueueEvent = (data: unknown) => {
        if (streamClosed) return;
        try {
          controller.enqueue(encoder.encode(sse(data)));
        } catch (error) {
          streamClosed = true;
          console.error(`[chat][${requestId}] Failed to enqueue SSE event`, error);
        }
      };

      const closeStream = () => {
        if (streamClosed) return;
        try {
          controller.close();
        } catch (error) {
          console.error(`[chat][${requestId}] Failed to close SSE stream`, error);
        } finally {
          streamClosed = true;
        }
      };

      const readWithTimeout = async () => {
        return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
          const timeoutHandle = setTimeout(() => {
            reject(new Error(`OpenRouter stream read timed out after ${streamReadTimeoutMs}ms`));
          }, streamReadTimeoutMs);

          reader.read()
            .then((result) => {
              clearTimeout(timeoutHandle);
              resolve(result);
            })
            .catch((error) => {
              clearTimeout(timeoutHandle);
              reject(error);
            });
        });
      };

      try {
        while (true) {
          const { value, done } = await readWithTimeout();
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

            const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
            const token = parsed.choices?.[0]?.delta?.content ?? '';
            if (token) {
              tokenCount += 1;
              assistantText += token;
              enqueueEvent({ type: 'token', token });
            }
          }
        }

        const finalContent = assistantText || 'Model returned no text output for this request.';
        await supabase.from('messages').insert({ chat_id: chatId, role: 'assistant', content: finalContent });
        await maybeRefreshSummary(chatId, supabase);
        enqueueEvent({ type: 'done', chatId, tokensUsed: optimizedContext.tokenCount, content: finalContent });
        console.log(`[chat][${requestId}] Stream complete`, {
          streamedTokens: tokenCount,
          assistantLength: finalContent.length,
          chatId
        });
        closeStream();
      } catch (error) {
        const streamError = String(error);
        console.error(`[chat][${requestId}] Stream processing failed`, error);
        const fallbackContent = `AI stream failed: ${streamError}`;
        enqueueEvent({ type: 'error', message: streamError });
        enqueueEvent({ type: 'done', chatId, tokensUsed: optimizedContext.tokenCount, content: fallbackContent });
        closeStream();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    }
  });
}

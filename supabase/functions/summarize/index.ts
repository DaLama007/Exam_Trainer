import { createServiceClient } from '../_shared/supabase.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';

function buildSummaryPrompt(messages: Array<{ role: string; content: string }>) {
  return [
    'Summarize the conversation for future context in 6-10 concise bullets. Keep factual details, decisions, formulas, and open questions.',
    '',
    ...messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`)
  ].join('\n');
}

Deno.serve(async (request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const supabase = createServiceClient();
  const { chatId, threshold = Number(Deno.env.get('SUMMARY_THRESHOLD') ?? 12) } = await request.json();

  const [{ data: messages }, { data: summary }] = await Promise.all([
    supabase.from('messages').select('id, role, content, created_at').eq('chat_id', chatId).order('created_at', { ascending: true }),
    supabase.from('summaries').select('summary_text, summarized_message_id').eq('chat_id', chatId).maybeSingle()
  ]);

  const eligibleMessages = (messages ?? []).filter((message) => message.role !== 'system');
  if (eligibleMessages.length <= threshold) {
    return Response.json({ skipped: true }, { headers: corsHeaders });
  }

  const targetMessages = eligibleMessages.slice(0, eligibleMessages.length - threshold);
  const summaryText = buildSummaryPrompt(targetMessages.map((message) => ({ role: message.role, content: message.content })));

  const finalSummary = [summary?.summary_text ?? '', summaryText].filter(Boolean).join('\n\n');
  const summarizedMessageId = targetMessages[targetMessages.length - 1]?.id ?? null;

  await supabase.from('summaries').upsert({
    chat_id: chatId,
    summary_text: finalSummary,
    summarized_message_id: summarizedMessageId,
    updated_at: new Date().toISOString()
  });

  return Response.json({ ok: true, summarizedMessageId }, { headers: corsHeaders });
});
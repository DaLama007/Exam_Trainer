/**
 * Context Builder: Assemble optimized prompt with token budget enforcement
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { RetrievedChunk, RetrievalResult } from '../ai/retrieval';

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface OptimizedContext {
  systemPrompt: string;
  indexContent: string;
  retrievedChunks: string;
  conversationSummary: string;
  chatHistory: Message[];
  fullPrompt: string;
  tokenCount: number;
  breakdown: {
    systemTokens: number;
    indexTokens: number;
    chunksTokens: number;
    summaryTokens: number;
    historyTokens: number;
    messageTokens: number;
  };
}

/**
 * Build optimized context within token budget
 */
export async function buildOptimizedContext(
  subjectId: string,
  userMessage: string,
  chatHistory: Message[],
  retrievedResult: RetrievalResult,
  supabaseClient: SupabaseClient<any, any, any>,
  options?: {
    tokenBudget?: number;
    maxHistoryMessages?: number;
  },
): Promise<OptimizedContext> {
  const tokenBudget = options?.tokenBudget ?? 8000;
  const maxHistoryMessages = options?.maxHistoryMessages ?? 4;

  // Step 1: Get system prompt for subject
  const { data: subjectData } = await supabaseClient
    .from('subjects')
    .select('system_prompt')
    .eq('id', subjectId)
    .single();

  const systemPrompt = subjectData?.system_prompt || `You are a ${subjectId} subject tutor.`;
  const systemTokens = estimateTokens(systemPrompt);

  // Step 2: Get INDEX.md content
  const indexContent = retrievedResult.indexContent || '';
  const indexTokens = estimateTokens(indexContent);

  // Step 3: Format retrieved chunks
  const retrievedChunks = formatChunks(retrievedResult.chunks);
  const chunksTokens = estimateTokens(retrievedChunks);

  // Step 4: Get conversation summary (if exists)
  let conversationSummary = '';
  let summaryTokens = 0;

  if (chatHistory.length > maxHistoryMessages) {
    const { data: summaryData } = await supabaseClient
      .from('summaries')
      .select('summary_text')
      .eq('chat_id', chatHistory[0].content) // This is a placeholder; in real code, use actual chatId
      .single();

    if (summaryData?.summary_text) {
      conversationSummary = summaryData.summary_text;
      summaryTokens = estimateTokens(conversationSummary);
    }
  }

  // Step 5: Select chat history within budget
  const chatHistoryTokens = buildChatHistory(chatHistory, maxHistoryMessages);
  const historyTokens = estimateTokens(JSON.stringify(chatHistoryTokens));

  // Step 6: Assemble prompt with token enforcement
  const userMessageTokens = estimateTokens(userMessage);
  let totalTokens =
    systemTokens + indexTokens + chunksTokens + summaryTokens + historyTokens + userMessageTokens;

  let finalChunks = retrievedChunks;
  let finalChunksTokens = chunksTokens;

  // If over budget, reduce chunks or history
  if (totalTokens > tokenBudget) {
    // First, try removing least relevant chunks
    const chunkLines = retrievedChunks.split('\n---\n');
    while (chunkLines.length > 1 && totalTokens > tokenBudget) {
      chunkLines.pop(); // Remove least relevant chunk
      finalChunks = chunkLines.join('\n---\n');
      finalChunksTokens = estimateTokens(finalChunks);
      totalTokens =
        systemTokens +
        indexTokens +
        finalChunksTokens +
        summaryTokens +
        historyTokens +
        userMessageTokens;
    }

    // If still over budget, reduce history
    if (totalTokens > tokenBudget && chatHistoryTokens.length > 1) {
      const reducedHistory = chatHistoryTokens.slice(-2); // Keep only last 2 messages
      const reducedHistoryTokens = estimateTokens(JSON.stringify(reducedHistory));
      totalTokens =
        systemTokens +
        indexTokens +
        finalChunksTokens +
        summaryTokens +
        reducedHistoryTokens +
        userMessageTokens;
    }
  }

  // Step 7: Build final prompt
  const fullPrompt = assemblePrompt(
    systemPrompt,
    indexContent,
    conversationSummary,
    buildChatHistory(chatHistory, maxHistoryMessages),
    finalChunks,
    userMessage,
  );

  return {
    systemPrompt,
    indexContent,
    retrievedChunks: finalChunks,
    conversationSummary,
    chatHistory: buildChatHistory(chatHistory, maxHistoryMessages),
    fullPrompt,
    tokenCount: totalTokens,
    breakdown: {
      systemTokens,
      indexTokens,
      chunksTokens: finalChunksTokens,
      summaryTokens,
      historyTokens: estimateTokens(JSON.stringify(buildChatHistory(chatHistory, maxHistoryMessages))),
      messageTokens: userMessageTokens,
    },
  };
}

/**
 * Format retrieved chunks into readable text
 */
function formatChunks(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return '';

  const formatted: string[] = [];
  formatted.push('## Retrieved Context');
  formatted.push('');

  for (const chunk of chunks) {
    formatted.push(`### ${chunk.sectionTitle || 'Content'}`);
    formatted.push(`**Source:** ${chunk.source}`);
    if (chunk.headingPath.length > 0) {
      formatted.push(`**Path:** ${chunk.headingPath.join(' > ')}`);
    }
    formatted.push('');
    formatted.push(chunk.content);
    formatted.push('');
    formatted.push('---');
    formatted.push('');
  }

  return formatted.join('\n');
}

/**
 * Select most recent chat history within limits
 */
function buildChatHistory(chatHistory: Message[], maxMessages: number): Message[] {
  if (chatHistory.length <= maxMessages) {
    return chatHistory;
  }

  // Keep most recent messages
  return chatHistory.slice(-maxMessages);
}

/**
 * Assemble final prompt with all components
 */
function assemblePrompt(
  systemPrompt: string,
  indexContent: string,
  summary: string,
  chatHistory: Message[],
  chunks: string,
  userMessage: string,
): string {
  const parts: string[] = [];

  // System prompt
  parts.push(`<system>\n${systemPrompt}\n</system>\n`);

  // Index reference
  if (indexContent) {
    parts.push(`<index>\n${indexContent}\n</index>\n`);
  }

  // Conversation summary
  if (summary) {
    parts.push(`<summary>\nPrevious conversation summary:\n${summary}\n</summary>\n`);
  }

  // Chat history
  if (chatHistory.length > 0) {
    parts.push('<history>');
    for (const msg of chatHistory) {
      parts.push(`${msg.role.toUpperCase()}: ${msg.content}`);
    }
    parts.push('</history>\n');
  }

  // Retrieved chunks
  if (chunks) {
    parts.push(`<context>\n${chunks}\n</context>\n`);
  }

  // Current message
  parts.push(`USER: ${userMessage}`);

  return parts.join('\n');
}

/**
 * Estimate token count for text
 * Uses simple approximation: ~1.3 tokens per word
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const words = text.trim().split(/\s+/).length;
  return Math.ceil(words * 1.3);
}

/**
 * Deduplicate content: remove overlapping text from chunks if mentioned in summary or history
 */
function deduplicateContent(
  chunks: string,
  summary: string,
  chatHistory: Message[],
): string {
  // Simple deduplication: if chunk content appears in summary or recent history, mark for removal
  const chunkLines = chunks.split('\n---\n');
  const summaryAndHistory = (summary + ' ' + chatHistory.map((m) => m.content).join(' ')).toLowerCase();

  const dedupedLines = chunkLines.filter((chunk) => {
    const chunkWords = chunk.toLowerCase().split(/\s+/).slice(0, 10); // First 10 words
    const chunkPreview = chunkWords.join(' ');
    return !summaryAndHistory.includes(chunkPreview);
  });

  return dedupedLines.join('\n---\n');
}

/**
 * Warn if context exceeds recommended size
 */
export function validateContextSize(tokenCount: number, threshold: number = 10000): {
  isValid: boolean;
  warning?: string;
} {
  if (tokenCount > threshold) {
    return {
      isValid: false,
      warning: `Context size (${tokenCount} tokens) exceeds recommended threshold (${threshold} tokens)`,
    };
  }

  return { isValid: true };
}

/**
 * Format context statistics for logging
 */
export function formatContextStats(context: OptimizedContext): string {
  const { breakdown } = context;
  return (
    `Context assembly:\n` +
    `  System: ${breakdown.systemTokens} tokens\n` +
    `  Index: ${breakdown.indexTokens} tokens\n` +
    `  Chunks: ${breakdown.chunksTokens} tokens\n` +
    `  Summary: ${breakdown.summaryTokens} tokens\n` +
    `  History: ${breakdown.historyTokens} tokens\n` +
    `  Message: ${breakdown.messageTokens} tokens\n` +
    `  TOTAL: ${context.tokenCount} tokens (budget: 8000)`
  );
}

/**
 * Hybrid Retrieval System: Vector + Keyword Search
 * Combines semantic vector search (70%) with BM25 keyword search (30%)
 */

import { SupabaseClient } from '@supabase/supabase-js';

export interface RetrievedChunk {
  id: string;
  content: string;
  sectionTitle: string;
  headingPath: string[];
  source: string;
  score: number;
  similarity: 'vector' | 'keyword' | 'hybrid';
  metadata?: Record<string, any>;
}

export interface RetrievalResult {
  indexContent: string;
  chunks: RetrievedChunk[];
  estimatedTokens: number;
  executionTimeMs: number;
}

/**
 * Main retrieval function: Hybrid vector + keyword search
 */
export async function retrieveContextChunks(
  userMessage: string,
  subjectId: string,
  supabaseClient: SupabaseClient<any, any, any>,
  options?: {
    topK?: number;
    includeIndex?: boolean;
    vectorWeight?: number;
    keywordWeight?: number;
    apiKey?: string;
  },
): Promise<RetrievalResult> {
  const startTime = Date.now();
  const topK = options?.topK ?? 5;
  const includeIndex = options?.includeIndex ?? true;
  const vectorWeight = options?.vectorWeight ?? 0.7;
  const keywordWeight = options?.keywordWeight ?? 0.3;

  try {
    // Step 1: Load subject INDEX.md
    let indexContent = '';
    if (includeIndex) {
      const indexResult = await supabaseClient
        .from('document_indexes')
        .select('content')
        .eq('subject_id', subjectId)
        .single();

      if (indexResult.data?.content) {
        indexContent = indexResult.data.content;
      }
    }

    // Step 2: Vector search (semantic)
    const vectorResults = await performVectorSearch(
      userMessage,
      subjectId,
      supabaseClient,
      topK * 2, // Get more candidates for reranking
      options?.apiKey,
    );

    // Step 3: Keyword search (BM25-style)
    const keywordResults = await performKeywordSearch(
      userMessage,
      subjectId,
      supabaseClient,
      topK * 2, // Get more candidates for reranking
    );

    // Step 4: Merge and rerank
    const mergedResults = mergeAndRerankResults(
      vectorResults,
      keywordResults,
      vectorWeight,
      keywordWeight,
    );

    // Step 5: Deduplicate and select top K
    const finalChunks = deduplicateChunks(mergedResults).slice(0, topK);

    // Step 6: Calculate total tokens
    const indexTokens = Math.ceil((indexContent.length / 4) * 1.3);
    const chunksTokens = finalChunks.reduce((sum, chunk) => sum + estimateTokens(chunk.content), 0);
    const totalTokens = indexTokens + chunksTokens;

    return {
      indexContent,
      chunks: finalChunks,
      estimatedTokens: totalTokens,
      executionTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    console.error('Retrieval error:', error);
    throw new Error(
      `Failed to retrieve context: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Vector search using pgvector (Disabled for Markdown-only approach mode)
 */
async function performVectorSearch(
  query: string,
  subjectId: string,
  supabaseClient: SupabaseClient<any, any, any>,
  limit: number,
  apiKey?: string,
): Promise<Array<RetrievedChunk & { vectorScore: number }>> {
  // Vectors generation disabled. Fallback to Keyword Search 100%.
  return [];
}

/**
 * Keyword search using BM25-style ranking
 */
async function performKeywordSearch(
  query: string,
  subjectId: string,
  supabaseClient: SupabaseClient<any, any, any>,
  limit: number,
): Promise<Array<RetrievedChunk & { keywordScore: number }>> {
  try {
    // Fetch all chunks for subject (this is a simplified approach)
    // In production, consider using full-text search or Postgres features
    const { data, error } = await supabaseClient
      .from('document_chunks')
      .select('id, content, section_title, metadata, documents(title, type)')
      .eq('subject_id', subjectId)
      .limit(1000); // Limit fetch to prevent huge queries

    if (error || !data) {
      console.error('Keyword search database error:', error);
      return [];
    }

    // Score chunks using BM25
    const scoredChunks = data.map((chunk: any) => {
      const score = calculateBM25Score(query, chunk);
      return {
        ...chunk,
        keywordScore: score,
      };
    });

    // Sort and return top K
    return scoredChunks
      .filter((chunk: any) => chunk.keywordScore > 0)
      .sort((a: any, b: any) => b.keywordScore - a.keywordScore)
      .slice(0, limit)
      .map((chunk: any) => ({
        id: chunk.id,
        content: chunk.content,
        sectionTitle: chunk.section_title || '',
        headingPath: chunk.metadata?.headingPath || [],
        source: chunk.documents?.title || 'Unknown',
        keywordScore: chunk.keywordScore,
        score: chunk.keywordScore,
        similarity: 'keyword' as const,
        metadata: chunk.metadata,
      }));
  } catch (error) {
    console.error('Keyword search error:', error);
    return [];
  }
}

/**
 * Calculate BM25 score for a chunk
 * BM25 is a probabilistic ranking function
 */
function calculateBM25Score(query: string, chunk: any): number {
  const k1 = 1.5; // Term frequency saturation parameter
  const b = 0.75; // Length normalization parameter
  const avgDocLength = 800; // Average chunk length in tokens

  const queryTerms = query.toLowerCase().split(/\s+/);
  const chunkText = `${chunk.section_title} ${chunk.content}`.toLowerCase();
  const chunkLength = chunkText.split(/\s+/).length;

  let score = 0;

  for (const term of queryTerms) {
    // Count term frequency in chunk
    const termMatches = (chunkText.match(new RegExp(term, 'g')) || []).length;

    if (termMatches === 0) continue;

    // BM25 formula component
    const idf = Math.log((1000 - 10 + 0.5) / (10 + 0.5)); // Simplified IDF
    const termScore =
      (idf * termMatches * (k1 + 1)) /
      (termMatches + k1 * (1 - b + b * (chunkLength / avgDocLength)));

    score += termScore;
  }

  // Boost for section title match
  if (chunk.section_title && chunk.section_title.toLowerCase().includes(queryTerms[0])) {
    score += 5;
  }

  // Boost for exam documents
  if (chunk.documents?.type === 'exam') {
    score += 2;
  }

  return score;
}

/**
 * Merge and rerank results from vector and keyword search
 */
function mergeAndRerankResults(
  vectorResults: Array<RetrievedChunk & { vectorScore: number }>,
  keywordResults: Array<RetrievedChunk & { keywordScore: number }>,
  vectorWeight: number,
  keywordWeight: number,
): RetrievedChunk[] {
  const mergedMap = new Map<string, RetrievedChunk>();

  // Add vector results
  for (const result of vectorResults) {
    const normalizedScore = (result.vectorScore + 1) / 2; // Normalize cosine similarity to 0-1
    const weightedScore = normalizedScore * vectorWeight;

    mergedMap.set(result.id, {
      ...result,
      score: weightedScore,
      similarity: 'vector',
    });
  }

  // Add/merge keyword results
  for (const result of keywordResults) {
    const normalizedScore = Math.min(result.keywordScore / 10, 1); // Normalize to 0-1
    const weightedScore = normalizedScore * keywordWeight;

    if (mergedMap.has(result.id)) {
      // Merge scores if chunk appears in both results
      const existing = mergedMap.get(result.id)!;
      existing.score += weightedScore;
      existing.similarity = 'hybrid';
    } else {
      mergedMap.set(result.id, {
        ...result,
        score: weightedScore,
        similarity: 'keyword',
      });
    }
  }

  // Convert to array and sort
  return Array.from(mergedMap.values())
    .sort((a, b) => b.score - a.score);
}

/**
 * Deduplicate chunks (remove near-duplicates)
 */
function deduplicateChunks(chunks: RetrievedChunk[]): RetrievedChunk[] {
  const result: RetrievedChunk[] = [];
  const seenContent = new Set<string>();

  for (const chunk of chunks) {
    // Check for exact match
    if (seenContent.has(chunk.content)) {
      continue;
    }

    // Check for very similar content (more than 80% overlap)
    let isDuplicate = false;
    for (const seen of seenContent) {
      const similarity = calculateSimilarity(chunk.content, seen);
      if (similarity > 0.8) {
        isDuplicate = true;
        break;
      }
    }

    if (!isDuplicate) {
      result.push(chunk);
      seenContent.add(chunk.content);
    }
  }

  return result;
}

/**
 * Calculate similarity between two text strings
 */
function calculateSimilarity(text1: string, text2: string): number {
  const words1 = new Set(text1.toLowerCase().split(/\s+/));
  const words2 = new Set(text2.toLowerCase().split(/\s+/));

  // Jaccard similarity
  const intersection = new Set([...words1].filter((w) => words2.has(w)));
  const union = new Set([...words1, ...words2]);

  return intersection.size / union.size;
}

/**
 * Estimate tokens in text
 */
function estimateTokens(text: string): number {
  const words = text.split(/\s+/).length;
  return Math.ceil(words * 1.3); // Average 1.3 tokens per word
}

/**
 * Fallback: Old ranking function (kept for compatibility)
 */
export function rankDocuments<T extends { title: string; content: string; type: string; tags?: string[] }>(query: string, documents: T[], topK = 4) {
  const normalizedQuery = query.toLowerCase();

  return [...documents]
    .map((document) => {
      const haystack = `${document.title} ${document.content} ${(document.tags ?? []).join(' ')}`.toLowerCase();
      const score = normalizedQuery.split(/\s+/).reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0) + (document.type === 'exam' ? 2 : 0);
      return { document, score };
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, topK)
    .map(({ document }) => document);
}

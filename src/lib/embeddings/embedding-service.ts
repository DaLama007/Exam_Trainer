/**
 * Embedding Service: Generate embeddings via OpenRouter API
 */

const EMBEDDING_DIMENSION = 1536;
const EMBEDDING_MODEL = 'text-embedding-3-small';

interface EmbeddingResponse {
  data: Array<{
    embedding: number[];
    index: number;
  }>;
  usage?: {
    prompt_tokens: number;
    total_tokens: number;
  };
}

/**
 * Generate embedding for a single text string
 */
export async function generateEmbedding(
  text: string,
  apiKey?: string,
): Promise<number[]> {
  if (!text || text.trim().length === 0) {
    throw new Error('Cannot generate embedding for empty text');
  }

  const key = apiKey || process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new Error('OpenRouter API key not configured');
  }

  try {
    const response = await fetch('https://api.openrouter.ai/api/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
        'User-Agent': 'ExamTrainer/1.0',
      },
      body: JSON.stringify({
        model: EMBEDDING_MODEL,
        input: text,
      }),
    });

    if (!response.ok) {
      // OpenRouter may not have embeddings for all plans/models; try alternative
      return generateEmbeddingWithAlternative(text, apiKey);
    }

    const data = (await response.json()) as EmbeddingResponse;

    if (!data.data || data.data.length === 0) {
      throw new Error('No embedding data in response');
    }

    return normalizeEmbeddingDimension(data.data[0].embedding);
  } catch (error) {
    console.warn(
      'OpenRouter embedding failed, trying alternative:',
      error instanceof Error ? error.message : String(error),
    );
    return generateEmbeddingWithAlternative(text, apiKey);
  }
}

/**
 * Alternative embedding generation (HuggingFace or local)
 */
async function generateEmbeddingWithAlternative(text: string, apiKey?: string): Promise<number[]> {
  try {
    // Try HuggingFace Inference API
    const hfToken = process.env.HUGGINGFACE_API_KEY;
    if (!hfToken) {
      throw new Error('No alternative embedding provider configured');
    }

    const response = await fetch(
      'https://api-inference.huggingface.co/models/sentence-transformers/all-MiniLM-L6-v2',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${hfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inputs: text }),
      },
    );

    if (!response.ok) {
      throw new Error(`HuggingFace API error: ${response.statusText}`);
    }

    const data = await response.json();

    // HuggingFace returns embedding directly or in array
    const embedding = Array.isArray(data) ? data : data[0];

    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error('Invalid embedding response format');
    }

    // Note: HuggingFace embeddings are 384-dim by default, not 1536
    // For consistency, we'll pad or warn about this
    if (embedding.length !== EMBEDDING_DIMENSION) {
      console.warn(
        `Embedding dimension mismatch: got ${embedding.length}, normalizing to ${EMBEDDING_DIMENSION}`,
      );
    }

    return normalizeEmbeddingDimension(embedding);
  } catch (error) {
    throw new Error(
      `Failed to generate embedding: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Generate embeddings for multiple texts in batch
 * Respects rate limits with backoff
 */
export async function generateBatchEmbeddings(
  texts: string[],
  options?: {
    batchSize?: number;
    apiKey?: string;
    retryAttempts?: number;
    retryDelayMs?: number;
  },
): Promise<{ text: string; embedding: number[] }[]> {
  const batchSize = options?.batchSize ?? 20;
  const retryAttempts = options?.retryAttempts ?? 3;
  const retryDelayMs = options?.retryDelayMs ?? 1000;

  const results: { text: string; embedding: number[] }[] = [];

  // Process in batches
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    let attempt = 0;
    let batchResults: { text: string; embedding: number[] }[] = [];

    while (attempt < retryAttempts && batchResults.length === 0) {
      try {
        // Generate embeddings for batch
        const embeddings = await Promise.all(
          batch.map((text) => generateEmbedding(text, options?.apiKey)),
        );

        batchResults = batch.map((text, idx) => ({
          text,
          embedding: embeddings[idx],
        }));

        results.push(...batchResults);

        // Add delay between batches to avoid rate limiting
        if (i + batchSize < texts.length) {
          await sleep(retryDelayMs);
        }
      } catch (error) {
        attempt++;
        if (attempt < retryAttempts) {
          console.warn(
            `Batch embedding failed (attempt ${attempt}/${retryAttempts}), retrying...`,
          );
          await sleep(retryDelayMs * Math.pow(2, attempt)); // Exponential backoff
        } else {
          throw new Error(
            `Failed to generate embeddings after ${retryAttempts} attempts: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
  }

  return results;
}

/**
 * Calculate cosine similarity between two embeddings
 */
export function cosineSimilarity(embedding1: number[], embedding2: number[]): number {
  if (embedding1.length !== embedding2.length) {
    throw new Error('Embeddings must have same dimension');
  }

  let dotProduct = 0;
  let norm1 = 0;
  let norm2 = 0;

  for (let i = 0; i < embedding1.length; i++) {
    dotProduct += embedding1[i] * embedding2[i];
    norm1 += embedding1[i] * embedding1[i];
    norm2 += embedding2[i] * embedding2[i];
  }

  norm1 = Math.sqrt(norm1);
  norm2 = Math.sqrt(norm2);

  if (norm1 === 0 || norm2 === 0) {
    return 0; // One or both vectors are zero
  }

  return dotProduct / (norm1 * norm2);
}

/**
 * Find most similar embeddings from a list
 */
export function findMostSimilar(
  queryEmbedding: number[],
  candidateEmbeddings: number[][],
  topK: number = 5,
): Array<{ index: number; similarity: number }> {
  const similarities = candidateEmbeddings.map((embedding, index) => ({
    index,
    similarity: cosineSimilarity(queryEmbedding, embedding),
  }));

  return similarities
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

/**
 * Cache for embeddings to avoid re-processing
 */
export class EmbeddingCache {
  private cache = new Map<string, number[]>();

  set(text: string, embedding: number[]): void {
    this.cache.set(this.hashText(text), embedding);
  }

  get(text: string): number[] | null {
    return this.cache.get(this.hashText(text)) || null;
  }

  has(text: string): boolean {
    return this.cache.has(this.hashText(text));
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }

  private hashText(text: string): string {
    // Simple hash of text content for cache key
    return text.substring(0, 50) + ':' + text.length;
  }
}

/**
 * Utility: sleep function for delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Estimate API costs
 */
export function estimateEmbeddingCosts(textCount: number, avgTokensPerText: number): {
  estimatedTokens: number;
  estimatedCost: number;
} {
  // Rough estimate: 1 token = 4 characters
  const estimatedTokens = textCount * avgTokensPerText;

  // OpenRouter text-embedding-3-small: rough estimate ~$0.00002 per 1K tokens.
  const costPerToken = 0.00002 / 1000;
  const estimatedCost = estimatedTokens * costPerToken;

  return { estimatedTokens, estimatedCost };
}

function normalizeEmbeddingDimension(embedding: number[]): number[] {
  if (embedding.length === EMBEDDING_DIMENSION) {
    return embedding;
  }

  if (embedding.length > EMBEDDING_DIMENSION) {
    return embedding.slice(0, EMBEDDING_DIMENSION);
  }

  return [...embedding, ...Array.from({ length: EMBEDDING_DIMENSION - embedding.length }, () => 0)];
}

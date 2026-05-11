/**
 * Batch Embedder: Generate embeddings for chunks with batch processing and rate limiting
 */

import { generateBatchEmbeddings, EmbeddingCache } from './embedding-service';
import type { SemanticChunk } from '../chunking/semantic-chunker';
import { createClient } from '@supabase/supabase-js';

export interface ChunkWithEmbedding extends SemanticChunk {
  embedding: number[];
}

/**
 * Generate embeddings for all chunks of a document
 * Saves to database as they're processed
 */
export async function embedDocumentChunks(
  documentId: string,
  subjectId: string,
  chunks: SemanticChunk[],
  supabaseClient: any,
  options?: {
    batchSize?: number;
    apiKey?: string;
    useCache?: boolean;
  },
): Promise<ChunkWithEmbedding[]> {
  const cache = options?.useCache ? new EmbeddingCache() : null;
  const chunksWithEmbeddings: ChunkWithEmbedding[] = [];

  // Filter out chunks that already have embeddings
  const chunksToEmbed = chunks.filter((chunk) => {
    // Check cache first
    if (cache?.has(chunk.content)) {
      const cachedEmbedding = cache.get(chunk.content);
      if (cachedEmbedding) {
        chunksWithEmbeddings.push({
          ...chunk,
          embedding: cachedEmbedding,
        });
        return false;
      }
    }
    return true;
  });

  if (chunksToEmbed.length === 0) {
    return chunksWithEmbeddings; // All chunks already embedded
  }

  console.log(`Generating embeddings for ${chunksToEmbed.length} chunks...`);

  try {
    // Generate embeddings in batches
    const embeddings = await generateBatchEmbeddings(
      chunksToEmbed.map((c) => c.content),
      {
        batchSize: options?.batchSize ?? 20,
        apiKey: options?.apiKey,
      },
    );

    // Match embeddings with chunks
    for (let i = 0; i < chunksToEmbed.length; i++) {
      const chunk = chunksToEmbed[i];
      const embeddingData = embeddings[i];

      if (embeddingData?.embedding) {
        const chunkWithEmbedding: ChunkWithEmbedding = {
          ...chunk,
          embedding: embeddingData.embedding,
        };

        chunksWithEmbeddings.push(chunkWithEmbedding);

        // Cache the embedding
        if (cache) {
          cache.set(chunk.content, embeddingData.embedding);
        }
      }
    }

    return chunksWithEmbeddings;
  } catch (error) {
    console.error('Error generating embeddings:', error);
    throw new Error(
      `Failed to generate embeddings: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Save chunks with embeddings to database
 */
export async function saveChunksToDatabase(
  documentId: string,
  subjectId: string,
  chunks: ChunkWithEmbedding[],
  supabaseClient: any,
): Promise<void> {
  console.log(`Saving ${chunks.length} chunks to database...`);

  // Prepare data for insertion
  const chunkData = chunks.map((chunk) => ({
    document_id: documentId,
    subject_id: subjectId,
    chunk_index: chunk.order,
    chunk_order: chunk.order,
    content: chunk.content,
    section_title: chunk.sectionTitle,
    embedding: chunk.embedding,
    metadata: {
      headingPath: chunk.headingPath,
      estimatedTokens: chunk.estimatedTokens,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
    },
  }));

  // Insert in batches to avoid request size limits
  const batchSize = 50;
  for (let i = 0; i < chunkData.length; i += batchSize) {
    const batch = chunkData.slice(i, i + batchSize);

    const { error } = await supabaseClient
      .from('document_chunks')
      .insert(batch as any);

    if (error) {
      console.error(`Error saving chunk batch ${i / batchSize + 1}:`, error);
      throw error;
    }

    console.log(`Saved ${Math.min(i + batchSize, chunkData.length)}/${chunkData.length} chunks`);
  }
}

/**
 * Process document: Convert → Chunk → Embed → Save
 */
export async function processDocumentPipeline(
  documentId: string,
  subjectId: string,
  markdown: string,
  chunks: SemanticChunk[],
  supabaseClient: any,
  options?: {
    batchSize?: number;
    apiKey?: string;
    skipEmbedding?: boolean;
  },
): Promise<{
  success: boolean;
  chunksProcessed: number;
  tokensEstimated: number;
  error?: string;
}> {
  try {
    console.log(`Processing document ${documentId} for subject ${subjectId}`);

    let chunksToSave = chunks;

    // Generate embeddings
    if (!options?.skipEmbedding) {
      const chunksWithEmbeddings = await embedDocumentChunks(
        documentId,
        subjectId,
        chunks,
        supabaseClient,
        options,
      );

      chunksToSave = chunksWithEmbeddings;
    }

    // Save to database
    await saveChunksToDatabase(documentId, subjectId, chunksToSave as ChunkWithEmbedding[], supabaseClient);

    // Calculate stats
    const totalTokens = chunks.reduce((sum: number, chunk: any) => sum + chunk.estimatedTokens, 0);

    return {
      success: true,
      chunksProcessed: chunks.length,
      tokensEstimated: totalTokens,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('Pipeline error:', errorMessage);

    return {
      success: false,
      chunksProcessed: 0,
      tokensEstimated: 0,
      error: errorMessage,
    };
  }
}

/**
 * Update document processing status
 */
export async function updateDocumentStatus(
  documentId: string,
  supabaseClient: any,
  markdownPath: string,
  status: {
    isProcessed: boolean;
    processedAt?: Date;
    error?: string;
  },
): Promise<void> {
  const { error } = await supabaseClient
    .from('documents')
    .update({
      is_processed: status.isProcessed,
      markdown_path: markdownPath,
      processed_at: status.processedAt?.toISOString(),
    } as any)
    .eq('id', documentId);

  if (error) {
    throw error;
  }
}

/**
 * Get document processing statistics
 */
export async function getDocumentStats(
  documentId: string,
  supabaseClient: any,
): Promise<{
  chunkCount: number;
  totalTokens: number;
  hasEmbeddings: boolean;
}> {
  const { data, error } = await supabaseClient
    .from('document_chunks')
    .select('id, metadata')
    .eq('document_id', documentId);

  if (error) {
    throw error;
  }

  const chunks = data || [];
  const totalTokens = chunks.reduce((sum: number, chunk: any) => {
    const meta = chunk.metadata as any;
    return sum + (meta?.estimatedTokens || 0);
  }, 0);

  const hasEmbeddings = chunks.some((chunk: SemanticChunk & { embedding?: unknown }) => {
    // Check if embedding field exists and is not null
    return (chunk as any).embedding !== null;
  });

  return {
    chunkCount: chunks.length,
    totalTokens,
    hasEmbeddings,
  };
}

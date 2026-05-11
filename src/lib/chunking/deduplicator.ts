/**
 * Chunk Deduplicator: Remove duplicate and near-duplicate chunks
 */

import type { SemanticChunk } from './semantic-chunker';

/**
 * Calculate similarity between two text strings (0-1)
 * Uses simple token-based similarity
 */
export function calculateSimilarity(text1: string, text2: string): number {
  if (!text1 || !text2) return 0;

  const words1 = new Set(text1.toLowerCase().split(/\s+/));
  const words2 = new Set(text2.toLowerCase().split(/\s+/));

  // Calculate Jaccard similarity
  const intersection = new Set([...words1].filter((w) => words2.has(w)));
  const union = new Set([...words1, ...words2]);

  return intersection.size / union.size;
}

/**
 * Check if two chunks are duplicates (very similar)
 */
export function areDuplicates(chunk1: SemanticChunk, chunk2: SemanticChunk, threshold: number = 0.85): boolean {
  // Check exact content match
  if (chunk1.content === chunk2.content) return true;

  // Check similarity
  const similarity = calculateSimilarity(chunk1.content, chunk2.content);
  return similarity >= threshold;
}

/**
 * Deduplicate chunks within a document
 * Keeps the first occurrence of duplicate chunks
 */
export function deduplicateChunks(chunks: SemanticChunk[], similarityThreshold: number = 0.85): SemanticChunk[] {
  const result: SemanticChunk[] = [];
  const seenIndices = new Set<number>();

  for (let i = 0; i < chunks.length; i++) {
    if (seenIndices.has(i)) continue; // Already marked as duplicate

    result.push(chunks[i]);

    // Find duplicates of this chunk
    for (let j = i + 1; j < chunks.length; j++) {
      if (seenIndices.has(j)) continue; // Already marked

      if (areDuplicates(chunks[i], chunks[j], similarityThreshold)) {
        seenIndices.add(j);
      }
    }
  }

  return result;
}

/**
 * Merge very similar chunks to reduce count
 * Useful when chunks are near-identical or highly overlapping
 */
export function mergeNearDuplicates(chunks: SemanticChunk[], mergeThreshold: number = 0.95): SemanticChunk[] {
  const result: SemanticChunk[] = [];
  const merged = new Set<number>();

  for (let i = 0; i < chunks.length; i++) {
    if (merged.has(i)) continue;

    let currentChunk = chunks[i];

    // Find chunks to merge with this one
    for (let j = i + 1; j < chunks.length; j++) {
      if (merged.has(j)) continue;

      const similarity = calculateSimilarity(currentChunk.content, chunks[j].content);

      if (similarity >= mergeThreshold) {
        // Merge: combine content from both chunks
        currentChunk = {
          ...currentChunk,
          content: currentChunk.content + '\n\n' + chunks[j].content,
          estimatedTokens: currentChunk.estimatedTokens + chunks[j].estimatedTokens,
        };
        merged.add(j);
      }
    }

    result.push(currentChunk);
  }

  return result;
}

/**
 * Remove chunks that are subsets of other chunks
 * (e.g., chunks that are fully contained in another chunk)
 */
export function removeSubsetChunks(chunks: SemanticChunk[]): SemanticChunk[] {
  return chunks.filter((chunk, index) => {
    // Check if this chunk is a subset of any other chunk
    for (let i = 0; i < chunks.length; i++) {
      if (i === index) continue; // Don't compare with itself

      const otherChunk = chunks[i];

      // Check if chunk content is contained in other chunk
      if (otherChunk.content.includes(chunk.content) && chunk.content.length < otherChunk.content.length) {
        return false; // This chunk is a subset, skip it
      }
    }

    return true;
  });
}

/**
 * Filter out very short chunks (likely noise or incomplete sections)
 */
export function removeShortChunks(chunks: SemanticChunk[], minWords: number = 20): SemanticChunk[] {
  return chunks.filter((chunk) => {
    const wordCount = chunk.content.split(/\s+/).length;
    return wordCount >= minWords;
  });
}

/**
 * Complete deduplication pipeline
 */
export function deduplicateComplete(chunks: SemanticChunk[], options?: {
  similarityThreshold?: number;
  mergeThreshold?: number;
  minWords?: number;
}): SemanticChunk[] {
  let result = chunks;

  // Step 1: Remove obvious duplicates
  result = deduplicateChunks(result, options?.similarityThreshold ?? 0.85);

  // Step 2: Remove chunks that are subsets of others
  result = removeSubsetChunks(result);

  // Step 3: Remove very short chunks
  result = removeShortChunks(result, options?.minWords ?? 20);

  // Step 4: Merge near-duplicates (optional, can combine similar chunks)
  // Comment out if you want to preserve all chunks
  // result = mergeNearDuplicates(result, options?.mergeThreshold ?? 0.95);

  return result;
}

/**
 * Find duplicate chunks across multiple documents
 * Returns map of document IDs to list of duplicate chunk indices
 */
export function findDuplicatesAcrossDocuments(
  documentChunks: Map<string, SemanticChunk[]>,
  similarityThreshold: number = 0.80,
): Map<string, number[]> {
  const duplicateMap = new Map<string, number[]>();

  const allChunks: Array<{ docId: string; index: number; chunk: SemanticChunk }> = [];

  // Flatten all chunks
  for (const [docId, chunks] of documentChunks) {
    for (let i = 0; i < chunks.length; i++) {
      allChunks.push({ docId, index: i, chunk: chunks[i] });
    }
  }

  // Find duplicates
  for (let i = 0; i < allChunks.length; i++) {
    const { docId: docId1, chunk: chunk1 } = allChunks[i];
    let duplicates: number[] = [];

    for (let j = i + 1; j < allChunks.length; j++) {
      const { docId: docId2, index: index2, chunk: chunk2 } = allChunks[j];

      if (docId1 === docId2) continue; // Skip same document

      if (calculateSimilarity(chunk1.content, chunk2.content) >= similarityThreshold) {
        duplicates.push(index2);
      }
    }

    if (duplicates.length > 0) {
      duplicateMap.set(`${docId1}:${allChunks[i].index}`, duplicates);
    }
  }

  return duplicateMap;
}

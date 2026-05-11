#!/usr/bin/env node
/**
 * Migrate existing documents to use semantic chunking, embeddings, and embeddings
 * Converts all documents where is_processed=false to the new format
 */

import { createClient } from '@supabase/supabase-js';
import { convertToMarkdown } from '../src/lib/markdown/converter.ts';
import { cleanAndNormalizeMarkdown } from '../src/lib/markdown/cleaner.ts';
import { normalizeMarkdownStructure } from '../src/lib/markdown/normalizer.ts';
import { chunkMarkdown } from '../src/lib/chunking/semantic-chunker.ts';
import { extractChunkMetadata } from '../src/lib/chunking/metadata-extractor.ts';
import { deduplicateComplete } from '../src/lib/chunking/deduplicator.ts';
import { embedDocumentChunks } from '../src/lib/embeddings/batch-embedder.ts';
import { generateSubjectIndexMarkdown } from '../src/lib/indexing/index-generator.ts';

interface DocumentRow {
  id: string;
  subject_id: string;
  title: string;
  content: string;
  source_type?: string;
  source_path?: string;
  is_processed: boolean;
}

interface MigrationStats {
  total: number;
  processed: number;
  failed: number;
  totalChunks: number;
  startTime: number;
}

// Load environment variables
function loadEnv(): { supabaseUrl: string; serviceRoleKey: string } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }

  return { supabaseUrl, serviceRoleKey };
}

/**
 * Convert document using the new conversion pipeline
 */
async function convertDocument(
  document: DocumentRow,
  supabase: ReturnType<typeof createClient>
): Promise<{
  markdown: string;
  chunks: Array<{ content: string; sectionTitle: string; metadata: object }>;
}> {
  try {
    // Step 1: Clean raw content
    const cleaned = cleanAndNormalizeMarkdown(document.content);

    // Step 2: Normalize structure
    const normalized = normalizeMarkdownStructure(cleaned);

    // Step 3: Chunk semantically
    const chunks = chunkMarkdown(normalized);

    // Step 4: Extract metadata for each chunk
    const chunksWithMetadata = chunks.map((chunk) => ({
      ...chunk,
      metadata: extractChunkMetadata(chunk.content),
    }));

    // Step 5: Deduplicate
    const deduplicated = await deduplicateComplete([chunksWithMetadata], supabase);

    return {
      markdown: normalized,
      chunks: deduplicated[0] || [],
    };
  } catch (error) {
    console.error(`  [ERROR] Conversion failed: ${String(error)}`);
    throw error;
  }
}

/**
 * Process a single document through the migration pipeline
 */
async function migrateDocument(
  document: DocumentRow,
  supabase: ReturnType<typeof createClient>
): Promise<number> {
  console.log(`\n[Processing] ${document.title} (${document.id})`);

  try {
    // Convert document
    const { markdown, chunks } = await convertDocument(document, supabase);

    if (chunks.length === 0) {
      throw new Error('No chunks produced after conversion');
    }

    console.log(`  ✓ Conversion: ${chunks.length} chunks created`);

    // Upload markdown to storage
    const markdownPath = `subjects/${document.subject_id}/processed/${crypto.randomUUID()}-${document.title.replace(/\s+/g, '_')}.md`;
    await supabase.storage
      .from('subject-documents')
      .upload(markdownPath, new TextEncoder().encode(markdown), {
        contentType: 'text/markdown',
      });

    console.log(`  ✓ Storage: Markdown uploaded to ${markdownPath}`);

    // Delete old chunks
    await supabase.from('document_chunks').delete().eq('document_id', document.id);

    // Save new chunks to database
    const chunkRows = chunks.map((chunk, index) => ({
      document_id: document.id,
      subject_id: document.subject_id,
      chunk_index: index,
      chunk_order: index,
      content: chunk.content,
      section_title: chunk.sectionTitle,
      metadata: chunk.metadata,
    }));

    await supabase.from('document_chunks').insert(chunkRows);
    console.log(`  ✓ Database: ${chunkRows.length} chunks saved`);

    // Embed chunks
    const { embeddedCount, error: embedError } = await embedDocumentChunks(
      document.id,
      document.subject_id,
      supabase
    );

    if (embedError) {
      console.warn(`  ⚠ Embeddings: ${embedError}`);
    } else {
      console.log(`  ✓ Embeddings: ${embeddedCount} chunks embedded`);
    }

    // Update document record
    await supabase
      .from('documents')
      .update({
        is_processed: true,
        markdown_path: markdownPath,
        processed_at: new Date().toISOString(),
      })
      .eq('id', document.id);

    console.log(`  ✓ Document marked as processed`);

    return chunks.length;
  } catch (error) {
    console.error(`  ✗ Failed to migrate: ${String(error)}`);
    throw error;
  }
}

/**
 * Update subject INDEX files after migration
 */
async function updateSubjectIndexes(
  subjectIds: Set<string>,
  supabase: ReturnType<typeof createClient>
): Promise<void> {
  console.log(`\n[Updating Subject Indexes] ${subjectIds.size} subjects`);

  for (const subjectId of subjectIds) {
    try {
      const indexContent = await generateSubjectIndexMarkdown(subjectId, supabase);
      const totalTokens = Math.ceil(indexContent.length / 4); // Rough token estimate

      await supabase
        .from('document_indexes')
        .upsert({
          subject_id: subjectId,
          content: indexContent,
          total_documents: (
            await supabase
              .from('documents')
              .select('id', { count: 'exact', head: true })
              .eq('subject_id', subjectId)
          ).count || 0,
          total_tokens: totalTokens,
          last_updated: new Date().toISOString(),
        });

      console.log(`  ✓ ${subjectId}: Index updated`);
    } catch (error) {
      console.error(`  ✗ ${subjectId}: Index update failed - ${String(error)}`);
    }
  }
}

/**
 * Main migration function
 */
async function main(): Promise<void> {
  const { supabaseUrl, serviceRoleKey } = loadEnv();

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const stats: MigrationStats = {
    total: 0,
    processed: 0,
    failed: 0,
    totalChunks: 0,
    startTime: Date.now(),
  };

  try {
    // Fetch unprocessed documents
    console.log('[Fetching] Unprocessed documents...\n');

    const { data: unprocessedDocs, error: fetchError } = await supabase
      .from('documents')
      .select('id, subject_id, title, content, source_type, source_path, is_processed')
      .eq('is_processed', false);

    if (fetchError) {
      throw new Error(`Failed to fetch documents: ${fetchError.message}`);
    }

    const documents = (unprocessedDocs || []) as DocumentRow[];
    stats.total = documents.length;

    if (documents.length === 0) {
      console.log('✓ No unprocessed documents found. Migration complete!');
      return;
    }

    console.log(`Found ${documents.length} unprocessed documents\n`);
    console.log('='.repeat(60));

    // Process documents
    const affectedSubjects = new Set<string>();

    for (const document of documents) {
      try {
        const chunkCount = await migrateDocument(document, supabase);
        stats.processed++;
        stats.totalChunks += chunkCount;
        affectedSubjects.add(document.subject_id);
      } catch (error) {
        stats.failed++;
        console.error(`  Failed: ${String(error)}`);
      }
    }

    // Update subject indexes
    await updateSubjectIndexes(affectedSubjects, supabase);

    // Print summary
    const elapsedMs = Date.now() - stats.startTime;
    const elapsedSec = (elapsedMs / 1000).toFixed(1);

    console.log('\n' + '='.repeat(60));
    console.log('\n[Migration Summary]');
    console.log(`  Total documents:   ${stats.total}`);
    console.log(`  Processed:         ${stats.processed} ✓`);
    console.log(`  Failed:            ${stats.failed} ✗`);
    console.log(`  Total chunks:      ${stats.totalChunks}`);
    console.log(`  Time elapsed:      ${elapsedSec}s`);
    console.log(`  Avg time/doc:      ${((elapsedMs / stats.processed) | 0)}ms`);

    if (stats.failed === 0) {
      console.log('\n✓ All documents successfully migrated!');
    } else {
      console.log(`\n⚠ ${stats.failed} documents failed. Review errors above.`);
      process.exit(1);
    }
  } catch (error) {
    console.error('\n[FATAL] Migration failed:', String(error));
    process.exit(1);
  }
}

// Run migration
main();

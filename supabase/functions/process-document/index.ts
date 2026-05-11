import { createServiceClient } from '../_shared/supabase.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import pdfParse from 'npm:pdf-parse@1.1.1';

/**
 * Document Processing Edge Function
 * Converts uploaded files → markdown → chunks → embeddings → index update
 */

interface ProcessingResult {
  success: boolean;
  documentId: string;
  chunkCount: number;
  estimatedTokens: number;
  processingTimeMs: number;
  error?: string;
}

// Chunk configuration
const CHUNK_SIZE_TOKENS = 800;
const MAX_CHUNK_SIZE_CHARS = 3200; // ~800 tokens

/**
 * Simple chunking: split by headings if possible, else by character limit
 */
function semanticChunk(markdown: string, maxCharsPerChunk = MAX_CHUNK_SIZE_CHARS): Array<{ content: string; sectionTitle: string; order: number }> {
  const chunks: Array<{ content: string; sectionTitle: string; order: number }> = [];
  const lines = markdown.split('\n');
  let currentChunk = '';
  let currentSectionTitle = '';
  let chunkOrder = 0;

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch) {
      // Save previous chunk
      if (currentChunk.trim()) {
        chunks.push({
          content: currentChunk.trim(),
          sectionTitle: currentSectionTitle,
          order: chunkOrder++,
        });
        currentChunk = '';
      }

      // Update heading
      currentSectionTitle = headingMatch[2];
    } else {
      currentChunk += line + '\n';

      // Split if chunk is too large
      if (currentChunk.length > maxCharsPerChunk) {
        const trimmed = currentChunk.trim();
        if (trimmed) {
          chunks.push({
            content: trimmed,
            sectionTitle: currentSectionTitle || 'Content',
            order: chunkOrder++,
          });
          currentChunk = '';
        }
      }
    }
  }

  // Save last chunk
  if (currentChunk.trim()) {
    chunks.push({
      content: currentChunk.trim(),
      sectionTitle: currentSectionTitle || 'Content',
      order: chunkOrder,
    });
  }

  return chunks;
}

/**
 * Estimate tokens in text
 */
function estimateTokens(text: string): number {
  const words = text.split(/\s+/).length;
  return Math.ceil(words * 1.3);
}

/**
 * Convert PDF to text
 */
async function convertPdfToText(file: File): Promise<string> {
  try {
    const parsed = await pdfParse(new Uint8Array(await file.arrayBuffer()));
    return (parsed.text || '').replace(/\r\n/g, '\n');
  } catch (error) {
    console.error('PDF parsing failed:', error);
    throw new Error('Failed to parse PDF file');
  }
}

/**
 * Convert file to text (simple version for Edge Function)
 */
async function convertFileToText(file: File): Promise<string> {
  if (file.type.includes('pdf')) {
    return convertPdfToText(file);
  } else {
    // DOCX, PPTX, and other text formats
    // For Edge Functions, fallback to basic text extraction
    // Full conversion would require additional libraries
    return file.text();
  }
}

/**
 * Clean and normalize markdown
 */
function cleanMarkdown(text: string): string {
  let cleaned = text
    .replace(/\r\n/g, '\n') // Normalize line endings
    .replace(/\n\n\n+/g, '\n\n') // Remove excessive blank lines
    .replace(/^Page \d+\s*$/gm, '') // Remove page numbers
    .replace(/\xad/g, '') // Remove soft hyphens
    .replace(/\u200b/g, ''); // Remove zero-width space

  // Normalize whitespace
  cleaned = cleaned
    .split('\n')
    .map((line) => line.replace(/\s+$/g, '').replace(/\t/g, '  '))
    .join('\n');

  return cleaned.trim();
}

/**
 * Main processing pipeline
 */
async function procesDocument(
  supabase: ReturnType<typeof createServiceClient>,
  file: File | null,
  content: string,
  subjectId: string,
  title: string,
  type: string,
  tags: string[],
): Promise<{ documentId: string; chunks: typeof processed; markdown: string }> {
  // Step 1: Extract and convert text
  let rawText = content.trim();
  if (file && file.size > 0) {
    rawText = await convertFileToText(file);
  }

  if (!rawText.trim()) {
    throw new Error('No text content found in document');
  }

  // Step 2: Clean and normalize
  const markdown = cleanMarkdown(rawText);

  // Step 3: Perform semantic chunking
  const processed = semanticChunk(markdown);

  if (processed.length === 0) {
    throw new Error('No content to chunk');
  }

  // Step 4: Save document record
  const { data: docData, error: docError } = await supabase
    .from('documents')
    .insert({
      title,
      content: markdown,
      subject_id: subjectId,
      type,
      tags,
      source_type: file?.type?.includes('pdf') ? 'pdf' : file?.type?.includes('docx') ? 'docx' : 'txt',
      is_processed: false, // Will be set to true after embeddings
    })
    .select('id')
    .single();

  if (docError || !docData) {
    throw new Error(`Failed to save document: ${docError?.message || 'unknown error'}`);
  }

  return { documentId: docData.id, chunks: processed, markdown };
}

/**
 * Save chunks to database (without embeddings for now)
 */
async function saveChunks(
  supabase: ReturnType<typeof createServiceClient>,
  documentId: string,
  subjectId: string,
  chunks: Array<{ content: string; sectionTitle: string; order: number }>,
): Promise<number> {
  const chunkRows = chunks.map((chunk) => ({
    document_id: documentId,
    subject_id: subjectId,
    chunk_index: chunk.order,
    chunk_order: chunk.order,
    content: chunk.content,
    section_title: chunk.sectionTitle,
    metadata: {
      estimatedTokens: estimateTokens(chunk.content),
    },
  }));

  const { error } = await supabase
    .from('document_chunks')
    .insert(chunkRows);

  if (error) {
    throw new Error(`Failed to save chunks: ${error.message}`);
  }

  return chunkRows.length;
}

/**
 * Update document processing status
 */
async function updateDocumentStatus(
  supabase: ReturnType<typeof createServiceClient>,
  documentId: string,
  markdownPath: string,
): Promise<void> {
  const { error } = await supabase
    .from('documents')
    .update({
      is_processed: true,
      markdown_path: markdownPath,
      processed_at: new Date().toISOString(),
    })
    .eq('id', documentId);

  if (error) {
    console.error('Failed to update document status:', error);
    // Don't throw - continue with other operations
  }
}

/**
 * Generate and update subject INDEX.md (placeholder)
 * Full implementation would aggregate all chunks and generate index
 */
async function updateSubjectIndex(
  supabase: ReturnType<typeof createServiceClient>,
  subjectId: string,
): Promise<void> {
  try {
    // Get all documents for subject
    const { data: documents } = await supabase
      .from('documents')
      .select('id, title, type, tags')
      .eq('subject_id', subjectId);

    if (!documents || documents.length === 0) {
      return;
    }

    // Generate simple index (full implementation in separate module)
    const indexContent = `# ${subjectId} Subject Index\n\nDocuments: ${documents.length}\n\n${documents.map((d) => `- ${d.title}`).join('\n')}`;

    const totalTokens = estimateTokens(indexContent);

    await supabase
      .from('document_indexes')
      .upsert({
        subject_id: subjectId,
        content: indexContent,
        total_documents: documents.length,
        total_tokens: totalTokens,
        last_updated: new Date().toISOString(),
      }, { onConflict: 'subject_id' });
  } catch (error) {
    console.error('Failed to update subject index:', error);
    // Don't throw - index generation is not critical for document upload
  }
}

// Main handler
Deno.serve(async (request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const startTime = Date.now();

  try {
    // Step 1: Authenticate
    const authHeader = request.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';

    if (!token) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const supabase = createServiceClient();
    const { data: userResult, error: userError } = await supabase.auth.getUser(token);

    if (userError || !userResult.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    // Step 2: Check admin status
    const { data: profile } = await supabase
      .from('users')
      .select('is_admin')
      .eq('id', userResult.user.id)
      .single();

    if (!profile?.is_admin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: corsHeaders,
      });
    }

    // Step 3: Parse form data
    const formData = await request.formData();
    const subjectId = String(formData.get('subjectId') ?? '');
    const title = String(formData.get('title') ?? 'Untitled document');
    const type = String(formData.get('type') ?? 'lesson');
    const tags = JSON.parse(String(formData.get('tags') ?? '[]'));
    const content = String(formData.get('content') ?? '');
    const file = formData.get('file') as File | null;

    if (!subjectId) {
      return new Response(JSON.stringify({ error: 'Missing subjectId' }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    // Step 4: Process document
    const { documentId, chunks, markdown } = await procesDocument(
      supabase,
      file,
      content,
      subjectId,
      title,
      type,
      tags,
    );

    // Step 5: Upload markdown to storage
    const markdownPath = `subjects/${subjectId}/processed/${crypto.randomUUID()}-${title.replace(/\s+/g, '_')}.md`;
    await supabase.storage
      .from('subject-documents')
      .upload(markdownPath, new TextEncoder().encode(markdown), {
        contentType: 'text/markdown',
      });

    // Step 6: Save chunks
    const chunkCount = await saveChunks(supabase, documentId, subjectId, chunks);

    // Step 7: Update document status
    await updateDocumentStatus(supabase, documentId, markdownPath);

    // Step 8: Update subject INDEX.md
    await updateSubjectIndex(supabase, subjectId);

    // Step 9: Calculate statistics
    const totalTokens = chunks.reduce(
      (sum, chunk) => sum + estimateTokens(chunk.content),
      0,
    );

    const processingTimeMs = Date.now() - startTime;

    const result: ProcessingResult = {
      success: true,
      documentId,
      chunkCount,
      estimatedTokens: totalTokens,
      processingTimeMs,
    };

    return Response.json(result, { headers: corsHeaders });
  } catch (error) {
    console.error('Processing error:', error);

    const result: ProcessingResult = {
      success: false,
      documentId: '',
      chunkCount: 0,
      estimatedTokens: 0,
      processingTimeMs: Date.now() - startTime,
      error: error instanceof Error ? error.message : String(error),
    };

    return Response.json(result, { status: 500, headers: corsHeaders });
  }
});
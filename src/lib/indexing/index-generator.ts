/**
 * Index Generator: Creates per-subject INDEX.md files
 * Provides high-level overview of documents without loading all content
 */

import type { ChunkMetadata } from '../chunking/metadata-extractor';
import { createClient } from '@supabase/supabase-js';

interface DocumentSummary {
  id: string;
  title: string;
  type: 'exam' | 'lesson' | 'exercise' | 'reference' | 'summary';
  summary: string;
  concepts: string[];
  formulas: string[];
  glossaryTerms: { term: string; definition: string }[];
  tags: string[];
  relatedDocuments?: string[];
}

interface SubjectIndexData {
  subjectId: string;
  documents: DocumentSummary[];
  conceptHierarchy: Map<string, string[]>;
  formulas: Map<string, string[]>;
  glossary: Map<string, string>;
  tags: Set<string>;
  totalDocuments: number;
  totalChunks: number;
  estimatedTokens: number;
}

/**
 * Generate INDEX.md content for a subject
 */
export function generateSubjectIndexMarkdown(indexData: SubjectIndexData): string {
  const markdown: string[] = [];

  // Header
  markdown.push(`# ${indexData.subjectId} Subject Index`);
  markdown.push('');

  // Overview section
  markdown.push('## Overview');
  markdown.push(`- **Total Documents:** ${indexData.totalDocuments}`);
  markdown.push(`- **Total Chunks:** ${indexData.totalChunks}`);
  markdown.push(`- **Estimated Tokens:** ~${indexData.estimatedTokens.toLocaleString()} tokens`);
  markdown.push('');

  // Documents section
  markdown.push('## Documents');
  markdown.push('');

  for (const doc of indexData.documents) {
    markdown.push(`### ${doc.title}`);
    markdown.push(`- **Type:** ${doc.type}`);
    markdown.push(`- **Summary:** ${doc.summary}`);

    if (doc.concepts.length > 0) {
      markdown.push(`- **Concepts:** ${doc.concepts.slice(0, 5).join(', ')}`);
    }

    if (doc.formulas.length > 0) {
      markdown.push(
        `- **Formulas:** ${doc.formulas.slice(0, 3).map((f) => `\`${f}\``).join(', ')}`,
      );
    }

    if (doc.tags.length > 0) {
      markdown.push(`- **Tags:** ${doc.tags.map((t) => `#${t}`).join(' ')}`);
    }

    if (doc.relatedDocuments && doc.relatedDocuments.length > 0) {
      markdown.push(
        `- **Related:** ${doc.relatedDocuments.map((d) => `[${d}](#${d.toLowerCase().replace(/\s+/g, '-')})`).join(', ')}`,
      );
    }

    markdown.push('');
  }

  // Concept hierarchy section
  if (indexData.conceptHierarchy.size > 0) {
    markdown.push('## Concept Hierarchy');
    markdown.push('');

    for (const [concept, subConcepts] of indexData.conceptHierarchy) {
      markdown.push(`- **${concept}**`);
      for (const subConcept of subConcepts.slice(0, 5)) {
        markdown.push(`  - ${subConcept}`);
      }
    }

    markdown.push('');
  }

  // Important formulas section
  if (indexData.formulas.size > 0) {
    markdown.push('## Important Formulas');
    markdown.push('');

    let formulaCount = 0;
    for (const [name, formulas] of indexData.formulas) {
      if (formulaCount >= 20) break; // Limit to 20 formulas in index

      markdown.push(`- **${name}:** ${formulas[0]}`);
      formulaCount++;
    }

    markdown.push('');
  }

  // Glossary section (sample)
  if (indexData.glossary.size > 0) {
    markdown.push('## Glossary (Sample)');
    markdown.push('');

    let termCount = 0;
    for (const [term, definition] of indexData.glossary) {
      if (termCount >= 15) break; // Limit to 15 terms in index

      markdown.push(`- **${term}:** ${definition}`);
      termCount++;
    }

    markdown.push('');
  }

  // Retrieval tags section
  if (indexData.tags.size > 0) {
    markdown.push('## Retrieval Tags');
    markdown.push('');

    const tagArray = Array.from(indexData.tags).sort();
    const tagString = tagArray.slice(0, 30).map((t) => `#${t}`).join(' ');
    markdown.push(tagString);
    markdown.push('');
  }

  // Footer with generation info
  markdown.push('---');
  markdown.push(
    `*Index generated on ${new Date().toISOString()} - For retrieval and context awareness only*`,
  );

  return markdown.join('\n');
}

/**
 * Build index data from documents and chunks
 */
export async function buildSubjectIndexData(
  subjectId: string,
  documents: DocumentSummary[],
  allChunkMetadata: ChunkMetadata[],
  totalChunks: number,
  totalTokens: number,
): Promise<SubjectIndexData> {
  const conceptHierarchy = new Map<string, string[]>();
  const formulas = new Map<string, string[]>();
  const glossary = new Map<string, string>();
  const tags = new Set<string>();

  // Aggregate metadata from all chunks
  for (const metadata of allChunkMetadata) {
    // Collect concepts
    for (const concept of metadata.concepts) {
      if (!conceptHierarchy.has(concept)) {
        conceptHierarchy.set(concept, []);
      }
    }

    // Collect formulas
    for (const formula of metadata.formulas) {
      const key = formula.substring(0, 20); // Use first 20 chars as key
      if (!formulas.has(key)) {
        formulas.set(key, []);
      }
      formulas.get(key)!.push(formula);
    }

    // Collect glossary terms
    for (const term of metadata.glossaryTerms) {
      glossary.set(term.term, term.definition);
    }

    // Collect tags
    for (const tag of metadata.tags) {
      tags.add(tag);
    }
  }

  return {
    subjectId,
    documents,
    conceptHierarchy,
    formulas,
    glossary,
    tags,
    totalDocuments: documents.length,
    totalChunks,
    estimatedTokens: totalTokens,
  };
}

/**
 * Save INDEX.md to database
 */
export async function saveSubjectIndexToDatabase(
  supabaseClient: any,
  subjectId: string,
  indexContent: string,
): Promise<void> {
  const estimatedTokens = Math.ceil(indexContent.split(/\s+/).length * 1.3);

  await supabaseClient.from('document_indexes').upsert(
    {
      subject_id: subjectId,
      content: indexContent,
      total_documents: (indexContent.match(/^### /gm) || []).length,
      total_tokens: estimatedTokens,
      last_updated: new Date().toISOString(),
    },
    { onConflict: 'subject_id' },
  );
}

/**
 * Load subject INDEX.md from database
 */
export async function loadSubjectIndexFromDatabase(
  supabaseClient: any,
  subjectId: string,
): Promise<string | null> {
  const { data, error } = await supabaseClient
    .from('document_indexes')
    .select('content')
    .eq('subject_id', subjectId)
    .single();

  if (error) {
    console.error(`Error loading index for ${subjectId}:`, error);
    return null;
  }

  return data?.content || null;
}

/**
 * Generate summaries for all documents in a subject
 * Uses first chunk of each document or AI-generated summary
 */
export async function generateDocumentSummaries(
  documents: Array<{
    id: string;
    title: string;
    type: 'exam' | 'lesson' | 'exercise' | 'reference' | 'summary';
    chunks: Array<{ content: string }>;
    metadata: ChunkMetadata[];
  }>,
): Promise<DocumentSummary[]> {
  const summaries: DocumentSummary[] = [];

  for (const doc of documents) {
    // Use first chunk as summary if available
    const summary = doc.chunks.length > 0
      ? doc.chunks[0].content.substring(0, 200) + '...'
      : `${doc.type} document`;

    // Aggregate metadata from all chunks
    const allConcepts = new Set<string>();
    const allFormulas = new Set<string>();
    const allGlossaryTerms: { term: string; definition: string }[] = [];
    const allTags = new Set<string>();

    for (const metadata of doc.metadata) {
      metadata.concepts.forEach((c) => allConcepts.add(c));
      metadata.formulas.forEach((f) => allFormulas.add(f));
      metadata.glossaryTerms.forEach((t) => allGlossaryTerms.push(t));
      metadata.tags.forEach((t) => allTags.add(t));
    }

    summaries.push({
      id: doc.id,
      title: doc.title,
      type: doc.type,
      summary,
      concepts: Array.from(allConcepts).slice(0, 5),
      formulas: Array.from(allFormulas).slice(0, 3),
      glossaryTerms: allGlossaryTerms.slice(0, 3),
      tags: Array.from(allTags).slice(0, 5),
    });
  }

  return summaries;
}

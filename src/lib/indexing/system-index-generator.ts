/**
 * System Index Generator: Creates global SYSTEM_INDEX.md
 * Provides AI with platform architecture knowledge without scanning codebase
 */

import { createClient } from '@supabase/supabase-js';

export interface SystemArchitecture {
  projectName: string;
  description: string;
  version: string;
  subjects: string[];
  frontend: {
    pages: Array<{ path: string; description: string }>;
    components: Array<{ name: string; description: string }>;
    apis: Array<{ route: string; method: string; description: string }>;
  };
  backend: {
    routes: Array<{ path: string; description: string }>;
    functions: Array<{ name: string; description: string }>;
  };
  database: {
    tables: Array<{ name: string; description: string; purpose: string }>;
    importantColumns: Map<string, string[]>;
  };
  documentProcessing: {
    supportedFormats: string[];
    pipeline: string[];
    indexing: string[];
  };
  aiPipeline: {
    steps: string[];
    models: string[];
  };
  deployment: {
    platform: string;
    services: string[];
  };
  lastUpdated: string;
}

/**
 * Generate SYSTEM_INDEX.md content
 */
export function generateSystemIndexMarkdown(arch: SystemArchitecture): string {
  const markdown: string[] = [];

  // Header
  markdown.push('# Exam Trainer System Index');
  markdown.push('');
  markdown.push(`**Project:** ${arch.projectName}`);
  markdown.push(`**Version:** ${arch.version}`);
  markdown.push(`**Last Updated:** ${arch.lastUpdated}`);
  markdown.push('');

  // Overview
  markdown.push('## Overview');
  markdown.push('');
  markdown.push(arch.description);
  markdown.push('');

  markdown.push(`**Subjects Supported:** ${arch.subjects.join(', ')}`);
  markdown.push('');

  // Frontend section
  markdown.push('## Frontend Architecture');
  markdown.push('');
  markdown.push('### Pages');
  for (const page of arch.frontend.pages) {
    markdown.push(`- **[${page.path}](src${page.path})** — ${page.description}`);
  }
  markdown.push('');

  markdown.push('### Components');
  for (const component of arch.frontend.components) {
    markdown.push(`- **${component.name}** — ${component.description}`);
  }
  markdown.push('');

  markdown.push('### API Endpoints (Next.js)');
  for (const api of arch.frontend.apis) {
    markdown.push(`- **${api.method.toUpperCase()} ${api.route}** — ${api.description}`);
  }
  markdown.push('');

  // Backend section
  markdown.push('## Backend Architecture');
  markdown.push('');
  markdown.push('### Routes');
  for (const route of arch.backend.routes) {
    markdown.push(`- **${route.path}** — ${route.description}`);
  }
  markdown.push('');

  markdown.push('### Supabase Edge Functions');
  for (const func of arch.backend.functions) {
    markdown.push(`- **${func.name}** — ${func.description}`);
  }
  markdown.push('');

  // Database section
  markdown.push('## Database Schema');
  markdown.push('');
  markdown.push('### Key Tables');
  for (const table of arch.database.tables) {
    markdown.push(`- **${table.name}** (${table.purpose})`);
    markdown.push(`  - ${table.description}`);
    const cols = arch.database.importantColumns.get(table.name) || [];
    if (cols.length > 0) {
      markdown.push(`  - Columns: ${cols.join(', ')}`);
    }
  }
  markdown.push('');

  // Document Processing
  markdown.push('## Document Processing Pipeline');
  markdown.push('');
  markdown.push(`**Supported Formats:** ${arch.documentProcessing.supportedFormats.join(', ')}`);
  markdown.push('');

  markdown.push('### Processing Steps');
  for (let i = 0; i < arch.documentProcessing.pipeline.length; i++) {
    const step = arch.documentProcessing.pipeline[i];
    if (i < arch.documentProcessing.pipeline.length - 1) {
      markdown.push(`${i + 1}. ${step} ↓`);
    } else {
      markdown.push(`${i + 1}. ${step}`);
    }
  }
  markdown.push('');

  markdown.push('### Indexing Strategy');
  for (const strategy of arch.documentProcessing.indexing) {
    markdown.push(`- ${strategy}`);
  }
  markdown.push('');

  // AI Pipeline
  markdown.push('## AI Pipeline');
  markdown.push('');
  markdown.push('### Workflow');
  for (const step of arch.aiPipeline.steps) {
    markdown.push(`- ${step}`);
  }
  markdown.push('');

  markdown.push('### Models');
  for (const model of arch.aiPipeline.models) {
    markdown.push(`- ${model}`);
  }
  markdown.push('');

  // Deployment
  markdown.push('## Deployment');
  markdown.push('');
  markdown.push(`**Platform:** ${arch.deployment.platform}`);
  markdown.push(`**Services:** ${arch.deployment.services.join(', ')}`);
  markdown.push('');

  // Key Parameters
  markdown.push('## Key Parameters');
  markdown.push('');
  markdown.push('| Parameter | Value |');
  markdown.push('|-----------|-------|');
  markdown.push('| Embedding Dimension | 1536 |');
  markdown.push('| Max Chunk Tokens | ~800 |');
  markdown.push('| Retrieved Chunks per Query | 3-5 |');
  markdown.push('| Total Context Budget | ~8-10K tokens |');
  markdown.push('| LLM Temperature | 0.2 |');
  markdown.push('| Vector Index Type | pgvector (IVFFlat) |');
  markdown.push('');

  // Data Flow Diagram (text-based)
  markdown.push('## Data Flow Diagram');
  markdown.push('');
  markdown.push('```');
  markdown.push('Upload (DocumentManager.tsx)');
  markdown.push('    ↓');
  markdown.push('process-document Edge Function');
  markdown.push('    ├→ Convert to Markdown');
  markdown.push('    ├→ Clean & Normalize');
  markdown.push('    ├→ Semantic Chunking');
  markdown.push('    ├→ Extract Metadata');
  markdown.push('    ├→ Generate Embeddings');
  markdown.push('    ├→ Store in pgvector');
  markdown.push('    └→ Update INDEX.md');
  markdown.push('    ↓');
  markdown.push('User Message (ChatWindow.tsx)');
  markdown.push('    ↓');
  markdown.push('[POST] /api/chat');
  markdown.push('    ├→ Hybrid Retrieval (vector + keyword)');
  markdown.push('    ├→ Context Optimization');
  markdown.push('    ├→ Assemble Prompt');
  markdown.push('    └→ Call LLM (Claude 3.5 Sonnet)');
  markdown.push('    ↓');
  markdown.push('Stream Response → MessageBubble.tsx');
  markdown.push('```');
  markdown.push('');

  // Configuration Reference
  markdown.push('## Configuration Reference');
  markdown.push('');
  markdown.push('### Environment Variables');
  markdown.push('- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL');
  markdown.push('- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase anonymous key');
  markdown.push('- `OPENROUTER_API_KEY` — OpenRouter API key for LLM + embeddings');
  markdown.push('');

  markdown.push('### Subject Prompts');
  markdown.push('Each subject has a custom system prompt defined in `lib/prompts/subjects.ts`');
  markdown.push('These are loaded dynamically and provide subject-specific instructions to the AI.');
  markdown.push('');

  // Footer
  markdown.push('---');
  markdown.push(
    '*This file is auto-generated and serves as AI knowledge base. Update when architecture changes.*',
  );

  return markdown.join('\n');
}

/**
 * Create default system architecture
 */
export function createDefaultSystemArchitecture(): SystemArchitecture {
  return {
    projectName: 'Exam Trainer',
    description:
      'AI-powered education platform supporting multiple school subjects with document-based learning and AI chat tutoring.',
    version: '1.0.0',
    subjects: [
      'AMINF',
      'SCIPR',
      'TEINN',
      'PHYSI',
      'ECOFI',
      'ANGLA',
      'ALLEM',
      'COMME',
      'FRANC',
      'MATH1',
      'MATH2',
      'PHILO',
    ],
    frontend: {
      pages: [
        { path: '/app/page.tsx', description: 'Subject selection dashboard' },
        {
          path: '/app/dashboard/page.tsx',
          description: 'User dashboard with chat history',
        },
        {
          path: '/app/subject/[id]/page.tsx',
          description: 'Subject chat interface with document manager',
        },
        {
          path: '/app/admin/page.tsx',
          description: 'Admin panel for document uploads and management',
        },
      ],
      components: [
        {
          name: 'ChatWindow',
          description: 'Main chat interface with message streaming',
        },
        {
          name: 'DocumentManager',
          description: 'File upload interface for documents (PDF, DOCX, PPTX, etc)',
        },
        {
          name: 'MessageBubble',
          description: 'Message rendering with markdown support',
        },
        {
          name: 'SubjectCard',
          description: 'Subject selection card with icons and descriptions',
        },
      ],
      apis: [
        {
          route: '/api/chat',
          method: 'POST',
          description: 'Chat endpoint: retrieves context, calls LLM, streams response',
        },
        {
          route: '/api/save-api-key',
          method: 'POST',
          description: 'Saves and encrypts OpenRouter API key',
        },
      ],
    },
    backend: {
      routes: [
        {
          path: '/functions/v1/process-document',
          description:
            'Converts uploaded files to markdown, chunks, embeds, and indexes them',
        },
        {
          path: '/functions/v1/chat',
          description: 'Mirror chat endpoint (can be called from Deno function)',
        },
      ],
      functions: [
        {
          name: 'process-document',
          description:
            'Main document processing Edge Function: handles markdown conversion, chunking, embedding, and index updates',
        },
        {
          name: 'chat',
          description: 'Chat processing (backup/mirror of Next.js API route)',
        },
      ],
    },
    database: {
      tables: [
        {
          name: 'documents',
          purpose: 'Stores document metadata and raw content',
          description:
            'Contains document title, type, tags, source path, markdown path, and processing status',
        },
        {
          name: 'document_chunks',
          purpose: 'Stores semantic chunks with embeddings',
          description:
            'Contains chunk content, section title, metadata, and 1536-dim embeddings for vector search',
        },
        {
          name: 'document_indexes',
          purpose: 'Stores per-subject INDEX.md files',
          description: 'High-level subject overviews for AI awareness without loading all documents',
        },
        {
          name: 'chats',
          purpose: 'Persistent conversation containers',
          description:
            'One chat per user per subject, tracks conversation state and metadata',
        },
        {
          name: 'messages',
          purpose: 'Chat message history',
          description:
            'User, assistant, and system messages with timestamps and content',
        },
        {
          name: 'summaries',
          purpose: 'Auto-generated conversation summaries',
          description:
            'Summaries are generated when conversations exceed 12 messages to compress context',
        },
      ],
      importantColumns: new Map([
        [
          'document_chunks',
          [
            'content',
            'embedding (vector)',
            'section_title',
            'metadata (JSONB)',
            'subject_id',
          ],
        ],
        ['documents', ['title', 'type', 'tags', 'markdown_path', 'is_processed']],
        ['document_indexes', ['content', 'total_documents', 'total_tokens']],
        ['messages', ['chat_id', 'role', 'content', 'created_at']],
      ]),
    },
    documentProcessing: {
      supportedFormats: ['PDF', 'DOCX', 'PPTX', 'TXT', 'CSV', 'Markdown'],
      pipeline: [
        'Upload file → DocumentManager.tsx',
        'Call process-document Edge Function',
        'Detect file type and convert to markdown',
        'Clean OCR artifacts, normalize structure',
        'Perform semantic chunking by heading hierarchy',
        'Extract metadata: formulas, glossary, concepts, tags',
        'Generate embeddings (OpenRouter)',
        'Store chunks with embeddings in pgvector',
        'Update/regenerate subject INDEX.md',
        'Return success + statistics',
      ],
      indexing: [
        'Per-subject INDEX.md files for AI awareness',
        'Heading-based semantic chunking (~800 tokens per chunk)',
        'Vector embeddings (1536-dim) for semantic search',
        'Metadata extraction for efficient retrieval',
        'Deduplication to avoid redundant context',
      ],
    },
    aiPipeline: {
      steps: [
        'User sends message in ChatWindow',
        'API retrieves latest message',
        'Hybrid retrieval: vector search (70%) + keyword BM25 (30%)',
        'Load subject INDEX.md (3-5K tokens)',
        'Select top 3-5 most relevant chunks',
        'Deduplicate and assemble context (max 8K tokens)',
        'Build prompt: [system] [index] [summary] [history] [chunks] [user message]',
        'Stream response from Claude 3.5 Sonnet (temperature=0.2)',
        'Save message and conversation summary (if >12 messages)',
      ],
      models: [
        'Claude 3.5 Sonnet (LLM, via OpenRouter)',
        'OpenRouter embeddings (1536-dim vectors)',
      ],
    },
    deployment: {
      platform: 'Vercel (frontend) + Supabase (backend + database + storage)',
      services: [
        'Next.js 15 (frontend + API routes)',
        'Supabase PostgreSQL + pgvector (database)',
        'Supabase Storage (document files)',
        'Supabase Edge Functions (Deno)',
        'OpenRouter API (LLM + embeddings)',
      ],
    },
    lastUpdated: new Date().toISOString(),
  };
}

/**
 * Save system index to database
 */
export async function saveSystemIndexToDatabase(
  supabaseClient: any,
  indexMarkdown: string,
): Promise<void> {
  await supabaseClient
    .from('system_metadata')
    .upsert(
      {
        key: 'SYSTEM_INDEX_MD',
        value: indexMarkdown,
        last_updated: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );
}

/**
 * Load system index from database
 */
export async function loadSystemIndexFromDatabase(
  supabaseClient: any,
): Promise<string | null> {
  const { data, error } = await supabaseClient
    .from('system_metadata')
    .select('value')
    .eq('key', 'SYSTEM_INDEX_MD')
    .single();

  if (error) {
    console.error('Error loading system index:', error);
    return null;
  }

  return data?.value || null;
}

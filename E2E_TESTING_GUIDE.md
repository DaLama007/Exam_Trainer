# E2E Testing Guide: Token-Optimized Document System

## Overview

This document covers comprehensive testing of the refactored Exam_Trainer system with semantic chunking, embeddings, and optimized context retrieval.

---

## Phase 1: Pre-Deployment Verification

### 1.1 Database Schema Validation

```bash
# Connect to Supabase and verify schema
1. Check that new tables exist:
   - document_chunks (with embedding column)
   - document_indexes
   - system_metadata

2. Verify indexes:
   - pgvector IVFFlat index on document_chunks.embedding
   - All foreign keys properly set

3. Check new columns on documents table:
   - source_type
   - is_processed
   - markdown_path
   - processed_at
```

### 1.2 Build Compilation

```bash
cd Exam_Trainer

# Build Next.js application
npm run build

# Expected: No TypeScript errors, all files compile successfully
```

### 1.3 Environment Configuration

```bash
# Verify .env variables:
- NEXT_PUBLIC_SUPABASE_URL ✓
- NEXT_PUBLIC_SUPABASE_ANON_KEY ✓
- SUPABASE_SERVICE_ROLE_KEY ✓
- OPENROUTER_API_KEY ✓
- API_KEY_ENCRYPTION_SECRET ✓
```

---

## Phase 2: Unit Tests

### 2.1 Markdown Conversion Pipeline

```typescript
// Test src/lib/markdown/converter.ts
// File: src/lib/markdown/__tests__/converter.test.ts

describe('Markdown Converter', () => {
  test('convertToMarkdown() handles PDF files', async () => {
    const pdfBuffer = await loadTestFile('sample.pdf');
    const result = await convertToMarkdown(pdfBuffer, 'application/pdf', 'sample.pdf');
    expect(result).toContain('# '); // Should have some headings
    expect(result.length).toBeGreaterThan(100);
  });

  test('convertToMarkdown() handles DOCX files', async () => {
    const docxBuffer = await loadTestFile('sample.docx');
    const result = await convertToMarkdown(docxBuffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'sample.docx');
    expect(result.length).toBeGreaterThan(50);
  });

  test('detectFileType() correctly identifies formats', () => {
    expect(detectFileType('test.pdf', 'application/pdf')).toBe('pdf');
    expect(detectFileType('test.docx', 'application/vnd.openxmlformats')).toBe('docx');
  });
});
```

### 2.2 Semantic Chunking

```typescript
// Test src/lib/chunking/semantic-chunker.ts
// File: src/lib/chunking/__tests__/semantic-chunker.test.ts

describe('Semantic Chunker', () => {
  test('chunkMarkdown() respects heading hierarchy', () => {
    const markdown = `
# Chapter 1
Content for chapter 1
## Section 1.1
Content for 1.1
## Section 1.2
Content for 1.2
# Chapter 2
Content for chapter 2
    `;
    const chunks = chunkMarkdown(markdown);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].sectionTitle).toBe('Chapter 1');
  });

  test('chunkMarkdown() creates chunks under 800 tokens', () => {
    const markdown = 'A'.repeat(10000); // Very long text
    const chunks = chunkMarkdown(markdown);
    for (const chunk of chunks) {
      const tokens = estimateTokens(chunk.content);
      expect(tokens).toBeLessThanOrEqual(850); // Allow 50 token buffer
    }
  });

  test('chunkMarkdown() preserves section titles', () => {
    const markdown = '# Title\nContent here\n## Subtitle\nMore content';
    const chunks = chunkMarkdown(markdown);
    expect(chunks.some(c => c.sectionTitle === 'Title' || c.sectionTitle === 'Subtitle')).toBe(true);
  });
});
```

### 2.3 Embedding Service

```typescript
// Test src/lib/embeddings/embedding-service.ts
// File: src/lib/embeddings/__tests__/embedding-service.test.ts

describe('Embedding Service', () => {
  test('generateEmbedding() returns 1536-dim vector', async () => {
    const embedding = await generateEmbedding('test text');
    expect(Array.isArray(embedding)).toBe(true);
    expect(embedding.length).toBe(1536);
  });

  test('cosineSimilarity() ranks similar texts higher', () => {
    const embedding1 = generateEmbedding('machine learning algorithm');
    const embedding2 = generateEmbedding('ML algorithm');
    const embedding3 = generateEmbedding('pizza recipe');

    const similarity12 = cosineSimilarity(embedding1, embedding2);
    const similarity13 = cosineSimilarity(embedding1, embedding3);
    expect(similarity12).toBeGreaterThan(similarity13);
  });

  test('caching reduces API calls', async () => {
    const cache = new EmbeddingCache();
    const text = 'same text';
    
    const emb1 = cache.getOrGenerate(text, () => generateEmbedding(text));
    const emb2 = cache.getOrGenerate(text, () => generateEmbedding(text)); // From cache

    // Should be identical
    expect(emb1).toEqual(emb2);
  });
});
```

### 2.4 Retrieval System

```typescript
// Test src/lib/ai/retrieval.ts
// File: src/lib/ai/__tests__/retrieval.test.ts

describe('Hybrid Retrieval', () => {
  test('retrieveContextChunks() ranks vector results higher', async () => {
    // Setup: Create test chunks with embeddings
    const result = await retrieveContextChunks(
      'machine learning algorithms',
      'MATH1',
      supabaseClient
    );

    expect(result.chunks.length).toBeGreaterThan(0);
    expect(result.chunks[0].score).toBeGreaterThan(0);
  });

  test('mergeAndRerankResults() weights vector search 70%', () => {
    const vectorResults = [
      { chunk: 'vec1', score: 0.9 },
      { chunk: 'vec2', score: 0.8 },
    ];
    const keywordResults = [
      { chunk: 'key1', score: 1.0 },
      { chunk: 'vec1', score: 0.5 },
    ];

    const merged = mergeAndRerankResults(vectorResults, keywordResults, 0.7, 0.3);
    // vec1 should rank highest due to 70% weight on vector search
    expect(merged[0].chunk).toBe('vec1');
  });

  test('deduplicateChunks() removes duplicates', async () => {
    const chunks = [
      { id: '1', content: 'duplicate content' },
      { id: '2', content: 'duplicate content' }, // Duplicate
      { id: '3', content: 'unique content' },
    ];

    const deduplicated = deduplicateChunks(chunks);
    expect(deduplicated.length).toBe(2);
  });
});
```

### 2.5 Context Builder

```typescript
// Test src/lib/context/context-builder.ts
// File: src/lib/context/__tests__/context-builder.test.ts

describe('Context Builder', () => {
  test('buildOptimizedContext() respects token budget', async () => {
    const context = await buildOptimizedContext({
      userQuery: 'test question',
      retrievedChunks: chunks,
      indexContent: largeIndex,
      recentMessages: messages,
      conversationSummary: '',
      subjectSystemPrompt: 'You are helpful',
      tokenBudget: 8000,
      includeMetadata: true,
    });

    expect(context.totalTokens).toBeLessThanOrEqual(8000);
  });

  test('buildOptimizedContext() prioritizes by type', async () => {
    const context = await buildOptimizedContext({
      userQuery: 'test',
      retrievedChunks: chunks,
      indexContent: index,
      recentMessages: messages,
      conversationSummary: 'summary',
      subjectSystemPrompt: 'prompt',
      tokenBudget: 2000, // Very tight budget
      includeMetadata: true,
    });

    // Should include system prompt and index
    expect(context.prompt).toContain(context.systemPrompt);
    expect(context.prompt).toContain('Subject Index');
  });

  test('formatContextStats() shows token breakdown', async () => {
    const context = await buildOptimizedContext({...});
    expect(context.tokenBreakdown).toBeDefined();
    expect(context.tokenBreakdown.systemPrompt).toBeGreaterThan(0);
    expect(context.tokenBreakdown.retrievedChunks).toBeGreaterThan(0);
  });
});
```

---

## Phase 3: Integration Tests

### 3.1 Document Upload & Processing

```typescript
// Test: Document upload → process-document Edge Function → vector storage
// File: __tests__/integration/document-upload.test.ts

describe('Document Upload Pipeline', () => {
  test('Full document processing workflow', async () => {
    // 1. Upload document
    const formData = new FormData();
    formData.append('file', pdfFile);
    formData.append('subjectId', 'MATH1');
    formData.append('title', 'Calculus Notes');
    formData.append('type', 'lesson');
    formData.append('tags', JSON.stringify(['chapter-5']));

    const response = await fetch('/api/process-document', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.success).toBe(true);
    expect(result.chunkCount).toBeGreaterThan(0);
    expect(result.documentId).toBeDefined();

    // 2. Verify document in database
    const { data: doc } = await supabase
      .from('documents')
      .select('*')
      .eq('id', result.documentId)
      .single();

    expect(doc.is_processed).toBe(false); // Process-document marks as true after embedding
    expect(doc.source_type).toBe('pdf');

    // 3. Verify chunks in database
    const { data: chunks } = await supabase
      .from('document_chunks')
      .select('*')
      .eq('document_id', result.documentId);

    expect(chunks.length).toBe(result.chunkCount);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.section_title).toBeDefined();
    }

    // 4. Wait for embeddings (async in batch-embedder)
    // In real scenario, wait a bit for embeddings to complete
    await new Promise(resolve => setTimeout(resolve, 2000));

    // 5. Verify embeddings created
    const { data: chunksWithEmbedding } = await supabase
      .from('document_chunks')
      .select('embedding')
      .eq('document_id', result.documentId)
      .not('embedding', 'is', null);

    expect(chunksWithEmbedding.length).toBeGreaterThan(0);
  });

  test('Document with metadata extraction', async () => {
    // Upload document with formulas and concepts
    const docId = await uploadTestDocument('math-with-formulas.pdf', 'MATH2');

    // Check that metadata was extracted
    const { data: chunks } = await supabase
      .from('document_chunks')
      .select('metadata')
      .eq('document_id', docId);

    const hasFormulas = chunks.some(c => c.metadata?.formulas?.length > 0);
    expect(hasFormulas).toBe(true);
  });
});
```

### 3.2 Retrieval & Context Assembly

```typescript
// Test: Query → Retrieval → Context Assembly
// File: __tests__/integration/retrieval-context.test.ts

describe('Retrieval and Context Integration', () => {
  test('User query → hybrid retrieval → optimized context', async () => {
    // Prerequisite: Upload test documents
    const docId = await uploadTestDocument('sample-lesson.pdf', 'MATH1');
    
    // 1. Query the retrieval system
    const query = 'What is calculus?';
    const retrievalResult = await retrieveContextChunks(
      query,
      'MATH1',
      supabaseClient,
      { topK: 5 }
    );

    expect(retrievalResult.chunks.length).toBeGreaterThan(0);
    expect(retrievalResult.indexContent).toContain('MATH1');

    // 2. Build optimized context
    const context = await buildOptimizedContext({
      userQuery: query,
      retrievedChunks: retrievalResult.chunks,
      indexContent: retrievalResult.indexContent,
      recentMessages: [],
      conversationSummary: '',
      subjectSystemPrompt: 'You are a math tutor',
      tokenBudget: 8000,
      includeMetadata: true,
    });

    expect(context.totalTokens).toBeLessThanOrEqual(8000);
    expect(context.prompt).toContain(query);
    expect(context.tokenBreakdown.retrievedChunks).toBeGreaterThan(0);
  });

  test('Hybrid retrieval balances vector and keyword', async () => {
    // Query that should benefit from both vector and keyword search
    const query = 'integration and derivatives';
    const result = await retrieveContextChunks(query, 'MATH1', supabaseClient);

    // Verify some chunks from vector search and some from keyword
    expect(result.chunks.some(c => c.searchMethod === 'vector')).toBe(true);
    expect(result.chunks.some(c => c.searchMethod === 'keyword')).toBe(true);
  });
});
```

### 3.3 Chat API Route

```typescript
// Test: Full chat workflow via API
// File: __tests__/integration/chat-api.test.ts

describe('Chat API Route (/api/chat)', () => {
  test('User message → context → LLM → response', async () => {
    // 1. User sends message
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        subjectId: 'MATH1',
        message: 'Explain derivatives',
      }),
    });

    expect(response.status).toBe(200);

    // 2. Verify SSE stream
    const responseText = await response.text();
    const events = responseText.split('\n\n').filter(Boolean);
    
    expect(events.length).toBeGreaterThan(0);

    // 3. Parse events
    let receivedTokens = [];
    let finalDone = false;

    for (const event of events) {
      if (event.startsWith('data: ')) {
        const data = JSON.parse(event.slice(6));
        if (data.type === 'token') {
          receivedTokens.push(data.token);
        } else if (data.type === 'done') {
          finalDone = true;
          expect(data.tokensUsed).toBeGreaterThan(0);
        }
      }
    }

    const fullResponse = receivedTokens.join('');
    expect(fullResponse.length).toBeGreaterThan(10);
    expect(finalDone).toBe(true);
  });

  test('Context respects token budget in live chat', async () => {
    // This would require intercepting/logging context construction
    // Or checking the tokensUsed in the final 'done' event
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        subjectId: 'MATH1',
        message: 'Test message',
      }),
    });

    const responseText = await response.text();
    const lastEvent = responseText.trim().split('\n\n').pop();
    const finalData = JSON.parse(lastEvent.slice(6));
    
    expect(finalData.tokensUsed).toBeLessThanOrEqual(9000); // 8K budget + overhead
  });
});
```

---

## Phase 4: Performance Tests

### 4.1 Retrieval Speed

```typescript
// File: __tests__/performance/retrieval-speed.test.ts

describe('Retrieval Performance', () => {
  test('Vector search completes within 500ms', async () => {
    const start = Date.now();
    
    await retrieveContextChunks(
      'test query',
      'MATH1',
      supabaseClient,
      { topK: 5 }
    );

    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(500);
  });

  test('Context building completes within 200ms', async () => {
    const start = Date.now();

    await buildOptimizedContext({
      userQuery: 'test',
      retrievedChunks: testChunks,
      indexContent: testIndex,
      recentMessages: [],
      conversationSummary: '',
      subjectSystemPrompt: 'prompt',
      tokenBudget: 8000,
    });

    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(200);
  });

  test('Full /api/chat request handles within 2s (without LLM)', async () => {
    // Time just the context building and retrieval, not LLM call
    const start = Date.now();

    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({
        subjectId: 'MATH1',
        message: 'test',
      }),
    });

    // Wait for first token
    // This is rough; ideally measure context+retrieval time separately
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(2000);
  });
});
```

### 4.2 Token Usage Reduction

```typescript
// File: __tests__/performance/token-usage.test.ts

describe('Token Usage Metrics', () => {
  test('Optimized context uses 40%+ fewer tokens than old system', async () => {
    // Baseline: old system context
    const oldContextSize = await buildOldContext(); // ~5000 tokens (all docs)

    // New system context
    const newContext = await buildOptimizedContext({
      userQuery: 'test query',
      retrievedChunks: topChunks,
      indexContent: index,
      recentMessages: messages,
      conversationSummary: '',
      subjectSystemPrompt: 'prompt',
      tokenBudget: 8000,
    });

    const reduction = ((oldContextSize - newContext.totalTokens) / oldContextSize) * 100;
    expect(reduction).toBeGreaterThan(40);
  });

  test('Long conversations compress with summaries', async () => {
    // Add 20 messages to a chat
    for (let i = 0; i < 20; i++) {
      await addMessage(chatId, 'user', `Message ${i}`);
      await addMessage(chatId, 'assistant', `Response ${i}`);
    }

    // Trigger summary
    await maybeRefreshSummary(chatId, supabase);

    // Verify summary was created
    const { data: summary } = await supabase
      .from('summaries')
      .select('summary_text')
      .eq('chat_id', chatId)
      .single();

    expect(summary.summary_text.length).toBeGreaterThan(0);
    expect(summary.summary_text.length).toBeLessThan(
      // Much shorter than individual messages
      messages.reduce((sum, m) => sum + m.content.length, 0)
    );
  });
});
```

---

## Phase 5: Quality & Correctness Tests

### 5.1 Answer Quality

```typescript
// File: __tests__/quality/answer-quality.test.ts

describe('Answer Quality with Optimized Context', () => {
  test('Answers remain accurate with retrieved context', async () => {
    // Upload document with specific facts
    const docId = await uploadTestDocument('facts.pdf', 'HISTOIRE');
    
    // Query for those facts
    const response = await sendChatMessage(
      'HISTOIRE',
      'What is the capital of France? (from document)'
    );

    const answer = response.toLowerCase();
    expect(answer).toContain('paris');
  });

  test('Answers improve with document context vs. LLM knowledge', async () => {
    // 1. Query without uploaded documents (baseline)
    const baselineResponse = await queryLLMDirect(
      'What is the exact definition in Chapter 5 of the uploaded textbook?'
    );

    // 2. Upload document with Chapter 5
    const docId = await uploadTestDocument('textbook.pdf', 'SUBJECT');

    // 3. Query with document context
    const contextResponse = await sendChatMessage(
      'SUBJECT',
      'What is the exact definition in Chapter 5 of the uploaded textbook?'
    );

    // Context response should be more specific
    expect(contextResponse.length).toBeGreaterThan(baselineResponse.length);
  });

  test('Metadata helps answers', async () => {
    // Upload document with formulas
    const docId = await uploadTestDocument('math-formulas.pdf', 'MATH1');

    // Query about formula
    const response = await sendChatMessage(
      'MATH1',
      'What is the quadratic formula from the document?'
    );

    // Should find the formula in metadata
    expect(response).toMatch(/[a-z]\s*=\s*/i); // Contains formula-like content
  });
});
```

### 5.2 Deduplication

```typescript
// File: __tests__/quality/deduplication.test.ts

describe('Deduplication Quality', () => {
  test('Duplicate chunks are removed', async () => {
    // Upload same content twice
    const doc1 = await uploadTestDocument('content.pdf', 'MATH1');
    const doc2 = await uploadTestDocument('content-duplicate.pdf', 'MATH1');

    // Run deduplication
    await deduplicateComplete([...], supabase);

    // Verify duplicates marked or removed
    const { data: chunks } = await supabase
      .from('document_chunks')
      .select('*');

    const uniqueContents = new Set(chunks.map(c => c.content));
    expect(uniqueContents.size).toBeLessThan(chunks.length);
  });

  test('Near-duplicates with high similarity are removed', async () => {
    // Upload similar but not identical content
    const chunks = [
      { content: 'The derivative is the rate of change' },
      { content: 'The derivative represents the rate of change' },
      { content: 'Completely different topic' },
    ];

    const deduplicated = deduplicateChunks(chunks);
    expect(deduplicated.length).toBe(2); // Similar ones should be deduplicated
  });
});
```

---

## Phase 6: Deployment Verification

### 6.1 Pre-Production Checklist

- [ ] All unit tests pass
- [ ] All integration tests pass
- [ ] Performance benchmarks met (retrieval <500ms, context <200ms)
- [ ] Token usage reduction verified (40%+ reduction)
- [ ] No security vulnerabilities in dependencies
- [ ] API error handling tested (network failures, timeouts)
- [ ] Database backups configured
- [ ] Monitoring/logging configured

### 6.2 Production Validation (Post-Deployment)

```bash
# 1. Monitor error rates
- Check error logs in Sentry/LogRocket
- Alert if /api/chat error rate > 1%
- Alert if embeddings fail

# 2. Monitor latency
- Chat API P95 latency < 2s
- Retrieval P95 latency < 500ms

# 3. Monitor token usage
- Average tokens per request < 6000
- Verify cost reduction vs. old system

# 4. Smoke test
- Upload a real document
- Send a chat message
- Verify response quality
```

---

## Testing Summary

| Phase | Coverage | Status |
|-------|----------|--------|
| Unit Tests | 16 modules | To Implement |
| Integration Tests | 3 workflows | To Implement |
| Performance Tests | 2 categories | To Implement |
| Quality Tests | 2 categories | To Implement |
| **Total Tests** | **~30 test suites** | **To Implement** |

**Next Steps:**
1. Implement Jest test suites for all modules
2. Set up CI/CD pipeline to run tests
3. Deploy to staging environment
4. Run full test suite
5. Monitor production metrics
6. Iterate on any failures

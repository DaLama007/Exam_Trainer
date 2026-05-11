/**
 * Metadata Extractor: Extract formulas, glossary, concepts, code blocks from chunks
 */

export interface ChunkMetadata {
  formulas: string[];
  glossaryTerms: { term: string; definition: string }[];
  codeBlocks: { language: string; code: string }[];
  concepts: string[];
  tags: string[];
  relatedChunks?: string[];
}

/**
 * Extract all metadata from a chunk's content
 */
export function extractChunkMetadata(
  content: string,
  sectionTitle?: string,
  headingPath?: string[],
): ChunkMetadata {
  const metadata: ChunkMetadata = {
    formulas: extractFormulas(content),
    glossaryTerms: extractGlossary(content),
    codeBlocks: extractCodeBlocks(content),
    concepts: extractConcepts(content, sectionTitle, headingPath),
    tags: extractTags(content, sectionTitle, headingPath),
  };

  return metadata;
}

/**
 * Extract mathematical formulas from content
 * Looks for LaTeX patterns: $formula$ or $$formula$$
 */
export function extractFormulas(content: string): string[] {
  const formulas: string[] = [];
  const displayFormulas = content.match(/\$\$(.+?)\$\$/gs) || [];
  const inlineFormulas = content.match(/(?<!\$)\$(?!\$)(.+?)(?<!\$)\$(?!\$)/g) || [];

  for (const formula of displayFormulas) {
    const cleaned = formula.replace(/^\$\$|\$\$$/g, '').trim();
    if (cleaned) formulas.push(cleaned);
  }

  for (const formula of inlineFormulas) {
    const cleaned = formula.replace(/^\$|\$$/g, '').trim();
    if (cleaned) formulas.push(cleaned);
  }

  return Array.from(new Set(formulas)); // Deduplicate
}

/**
 * Extract glossary terms and definitions
 * Looks for patterns like "**Term**: definition" or "Term (definition)"
 */
export function extractGlossary(content: string): { term: string; definition: string }[] {
  const glossary: { term: string; definition: string }[] = [];

  // Pattern 1: **term**: definition
  const pattern1 = /\*\*([^*]+)\*\*:\s*(.+?)(?=\n|$)/g;
  let match;
  while ((match = pattern1.exec(content)) !== null) {
    glossary.push({
      term: match[1].trim(),
      definition: match[2].trim(),
    });
  }

  // Pattern 2: term (definition)
  const pattern2 = /^([A-Z][a-z\s]+)\s*\(([^)]+)\)$/gm;
  while ((match = pattern2.exec(content)) !== null) {
    glossary.push({
      term: match[1].trim(),
      definition: match[2].trim(),
    });
  }

  return glossary;
}

/**
 * Extract code blocks from content
 */
export function extractCodeBlocks(content: string): { language: string; code: string }[] {
  const codeBlocks: { language: string; code: string }[] = [];

  // Pattern: ```language\ncode\n```
  const pattern = /```(\w*)\n([\s\S]*?)\n```/g;
  let match;

  while ((match = pattern.exec(content)) !== null) {
    const language = match[1] || 'plaintext';
    const code = match[2].trim();

    if (code) {
      codeBlocks.push({ language, code });
    }
  }

  return codeBlocks;
}

/**
 * Extract key concepts from content
 * Uses heading, emphasis, and domain-specific keyword patterns
 */
export function extractConcepts(
  content: string,
  sectionTitle?: string,
  headingPath?: string[],
): string[] {
  const concepts = new Set<string>();

  // Add section title as a concept
  if (sectionTitle) {
    concepts.add(sectionTitle);
  }

  // Add heading path elements
  if (headingPath) {
    for (const heading of headingPath) {
      concepts.add(heading);
    }
  }

  // Extract bolded terms (likely important concepts)
  const boldTerms = content.match(/\*\*([^*]+)\*\*/g) || [];
  for (const term of boldTerms) {
    const cleaned = term.replace(/\*\*/g, '').trim();
    if (cleaned.length > 2 && cleaned.length < 100) {
      concepts.add(cleaned);
    }
  }

  // Extract italicized terms
  const italicTerms = content.match(/\*([^*]+)\*/g) || [];
  for (const term of italicTerms) {
    const cleaned = term.replace(/\*/g, '').trim();
    if (cleaned.length > 2 && cleaned.length < 100 && !concepts.has(cleaned)) {
      // Only add if reasonably short (likely not a sentence)
      if (cleaned.split(' ').length <= 3) {
        concepts.add(cleaned);
      }
    }
  }

  // Extract title-cased terms (potential named concepts)
  const titleCasedTerms = content.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g) || [];
  for (const term of titleCasedTerms) {
    if (term.length > 2 && term.length < 100) {
      concepts.add(term);
    }
  }

  return Array.from(concepts).filter((c) => c.length > 0);
}

/**
 * Extract tags/keywords for retrieval
 * Uses section title, headings, and identified concepts
 */
export function extractTags(
  content: string,
  sectionTitle?: string,
  headingPath?: string[],
): string[] {
  const tags = new Set<string>();

  // Add section title as tag (lowercase, with hyphens)
  if (sectionTitle) {
    tags.add(sectionTitle.toLowerCase().replace(/\s+/g, '-'));
  }

  // Add all heading path elements as tags
  if (headingPath) {
    for (const heading of headingPath) {
      tags.add(heading.toLowerCase().replace(/\s+/g, '-'));
    }
  }

  // Extract domain-specific keywords from content
  const keywords = extractDomainKeywords(content);
  for (const keyword of keywords) {
    tags.add(keyword);
  }

  // Extract hashtags if present
  const hashTags = content.match(/#[\w-]+/g) || [];
  for (const tag of hashTags) {
    tags.add(tag.substring(1).toLowerCase()); // Remove # prefix
  }

  return Array.from(tags).filter((t) => t.length > 0);
}

/**
 * Extract domain-specific keywords
 * This could be expanded with subject-specific keyword lists
 */
function extractDomainKeywords(content: string): string[] {
  const keywords: string[] = [];

  // Common mathematical terms
  const mathTerms = [
    'derivative',
    'integral',
    'limit',
    'function',
    'theorem',
    'proof',
    'equation',
    'formula',
    'algorithm',
  ];

  for (const term of mathTerms) {
    if (content.toLowerCase().includes(term)) {
      keywords.push(term);
    }
  }

  // Common programming terms
  const progTerms = ['function', 'variable', 'class', 'method', 'parameter', 'return', 'loop'];

  for (const term of progTerms) {
    if (content.toLowerCase().includes(term)) {
      keywords.push(term);
    }
  }

  return keywords;
}

/**
 * Identify relationships between chunks
 * Returns chunk IDs/indices that are related to this chunk
 */
export function findRelatedChunks(
  chunkMetadata: ChunkMetadata,
  allMetadata: ChunkMetadata[],
): string[] {
  const related: string[] = [];

  // Find chunks with overlapping concepts
  const myConcepts = new Set(chunkMetadata.concepts);
  const myTags = new Set(chunkMetadata.tags);

  for (let i = 0; i < allMetadata.length; i++) {
    const otherMetadata = allMetadata[i];

    // Count overlapping concepts and tags
    let overlapScore = 0;

    for (const concept of otherMetadata.concepts) {
      if (myConcepts.has(concept)) {
        overlapScore += 2; // Concepts are more important
      }
    }

    for (const tag of otherMetadata.tags) {
      if (myTags.has(tag)) {
        overlapScore += 1;
      }
    }

    // If significant overlap, mark as related
    if (overlapScore >= 3) {
      related.push(String(i));
    }
  }

  return related;
}

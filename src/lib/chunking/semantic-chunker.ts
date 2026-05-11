/**
 * Semantic Chunker: Split markdown into chunks by heading hierarchy
 */

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';
import type { Node } from 'unist';

interface Heading {
  depth: number;
  title: string;
}

export interface SemanticChunk {
  content: string;
  headingPath: string[];
  sectionTitle: string;
  order: number;
  estimatedTokens: number;
  startLine: number;
  endLine: number;
  metadata?: {
    formulas?: string[];
    codeBlocks?: string[];
    concepts?: string[];
  };
}

/**
 * Estimate token count for text (rough approximation)
 * Based on average of 4 characters per token
 */
function estimateTokens(text: string): number {
  // More accurate estimation: ~1.3 tokens per word on average
  const words = text.split(/\s+/).length;
  return Math.ceil(words * 1.3);
}

/**
 * Parse markdown AST and extract chunks
 */
function parseMarkdownAST(markdown: string): Node {
  const processor = unified().use(remarkParse);
  return processor.parse(markdown);
}

/**
 * Extract heading hierarchy and content
 */
interface ASTNode extends Node {
  depth?: number;
  children?: ASTNode[];
  value?: string;
}

function extractChunkData(ast: ASTNode, lines: string[]): SemanticChunk[] {
  const chunks: SemanticChunk[] = [];
  let currentHeadings: Heading[] = [];
  let currentContent: string[] = [];
  let startLine = 0;
  let order = 0;

  // Walk through AST nodes
  visit(ast, (node: ASTNode) => {
    if (node.type === 'heading') {
      // Save previous chunk if exists
      if (currentContent.length > 0) {
        const chunk = buildChunk(
          currentContent,
          currentHeadings,
          order,
          startLine,
          (node as any).position?.start?.line || 0,
        );
        if (chunk) {
          chunks.push(chunk);
          order++;
        }
        currentContent = [];
      }

      // Update heading path
      const depth = (node as any).depth || 1;
      currentHeadings = currentHeadings.slice(0, depth - 1);
      currentHeadings.push({
        depth,
        title: (node as any).children?.[0]?.value || '',
      });
      startLine = (node as any).position?.start?.line || 0;
    } else if (node.type === 'paragraph' || node.type === 'listItem' || node.type === 'code' || node.type === 'table') {
      // Accumulate content
      const nodeText = nodeToText(node);
      if (nodeText) {
        currentContent.push(nodeText);
      }
    }
  });

  // Save last chunk
  if (currentContent.length > 0) {
    const chunk = buildChunk(currentContent, currentHeadings, order, startLine, lines.length);
    if (chunk) {
      chunks.push(chunk);
    }
  }

  return chunks;
}

/**
 * Convert AST node to plain text
 */
function nodeToText(node: ASTNode): string {
  const text: string[] = [];

  function traverse(n: ASTNode) {
    if (n.type === 'text' || n.type === 'inlineCode') {
      text.push(n.value || '');
    } else if (n.children && Array.isArray(n.children)) {
      for (const child of n.children) {
        traverse(child as ASTNode);
      }
    }
  }

  traverse(node);
  return text.join('');
}

/**
 * Build a chunk from content
 */
function buildChunk(
  contentLines: string[],
  headings: Heading[],
  order: number,
  startLine: number,
  endLine: number,
): SemanticChunk | null {
  const content = contentLines.join('\n').trim();

  if (!content) return null;

  const headingPath = headings.map((h) => h.title);
  const sectionTitle = headings.length > 0 ? headings[headings.length - 1].title : 'Introduction';

  return {
    content,
    headingPath,
    sectionTitle,
    order,
    estimatedTokens: estimateTokens(content),
    startLine,
    endLine,
  };
}

/**
 * Main chunking function: split markdown by semantic structure
 */
export function chunkMarkdown(
  markdown: string,
  maxTokensPerChunk: number = 800,
): SemanticChunk[] {
  // First, try to chunk by heading hierarchy
  const lines = markdown.split('\n');
  let ast: Node;

  try {
    ast = parseMarkdownAST(markdown);
  } catch (error) {
    // If AST parsing fails, fall back to simple line-based chunking
    console.warn('AST parsing failed, using fallback chunking:', error);
    return chunkByHeadingsSimple(markdown, maxTokensPerChunk);
  }

  let chunks = extractChunkData(ast as ASTNode, lines);

  // Post-process: split chunks that exceed max token size
  chunks = postProcessChunks(chunks, maxTokensPerChunk);

  return chunks;
}

/**
 * Fallback: simple heading-based chunking without AST parsing
 */
function chunkByHeadingsSimple(
  markdown: string,
  maxTokensPerChunk: number = 800,
): SemanticChunk[] {
  const lines = markdown.split('\n');
  const chunks: SemanticChunk[] = [];
  let currentHeadings: Heading[] = [];
  let currentContent: string[] = [];
  let startLine = 0;
  let order = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch) {
      // Save previous chunk
      if (currentContent.length > 0) {
        const chunk = buildChunk(currentContent, currentHeadings, order, startLine, i);
        if (chunk) {
          chunks.push(chunk);
          order++;
        }
        currentContent = [];
      }

      // Update heading path
      const depth = headingMatch[1].length;
      currentHeadings = currentHeadings.slice(0, depth - 1);
      currentHeadings.push({
        depth,
        title: headingMatch[2],
      });
      startLine = i;
    } else {
      currentContent.push(line);
    }
  }

  // Save last chunk
  if (currentContent.length > 0) {
    const chunk = buildChunk(currentContent, currentHeadings, order, startLine, lines.length);
    if (chunk) {
      chunks.push(chunk);
    }
  }

  // Post-process to ensure token limits
  let processedChunks = postProcessChunks(chunks, maxTokensPerChunk);

  return processedChunks;
}

/**
 * Post-process chunks: split oversized chunks, merge tiny chunks
 */
function postProcessChunks(chunks: SemanticChunk[], maxTokensPerChunk: number): SemanticChunk[] {
  const processed: SemanticChunk[] = [];
  let order = 0;

  for (const chunk of chunks) {
    if (chunk.estimatedTokens <= maxTokensPerChunk) {
      // Chunk is within limits
      chunk.order = order++;
      processed.push(chunk);
    } else {
      // Split oversized chunk by paragraphs
      const subChunks = splitOversizedChunk(chunk, maxTokensPerChunk);
      for (const subChunk of subChunks) {
        subChunk.order = order++;
        processed.push(subChunk);
      }
    }
  }

  return processed;
}

/**
 * Split an oversized chunk into smaller pieces
 */
function splitOversizedChunk(chunk: SemanticChunk, maxTokens: number): SemanticChunk[] {
  const lines = chunk.content.split('\n');
  const subChunks: SemanticChunk[] = [];
  let currentLines: string[] = [];
  let currentTokens = 0;

  for (const line of lines) {
    const lineTokens = estimateTokens(line);

    if (currentTokens + lineTokens > maxTokens && currentLines.length > 0) {
      // Save current sub-chunk
      const content = currentLines.join('\n').trim();
      if (content) {
        subChunks.push({
          ...chunk,
          content,
          estimatedTokens: estimateTokens(content),
          order: 0, // Will be set by postProcessChunks
        });
      }

      currentLines = [line];
      currentTokens = lineTokens;
    } else {
      currentLines.push(line);
      currentTokens += lineTokens;
    }
  }

  // Add final sub-chunk
  if (currentLines.length > 0) {
    const content = currentLines.join('\n').trim();
    if (content) {
      subChunks.push({
        ...chunk,
        content,
        estimatedTokens: estimateTokens(content),
        order: 0, // Will be set by postProcessChunks
      });
    }
  }

  return subChunks.length > 0 ? subChunks : [chunk];
}

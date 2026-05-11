/**
 * Main Markdown Converter - Orchestrates all format-specific converters
 * Handles: PDF, DOCX, PPTX, TXT, CSV, MD
 */

import { convertPDFToMarkdown, enhancePDFTextWithHeadings } from './pdf-converter';
import { convertDOCXToMarkdown } from './docx-converter';
import { convertPPTXToMarkdown } from './pptx-converter';
import { cleanAndNormalizeMarkdown } from './cleaner';
import { normalizeMarkdownStructure } from './normalizer';

export type SupportedFileType = 'pdf' | 'docx' | 'pptx' | 'txt' | 'csv' | 'md';

interface ConversionResult {
  markdown: string;
  fileType: SupportedFileType;
  success: boolean;
  error?: string;
}

/**
 * Main conversion function - entry point for all file types
 */
export async function convertToMarkdown(
  fileBuffer: Buffer,
  filename: string,
  mimeType?: string,
): Promise<string> {
  // Detect file type
  const fileType = detectFileType(filename, mimeType);

  if (!fileType) {
    throw new Error(`Unsupported file type: ${filename}`);
  }

  // Convert based on file type
  let markdown: string;

  switch (fileType) {
    case 'pdf':
      markdown = await convertPDFToMarkdown(fileBuffer);
      // Enhance PDF text with detected headings
      markdown = enhancePDFTextWithHeadings(markdown);
      break;

    case 'docx':
      markdown = await convertDOCXToMarkdown(fileBuffer);
      break;

    case 'pptx':
      markdown = await convertPPTXToMarkdown(fileBuffer);
      break;

    case 'txt':
      markdown = fileBuffer.toString('utf-8');
      // For plain text, wrap in basic markdown structure
      markdown = enhancePlainText(markdown);
      break;

    case 'csv':
      markdown = convertCSVToMarkdown(fileBuffer.toString('utf-8'));
      break;

    case 'md':
      markdown = fileBuffer.toString('utf-8');
      break;

    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }

  // Apply universal cleaning and normalization
  markdown = cleanAndNormalizeMarkdown(markdown);
  markdown = normalizeMarkdownStructure(markdown);

  return markdown;
}

/**
 * Batch conversion with error handling
 */
export async function convertMultipleFiles(
  files: Array<{ buffer: Buffer; filename: string; mimeType?: string }>,
): Promise<ConversionResult[]> {
  const results: ConversionResult[] = [];

  for (const file of files) {
    try {
      const fileType = detectFileType(file.filename, file.mimeType) || 'txt';
      const markdown = await convertToMarkdown(file.buffer, file.filename, file.mimeType);

      results.push({
        markdown,
        fileType,
        success: true,
      });
    } catch (error) {
      const fileType = detectFileType(file.filename, file.mimeType) || 'txt';
      results.push({
        markdown: '',
        fileType,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return results;
}

/**
 * Detect file type from filename and/or MIME type
 */
export function detectFileType(filename: string, mimeType?: string): SupportedFileType | null {
  const ext = filename.split('.').pop()?.toLowerCase();

  // Check extension first
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx' || ext === 'doc') return 'docx';
  if (ext === 'pptx' || ext === 'ppt') return 'pptx';
  if (ext === 'txt') return 'txt';
  if (ext === 'csv') return 'csv';
  if (ext === 'md' || ext === 'markdown') return 'md';

  // Check MIME type if extension not recognized
  if (mimeType) {
    if (mimeType.includes('pdf')) return 'pdf';
    if (mimeType.includes('word') || mimeType.includes('docx')) return 'docx';
    if (mimeType.includes('powerpoint') || mimeType.includes('pptx')) return 'pptx';
    if (mimeType.includes('csv')) return 'csv';
    if (mimeType.includes('markdown')) return 'md';
    if (mimeType.includes('text')) return 'txt';
  }

  // Default to txt if ambiguous
  return null;
}

/**
 * Enhance plain text with basic markdown structure
 */
function enhancePlainText(text: string): string {
  const lines = text.split('\n');
  const enhanced: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      enhanced.push('');
      continue;
    }

    // Heuristic: if line is significantly indented, it's likely a heading or list item
    const leadingSpaces = line.match(/^\s*/)?.[0].length || 0;

    // If very short and caps, likely a heading
    if (trimmed.length < 60 && /^[A-Z\s]+$/.test(trimmed)) {
      enhanced.push(`## ${trimmed}`);
    } else if (leadingSpaces > 0 && trimmed.match(/^[-•*]\s/)) {
      // Already a list item, keep as-is
      enhanced.push(line);
    } else {
      enhanced.push(line);
    }
  }

  return enhanced.join('\n');
}

/**
 * Convert CSV to markdown table
 */
function convertCSVToMarkdown(csv: string): string {
  const lines = csv.split('\n').filter((line) => line.trim());

  if (lines.length === 0) {
    return '';
  }

  // Parse CSV (simple approach, handles basic CSVs)
  const rows = lines.map((line) => parseCSVLine(line));

  if (rows.length === 0) {
    return '';
  }

  // Build markdown table
  const markdown: string[] = [];

  // Header row
  const headerRow = rows[0];
  markdown.push('| ' + headerRow.join(' | ') + ' |');

  // Separator row
  const separatorRow = headerRow.map(() => '---');
  markdown.push('| ' + separatorRow.join(' | ') + ' |');

  // Data rows
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    // Pad row to match header length
    while (row.length < headerRow.length) {
      row.push('');
    }
    markdown.push('| ' + row.slice(0, headerRow.length).join(' | ') + ' |');
  }

  return markdown.join('\n');
}

/**
 * Simple CSV line parser (handles quoted fields)
 */
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        // Escaped quote
        current += '"';
        i++;
      } else {
        // Toggle quote state
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      // Field separator
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  result.push(current.trim());
  return result;
}

/**
 * Get summary statistics about converted markdown
 */
export function getMarkdownStats(markdown: string): {
  characterCount: number;
  lineCount: number;
  wordCount: number;
  headingCount: number;
  codeBlockCount: number;
  listItemCount: number;
} {
  const lines = markdown.split('\n');
  const words = markdown.split(/\s+/).filter((w) => w.length > 0);

  const headingCount = (markdown.match(/^#{1,6}\s/gm) || []).length;
  const codeBlockCount = (markdown.match(/^```/gm) || []).length / 2; // Opening + closing
  const listItemCount = (markdown.match(/^[-*+]\s/gm) || []).length;

  return {
    characterCount: markdown.length,
    lineCount: lines.length,
    wordCount: words.length,
    headingCount,
    codeBlockCount: Math.floor(codeBlockCount),
    listItemCount,
  };
}

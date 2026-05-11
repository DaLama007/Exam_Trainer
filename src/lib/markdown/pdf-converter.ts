/**
 * PDF to Markdown converter using pdf-parse
 */

// Dynamically import pdf-parse at runtime to support CJS/ESM interop

interface PDFMetadata {
  numPages: number;
  isEncrypted: boolean;
}

/**
 * Extract text from PDF buffer and convert to markdown with structure
 */
export async function convertPDFToMarkdown(pdfBuffer: Buffer): Promise<string> {
  try {
    const pdfParseMod = await import('pdf-parse');
    const pdfParseFunc = ('default' in pdfParseMod ? pdfParseMod.default : pdfParseMod) as (
      buffer: Buffer
    ) => Promise<{ text?: string; numpages?: number; numPages?: number }>;
    const data = await pdfParseFunc(pdfBuffer);

    // Extract text and metadata
    const text = data.text || '';
    const numPages = data.numpages || data.numPages || 1;

    if (!text || text.trim().length === 0) {
      throw new Error('No text content found in PDF');
    }

    // Split by page and add page markers
    const pages = splitPDFByPages(text, numPages);
    let markdown = '';

    pages.forEach((pageContent, index) => {
      const pageNum = index + 1;

      // Add page separator as a heading if there are multiple pages
      if (pages.length > 1) {
        markdown += `\n## Page ${pageNum}\n\n`;
      }

      markdown += pageContent + '\n';
    });

    return markdown;
  } catch (error) {
    throw new Error(`Failed to parse PDF: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Split PDF text into logical sections (by page breaks or content)
 */
function splitPDFByPages(text: string, pageCount: number): string[] {
  // Try to detect page breaks in the extracted text
  const pageBreakPatterns = [
    /\n\s*(?:Page\s+\d+|p\.\s*\d+)\s*\n/g, // "Page N" markers
    /\f/g, // Form feed character
  ];

  let workingText = text;

  // Try to split by form feeds first (more reliable)
  if (text.includes('\f')) {
    return text.split('\f').filter((p) => p.trim().length > 0);
  }

  // Fallback: split roughly by content length and heuristics
  if (pageCount > 1) {
    const roughChunkSize = text.length / pageCount;
    const pages: string[] = [];
    let currentPage = '';

    const lines = text.split('\n');
    for (const line of lines) {
      currentPage += line + '\n';

      if (currentPage.length > roughChunkSize && line.trim().length === 0) {
        pages.push(currentPage.trim());
        currentPage = '';
      }
    }

    if (currentPage.trim().length > 0) {
      pages.push(currentPage.trim());
    }

    return pages.length > 0 ? pages : [text];
  }

  return [text];
}

/**
 * Detect potential headings in PDF text using heuristics
 * (PDFs often don't preserve heading markup)
 */
export function detectHeadingsInPDFText(text: string): Map<string, number> {
  const headingCandidates = new Map<string, number>();
  const lines = text.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.length === 0) continue;

    // Heuristic 1: All caps text (likely a heading)
    if (/^[A-Z\s\d\W]{5,}$/.test(trimmed) && trimmed.length > 5) {
      headingCandidates.set(trimmed, (headingCandidates.get(trimmed) || 0) + 1);
    }

    // Heuristic 2: Title case at start of line with common heading keywords
    if (/^([A-Z][a-z]+\s+)*[A-Z][a-z]+(\s|$)/.test(trimmed)) {
      const headingKeywords = [
        'Chapter',
        'Section',
        'Introduction',
        'Conclusion',
        'Summary',
        'Overview',
        'Background',
        'Definition',
        'Example',
        'Exercise',
        'Theorem',
        'Lemma',
        'Proof',
      ];

      if (headingKeywords.some((kw) => trimmed.startsWith(kw))) {
        headingCandidates.set(trimmed, (headingCandidates.get(trimmed) || 0) + 1);
      }
    }

    // Heuristic 3: Numbered headings (e.g., "1. Introduction", "1.1 Background")
    if (/^\d+(\.\d+)*\s+[A-Z]/.test(trimmed)) {
      headingCandidates.set(trimmed, (headingCandidates.get(trimmed) || 0) + 1);
    }
  }

  // Filter out overly common lines (not really headings)
  for (const [heading, count] of headingCandidates) {
    if (count > 5 && heading.length < 10) {
      // Too common, likely not a unique heading
      headingCandidates.delete(heading);
    }
  }

  return headingCandidates;
}

/**
 * Convert detected headings in PDF text to markdown format
 */
export function enhancePDFTextWithHeadings(text: string): string {
  const headings = detectHeadingsInPDFText(text);
  let enhanced = text;

  // Replace detected headings with markdown format
  for (const heading of headings.keys()) {
    const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${escapedHeading}$`, 'gm');
    enhanced = enhanced.replace(pattern, `## ${heading}`);
  }

  return enhanced;
}

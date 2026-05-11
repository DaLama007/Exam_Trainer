/**
 * DOCX to Markdown converter using mammoth
 */

import mammoth from 'mammoth';

/**
 * Convert DOCX buffer to markdown preserving formatting
 */
export async function convertDOCXToMarkdown(docxBuffer: Buffer): Promise<string> {
  try {
    // Mammoth converts to HTML by default, we'll then convert HTML to Markdown
    const result = await mammoth.convertToHtml({ buffer: docxBuffer });

    // Convert HTML to basic markdown
    const markdown = htmlToMarkdown(result.value);

    if (!markdown || markdown.trim().length === 0) {
      throw new Error('No content extracted from DOCX');
    }

    return markdown;
  } catch (error) {
    throw new Error(
      `Failed to parse DOCX: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Convert HTML (from mammoth) to markdown
 * Mammoth produces semantic HTML with heading tags preserved
 */
function htmlToMarkdown(html: string): string {
  let markdown = html;

  // Headings: <h1> → #, <h2> → ##, etc.
  markdown = markdown.replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n');
  markdown = markdown.replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n');
  markdown = markdown.replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n');
  markdown = markdown.replace(/<h4[^>]*>(.*?)<\/h4>/gi, '#### $1\n');
  markdown = markdown.replace(/<h5[^>]*>(.*?)<\/h5>/gi, '##### $1\n');
  markdown = markdown.replace(/<h6[^>]*>(.*?)<\/h6>/gi, '###### $1\n');

  // Paragraphs: <p> → double newline
  markdown = markdown.replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n');

  // Line breaks: <br> → newline
  markdown = markdown.replace(/<br\s*\/?>/gi, '\n');

  // Bold: <strong> or <b> → **text**
  markdown = markdown.replace(/<(?:strong|b)[^>]*>(.*?)<\/(?:strong|b)>/gi, '**$1**');

  // Italic: <em> or <i> → *text*
  markdown = markdown.replace(/<(?:em|i)[^>]*>(.*?)<\/(?:em|i)>/gi, '*$1*');

  // Code: <code> → `text`
  markdown = markdown.replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`');

  // Links: <a href="url">text</a> → [text](url)
  markdown = markdown.replace(/<a\s+href=["'](.*?)["'][^>]*>(.*?)<\/a>/gi, '[$2]($1)');

  // Lists: <ul> and <li> → markdown lists
  // This is simplified; better approach would be to parse tree structure
  markdown = markdown.replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n');
  markdown = markdown.replace(/<\/?ul[^>]*>/gi, '');
  markdown = markdown.replace(/<\/?ol[^>]*>/gi, '');

  // Tables: Preserve structure (mammoth may have already converted)
  // For now, we'll keep basic table HTML and clean it later
  markdown = markdown.replace(/<td[^>]*>/gi, '| ');
  markdown = markdown.replace(/<\/td>/gi, ' ');
  markdown = markdown.replace(/<tr[^>]*>/gi, '');
  markdown = markdown.replace(/<\/tr>/gi, '|\n');
  markdown = markdown.replace(/<table[^>]*>/gi, '');
  markdown = markdown.replace(/<\/table>/gi, '');

  // Remove remaining HTML tags
  markdown = markdown.replace(/<[^>]+>/g, '');

  // Decode HTML entities
  markdown = decodeHTMLEntities(markdown);

  // Clean up excessive whitespace
  markdown = markdown
    .replace(/\n\n\n+/g, '\n\n') // Max 2 consecutive newlines
    .replace(/^\s+|\s+$/g, ''); // Trim start/end

  return markdown;
}

/**
 * Decode HTML entities (e.g., &nbsp; → space, &lt; → <)
 */
function decodeHTMLEntities(text: string): string {
  const entities: Record<string, string> = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&amp;': '&',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&cent;': '¢',
    '&pound;': '£',
    '&yen;': '¥',
    '&euro;': '€',
  };

  let decoded = text;
  for (const [entity, char] of Object.entries(entities)) {
    decoded = decoded.replace(new RegExp(entity, 'g'), char);
  }

  // Decode numeric entities (&#123; or &#x7B;)
  decoded = decoded.replace(/&#(\d+);/g, (_, code) => {
    return String.fromCharCode(parseInt(code, 10));
  });
  decoded = decoded.replace(/&#x([0-9a-fA-F]+);/g, (_, code) => {
    return String.fromCharCode(parseInt(code, 16));
  });

  return decoded;
}

/**
 * Extract table structure from DOCX and convert to markdown tables
 * Note: This is simplified; for complex tables, manual review recommended
 */
export function extractTablesFromHTML(html: string): string {
  // This would require more complex HTML parsing
  // For now, return as-is (tables will be converted to basic text in htmlToMarkdown)
  return html;
}

/**
 * Markdown cleaner: Remove OCR artifacts, normalize whitespace, fix encoding issues
 */

/**
 * Remove common OCR artifacts and normalize text
 */
export function cleanMarkdown(text: string): string {
  let cleaned = text;

  // Fix encoding issues (mojibake, garbled characters)
  cleaned = cleaned
    .replace(/\xad/g, '') // Remove soft hyphens
    .replace(/\u200b/g, '') // Remove zero-width space
    .replace(/\u200c/g, '') // Remove zero-width non-joiner
    .replace(/\u200d/g, '') // Remove zero-width joiner
    .replace(/\ufeff/g, ''); // Remove zero-width no-break space (BOM)

  // Remove page numbers and page breaks
  cleaned = cleaned
    .replace(/^Page \d+\s*$/gm, '') // Remove "Page N" on its own line
    .replace(/^p\. \d+\s*$/gm, '') // Remove "p. N" format
    .replace(/^pp\. \d+-\d+\s*$/gm, '') // Remove "pp. N-M" format
    .replace(/^\d{1,4}\s*$/gm, (match) => {
      // Only remove if it's likely a page number (1-4 digits alone)
      const num = parseInt(match.trim(), 10);
      return num > 0 && num < 10000 ? '' : match;
    })
    .replace(/\n\s*[-─═]\s*\n/g, '\n'); // Remove page break lines

  // Remove repeated headers/footers (common OCR issue)
  // Look for repeated lines and keep only first
  const lines = cleaned.split('\n');
  let prevLine = '';
  cleaned = lines
    .filter((line) => {
      const isSame = line === prevLine && line.trim().length > 0;
      prevLine = line;
      return !isSame;
    })
    .join('\n');

  // Remove OCR garbage (random character sequences)
  // Detect patterns like: multiple consecutive non-ASCII chars, or keyboard mashing
  cleaned = cleaned
    .split('\n')
    .filter((line) => {
      if (line.trim().length === 0) return true;
      
      // Check for excessive non-ASCII characters in a line (likely OCR garbage)
      const nonAsciiRatio = (line.match(/[^\x00-\x7F]/g) || []).length / line.length;
      if (nonAsciiRatio > 0.3) return false; // More than 30% non-ASCII = likely garbage
      
      // Check for keyboard mashing patterns (e.g., "sdfghjk")
      if (/[a-z]{5,}(?=[a-z]{3,})/i.test(line) && line.length < 20) {
        // Might be keyboard mashing, but keep if it's a normal word
        const words = line.split(/\s+/);
        if (words.some(w => !/[aeiou]/i.test(w))) return false; // No vowels = likely garbage
      }
      
      return true;
    })
    .join('\n');

  // Remove repeated whitespace but preserve intentional blank lines (max 2)
  cleaned = cleaned.replace(/\n\n\n+/g, '\n\n');

  // Normalize whitespace: trim trailing spaces, fix tabs
  cleaned = cleaned
    .split('\n')
    .map((line) => line.replace(/\s+$/g, '').replace(/\t/g, '  ')) // Tabs to 2 spaces
    .join('\n');

  // Remove leading/trailing blank lines
  cleaned = cleaned.replace(/^\n+|\n+$/g, '');

  // Fix common OCR mistakes in numbers and punctuation
  cleaned = cleaned
    .replace(/([0-9])\s+([0-9])/g, '$1$2') // Remove spaces between digits
    .replace(/0O/g, '00') // O instead of 0
    .replace(/l0/g, '10') // l (letter) instead of 1
    .replace(/1l/g, '11') // Similar replacements
    .replace(/\|\s*\(/g, '|(') // Fix spacing before parentheses
    .replace(/\s{2,}([.,:;!?])/g, '$1'); // Remove spaces before punctuation

  return cleaned;
}

/**
 * Remove or mask embedded binary/image data from text
 */
export function removeEmbeddedBinaries(text: string): string {
  let cleaned = text;

  // Remove base64-like patterns (very long strings of alphanumeric + /+=)
  cleaned = cleaned.replace(/(?:^|\n)(?:[A-Za-z0-9+/]{100,}={0,2})(?:\n|$)/g, '\n');

  // Remove hex dumps
  cleaned = cleaned.replace(/(?:^|\n)(?:[0-9a-fA-F]{2}\s){8,}(?:\n|$)/g, '\n');

  // Remove patterns that look like binary data
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

  return cleaned;
}

/**
 * Normalize line endings and ensure consistent line breaks
 */
export function normalizeLineEndings(text: string): string {
  // Convert all line endings to \n
  return text
    .replace(/\r\n/g, '\n') // Windows
    .replace(/\r/g, '\n'); // Old Mac
}

/**
 * Main cleaning pipeline
 */
export function cleanAndNormalizeMarkdown(text: string): string {
  let result = text;

  // Step 1: Normalize line endings
  result = normalizeLineEndings(result);

  // Step 2: Remove embedded binaries
  result = removeEmbeddedBinaries(result);

  // Step 3: Clean OCR artifacts and normalize
  result = cleanMarkdown(result);

  return result;
}

/**
 * Markdown normalizer: Fix heading hierarchy, validate structure, fix lists/tables
 */

/**
 * Normalize heading levels to ensure consistent hierarchy (no skips)
 * Convert # → ##, ensure H1 is used consistently
 */
export function normalizeHeadingHierarchy(markdown: string): string {
  const lines = markdown.split('\n');
  let minHeadingLevel: number | null = null;
  let normalizedLines: string[] = [];

  // First pass: find minimum heading level
  for (const line of lines) {
    const match = line.match(/^(#+)\s/);
    if (match) {
      const level = match[1].length;
      if (minHeadingLevel === null || level < minHeadingLevel) {
        minHeadingLevel = level;
      }
    }
  }

  // If no headings found, return as-is
  if (minHeadingLevel === null) {
    return markdown;
  }

  // Second pass: normalize heading levels (shift all to start at #)
  const shift = minHeadingLevel - 1;

  for (const line of lines) {
    const match = line.match(/^(#+)(\s.*)$/);
    if (match) {
      const currentLevel = match[1].length;
      const newLevel = Math.max(1, currentLevel - shift);
      const newHeading = '#'.repeat(newLevel) + match[2];
      normalizedLines.push(newHeading);
    } else {
      normalizedLines.push(line);
    }
  }

  return normalizedLines.join('\n');
}

/**
 * Ensure heading hierarchy is valid (no jumps from H1 to H3, etc.)
 */
export function validateHeadingHierarchy(markdown: string): string {
  const lines = markdown.split('\n');
  const validatedLines: string[] = [];
  let lastHeadingLevel = 0;

  for (const line of lines) {
    const match = line.match(/^(#+)\s/);
    if (match) {
      const level = match[1].length;

      // If jumping more than 1 level, add intermediate headings or adjust
      if (level > lastHeadingLevel + 1 && lastHeadingLevel > 0) {
        // Reduce to max +1 level jump
        const newLevel = lastHeadingLevel + 1;
        const heading = line.substring(level); // Get content after ###
        validatedLines.push('#'.repeat(newLevel) + heading);
        lastHeadingLevel = newLevel;
      } else {
        validatedLines.push(line);
        lastHeadingLevel = level;
      }
    } else {
      validatedLines.push(line);
    }
  }

  return validatedLines.join('\n');
}

/**
 * Fix orphaned list items and ensure proper list formatting
 */
export function normalizeListFormatting(markdown: string): string {
  const lines = markdown.split('\n');
  const normalizedLines: string[] = [];
  let inList = false;
  let prevWasListItem = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isListItem = /^[-*+]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed);

    if (isListItem) {
      // Ensure proper indentation (list items should start with -, *, +, or digit.)
      const match = trimmed.match(/^([-*+]|\d+\.)\s(.*)/);
      if (match) {
        const prefix = match[1];
        const content = match[2];
        normalizedLines.push(`${prefix} ${content}`);
        inList = true;
        prevWasListItem = true;
      } else {
        normalizedLines.push(line);
      }
    } else if (trimmed === '') {
      // Blank line
      if (prevWasListItem && inList) {
        // Keep one blank line between list sections
        normalizedLines.push('');
      } else if (normalizedLines.length > 0 && normalizedLines[normalizedLines.length - 1] !== '') {
        normalizedLines.push('');
      }
      inList = false;
      prevWasListItem = false;
    } else {
      // Regular content
      if (inList && !isListItem && trimmed.length > 0) {
        inList = false;
      }
      normalizedLines.push(line);
      prevWasListItem = false;
    }
  }

  return normalizedLines.join('\n');
}

/**
 * Fix markdown table formatting
 */
export function normalizeTableFormatting(markdown: string): string {
  const lines = markdown.split('\n');
  const normalizedLines: string[] = [];
  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check if this looks like a table row (contains |)
    if (trimmed.includes('|')) {
      inTable = true;

      // Clean up pipes: remove leading/trailing if present
      const cleaned = trimmed.replace(/^\|?\s*/, '').replace(/\s*\|?$/, '');
      const cells = cleaned.split('|').map(c => c.trim());

      // Reconstruct with proper spacing
      const formatted = '| ' + cells.join(' | ') + ' |';
      normalizedLines.push(formatted);

      // If next line is a separator line, normalize it too
      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1].trim();
        if (/^[-|:\s]+$/.test(nextLine)) {
          // This is a table separator
          const cellCount = cells.length;
          const separator = '| ' + Array(cellCount).fill('---').join(' | ') + ' |';
          normalizedLines.push(separator);
          i++; // Skip the next line since we've processed it
          inTable = true;
          continue;
        }
      }
    } else {
      if (trimmed.length > 0 && inTable) {
        inTable = false;
        normalizedLines.push(''); // Add blank line after table
      }
      normalizedLines.push(line);
    }
  }

  return normalizedLines.join('\n');
}

/**
 * Ensure code blocks have language specified (or default to plaintext)
 */
export function normalizeCodeBlocks(markdown: string): string {
  return markdown.replace(/^```\s*$/gm, '```plaintext');
}

/**
 * Remove consecutive blank lines (max 2 allowed)
 */
export function removeExcessiveBlankLines(markdown: string): string {
  return markdown.replace(/\n\n\n+/g, '\n\n');
}

/**
 * Main normalization pipeline
 */
export function normalizeMarkdownStructure(markdown: string): string {
  let result = markdown;

  // Step 1: Normalize heading hierarchy
  result = normalizeHeadingHierarchy(result);

  // Step 2: Validate heading hierarchy (no jumps)
  result = validateHeadingHierarchy(result);

  // Step 3: Normalize list formatting
  result = normalizeListFormatting(result);

  // Step 4: Normalize table formatting
  result = normalizeTableFormatting(result);

  // Step 5: Normalize code blocks
  result = normalizeCodeBlocks(result);

  // Step 6: Remove excessive blank lines
  result = removeExcessiveBlankLines(result);

  return result;
}

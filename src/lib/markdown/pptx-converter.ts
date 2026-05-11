/**
 * PPTX to Markdown converter
 * Converts PowerPoint slides to markdown with slide structure
 */

import JSZip from 'jszip';
import * as fastXmlParser from 'fast-xml-parser';

interface SlideContent {
  title: string;
  content: string[];
  notes?: string;
}

/**
 * Extract text content from PPTX file
 * PPTX is a ZIP archive containing XML files
 */
export async function convertPPTXToMarkdown(pptxBuffer: Buffer): Promise<string> {
  try {
    const zip = new JSZip();
    await zip.loadAsync(pptxBuffer);

    const slides: SlideContent[] = [];

    // Find all slide files (ppt/slides/slide1.xml, slide2.xml, etc.)
    const slideFiles = Object.keys(zip.files).filter(
      (name) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(name) && !name.includes('_rels'),
    );

    // Sort slides by number
    slideFiles.sort((a, b) => {
      const numA = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const numB = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return numA - numB;
    });

    // Extract content from each slide
    for (const slideFile of slideFiles) {
      const slideXml = await zip.file(slideFile)?.async('string');
      if (!slideXml) continue;

      const slideNum = parseInt(slideFile.match(/\d+/)?.[0] || '0', 10);
      const slide = extractSlideContent(slideXml, slideNum);
      slides.push(slide);
    }

    if (slides.length === 0) {
      throw new Error('No slides found in PPTX');
    }

    // Convert slides to markdown
    return slidesToMarkdown(slides);
  } catch (error) {
    throw new Error(
      `Failed to parse PPTX: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Extract text from a single slide XML
 */
function extractSlideContent(slideXml: string, slideNum: number): SlideContent {
  try {
    const options = {
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      textNodeName: '#text',
      parseTagValue: true,
    };

    const parsed = (fastXmlParser as any).parse(slideXml, options);

    let title = '';
    const content: string[] = [];
    let notes = '';

    // Navigate to slide content
    const slide = parsed['p:sld'];
    if (!slide) return { title: `Slide ${slideNum}`, content: [], notes: '' };

    const cSld = slide['p:cSld'];
    if (!cSld) return { title: `Slide ${slideNum}`, content: [], notes: '' };

    const spTree = cSld['p:spTree'];
    if (!spTree) return { title: `Slide ${slideNum}`, content: [], notes: '' };

    // Extract shapes (which contain text)
    const shapes = Array.isArray(spTree['p:sp'])
      ? spTree['p:sp']
      : spTree['p:sp']
        ? [spTree['p:sp']]
        : [];

    for (const shape of shapes) {
      const txBody = shape['p:txBody'];
      if (!txBody) continue;

      const text = extractTextFromTxBody(txBody);
      if (text) {
        if (!title && !content.length) {
          // First text is likely the title
          title = text;
        } else {
          content.push(text);
        }
      }
    }

    // Extract notes if present (usually in ppt/notesSlides/notesSlide1.xml)
    // For simplicity, skipping notes extraction for now

    if (!title) {
      title = `Slide ${slideNum}`;
    }

    return { title, content, notes };
  } catch (error) {
    return {
      title: `Slide ${slideNum}`,
      content: ['[Error extracting content]'],
      notes: '',
    };
  }
}

/**
 * Extract text from text body (txBody) element
 */
function extractTextFromTxBody(txBody: any): string {
  const paragraphs = Array.isArray(txBody['a:p'])
    ? txBody['a:p']
    : txBody['a:p']
      ? [txBody['a:p']]
      : [];

  const texts: string[] = [];

  for (const para of paragraphs) {
    const paraText = extractTextFromParagraph(para);
    if (paraText) {
      texts.push(paraText);
    }
  }

  return texts.join('\n');
}

/**
 * Extract text from a paragraph (a:p) element
 */
function extractTextFromParagraph(para: any): string {
  const runs = Array.isArray(para['a:r']) ? para['a:r'] : para['a:r'] ? [para['a:r']] : [];

  const texts: string[] = [];

  for (const run of runs) {
    const t = run['a:t'];
    if (t) {
      texts.push(typeof t === 'string' ? t : '');
    }
  }

  // Also handle text elements directly in paragraph
  if (para['a:t']) {
    texts.push(typeof para['a:t'] === 'string' ? para['a:t'] : '');
  }

  return texts.join('');
}

/**
 * Convert extracted slides to markdown format
 */
function slidesToMarkdown(slides: SlideContent[]): string {
  const markdown: string[] = [];

  slides.forEach((slide, index) => {
    const slideNum = index + 1;

    // Add slide heading
    markdown.push(`## Slide ${slideNum}: ${slide.title}`);
    markdown.push('');

    // Add content
    for (const contentLine of slide.content) {
      if (contentLine.trim()) {
        markdown.push(`- ${contentLine}`);
      }
    }

    // Add notes if present
    if (slide.notes && slide.notes.trim()) {
      markdown.push('');
      markdown.push('> **Notes:** ' + slide.notes);
    }

    markdown.push('');
  });

  return markdown.join('\n');
}

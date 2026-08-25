import JSZip from 'jszip';
import mammoth from 'mammoth';
import {
  AnswerOption,
  AnswerDetectionStatus,
  AnswerDetectionConfidence,
  AnswerDetectionSettings,
  QuestionOption,
  QuestionOptionFormatting,
} from '../types';
import {
  DEFAULT_DETECTION_SETTINGS,
  RawTextRun,
  OptionCandidateRaw,
  detectQuestionAnswer,
  analyzeColor,
  analyzeHighlight,
} from './answerDetectionEngine';

export type SupportedWordExtension = '.docx' | '.doc' | '.docm' | '.dot' | '.dotx' | '.dotm';

export interface WordFormatInfo {
  extension: string;
  formatName: string;
  mimeType: string;
  isSupported: boolean;
  isOpenXml: boolean;
  isLegacyBinary: boolean;
  sizeFormatted: string;
  sizeBytes: number;
}

export interface ParsedWordQuestion {
  tempId: string;
  sourceFileName: string;
  question_number: number;
  content: string;
  // Flexible array of options (supports 2, 3, 4, 5+ options)
  options: QuestionOption[];
  // Legacy 4-option fields for backward compatibility
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  is_bold_a?: boolean;
  is_bold_b?: boolean;
  is_bold_c?: boolean;
  is_bold_d?: boolean;
  bold_options: AnswerOption[];
  explicit_answer?: AnswerOption | null;
  correct_answer: AnswerOption | null;
  answerSource?: 'EXPLICIT_MARKER' | 'END_OF_FILE_KEY' | 'DIFFERENTIAL_FORMAT' | 'MANUAL' | 'NONE';
  detection_method: 'DIFFERENTIAL_FORMAT' | 'BOLD' | 'COLOR' | 'HIGHLIGHT' | 'EXPLICIT_TEXT' | 'MANUAL' | 'NONE';
  status: 'VALID_CONFIRMED' | 'VALID_EXPLICIT' | 'AMBIGUOUS' | 'NEEDS_REVIEW' | 'MANUAL_CONFIRMED';
  detectionStatus: AnswerDetectionStatus;
  detectionConfidence: AnswerDetectionConfidence;
  detectionReason: string;
  detectedScores?: Record<string, number>;
  signalsDetected?: Record<string, string[]>;
  warning?: string;
  category?: string;
  explanation?: string;
  points?: number;
  isDuplicate?: boolean;
  duplicateWithId?: string;
  duplicateSourceName?: string;
  rawCandidateRuns?: OptionCandidateRaw[];
}

export interface ParseWordResult {
  success: boolean;
  fileName: string;
  formatInfo: WordFormatInfo;
  totalQuestions: number;
  validCount: number;
  highConfidenceCount: number;
  mediumConfidenceCount: number;
  ambiguousCount: number;
  needsReviewCount: number;
  explicitDetectedCount: number;
  questions: ParsedWordQuestion[];
  warnings: string[];
  rawTextPreview?: string;
  isEncrypted?: boolean;
  isCorrupted?: boolean;
  hasTables?: boolean;
  debugParagraphs?: RawXmlParagraph[];
  endOfFileAnswerKeysFound?: number;
}

export interface MultiFileParseResult {
  success: boolean;
  totalFiles: number;
  fileResults: Array<{
    fileName: string;
    formatName: string;
    sizeFormatted: string;
    questionCount: number;
    validCount: number;
    status: 'OK' | 'ERROR' | 'PASSWORD_PROTECTED';
    error?: string;
  }>;
  totalQuestions: number;
  validCount: number;
  highConfidenceCount: number;
  mediumConfidenceCount: number;
  ambiguousCount: number;
  needsReviewCount: number;
  duplicateCount: number;
  questions: ParsedWordQuestion[];
  warnings: string[];
}

export const SUPPORTED_WORD_EXTENSIONS: SupportedWordExtension[] = [
  '.docx',
  '.doc',
  '.docm',
  '.dotx',
  '.dot',
  '.dotm',
];

export const ACCEPTED_WORD_TYPES_STRING =
  '.doc,.docx,.docm,.dot,.dotx,.dotm,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-word.document.macroEnabled.12,application/vnd.openxmlformats-officedocument.wordprocessingml.template,application/vnd.ms-word.template.macroEnabled.12';

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function getFileFormatInfo(file: File | { name: string; size?: number; type?: string }): WordFormatInfo {
  const fileName = file.name.toLowerCase();
  const ext = ('.' + fileName.split('.').pop()) as SupportedWordExtension;
  const sizeBytes = file.size || 0;
  const sizeFormatted = formatFileSize(sizeBytes);

  let formatName = 'Tài liệu không xác định';
  let isSupported = false;
  let isOpenXml = false;
  let isLegacyBinary = false;
  let mimeType = file.type || '';

  switch (ext) {
    case '.docx':
      formatName = 'Microsoft Word (.docx)';
      isSupported = true;
      isOpenXml = true;
      mimeType = mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      break;
    case '.doc':
      formatName = 'Microsoft Word 97-2004 (.doc)';
      isSupported = true;
      isLegacyBinary = true;
      mimeType = mimeType || 'application/msword';
      break;
    case '.docm':
      formatName = 'Microsoft Word Macro-Enabled (.docm)';
      isSupported = true;
      isOpenXml = true;
      mimeType = mimeType || 'application/vnd.ms-word.document.macroEnabled.12';
      break;
    case '.dotx':
      formatName = 'Microsoft Word Template (.dotx)';
      isSupported = true;
      isOpenXml = true;
      mimeType = mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';
      break;
    case '.dot':
      formatName = 'Microsoft Word 97-2004 Template (.dot)';
      isSupported = true;
      isLegacyBinary = true;
      mimeType = mimeType || 'application/msword';
      break;
    case '.dotm':
      formatName = 'Microsoft Word Macro Template (.dotm)';
      isSupported = true;
      isOpenXml = true;
      mimeType = mimeType || 'application/vnd.ms-word.template.macroEnabled.12';
      break;
    default:
      formatName = `Tệp ${(ext as string)?.toUpperCase() || 'không rõ'}`;
      isSupported = false;
  }

  return {
    extension: ext,
    formatName,
    mimeType,
    isSupported,
    isOpenXml,
    isLegacyBinary,
    sizeFormatted,
    sizeBytes,
  };
}

export function cleanText(str: string): string {
  if (!str) return '';
  return str
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // remove zero-width spaces
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RawXmlParagraph {
  text: string;
  runs: RawTextRun[];
  html: string;
  isAllBold: boolean;
  isTableRow?: boolean;
  tableCells?: Array<{ text: string; runs: RawTextRun[]; isBold: boolean }>;
}

/**
 * Universal helper to extract nodes regardless of namespace
 */
function getChildElementsByTag(parent: Element, tagName: string): Element[] {
  const list: Element[] = [];
  const local = tagName.toLowerCase();
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    const name = (child.localName || child.tagName || '').toLowerCase().replace(/^w:/, '');
    if (name === local) {
      list.push(child);
    }
  }
  return list;
}

/**
 * Parses XML OpenXML Word document (docx, docm, dotx, dotm)
 * Deeply extracts Run formatting: Bold, Italic, Underline, Color, Highlight, Font, Size, Shading.
 */
async function extractXmlParagraphs(arrayBuffer: ArrayBuffer): Promise<{ paragraphs: RawXmlParagraph[]; hasTables: boolean }> {
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const documentXmlFile = zip.file('word/document.xml');
    if (!documentXmlFile) return { paragraphs: [], hasTables: false };

    const xmlText = await documentXmlFile.async('text');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

    const paragraphs: RawXmlParagraph[] = [];
    let hasTables = false;

    // Helper to parse run properties <w:rPr>
    const parseRPr = (rPrNode: Element | null): {
      isBold: boolean;
      isItalic: boolean;
      isUnderline: boolean;
      color?: string;
      highlight?: string;
      fontFamily?: string;
      fontSizePt?: number;
      isStrike?: boolean;
      shading?: string;
    } => {
      if (!rPrNode) {
        return { isBold: false, isItalic: false, isUnderline: false };
      }

      // Bold: <w:b>, <w:bCs>
      const bTags = getChildElementsByTag(rPrNode, 'b').concat(getChildElementsByTag(rPrNode, 'bcs'));
      let isBold = false;
      if (bTags.length > 0) {
        const val = bTags[0].getAttribute('w:val') || bTags[0].getAttribute('val');
        isBold = val !== '0' && val !== 'false' && val !== 'none';
      }

      // Italic: <w:i>, <w:iCs>
      const iTags = getChildElementsByTag(rPrNode, 'i').concat(getChildElementsByTag(rPrNode, 'ics'));
      let isItalic = false;
      if (iTags.length > 0) {
        const val = iTags[0].getAttribute('w:val') || iTags[0].getAttribute('val');
        isItalic = val !== '0' && val !== 'false' && val !== 'none';
      }

      // Underline: <w:u>
      const uTags = getChildElementsByTag(rPrNode, 'u');
      let isUnderline = false;
      if (uTags.length > 0) {
        const val = uTags[0].getAttribute('w:val') || uTags[0].getAttribute('val');
        isUnderline = val !== '0' && val !== 'none' && val !== 'false';
      }

      // Color: <w:color w:val="FF0000" ...>
      const colorTags = getChildElementsByTag(rPrNode, 'color');
      let color: string | undefined = undefined;
      if (colorTags.length > 0) {
        const val = colorTags[0].getAttribute('w:val') || colorTags[0].getAttribute('val');
        if (val && val !== 'auto' && val !== '000000') {
          color = val;
        }
      }

      // Highlight: <w:highlight w:val="yellow" ...>
      const hlTags = getChildElementsByTag(rPrNode, 'highlight');
      let highlight: string | undefined = undefined;
      if (hlTags.length > 0) {
        const val = hlTags[0].getAttribute('w:val') || hlTags[0].getAttribute('val');
        if (val && val !== 'none' && val !== 'auto') {
          highlight = val;
        }
      }

      // Shading: <w:shd w:fill="FFFF00" ...>
      const shdTags = getChildElementsByTag(rPrNode, 'shd');
      let shading: string | undefined = undefined;
      if (shdTags.length > 0) {
        const fill = shdTags[0].getAttribute('w:fill') || shdTags[0].getAttribute('fill');
        if (fill && fill !== 'none' && fill !== 'auto' && fill !== '000000') {
          shading = fill;
        }
      }

      // Font Family: <w:rFonts w:ascii="..." ...>
      const fontTags = getChildElementsByTag(rPrNode, 'rfonts');
      let fontFamily: string | undefined = undefined;
      if (fontTags.length > 0) {
        fontFamily =
          fontTags[0].getAttribute('w:ascii') ||
          fontTags[0].getAttribute('w:hAnsi') ||
          fontTags[0].getAttribute('ascii');
      }

      // Font Size: <w:sz w:val="24"> (half-points: 24 = 12pt)
      const szTags = getChildElementsByTag(rPrNode, 'sz');
      let fontSizePt: number | undefined = undefined;
      if (szTags.length > 0) {
        const val = szTags[0].getAttribute('w:val') || szTags[0].getAttribute('val');
        if (val) {
          const halfPoints = parseInt(val, 10);
          if (!isNaN(halfPoints) && halfPoints > 0) {
            fontSizePt = halfPoints / 2;
          }
        }
      }

      // Strike: <w:strike>
      const strikeTags = getChildElementsByTag(rPrNode, 'strike').concat(getChildElementsByTag(rPrNode, 'dstrike'));
      const isStrike = strikeTags.length > 0;

      return {
        isBold,
        isItalic,
        isUnderline,
        color,
        highlight,
        fontFamily,
        fontSizePt,
        isStrike,
        shading,
      };
    };

    // Helper to process a single w:p element
    const parsePNode = (pNode: Element): RawXmlParagraph | null => {
      const runs: RawTextRun[] = [];
      let paragraphText = '';

      // Paragraph-level default styling
      const pPrList = getChildElementsByTag(pNode, 'ppr');
      let pDefaultBold = false;
      if (pPrList.length > 0) {
        const pRPrList = getChildElementsByTag(pPrList[0], 'rpr');
        if (pRPrList.length > 0) {
          const b = getChildElementsByTag(pRPrList[0], 'b');
          if (b.length > 0) {
            const val = b[0].getAttribute('w:val') || b[0].getAttribute('val');
            pDefaultBold = val !== '0' && val !== 'false';
          }
        }
      }

      const childNodes = pNode.children;
      for (let j = 0; j < childNodes.length; j++) {
        const child = childNodes[j];
        const tagName = (child.localName || child.tagName || '').toLowerCase().replace(/^w:/, '');

        if (tagName === 'r') {
          const rPrList = getChildElementsByTag(child, 'rpr');
          const rPr = rPrList.length > 0 ? rPrList[0] : null;
          const runProps = parseRPr(rPr);

          if (pDefaultBold && !runProps.isBold) {
            runProps.isBold = true;
          }

          // Extract text from w:t tags or line breaks w:br
          let runText = '';
          const tNodes = getChildElementsByTag(child, 't');
          for (let k = 0; k < tNodes.length; k++) {
            runText += tNodes[k].textContent || '';
          }

          const brNodes = getChildElementsByTag(child, 'br');
          if (brNodes.length > 0 && !runText) {
            runText += '\n';
          }

          if (runText) {
            const charStart = paragraphText.length;
            const charEnd = charStart + runText.length;
            runs.push({
              text: runText,
              charStart,
              charEnd,
              ...runProps,
            });
            paragraphText += runText;
          }
        }
      }

      if (paragraphText.trim()) {
        const totalChars = paragraphText.replace(/\s+/g, '').length;
        const boldChars = runs
          .filter((r) => r.isBold)
          .reduce((sum, r) => sum + r.text.replace(/\s+/g, '').length, 0);

        return {
          text: cleanText(paragraphText),
          runs,
          html: runs
            .map((r) => {
              let t = r.text;
              if (r.isBold) t = `<strong>${t}</strong>`;
              if (r.isItalic) t = `<em>${t}</em>`;
              if (r.isUnderline) t = `<u>${t}</u>`;
              if (r.color) t = `<span style="color:${r.color}">${t}</span>`;
              if (r.highlight) t = `<mark>${t}</mark>`;
              return t;
            })
            .join(''),
          isAllBold: totalChars > 0 && boldChars >= totalChars * 0.85,
        };
      }
      return null;
    };

    // Traverse body elements in document order
    const bodyElements = xmlDoc.getElementsByTagName('w:body');
    const bodyNode = bodyElements.length > 0 ? bodyElements[0] : xmlDoc.documentElement;

    if (bodyNode) {
      const topChildren = bodyNode.children;
      for (let i = 0; i < topChildren.length; i++) {
        const topEl = topChildren[i];
        const topTag = (topEl.localName || topEl.tagName || '').toLowerCase().replace(/^w:/, '');

        if (topTag === 'p') {
          const parsedP = parsePNode(topEl);
          if (parsedP) paragraphs.push(parsedP);
        } else if (topTag === 'tbl') {
          hasTables = true;
          // Process Table Rows
          const rowNodes = getChildElementsByTag(topEl, 'tr');
          for (let r = 0; r < rowNodes.length; r++) {
            const row = rowNodes[r];
            const cellNodes = getChildElementsByTag(row, 'tc');
            const cellData: Array<{ text: string; runs: RawTextRun[]; isBold: boolean }> = [];
            const rowRuns: RawTextRun[] = [];
            let rowTextAccum = '';

            for (let c = 0; c < cellNodes.length; c++) {
              const cell = cellNodes[c];
              const cellPNodes = getChildElementsByTag(cell, 'p');
              let cellText = '';
              const cellRuns: RawTextRun[] = [];
              let cellBoldCount = 0;
              let cellTotalCount = 0;

              for (let cp = 0; cp < cellPNodes.length; cp++) {
                const parsedCellP = parsePNode(cellPNodes[cp]);
                if (parsedCellP) {
                  cellText += (cellText ? ' ' : '') + parsedCellP.text;
                  cellRuns.push(...parsedCellP.runs);
                  rowRuns.push(...parsedCellP.runs);
                  const bCount = parsedCellP.runs
                    .filter((run) => run.isBold)
                    .reduce((s, run) => s + run.text.length, 0);
                  cellBoldCount += bCount;
                  cellTotalCount += parsedCellP.text.length;
                }
              }

              const cellIsBold = cellTotalCount > 0 && cellBoldCount >= cellTotalCount * 0.5;

              if (cellText.trim()) {
                cellData.push({
                  text: cleanText(cellText),
                  runs: cellRuns,
                  isBold: cellIsBold,
                });
                rowTextAccum += (rowTextAccum ? ' | ' : '') + cellText;
              }
            }

            if (cellData.length >= 2) {
              paragraphs.push({
                text: cleanText(rowTextAccum),
                runs: rowRuns,
                html: cellData.map((cd) => (cd.isBold ? `<strong>${cd.text}</strong>` : cd.text)).join(' | '),
                isAllBold: cellData.every((cd) => cd.isBold),
                isTableRow: true,
                tableCells: cellData,
              });
            } else if (cellData.length === 1) {
              paragraphs.push({
                text: cellData[0].text,
                runs: cellData[0].runs,
                html: cellData[0].isBold ? `<strong>${cellData[0].text}</strong>` : cellData[0].text,
                isAllBold: cellData[0].isBold,
              });
            }
          }
        }
      }
    }

    return { paragraphs, hasTables };
  } catch (err) {
    console.warn('Error extracting OpenXML document.xml:', err);
    return { paragraphs: [], hasTables: false };
  }
}

/**
 * Fallback Mammoth HTML parser
 */
function parseMammothHtml(html: string): RawXmlParagraph[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const paragraphs: RawXmlParagraph[] = [];

  const elements = doc.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, tr');

  elements.forEach((el) => {
    const runs: RawTextRun[] = [];
    let pText = '';

    const traverse = (
      node: Node,
      currentBold: boolean,
      currentItalic: boolean,
      currentUnderline: boolean,
      currentColor?: string,
      currentHighlight?: string
    ) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        if (text) {
          runs.push({
            text,
            isBold: currentBold,
            isItalic: currentItalic,
            isUnderline: currentUnderline,
            color: currentColor,
            highlight: currentHighlight,
          });
          pText += text;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const elem = node as HTMLElement;
        const tagName = elem.tagName.toLowerCase();
        const isBoldTag =
          tagName === 'strong' ||
          tagName === 'b' ||
          elem.style.fontWeight === 'bold' ||
          parseInt(elem.style.fontWeight || '400', 10) >= 600;

        const isItalicTag = tagName === 'em' || tagName === 'i' || elem.style.fontStyle === 'italic';
        const isUnderlineTag = tagName === 'u' || elem.style.textDecoration?.includes('underline');
        const colorVal = elem.style.color || elem.getAttribute('color') || currentColor;
        const hlVal =
          elem.style.backgroundColor ||
          elem.style.background ||
          (tagName === 'mark' ? 'yellow' : undefined) ||
          currentHighlight;

        node.childNodes.forEach((child) =>
          traverse(
            child,
            currentBold || isBoldTag,
            currentItalic || isItalicTag,
            currentUnderline || isUnderlineTag,
            colorVal,
            hlVal
          )
        );
      }
    };

    traverse(el, false, false, false);

    if (pText.trim()) {
      const totalChars = pText.replace(/\s+/g, '').length;
      const boldChars = runs
        .filter((r) => r.isBold)
        .reduce((sum, r) => sum + r.text.replace(/\s+/g, '').length, 0);

      paragraphs.push({
        text: cleanText(pText),
        runs,
        html: el.innerHTML,
        isAllBold: totalChars > 0 && boldChars >= totalChars * 0.85,
      });
    }
  });

  return paragraphs;
}

/**
 * Maps runs from a paragraph to specific option candidates
 * Supports substring match and character range overlap.
 */
function mapRunsToOption(
  optionFullText: string,
  paragraph: RawXmlParagraph
): RawTextRun[] {
  const normOpt = cleanText(optionFullText).toLowerCase();
  if (!normOpt) return [];

  const matchedRuns: RawTextRun[] = [];
  for (const run of paragraph.runs) {
    const rClean = cleanText(run.text).toLowerCase();
    if (rClean && (normOpt.includes(rClean) || rClean.includes(normOpt))) {
      matchedRuns.push(run);
    }
  }

  return matchedRuns.length > 0 ? matchedRuns : paragraph.runs;
}

/**
 * Flexible Multi-Option Line Splitting
 * Detects options with varied markers: A., A), A -, A:, a., a), 1., 1), etc.
 * Supports arbitrary number of options (2, 3, 4, 5+).
 */
function splitParagraphOptions(paragraph: RawXmlParagraph): OptionCandidateRaw[] {
  const line = paragraph.text;
  if (!line) return [];

  // Exclude explicit answer lines from being parsed as options
  if (parseExplicitAnswer(line)) {
    return [];
  }

  // Match standard letters A-Z or a-z horizontally, e.g. "A. Option 1    B. Option 2    C. Option 3"
  const letterOptionRegex = /(?:^|[\s\t]+)([A-Za-z])[\s.:\)\/-]+([\s\S]*?)(?=(?:[\s\t]+[A-Za-z][\s.:\)\/-]+)|$)/g;
  const letterMatches = [...line.matchAll(letterOptionRegex)];

  if (letterMatches.length >= 2) {
    const results: OptionCandidateRaw[] = [];
    for (const m of letterMatches) {
      const labelOriginal = m[1];
      const labelNormalized = labelOriginal.toUpperCase();
      const content = cleanText(m[2]);
      const fullText = `${labelOriginal}. ${content}`;
      const runs = mapRunsToOption(fullText, paragraph);
      results.push({
        labelOriginal,
        labelNormalized,
        text: content,
        runs,
      });
    }
    return results;
  }

  // Match numeric options horizontally, e.g. "1. Option 1    2. Option 2    3. Option 3"
  const numberOptionRegex = /(?:^|[\s\t]+)(\d{1,2})[\s.:\)\/-]+([\s\S]*?)(?=(?:[\s\t]+\d{1,2}[\s.:\)\/-]+)|$)/g;
  const numMatches = [...line.matchAll(numberOptionRegex)];
  if (numMatches.length >= 2) {
    const results: OptionCandidateRaw[] = [];
    for (const m of numMatches) {
      const labelOriginal = m[1];
      const labelNormalized = labelOriginal;
      const content = cleanText(m[2]);
      const fullText = `${labelOriginal}. ${content}`;
      const runs = mapRunsToOption(fullText, paragraph);
      results.push({
        labelOriginal,
        labelNormalized,
        text: content,
        runs,
      });
    }
    return results;
  }

  // Single option line with Letter: e.g. "A. Option content" or "a) Option content" or "a - Option content"
  const singleLetterMatch = line.match(/^([A-Za-z])[\s.:\)\/-]+([\s\S]*)$/);
  if (singleLetterMatch) {
    const labelOriginal = singleLetterMatch[1];
    const labelNormalized = labelOriginal.toUpperCase();
    const content = cleanText(singleLetterMatch[2]);
    return [
      {
        labelOriginal,
        labelNormalized,
        text: content,
        runs: paragraph.runs,
        isEntirelyBold: paragraph.isAllBold,
      },
    ];
  }

  // Single option line with Number: e.g. "1. Option content" (when not a question header)
  const singleNumMatch = line.match(/^(\d{1,2})[\s.:\)\/-]+([\s\S]*)$/);
  if (singleNumMatch && parseInt(singleNumMatch[1], 10) <= 10) {
    const labelOriginal = singleNumMatch[1];
    const labelNormalized = labelOriginal;
    const content = cleanText(singleNumMatch[2]);
    return [
      {
        labelOriginal,
        labelNormalized,
        text: content,
        runs: paragraph.runs,
        isEntirelyBold: paragraph.isAllBold,
      },
    ];
  }

  return [];
}

/**
 * Parse an explicit answer line with exhaustive pattern matching:
 * e.g. "Đáp án: d", "Đáp án đúng là: D", "ĐA: C", "Key: A", "Answer: B", "Đáp án: (d)", "Đáp án: [d]"
 */
export function parseExplicitAnswer(text: string): { answer: string; explanation?: string } | null {
  const clean = cleanText(text);
  if (!clean) return null;

  // Regex matches:
  // "Đáp án đúng", "Đáp án", "ĐA", "Đ.A", "Key", "Answer", "Correct answer", "Đáp án lựa chọn"
  // followed by :, =, -, ., or whitespace, then the option letter/number (e.g. A, B, C, D, a, b, c, d, 1, 2, 3)
  const answerRegex =
    /^(?:Đáp\s*án\s*đúng\s*là|Đáp\s*án\s*đúng|Đáp\s*án\s*lựa\s*chọn|Đáp\s*án\s*chuẩn|Đáp\s*án|ĐA|Đ\.A|Key|KEY|Answer|Correct\s*answer|Correct)\s*[:\s=\-.]+\s*(?:\[|\(|\{|"|'|\s)*([A-Za-z0-9])(?:\)|\s|\]|\}|\.|\)|"|'|$|[\s\-_:,;]+)([\s\S]*)$/i;

  const match = clean.match(answerRegex);
  if (match) {
    const answer = match[1].toUpperCase();
    let remainder = cleanText(match[2] || '');

    // Check if remainder has explanation: e.g. "Giải thích: Vì theo Nghị quyết..."
    const explMatch = remainder.match(/^(?:Giải\s*thích|Explanation|Vì|Do|Lý\s*do)\s*[:\s=\-]+([\s\S]*)$/i);
    const explanation = explMatch ? cleanText(explMatch[1]) : remainder.length > 5 ? remainder : undefined;

    return { answer, explanation };
  }

  return null;
}

/**
 * Check if a paragraph starts a new question
 */
function isQuestionStarter(text: string): { isQuestion: boolean; qNum?: number; content?: string } {
  const clean = cleanText(text);

  // Check explicit answer first - an explicit answer is NEVER a question starter
  if (parseExplicitAnswer(clean)) {
    return { isQuestion: false };
  }

  const qRegex = /^(?:Câu|Cau|CÂU|Question|Bài|Bai|BÀI|Q)\s*(\d+)[\s.:\)\/-]+([\s\S]*)$/i;
  const match = clean.match(qRegex);
  if (match) {
    return {
      isQuestion: true,
      qNum: parseInt(match[1], 10),
      content: cleanText(match[2]),
    };
  }

  // e.g. "1. Mạng máy tính là gì?" (Numbers followed by question words or capital letters)
  const numRegex = /^(\d+)[\s.:\)\/-]+([A-Za-zÀ-ỹĐđ].*)$/;
  const numMatch = clean.match(numRegex);
  if (numMatch && parseInt(numMatch[1], 10) > 0) {
    const afterNum = numMatch[2].trim();
    // Verify it's a question and not a short option like "1. Đúng"
    if (afterNum.length >= 10 || afterNum.endsWith('?') || /^(Hãy|Cho|Trong|Thiết bị|Giao thức|Đâu|Tại sao|Ai|Khi|Ở|Theo|Nghị quyết|Văn kiện)/i.test(afterNum)) {
      return {
        isQuestion: true,
        qNum: parseInt(numMatch[1], 10),
        content: cleanText(numMatch[2]),
      };
    }
  }

  return { isQuestion: false };
}

/**
 * Check if a paragraph is an explanation line
 */
function isExplanationStarter(text: string): string | null {
  const clean = cleanText(text);
  const explRegex = /^(?:Lời\s*giải|Giải\s*thích|Explanation|Hướng\s*dẫn|Huong\s*dan)\s*[:\s=\-]+([\s\S]*)$/i;
  const match = clean.match(explRegex);
  if (match) {
    return cleanText(match[1]);
  }
  return null;
}

/**
 * Parses a table row as a Question (Flexible Column Count: 2, 3, 4, 5+ options)
 */
function parseTableRowAsQuestion(paragraph: RawXmlParagraph): {
  isTableQuestion: boolean;
  content?: string;
  options?: OptionCandidateRaw[];
  explicitAnswer?: string;
} {
  if (!paragraph.isTableRow || !paragraph.tableCells || paragraph.tableCells.length < 3) {
    return { isTableQuestion: false };
  }

  const cells = paragraph.tableCells;
  const firstCellClean = cells[0].text.toLowerCase();
  if (firstCellClean === 'câu hỏi' || firstCellClean === 'question' || firstCellClean === 'stt') {
    return { isTableQuestion: false };
  }

  let content = cells[0].text;
  const qNumCheck = isQuestionStarter(content);
  if (qNumCheck.isQuestion && qNumCheck.content) {
    content = qNumCheck.content;
  }

  const optionCandidates: OptionCandidateRaw[] = [];
  let explicitAnswer: string | undefined = undefined;

  const standardLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

  for (let cIdx = 1; cIdx < cells.length; cIdx++) {
    const cell = cells[cIdx];
    const cellClean = cleanText(cell.text);

    // Check if last cell is explicit answer (e.g. "B" or "Đáp án: B")
    if (cIdx === cells.length - 1 && cells.length >= 4) {
      const explicit = parseExplicitAnswer(cellClean);
      if (explicit) {
        explicitAnswer = explicit.answer;
        continue;
      }
      if (['A', 'B', 'C', 'D', 'E'].includes(cellClean.toUpperCase())) {
        explicitAnswer = cellClean.toUpperCase();
        continue;
      }
    }

    const defaultLetter = standardLetters[cIdx - 1] || `${cIdx}`;
    const letterMatch = cellClean.match(/^([A-Za-z0-9])[\s.:\)\/-]+([\s\S]*)$/);

    const labelOriginal = letterMatch ? letterMatch[1] : defaultLetter;
    const labelNormalized = labelOriginal.toUpperCase();
    const optText = letterMatch ? cleanText(letterMatch[2]) : cellClean;

    optionCandidates.push({
      labelOriginal,
      labelNormalized,
      text: optText || cellClean,
      runs: cell.runs,
      isEntirelyBold: cell.isBold,
    });
  }

  if (optionCandidates.length >= 2) {
    return { isTableQuestion: true, content, options: optionCandidates, explicitAnswer };
  }

  return { isTableQuestion: false };
}

/**
 * Scans document for end-of-file answer keys / answer sheet
 * e.g. "BẢNG ĐÁP ÁN: 1. A  2. B  3. C" or "1-A, 2-B, 3-C" or table with Question/Answer mapping.
 */
function extractEndOfFileAnswerKeys(paragraphs: RawXmlParagraph[]): Map<number, string> {
  const answerMap = new Map<number, string>();
  let inAnswerKeySection = false;

  for (let i = 0; i < paragraphs.length; i++) {
    const text = cleanText(paragraphs[i].text);
    if (!text) continue;

    // Detect Answer key section header
    if (
      /^(?:BẢNG\s*ĐÁP\s*ÁN|BANG\s*DAP\s*AN|ĐÁP\s*ÁN\s*CÁC\s*CÂU|DAP\s*AN|ANSWER\s*KEYS?|KEY\s*ĐÁP\s*ÁN)\s*[:\s\-]*$/i.test(
        text
      )
    ) {
      inAnswerKeySection = true;
      continue;
    }

    if (inAnswerKeySection) {
      // Pattern 1: e.g. "1. A    2. B    3. C    4. D" or "1-A, 2-B, 3-C"
      const pairRegex = /(?:^|[\s\t,;]+)(\d+)[\s.:\)\/-]+([A-Za-z])(?=[\s\t,;]|$)/g;
      const matches = [...text.matchAll(pairRegex)];
      if (matches.length > 0) {
        for (const m of matches) {
          const qNum = parseInt(m[1], 10);
          const ansLetter = m[2].toUpperCase();
          if (qNum > 0 && !answerMap.has(qNum)) {
            answerMap.set(qNum, ansLetter);
          }
        }
      }
    }
  }

  return answerMap;
}

/**
 * Main Word Document Parser Function
 * Supports .docx, .doc, .docm, .dot, .dotx, .dotm
 * Uses the Differential Anomaly Engine for intelligent, unbiased answer detection.
 */
export async function parseWordDocument(
  file: File | { name: string; arrayBuffer: () => Promise<ArrayBuffer>; size?: number },
  detectionSettings: AnswerDetectionSettings = DEFAULT_DETECTION_SETTINGS
): Promise<ParseWordResult> {
  const formatInfo = getFileFormatInfo(file as File);
  const fileName = file.name;
  const warnings: string[] = [];

  if (!formatInfo.isSupported) {
    return {
      success: false,
      fileName,
      formatInfo,
      totalQuestions: 0,
      validCount: 0,
      highConfidenceCount: 0,
      mediumConfidenceCount: 0,
      ambiguousCount: 0,
      needsReviewCount: 0,
      explicitDetectedCount: 0,
      questions: [],
      warnings: [`⚠️ Định dạng file "${formatInfo.extension}" chưa được hỗ trợ. Vui lòng chọn .docx, .doc, .docm, .dot, .dotx, .dotm`],
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const uint8 = new Uint8Array(arrayBuffer);
  const isCfbf = uint8.length >= 8 && uint8[0] === 0xd0 && uint8[1] === 0xcf && uint8[2] === 0x11 && uint8[3] === 0xe0;
  const isZip = uint8.length >= 4 && uint8[0] === 0x50 && uint8[1] === 0x4b;

  if (!isCfbf && !isZip && arrayBuffer.byteLength < 50) {
    return {
      success: false,
      fileName,
      formatInfo,
      totalQuestions: 0,
      validCount: 0,
      highConfidenceCount: 0,
      mediumConfidenceCount: 0,
      ambiguousCount: 0,
      needsReviewCount: 0,
      explicitDetectedCount: 0,
      questions: [],
      isCorrupted: true,
      warnings: ['❌ File Word bị lỗi hoặc không thể đọc (tệp rỗng hoặc không đúng cấu trúc Word).'],
    };
  }

  let rawParagraphs: RawXmlParagraph[] = [];
  let hasTables = false;

  // Handle OpenXML formats (.docx, .docm, .dotx, .dotm)
  if (formatInfo.isOpenXml || isZip) {
    try {
      const xmlRes = await extractXmlParagraphs(arrayBuffer);
      rawParagraphs = xmlRes.paragraphs;
      hasTables = xmlRes.hasTables;
    } catch (e: any) {
      warnings.push(`Lỗi đọc OpenXML: ${e.message}`);
    }

    // Fallback with Mammoth if XML parser returned empty
    if (rawParagraphs.length === 0) {
      try {
        const mammothResult = await mammoth.convertToHtml({ arrayBuffer });
        rawParagraphs = parseMammothHtml(mammothResult.value);
        if (mammothResult.messages && mammothResult.messages.length > 0) {
          mammothResult.messages.forEach((m) => warnings.push(m.message));
        }
      } catch (e: any) {
        warnings.push(`Mammoth fallback: ${e.message}`);
      }
    }
  }

  // Handle Legacy Binary formats (.doc, .dot) via Backend API
  if (formatInfo.isLegacyBinary || (isCfbf && rawParagraphs.length === 0)) {
    try {
      const base64 = btoa(
        new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
      );

      const serverRes = await fetch('/api/parse-word-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, fileData: base64 }),
      });

      if (serverRes.ok) {
        const data = await serverRes.json();
        if (data.isEncrypted) {
          return {
            success: false,
            fileName,
            formatInfo,
            totalQuestions: 0,
            validCount: 0,
            highConfidenceCount: 0,
            mediumConfidenceCount: 0,
            ambiguousCount: 0,
            needsReviewCount: 0,
            explicitDetectedCount: 0,
            questions: [],
            isEncrypted: true,
            warnings: ['🔒 File Word được bảo vệ bằng mật khẩu và không thể đọc.'],
          };
        }
        if (Array.isArray(data.paragraphs) && data.paragraphs.length > 0) {
          rawParagraphs = data.paragraphs.map((p: any) => ({
            text: p.text,
            runs: p.runs || [{ text: p.text, isBold: false }],
            html: p.html || p.text,
            isAllBold: p.isAllBold || false,
          }));
          if (data.warnings) warnings.push(...data.warnings);
        }
      }
    } catch (err: any) {
      warnings.push(`Backend legacy .doc parser: ${err.message}`);
    }
  }

  if (rawParagraphs.length === 0) {
    return {
      success: false,
      fileName,
      formatInfo,
      totalQuestions: 0,
      validCount: 0,
      highConfidenceCount: 0,
      mediumConfidenceCount: 0,
      ambiguousCount: 0,
      needsReviewCount: 0,
      explicitDetectedCount: 0,
      questions: [],
      warnings: ['⚠️ Không tìm thấy cấu trúc câu hỏi hoặc nội dung văn bản trong tài liệu này.'],
    };
  }

  // Scan for end-of-file answer keys
  const endOfFileAnswerKeys = extractEndOfFileAnswerKeys(rawParagraphs);

  // Structure Raw Question Blocks
  interface RawQuestionBlock {
    qNum?: number;
    titleLines: string[];
    options: OptionCandidateRaw[];
    explicitAnswer?: string | null;
    explanation?: string;
    category?: string;
  }

  const questionBlocks: RawQuestionBlock[] = [];
  let currentBlock: RawQuestionBlock | null = null;
  let currentCategory = 'Mạng máy tính & Tin học';

  for (let i = 0; i < rawParagraphs.length; i++) {
    const p = rawParagraphs[i];
    const text = p.text;
    if (!text) continue;

    // Check Table Question
    const tableQ = parseTableRowAsQuestion(p);
    if (tableQ.isTableQuestion && tableQ.content && tableQ.options) {
      if (currentBlock && (currentBlock.titleLines.length > 0 || currentBlock.options.length > 0)) {
        questionBlocks.push(currentBlock);
      }
      questionBlocks.push({
        titleLines: [tableQ.content],
        options: tableQ.options,
        explicitAnswer: tableQ.explicitAnswer,
        category: currentCategory,
      });
      currentBlock = null;
      continue;
    }

    // Section / Category Header e.g. "PHẦN 1: MẠNG MÁY TÍNH"
    const sectionMatch =
      text.match(/^(?:PHẦN|CHƯƠNG|PHAN|CHUONG|CHỦ ĐỀ|CHU DE)\s*\d*\s*[:\-]+\s*(.*)$/i) ||
      text.match(/^\[(.*?)\]$/);
    if (sectionMatch && sectionMatch[1]) {
      currentCategory = cleanText(sectionMatch[1]);
      continue;
    }

    // Check Explicit Answer FIRST (PRIORITY 1: NEVER append explicit answer lines to question/options)
    const explicitAns = parseExplicitAnswer(text);
    if (explicitAns) {
      if (currentBlock) {
        currentBlock.explicitAnswer = explicitAns.answer;
        if (explicitAns.explanation) {
          currentBlock.explanation = currentBlock.explanation
            ? `${currentBlock.explanation} ${explicitAns.explanation}`
            : explicitAns.explanation;
        }
      }
      continue;
    }

    // Check Question Starter
    const qCheck = isQuestionStarter(text);
    if (qCheck.isQuestion) {
      if (currentBlock && (currentBlock.titleLines.length > 0 || currentBlock.options.length > 0)) {
        questionBlocks.push(currentBlock);
      }
      currentBlock = {
        qNum: qCheck.qNum,
        titleLines: qCheck.content ? [qCheck.content] : [],
        options: [],
        category: currentCategory,
      };
      continue;
    }

    // Check Explanation
    const explText = isExplanationStarter(text);
    if (explText !== null && currentBlock) {
      currentBlock.explanation = currentBlock.explanation
        ? `${currentBlock.explanation} ${explText}`
        : explText;
      continue;
    }

    // Check Options
    const splitOpts = splitParagraphOptions(p);
    if (splitOpts.length > 0) {
      if (!currentBlock) {
        currentBlock = {
          titleLines: ['Câu hỏi'],
          options: [],
          category: currentCategory,
        };
      }
      currentBlock.options.push(...splitOpts);
      continue;
    }

    // Question title continuation (if no options recorded yet)
    if (currentBlock && currentBlock.options.length === 0) {
      currentBlock.titleLines.push(text);
      continue;
    }

    // Explanation continuation (if options already recorded)
    if (currentBlock && currentBlock.options.length > 0) {
      currentBlock.explanation = currentBlock.explanation
        ? `${currentBlock.explanation} ${text}`
        : text;
    }
  }

  if (currentBlock && (currentBlock.titleLines.length > 0 || currentBlock.options.length > 0)) {
    questionBlocks.push(currentBlock);
  }

  // Run Differential Anomaly Detection Engine for each Question
  const parsedQuestions: ParsedWordQuestion[] = [];
  let validCount = 0;
  let highConfidenceCount = 0;
  let mediumConfidenceCount = 0;
  let ambiguousCount = 0;
  let needsReviewCount = 0;
  let explicitDetectedCount = 0;

  questionBlocks.forEach((qb, idx) => {
    const questionNumber = qb.qNum || idx + 1;
    const content = qb.titleLines.join(' ').trim() || `Câu hỏi số ${questionNumber}`;

    // Determine if explicit answer is available from inline or end-of-file keys
    let explicitAnswer = qb.explicitAnswer;
    let isEndOfFile = false;
    if (!explicitAnswer && endOfFileAnswerKeys.has(questionNumber)) {
      explicitAnswer = endOfFileAnswerKeys.get(questionNumber);
      isEndOfFile = true;
    }

    // Execute differential detection
    const detectionRes = detectQuestionAnswer(qb.options, detectionSettings, explicitAnswer, isEndOfFile);

    // Map 4-option legacy fields
    const optMap = new Map<string, string>();
    qb.options.forEach((o) => {
      optMap.set(o.labelNormalized.toUpperCase(), o.text);
    });

    const optA = optMap.get('A') || (qb.options[0]?.text || '');
    const optB = optMap.get('B') || (qb.options[1]?.text || '');
    const optC = optMap.get('C') || (qb.options[2]?.text || '');
    const optD = optMap.get('D') || (qb.options[3]?.text || '');

    const boldOptions: AnswerOption[] = detectionRes.options
      .filter((o) => o.formatting?.isBold)
      .map((o) => o.labelNormalized as AnswerOption);

    // Update counters
    if (detectionRes.status === 'EXPLICIT_TEXT') {
      explicitDetectedCount++;
      validCount++;
    } else if (detectionRes.status === 'CONFIRMED_HIGH') {
      highConfidenceCount++;
      validCount++;
    } else if (detectionRes.status === 'CONFIRMED_MEDIUM') {
      mediumConfidenceCount++;
      validCount++;
    } else if (detectionRes.status === 'CONFIRMED_LOW') {
      mediumConfidenceCount++;
      validCount++;
    } else if (detectionRes.status === 'AMBIGUOUS') {
      ambiguousCount++;
    } else {
      needsReviewCount++;
    }

    let questionStatus: ParsedWordQuestion['status'] = 'NEEDS_REVIEW';
    if (detectionRes.status === 'EXPLICIT_TEXT') {
      questionStatus = 'VALID_EXPLICIT';
    } else if (detectionRes.correctAnswer) {
      questionStatus = 'VALID_CONFIRMED';
    } else if (detectionRes.status === 'AMBIGUOUS') {
      questionStatus = 'AMBIGUOUS';
    }

    parsedQuestions.push({
      tempId: `pwq_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      sourceFileName: fileName,
      question_number: questionNumber,
      content,
      options: detectionRes.options,
      option_a: optA,
      option_b: optB,
      option_c: optC,
      option_d: optD,
      is_bold_a: Boolean(detectionRes.options.find((o) => o.labelNormalized === 'A')?.formatting?.isBold),
      is_bold_b: Boolean(detectionRes.options.find((o) => o.labelNormalized === 'B')?.formatting?.isBold),
      is_bold_c: Boolean(detectionRes.options.find((o) => o.labelNormalized === 'C')?.formatting?.isBold),
      is_bold_d: Boolean(detectionRes.options.find((o) => o.labelNormalized === 'D')?.formatting?.isBold),
      bold_options: boldOptions,
      explicit_answer: explicitAnswer ? (explicitAnswer.toUpperCase() as AnswerOption) : null,
      correct_answer: (detectionRes.correctAnswer as AnswerOption) || null,
      answerSource: detectionRes.answerSource,
      detection_method: detectionRes.status === 'EXPLICIT_TEXT' ? 'EXPLICIT_TEXT' : 'DIFFERENTIAL_FORMAT',
      status: questionStatus,
      detectionStatus: detectionRes.status,
      detectionConfidence: detectionRes.confidence,
      detectionReason: detectionRes.reason,
      detectedScores: detectionRes.detectedScores,
      signalsDetected: detectionRes.signalsDetected,
      warning: detectionRes.warning,
      category: qb.category || 'Mạng máy tính & Tin học',
      explanation: qb.explanation,
      points: 0.6,
      rawCandidateRuns: qb.options,
    });
  });

  return {
    success: true,
    fileName,
    formatInfo,
    totalQuestions: parsedQuestions.length,
    validCount,
    highConfidenceCount,
    mediumConfidenceCount,
    ambiguousCount,
    needsReviewCount,
    explicitDetectedCount,
    questions: parsedQuestions,
    warnings,
    hasTables,
    debugParagraphs: rawParagraphs,
    endOfFileAnswerKeysFound: endOfFileAnswerKeys.size,
  };
}

/**
 * Parse multiple Word files simultaneously with duplicate detection
 */
export async function parseMultipleWordFiles(
  files: File[],
  detectionSettings: AnswerDetectionSettings = DEFAULT_DETECTION_SETTINGS,
  onProgress?: (current: number, total: number, fileName: string) => void
): Promise<MultiFileParseResult> {
  const fileResults: MultiFileParseResult['fileResults'] = [];
  const allQuestions: ParsedWordQuestion[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (onProgress) onProgress(i + 1, files.length, file.name);

    try {
      const res = await parseWordDocument(file, detectionSettings);
      fileResults.push({
        fileName: file.name,
        formatName: res.formatInfo.formatName,
        sizeFormatted: res.formatInfo.sizeFormatted,
        questionCount: res.totalQuestions,
        validCount: res.validCount,
        status: res.isEncrypted ? 'PASSWORD_PROTECTED' : res.success ? 'OK' : 'ERROR',
        error: res.warnings[0],
      });

      if (res.questions.length > 0) {
        allQuestions.push(...res.questions);
      }
      if (res.warnings.length > 0) {
        warnings.push(...res.warnings.map((w) => `[${file.name}] ${w}`));
      }
    } catch (err: any) {
      fileResults.push({
        fileName: file.name,
        formatName: 'Lỗi',
        sizeFormatted: formatFileSize(file.size),
        questionCount: 0,
        validCount: 0,
        status: 'ERROR',
        error: err.message,
      });
    }
  }

  // Renumber and detect duplicates across all questions
  const seenContents = new Map<string, { id: string; fileName: string }>();
  let duplicateCount = 0;

  allQuestions.forEach((q, idx) => {
    q.question_number = idx + 1;
    const norm = cleanText(q.content).toLowerCase();
    if (norm.length >= 10) {
      if (seenContents.has(norm)) {
        const original = seenContents.get(norm)!;
        q.isDuplicate = true;
        q.duplicateWithId = original.id;
        q.duplicateSourceName = original.fileName;
        duplicateCount++;
      } else {
        seenContents.set(norm, { id: q.tempId, fileName: q.sourceFileName });
      }
    }
  });

  const validCount = allQuestions.filter((q) => q.correct_answer !== null).length;
  const highConfidenceCount = allQuestions.filter((q) => q.detectionConfidence === 'HIGH').length;
  const mediumConfidenceCount = allQuestions.filter((q) => q.detectionConfidence === 'MEDIUM').length;
  const ambiguousCount = allQuestions.filter((q) => q.detectionStatus === 'AMBIGUOUS').length;
  const needsReviewCount = allQuestions.filter((q) => q.correct_answer === null).length;

  return {
    success: true,
    totalFiles: files.length,
    fileResults,
    totalQuestions: allQuestions.length,
    validCount,
    highConfidenceCount,
    mediumConfidenceCount,
    ambiguousCount,
    needsReviewCount,
    duplicateCount,
    questions: allQuestions,
    warnings,
  };
}

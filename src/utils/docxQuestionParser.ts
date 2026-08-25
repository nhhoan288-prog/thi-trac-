import JSZip from 'jszip';
import mammoth from 'mammoth';
import { AnswerOption } from '../types';

export interface ParsedDocxOption {
  key: AnswerOption;
  text: string;
  isBold: boolean;
  boldTextRatio: number;
  rawHtml?: string;
}

export interface ParsedDocxQuestion {
  tempId: string;
  question_number: number;
  content: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  is_bold_a: boolean;
  is_bold_b: boolean;
  is_bold_c: boolean;
  is_bold_d: boolean;
  bold_options: AnswerOption[];
  explicit_answer?: AnswerOption | null;
  correct_answer: AnswerOption | null;
  detection_method: 'BOLD' | 'EXPLICIT_TEXT' | 'MANUAL' | 'NONE';
  status: 'VALID_BOLD' | 'VALID_EXPLICIT' | 'MULTIPLE_BOLD' | 'UNRESOLVED';
  warning?: string;
  category?: string;
  explanation?: string;
  points?: number;
}

export interface ParseDocxResult {
  success: boolean;
  fileName: string;
  totalQuestions: number;
  validCount: number;
  needsReviewCount: number;
  boldDetectedCount: number;
  explicitDetectedCount: number;
  questions: ParsedDocxQuestion[];
  rawTextPreview?: string;
  warnings: string[];
}

interface RawRun {
  text: string;
  isBold: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
}

interface RawParagraph {
  text: string;
  runs: RawRun[];
  html: string;
  isAllBold: boolean;
}

/**
 * Clean and normalize text
 */
function cleanText(str: string): string {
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

/**
 * Parse document.xml directly from docx zip to extract exact run-level bold info
 */
async function extractXmlParagraphs(arrayBuffer: ArrayBuffer): Promise<RawParagraph[]> {
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const documentXmlFile = zip.file('word/document.xml');
    if (!documentXmlFile) return [];

    const xmlText = await documentXmlFile.async('text');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

    const paragraphs: RawParagraph[] = [];
    const pNodes = xmlDoc.getElementsByTagName('w:p');

    for (let i = 0; i < pNodes.length; i++) {
      const pNode = pNodes[i];
      const runs: RawRun[] = [];
      let paragraphText = '';

      // Check default paragraph bold in w:pPr > w:rPr > w:b
      const pPr = pNode.getElementsByTagName('w:pPr')[0];
      let pIsBold = false;
      if (pPr) {
        const pRPr = pPr.getElementsByTagName('w:rPr')[0];
        if (pRPr) {
          const bTags = pRPr.getElementsByTagName('w:b');
          if (bTags.length > 0) {
            const val = bTags[0].getAttribute('w:val');
            pIsBold = val !== '0' && val !== 'false';
          }
        }
      }

      const childNodes = pNode.children;
      for (let j = 0; j < childNodes.length; j++) {
        const child = childNodes[j];
        if (child.tagName === 'w:r') {
          // Check run properties for bold: w:rPr > w:b or w:bCs
          let rIsBold = pIsBold;
          const rPr = child.getElementsByTagName('w:rPr')[0];
          if (rPr) {
            const bTags = rPr.getElementsByTagName('w:b');
            const bCsTags = rPr.getElementsByTagName('w:bCs');
            if (bTags.length > 0) {
              const val = bTags[0].getAttribute('w:val');
              rIsBold = val !== '0' && val !== 'false';
            } else if (bCsTags.length > 0) {
              const val = bCsTags[0].getAttribute('w:val');
              rIsBold = val !== '0' && val !== 'false';
            }
          }

          // Extract text from w:t
          const tTags = child.getElementsByTagName('w:t');
          let runText = '';
          for (let k = 0; k < tTags.length; k++) {
            runText += tTags[k].textContent || '';
          }

          if (runText) {
            runs.push({
              text: runText,
              isBold: rIsBold,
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

        paragraphs.push({
          text: cleanText(paragraphText),
          runs,
          html: runs
            .map((r) => (r.isBold ? `<strong>${r.text}</strong>` : r.text))
            .join(''),
          isAllBold: totalChars > 0 && boldChars >= totalChars * 0.85,
        });
      }
    }

    return paragraphs;
  } catch (err) {
    console.warn('Error in extractXmlParagraphs:', err);
    return [];
  }
}

/**
 * Parse HTML produced by Mammoth into structured paragraphs with bold markers
 */
function parseMammothHtml(html: string): RawParagraph[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const paragraphs: RawParagraph[] = [];

  // Extract from p, li, h1-h6, tr
  const elements = doc.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, tr');

  elements.forEach((el) => {
    const runs: RawRun[] = [];
    let pText = '';

    const traverse = (node: Node, currentBold: boolean) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        if (text) {
          runs.push({
            text,
            isBold: currentBold,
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

        const nextBold = currentBold || isBoldTag;
        node.childNodes.forEach((child) => traverse(child, nextBold));
      }
    };

    traverse(el, false);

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
 * Check if a text segment / option contains bold formatting
 */
function evaluateOptionBold(
  rawOptionText: string,
  paragraph: RawParagraph
): { isBold: boolean; boldRatio: number } {
  const normOpt = cleanText(rawOptionText).toLowerCase();
  if (!normOpt) return { isBold: false, boldRatio: 0 };

  // 1. If the paragraph itself is entirely bold
  if (paragraph.isAllBold) {
    return { isBold: true, boldRatio: 1.0 };
  }

  // 2. Check runs in paragraph
  let matchedBoldChars = 0;
  let totalMatchedChars = 0;

  for (const run of paragraph.runs) {
    const runTextClean = cleanText(run.text).toLowerCase();
    if (runTextClean && normOpt.includes(runTextClean)) {
      totalMatchedChars += runTextClean.length;
      if (run.isBold) {
        matchedBoldChars += runTextClean.length;
      }
    }
  }

  // 3. Also check HTML strong/b tags inside paragraph html
  const hasStrongTag =
    paragraph.html.includes('<strong>') ||
    paragraph.html.includes('<b>') ||
    paragraph.html.includes('&lt;strong&gt;');

  if (hasStrongTag) {
    // Check if the bold text corresponds to this option
    const parser = new DOMParser();
    const tempDiv = parser.parseFromString(`<div>${paragraph.html}</div>`, 'text/html');
    const boldNodes = tempDiv.querySelectorAll('strong, b');
    let boldTextAccum = '';
    boldNodes.forEach((bn) => {
      boldTextAccum += ' ' + cleanText(bn.textContent || '').toLowerCase();
    });

    // If the option letter or significant content is in boldNodes
    const optionLetter = rawOptionText.trim().charAt(0).toLowerCase();
    const optionContentWithoutLetter = rawOptionText
      .replace(/^[A-Da-d][\s.:\)\/-]+/, '')
      .trim()
      .toLowerCase();

    if (
      boldTextAccum.includes(`${optionLetter}.`) ||
      boldTextAccum.includes(`${optionLetter}:`) ||
      boldTextAccum.includes(`${optionLetter})`) ||
      (optionContentWithoutLetter.length >= 2 && boldTextAccum.includes(optionContentWithoutLetter)) ||
      (optionContentWithoutLetter.length >= 4 &&
        optionContentWithoutLetter
          .split(' ')
          .slice(0, 3)
          .join(' ')
          .length > 3 &&
        boldTextAccum.includes(optionContentWithoutLetter.split(' ').slice(0, 3).join(' ')))
    ) {
      return { isBold: true, boldRatio: 1.0 };
    }
  }

  const ratio = totalMatchedChars > 0 ? matchedBoldChars / totalMatchedChars : 0;
  const isBold = ratio >= 0.25 || matchedBoldChars >= 3;

  return { isBold, boldRatio: ratio };
}

/**
 * Split a multi-option line (e.g., "A. Option 1   B. Option 2   C. Option 3   D. Option 4")
 */
function splitMultiOptionLine(
  paragraph: RawParagraph
): { key: AnswerOption; text: string; isBold: boolean }[] {
  const line = paragraph.text;
  // Regex to find option markers A., B., C., D. or A), B), C), D)
  const optionRegex = /(?:^|[\s\t]+)([A-D]|[a-d])[\s.:\)\/-]+([\s\S]*?)(?=(?:[\s\t]+[A-D][\s.:\)\/-]+)|$)/g;
  const matches = [...line.matchAll(optionRegex)];

  if (matches.length >= 2) {
    const results: { key: AnswerOption; text: string; isBold: boolean }[] = [];
    for (const m of matches) {
      const key = m[1].toUpperCase() as AnswerOption;
      const content = cleanText(m[2]);
      const fullOptText = `${key}. ${content}`;
      const { isBold } = evaluateOptionBold(fullOptText, paragraph);
      results.push({
        key,
        text: content,
        isBold,
      });
    }
    return results;
  }

  // Single option line: e.g. "A. Option content"
  const singleMatch = line.match(/^([A-D]|[a-d])[\s.:\)\/-]+([\s\S]*)$/);
  if (singleMatch) {
    const key = singleMatch[1].toUpperCase() as AnswerOption;
    const content = cleanText(singleMatch[2]);
    const { isBold } = evaluateOptionBold(line, paragraph);
    return [{ key, text: content, isBold }];
  }

  return [];
}

/**
 * Check if a paragraph line is an explicit answer declaration:
 * e.g. "Đáp án: B", "Đáp án đúng: C", "ĐA: A", "Answer: D"
 */
function parseExplicitAnswer(text: string): AnswerOption | null {
  const clean = cleanText(text);
  const answerRegex = /^(?:Đáp\s*án\s*đúng|Đáp\s*án|ĐA|Đ\.A|Key|Answer)\s*[:\s=\-]+\s*(?:\[|\(|\s)*([A-D]|[a-d])(?:\)|\s|\]|\.|$)/i;
  const match = clean.match(answerRegex);
  if (match) {
    return match[1].toUpperCase() as AnswerOption;
  }
  return null;
}

/**
 * Check if a paragraph is a question starter:
 * e.g. "Câu 1.", "Câu 01:", "Question 1:", "Bài 1."
 */
function isQuestionStarter(text: string): { isQuestion: boolean; qNum?: number; content?: string } {
  const clean = cleanText(text);
  const qRegex = /^(?:Câu|Cau|CÂU|Question|Bài|Bai|BÀI)\s*(\d+)[\s.:\)\/-]+([\s\S]*)$/i;
  const match = clean.match(qRegex);
  if (match) {
    return {
      isQuestion: true,
      qNum: parseInt(match[1], 10),
      content: cleanText(match[2]),
    };
  }

  // Numbered list item: "1. What is...", "1/ What is..."
  const numRegex = /^(\d+)[\s.:\)\/-]+([A-Za-zÀ-ỹĐđ].*)$/;
  const numMatch = clean.match(numRegex);
  if (numMatch && parseInt(numMatch[1], 10) > 0) {
    return {
      isQuestion: true,
      qNum: parseInt(numMatch[1], 10),
      content: cleanText(numMatch[2]),
    };
  }

  return { isQuestion: false };
}

/**
 * Check if a line is an explanation starter:
 * e.g. "Giải thích:", "Lời giải:", "Explanation:"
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
 * Main DOCX Question Parser Engine
 */
export async function parseDocxQuestions(file: File | ArrayBuffer): Promise<ParseDocxResult> {
  const fileName = file instanceof File ? file.name : 'uploaded_document.docx';
  const arrayBuffer = file instanceof File ? await file.arrayBuffer() : file;

  const warnings: string[] = [];

  // Step 1: Extract run-level XML paragraphs (Highest fidelity for Bold tags)
  let rawParagraphs = await extractXmlParagraphs(arrayBuffer);

  // Step 2: Fallback / augment with Mammoth HTML if XML extraction yields empty
  if (rawParagraphs.length === 0) {
    try {
      const mammothResult = await mammoth.convertToHtml({ arrayBuffer });
      rawParagraphs = parseMammothHtml(mammothResult.value);
      if (mammothResult.messages && mammothResult.messages.length > 0) {
        mammothResult.messages.forEach((m) => warnings.push(m.message));
      }
    } catch (e: any) {
      warnings.push(`Mammoth parser warning: ${e.message}`);
    }
  }

  if (rawParagraphs.length === 0) {
    return {
      success: false,
      fileName,
      totalQuestions: 0,
      validCount: 0,
      needsReviewCount: 0,
      boldDetectedCount: 0,
      explicitDetectedCount: 0,
      questions: [],
      warnings: ['Không tìm thấy nội dung văn bản trong tệp Word này.'],
    };
  }

  // Step 3: Group paragraphs into Question Blocks
  interface RawQuestionBlock {
    qNum?: number;
    titleLines: string[];
    options: Map<AnswerOption, { text: string; isBold: boolean }>;
    explicitAnswer?: AnswerOption | null;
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

    // Check for Section / Category Header e.g. "PHẦN 1: MẠNG MÁY TÍNH", "[An toàn thông tin]"
    const sectionMatch = text.match(/^(?:PHẦN|CHƯƠNG|PHAN|CHUONG|CHỦ ĐỀ|CHU DE)\s*\d*\s*[:\-]+\s*(.*)$/i) ||
      text.match(/^\[(.*?)\]$/);
    if (sectionMatch && sectionMatch[1]) {
      currentCategory = cleanText(sectionMatch[1]);
      continue;
    }

    // Check for Question start
    const qCheck = isQuestionStarter(text);
    if (qCheck.isQuestion) {
      if (currentBlock && (currentBlock.titleLines.length > 0 || currentBlock.options.size > 0)) {
        questionBlocks.push(currentBlock);
      }
      currentBlock = {
        qNum: qCheck.qNum,
        titleLines: qCheck.content ? [qCheck.content] : [],
        options: new Map(),
        category: currentCategory,
      };
      continue;
    }

    // Check for Explicit Answer line: "Đáp án: B"
    const explicitAns = parseExplicitAnswer(text);
    if (explicitAns && currentBlock) {
      currentBlock.explicitAnswer = explicitAns;
      continue;
    }

    // Check for Explanation line: "Giải thích: ..."
    const explText = isExplanationStarter(text);
    if (explText !== null && currentBlock) {
      currentBlock.explanation = explText;
      continue;
    }

    // Check for Options A, B, C, D
    const splitOpts = splitMultiOptionLine(p);
    if (splitOpts.length > 0) {
      if (!currentBlock) {
        currentBlock = {
          titleLines: ['Câu hỏi'],
          options: new Map(),
          category: currentCategory,
        };
      }
      splitOpts.forEach((opt) => {
        currentBlock!.options.set(opt.key, {
          text: opt.text,
          isBold: opt.isBold,
        });
      });
      continue;
    }

    // If inside a question block and no options have been started, treat as title continuation
    if (currentBlock && currentBlock.options.size === 0) {
      currentBlock.titleLines.push(text);
      continue;
    }

    // If options are already recorded, treat as explanation continuation
    if (currentBlock && currentBlock.options.size > 0) {
      currentBlock.explanation = currentBlock.explanation
        ? `${currentBlock.explanation} ${text}`
        : text;
    }
  }

  if (currentBlock && (currentBlock.titleLines.length > 0 || currentBlock.options.size > 0)) {
    questionBlocks.push(currentBlock);
  }

  // Step 4: Validate and construct ParsedDocxQuestion objects
  const parsedQuestions: ParsedDocxQuestion[] = [];
  let boldDetectedCount = 0;
  let explicitDetectedCount = 0;

  questionBlocks.forEach((qb, idx) => {
    const questionNumber = qb.qNum || idx + 1;
    const content = qb.titleLines.join(' ').trim() || `Câu hỏi số ${questionNumber}`;

    const optA = qb.options.get('A');
    const optB = qb.options.get('B');
    const optC = qb.options.get('C');
    const optD = qb.options.get('D');

    const isBoldA = Boolean(optA?.isBold);
    const isBoldB = Boolean(optB?.isBold);
    const isBoldC = Boolean(optC?.isBold);
    const isBoldD = Boolean(optD?.isBold);

    const boldOptions: AnswerOption[] = [];
    if (isBoldA) boldOptions.push('A');
    if (isBoldB) boldOptions.push('B');
    if (isBoldC) boldOptions.push('C');
    if (isBoldD) boldOptions.push('D');

    let correctAnswer: AnswerOption | null = null;
    let detectionMethod: 'BOLD' | 'EXPLICIT_TEXT' | 'MANUAL' | 'NONE' = 'NONE';
    let status: 'VALID_BOLD' | 'VALID_EXPLICIT' | 'MULTIPLE_BOLD' | 'UNRESOLVED' = 'UNRESOLVED';
    let warning: string | undefined = undefined;

    // RULE 1 (Ưu tiên 1): Exactly ONE option is bold
    if (boldOptions.length === 1) {
      correctAnswer = boldOptions[0];
      detectionMethod = 'BOLD';
      status = 'VALID_BOLD';
      boldDetectedCount++;
    } else if (boldOptions.length > 1) {
      // Multiple options are bold -> do NOT pick arbitrarily!
      correctAnswer = null;
      detectionMethod = 'NONE';
      status = 'MULTIPLE_BOLD';
      warning = `Có ${boldOptions.length} phương án được tô đậm (${boldOptions.join(', ')}). Vui lòng chọn đáp án đúng chuẩn.`;
    } else {
      // RULE 2 (Ưu tiên 2): Fallback to explicit line "Đáp án: X"
      if (qb.explicitAnswer) {
        correctAnswer = qb.explicitAnswer;
        detectionMethod = 'EXPLICIT_TEXT';
        status = 'VALID_EXPLICIT';
        explicitDetectedCount++;
      } else {
        // RULE 3 (Ưu tiên 3): Unresolved
        correctAnswer = null;
        detectionMethod = 'NONE';
        status = 'UNRESOLVED';
        warning = 'Chưa xác định đáp án (không có phương án in đậm và không có dòng "Đáp án:...")';
      }
    }

    parsedQuestions.push({
      tempId: `DOCX_Q_${idx + 1}_${Date.now()}`,
      question_number: questionNumber,
      content,
      option_a: optA?.text || 'Phương án A',
      option_b: optB?.text || 'Phương án B',
      option_c: optC?.text || 'Phương án C',
      option_d: optD?.text || 'Phương án D',
      is_bold_a: isBoldA,
      is_bold_b: isBoldB,
      is_bold_c: isBoldC,
      is_bold_d: isBoldD,
      bold_options: boldOptions,
      explicit_answer: qb.explicitAnswer || null,
      correct_answer: correctAnswer,
      detection_method: detectionMethod,
      status,
      warning,
      category: qb.category || 'Tin học & Mạng',
      explanation: qb.explanation || '',
      points: 0.6,
    });
  });

  const validCount = parsedQuestions.filter((q) => q.correct_answer !== null).length;
  const needsReviewCount = parsedQuestions.filter((q) => q.correct_answer === null).length;

  return {
    success: parsedQuestions.length > 0,
    fileName,
    totalQuestions: parsedQuestions.length,
    validCount,
    needsReviewCount,
    boldDetectedCount,
    explicitDetectedCount,
    questions: parsedQuestions,
    warnings,
  };
}

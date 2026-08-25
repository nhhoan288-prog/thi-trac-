import {
  AnswerOption,
  AnswerDetectionStatus,
  AnswerDetectionConfidence,
  AnswerDetectionSettings,
  QuestionOption,
  QuestionOptionFormatting,
} from '../types';

export const DEFAULT_DETECTION_SETTINGS: AnswerDetectionSettings = {
  detectColor: true,
  detectHighlight: true,
  detectBold: true,
  detectUnderline: true,
  detectItalic: true,
  detectFont: true,
  detectSize: true,
  detectShading: true,
  boldThresholdRatio: 0.15,
};

export interface RawTextRun {
  text: string;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  color?: string; // hex or rgb or named e.g. "FF0000", "red", "#FF0000"
  highlight?: string; // yellow, green, cyan, etc.
  fontFamily?: string;
  fontSizePt?: number;
  isStrike?: boolean;
  shading?: string;
  charStart?: number;
  charEnd?: number;
}

export interface OptionCandidateRaw {
  labelOriginal: string; // e.g. "a", "A", "1", "A)", "a."
  labelNormalized: string; // e.g. "A", "B", "C", "1"
  text: string;
  runs: RawTextRun[];
  isEntirelyBold?: boolean;
}

export interface QuestionDetectionResult {
  correctAnswer: string | null;
  status: AnswerDetectionStatus;
  confidence: AnswerDetectionConfidence;
  answerSource: 'EXPLICIT_MARKER' | 'END_OF_FILE_KEY' | 'DIFFERENTIAL_FORMAT' | 'MANUAL' | 'NONE';
  reason: string;
  options: QuestionOption[];
  detectedScores: Record<string, number>;
  signalsDetected: Record<string, string[]>;
  warning?: string;
}

/**
 * Normalizes any color representation into RGB components and detects Color Groups (RED, YELLOW, BLUE, etc.)
 */
export function analyzeColor(colorVal?: string): {
  hex: string;
  isRed: boolean;
  isDarkOrBlack: boolean;
  isBlue: boolean;
  isGreen: boolean;
  colorGroup: 'RED' | 'BLUE' | 'GREEN' | 'BLACK_OR_GRAY' | 'OTHER';
} {
  if (!colorVal) {
    return { hex: '#000000', isRed: false, isDarkOrBlack: true, isBlue: false, isGreen: false, colorGroup: 'BLACK_OR_GRAY' };
  }

  const clean = colorVal.trim().toLowerCase();

  // Auto/None/Default is Black
  if (clean === 'auto' || clean === 'none' || clean === 'transparent' || clean === '000000' || clean === '#000000') {
    return { hex: '#000000', isRed: false, isDarkOrBlack: true, isBlue: false, isGreen: false, colorGroup: 'BLACK_OR_GRAY' };
  }

  // Word named colors
  if (['red', 'darkred', 'crimson', 'firebrick', 'indianred', 'lightcoral', 'salmon', 'maroon'].includes(clean)) {
    return { hex: '#FF0000', isRed: true, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'RED' };
  }
  if (['blue', 'darkblue', 'navy', 'royalblue', 'mediumblue', 'cornflowerblue'].includes(clean)) {
    return { hex: '#0000FF', isRed: false, isDarkOrBlack: false, isBlue: true, isGreen: false, colorGroup: 'BLUE' };
  }
  if (['green', 'darkgreen', 'forestgreen', 'limegreen', 'seagreen'].includes(clean)) {
    return { hex: '#008000', isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: true, colorGroup: 'GREEN' };
  }

  // Hex Parsing: #RRGGBB or RRGGBB or rgb(r, g, b)
  let hexStr = clean.startsWith('#') ? clean.substring(1) : clean;
  if (hexStr.length === 3) {
    hexStr = hexStr.split('').map((c) => c + c).join('');
  }

  // Check rgb(r, g, b) syntax
  const rgbMatch = clean.match(/^rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    const hex = `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase()}`;

    if (r < 75 && g < 75 && b < 75) {
      return { hex, isRed: false, isDarkOrBlack: true, isBlue: false, isGreen: false, colorGroup: 'BLACK_OR_GRAY' };
    }
    const isRedRGB = (r >= 140 && g <= 90 && b <= 90) || (r >= 180 && r > g * 1.5 && r > b * 1.5);
    if (isRedRGB) {
      return { hex, isRed: true, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'RED' };
    }
    const isBlueRGB = b >= 140 && b > r * 1.4 && b > g * 1.2;
    if (isBlueRGB) {
      return { hex, isRed: false, isDarkOrBlack: false, isBlue: true, isGreen: false, colorGroup: 'BLUE' };
    }
    const isGreenRGB = g >= 140 && g > r * 1.3 && g > b * 1.3;
    if (isGreenRGB) {
      return { hex, isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: true, colorGroup: 'GREEN' };
    }
    return { hex, isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'OTHER' };
  }

  if (/^[0-9a-f]{6}$/i.test(hexStr)) {
    const r = parseInt(hexStr.substring(0, 2), 16);
    const g = parseInt(hexStr.substring(2, 4), 16);
    const b = parseInt(hexStr.substring(4, 6), 16);

    // Black / Dark Gray
    if (r < 75 && g < 75 && b < 75) {
      return { hex: `#${hexStr.toUpperCase()}`, isRed: false, isDarkOrBlack: true, isBlue: false, isGreen: false, colorGroup: 'BLACK_OR_GRAY' };
    }

    // RED Hue / Saturation check (e.g. #FF0000, #C00000, #E02020)
    const isRedRGB = (r >= 140 && g <= 90 && b <= 90) || (r >= 180 && r > g * 1.5 && r > b * 1.5);
    if (isRedRGB) {
      return { hex: `#${hexStr.toUpperCase()}`, isRed: true, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'RED' };
    }

    // BLUE check
    const isBlueRGB = b >= 140 && b > r * 1.4 && b > g * 1.2;
    if (isBlueRGB) {
      return { hex: `#${hexStr.toUpperCase()}`, isRed: false, isDarkOrBlack: false, isBlue: true, isGreen: false, colorGroup: 'BLUE' };
    }

    // GREEN check
    const isGreenRGB = g >= 140 && g > r * 1.3 && g > b * 1.3;
    if (isGreenRGB) {
      return { hex: `#${hexStr.toUpperCase()}`, isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: true, colorGroup: 'GREEN' };
    }

    return { hex: `#${hexStr.toUpperCase()}`, isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'OTHER' };
  }

  return { hex: clean, isRed: false, isDarkOrBlack: false, isBlue: false, isGreen: false, colorGroup: 'OTHER' };
}

/**
 * Normalizes Highlight values from Word XML
 */
export function analyzeHighlight(hlVal?: string): {
  isHighlighted: boolean;
  isYellow: boolean;
  highlightName: string;
} {
  if (!hlVal || hlVal === 'none' || hlVal === '0' || hlVal === 'auto') {
    return { isHighlighted: false, isYellow: false, highlightName: '' };
  }
  const clean = hlVal.trim().toLowerCase();
  const isYellow =
    clean === 'yellow' ||
    clean === '#ffff00' ||
    clean === 'ffff00' ||
    clean === 'rgb(255,255,0)' ||
    clean === 'rgb(255, 255, 0)';
  return { isHighlighted: true, isYellow, highlightName: clean };
}

/**
 * Aggregates formatting characteristics of an option across all its text runs.
 */
export function aggregateOptionFormatting(
  candidate: OptionCandidateRaw,
  settings: AnswerDetectionSettings = DEFAULT_DETECTION_SETTINGS
): QuestionOptionFormatting {
  const textClean = candidate.text.replace(/\s+/g, '');
  const totalChars = textClean.length || 1;

  let boldChars = 0;
  let italicChars = 0;
  let underlineChars = 0;
  let redChars = 0;
  let highlightChars = 0;
  let yellowHighlightChars = 0;
  let strikeChars = 0;

  const fontCounts = new Map<string, number>();
  const sizeCounts = new Map<number, number>();
  const colorCounts = new Map<string, number>();
  const shadingList: string[] = [];
  const rawSignals: string[] = [];

  for (const run of candidate.runs || []) {
    const runTextClean = (run.text || '').replace(/\s+/g, '');
    const len = runTextClean.length;
    if (len === 0) continue;

    if (run.isBold) boldChars += len;
    if (run.isItalic) italicChars += len;
    if (run.isUnderline) underlineChars += len;
    if (run.isStrike) strikeChars += len;

    if (run.color) {
      const colInfo = analyzeColor(run.color);
      if (colInfo.isRed) redChars += len;
      if (!colInfo.isDarkOrBlack) {
        colorCounts.set(colInfo.hex, (colorCounts.get(colInfo.hex) || 0) + len);
      }
    }

    if (run.highlight) {
      const hlInfo = analyzeHighlight(run.highlight);
      if (hlInfo.isHighlighted) {
        highlightChars += len;
        if (hlInfo.isYellow) yellowHighlightChars += len;
      }
    }

    if (run.fontFamily) {
      fontCounts.set(run.fontFamily, (fontCounts.get(run.fontFamily) || 0) + len);
    }
    if (run.fontSizePt) {
      sizeCounts.set(run.fontSizePt, (sizeCounts.get(run.fontSizePt) || 0) + len);
    }
    if (run.shading && run.shading !== 'none' && run.shading !== 'auto' && run.shading !== '000000') {
      shadingList.push(run.shading);
    }
  }

  // Calculate ratios
  const boldCharRatio = candidate.isEntirelyBold ? 1.0 : boldChars / totalChars;
  const isBold = candidate.isEntirelyBold || boldCharRatio >= settings.boldThresholdRatio || boldChars >= 2;
  const isItalic = italicChars / totalChars >= 0.25 || italicChars >= 3;
  const isUnderline = underlineChars / totalChars >= 0.25 || underlineChars >= 2;
  const isRedColor = redChars > 0 || redChars / totalChars >= 0.1;
  const isHighlighted = highlightChars > 0;
  const isYellowHighlight = yellowHighlightChars > 0;
  const isStrike = strikeChars / totalChars >= 0.3;

  // Primary font & size
  let primaryFont: string | undefined = undefined;
  let maxFontCount = 0;
  fontCounts.forEach((cnt, f) => {
    if (cnt > maxFontCount) {
      maxFontCount = cnt;
      primaryFont = f;
    }
  });

  let primarySize: number | undefined = undefined;
  let maxSizeCount = 0;
  sizeCounts.forEach((cnt, s) => {
    if (cnt > maxSizeCount) {
      maxSizeCount = cnt;
      primarySize = s;
    }
  });

  let primaryColor: string | undefined = undefined;
  let maxColorCount = 0;
  colorCounts.forEach((cnt, c) => {
    if (cnt > maxColorCount) {
      maxColorCount = cnt;
      primaryColor = c;
    }
  });

  if (isRedColor) rawSignals.push('màu đỏ');
  else if (primaryColor) rawSignals.push(`màu chữ (${primaryColor})`);
  if (isYellowHighlight) rawSignals.push('nền vàng (highlight)');
  else if (isHighlighted) rawSignals.push('highlight');
  if (isBold) rawSignals.push('in đậm (Bold)');
  if (isUnderline) rawSignals.push('gạch chân (Underline)');
  if (isItalic) rawSignals.push('in nghiêng (Italic)');
  if (shadingList.length > 0) rawSignals.push('màu nền (Shading)');
  if (isStrike) rawSignals.push('gạch ngang');

  return {
    isBold,
    boldCharRatio,
    isItalic,
    isUnderline,
    fontColor: primaryColor,
    colorHexNormalized: isRedColor ? '#FF0000' : primaryColor,
    isRedColor,
    highlightColor: isYellowHighlight ? 'yellow' : isHighlighted ? 'highlight' : undefined,
    isYellowHighlight,
    fontFamily: primaryFont,
    fontSizePt: primarySize,
    isStrike,
    shadingColor: shadingList[0],
    rawSignals,
  };
}

/**
 * CORE ANSWER DETECTION ENGINE
 * Follows strict priority order:
 * 1. PRIORITY 1: Explicit Answer Marker (e.g. "Đáp án: d", or end-of-file answer keys)
 * 2. PRIORITY 2: Differential Formatting Detection (Bold, Color, Highlight, Shading, Underline)
 * 3. PRIORITY 3: Needs Review (null) - strictly NO AI guessing.
 */
export function detectQuestionAnswer(
  optionCandidates: OptionCandidateRaw[],
  settings: AnswerDetectionSettings = DEFAULT_DETECTION_SETTINGS,
  explicitAnswerText?: string | null,
  isEndOfFileKey: boolean = false
): QuestionDetectionResult {
  const formattings = (optionCandidates || []).map((c) => aggregateOptionFormatting(c, settings));

  // Compute Differential Formatting Anomaly Scores for all options
  const totalOpts = optionCandidates ? optionCandidates.length : 0;
  const boldCount = formattings.filter((f) => f.isBold).length;
  const italicCount = formattings.filter((f) => f.isItalic).length;
  const underlineCount = formattings.filter((f) => f.isUnderline).length;
  const redCount = formattings.filter((f) => f.isRedColor).length;
  const highlightCount = formattings.filter((f) => f.highlightColor !== undefined).length;
  const yellowCount = formattings.filter((f) => f.isYellowHighlight).length;
  const shadingCount = formattings.filter((f) => f.shadingColor !== undefined).length;

  const optionScores: Array<{
    option: OptionCandidateRaw;
    formatting: QuestionOptionFormatting;
    score: number;
    signals: string[];
    signalCategories: Set<string>;
  }> = [];

  for (let i = 0; i < totalOpts; i++) {
    const f = formattings[i];
    const opt = optionCandidates[i];
    let score = 0;
    const signals: string[] = [];
    const signalCategories = new Set<string>();

    // 1. Color Signal (Weight: +50)
    if (settings.detectColor) {
      if (f.isRedColor) {
        if (redCount === 1) {
          score += 55;
          signals.push('Màu chữ đỏ');
          signalCategories.add('COLOR');
        } else if (redCount < totalOpts) {
          score += 35;
          signals.push('Màu chữ đỏ');
          signalCategories.add('COLOR');
        }
      } else if (f.fontColor && f.fontColor !== '#000000') {
        score += 35;
        signals.push(`Màu chữ khác biệt (${f.fontColor})`);
        signalCategories.add('COLOR');
      }
    }

    // 2. Highlight Signal (Weight: +50)
    if (settings.detectHighlight) {
      if (f.isYellowHighlight) {
        if (yellowCount === 1) {
          score += 55;
          signals.push('Màu nền vàng (Highlight)');
          signalCategories.add('HIGHLIGHT');
        } else if (yellowCount < totalOpts) {
          score += 35;
          signals.push('Màu nền vàng (Highlight)');
          signalCategories.add('HIGHLIGHT');
        }
      } else if (f.highlightColor) {
        if (highlightCount === 1) {
          score += 45;
          signals.push(`Màu Highlight (${f.highlightColor})`);
          signalCategories.add('HIGHLIGHT');
        }
      }
    }

    // 3. Shading Signal (Weight: +40)
    if (settings.detectShading && f.shadingColor) {
      if (shadingCount === 1) {
        score += 40;
        signals.push('Màu nền ô (Shading)');
        signalCategories.add('SHADING');
      }
    }

    // 4. Bold Signal (Weight: +45)
    if (settings.detectBold && f.isBold) {
      if (boldCount === 1) {
        score += 50;
        signals.push('In đậm (Bold)');
        signalCategories.add('BOLD');
      } else if (boldCount > 1 && boldCount < totalOpts) {
        score += 35;
        signals.push('In đậm (Bold)');
        signalCategories.add('BOLD');
      }
    }

    // 5. Underline Signal (Weight: +30)
    if (settings.detectUnderline && f.isUnderline) {
      if (underlineCount === 1) {
        score += 35;
        signals.push('Gạch chân (Underline)');
        signalCategories.add('UNDERLINE');
      } else if (underlineCount < totalOpts) {
        score += 20;
        signals.push('Gạch chân (Underline)');
        signalCategories.add('UNDERLINE');
      }
    }

    // 6. Italic Signal (Weight: +15)
    if (settings.detectItalic && f.isItalic) {
      if (italicCount === 1) {
        score += 15;
        signals.push('In nghiêng (Italic)');
        signalCategories.add('ITALIC');
      }
    }

    // 7. Multi-signal Synergy Bonus
    if (signalCategories.size >= 3) {
      score += 45; // e.g. Red + Bold + Highlight
      signals.push('Tổ hợp nhiều thuộc tính định dạng đặc biệt');
    } else if (signalCategories.size === 2) {
      score += 25; // e.g. Red + Bold
      signals.push('Tổ hợp 2 thuộc tính định dạng');
    }

    optionScores.push({
      option: opt,
      formatting: f,
      score,
      signals,
      signalCategories,
    });
  }

  const sortedScores = [...optionScores].sort((a, b) => b.score - a.score);
  const bestFormatted = sortedScores[0];
  const secondFormatted = sortedScores[1];

  const detectedScores: Record<string, number> = {};
  const signalsDetected: Record<string, string[]> = {};
  optionScores.forEach((os) => {
    detectedScores[os.option.labelNormalized] = os.score;
    signalsDetected[os.option.labelNormalized] = os.signals;
  });

  const finalOptions: QuestionOption[] = optionScores.map((os, idx) => ({
    id: `opt_${idx + 1}`,
    labelOriginal: os.option.labelOriginal,
    labelNormalized: os.option.labelNormalized,
    text: os.option.text,
    formatting: os.formatting,
    detectedAnswerScore: os.score,
  }));

  // =========================================================================
  // PRIORITY 1: EXPLICIT ANSWER MARKER (OR END-OF-FILE ANSWER KEY)
  // =========================================================================
  if (explicitAnswerText) {
    const rawClean = explicitAnswerText.trim();
    const normKey = rawClean.toUpperCase();

    // Match against options
    const matchedOpt = optionCandidates.find(
      (o) =>
        o.labelNormalized.toUpperCase() === normKey ||
        o.labelOriginal.toLowerCase() === rawClean.toLowerCase() ||
        o.labelOriginal.toUpperCase() === normKey
    );

    const chosenAnswer = matchedOpt ? matchedOpt.labelNormalized : normKey;
    const answerSource = isEndOfFileKey ? 'END_OF_FILE_KEY' : 'EXPLICIT_MARKER';

    // Check for conflict: Did formatting mark a DIFFERENT option?
    let warning: string | undefined = undefined;
    if (bestFormatted && bestFormatted.score >= 45 && bestFormatted.option.labelNormalized.toUpperCase() !== normKey) {
      warning = `⚠ Cảnh báo mâu thuẫn: Đáp án ghi trong tài liệu là "${rawClean}" nhưng định dạng lại đánh dấu nổi bật phương án "${bestFormatted.option.labelOriginal}". Hệ thống ưu tiên chọn đáp án tường minh "${rawClean}".`;
    }

    // Check if the explicit marker doesn't match any available option (e.g. marker says 'E' but only A,B,C,D exist)
    const isValidOption = optionCandidates.some(
      (o) => o.labelNormalized.toUpperCase() === normKey || o.labelOriginal.toLowerCase() === rawClean.toLowerCase()
    );

    if (!isValidOption && optionCandidates.length > 0) {
      warning = `⚠ Đáp án ghi nhận ("${rawClean}") không khớp với bất kỳ phương án nào trong câu hỏi (${optionCandidates.map((o) => o.labelOriginal).join(', ')}).`;
    }

    // Set detected answer score to 100 for the explicitly marked option
    finalOptions.forEach((o) => {
      if (o.labelNormalized.toUpperCase() === normKey || o.labelOriginal.toLowerCase() === rawClean.toLowerCase()) {
        o.detectedAnswerScore = 100;
      }
    });
    detectedScores[normKey] = 100;
    signalsDetected[normKey] = [isEndOfFileKey ? 'Khóa đáp án từ bảng đáp án cuối file' : `Khóa đáp án tường minh ("Đáp án: ${rawClean}")`];

    const sourceLabel = isEndOfFileKey
      ? `Được xác định từ bảng/danh sách đáp án ở cuối tài liệu (${chosenAnswer}).`
      : `Được chỉ định tường minh trong văn bản ("Đáp án: ${rawClean}").`;

    return {
      correctAnswer: chosenAnswer,
      status: 'EXPLICIT_TEXT',
      confidence: 'HIGH',
      answerSource,
      reason: sourceLabel,
      options: finalOptions,
      detectedScores,
      signalsDetected,
      warning,
    };
  }

  // Handle questions with no options or single option
  if (!optionCandidates || optionCandidates.length < 2) {
    return {
      correctAnswer: null,
      status: 'NEEDS_REVIEW',
      confidence: 'NONE',
      answerSource: 'NONE',
      reason: '⚠ Câu hỏi không có đủ phương án để phân tích (cần ít nhất 2 phương án).',
      options: finalOptions,
      detectedScores,
      signalsDetected,
    };
  }

  // =========================================================================
  // PRIORITY 2: DIFFERENTIAL FORMATTING DETECTION
  // =========================================================================

  // CASE 2A: No formatting anomaly detected across all options
  if (!bestFormatted || bestFormatted.score < 25) {
    return {
      correctAnswer: null,
      status: 'NEEDS_REVIEW',
      confidence: 'NONE',
      answerSource: 'NONE',
      reason: '⚠ Không phát hiện dấu hiệu định dạng đặc biệt (màu đỏ, in đậm, nền vàng, gạch chân...) để xác định đáp án. Vui lòng chọn đáp án thủ công.',
      options: finalOptions,
      detectedScores,
      signalsDetected,
    };
  }

  // CASE 2B: Ambiguous formatting (Multiple options have high and tied/similar scores)
  // e.g. Both B and C are Bold with score 50 vs 50
  const tiedHighScores = sortedScores.filter(
    (item) => item.score >= 35 && item.score >= bestFormatted.score - 10
  );

  if (tiedHighScores.length >= 2) {
    const labels = tiedHighScores.map((i) => i.option.labelOriginal || i.option.labelNormalized).join(', ');
    const signalNames = Array.from(
      new Set(tiedHighScores.flatMap((i) => Array.from(i.signalCategories)))
    ).join(' / ');

    return {
      correctAnswer: null,
      status: 'AMBIGUOUS',
      confidence: 'LOW',
      answerSource: 'NONE',
      reason: `⚠ Phát hiện nhiều phương án (${labels}) có định dạng đánh dấu giống nhau (${signalNames || 'cùng in đậm / cùng màu'}). Hệ thống không tự ý đoán, vui lòng chọn thủ công.`,
      options: finalOptions,
      detectedScores,
      signalsDetected,
    };
  }

  // CASE 2C: Single distinctly superior formatted option found
  let confidence: AnswerDetectionConfidence = 'LOW';
  let status: AnswerDetectionStatus = 'CONFIRMED_LOW';

  if (bestFormatted.score >= 70 || bestFormatted.signalCategories.size >= 2) {
    confidence = 'HIGH';
    status = 'CONFIRMED_HIGH';
  } else if (bestFormatted.score >= 40 && (!secondFormatted || bestFormatted.score - secondFormatted.score >= 15)) {
    confidence = 'MEDIUM';
    status = 'CONFIRMED_MEDIUM';
  } else {
    confidence = 'LOW';
    status = 'CONFIRMED_LOW';
  }

  const labelDisplay = bestFormatted.option.labelOriginal || bestFormatted.option.labelNormalized;
  const signalListStr = bestFormatted.signals.filter((s) => !s.startsWith('Tổ hợp')).join(', ');
  const reason = `Phương án ${labelDisplay} có ${signalListStr || 'định dạng nổi bật'}, khác biệt rõ ràng so với các phương án còn lại.`;

  return {
    correctAnswer: bestFormatted.option.labelNormalized,
    status,
    confidence,
    answerSource: 'DIFFERENTIAL_FORMAT',
    reason,
    options: finalOptions,
    detectedScores,
    signalsDetected,
  };
}

/**
 * Built-in Automated Unit Tests validating Section 28 Requirements (TEST 1 to TEST 10)
 */
export function runAnswerDetectionTestSuite(): {
  total: number;
  passed: number;
  results: Array<{ testName: string; passed: boolean; expected: string; actual: string; reason: string }>;
} {
  const tests: Array<{
    name: string;
    candidates: OptionCandidateRaw[];
    explicitAnswer?: string | null;
    isEndOfFileKey?: boolean;
    expectedAnswer: string | null;
    expectedStatus?: AnswerDetectionStatus;
  }> = [
    // TEST 1: Exact Sample from Prompt - "a, b, c, d" with "Đáp án: d"
    {
      name: 'TEST 1: Văn kiện Đảng - Đáp án: d tường minh',
      candidates: [
        { labelOriginal: 'a', labelNormalized: 'A', text: 'Văn kiện Đại hội Đại biểu lần thứ X của Đảng', runs: [{ text: 'Văn kiện...' }] },
        { labelOriginal: 'b', labelNormalized: 'B', text: 'Văn kiện Đại hội Đại biểu lần thứ XI của Đảng', runs: [{ text: 'Văn kiện...' }] },
        { labelOriginal: 'c', labelNormalized: 'C', text: 'Văn kiện Đại hội Đại biểu lần thứ XII của Đảng', runs: [{ text: 'Văn kiện...' }] },
        { labelOriginal: 'd', labelNormalized: 'D', text: 'Văn kiện Đại hội Đại biểu lần thứ XIII của Đảng', runs: [{ text: 'Văn kiện...' }] },
      ],
      explicitAnswer: 'd',
      expectedAnswer: 'D',
      expectedStatus: 'EXPLICIT_TEXT',
    },
    // TEST 2: C is Bold
    {
      name: 'TEST 2: In đậm khác biệt duy nhất (C is Bold)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Đúng', runs: [{ text: 'Đúng', isBold: true }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
      ],
      expectedAnswer: 'C',
      expectedStatus: 'CONFIRMED_MEDIUM',
    },
    // TEST 3: B is Red text
    {
      name: 'TEST 3: Màu đỏ khác biệt (B is Red text)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai', color: '#000000' }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Đúng', runs: [{ text: 'Đúng', color: 'red' }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Sai', runs: [{ text: 'Sai', color: '#000000' }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai', color: '#000000' }] },
      ],
      expectedAnswer: 'B',
      expectedStatus: 'CONFIRMED_MEDIUM',
    },
    // TEST 4: C is Yellow highlight
    {
      name: 'TEST 4: Nền vàng khác biệt (C is Yellow highlight)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Đúng', runs: [{ text: 'Đúng', highlight: 'yellow' }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai' }] },
      ],
      expectedAnswer: 'C',
      expectedStatus: 'CONFIRMED_MEDIUM',
    },
    // TEST 5: 3 options (a, b, c), b is Red + Bold (no fake option d)
    {
      name: 'TEST 5: 3 phương án a,b,c (b is Red + Bold)',
      candidates: [
        { labelOriginal: 'a', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'b', labelNormalized: 'B', text: 'Đúng', runs: [{ text: 'Đúng', isBold: true, color: '#FF0000' }] },
        { labelOriginal: 'c', labelNormalized: 'C', text: 'Sai', runs: [{ text: 'Sai' }] },
      ],
      expectedAnswer: 'B',
      expectedStatus: 'CONFIRMED_HIGH',
    },
    // TEST 6: 4 options, b is Red + Yellow highlight + Bold (Triple synergy)
    {
      name: 'TEST 6: 4 phương án (b is Red + Highlight + Bold)',
      candidates: [
        { labelOriginal: 'a', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'b', labelNormalized: 'B', text: 'Đúng', runs: [{ text: 'Đúng', color: 'red', highlight: 'yellow', isBold: true }] },
        { labelOriginal: 'c', labelNormalized: 'C', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'd', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai' }] },
      ],
      expectedAnswer: 'B',
      expectedStatus: 'CONFIRMED_HIGH',
    },
    // TEST 7: B and C are both Bold (Ambiguous -> Do NOT guess)
    {
      name: 'TEST 7: B và C cùng Bold (AMBIGUOUS - Không tự đoán)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Đúng', runs: [{ text: 'Đúng', isBold: true }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Đúng', runs: [{ text: 'Đúng', isBold: true }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
      ],
      expectedAnswer: null,
      expectedStatus: 'AMBIGUOUS',
    },
    // TEST 8: All options are normal (NEEDS_REVIEW - Do NOT guess)
    {
      name: 'TEST 8: Tất cả phương án định dạng giống nhau (NEEDS_REVIEW)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai', isBold: false }] },
      ],
      expectedAnswer: null,
      expectedStatus: 'NEEDS_REVIEW',
    },
    // TEST 9: End-of-file answer key table
    {
      name: 'TEST 9: Bảng đáp án ở cuối tài liệu (End of file key -> C)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Đúng', runs: [{ text: 'Đúng' }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Sai', runs: [{ text: 'Sai' }] },
      ],
      explicitAnswer: 'C',
      isEndOfFileKey: true,
      expectedAnswer: 'C',
      expectedStatus: 'EXPLICIT_TEXT',
    },
    // TEST 10: Conflict between explicit marker and format
    {
      name: 'TEST 10: Mâu thuẫn giữa Đáp án: D và Option C Bold (Ưu tiên D)',
      candidates: [
        { labelOriginal: 'A', labelNormalized: 'A', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'B', labelNormalized: 'B', text: 'Sai', runs: [{ text: 'Sai' }] },
        { labelOriginal: 'C', labelNormalized: 'C', text: 'Đúng format', runs: [{ text: 'Đúng', isBold: true }] },
        { labelOriginal: 'D', labelNormalized: 'D', text: 'Đúng marker', runs: [{ text: 'Đúng' }] },
      ],
      explicitAnswer: 'D',
      expectedAnswer: 'D',
      expectedStatus: 'EXPLICIT_TEXT',
    },
  ];

  let passed = 0;
  const results = tests.map((t) => {
    const res = detectQuestionAnswer(t.candidates, DEFAULT_DETECTION_SETTINGS, t.explicitAnswer, t.isEndOfFileKey);
    const ansMatch = res.correctAnswer === t.expectedAnswer;
    const statusMatch =
      !t.expectedStatus ||
      res.status === t.expectedStatus ||
      (t.expectedStatus.startsWith('CONFIRMED') && res.status.startsWith('CONFIRMED'));
    const isPassed = ansMatch && statusMatch;

    if (isPassed) passed++;

    return {
      testName: t.name,
      passed: isPassed,
      expected: `Đáp án: ${t.expectedAnswer || 'null'} | Trạng thái: ${t.expectedStatus || 'Bất kỳ'}`,
      actual: `Đáp án: ${res.correctAnswer || 'null'} | Trạng thái: ${res.status} | Nguồn: ${res.answerSource}`,
      reason: res.reason + (res.warning ? ` [${res.warning}]` : ''),
    };
  });

  return { total: tests.length, passed, results };
}

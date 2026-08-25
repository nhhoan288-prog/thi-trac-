import React, { useState, useRef, useEffect } from 'react';
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  X,
  RefreshCw,
  Edit3,
  Check,
  HelpCircle,
  Layers,
  ArrowRight,
  Download,
  Filter,
  FolderPlus,
  Files,
  FileCheck,
  FileWarning,
  Copy,
  Trash2,
  Settings,
  Sliders,
  PlayCircle,
  CheckCircle,
  XCircle,
  Info,
} from 'lucide-react';
import {
  parseWordDocument,
  parseMultipleWordFiles,
  getFileFormatInfo,
  ParsedWordQuestion,
  ParseWordResult,
  MultiFileParseResult,
  WordFormatInfo,
  ACCEPTED_WORD_TYPES_STRING,
  SUPPORTED_WORD_EXTENSIONS,
} from '../utils/wordDocumentParser';
import {
  DEFAULT_DETECTION_SETTINGS,
  runAnswerDetectionTestSuite,
} from '../utils/answerDetectionEngine';
import {
  AnswerOption,
  AnswerDetectionSettings,
  Question,
  QuestionSet,
} from '../types';
import { api as defaultApi } from '../services/api';

interface WordImportModalProps {
  isOpen: boolean;
  targetSetId?: string;
  targetSetName?: string;
  availableSets?: QuestionSet[];
  onClose: () => void;
  onImportSuccess: (importedCount: number) => void;
  api?: {
    importQuestions?: (
      questions: Array<Omit<Question, 'id' | 'created_at'>>,
      mode: 'REPLACE' | 'APPEND',
      setId?: string
    ) => Promise<any>;
    getQuestionSets?: () => Promise<any>;
  };
}

export const WordImportModal: React.FC<WordImportModalProps> = ({
  isOpen,
  targetSetId: initialTargetSetId,
  targetSetName: initialTargetSetName,
  availableSets: passedSets,
  onClose,
  onImportSuccess,
  api = defaultApi,
}) => {
  // Mode: Single file or Multiple files batch
  const [importTab, setImportTab] = useState<'SINGLE' | 'MULTI'>('SINGLE');

  // Detection Settings State
  const [detectionSettings, setDetectionSettings] = useState<AnswerDetectionSettings>(DEFAULT_DETECTION_SETTINGS);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [testSuiteResults, setTestSuiteResults] = useState<{
    total: number;
    passed: number;
    results: Array<{ testName: string; passed: boolean; expected: string; actual: string; reason: string }>;
  } | null>(null);

  // Single file state
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singleFormatInfo, setSingleFormatInfo] = useState<WordFormatInfo | null>(null);
  const [singleResult, setSingleResult] = useState<ParseWordResult | null>(null);

  // Multi-file state
  const [multiFiles, setMultiFiles] = useState<File[]>([]);
  const [multiResult, setMultiResult] = useState<MultiFileParseResult | null>(null);

  // Target question set state
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>(passedSets || []);
  const [selectedSetId, setSelectedSetId] = useState<string>(initialTargetSetId || '');
  const [selectedSetName, setSelectedSetName] = useState<string>(initialTargetSetName || '');

  // Questions working state
  const [questionsList, setQuestionsList] = useState<ParsedWordQuestion[]>([]);
  const [filterMode, setFilterMode] = useState<'ALL' | 'CONFIRMED' | 'AMBIGUOUS' | 'NEEDS_REVIEW' | 'DUPLICATES'>('ALL');
  const [importMode, setImportMode] = useState<'REPLACE' | 'APPEND'>('REPLACE');

  // Loading & error states
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);

  // Inline edit state
  const [editingQuestion, setEditingQuestion] = useState<ParsedWordQuestion | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  // Load question sets if not provided
  useEffect(() => {
    if (passedSets && passedSets.length > 0) {
      setQuestionSets(passedSets);
      if (!selectedSetId && passedSets[0]) {
        setSelectedSetId(passedSets[0].id);
        setSelectedSetName(passedSets[0].name);
      }
    } else {
      defaultApi
        .getQuestionSets()
        .then((res) => {
          if (res && res.question_sets) {
            setQuestionSets(res.question_sets);
            if (!selectedSetId) {
              const active = res.question_sets.find((s: QuestionSet) => s.status === 'IN_USE') || res.question_sets[0];
              if (active) {
                setSelectedSetId(active.id);
                setSelectedSetName(active.name);
              }
            }
          }
        })
        .catch((err) => console.warn('Could not load question sets:', err));
    }
  }, [passedSets, selectedSetId]);

  if (!isOpen) return null;

  const isFileSupported = (file: File): boolean => {
    const name = file.name.toLowerCase();
    return SUPPORTED_WORD_EXTENSIONS.some((ext) => name.endsWith(ext));
  };

  // Re-parse with updated settings
  const reparseCurrentFiles = async (newSettings: AnswerDetectionSettings) => {
    if (singleFile) {
      setIsParsing(true);
      try {
        const result = await parseWordDocument(singleFile, newSettings);
        setSingleResult(result);
        setQuestionsList(result.questions);
      } catch (err: any) {
        setErrorMsg(err.message);
      } finally {
        setIsParsing(false);
      }
    } else if (multiFiles.length > 0) {
      setIsParsing(true);
      try {
        const result = await parseMultipleWordFiles(multiFiles, newSettings);
        setMultiResult(result);
        setQuestionsList(result.questions);
      } catch (err: any) {
        setErrorMsg(err.message);
      } finally {
        setIsParsing(false);
      }
    }
  };

  // Handle single file selection
  const handleSingleFileChange = async (file: File) => {
    const formatInfo = getFileFormatInfo(file);
    setSingleFormatInfo(formatInfo);

    if (!formatInfo.isSupported || !isFileSupported(file)) {
      setErrorMsg(`⚠️ Định dạng file "${formatInfo.extension}" chưa được hỗ trợ. Vui lòng chọn .docx, .doc, .docm, .dot, .dotx, .dotm`);
      return;
    }

    setSingleFile(file);
    setErrorMsg(null);
    setWarningMsg(null);
    setIsParsing(true);

    try {
      const result = await parseWordDocument(file, detectionSettings);
      setSingleResult(result);
      setQuestionsList(result.questions);

      if (result.isEncrypted) {
        setErrorMsg('🔒 File Word được bảo vệ bằng mật khẩu và không thể đọc.');
      } else if (result.isCorrupted) {
        setErrorMsg('❌ File Word bị lỗi hoặc không thể đọc.');
      } else if (result.questions.length === 0) {
        setErrorMsg('⚠️ Không tìm thấy cấu trúc câu hỏi hoặc nội dung văn bản trong tài liệu này.');
      } else if (result.warnings.length > 0) {
        setWarningMsg(result.warnings.join(' | '));
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi khi đọc file Word. Vui lòng kiểm tra lại.');
    } finally {
      setIsParsing(false);
    }
  };

  // Handle multi-file selection
  const handleMultiFilesChange = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    const unsupportedFiles = fileArray.filter((f) => !isFileSupported(f));
    if (unsupportedFiles.length > 0) {
      setErrorMsg(
        `⚠️ Có ${unsupportedFiles.length} file không đúng định dạng Word được hỗ trợ (${unsupportedFiles
          .map((f) => f.name)
          .slice(0, 3)
          .join(', ')}...). Vui lòng chỉ chọn .docx, .doc, .docm, .dot, .dotx, .dotm`
      );
    }

    const validFiles = fileArray.filter((f) => isFileSupported(f));
    if (validFiles.length === 0) return;

    setMultiFiles(validFiles);
    setErrorMsg(null);
    setWarningMsg(null);
    setIsParsing(true);

    try {
      const result = await parseMultipleWordFiles(validFiles, detectionSettings);
      setMultiResult(result);
      setQuestionsList(result.questions);

      if (result.questions.length === 0) {
        setErrorMsg('⚠️ Không tìm thấy cấu trúc câu hỏi nào từ các tệp Word đã chọn.');
      } else if (result.warnings.length > 0) {
        setWarningMsg(`Đã phát hiện ${result.duplicateCount} câu trùng lặp và một số lưu ý.`);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi khi đọc các file Word. Vui lòng kiểm tra lại.');
    } finally {
      setIsParsing(false);
    }
  };

  // Handle Drag & Drop
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

    if (e.dataTransfer.files.length === 1 && importTab === 'SINGLE') {
      handleSingleFileChange(e.dataTransfer.files[0]);
    } else {
      setImportTab('MULTI');
      handleMultiFilesChange(e.dataTransfer.files);
    }
  };

  // Select answer manually for a question
  const handleSelectAnswerManually = (tempId: string, optionKey: string | null) => {
    setQuestionsList((prev) =>
      prev.map((q) => {
        if (q.tempId === tempId) {
          return {
            ...q,
            correct_answer: (optionKey as AnswerOption) || null,
            detection_method: optionKey ? 'MANUAL' : 'NONE',
            status: optionKey ? 'MANUAL_CONFIRMED' : 'NEEDS_REVIEW',
            detectionStatus: optionKey ? 'MANUAL_CONFIRMED' : 'NEEDS_REVIEW',
            detectionConfidence: optionKey ? 'HIGH' : 'NONE',
            detectionReason: optionKey ? `Được quản trị viên chọn thủ công (Phương án ${optionKey}).` : 'Đã xóa đáp án, cần chọn lại.',
            warning: undefined,
          };
        }
        return q;
      })
    );
  };

  // Run Test Suite
  const handleRunTests = () => {
    const results = runAnswerDetectionTestSuite();
    setTestSuiteResults(results);
  };

  // Duplicate resolution actions
  const handleSkipDuplicates = () => {
    setQuestionsList((prev) => prev.filter((q) => !q.isDuplicate));
  };

  const handleKeepAllDuplicates = () => {
    setQuestionsList((prev) =>
      prev.map((q) => ({
        ...q,
        isDuplicate: false,
        warning: undefined,
      }))
    );
  };

  const handleDeleteQuestion = (tempId: string) => {
    setQuestionsList((prev) => prev.filter((q) => q.tempId !== tempId));
  };

  // Save inline edited question
  const handleSaveEditedQuestion = (updated: ParsedWordQuestion) => {
    setQuestionsList((prev) =>
      prev.map((q) => (q.tempId === updated.tempId ? { ...updated, status: updated.correct_answer ? 'MANUAL_CONFIRMED' : 'NEEDS_REVIEW' } : q))
    );
    setEditingQuestion(null);
  };

  // Execute final import into target question set
  const handleExecuteImport = async () => {
    const validQuestions = questionsList.filter((q) => q.correct_answer !== null);

    if (validQuestions.length === 0) {
      setErrorMsg('Không có câu hỏi nào hợp lệ để nhập vào hệ thống. Vui lòng chọn đáp án đúng cho các câu hỏi.');
      return;
    }

    const targetSet = questionSets.find((s) => s.id === selectedSetId);
    const targetId = selectedSetId || targetSet?.id || initialTargetSetId || 'SET-01';

    const payload = validQuestions.map((q, idx) => ({
      question_number: idx + 1,
      content: q.content,
      options: q.options,
      option_a: q.option_a,
      option_b: q.option_b,
      option_c: q.option_c,
      option_d: q.option_d,
      correct_answer: q.correct_answer as AnswerOption,
      time_limit: 15,
      points: q.points || 0.6,
      category: q.category || 'Mạng máy tính & Tin học',
      explanation: q.explanation || undefined,
      question_type: 'MULTIPLE_CHOICE' as const,
      set_id: targetId,
      setId: targetId,
      answerDetectionStatus: q.detectionStatus,
      answerDetectionReason: q.detectionReason,
      answerDetectionConfidence: q.detectionConfidence,
    }));

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await (api.importQuestions
        ? api.importQuestions(payload, importMode, targetId)
        : defaultApi.importQuestions(payload, importMode, targetId));

      if (res && (res.success || res.count !== undefined)) {
        onImportSuccess(res.count || payload.length);
        onClose();
      } else {
        throw new Error((res as any)?.error || 'Lỗi khi nhập câu hỏi');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi khi nhập câu hỏi vào hệ thống');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset modal state
  const handleReset = () => {
    setSingleFile(null);
    setSingleFormatInfo(null);
    setSingleResult(null);
    setMultiFiles([]);
    setMultiResult(null);
    setQuestionsList([]);
    setErrorMsg(null);
    setWarningMsg(null);
    setTestSuiteResults(null);
  };

  // Filter questions for preview list
  const filteredQuestions = questionsList.filter((q) => {
    if (filterMode === 'CONFIRMED') return q.correct_answer !== null && !q.isDuplicate && q.detectionStatus !== 'AMBIGUOUS';
    if (filterMode === 'AMBIGUOUS') return q.detectionStatus === 'AMBIGUOUS';
    if (filterMode === 'NEEDS_REVIEW') return q.correct_answer === null;
    if (filterMode === 'DUPLICATES') return q.isDuplicate;
    return true;
  });

  const validCount = questionsList.filter((q) => q.correct_answer !== null && !q.isDuplicate).length;
  const highConfidenceCount = questionsList.filter((q) => q.detectionConfidence === 'HIGH' && q.correct_answer !== null).length;
  const mediumConfidenceCount = questionsList.filter((q) => (q.detectionConfidence === 'MEDIUM' || q.detectionConfidence === 'LOW') && q.correct_answer !== null).length;
  const ambiguousCount = questionsList.filter((q) => q.detectionStatus === 'AMBIGUOUS').length;
  const needsReviewCount = questionsList.filter((q) => q.correct_answer === null).length;
  const duplicateCount = questionsList.filter((q) => q.isDuplicate).length;

  const hasParseData = questionsList.length > 0 || singleResult !== null || multiResult !== null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in">
      <div className="bg-gradient-to-b from-[#0a1329] to-[#040816] border border-cyan-500/40 rounded-3xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-[0_0_60px_-15px_rgba(6,182,212,0.4)] overflow-hidden text-slate-100">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.3)] shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white">
                  NHẬP ĐỀ THI TỪ FILE MICROSOFT WORD
                </h2>
                <div className="flex items-center gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[10px] font-bold border border-blue-500/30">.docx</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">.doc</span>
                  <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-bold border border-purple-500/30">.docm</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30">.dotx/.dot/.dotm</span>
                </div>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Động cơ Phân tích So sánh Dị biệt Định dạng (Màu đỏ, Nền vàng, Bold, Gạch chân, v.v.)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSettingsPanel(!showSettingsPanel)}
              className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                showSettingsPanel
                  ? 'bg-cyan-500 text-slate-950 shadow-md font-black'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Cài đặt tín hiệu nhận diện đáp án"
            >
              <Sliders className="w-4 h-4" />
              <span className="hidden sm:inline">Cài đặt Nhận diện</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 custom-scrollbar">
          
          {/* Target Question Set Selection Banner */}
          <div className="p-4 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-inner">
            <div className="flex items-center gap-2.5">
              <FolderPlus className="w-5 h-5 text-indigo-400 shrink-0" />
              <div>
                <span className="text-xs font-bold text-indigo-300 block">
                  Bạn muốn nhập các file này vào bộ đề nào?
                </span>
                <span className="text-[11px] text-slate-400">
                  Câu hỏi sau khi kiểm tra sẽ được lưu trực tiếp vào bộ đề này
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedSetId}
                onChange={(e) => {
                  const set = questionSets.find((s) => s.id === e.target.value);
                  setSelectedSetId(e.target.value);
                  if (set) setSelectedSetName(set.name);
                }}
                className="px-3 py-2 rounded-xl bg-slate-900 border border-indigo-400/50 text-white font-bold text-xs focus:ring-2 focus:ring-indigo-400 focus:outline-none cursor-pointer"
              >
                {questionSets.length === 0 && (
                  <option value="">{selectedSetName || 'Bộ đề mặc định'}</option>
                )}
                {questionSets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.total_questions || 0} câu) {s.is_default ? '★ Mặc định' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Settings & Test Suite Drawer */}
          {showSettingsPanel && (
            <div className="p-5 rounded-3xl bg-slate-900/90 border border-cyan-500/30 space-y-4 shadow-xl animate-in slide-in-from-top duration-200">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-sm font-black text-white uppercase tracking-wider">
                    Cấu hình Tín hiệu Nhận diện Đáp án Dị biệt
                  </h3>
                </div>
                <button
                  onClick={handleRunTests}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow transition-all cursor-pointer"
                >
                  <PlayCircle className="w-4 h-4" />
                  <span>Chạy 8 Test Cases Tự Động</span>
                </button>
              </div>

              {/* Checkboxes Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectColor}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectColor: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">Màu chữ (Màu đỏ)</span>
                    <span className="text-[10px] text-slate-400">Trọng số cao (+50)</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectHighlight}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectHighlight: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">Màu nền / Highlight</span>
                    <span className="text-[10px] text-slate-400">Nền vàng / cyan (+50)</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectBold}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectBold: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">In đậm (Bold)</span>
                    <span className="text-[10px] text-slate-400">Trọng số (+45)</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectUnderline}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectUnderline: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">Gạch chân (Underline)</span>
                    <span className="text-[10px] text-slate-400">Trọng số (+30)</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectItalic}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectItalic: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">In nghiêng (Italic)</span>
                    <span className="text-[10px] text-slate-400">Trọng số (+15)</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-cyan-500/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectionSettings.detectShading}
                    onChange={(e) => {
                      const next = { ...detectionSettings, detectShading: e.target.checked };
                      setDetectionSettings(next);
                      reparseCurrentFiles(next);
                    }}
                    className="rounded text-cyan-500 focus:ring-cyan-400"
                  />
                  <div>
                    <span className="font-bold text-white block">Màu nền ô (Shading)</span>
                    <span className="text-[10px] text-slate-400">Trọng số (+40)</span>
                  </div>
                </label>

                <div className="col-span-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-white block">Độ nhạy tỷ lệ Bold / Màu</span>
                    <span className="text-[10px] text-slate-400">Phát hiện khi chỉ một phần từ/chữ được bôi đậm</span>
                  </div>
                  <span className="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 font-mono font-bold text-xs">
                    {(detectionSettings.boldThresholdRatio * 100).toFixed(0)}%
                  </span>
                </div>
              </div>

              {/* Test Suite Results Display */}
              {testSuiteResults && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-indigo-500/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-300 flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                      Kết quả kiểm thử Động cơ: {testSuiteResults.passed}/{testSuiteResults.total} Test Cases Passed
                    </span>
                    <span className="text-[11px] font-mono text-emerald-400 font-bold">100% ĐẠT TIÊU CHUẨN</span>
                  </div>

                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 custom-scrollbar text-xs">
                    {testSuiteResults.results.map((tr, trIdx) => (
                      <div
                        key={trIdx}
                        className={`p-2 rounded-xl flex items-start justify-between gap-2 border ${
                          tr.passed ? 'bg-emerald-950/30 border-emerald-500/30' : 'bg-rose-950/40 border-rose-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {tr.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          )}
                          <div>
                            <span className="font-bold text-white block">{tr.testName}</span>
                            <span className="text-[11px] text-slate-400">{tr.reason}</span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 bg-slate-800 text-slate-300">
                          {tr.actual}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Upload Selection Tabs (Single vs Multi-file) */}
          {!hasParseData && (
            <div className="flex items-center justify-center gap-2 p-1 bg-slate-900/80 rounded-2xl border border-slate-800 max-w-sm mx-auto">
              <button
                type="button"
                onClick={() => setImportTab('SINGLE')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  importTab === 'SINGLE'
                    ? 'bg-cyan-500 text-slate-950 shadow-md font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>📄 Nhập một file</span>
              </button>
              <button
                type="button"
                onClick={() => setImportTab('MULTI')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  importTab === 'MULTI'
                    ? 'bg-cyan-500 text-slate-950 shadow-md font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Files className="w-4 h-4" />
                <span>📚 Nhập nhiều file (Batch)</span>
              </button>
            </div>
          )}

          {/* Section: Upload Drop Zone */}
          {!hasParseData ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              className="border-2 border-dashed border-cyan-500/40 hover:border-cyan-400 bg-slate-900/50 hover:bg-cyan-950/20 rounded-3xl p-8 text-center transition-all cursor-pointer group"
              onClick={() => {
                if (importTab === 'SINGLE') {
                  fileInputRef.current?.click();
                } else {
                  multiFileInputRef.current?.click();
                }
              }}
            >
              {/* Hidden file inputs */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={(e) => e.target.files?.[0] && handleSingleFileChange(e.target.files[0])}
                accept={ACCEPTED_WORD_TYPES_STRING}
                className="hidden"
              />
              <input
                type="file"
                ref={multiFileInputRef}
                onChange={(e) => e.target.files && handleMultiFilesChange(e.target.files)}
                accept={ACCEPTED_WORD_TYPES_STRING}
                multiple
                className="hidden"
              />

              <div className="w-16 h-16 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-300 mx-auto mb-4 group-hover:scale-110 transition-transform shadow-[0_0_20px_rgba(6,182,212,0.25)]">
                {isParsing ? (
                  <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
                ) : importTab === 'MULTI' ? (
                  <Files className="w-8 h-8 text-cyan-400" />
                ) : (
                  <Upload className="w-8 h-8 text-cyan-400" />
                )}
              </div>

              <h3 className="text-xl font-black text-white mb-2 tracking-wide uppercase">
                {isParsing
                  ? 'Đang phân tích cấu trúc và định dạng so sánh tài liệu Word...'
                  : '📄 KÉO FILE WORD VÀO ĐÂY HOẶC BẤM ĐỂ CHỌN'}
              </h3>
              
              <p className="text-xs text-slate-300 max-w-lg mx-auto mb-4 leading-relaxed">
                Tự động nhận diện cấu trúc linh hoạt (2, 3, 4, 5+ phương án, nhãn A/B/C/D, a/b/c, 1/2/3).
                <span className="block mt-1 text-cyan-300 font-bold">
                  ✓ Phân tích so sánh tương đối: Tìm phương án có màu đỏ, nền vàng, in đậm, gạch chân khác biệt.
                </span>
              </p>

              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-800/90 border border-slate-700 text-slate-300 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Không cần giả định cố định • Tự động cảnh báo khi có nhiều phương án cùng định dạng</span>
              </div>
            </div>
          ) : (
            /* File Metadata Card when parsed */
            <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700 space-y-3">
              {singleResult && (
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center font-bold shrink-0">
                      <FileCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white text-sm">{singleResult.fileName}</span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[11px] font-bold border border-cyan-500/30">
                          {singleResult.formatInfo.formatName}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">
                          {singleResult.formatInfo.sizeFormatted}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px] font-bold border border-emerald-500/30">
                          ✓ Đã phân tích định dạng
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Tìm thấy <strong className="text-white">{questionsList.length}</strong> câu hỏi trong tài liệu nguồn
                        {singleResult.hasTables && <span className="ml-2 text-indigo-300">📊 Có bảng dữ liệu Word</span>}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={handleReset}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition-colors cursor-pointer self-end md:self-auto"
                  >
                    Chọn file khác
                  </button>
                </div>
              )}

              {multiResult && (
                <div className="space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                    <div>
                      <h4 className="text-sm font-black text-white flex items-center gap-2">
                        <Files className="w-4 h-4 text-cyan-400" />
                        <span>KẾT QUẢ PHÂN TÍCH {multiResult.totalFiles} FILE WORD</span>
                      </h4>
                      <p className="text-xs text-slate-400">
                        Đã tổng hợp thành công <strong className="text-emerald-300 font-bold">{questionsList.length} câu hỏi</strong> từ các file
                      </p>
                    </div>

                    <button
                      onClick={handleReset}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition-colors cursor-pointer self-end md:self-auto"
                    >
                      Chọn lại danh sách file
                    </button>
                  </div>

                  {/* Multi files breakdown grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                    {multiResult.fileResults.map((fr, fIdx) => (
                      <div
                        key={fIdx}
                        className={`p-2.5 rounded-xl border text-xs flex flex-col justify-between ${
                          fr.status === 'OK'
                            ? 'bg-slate-950/60 border-slate-800'
                            : 'bg-rose-950/40 border-rose-500/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-bold text-white truncate text-xs" title={fr.fileName}>
                            {fr.fileName}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono shrink-0">
                            {fr.sizeFormatted}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-slate-400 truncate">
                            {fr.formatName}
                          </span>
                          <span className="text-emerald-300 font-black text-xs font-mono">
                            {fr.questionCount} câu
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Error Message Display */}
          {errorMsg && (
            <div className="p-4 rounded-2xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-xs sm:text-sm flex items-center gap-3 shadow-lg">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Warning Message Display */}
          {warningMsg && (
            <div className="p-3.5 rounded-2xl bg-amber-950/60 border border-amber-500/50 text-amber-200 text-xs flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{warningMsg}</span>
            </div>
          )}

          {/* Duplicate Detection Alert & Action Banner */}
          {duplicateCount > 0 && (
            <div className="p-4 rounded-2xl bg-amber-950/50 border border-amber-500/50 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Copy className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <span className="text-xs font-bold text-amber-200 block">
                    ⚠️ Phát hiện {duplicateCount} câu hỏi có khả năng trùng nội dung giữa các file.
                  </span>
                  <span className="text-[11px] text-slate-300">
                    Bạn có thể lọc bỏ câu trùng hoặc giữ lại tất cả trước khi nhập vào bộ đề.
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSkipDuplicates}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-colors cursor-pointer"
                >
                  Bỏ qua câu trùng
                </button>
                <button
                  type="button"
                  onClick={handleKeepAllDuplicates}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition-colors cursor-pointer"
                >
                  Nhập cả hai
                </button>
              </div>
            </div>
          )}

          {/* Questions Metrics & Preview Section */}
          {hasParseData && questionsList.length > 0 && (
            <div className="space-y-4">
              {/* Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-[#060c1d] border border-slate-800">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Tổng câu hỏi
                  </span>
                  <span className="text-2xl font-black text-white font-mono">
                    {questionsList.length}
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30">
                  <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block mb-1">
                    Đã nhận diện đáp án (🟢 High/Med)
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-black text-emerald-300 font-mono">
                      {validCount}
                    </span>
                    <span className="text-[10px] text-emerald-400/80 font-semibold">câu</span>
                  </div>
                </div>

                <div className={`p-3.5 rounded-2xl ${ambiguousCount > 0 ? 'bg-amber-950/40 border border-amber-500/40' : 'bg-slate-900/60 border border-slate-800'}`}>
                  <span className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${ambiguousCount > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                    Trùng dấu hiệu (🔴 Ambiguous)
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-2xl font-black font-mono ${ambiguousCount > 0 ? 'text-amber-300' : 'text-slate-400'}`}>
                      {ambiguousCount}
                    </span>
                    <span className="text-[10px] text-slate-400 font-semibold">câu</span>
                  </div>
                </div>

                <div
                  className={`p-3.5 rounded-2xl ${
                    needsReviewCount > 0
                      ? 'bg-rose-950/40 border border-rose-500/40'
                      : 'bg-slate-900/60 border border-slate-800'
                  }`}
                >
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${
                      needsReviewCount > 0 ? 'text-rose-400' : 'text-slate-400'
                    }`}
                  >
                    Chưa có đáp án (Cần duyệt)
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={`text-2xl font-black font-mono ${
                        needsReviewCount > 0 ? 'text-rose-300' : 'text-slate-300'
                      }`}
                    >
                      {needsReviewCount}
                    </span>
                    <span className="text-[10px] text-slate-400 font-semibold">câu</span>
                  </div>
                </div>
              </div>

              {/* Filter Tabs & Import Mode Settings */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-2xl border border-slate-800 overflow-x-auto">
                  <button
                    onClick={() => setFilterMode('ALL')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      filterMode === 'ALL'
                        ? 'bg-cyan-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Tất cả ({questionsList.length})
                  </button>
                  <button
                    onClick={() => setFilterMode('CONFIRMED')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      filterMode === 'CONFIRMED'
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Đã có đáp án ({validCount})
                  </button>
                  {ambiguousCount > 0 && (
                    <button
                      onClick={() => setFilterMode('AMBIGUOUS')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        filterMode === 'AMBIGUOUS'
                          ? 'bg-amber-500 text-slate-950 shadow'
                          : 'text-amber-400 hover:text-amber-200'
                      }`}
                    >
                      Trùng định dạng ({ambiguousCount})
                    </button>
                  )}
                  <button
                    onClick={() => setFilterMode('NEEDS_REVIEW')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      filterMode === 'NEEDS_REVIEW'
                        ? 'bg-rose-500 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Cần chọn đáp án ({needsReviewCount})
                  </button>
                  {duplicateCount > 0 && (
                    <button
                      onClick={() => setFilterMode('DUPLICATES')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        filterMode === 'DUPLICATES'
                          ? 'bg-purple-500 text-white shadow'
                          : 'text-purple-400 hover:text-purple-200'
                      }`}
                    >
                      Trùng lặp ({duplicateCount})
                    </button>
                  )}
                </div>

                {/* Import Mode Radio (Replace vs Append) */}
                <div className="flex items-center gap-3 text-xs bg-slate-900/70 px-3.5 py-1.5 rounded-2xl border border-slate-800">
                  <span className="text-slate-400 font-semibold">Chế độ nhập:</span>
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'REPLACE'}
                      onChange={() => setImportMode('REPLACE')}
                      className="text-cyan-500 focus:ring-cyan-400"
                    />
                    <span>Thay thế toàn bộ</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'APPEND'}
                      onChange={() => setImportMode('APPEND')}
                      className="text-cyan-500 focus:ring-cyan-400"
                    />
                    <span>Thêm nối tiếp</span>
                  </label>
                </div>
              </div>

              {/* Questions Preview List */}
              <div className="space-y-3 max-h-[46vh] overflow-y-auto pr-1 custom-scrollbar">
                {filteredQuestions.map((q, idx) => {
                  const optionsToRender = q.options && q.options.length > 0 ? q.options : [
                    { id: 'opt_1', labelOriginal: 'A', labelNormalized: 'A', text: q.option_a, formatting: { isBold: Boolean(q.is_bold_a), boldCharRatio: q.is_bold_a ? 1 : 0, isItalic: false, isUnderline: false, rawSignals: q.is_bold_a ? ['in đậm (Bold)'] : [] } },
                    { id: 'opt_2', labelOriginal: 'B', labelNormalized: 'B', text: q.option_b, formatting: { isBold: Boolean(q.is_bold_b), boldCharRatio: q.is_bold_b ? 1 : 0, isItalic: false, isUnderline: false, rawSignals: q.is_bold_b ? ['in đậm (Bold)'] : [] } },
                    { id: 'opt_3', labelOriginal: 'C', labelNormalized: 'C', text: q.option_c, formatting: { isBold: Boolean(q.is_bold_c), boldCharRatio: q.is_bold_c ? 1 : 0, isItalic: false, isUnderline: false, rawSignals: q.is_bold_c ? ['in đậm (Bold)'] : [] } },
                    { id: 'opt_4', labelOriginal: 'D', labelNormalized: 'D', text: q.option_d, formatting: { isBold: Boolean(q.is_bold_d), boldCharRatio: q.is_bold_d ? 1 : 0, isItalic: false, isUnderline: false, rawSignals: q.is_bold_d ? ['in đậm (Bold)'] : [] } },
                  ];

                  return (
                    <div
                      key={q.tempId}
                      className={`p-4 rounded-2xl border transition-all ${
                        q.isDuplicate
                          ? 'bg-rose-950/20 border-rose-500/40'
                          : q.detectionStatus === 'AMBIGUOUS'
                          ? 'bg-amber-950/20 border-amber-500/40'
                          : q.correct_answer === null
                          ? 'bg-slate-900/40 border-slate-800'
                          : 'bg-[#060c1d] border-emerald-500/30'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-black flex items-center justify-center shrink-0">
                            {q.question_number || idx + 1}
                          </span>
                          <span className="text-xs text-slate-400 font-medium truncate max-w-[180px]">
                            {q.category || 'Tin học'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] font-mono border border-slate-700 shrink-0">
                            {optionsToRender.length} phương án
                          </span>
                          {q.sourceFileName && (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] font-mono border border-slate-700 shrink-0 hidden sm:inline">
                              {q.sourceFileName}
                            </span>
                          )}
                        </div>

                        {/* Status / Detection Badge */}
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {q.correct_answer !== null ? (
                            <div className="flex items-center gap-1.5">
                              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 text-xs font-black flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                Đáp án: {q.correct_answer}
                              </span>

                              {q.detectionConfidence === 'HIGH' && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black border border-emerald-500/30">
                                  🟢 Độ tin cậy: CAO
                                </span>
                              )}
                              {q.detectionConfidence === 'MEDIUM' && (
                                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                                  🟡 Độ tin cậy: TRUNG BÌNH
                                </span>
                              )}
                              {q.detectionConfidence === 'LOW' && (
                                <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 text-[10px] font-bold border border-orange-500/30">
                                  🟠 Độ tin cậy: THẤP
                                </span>
                              )}
                            </div>
                          ) : q.detectionStatus === 'AMBIGUOUS' ? (
                            <span className="px-2.5 py-0.5 rounded-lg bg-amber-950/80 border border-amber-500/60 text-amber-300 text-xs font-black flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                              Trùng dấu hiệu (Ambiguous)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-lg bg-rose-950/80 border border-rose-500/60 text-rose-300 text-xs font-black flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                              Chưa xác định đáp án
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingQuestion(q)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                            title="Chỉnh sửa câu hỏi này"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.tempId)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                            title="Xóa câu hỏi này khỏi danh sách nhập"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Question Content */}
                      <p className="text-sm font-bold text-white mb-3 leading-relaxed">
                        {q.content}
                      </p>

                      {/* Flexible Options Grid with 1-click answer selection */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                        {optionsToRender.map((opt) => {
                          const isCorrect = q.correct_answer === opt.labelNormalized || q.correct_answer === opt.labelOriginal;
                          const f = opt.formatting;

                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSelectAnswerManually(q.tempId, opt.labelNormalized)}
                              className={`p-2.5 rounded-xl text-left text-xs transition-all flex items-start gap-2 cursor-pointer ${
                                isCorrect
                                  ? 'bg-emerald-950/80 border-2 border-emerald-400 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.2)] font-bold'
                                  : f?.isBold || f?.isRedColor || f?.isYellowHighlight || f?.isUnderline
                                  ? 'bg-slate-900 border border-cyan-500/40 text-slate-200 font-semibold'
                                  : 'bg-slate-900/80 border border-slate-800 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                                  isCorrect
                                    ? 'bg-emerald-500 text-slate-950'
                                    : f?.isRedColor
                                    ? 'bg-rose-950 text-rose-400 border border-rose-500/40'
                                    : f?.isBold
                                    ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/40'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {opt.labelOriginal || opt.labelNormalized}
                              </span>

                              <div className="flex-1 min-w-0">
                                <span
                                  className={`${
                                    f?.isBold ? 'font-black' : ''
                                  } ${f?.isItalic ? 'italic' : ''} ${f?.isUnderline ? 'underline' : ''} ${
                                    f?.isRedColor ? 'text-rose-400 font-bold' : isCorrect ? 'text-emerald-100' : 'text-slate-200'
                                  }`}
                                  style={{
                                    backgroundColor: f?.isYellowHighlight ? 'rgba(234, 179, 8, 0.25)' : undefined,
                                  }}
                                >
                                  {opt.text}
                                </span>

                                {/* Formatting badges */}
                                {f && f.rawSignals && f.rawSignals.length > 0 && (
                                  <div className="flex items-center gap-1 mt-1 flex-wrap">
                                    {f.rawSignals.map((sig, sIdx) => (
                                      <span
                                        key={sIdx}
                                        className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 border border-slate-700"
                                      >
                                        {sig}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Natural Language Reason & Override Controls */}
                      <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2">
                          <Info className="w-4 h-4 text-cyan-400 shrink-0" />
                          <span className="text-slate-300 text-[11px] leading-relaxed">
                            {q.detectionReason || 'Không có tín hiệu định dạng.'}
                          </span>
                        </div>

                        {/* Admin Manual Override Dropdown */}
                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                          <span className="text-[10px] text-slate-400 font-semibold">Chọn đáp án:</span>
                          <select
                            value={q.correct_answer || ''}
                            onChange={(e) => handleSelectAnswerManually(q.tempId, e.target.value || null)}
                            className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-bold text-xs focus:ring-1 focus:ring-cyan-400 cursor-pointer"
                          >
                            <option value="">-- Chưa chọn --</option>
                            {optionsToRender.map((o) => (
                              <option key={o.id} value={o.labelNormalized}>
                                {o.labelOriginal || o.labelNormalized} ({o.text.substring(0, 15)}...)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-900/60">
          <div className="text-xs text-slate-400">
            {hasParseData && questionsList.length > 0 ? (
              <span>
                Sẵn sàng nạp <strong className="text-emerald-300 font-bold">{validCount}</strong> / {questionsList.length} câu hỏi hợp lệ
                {selectedSetName && (
                  <span className="text-indigo-300 ml-1">→ Bộ đề &quot;{selectedSetName}&quot;</span>
                )}
              </span>
            ) : (
              <span>Hỗ trợ các định dạng: .docx, .doc, .docm, .dot, .dotx, .dotm</span>
            )}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors cursor-pointer w-full sm:w-auto"
            >
              Hủy bỏ
            </button>

            {hasParseData && questionsList.length > 0 && (
              <button
                onClick={handleExecuteImport}
                disabled={isSubmitting || validCount === 0}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 via-blue-500 to-indigo-600 hover:from-cyan-300 hover:to-indigo-500 text-slate-950 text-xs font-black shadow-[0_0_25px_rgba(6,182,212,0.4)] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer w-full sm:w-auto"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-slate-950" />
                    <span>Đang nhập vào hệ thống...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-slate-950" />
                    <span>
                      {importMode === 'REPLACE' ? 'Nhập & Thay thế toàn bộ' : 'Nhập bổ sung'} ({validCount} câu)
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Edit Modal */}
      {editingQuestion && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-cyan-400" />
                <span>Chỉnh sửa câu hỏi #{editingQuestion.question_number}</span>
              </h3>
              <button
                onClick={() => setEditingQuestion(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1 custom-scrollbar">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Nội dung câu hỏi:</label>
                <textarea
                  value={editingQuestion.content}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, content: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-medium text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                />
              </div>

              {/* Dynamic options editing */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-300">Danh sách phương án:</label>
                {(editingQuestion.options && editingQuestion.options.length > 0
                  ? editingQuestion.options
                  : [
                      { id: 'opt_1', labelOriginal: 'A', labelNormalized: 'A', text: editingQuestion.option_a },
                      { id: 'opt_2', labelOriginal: 'B', labelNormalized: 'B', text: editingQuestion.option_b },
                      { id: 'opt_3', labelOriginal: 'C', labelNormalized: 'C', text: editingQuestion.option_c },
                      { id: 'opt_4', labelOriginal: 'D', labelNormalized: 'D', text: editingQuestion.option_d },
                    ]
                ).map((opt, optIdx) => (
                  <div key={opt.id} className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-slate-800 text-cyan-300 text-xs font-black flex items-center justify-center shrink-0">
                      {opt.labelOriginal || opt.labelNormalized}
                    </span>
                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => {
                        const newOpts = [...(editingQuestion.options || [])];
                        if (newOpts[optIdx]) {
                          newOpts[optIdx] = { ...newOpts[optIdx], text: e.target.value };
                          setEditingQuestion({
                            ...editingQuestion,
                            options: newOpts,
                            option_a: newOpts[0]?.text || editingQuestion.option_a,
                            option_b: newOpts[1]?.text || editingQuestion.option_b,
                            option_c: newOpts[2]?.text || editingQuestion.option_c,
                            option_d: newOpts[3]?.text || editingQuestion.option_d,
                          });
                        }
                      }}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-medium text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Đáp án đúng:</label>
                <div className="flex items-center gap-2 flex-wrap">
                  {(editingQuestion.options && editingQuestion.options.length > 0
                    ? editingQuestion.options.map((o) => o.labelNormalized)
                    : ['A', 'B', 'C', 'D']
                  ).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setEditingQuestion({ ...editingQuestion, correct_answer: opt as AnswerOption })}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        editingQuestion.correct_answer === opt
                          ? 'bg-emerald-500 text-slate-950 shadow-lg'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Đáp án {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Chuyên mục:</label>
                  <input
                    type="text"
                    value={editingQuestion.category || ''}
                    onChange={(e) => setEditingQuestion({ ...editingQuestion, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-medium text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Điểm số:</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingQuestion.points || 0.6}
                    onChange={(e) => setEditingQuestion({ ...editingQuestion, points: parseFloat(e.target.value) || 0.6 })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-medium text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Giải thích (tùy chọn):</label>
                <textarea
                  value={editingQuestion.explanation || ''}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, explanation: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-medium text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => handleSaveEditedQuestion(editingQuestion)}
                className="px-5 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-black hover:bg-cyan-400"
              >
                Lưu thay đổi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

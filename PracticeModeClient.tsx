import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import {
  QuestionSet,
  PracticeSession,
  PracticeQuestionItem,
  WeakQuestionStat,
  PracticeAnswer,
} from '../types';
import {
  BookOpen,
  Trophy,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Shuffle,
  RotateCcw,
  Target,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Check,
  Award,
  Sparkles,
  HelpCircle,
  FileText,
  Flame,
  BarChart3,
  Lightbulb,
  Layers,
  ArrowLeft,
  RefreshCw,
  Lock,
  Trash2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface PracticeModeClientProps {
  playerId: string;
  playerName: string;
  avatarColor?: string;
  onSwitchToCompetition: () => void;
}

export const PracticeModeClient: React.FC<PracticeModeClientProps> = ({
  playerId,
  playerName,
  avatarColor = '#10B981',
  onSwitchToCompetition,
}) => {
  // State: View Modes
  // 'SELECT_SET' | 'PRACTICING' | 'SUMMARY'
  const [viewState, setViewState] = useState<'SELECT_SET' | 'PRACTICING' | 'SUMMARY'>('SELECT_SET');

  // Available Sets & Global Practice Settings
  const [availableSets, setAvailableSets] = useState<QuestionSet[]>([]);
  const [weakQuestions, setWeakQuestions] = useState<WeakQuestionStat[]>([]);
  const [loadingSets, setLoadingSets] = useState(true);
  const [globalPracticeEnabled, setGlobalPracticeEnabled] = useState(true);
  const [selectedSet, setSelectedSet] = useState<QuestionSet | null>(null);

  // Active Practice Session State
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [questions, setQuestions] = useState<PracticeQuestionItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [localAnswers, setLocalAnswers] = useState<
    Record<
      string,
      {
        selectedOption: string;
        isCorrect: boolean;
        correctAnswer: string;
        correctAnswerText?: string;
        explanation?: string;
      }
    >
  >({});
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState(false);
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [isCompletingSession, setIsCompletingSession] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Practice Timer
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const autoNextTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Clear auto-next timer on question change or view change
  useEffect(() => {
    if (autoNextTimerRef.current) {
      clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
  }, [currentIndex, viewState]);

  // Clear all timers on unmount
  useEffect(() => {
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (autoNextTimerRef.current) {
        clearTimeout(autoNextTimerRef.current);
        autoNextTimerRef.current = null;
      }
    };
  }, []);

  // Load sets & weak questions on mount
  useEffect(() => {
    loadPracticeData();
  }, [playerId]);

  const loadPracticeData = async () => {
    try {
      setLoadingSets(true);
      setErrorMessage(null);

      // Check practice settings
      const settingsRes = await api.getPracticeSettings();
      if (settingsRes.success && settingsRes.settings) {
        setGlobalPracticeEnabled(settingsRes.settings.allow_practice_global ?? true);
      }

      // Fetch practice sets
      const setsRes = await api.getPracticeSets();
      if (setsRes.success) {
        setAvailableSets(setsRes.sets || []);
      }

      // Fetch weak questions
      try {
        const weakRes = await api.getWeakPracticeQuestions(playerId);
        if (weakRes.success) {
          setWeakQuestions(weakRes.weakQuestions || []);
        }
      } catch {
        // Non-fatal
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Không thể tải danh sách bộ đề ôn luyện');
    } finally {
      setLoadingSets(false);
    }
  };

  // Timer effect
  useEffect(() => {
    if (viewState === 'PRACTICING' && session) {
      const startTime = session.startedAt || Date.now();
      const hasTimeLimit = (session.timeLimitMinutes || 0) > 0;
      const totalLimitSec = (session.timeLimitMinutes || 0) * 60;

      timerIntervalRef.current = setInterval(() => {
        const now = Date.now();
        const elapsed = Math.floor((now - startTime) / 1000);
        setElapsedSeconds(elapsed);

        if (hasTimeLimit) {
          const left = Math.max(0, totalLimitSec - elapsed);
          setRemainingSeconds(left);
          if (left <= 0) {
            handleCompletePractice();
          }
        }
      }, 1000);

      return () => {
        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      };
    }
  }, [viewState, session]);

  // Start Practice with a chosen Set
  const handleStartPractice = async (set?: QuestionSet, isWeakOnly = false) => {
    try {
      setIsStartingSession(true);
      setErrorMessage(null);

      const res = await api.startPracticeSession({
        setId: set?.id,
        playerId,
        playerName,
        isWeakOnly,
      });

      if (res.success && res.session) {
        setSession(res.session);
        setQuestions(res.questions || []);
        setSelectedSet(set || null);
        setCurrentIndex(0);
        setLocalAnswers({});
        setElapsedSeconds(0);
        if ((res.session.timeLimitMinutes || 0) > 0) {
          setRemainingSeconds((res.session.timeLimitMinutes || 0) * 60);
        } else {
          setRemainingSeconds(null);
        }
        setViewState('PRACTICING');
      } else {
        setErrorMessage(res.message || 'Không thể bắt đầu phiên ôn luyện');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi bắt đầu ôn luyện');
    } finally {
      setIsStartingSession(false);
    }
  };

  // Submit an answer for the current question
  const handleSelectOption = async (optionId: string) => {
    if (!session || isSubmittingAnswer || Boolean(autoNextTimerRef.current)) return;
    const currentQ = questions[currentIndex];
    if (!currentQ) return;

    const currentQId = currentQ.id || (currentQ as any).questionId;
    if (!currentQId) return;

    // Already answered in this practice round
    if (localAnswers[currentQId]) return;

    try {
      setIsSubmittingAnswer(true);

      const res = await api.submitPracticeAnswer({
        sessionId: session.id,
        questionId: currentQId,
        selectedOption: optionId,
      });

      if (res.success) {
        setLocalAnswers((prev) => ({
          ...prev,
          [currentQId]: {
            selectedOption: optionId,
            isCorrect: res.isCorrect,
            correctAnswer: res.correctAnswer,
            correctAnswerText: res.correctAnswerText,
            explanation: res.explanation,
          },
        }));

        if (res.updatedSession) {
          setSession(res.updatedSession);
        }

        // Set single 1-second timer to auto-transition to next question
        if (autoNextTimerRef.current) {
          clearTimeout(autoNextTimerRef.current);
        }

        autoNextTimerRef.current = setTimeout(() => {
          autoNextTimerRef.current = null;
          setCurrentIndex((prevIdx) => {
            if (prevIdx < questions.length - 1) {
              return prevIdx + 1;
            } else {
              // Reached final question: complete session
              handleCompletePractice();
              return prevIdx;
            }
          });
        }, 1000);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi gửi đáp án ôn luyện');
    } finally {
      setIsSubmittingAnswer(false);
    }
  };

  // Delete a Question Set
  const handleDeleteSet = async (e: React.MouseEvent, set: QuestionSet) => {
    e.stopPropagation();
    if (
      !window.confirm(
        `⚠️ XÁC NHẬN XÓA BỘ ĐỀ!\n\nBạn có chắc chắn muốn xóa vĩnh viễn bộ đề "${set.name}" (${set.code}) cùng toàn bộ câu hỏi bên trong không?`
      )
    ) {
      return;
    }
    try {
      const res = await api.deleteQuestionSet(set.id);
      if (res.success) {
        setAvailableSets((prev) => prev.filter((s) => s.id !== set.id));
      }
    } catch (err: any) {
      alert(err.message || 'Lỗi khi xóa bộ đề');
    }
  };

  // Complete session & view summary
  const handleCompletePractice = async () => {
    if (!session) return;
    try {
      setIsCompletingSession(true);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);

      const res = await api.completePracticeSession(session.id, elapsedSeconds);
      if (res.success && res.session) {
        setSession(res.session);
        setViewState('SUMMARY');
        // Refresh weak questions list in background
        api.getWeakPracticeQuestions(playerId).then((w) => {
          if (w.success) setWeakQuestions(w.weakQuestions || []);
        });
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi kết thúc ôn luyện');
    } finally {
      setIsCompletingSession(false);
    }
  };

  // Format seconds to mm:ss
  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Current Question
  const currentQ = questions[currentIndex];
  const currentQId = currentQ ? (currentQ.id || (currentQ as any).questionId) : '';
  const currentAnswerInfo = currentQId ? localAnswers[currentQId] : undefined;
  const answeredCount = Object.keys(localAnswers).length;
  const totalCount = questions.length;
  const correctCount = Object.values(localAnswers).filter((a: any) => Boolean(a?.isCorrect)).length;

  // =========================================================================
  // VIEW 1: SET SELECTION SCREEN (LỰA CHỌN BỘ ĐỀ ÔN LUYỆN)
  // =========================================================================
  if (viewState === 'SELECT_SET') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col p-4 sm:p-6 lg:p-8 bg-radial-stage relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

        {/* Atmospheric ambient glow */}
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Top bar */}
        <div className="max-w-5xl mx-auto w-full flex items-center justify-between pb-4 border-b border-slate-800 relative z-10">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-lg"
              style={{ backgroundColor: avatarColor }}
            >
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                  CHẾ ĐỘ ÔN LUYỆN
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold">
                  Tự do • Không tính điểm thi
                </span>
              </div>
              <h2 className="font-bold text-white text-base truncate">{playerName}</h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              id="btn-switch-to-competition"
              onClick={onSwitchToCompetition}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold text-xs shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all flex items-center gap-2 active:scale-95"
            >
              <Trophy className="w-4 h-4" />
              <span>Chuyển sang THI ĐẤU</span>
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="max-w-5xl mx-auto w-full my-6 flex-1 flex flex-col relative z-10">
          {/* Header Banner */}
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider mb-2 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
              <Sparkles className="w-3.5 h-3.5" />
              LUYỆN TẬP KIẾN THỨC THEO BỘ ĐỀ
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-emerald-100 to-teal-300">
              Chọn Bộ Đề Để Ôn Luyện
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm mt-1 max-w-xl mx-auto">
              Bạn có thể tự do luyện tập các câu hỏi, xem đáp án giải thích ngay sau khi chọn và ôn lại
              các câu hỏi từng làm sai.
            </p>
          </div>

          {errorMessage && (
            <div className="mb-4 p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/40 text-rose-300 flex items-center gap-3 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {!globalPracticeEnabled ? (
            <div className="p-8 text-center bg-slate-900/80 border border-slate-800 rounded-3xl backdrop-blur-xl">
              <Lock className="w-12 h-12 text-amber-400 mx-auto mb-3" />
              <h3 className="text-base font-bold text-white">Chế độ Ôn Luyện đang tạm khóa</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Quản trị viên đã tạm khóa chế độ ôn luyện để chuẩn bị cho kỳ thi chính thức. Vui lòng quay
                lại sau hoặc chuyển sang phòng thi đấu.
              </p>
              <button
                onClick={onSwitchToCompetition}
                className="mt-4 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg transition-colors"
              >
                Vào Phòng Thi Đấu Chính Thức
              </button>
            </div>
          ) : loadingSets ? (
            <div className="p-12 text-center bg-slate-900/80 border border-slate-800 rounded-3xl backdrop-blur-xl flex flex-col items-center justify-center">
              <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mb-3" />
              <p className="text-sm font-semibold text-slate-300">Đang tải danh sách bộ đề ôn luyện...</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Weak Questions Card (Ôn câu sai) */}
              {weakQuestions.length > 0 && (
                <div className="p-5 rounded-3xl bg-gradient-to-r from-rose-950/60 via-slate-900/90 to-amber-950/60 border border-rose-500/30 backdrop-blur-xl shadow-[0_0_30px_rgba(244,63,94,0.15)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                      <Target className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">
                          ĐIỂM YẾU CẦN KHẮC PHỤC
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-rose-900/60 text-rose-200 font-bold">
                          {weakQuestions.length} câu hay sai
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white">Chế độ Ôn Luyện Lại Các Câu Sai</h3>
                      <p className="text-xs text-slate-400">
                        Hệ thống đã tự động lọc các câu hỏi bạn từng trả lời sai để bạn luyện tập lại.
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => handleStartPractice(undefined, true)}
                    disabled={isStartingSession}
                    className="px-5 py-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-[0_0_20px_rgba(244,63,94,0.3)] transition-all flex items-center gap-2 shrink-0 active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Luyện lại câu sai ngay</span>
                  </button>
                </div>
              )}

              {/* Grid of Practice Sets */}
              {availableSets.length === 0 ? (
                <div className="p-10 text-center bg-slate-900/80 border border-slate-800 rounded-3xl backdrop-blur-xl">
                  <BookOpen className="w-12 h-12 text-slate-500 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-white">Chưa có bộ đề ôn luyện nào mở</h3>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    Admin chưa cấu hình bộ đề nào cho phép ôn luyện. Vui lòng liên hệ Quản trị viên để
                    mở quyền ôn luyện.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {availableSets.map((set) => (
                    <motion.div
                      key={set.id}
                      whileHover={{ scale: 1.01 }}
                      className="bg-slate-900/85 border border-emerald-500/20 hover:border-emerald-500/50 rounded-3xl p-5 shadow-[0_0_30px_-10px_rgba(16,185,129,0.15)] flex flex-col justify-between transition-all backdrop-blur-xl group relative"
                    >
                      <div>
                        {/* Category, Badges & Delete Button */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className="px-2.5 py-1 bg-emerald-950/80 border border-emerald-500/30 text-emerald-300 rounded-lg text-xs font-semibold">
                            {set.category || 'Tổng hợp'}
                          </span>
                          
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => handleDeleteSet(e, set)}
                              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-950/80 border border-slate-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                              title="Xóa bộ đề này"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[11px] font-mono text-slate-400 font-bold">
                              [{set.code}]
                            </span>
                          </div>
                        </div>

                        {/* Set Title */}
                        <h3 className="text-base font-bold text-white group-hover:text-emerald-300 transition-colors line-clamp-1">
                          {set.name}
                        </h3>

                        {set.description && (
                          <p className="text-xs text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                            {set.description}
                          </p>
                        )}

                        {/* Features bar */}
                        <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-800/80 text-xs">
                          <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800 flex items-center gap-2">
                            <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                            <div>
                              <div className="text-[10px] text-slate-400 font-medium">Số câu</div>
                              <div className="font-bold text-slate-200">
                                {set.practice_question_count || set.total_questions || 50} câu
                              </div>
                            </div>
                          </div>

                          <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800 flex items-center gap-2">
                            <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div>
                              <div className="text-[10px] text-slate-400 font-medium">Hạn giờ</div>
                              <div className="font-bold text-slate-200">
                                {set.practice_time_limit_minutes
                                  ? `${set.practice_time_limit_minutes} phút`
                                  : 'Tự do'}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Shuffle tags */}
                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {set.shuffle_questions && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-purple-950/60 text-purple-300 border border-purple-500/30">
                              🔀 Đảo câu hỏi
                            </span>
                          )}
                          {set.shuffle_options && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-blue-950/60 text-blue-300 border border-blue-500/30">
                              🔀 Đảo phương án
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Start Practice Button */}
                      <button
                        onClick={() => handleStartPractice(set, false)}
                        disabled={isStartingSession}
                        className="mt-5 w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-bold text-xs shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        <BookOpen className="w-4 h-4" />
                        <span>Bắt đầu ôn bộ đề này</span>
                        <ChevronRight className="w-4 h-4 ml-auto" />
                      </button>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center text-xs text-slate-500 py-2 relative z-10">
          Chế độ Ôn Luyện hoàn toàn độc lập với hệ thống Thi Đấu • Không ảnh hưởng bảng xếp hạng
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE PRACTICE INTERACTION SCREEN (GIAO DIỆN LÀM BÀI ÔN LUYỆN)
  // =========================================================================
  if (viewState === 'PRACTICING' && currentQ) {
    const isAnswered = Boolean(currentAnswerInfo);
    const wrongCount = Math.max(0, answeredCount - correctCount);

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-3 sm:p-5 lg:p-6 bg-arena relative overflow-hidden font-sans select-none">
        {/* Background Atmosphere Lights */}
        <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-1/3 right-1/4 w-[500px] h-[500px] bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 w-[450px] h-[450px] bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

        {/* Top HUD Game Show Bar */}
        <header className="max-w-5xl mx-auto w-full bg-slate-900/90 border border-slate-700/80 rounded-2xl px-4 py-3 shadow-[0_0_35px_rgba(0,0,0,0.6)] backdrop-blur-2xl relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (window.confirm('Bạn có chắc chắn muốn rời khỏi bài ôn luyện này không?')) {
                  if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                  setViewState('SELECT_SET');
                }
              }}
              className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-all shadow-md active:scale-95 cursor-pointer"
              title="Quay lại danh sách bộ đề"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-black text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  {selectedSet ? selectedSet.name : 'ÔN LUYỆN CÂU SAI'}
                </span>
                <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-cyan-950/90 text-cyan-300 border border-cyan-500/40 shadow-[0_0_10px_rgba(6,182,212,0.2)]">
                  CÂU {currentIndex + 1} / {totalCount}
                </span>
              </div>
              <p className="text-xs text-slate-400 font-medium">Thí sinh: <span className="text-slate-200 font-bold">{playerName}</span></p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live Stats Badges */}
            <div className="flex items-center gap-2 text-xs">
              <div className="px-3 py-1.5 rounded-xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 font-extrabold flex items-center gap-1.5 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>{correctCount} ĐÚNG</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-rose-950/80 border border-rose-500/50 text-rose-300 font-extrabold flex items-center gap-1.5 shadow-[0_0_15px_rgba(244,63,94,0.2)]">
                <XCircle className="w-3.5 h-3.5 text-rose-400" />
                <span>{wrongCount} SAI</span>
              </div>
            </div>

            {/* Cyber Game Show Timer */}
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-cyan-950/60 border border-cyan-500/40 font-mono text-xs font-black text-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.25)]">
              <Clock className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
              <span>
                {remainingSeconds !== null ? formatTime(remainingSeconds) : formatTime(elapsedSeconds)}
              </span>
            </div>

            {/* Complete Button */}
            <button
              onClick={handleCompletePractice}
              disabled={isCompletingSession}
              className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-extrabold text-xs shadow-[0_0_20px_rgba(16,185,129,0.35)] transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>KẾT THÚC</span>
            </button>
          </div>
        </header>

        {/* Question Content Container */}
        <main className="max-w-5xl mx-auto w-full my-4 flex-1 flex flex-col justify-center relative z-10">
          <div className="bg-slate-900/90 border border-slate-700/80 rounded-3xl p-5 sm:p-8 shadow-[0_0_60px_-15px_rgba(0,0,0,0.8)] backdrop-blur-2xl relative">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />

            {/* Question Header & Category */}
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <span className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-black text-xs uppercase tracking-wider shadow-[0_0_15px_rgba(6,182,212,0.4)]">
                  CÂU HỎI {currentIndex + 1}
                </span>
                {currentQ.category && (
                  <span className="text-xs text-slate-300 font-bold px-3 py-1 rounded-lg bg-slate-800/80 border border-slate-700">
                    {currentQ.category}
                  </span>
                )}
              </div>

              {isAnswered && (
                <div
                  className={`flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-black border transition-all ${
                    currentAnswerInfo.isCorrect
                      ? 'bg-emerald-950/90 border-emerald-400 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.4)]'
                      : 'bg-rose-950/90 border-rose-400 text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.4)]'
                  }`}
                >
                  {currentAnswerInfo.isCorrect ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 stroke-[3]" />
                      <span>CHÍNH XÁC!</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4 text-rose-400 stroke-[3]" />
                      <span>SAI!</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Question Prompt & Image */}
            <div className="mb-6">
              <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white leading-snug drop-shadow-md">
                <span className="text-cyan-400 mr-2 font-black">Câu {currentIndex + 1}:</span>
                {currentQ.content || (currentQ as any).questionText}
              </h2>

              {currentQ.image_url && (
                <div className="mt-4 rounded-2xl overflow-hidden max-h-72 border border-slate-700/80 bg-slate-950/90 shadow-inner flex items-center justify-center p-2">
                  <img
                    src={currentQ.image_url}
                    alt="Minh họa câu hỏi"
                    className="w-full h-full max-h-64 object-contain rounded-xl"
                  />
                </div>
              )}
            </div>

            {/* 4 Options Area with Distinct 4 Colors: A=Blue/Cyan, B=Purple, C=Orange/Amber, D=Pink/Rose */}
            <div className="space-y-3.5 mb-6">
              {currentQ.options.map((opt, optIndex) => {
                const optIdentifier = opt.labelNormalized || opt.id || ['A', 'B', 'C', 'D'][optIndex] || 'A';
                const displayLetter = (opt.labelNormalized || opt.labelOriginal || ['A', 'B', 'C', 'D'][optIndex] || 'A').toUpperCase();

                const isSelected =
                  currentAnswerInfo?.selectedOption === optIdentifier ||
                  currentAnswerInfo?.selectedOption === opt.id ||
                  currentAnswerInfo?.selectedOption === opt.labelNormalized;

                const isThisCorrect =
                  currentAnswerInfo &&
                  (currentAnswerInfo.correctAnswer === optIdentifier ||
                    currentAnswerInfo.correctAnswer === opt.id ||
                    currentAnswerInfo.correctAnswer === opt.labelNormalized);

                const isThisWrong = isSelected && !currentAnswerInfo.isCorrect;

                // Color Themes based on display letter A, B, C, D
                let idleContainerClass = '';
                let idleBadgeClass = '';

                if (displayLetter === 'A') {
                  // A = XANH DƯƠNG / CYAN
                  idleContainerClass =
                    'bg-slate-900/85 border-cyan-500/40 hover:border-cyan-400 hover:bg-cyan-950/30 hover:shadow-[0_0_30px_rgba(6,182,212,0.35)] hover:-translate-y-1 text-white';
                  idleBadgeClass =
                    'bg-gradient-to-br from-cyan-400 via-cyan-500 to-blue-600 text-slate-950 border-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.5)]';
                } else if (displayLetter === 'B') {
                  // B = TÍM / PURPLE
                  idleContainerClass =
                    'bg-slate-900/85 border-purple-500/40 hover:border-purple-400 hover:bg-purple-950/30 hover:shadow-[0_0_30px_rgba(168,85,247,0.35)] hover:-translate-y-1 text-white';
                  idleBadgeClass =
                    'bg-gradient-to-br from-purple-400 via-purple-500 to-violet-600 text-white border-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.5)]';
                } else if (displayLetter === 'C') {
                  // C = CAM / VÀNG / AMBER
                  idleContainerClass =
                    'bg-slate-900/85 border-amber-500/40 hover:border-amber-400 hover:bg-amber-950/30 hover:shadow-[0_0_30px_rgba(245,158,11,0.35)] hover:-translate-y-1 text-white';
                  idleBadgeClass =
                    'bg-gradient-to-br from-amber-400 via-amber-500 to-orange-600 text-slate-950 border-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.5)]';
                } else {
                  // D = HỒNG / ĐỎ HỒNG / ROSE
                  idleContainerClass =
                    'bg-slate-900/85 border-rose-500/40 hover:border-rose-400 hover:bg-rose-950/30 hover:shadow-[0_0_30px_rgba(244,63,94,0.35)] hover:-translate-y-1 text-white';
                  idleBadgeClass =
                    'bg-gradient-to-br from-rose-400 via-rose-500 to-pink-600 text-white border-rose-300 shadow-[0_0_15px_rgba(244,63,94,0.5)]';
                }

                let buttonStyles = idleContainerClass;
                let badgeStyles = idleBadgeClass;

                if (isAnswered) {
                  if (isThisCorrect) {
                    // CORRECT (XANH LÁ)
                    buttonStyles =
                      'bg-emerald-950/95 border-emerald-400 text-white shadow-[0_0_35px_rgba(16,185,129,0.55)] ring-2 ring-emerald-400 scale-[1.01]';
                    badgeStyles =
                      'bg-gradient-to-br from-emerald-300 via-emerald-400 to-teal-500 text-slate-950 border-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.8)]';
                  } else if (isThisWrong) {
                    // WRONG (ĐỎ)
                    buttonStyles =
                      'bg-rose-950/95 border-rose-500 text-white shadow-[0_0_35px_rgba(244,63,94,0.55)] ring-2 ring-rose-400';
                    badgeStyles =
                      'bg-gradient-to-br from-rose-400 via-rose-500 to-red-600 text-white border-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.8)]';
                  } else {
                    buttonStyles = 'bg-slate-950/40 border-slate-800/60 text-slate-500 opacity-40';
                    badgeStyles = 'bg-slate-800/80 text-slate-500 border-slate-700';
                  }
                }

                return (
                  <button
                    key={opt.id || optIndex}
                    type="button"
                    disabled={isAnswered || isSubmittingAnswer || Boolean(autoNextTimerRef.current)}
                    onClick={() => handleSelectOption(optIdentifier)}
                    className={`w-full min-h-[72px] sm:min-h-[80px] p-4 sm:p-5 rounded-2xl border text-left font-semibold text-base sm:text-lg flex items-center gap-4 transition-all duration-200 active:scale-[0.99] ${
                      isAnswered || isSubmittingAnswer || Boolean(autoNextTimerRef.current)
                        ? 'cursor-not-allowed'
                        : 'cursor-pointer'
                    } ${buttonStyles}`}
                  >
                    {/* Badge A, B, C, D */}
                    <span
                      className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-base border flex-shrink-0 transition-all ${badgeStyles}`}
                    >
                      {isAnswered && isThisCorrect ? (
                        <Check className="w-6 h-6 stroke-[3]" />
                      ) : isAnswered && isThisWrong ? (
                        <XCircle className="w-6 h-6 stroke-[2.5]" />
                      ) : (
                        displayLetter
                      )}
                    </span>

                    {/* Option Text Content */}
                    <span className="flex-1 text-base sm:text-lg leading-relaxed font-bold">
                      {opt.text}
                    </span>

                    {/* State Tag */}
                    {isAnswered && isThisCorrect && (
                      <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs uppercase shadow-[0_0_15px_rgba(16,185,129,0.6)] animate-pulse shrink-0">
                        <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                        <span>CHÍNH XÁC!</span>
                      </div>
                    )}
                    {isAnswered && isThisWrong && (
                      <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-500 text-white font-black text-xs uppercase shadow-[0_0_15px_rgba(244,63,94,0.6)] shrink-0">
                        <XCircle className="w-4 h-4 stroke-[3]" />
                        <span>SAI!</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bottom Navigation */}
            <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-800">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed shadow-md cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Câu trước</span>
              </button>

              <div className="text-xs font-black text-slate-400 uppercase tracking-wider">
                Câu <span className="text-cyan-400 text-sm font-extrabold">{currentIndex + 1}</span> / {totalCount}
              </div>

              <button
                type="button"
                disabled={currentIndex === totalCount - 1}
                onClick={() => setCurrentIndex((prev) => Math.min(totalCount - 1, prev + 1))}
                className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black text-xs shadow-md transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Câu tiếp theo</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Question Grid Pills Bento Drawer */}
          <div className="mt-4 bg-slate-900/80 border border-slate-700/80 rounded-2xl p-3.5 backdrop-blur-2xl shadow-lg">
            <div className="text-[11px] font-black text-slate-400 uppercase tracking-wider mb-2 flex items-center justify-between">
              <span>TIẾN TRÌNH CÂU HỎI</span>
              <span className="text-cyan-400 font-bold">{answeredCount}/{totalCount} đã làm</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5 max-h-28 overflow-y-auto custom-scrollbar">
              {questions.map((q, idx) => {
                const qId = q.id || (q as any).questionId;
                const ans = localAnswers[qId];
                let pillColor = 'bg-slate-800/90 text-slate-300 border-slate-700 hover:border-slate-500';

                if (ans) {
                  pillColor = ans.isCorrect
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
                    : 'bg-rose-950 border-rose-500 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.3)]';
                }

                if (idx === currentIndex) {
                  pillColor = 'bg-cyan-400 text-slate-950 border-cyan-300 font-black shadow-[0_0_15px_rgba(6,182,212,0.6)] scale-110 ring-2 ring-cyan-200';
                }

                return (
                  <button
                    key={qId || idx}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`w-7 h-7 rounded-lg border text-xs font-bold flex items-center justify-center transition-all cursor-pointer ${pillColor}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: PRACTICE SESSION SUMMARY (KẾT QUẢ ÔN TẬP & DANH SÁCH CÂU SAI)
  // =========================================================================
  const accuracyRate =
    totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8 bg-radial-stage relative overflow-hidden">
      <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-2xl w-full bg-slate-900/90 border border-emerald-500/30 rounded-3xl p-6 sm:p-8 text-center shadow-[0_0_60px_-10px_rgba(16,185,129,0.3)] backdrop-blur-2xl relative z-10"
      >
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent" />

        {/* Header Icon */}
        <div className="w-16 h-16 rounded-3xl bg-emerald-950/80 border border-emerald-500/60 text-emerald-400 flex items-center justify-center mx-auto mb-4 shadow-[0_0_30px_rgba(16,185,129,0.3)]">
          <CheckCircle2 className="w-8 h-8" />
        </div>

        <span className="inline-block px-3.5 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-xs font-black uppercase tracking-wider mb-2">
          HOÀN THÀNH PHIÊN ÔN LUYỆN
        </span>

        <h2 className="text-2xl sm:text-3xl font-black text-white mb-1">KẾT QUẢ ÔN TẬP CỦA BẠN</h2>
        <p className="text-slate-400 text-xs font-medium mb-6">
          {selectedSet ? selectedSet.name : 'Luyện tập'} • Thí sinh: {playerName}
        </p>

        {/* Stats Grid */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-emerald-500/40 text-left">
            <span className="text-[10px] text-slate-400 uppercase font-bold">Số câu đúng</span>
            <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1">
              {correctCount}{' '}
              <span className="text-xs font-semibold text-slate-400">/ {totalCount}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-cyan-500/40 text-left">
            <span className="text-[10px] text-slate-400 uppercase font-bold">Tỷ lệ chính xác</span>
            <div className="text-xl sm:text-2xl font-black text-cyan-300 mt-1">
              {accuracyRate}%
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 text-left">
            <span className="text-[10px] text-slate-400 uppercase font-bold">Thời gian</span>
            <div className="text-xl sm:text-2xl font-bold text-white mt-1">
              {formatTime(elapsedSeconds)}
            </div>
          </div>
        </div>

        {/* Practice Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {totalCount - correctCount > 0 && (
            <button
              onClick={() => handleStartPractice(undefined, true)}
              className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-md transition-colors flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Luyện lại các câu sai ngay</span>
            </button>
          )}

          {selectedSet && (
            <button
              onClick={() => handleStartPractice(selectedSet, false)}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition-colors flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Ôn lại bộ đề này</span>
            </button>
          )}

          <button
            onClick={() => setViewState('SELECT_SET')}
            className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-colors flex items-center justify-center gap-2"
          >
            <BookOpen className="w-4 h-4" />
            <span>Chọn bộ đề ôn khác</span>
          </button>

          <button
            onClick={onSwitchToCompetition}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold text-xs shadow-md transition-colors flex items-center justify-center gap-2"
          >
            <Trophy className="w-4 h-4" />
            <span>Vào THI ĐẤU chính thức</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};

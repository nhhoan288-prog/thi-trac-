import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { socket } from '../services/socket';
import { Team, SanitizedQuizSession, SessionQuestionItem, ConnectionStatus } from '../types';
import { useAntiCheat } from '../hooks/useAntiCheat';
import { AntiCheatModal } from '../components/AntiCheatModal';
import { AntiCheatHUD } from '../components/AntiCheatHUD';
import { connectionManager } from '../services/connectionManager';
import { PracticeModeClient } from '../components/PracticeModeClient';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  Send,
  Wifi,
  WifiOff,
  User,
  Award,
  ShieldAlert,
  Flame,
  Check,
  RefreshCw,
  Edit3,
  Palette,
  X,
  Sparkles,
  UserPlus,
  Building2,
  Users,
  Globe,
  Server,
  CloudUpload,
  BookOpen,
  Trophy,
} from 'lucide-react';

const AVATAR_COLORS = [
  '#3B82F6', // Blue
  '#06B6D4', // Cyan
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EF4444', // Red
  '#EC4899', // Pink
  '#8B5CF6', // Purple
  '#6366F1', // Indigo
  '#14B8A6', // Teal
  '#F97316', // Orange
];

export const TeamClient: React.FC = () => {
  // Authentication & Selection State
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [currentTeam, setCurrentTeam] = useState<Team | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [clientMode, setClientMode] = useState<'COMPETITION' | 'PRACTICE'>('COMPETITION');

  // Team Renaming State
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renamingTeam, setRenamingTeam] = useState<Team | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [selectedColor, setSelectedColor] = useState('#3B82F6');
  const [isSavingName, setIsSavingName] = useState(false);
  const [renameSuccessMsg, setRenameSuccessMsg] = useState<string | null>(null);

  // Team Registration State
  const [registerName, setRegisterName] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);

  // Exam Session State
  const [session, setSession] = useState<SanitizedQuizSession | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [isStartingExam, setIsStartingExam] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSubmitConfirmModal, setShowSubmitConfirmModal] = useState(false);
  const [examResult, setExamResult] = useState<{
    correctAnswersCount: number;
    totalQuestions: number;
    score: number;
    durationSec: number;
    submitTimeMs: number;
    status: string;
  } | null>(null);

  // Timer & Clock
  const [remainingSeconds, setRemainingSeconds] = useState<number>(1800); // 30 mins
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const isAutoSubmitting = useRef(false);

  // Hybrid Connection & Offline Queue
  const [connStatus, setConnStatus] = useState<ConnectionStatus>(connectionManager.getStatus());
  const [queuedCount, setQueuedCount] = useState<number>(connectionManager.getQueuedCount());

  // Load saved team ID from storage
  useEffect(() => {
    const savedTeamId = localStorage.getItem('lan_quiz_team_id') || sessionStorage.getItem('lan_quiz_team_id');
    if (savedTeamId) {
      setSelectedTeamId(savedTeamId);
    }
    loadInitialData(savedTeamId || undefined);

    const unsub = connectionManager.subscribe((s) => {
      setConnStatus(s);
      setQueuedCount(connectionManager.getQueuedCount());
    });

    return () => unsub();
  }, []);

  // WebSocket Connection
  useEffect(() => {
    socket.connect();

    const handleConn = (status: { connected: boolean }) => {
      setIsConnected(status.connected);
      if (status.connected && currentTeam) {
        socket.join('TEAM', currentTeam.team_id);
      }
    };

    const handleKicked = (payload: { message?: string }) => {
      setErrorMessage(payload?.message || 'Thiết bị của bạn đã bị ngắt kết nối bởi Quản trị viên.');
      setSession(null);
    };

    const handleTeamUpdated = (payload: { team?: Team; teamId?: string; newName?: string }) => {
      if (payload?.team) {
        setTeams((prev) =>
          prev.map((t) => (t.team_id === payload.team!.team_id ? payload.team! : t))
        );
        setCurrentTeam((prev) => (prev && prev.team_id === payload.team!.team_id ? payload.team! : prev));
      } else if (payload?.teamId && payload?.newName) {
        setTeams((prev) =>
          prev.map((t) =>
            t.team_id === payload.teamId ? { ...t, display_name: payload.newName!, team_name: payload.newName! } : t
          )
        );
        setCurrentTeam((prev) =>
          prev && prev.team_id === payload.teamId
            ? { ...prev, display_name: payload.newName!, team_name: payload.newName! }
            : prev
        );
      }
    };

    socket.on('connection_status', handleConn);
    socket.on('KICKED', handleKicked);
    socket.on('TEAM_UPDATED', handleTeamUpdated);
    socket.on('TEAM_NAME_UPDATED', handleTeamUpdated);

    return () => {
      socket.off('connection_status', handleConn);
      socket.off('KICKED', handleKicked);
      socket.off('TEAM_UPDATED', handleTeamUpdated);
      socket.off('TEAM_NAME_UPDATED', handleTeamUpdated);
    };
  }, [currentTeam]);

  // Sync remaining seconds countdown
  useEffect(() => {
    if (session && session.status === 'IN_PROGRESS') {
      const calculateRemaining = () => {
        const elapsed = (Date.now() - session.startTimeMs) / 1000;
        const totalDurationSec = (session.durationLimitMs || 1800000) / 1000;
        const left = Math.max(0, Math.floor(totalDurationSec - elapsed));
        setRemainingSeconds(left);

        if (left <= 0 && !isAutoSubmitting.current) {
          isAutoSubmitting.current = true;
          handleAutoTimeoutSubmit();
        }
      };

      calculateRemaining();
      timerRef.current = setInterval(calculateRemaining, 1000);

      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }
  }, [session]);

  const loadInitialData = async (teamIdToLoad?: string) => {
    try {
      setLoading(true);
      const teamsRes = await api.getTeams();
      setTeams(teamsRes.teams);

      const targetId = teamIdToLoad || selectedTeamId;
      if (targetId) {
        const matched = teamsRes.teams.find((t) => t.team_id.toLowerCase() === targetId.toLowerCase());
        if (matched) {
          setCurrentTeam(matched);
          socket.join('TEAM', matched.team_id);
          await loadCandidateSession(matched.team_id);
        }
      }
    } catch (err: any) {
      setErrorMessage('Không thể kết nối đến máy chủ trung tâm.');
    } finally {
      setLoading(false);
    }
  };

  const loadCandidateSession = async (teamId: string) => {
    try {
      const res = await api.getExamSession(teamId);
      if (res.session) {
        setSession(res.session);

        // Populate local answers map
        const answersMap: Record<string, string> = {};
        Object.entries(res.session.answers || {}).forEach(([qId, ans]) => {
          answersMap[qId] = ans.selectedOptionId;
        });
        setSelectedAnswers(answersMap);

        if (res.session.status === 'SUBMITTED' || res.session.status === 'TIMEOUT') {
          setExamResult({
            correctAnswersCount: res.session.correctAnswersCount || 0,
            totalQuestions: res.session.totalQuestions || 50,
            score: res.session.score || 0,
            durationSec: res.session.durationSec || 0,
            submitTimeMs: res.session.submitTimeMs || Date.now(),
            status: res.session.status,
          });
        }
      } else {
        setSession(null);
        setExamResult(null);
      }
    } catch (err) {
      console.error('Error loading candidate session:', err);
    }
  };

  const handleSelectTeam = async (team: Team) => {
    setSelectedTeamId(team.team_id);
    setCurrentTeam(team);
    localStorage.setItem('lan_quiz_team_id', team.team_id);
    sessionStorage.setItem('lan_quiz_team_id', team.team_id);
    socket.join('TEAM', team.team_id);
    setErrorMessage(null);
    await loadCandidateSession(team.team_id);
  };

  const handleOpenRename = (teamToRename: Team, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setRenamingTeam(teamToRename);
    setRenameInput(teamToRename.display_name || teamToRename.team_name);
    setSelectedColor(teamToRename.avatar_color || '#3B82F6');
    setShowRenameModal(true);
    setErrorMessage(null);
  };

  const handleSaveRename = async () => {
    if (!renamingTeam) return;
    const trimmed = renameInput.trim();
    if (!trimmed) {
      setErrorMessage('Tên đội không được để trống.');
      return;
    }
    if (trimmed.length < 2) {
      setErrorMessage('Tên đội phải có ít nhất 2 ký tự.');
      return;
    }
    if (trimmed.length > 30) {
      setErrorMessage('Tên đội không được vượt quá 30 ký tự.');
      return;
    }

    // Pre-check duplicate team name
    const isDuplicate = teams.some(
      (t) =>
        t.team_id.toLowerCase() !== renamingTeam.team_id.toLowerCase() &&
        (t.display_name.trim().toLowerCase() === trimmed.toLowerCase() ||
         t.team_name.trim().toLowerCase() === trimmed.toLowerCase())
    );
    if (isDuplicate) {
      setErrorMessage('Tên đội đã được sử dụng');
      return;
    }

    try {
      setIsSavingName(true);
      setErrorMessage(null);
      const res = await api.renameTeam(renamingTeam.team_id, {
        display_name: trimmed,
        avatar_color: selectedColor,
        client_team_id: renamingTeam.team_id,
      });

      if (res.success && res.team) {
        setTeams((prev) =>
          prev.map((t) => (t.team_id === res.team.team_id ? res.team : t))
        );
        if (currentTeam && currentTeam.team_id === res.team.team_id) {
          setCurrentTeam(res.team);
        }
        setShowRenameModal(false);
        setRenameSuccessMsg(`Đã đổi tên đội thành công: "${res.team.display_name}"`);
        setTimeout(() => setRenameSuccessMsg(null), 4000);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi lưu tên đội thi');
    } finally {
      setIsSavingName(false);
    }
  };

  const handleRegisterTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = registerName.trim();
    if (!trimmed) {
      setErrorMessage('Vui lòng nhập tên đội thi của bạn.');
      return;
    }
    if (trimmed.length < 2) {
      setErrorMessage('Tên đội thi phải có ít nhất 2 ký tự.');
      return;
    }
    if (trimmed.length > 30) {
      setErrorMessage('Tên đội thi không được vượt quá 30 ký tự.');
      return;
    }

    // Check if team already exists (e.g. reconnecting with same name)
    const existingTeam = teams.find(
      (t) =>
        t.display_name.trim().toLowerCase() === trimmed.toLowerCase() ||
        t.team_name.trim().toLowerCase() === trimmed.toLowerCase()
    );

    if (existingTeam) {
      handleSelectTeam(existingTeam);
      return;
    }

    try {
      setIsRegistering(true);
      setErrorMessage(null);
      const res = await api.registerTeam({
        display_name: trimmed,
      });

      if (res.success && res.team) {
        setSelectedTeamId(res.team.team_id);
        setCurrentTeam(res.team);
        localStorage.setItem('lan_quiz_team_id', res.team.team_id);
        sessionStorage.setItem('lan_quiz_team_id', res.team.team_id);
        socket.join('TEAM', res.team.team_id);
        await loadCandidateSession(res.team.team_id);
        setRenameSuccessMsg(`Đăng ký thành công đội thi "${res.team.display_name}"!`);
        setTimeout(() => setRenameSuccessMsg(null), 4000);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi đăng ký tên đội thi.');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleStartExam = async () => {
    if (!currentTeam) return;
    try {
      setIsStartingExam(true);
      setErrorMessage(null);
      isAutoSubmitting.current = false;
      const res = await api.startExam(currentTeam.team_id);
      if (res.success && res.session) {
        setSession(res.session);
        setCurrentQuestionIndex(0);
        setSelectedAnswers({});
        // Lock server mode to prevent mid-exam disruption
        connectionManager.setCompetitionLock(true);
      } else {
        setErrorMessage(res.error || 'Không thể bắt đầu làm bài. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi bắt đầu bài thi');
    } finally {
      setIsStartingExam(false);
    }
  };

  const handleOptionSelect = async (questionId: string, optionId: string) => {
    if (!session || session.status !== 'IN_PROGRESS') return;

    // Optimistic UI update
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: optionId,
    }));

    try {
      const res = await api.saveExamAnswer(session.id, questionId, optionId);
      if (!res?.success) {
        // Enqueue for offline sync
        connectionManager.enqueueAnswer(session.id, questionId, optionId);
        setQueuedCount(connectionManager.getQueuedCount());
      } else {
        // Flush any previous queued items
        if (connectionManager.getQueuedCount() > 0) {
          connectionManager.flushOfflineQueue().then(() => {
            setQueuedCount(connectionManager.getQueuedCount());
          });
        }
      }
    } catch (err) {
      console.warn('Network offline while saving answer. Enqueued safely:', err);
      connectionManager.enqueueAnswer(session.id, questionId, optionId);
      setQueuedCount(connectionManager.getQueuedCount());
    }
  };

  const handleManualSubmit = async () => {
    if (!session || isSubmitting) return;
    try {
      setIsSubmitting(true);
      setShowSubmitConfirmModal(false);

      // Flush any queued answers before final submit
      if (connectionManager.getQueuedCount() > 0) {
        await connectionManager.flushOfflineQueue();
        setQueuedCount(connectionManager.getQueuedCount());
      }

      const res = await api.submitExam(session.id, false);
      if (res.success && res.session) {
        setSession(res.session);
        if (res.result) {
          setExamResult(res.result);
        }
        // Unlock server mode after submission
        connectionManager.setCompetitionLock(false);
      } else {
        setErrorMessage(res.error || 'Nộp bài thất bại. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi khi nộp bài');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAutoTimeoutSubmit = async () => {
    if (!session) return;
    try {
      if (connectionManager.getQueuedCount() > 0) {
        await connectionManager.flushOfflineQueue();
        setQueuedCount(connectionManager.getQueuedCount());
      }
      const res = await api.submitExam(session.id, true);
      if (res.session) {
        setSession(res.session);
        if (res.result) {
          setExamResult(res.result);
        }
        connectionManager.setCompetitionLock(false);
      }
    } catch (err) {
      console.error('Auto timeout error:', err);
    }
  };

  // Format seconds to MM:SS
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const currentQuestions = session?.questions || [];
  const currentQuestion: SessionQuestionItem | undefined = currentQuestions[currentQuestionIndex];
  const totalAnswered = Object.keys(selectedAnswers).length;
  const totalQuestionsCount = currentQuestions.length || 50;
  const unansweredCount = Math.max(0, totalQuestionsCount - totalAnswered);

  // Anti-Cheat Engine Hook
  const {
    activeWarning,
    warningCount: antiCheatWarningCount,
    stats: antiCheatStats,
    isFullscreen,
    enterFullscreen,
    exitFullscreen,
    acknowledgeWarning,
  } = useAntiCheat({
    teamId: currentTeam?.team_id,
    sessionId: session?.id,
    currentQuestionId: currentQuestion?.questionId,
    displayQuestionNumber: currentQuestion?.displayNumber,
    isActive: Boolean(session && session.status === 'IN_PROGRESS'),
    onLocked: (reason) => {
      setErrorMessage(reason);
    },
  });

  const renderRenameModal = () => {
    if (!showRenameModal || !renamingTeam) return null;

    return (
      <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
        <div className="bg-slate-900/95 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-[0_0_50px_rgba(0,0,0,0.8)] animate-in fade-in zoom-in-95 relative">
          <button
            onClick={() => setShowRenameModal(false)}
            className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.2)]">
              <Edit3 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Đổi Tên Đội Thi</h3>
              <p className="text-xs text-slate-400">
                Mã đội: <span className="font-mono text-cyan-400">{renamingTeam.team_id}</span> • Số thứ tự: #{renamingTeam.team_number}
              </p>
            </div>
          </div>

          <div className="space-y-4 mb-6">
            {/* Team Name Input */}
            <div>
              <label className="block text-xs font-semibold text-slate-200 uppercase tracking-wider mb-2">
                Tên hiển thị của đội (Tên trường / CLB / Tên nhóm)
              </label>
              <input
                type="text"
                value={renameInput}
                onChange={(e) => setRenameInput(e.target.value)}
                placeholder="Ví dụ: THPT Chuyên Lê Hồng Phong, Đội Sáng Tạo..."
                maxLength={30}
                autoFocus
                className="w-full px-4 py-3 rounded-xl bg-slate-950/80 border border-slate-700/80 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 text-white placeholder-slate-500 text-sm transition-all"
              />
              <div className="flex justify-between items-center mt-1.5 text-xs text-slate-400">
                <span>Tối thiểu 2 ký tự, tối đa 30 ký tự (không được trùng tên)</span>
                <span>{renameInput.length}/30</span>
              </div>
            </div>

            {/* Avatar Color Picker */}
            <div>
              <label className="block text-xs font-semibold text-slate-200 uppercase tracking-wider mb-2">
                Chọn màu sắc đại diện cho đội
              </label>
              <div className="flex flex-wrap gap-2.5">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedColor(c)}
                    className={`w-9 h-9 rounded-xl transition-all flex items-center justify-center ${
                      selectedColor === c
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110 shadow-[0_0_12px_rgba(255,255,255,0.4)]'
                        : 'hover:scale-105 opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {selectedColor === c && <Check className="w-4 h-4 text-white drop-shadow" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Preview */}
            <div>
              <label className="block text-xs font-semibold text-slate-200 uppercase tracking-wider mb-2">
                Xem trước hiển thị trên Bảng xếp hạng & Màn hình LED
              </label>
              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center gap-3.5">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-base text-white shadow-md flex-shrink-0 transition-colors"
                  style={{ backgroundColor: selectedColor }}
                >
                  {renamingTeam.team_number}
                </div>
                <div className="overflow-hidden">
                  <p className="font-bold text-white text-sm truncate">
                    {renameInput.trim() || renamingTeam.team_name}
                  </p>
                  <p className="text-xs text-slate-400 flex items-center gap-1.5">
                    <span className="font-mono text-cyan-400">{renamingTeam.team_id}</span>
                    <span>•</span>
                    <span className="text-emerald-400">Sẵn sàng thi đấu</span>
                  </p>
                </div>
              </div>
            </div>
          </div>

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowRenameModal(false)}
              className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-sm transition-colors"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleSaveRename}
              disabled={isSavingName || renameInput.trim().length < 2}
              className="py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-sm shadow-[0_0_20px_rgba(6,182,212,0.35)] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSavingName ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Lưu Tên Đội Thi</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // VIEW 1: LOADING STATE
  // =========================================================================
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 bg-grid-pattern relative">
        <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
        <div className="w-16 h-16 border-4 border-cyan-500/20 border-t-cyan-400 rounded-full animate-spin mb-4 shadow-[0_0_20px_rgba(6,182,212,0.4)]"></div>
        <p className="text-lg font-medium text-slate-300">Đang kết nối máy chủ Cloud Realtime...</p>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: TEAM REGISTRATION & SELECTION (ONLY TEAM NAME)
  // =========================================================================
  if (!currentTeam) {
    const customRegisteredTeams = teams.filter((t) => {
      const name = (t.display_name || t.team_name || '').trim();
      return !name.startsWith('Đội ') && !name.startsWith('TEAM');
    });

    return (
      <div id="team-registration-portal" className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 lg:p-10 bg-radial-stage relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />
        
        {/* Glowing atmospheric circles */}
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-xl mx-auto w-full relative z-10">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-400/40 text-cyan-300 text-xs sm:text-sm font-bold tracking-wider mb-3 shadow-[0_0_15px_rgba(6,182,212,0.25)]">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping"></span>
              CỔNG THI TRẮC NGHIỆM TRỰC TUYẾN CLOUD
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white via-cyan-100 to-cyan-300 drop-shadow-[0_2px_15px_rgba(6,182,212,0.4)] mb-2">
              HỘI THI OLYMPIC CNTT
            </h1>
            <p className="text-slate-300 text-sm sm:text-base font-medium">
              Nhập tên đội thi của bạn (Trường / Lớp / Đơn vị) để bắt đầu làm bài thi.
            </p>
          </div>

          {renameSuccessMsg && (
            <div className="mb-6 p-4 rounded-2xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-300 flex items-center gap-3 animate-in fade-in shadow-[0_0_20px_rgba(16,185,129,0.2)]">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-400" />
              <p className="text-sm font-semibold">{renameSuccessMsg}</p>
            </div>
          )}

          {errorMessage && (
            <div className="mb-6 p-4 rounded-2xl bg-rose-950/70 border border-rose-500/40 text-rose-300 flex items-center gap-3 shadow-[0_0_20px_rgba(244,63,94,0.2)]">
              <AlertCircle className="w-5 h-5 flex-shrink-0 text-rose-400" />
              <p className="text-sm font-medium">{errorMessage}</p>
            </div>
          )}

          {/* Clean Single Card: Enter Team Name */}
          <div className="bg-slate-900/80 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 shadow-[0_0_50px_-10px_rgba(6,182,212,0.25)] relative overflow-hidden backdrop-blur-xl">
            <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />
            
            <form onSubmit={handleRegisterTeam} className="space-y-6">
              <div>
                <label className="block text-xs font-bold text-slate-200 uppercase tracking-wider mb-2">
                  Tên đội thi / Đơn vị <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={registerName}
                    onChange={(e) => setRegisterName(e.target.value)}
                    placeholder="Ví dụ: THPT Chuyên Lê Hồng Phong, Lớp 12A1..."
                    maxLength={30}
                    autoFocus
                    required
                    className="w-full px-4 py-4 rounded-2xl bg-slate-950/80 border border-slate-700/80 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/30 text-white placeholder-slate-500 text-base font-semibold transition-all shadow-inner"
                  />
                </div>
                <div className="flex justify-between items-center mt-2 text-xs text-slate-400 font-medium">
                  <span>Nhập tên đại diện cho đội thi của bạn</span>
                  <span className="font-mono text-cyan-400 font-bold">{registerName.length}/30</span>
                </div>
              </div>

              {/* Quick Select from Already Registered Teams if any */}
              {customRegisteredTeams.length > 0 && (
                <div>
                  <p className="text-xs text-slate-300 font-semibold mb-2">
                    Hoặc chọn tên đội bạn đã đăng ký:
                  </p>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1 custom-scrollbar">
                    {customRegisteredTeams.map((t) => (
                      <button
                        key={t.team_id}
                        type="button"
                        onClick={() => handleSelectTeam(t)}
                        className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 hover:border-cyan-400 text-slate-200 hover:text-white text-xs font-semibold transition-all flex items-center gap-2 shadow-sm"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shadow-sm"
                          style={{ backgroundColor: t.avatar_color || '#06B6D4' }}
                        ></span>
                        <span>{t.display_name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isRegistering || registerName.trim().length < 2}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 hover:from-cyan-400 hover:via-blue-500 hover:to-indigo-500 text-white font-extrabold text-base shadow-[0_0_30px_rgba(6,182,212,0.4)] transition-all flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer active:scale-[0.99]"
              >
                {isRegistering ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>Đang đăng ký vào hệ thống...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-5 h-5 text-cyan-200" />
                    <span>XÁC NHẬN TÊN & VÀO THI</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Rename Team Modal */}
        {renderRenameModal()}
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: COMPLETED RESULT SCREEN (IF EXAM SUBMITTED OR TIMED OUT)
  // =========================================================================
  if (examResult || (session && (session.status === 'SUBMITTED' || session.status === 'TIMEOUT'))) {
    const resData = examResult || {
      correctAnswersCount: session?.correctAnswersCount || 0,
      totalQuestions: session?.totalQuestions || 50,
      score: session?.score || 0,
      durationSec: session?.durationSec || 0,
      submitTimeMs: session?.submitTimeMs || Date.now(),
      status: session?.status || 'SUBMITTED',
    };

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 lg:p-10 bg-radial-stage relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

        <div className="max-w-xl w-full bg-slate-900/85 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 text-center shadow-[0_0_60px_-10px_rgba(16,185,129,0.3)] relative overflow-hidden backdrop-blur-2xl z-10">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent" />
          <div className="absolute -top-24 -left-24 w-48 h-48 bg-cyan-500/15 rounded-full blur-3xl"></div>
          <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-emerald-500/15 rounded-full blur-3xl"></div>

          {/* Success Icon */}
          <div className="w-20 h-20 rounded-full bg-emerald-950/70 border border-emerald-500/60 text-emerald-400 flex items-center justify-center mx-auto mb-6 shadow-[0_0_30px_rgba(16,185,129,0.4)]">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <span className="inline-block px-4 py-1.5 rounded-full bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-xs font-black uppercase tracking-wider mb-3 shadow-[0_0_15px_rgba(16,185,129,0.25)]">
            {resData.status === 'TIMEOUT' ? 'HẾT GIỜ LÀM BÀI' : 'NỘP BÀI THÀNH CÔNG'}
          </span>

          <h2 className="text-2xl sm:text-3xl font-black text-white mb-1 drop-shadow-md">KẾT QUẢ BÀI THI CỦA BẠN</h2>
          <p className="text-slate-300 font-semibold text-sm mb-6">{currentTeam.display_name} ({currentTeam.team_id})</p>

          {/* Stats Grid */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="p-4 rounded-2xl bg-slate-950/80 border border-emerald-500/40 text-left shadow-[0_0_20px_rgba(16,185,129,0.15)]">
              <span className="text-xs text-slate-400 uppercase font-bold">Số câu đúng</span>
              <div className="text-2xl sm:text-3xl font-black text-emerald-400 mt-1">
                {resData.correctAnswersCount} <span className="text-sm font-semibold text-slate-400">/ {resData.totalQuestions}</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/80 border border-cyan-500/40 text-left shadow-[0_0_20px_rgba(6,182,212,0.15)]">
              <span className="text-xs text-slate-400 uppercase font-bold">Tổng điểm đạt được</span>
              <div className="text-2xl sm:text-3xl font-black text-cyan-300 mt-1">
                {resData.score.toFixed(1)} <span className="text-sm font-semibold text-slate-400">/ 30.0</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-left">
              <span className="text-xs text-slate-400 uppercase font-bold">Thời gian làm bài</span>
              <div className="text-xl sm:text-2xl font-bold text-white mt-1">
                {formatTime(Math.round(resData.durationSec))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-left">
              <span className="text-xs text-slate-400 uppercase font-bold">Thời điểm nộp</span>
              <div className="text-sm font-bold text-slate-200 mt-2">
                {new Date(resData.submitTimeMs).toLocaleTimeString('vi-VN')}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/80 border border-amber-500/30 text-xs text-amber-200/90 flex items-center justify-center gap-2.5 font-medium shadow-[0_0_15px_rgba(245,158,11,0.15)]">
            <Award className="w-5 h-5 text-amber-400 shrink-0" />
            <span>Kết quả đã được khóa và đồng bộ lên Bảng xếp hạng trực tiếp trên màn hình chính.</span>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3.5: PRACTICE MODE CLIENT VIEW
  // =========================================================================
  if (currentTeam && clientMode === 'PRACTICE' && (!session || session.status === 'NOT_STARTED')) {
    return (
      <PracticeModeClient
        playerId={currentTeam.team_id}
        playerName={currentTeam.display_name}
        avatarColor={currentTeam.avatar_color}
        onSwitchToCompetition={() => setClientMode('COMPETITION')}
      />
    );
  }

  // =========================================================================
  // VIEW 4: PRE-EXAM SCREEN (NOT STARTED YET)
  // =========================================================================
  if (!session || session.status === 'NOT_STARTED') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6 lg:p-8 bg-radial-stage relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

        {/* Top bar */}
        <div className="max-w-4xl mx-auto w-full flex items-center justify-between py-2 border-b border-slate-800 relative z-10">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-md"
              style={{ backgroundColor: currentTeam.avatar_color || '#06B6D4' }}
            >
              {currentTeam.team_number}
            </div>
            <div>
              <h2 className="font-bold text-white text-base">{currentTeam.display_name}</h2>
              <p className="text-xs text-slate-400 font-mono">{currentTeam.team_id}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold border bg-indigo-950/80 border-indigo-500/50 text-indigo-300">
              <Globe className="w-3 h-3 text-cyan-400 animate-pulse" />
              <span>ONLINE</span>
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-emerald-500/30 text-xs text-slate-200 shadow-sm">
              {isConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="font-semibold text-emerald-400">Trực tuyến</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-rose-400" />
                  <span className="font-semibold text-rose-400">Mất kết nối</span>
                </>
              )}
            </div>

            <button
              onClick={() => {
                setCurrentTeam(null);
                localStorage.removeItem('lan_quiz_team_id');
                sessionStorage.removeItem('lan_quiz_team_id');
              }}
              className="text-xs text-slate-400 hover:text-cyan-400 font-medium underline transition-colors"
            >
              Đổi đội
            </button>
          </div>
        </div>

        {/* Center Card */}
        <div className="max-w-xl mx-auto w-full my-auto py-6 relative z-10">
          {/* Mode Switcher Tabs */}
          <div className="flex items-center justify-center p-1 bg-slate-900/90 border border-slate-800 rounded-2xl max-w-md mx-auto mb-6 shadow-lg backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setClientMode('PRACTICE')}
              className={`flex-1 py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                clientMode === 'PRACTICE'
                  ? 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>📚 ÔN LUYỆN</span>
            </button>
            <button
              type="button"
              onClick={() => setClientMode('COMPETITION')}
              className={`flex-1 py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                clientMode === 'COMPETITION'
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_15px_rgba(6,182,212,0.3)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="w-4 h-4" />
              <span>🏆 THI ĐẤU</span>
            </button>
          </div>

          <div className="bg-slate-900/85 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 shadow-[0_0_50px_-10px_rgba(6,182,212,0.25)] backdrop-blur-xl relative overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />

            {/* Team Identity Banner with Quick Rename */}
            <div className="mb-6 p-4 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3 shadow-inner">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-lg text-white shadow-lg flex-shrink-0"
                  style={{ backgroundColor: currentTeam.avatar_color || '#06B6D4' }}
                >
                  {currentTeam.team_number}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-cyan-400 uppercase tracking-wider">Đội thi</span>
                    <span className="text-[11px] text-slate-500 font-mono">({currentTeam.team_id})</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white leading-snug truncate">
                    {currentTeam.display_name}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleOpenRename(currentTeam)}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-bold text-xs flex items-center gap-1.5 transition-all flex-shrink-0 active:scale-95 shadow-[0_0_12px_rgba(6,182,212,0.2)]"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Đổi tên</span>
              </button>
            </div>

            {renameSuccessMsg && (
              <div className="mb-6 p-3.5 rounded-2xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-300 flex items-center gap-2.5 text-xs animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400" />
                <span className="font-semibold">{renameSuccessMsg}</span>
              </div>
            )}

            {/* Practice Mode Promo Banner */}
            <div className="mb-6 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/70 via-slate-950/80 to-teal-950/70 border border-emerald-500/30 flex items-center justify-between gap-3 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-300">Chế độ Ôn Luyện Đang Mở</div>
                  <p className="text-[11px] text-slate-400">
                    Luyện tập trước câu hỏi, xem đáp án & giải thích!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClientMode('PRACTICE')}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm transition-all flex items-center gap-1 shrink-0 active:scale-95 cursor-pointer"
              >
                <span>Vào Ôn Luyện</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            <div className="text-center mb-6">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-black uppercase tracking-wider mb-2 shadow-[0_0_15px_rgba(6,182,212,0.2)]">
                PHÒNG THI TRẮC NGHIỆM ĐỘC LẬP
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-slate-100 to-cyan-200">
                50 CÂU HỎI TRẮC NGHIỆM
              </h1>
              <p className="text-sm text-slate-400 mt-1 font-medium">Hội thi Olympic Công nghệ Thông tin năm 2026</p>
            </div>

            {/* Exam Parameters */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-cyan-500/30 flex items-center gap-3 shadow-[0_0_15px_rgba(6,182,212,0.15)]">
                <Clock className="w-6 h-6 text-cyan-400 flex-shrink-0" />
                <div>
                  <span className="text-xs text-slate-400 font-semibold">Thời gian</span>
                  <p className="text-base font-black text-white">30 Phút</p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-emerald-500/30 flex items-center gap-3 shadow-[0_0_15px_rgba(16,185,129,0.15)]">
                <HelpCircle className="w-6 h-6 text-emerald-400 flex-shrink-0" />
                <div>
                  <span className="text-xs text-slate-400 font-semibold">Số lượng</span>
                  <p className="text-base font-black text-white">50 Câu</p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-amber-500/30 flex items-center gap-3 shadow-[0_0_15px_rgba(245,158,11,0.15)]">
                <Award className="w-6 h-6 text-amber-400 flex-shrink-0" />
                <div>
                  <span className="text-xs text-slate-400 font-semibold">Điểm số</span>
                  <p className="text-base font-black text-white">0,6 đ / câu (Max 30)</p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-rose-500/30 flex items-center gap-3 shadow-[0_0_15px_rgba(244,63,94,0.15)]">
                <Flame className="w-6 h-6 text-rose-400 flex-shrink-0" />
                <div>
                  <span className="text-xs text-slate-400 font-semibold">Xáo trộn</span>
                  <p className="text-base font-black text-white">Độc lập từng máy</p>
                </div>
              </div>
            </div>

            {/* Rules list */}
            <div className="space-y-2 mb-8 text-xs text-slate-300 bg-slate-950/80 p-4 rounded-2xl border border-slate-800 font-medium">
              <div className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 flex-shrink-0"></span>
                <span>Thời gian 30 phút sẽ chỉ bắt đầu đếm khi bạn nhấn nút <b>"BẮT ĐẦU LÀM BÀI"</b> bên dưới.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 flex-shrink-0"></span>
                <span>Thí sinh có thể tùy ý chọn và thay đổi đáp án nhiều lần trước khi nộp bài.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 flex-shrink-0"></span>
                <span>Hệ thống tự động lưu từng câu theo thời gian thực và tự động nộp bài khi hết 30 phút.</span>
              </div>
            </div>

            {errorMessage && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Start Button */}
            <button
              onClick={handleStartExam}
              disabled={isStartingExam}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-600 to-cyan-500 hover:from-emerald-400 hover:via-teal-500 hover:to-cyan-400 text-white font-extrabold text-lg shadow-[0_0_30px_rgba(16,185,129,0.4)] transition-all transform active:scale-[0.99] flex items-center justify-center gap-3 disabled:opacity-50 cursor-pointer"
            >
              {isStartingExam ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Đang khởi tạo đề thi...</span>
                </>
              ) : (
                <>
                  <span>BẮT ĐẦU LÀM BÀI</span>
                  <ChevronRight className="w-5 h-5" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer info */}
        <div className="text-center text-xs text-slate-500 py-2 relative z-10 font-medium">
          Hệ thống thi trắc nghiệm trực tuyến Cloud • Bảo mật server-side scoring
        </div>

        {/* Rename Team Modal */}
        {renderRenameModal()}
      </div>
    );
  }

  // =========================================================================
  // VIEW 5: ACTIVE EXAM IN PROGRESS (50 QUESTIONS)
  // =========================================================================
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col bg-grid-pattern relative">
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />

      {/* Top Fixed Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-xl border-b border-cyan-500/20 px-4 sm:px-6 py-3 shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Team Badge */}
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm shadow-md"
              style={{ backgroundColor: currentTeam.avatar_color || '#06B6D4' }}
            >
              {currentTeam.team_number}
            </div>
            <div className="hidden sm:block">
              <h2 className="font-bold text-white text-sm leading-tight">{currentTeam.display_name}</h2>
              <p className="text-[11px] text-slate-400 font-mono">{currentTeam.team_id}</p>
            </div>
          </div>

          {/* Progress overview */}
          <div className="flex flex-col items-center">
            <div className="text-xs font-bold text-slate-200 mb-1">
              Câu <span className="text-cyan-400">{currentQuestion?.displayNumber || currentQuestionIndex + 1}</span> / {totalQuestionsCount}
            </div>
            <div className="w-32 sm:w-48 h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60 shadow-inner">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 via-blue-500 to-emerald-400 transition-all duration-300 rounded-full shadow-[0_0_12px_rgba(6,182,212,0.6)]"
                style={{ width: `${(totalAnswered / totalQuestionsCount) * 100}%` }}
              ></div>
            </div>
          </div>

          {/* Live Timer Countdown & AntiCheat HUD */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Server Mode Badge */}
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold border bg-indigo-950/80 border-indigo-500/50 text-indigo-300">
              <Globe className="w-3 h-3 text-cyan-400 animate-pulse" />
              <span>ONLINE</span>
            </div>

            {/* Offline Queued Answers Indicator */}
            {queuedCount > 0 && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-amber-950/90 border border-amber-500/60 text-amber-300 text-xs font-bold animate-pulse shadow-[0_0_12px_rgba(245,158,11,0.4)]">
                <CloudUpload className="w-3.5 h-3.5 text-amber-400 animate-bounce" />
                <span>Đang đợi gửi ({queuedCount})</span>
              </div>
            )}

            <AntiCheatHUD
              stats={antiCheatStats}
              warningCount={antiCheatWarningCount}
              isFullscreen={isFullscreen}
              onToggleFullscreen={() => {
                if (isFullscreen) {
                  exitFullscreen();
                } else {
                  enterFullscreen();
                }
              }}
            />

            <div
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl font-mono text-base sm:text-lg font-black border transition-colors ${
                remainingSeconds <= 60
                  ? 'bg-rose-950/80 border-rose-500/80 text-rose-400 animate-pulse shadow-[0_0_20px_rgba(244,63,94,0.5)]'
                  : remainingSeconds <= 300
                  ? 'bg-amber-950/80 border-amber-500/60 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.3)]'
                  : 'bg-cyan-950/80 border-cyan-500/40 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatTime(remainingSeconds)}</span>
            </div>

            {/* Quick Submit Button */}
            <button
              onClick={() => setShowSubmitConfirmModal(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:from-emerald-700 active:to-teal-700 text-white font-bold text-xs sm:text-sm shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nộp bài</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Layout */}
      <main className="max-w-7xl mx-auto w-full p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 relative z-10">
        {/* Left/Center Column: Current Question and 4 Options (8 cols) */}
        <div className="lg:col-span-8 flex flex-col justify-between">
          {currentQuestion ? (
            <div className="bg-slate-900/85 border border-cyan-500/25 rounded-3xl p-6 sm:p-8 flex flex-col flex-1 shadow-[0_0_40px_-10px_rgba(6,182,212,0.15)] backdrop-blur-xl relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />

              {/* Question Header & Category */}
              <div className="flex items-center justify-between gap-2 mb-4">
                <span className="px-3.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/40 text-cyan-300 text-xs font-bold tracking-wide shadow-sm">
                  {currentQuestion.category || 'Trắc nghiệm chuyên môn'}
                </span>
                <span className="text-xs text-slate-400 font-semibold bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700">0,6 điểm</span>
              </div>

              {/* Question Content */}
              <div className="mb-6">
                <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-white leading-relaxed">
                  <span className="text-cyan-400 mr-2">Câu {currentQuestion.displayNumber}:</span>
                  {currentQuestion.content}
                </h3>

                {currentQuestion.image_url && (
                  <div className="mt-4 rounded-2xl overflow-hidden max-h-64 border border-slate-700/80 bg-slate-950/80">
                    <img
                      src={currentQuestion.image_url}
                      alt="Minh họa câu hỏi"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
              </div>

              {/* 4 Shuffled Options Area with 4 Distinct Game Show Colors */}
              <div className="grid grid-cols-1 gap-3.5 my-auto">
                {currentQuestion.options.map((option, optIdx) => {
                  const isSelected = selectedAnswers[currentQuestion.questionId] === option.optionId;
                  const labelLetter = (option.displayLabel || ['A', 'B', 'C', 'D'][optIdx] || 'A').toUpperCase();

                  let idleContainerClass = '';
                  let idleBadgeClass = '';
                  let selectedContainerClass = '';
                  let selectedBadgeClass = '';

                  if (labelLetter === 'A') {
                    // A = XANH DƯƠNG / CYAN
                    idleContainerClass =
                      'bg-slate-900/85 border-cyan-500/40 hover:border-cyan-400 hover:bg-cyan-950/30 hover:shadow-[0_0_30px_rgba(6,182,212,0.35)] hover:-translate-y-1 text-white';
                    idleBadgeClass =
                      'bg-gradient-to-br from-cyan-400 via-cyan-500 to-blue-600 text-slate-950 border-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.5)]';
                    selectedContainerClass =
                      'bg-cyan-950/95 border-cyan-400 shadow-[0_0_35px_rgba(6,182,212,0.55)] ring-2 ring-cyan-400 text-white scale-[1.01]';
                    selectedBadgeClass =
                      'bg-gradient-to-br from-cyan-300 via-cyan-400 to-blue-500 text-slate-950 border-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.8)]';
                  } else if (labelLetter === 'B') {
                    // B = TÍM / PURPLE
                    idleContainerClass =
                      'bg-slate-900/85 border-purple-500/40 hover:border-purple-400 hover:bg-purple-950/30 hover:shadow-[0_0_30px_rgba(168,85,247,0.35)] hover:-translate-y-1 text-white';
                    idleBadgeClass =
                      'bg-gradient-to-br from-purple-400 via-purple-500 to-violet-600 text-white border-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.5)]';
                    selectedContainerClass =
                      'bg-purple-950/95 border-purple-400 shadow-[0_0_35px_rgba(168,85,247,0.55)] ring-2 ring-purple-400 text-white scale-[1.01]';
                    selectedBadgeClass =
                      'bg-gradient-to-br from-purple-300 via-purple-400 to-violet-500 text-white border-purple-200 shadow-[0_0_20px_rgba(168,85,247,0.8)]';
                  } else if (labelLetter === 'C') {
                    // C = CAM / VÀNG / AMBER
                    idleContainerClass =
                      'bg-slate-900/85 border-amber-500/40 hover:border-amber-400 hover:bg-amber-950/30 hover:shadow-[0_0_30px_rgba(245,158,11,0.35)] hover:-translate-y-1 text-white';
                    idleBadgeClass =
                      'bg-gradient-to-br from-amber-400 via-amber-500 to-orange-600 text-slate-950 border-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.5)]';
                    selectedContainerClass =
                      'bg-amber-950/95 border-amber-400 shadow-[0_0_35px_rgba(245,158,11,0.55)] ring-2 ring-amber-400 text-white scale-[1.01]';
                    selectedBadgeClass =
                      'bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 border-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.8)]';
                  } else {
                    // D = HỒNG / ĐỎ HỒNG / ROSE
                    idleContainerClass =
                      'bg-slate-900/85 border-rose-500/40 hover:border-rose-400 hover:bg-rose-950/30 hover:shadow-[0_0_30px_rgba(244,63,94,0.35)] hover:-translate-y-1 text-white';
                    idleBadgeClass =
                      'bg-gradient-to-br from-rose-400 via-rose-500 to-pink-600 text-white border-rose-300 shadow-[0_0_15px_rgba(244,63,94,0.5)]';
                    selectedContainerClass =
                      'bg-rose-950/95 border-rose-400 shadow-[0_0_35px_rgba(244,63,94,0.55)] ring-2 ring-rose-400 text-white scale-[1.01]';
                    selectedBadgeClass =
                      'bg-gradient-to-br from-rose-300 via-rose-400 to-pink-500 text-white border-rose-200 shadow-[0_0_20px_rgba(244,63,94,0.8)]';
                  }

                  const containerClass = isSelected ? selectedContainerClass : idleContainerClass;
                  const badgeClass = isSelected ? selectedBadgeClass : idleBadgeClass;

                  return (
                    <button
                      key={option.optionId}
                      onClick={() => handleOptionSelect(currentQuestion.questionId, option.optionId)}
                      className={`group relative w-full min-h-[72px] sm:min-h-[80px] p-4 sm:p-5 rounded-2xl text-left transition-all duration-200 border flex items-center gap-4 cursor-pointer active:scale-[0.99] ${containerClass}`}
                    >
                      {/* Label Badge A, B, C, D */}
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-base border flex-shrink-0 transition-all ${badgeClass}`}
                      >
                        {option.displayLabel}
                      </div>

                      {/* Option Content Text */}
                      <div className="flex-1 text-base sm:text-lg leading-relaxed font-bold">
                        {option.content}
                      </div>

                      {/* Active Check Indicator */}
                      <div
                        className={`w-7 h-7 rounded-xl border flex items-center justify-center flex-shrink-0 transition-all ${
                          isSelected
                            ? 'border-white bg-white text-slate-950 shadow-md scale-110'
                            : 'border-slate-700 bg-slate-800/80 text-transparent'
                        }`}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Navigation Actions */}
              <div className="flex items-center justify-between gap-4 mt-8 pt-6 border-t border-slate-800">
                <button
                  onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                  disabled={currentQuestionIndex === 0}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 active:bg-cyan-950 active:border-cyan-400 text-sm font-bold disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Câu trước</span>
                </button>

                <div className="text-xs text-slate-300 font-semibold">
                  Đã trả lời: <span className="text-cyan-300 font-black text-sm">{totalAnswered}</span> / {totalQuestionsCount}
                </div>

                <button
                  onClick={() =>
                    setCurrentQuestionIndex((prev) => Math.min(totalQuestionsCount - 1, prev + 1))
                  }
                  disabled={currentQuestionIndex === totalQuestionsCount - 1}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 active:bg-cyan-950 active:border-cyan-400 text-sm font-bold disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <span>Câu tiếp theo</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-slate-400">Không tìm thấy câu hỏi</div>
          )}
        </div>

        {/* Right Sidebar: 50 Questions Navigation Matrix (4 cols) */}
        <div className="lg:col-span-4 flex flex-col">
          <div className="bg-slate-900/85 border border-cyan-500/25 rounded-3xl p-5 sm:p-6 flex flex-col flex-1 shadow-[0_0_40px_-10px_rgba(6,182,212,0.15)] backdrop-blur-xl relative overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />

            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
              <h4 className="font-black text-white text-sm tracking-wide">BẢNG ĐIỀU HƯỚNG 50 CÂU</h4>
              <span className="text-xs text-slate-400 font-semibold">
                <span className="text-emerald-400 font-bold">{totalAnswered}</span>/{totalQuestionsCount} đã làm
              </span>
            </div>

            {/* Legend */}
            <div className="flex items-center justify-between text-[11px] text-slate-300 font-medium mb-4 px-1">
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded bg-emerald-950 border border-emerald-500 shadow-sm"></div>
                <span>Đã làm ({totalAnswered})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded bg-slate-800 border border-slate-700"></div>
                <span>Chưa làm ({unansweredCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded border-2 border-cyan-400 bg-cyan-950 shadow-[0_0_8px_rgba(6,182,212,0.4)]"></div>
                <span>Đang xem</span>
              </div>
            </div>

            {/* 50 Questions Grid */}
            <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-5 gap-2 overflow-y-auto max-h-[420px] p-1 pr-2 custom-scrollbar">
              {currentQuestions.map((q, idx) => {
                const isAnswered = Boolean(selectedAnswers[q.questionId]);
                const isCurrent = idx === currentQuestionIndex;

                return (
                  <button
                    key={q.questionId}
                    onClick={() => setCurrentQuestionIndex(idx)}
                    className={`h-10 rounded-xl font-black text-xs transition-all relative flex items-center justify-center cursor-pointer ${
                      isCurrent
                        ? 'border-2 border-cyan-400 text-cyan-200 bg-cyan-950 ring-2 ring-cyan-400/50 shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                        : isAnswered
                        ? 'bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/50 shadow-sm'
                        : 'bg-slate-800/70 border border-slate-700 text-slate-300 hover:border-slate-500 hover:bg-slate-800'
                    }`}
                  >
                    {q.displayNumber}
                    {isAnswered && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full border border-slate-950 shadow-sm"></span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bottom Final Submit CTA */}
            <div className="mt-6 pt-4 border-t border-slate-800">
              <button
                onClick={() => setShowSubmitConfirmModal(true)}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:from-emerald-700 active:to-teal-700 text-white font-black text-sm shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>NỘP BÀI THI</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Confirmation Modal for Submitting */}
      {showSubmitConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900/95 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-[0_0_50px_rgba(0,0,0,0.8)] animate-in fade-in zoom-in-95">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto mb-4 shadow-[0_0_20px_rgba(245,158,11,0.25)]">
              <ShieldAlert className="w-7 h-7" />
            </div>

            <h3 className="text-xl font-black text-white text-center mb-2">XÁC NHẬN NỘP BÀI THI</h3>
            <p className="text-sm text-slate-300 text-center mb-6">
              Sau khi nộp bài, bạn sẽ không thể thay đổi đáp án hoặc làm lại bài thi.
            </p>

            <div className="space-y-2 mb-6 bg-slate-950/80 p-4 rounded-2xl border border-slate-800 text-sm font-medium">
              <div className="flex justify-between">
                <span className="text-slate-400">Số câu đã trả lời:</span>
                <span className="font-bold text-emerald-400">{totalAnswered} / {totalQuestionsCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Số câu chưa trả lời:</span>
                <span className={`font-bold ${unansweredCount > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                  {unansweredCount}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Thời gian còn lại:</span>
                <span className="font-mono font-bold text-cyan-300">{formatTime(remainingSeconds)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setShowSubmitConfirmModal(false)}
                className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-sm transition-colors cursor-pointer"
              >
                Làm bài tiếp
              </button>
              <button
                onClick={handleManualSubmit}
                disabled={isSubmitting}
                className="py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Đang chấm điểm...' : 'Xác nhận nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Anti-Cheat Proctoring Fullscreen Warning Modal */}
      <AntiCheatModal
        data={activeWarning}
        onAcknowledge={acknowledgeWarning}
        teamName={currentTeam?.display_name}
        teamId={currentTeam?.team_id}
      />
    </div>
  );
};

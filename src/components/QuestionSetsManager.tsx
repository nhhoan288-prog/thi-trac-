import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BookOpen,
  Plus,
  Play,
  Copy,
  Trash2,
  Edit3,
  FileText,
  UploadCloud,
  CheckCircle2,
  Clock,
  Shuffle,
  Search,
  Filter,
  Lock,
  Unlock,
  AlertCircle,
  HelpCircle,
  FolderPlus,
  ChevronRight,
  ArrowRightLeft,
  Calendar,
  Layers,
  Sparkles,
  Award,
  BarChart3,
  RefreshCw,
  Eye,
  Check,
  X,
  History,
} from 'lucide-react';
import { api } from '../services/api';
import {
  QuestionSet,
  QuestionSetStatus,
  Question,
  Competition,
  CompetitionHistoryItem,
} from '../types';
import { WordImportModal } from './WordImportModal';

interface QuestionSetsManagerProps {
  activeSetId?: string;
  competitionState?: string;
  onSelectActiveSet?: (setId: string) => void;
  onRefreshParent?: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const QuestionSetsManager: React.FC<QuestionSetsManagerProps> = ({
  activeSetId,
  competitionState,
  onSelectActiveSet,
  onRefreshParent,
  showToast,
}) => {
  // State
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Active Set Detail & Questions Viewer
  const [selectedSet, setSelectedSet] = useState<QuestionSet | null>(null);
  const [setQuestions, setSetQuestions] = useState<Question[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [questionSearch, setQuestionSearch] = useState('');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showWordImportModal, setShowWordImportModal] = useState(false);
  const [targetImportSet, setTargetImportSet] = useState<QuestionSet | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [competitionHistory, setCompetitionHistory] = useState<CompetitionHistoryItem[]>([]);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [movingQuestion, setMovingQuestion] = useState<Question | null>(null);
  const [targetMoveSetId, setTargetMoveSetId] = useState('');

  // Confirmation Modals (Replaces window.confirm for iframe resilience)
  const [setToDelete, setSetToDelete] = useState<QuestionSet | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [duplicateTargetSet, setDuplicateTargetSet] = useState<QuestionSet | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);

  // Forms
  const [setForm, setSetForm] = useState({
    id: '',
    name: '',
    code: '',
    description: '',
    category: 'Tổng hợp',
    duration_minutes: 30,
    status: 'READY' as QuestionSetStatus,
    allow_practice: true,
    allow_competition: true,
    shuffle_questions: false,
    shuffle_options: false,
    practice_timer_enabled: false,
    practice_time_limit_minutes: 30,
    practice_question_count: 0,
  });

  const [globalPracticeEnabled, setGlobalPracticeEnabled] = useState(true);

  // Setup Competition Form
  const [setupForm, setSetupForm] = useState({
    setId: '',
    mode: 'ALL' as 'ALL' | 'FIRST_N' | 'RANDOM_N',
    countLimit: 50,
    competitionName: 'HỘI THI OLYMPIC CNTT NĂM 2026',
    random: false,
  });

  // Fetch Sets & Practice Settings
  const loadSets = async () => {
    try {
      setLoading(true);
      const res = await api.getQuestionSets();
      setQuestionSets(res.question_sets || []);

      try {
        const pRes = await api.getPracticeSettings();
        if (pRes.success && pRes.settings) {
          setGlobalPracticeEnabled(pRes.settings.allow_practice_global ?? true);
        }
      } catch {
        // Ignore practice setting fetch error
      }
    } catch (err: any) {
      showToast(err.message || 'Không tải được danh sách bộ đề', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSets();
  }, []);

  const handleToggleGlobalPractice = async () => {
    const nextVal = !globalPracticeEnabled;
    try {
      await api.updatePracticeSettings({ allow_practice_global: nextVal });
      setGlobalPracticeEnabled(nextVal);
      showToast(
        nextVal
          ? 'Đã BẬT toàn hệ thống chế độ Ôn luyện cho thí sinh.'
          : 'Đã KHÓA toàn hệ thống chế độ Ôn luyện.',
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Lỗi cập nhật cấu hình ôn luyện', 'error');
    }
  };

  const handleToggleSetPractice = async (set: QuestionSet) => {
    const nextVal = set.allow_practice === false ? true : false;
    try {
      const res = await api.updateQuestionSet(set.id, { allow_practice: nextVal });
      showToast(
        nextVal
          ? `Đã mở quyền ôn luyện cho bộ đề "${set.name}"`
          : `Đã khóa quyền ôn luyện cho bộ đề "${set.name}"`,
        'success'
      );
      await loadSets();
      if (selectedSet?.id === set.id) {
        setSelectedSet(res.set);
      }
    } catch (err: any) {
      showToast(err.message || 'Lỗi cập nhật trạng thái ôn luyện', 'error');
    }
  };

  // Fetch questions when inspecting a set
  const handleInspectSet = async (set: QuestionSet) => {
    setSelectedSet(set);
    try {
      setLoadingQuestions(true);
      const res = await api.getSetQuestions(set.id);
      setSetQuestions(res.questions || []);
    } catch (err: any) {
      showToast(err.message || 'Lỗi tải câu hỏi của bộ đề', 'error');
    } finally {
      setLoadingQuestions(false);
    }
  };

  // Create Set
  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setForm.name.trim()) {
      showToast('Tên bộ đề không được để trống.', 'error');
      return;
    }
    try {
      const res = await api.createQuestionSet({
        name: setForm.name.trim(),
        code: setForm.code ? setForm.code.trim() : undefined,
        description: setForm.description.trim() || undefined,
        category: setForm.category || 'Tổng hợp',
        duration_minutes: setForm.duration_minutes || 30,
        status: setForm.status || 'DRAFT',
        allow_practice: setForm.allow_practice,
        allow_competition: setForm.allow_competition,
        shuffle_questions: setForm.shuffle_questions,
        shuffle_options: setForm.shuffle_options,
        practice_timer_enabled: setForm.practice_timer_enabled,
        practice_time_limit_minutes: setForm.practice_time_limit_minutes,
        practice_question_count: setForm.practice_question_count,
      });
      showToast(`Đã tạo bộ đề "${res.set.name}" thành công!`, 'success');
      setShowCreateModal(false);
      setSetForm({
        id: '',
        name: '',
        code: '',
        description: '',
        category: 'Tổng hợp',
        duration_minutes: 30,
        status: 'READY',
        allow_practice: true,
        allow_competition: true,
        shuffle_questions: false,
        shuffle_options: false,
        practice_timer_enabled: false,
        practice_time_limit_minutes: 30,
        practice_question_count: 0,
      });
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi tạo bộ đề', 'error');
    }
  };

  // Edit Set
  const handleEditSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setForm.id) return;
    try {
      const res = await api.updateQuestionSet(setForm.id, {
        name: setForm.name.trim(),
        code: setForm.code ? setForm.code.trim() : undefined,
        description: setForm.description.trim() || undefined,
        category: setForm.category,
        duration_minutes: setForm.duration_minutes,
        status: setForm.status,
        allow_practice: setForm.allow_practice,
        allow_competition: setForm.allow_competition,
        shuffle_questions: setForm.shuffle_questions,
        shuffle_options: setForm.shuffle_options,
        practice_timer_enabled: setForm.practice_timer_enabled,
        practice_time_limit_minutes: setForm.practice_time_limit_minutes,
        practice_question_count: setForm.practice_question_count,
      });
      showToast(`Đã cập nhật bộ đề "${res.set.name}"`, 'success');
      setShowEditModal(false);
      if (selectedSet?.id === res.set.id) {
        setSelectedSet(res.set);
      }
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi cập nhật bộ đề', 'error');
    }
  };

  // Duplicate Set
  const handleDuplicateSet = (set: QuestionSet) => {
    setDuplicateTargetSet(set);
  };

  const executeDuplicateSet = async () => {
    if (!duplicateTargetSet) return;
    try {
      setIsDuplicating(true);
      const res = await api.duplicateQuestionSet(duplicateTargetSet.id);
      showToast(`Đã nhân bản thành công bộ đề "${res.set.name}" với ${res.count} câu hỏi!`, 'success');
      setDuplicateTargetSet(null);
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi sao chép bộ đề', 'error');
    } finally {
      setIsDuplicating(false);
    }
  };

  // Delete Set
  const handleDeleteSet = (set: QuestionSet) => {
    setSetToDelete(set);
  };

  const executeDeleteSet = async () => {
    if (!setToDelete) return;
    try {
      setIsDeleting(true);
      const res = await api.deleteQuestionSet(setToDelete.id);
      showToast(res.message || `Đã xóa thành công bộ đề "${setToDelete.name}"`, 'success');
      if (selectedSet?.id === setToDelete.id) {
        setSelectedSet(null);
        setSetQuestions([]);
      }
      setSetToDelete(null);
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi xóa bộ đề', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Delete Category (Chủ đề)
  const handleDeleteCategory = (category: string) => {
    setCategoryToDelete(category);
  };

  const executeDeleteCategory = async () => {
    if (!categoryToDelete) return;
    try {
      setIsDeleting(true);
      const res = await api.deleteQuestionCategory(categoryToDelete);
      showToast(res.message || `Đã xóa chủ đề "${categoryToDelete}"`, 'success');
      if (selectedSet?.category === categoryToDelete) {
        setSelectedSet(null);
        setSetQuestions([]);
      }
      setCategoryFilter('ALL');
      setCategoryToDelete(null);
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi xóa chủ đề', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Change Status
  const handleSetStatus = async (setId: string, status: QuestionSetStatus) => {
    try {
      const res = await api.setQuestionSetStatus(setId, status);
      showToast(`Đã chuyển trạng thái bộ đề sang ${status}`, 'success');
      await loadSets();
      if (selectedSet?.id === setId) {
        setSelectedSet(res.set);
      }
    } catch (err: any) {
      showToast(err.message || 'Lỗi đổi trạng thái', 'error');
    }
  };

  // Setup Competition Active Set
  const handleApplyCompetitionSet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.setupCompetitionSet({
        setId: setupForm.random ? undefined : setupForm.setId,
        random: setupForm.random,
        mode: setupForm.mode,
        countLimit: setupForm.countLimit,
        competitionName: setupForm.competitionName,
      });
      showToast(res.message, 'success');
      setShowSetupModal(false);
      if (onSelectActiveSet && res.competition.active_set_id) {
        onSelectActiveSet(res.competition.active_set_id);
      }
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi thiết lập bộ đề thi', 'error');
    }
  };

  // Random Set selection
  const handlePickRandomSet = async () => {
    try {
      const res = await api.setupCompetitionSet({ random: true });
      showToast(`🎲 Đã chọn ngẫu nhiên bộ đề: "${res.competition.active_set_name}" (Mã: ${res.competition.active_set_code})`, 'success');
      await loadSets();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Lỗi chọn ngẫu nhiên', 'error');
    }
  };

  // Open Word Import for a specific set
  const handleOpenWordImport = (set: QuestionSet) => {
    setTargetImportSet(set);
    setShowWordImportModal(true);
  };

  // Load history
  const handleOpenHistory = async () => {
    try {
      const res = await api.getCompetitionHistory();
      setCompetitionHistory(res.history || []);
      setShowHistoryModal(true);
    } catch (err: any) {
      showToast(err.message || 'Lỗi tải lịch sử kỳ thi', 'error');
    }
  };

  // Move Question
  const handleMoveQuestion = async () => {
    if (!movingQuestion || !targetMoveSetId) return;
    try {
      await api.moveQuestionToSet(movingQuestion.id, targetMoveSetId);
      showToast('Đã di chuyển câu hỏi sang bộ đề đích thành công!', 'success');
      setShowMoveModal(false);
      setMovingQuestion(null);
      if (selectedSet) {
        handleInspectSet(selectedSet);
      }
      await loadSets();
    } catch (err: any) {
      showToast(err.message || 'Lỗi di chuyển câu hỏi', 'error');
    }
  };

  // Categories list
  const allCategories = ['ALL', ...Array.from(new Set(questionSets.map((s) => s.category).filter(Boolean)))];

  // Filtered sets
  const filteredSets = questionSets.filter((set) => {
    const matchesSearch =
      set.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      set.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (set.description && set.description.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCategory = categoryFilter === 'ALL' || set.category === categoryFilter;
    const matchesStatus = statusFilter === 'ALL' || set.status === statusFilter;
    return matchesSearch && matchesCategory && matchesStatus;
  });

  // Filtered questions in inspected set
  const filteredQuestions = setQuestions.filter((q) => {
    return (
      q.content.toLowerCase().includes(questionSearch.toLowerCase()) ||
      q.option_a.toLowerCase().includes(questionSearch.toLowerCase()) ||
      q.option_b.toLowerCase().includes(questionSearch.toLowerCase()) ||
      q.option_c.toLowerCase().includes(questionSearch.toLowerCase()) ||
      q.option_d.toLowerCase().includes(questionSearch.toLowerCase())
    );
  });

  // Helper status badge
  const renderStatusBadge = (status: QuestionSetStatus) => {
    switch (status) {
      case 'READY':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Sẵn sàng thi
          </span>
        );
      case 'IN_USE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300 animate-pulse">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
            Đang sử dụng
          </span>
        );
      case 'LOCKED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300">
            <Lock className="w-3 h-3" />
            Đã khóa
          </span>
        );
      case 'DRAFT':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Bản nháp
          </span>
        );
    }
  };

  return (
    <div className="space-y-6" id="question-sets-manager-container">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                Ngân hàng Bộ đề thi
                <span className="text-xs font-semibold px-2.5 py-0.5 bg-indigo-100 text-indigo-700 rounded-full">
                  {questionSets.length} bộ đề
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Quản lý tập trung các bộ đề thi trắc nghiệm, hỗ trợ nạp từ Word, sao chép và thiết lập cuộc thi độc lập.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="btn-toggle-global-practice"
            onClick={handleToggleGlobalPractice}
            title={globalPracticeEnabled ? "Đang BẬT ôn luyện toàn hệ thống. Nhấn để khóa." : "Đang KHÓA ôn luyện. Nhấn để mở cho thí sinh."}
            className={`px-3.5 py-2 rounded-xl font-semibold text-xs transition-colors flex items-center gap-2 border shadow-sm ${
              globalPracticeEnabled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Ôn luyện hệ thống: {globalPracticeEnabled ? 'ĐANG MỞ' : 'ĐÃ KHÓA'}
          </button>

          <button
            id="btn-create-set"
            onClick={() => {
              setSetForm({
                id: '',
                name: '',
                code: `SET${String(questionSets.length + 1).padStart(2, '0')}`,
                description: '',
                category: 'Tổng hợp',
                duration_minutes: 30,
                status: 'READY',
                allow_practice: true,
                allow_competition: true,
                shuffle_questions: false,
                shuffle_options: false,
                practice_timer_enabled: false,
                practice_time_limit_minutes: 30,
                practice_question_count: 0,
              });
              setShowCreateModal(true);
            }}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold text-xs transition-colors flex items-center gap-2 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Tạo bộ đề mới
          </button>

          <button
            id="btn-random-set"
            onClick={handlePickRandomSet}
            title="Bốc thăm ngẫu nhiên một bộ đề ở trạng thái sẵn sàng để thi đấu"
            className="px-3.5 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl font-semibold text-xs transition-colors flex items-center gap-2"
          >
            <Shuffle className="w-4 h-4" />
            Bốc thăm ngẫu nhiên
          </button>

          <button
            id="btn-history-sets"
            onClick={handleOpenHistory}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold text-xs transition-colors flex items-center gap-2"
          >
            <History className="w-4 h-4" />
            Lịch sử kỳ thi
          </button>

          <button
            id="btn-refresh-sets"
            onClick={loadSets}
            disabled={loading}
            className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-xl border border-slate-200 transition-colors"
            title="Tải lại dữ liệu"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Tìm kiếm theo tên bộ đề, mã đề, mô tả..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 placeholder-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
            <Filter className="w-3.5 h-3.5" />
            Lọc:
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-white text-xs rounded-lg border border-slate-200 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">Tất cả chủ đề</option>
              {allCategories
                .filter((c) => c !== 'ALL')
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>

            {categoryFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => handleDeleteCategory(categoryFilter)}
                className="px-2.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-lg border border-rose-200 transition-colors flex items-center gap-1 cursor-pointer"
                title={`Xóa tất cả các bộ đề thuộc chủ đề "${categoryFilter}"`}
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                Xóa chủ đề này
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-white text-xs rounded-lg border border-slate-200 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="READY">Sẵn sàng thi</option>
            <option value="IN_USE">Đang sử dụng</option>
            <option value="DRAFT">Bản nháp</option>
            <option value="LOCKED">Đã khóa</option>
          </select>
        </div>
      </div>

      {/* Question Sets Grid */}
      {loading ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
          <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-600">Đang tải danh sách ngân hàng bộ đề...</p>
        </div>
      ) : filteredSets.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
          <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">Không tìm thấy bộ đề nào phù hợp</h3>
          <p className="text-xs text-slate-500 mt-1">Hãy thử tìm kiếm với từ khóa khác hoặc bấm nút "Tạo bộ đề mới".</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredSets.map((set) => {
            const isActive = activeSetId === set.id;
            return (
              <motion.div
                key={set.id}
                layout
                className={`group relative bg-white rounded-2xl border transition-all duration-200 flex flex-col justify-between overflow-hidden ${
                  isActive
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-md'
                    : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'
                }`}
              >
                {/* Active Set Banner */}
                {isActive && (
                  <div className="bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-1.5 text-white flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide">
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      ĐỀ THI CHÍNH THỨC HIỆN TẠI
                    </div>
                    <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-mono uppercase">
                      Đang áp dụng
                    </span>
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  {/* Top Line: Category & Badges */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold tracking-wide">
                        {set.category || 'Tổng hợp'}
                      </span>
                      {renderStatusBadge(set.status)}
                    </div>

                    {/* Set Title & Code */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-mono font-bold text-indigo-600 tracking-wider">
                          [{set.code}]
                        </div>
                        <h3 className="text-base font-bold text-slate-900 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                          {set.name}
                        </h3>
                      </div>
                    </div>

                    {/* Description */}
                    {set.description && (
                      <p className="text-xs text-slate-500 mt-2 line-clamp-2 leading-relaxed">{set.description}</p>
                    )}

                    {/* Practice Configuration Tags */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleSetPractice(set)}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 transition-colors ${
                          set.allow_practice !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                        }`}
                        title="Bấm để bật/khóa quyền ôn luyện bộ đề này"
                      >
                        <BookOpen className="w-3 h-3" />
                        {set.allow_practice !== false ? 'Ôn luyện: BẬT' : 'Ôn luyện: KHÓA'}
                      </button>

                      {set.shuffle_questions && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 bg-purple-50 text-purple-700 rounded border border-purple-200">
                          🔀 Trộn câu
                        </span>
                      )}
                      {set.shuffle_options && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded border border-blue-200">
                          🔀 Trộn đáp án
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Metrics Bar */}
                  <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100 text-xs">
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
                      <div>
                        <div className="text-[10px] text-slate-400 font-medium">Số câu hỏi</div>
                        <div className="font-bold text-slate-800">
                          {set.total_questions}{' '}
                          <span className="text-[10px] font-normal text-slate-500">câu</span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                      <div>
                        <div className="text-[10px] text-slate-400 font-medium">Thời gian thi</div>
                        <div className="font-bold text-slate-800">
                          {set.duration_minutes}{' '}
                          <span className="text-[10px] font-normal text-slate-500">phút</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Action Buttons */}
                <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {/* Inspect Questions */}
                    <button
                      onClick={() => handleInspectSet(set)}
                      className="px-2.5 py-1.5 bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-600 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      title="Xem và chỉnh sửa danh sách câu hỏi trong bộ đề này"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Xem câu hỏi
                    </button>

                    {/* Word Import to this set */}
                    <button
                      onClick={() => handleOpenWordImport(set)}
                      className="p-1.5 bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-600 rounded-lg border border-slate-200 text-xs transition-colors"
                      title="Nhập câu hỏi từ file Word (.docx) vào bộ đề này"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                    </button>

                    {/* Duplicate set */}
                    <button
                      onClick={() => handleDuplicateSet(set)}
                      className="p-1.5 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600 rounded-lg border border-slate-200 text-xs transition-colors cursor-pointer"
                      title="Nhân bản bộ đề này"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    {/* Edit set metadata */}
                    <button
                      onClick={() => {
                        setSetForm({
                          id: set.id,
                          name: set.name,
                          code: set.code,
                          description: set.description || '',
                          category: set.category || 'Tổng hợp',
                          duration_minutes: set.duration_minutes || 30,
                          status: set.status,
                          allow_practice: set.allow_practice !== false,
                          allow_competition: set.allow_competition !== false,
                          shuffle_questions: !!set.shuffle_questions,
                          shuffle_options: !!set.shuffle_options,
                          practice_timer_enabled: !!set.practice_timer_enabled,
                          practice_time_limit_minutes: set.practice_time_limit_minutes || set.duration_minutes || 30,
                          practice_question_count: set.practice_question_count || 0,
                        });
                        setShowEditModal(true);
                      }}
                      className="p-1.5 bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-600 rounded-lg border border-slate-200 text-xs transition-colors cursor-pointer"
                      title="Chỉnh sửa thông tin bộ đề"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    {/* Delete Set */}
                    <button
                      onClick={() => handleDeleteSet(set)}
                      className="p-1.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded-lg border border-slate-200 hover:border-rose-200 text-xs transition-all shadow-2xs active:scale-95 cursor-pointer"
                      title="Xóa bộ đề / chủ đề này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Choose as Active Competition Set */}
                  {!isActive ? (
                    <button
                      onClick={() => {
                        setSetupForm({
                          setId: set.id,
                          mode: 'ALL',
                          countLimit: set.total_questions || 50,
                          competitionName: 'HỘI THI OLYMPIC CNTT NĂM 2026',
                          random: false,
                        });
                        setShowSetupModal(true);
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 shadow-sm shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Chọn thi
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-indigo-700 flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      Đang chọn
                    </span>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Inspect Set Questions Drawer / Modal */}
      <AnimatePresence>
        {selectedSet && (
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 15 }}
            className="bg-white rounded-2xl border border-indigo-200 shadow-lg p-6 space-y-4"
          >
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-indigo-600">[{selectedSet.code}]</span>
                    <h3 className="text-lg font-bold text-slate-900">{selectedSet.name}</h3>
                    {renderStatusBadge(selectedSet.status)}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tổng cộng {setQuestions.length} câu hỏi • Thời gian làm bài: {selectedSet.duration_minutes} phút
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenWordImport(selectedSet)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  Nạp Word vào bộ đề này
                </button>

                <button
                  onClick={() => setSelectedSet(null)}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Questions search inside set */}
            <div className="flex items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tìm kiếm nội dung câu hỏi hoặc đáp án trong bộ đề này..."
                  value={questionSearch}
                  onChange={(e) => setQuestionSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-1.5 text-xs bg-slate-50 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <span className="text-xs text-slate-500 font-medium">
                {filteredQuestions.length} / {setQuestions.length} câu
              </span>
            </div>

            {/* Questions Table / List */}
            {loadingQuestions ? (
              <div className="p-8 text-center text-slate-500 text-xs">Đang tải danh sách câu hỏi...</div>
            ) : filteredQuestions.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Chưa có câu hỏi nào trong bộ đề này. Hãy nhấn "Nạp Word vào bộ đề này" để nhập file đề thi.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
                {filteredQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 hover:border-indigo-200 transition-colors flex flex-col md:flex-row md:items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 font-bold rounded-md text-[11px]">
                          Câu {q.question_number || idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900">{q.content}</span>
                      </div>

                      {/* Options Grid */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1">
                        <div
                          className={`p-1.5 rounded-lg border ${
                            q.correct_answer === 'A'
                              ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <span className="text-indigo-600 font-bold">A.</span> {q.option_a}
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            q.correct_answer === 'B'
                              ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <span className="text-indigo-600 font-bold">B.</span> {q.option_b}
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            q.correct_answer === 'C'
                              ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <span className="text-indigo-600 font-bold">C.</span> {q.option_c}
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            q.correct_answer === 'D'
                              ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <span className="text-indigo-600 font-bold">D.</span> {q.option_d}
                        </div>
                      </div>
                    </div>

                    {/* Move question button */}
                    <div className="flex items-center gap-1.5 shrink-0 self-end md:self-center">
                      <button
                        onClick={() => {
                          setMovingQuestion(q);
                          setTargetMoveSetId(
                            questionSets.find((s) => s.id !== selectedSet.id)?.id || ''
                          );
                          setShowMoveModal(true);
                        }}
                        className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 text-[11px] font-semibold flex items-center gap-1"
                        title="Chuyển câu hỏi sang bộ đề khác"
                      >
                        <ArrowRightLeft className="w-3 h-3 text-indigo-500" />
                        Chuyển bộ đề
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* CREATE QUESTION SET MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Tạo Bộ Đề Thi Mới</h3>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSet} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tên Bộ Đề <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Tin học đại cương Olympic 2026"
                  value={setForm.name}
                  onChange={(e) => setSetForm({ ...setForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium placeholder:text-slate-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mã Bộ Đề</label>
                  <input
                    type="text"
                    placeholder="SET05"
                    value={setForm.code}
                    onChange={(e) => setSetForm({ ...setForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 font-mono text-xs uppercase text-slate-900 bg-white font-medium placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Thời gian làm bài (Phút)</label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={setForm.duration_minutes}
                    onChange={(e) => setSetForm({ ...setForm, duration_minutes: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-bold text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Chủ đề / Danh mục</label>
                  <input
                    type="text"
                    placeholder="Ví dụ: Mạng máy tính"
                    value={setForm.category}
                    onChange={(e) => setSetForm({ ...setForm, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Trạng thái ban đầu</label>
                  <select
                    value={setForm.status}
                    onChange={(e) => setSetForm({ ...setForm, status: e.target.value as QuestionSetStatus })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-semibold text-slate-900 bg-white"
                  >
                    <option value="READY">🟢 Sẵn sàng thi</option>
                    <option value="DRAFT">🟡 Bản nháp</option>
                    <option value="LOCKED">🔴 Khóa</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mô tả bộ đề (Tùy chọn)</label>
                <textarea
                  rows={2}
                  placeholder="Ghi chú thêm về phạm vi kiến thức, đối tượng thi đấu..."
                  value={setForm.description}
                  onChange={(e) => setSetForm({ ...setForm, description: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium placeholder:text-slate-400"
                />
              </div>

              {/* Cấu hình Ôn Luyện (Practice Mode Settings) */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-600" />
                    <span className="font-bold text-slate-800 text-xs">Cấu hình Chế độ Ôn Luyện</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={setForm.allow_practice}
                      onChange={(e) => setSetForm({ ...setForm, allow_practice: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                    <span className="ml-2 text-xs font-semibold text-slate-700">
                      {setForm.allow_practice ? 'Cho phép' : 'Khóa'}
                    </span>
                  </label>
                </div>

                {setForm.allow_practice && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={setForm.shuffle_questions}
                          onChange={(e) => setSetForm({ ...setForm, shuffle_questions: e.target.checked })}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] font-medium text-slate-700">🔀 Trộn thứ tự câu</span>
                      </label>

                      <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={setForm.shuffle_options}
                          onChange={(e) => setSetForm({ ...setForm, shuffle_options: e.target.checked })}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] font-medium text-slate-700">🔀 Trộn phương án (A,B..)</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Số câu ôn luyện (0 = tất cả)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={setForm.practice_question_count}
                          onChange={(e) => setSetForm({ ...setForm, practice_question_count: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Hạn giờ ôn (phút, 0 = ko giới hạn)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={180}
                          value={setForm.practice_time_limit_minutes}
                          onChange={(e) => setSetForm({ ...setForm, practice_time_limit_minutes: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold transition-colors shadow-sm"
                >
                  Tạo Bộ Đề
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* EDIT QUESTION SET MODAL */}
      {showEditModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-50 text-amber-600 rounded-xl">
                  <Edit3 className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Chỉnh Sửa Bộ Đề Thi</h3>
              </div>
              <button
                onClick={() => setShowEditModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSet} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tên Bộ Đề <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={setForm.name}
                  onChange={(e) => setSetForm({ ...setForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mã Bộ Đề</label>
                  <input
                    type="text"
                    value={setForm.code}
                    onChange={(e) => setSetForm({ ...setForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 font-mono text-xs uppercase text-slate-900 bg-white font-medium"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Thời gian làm bài (Phút)</label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={setForm.duration_minutes}
                    onChange={(e) => setSetForm({ ...setForm, duration_minutes: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-bold text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Chủ đề</label>
                  <input
                    type="text"
                    value={setForm.category}
                    onChange={(e) => setSetForm({ ...setForm, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Trạng thái</label>
                  <select
                    value={setForm.status}
                    onChange={(e) => setSetForm({ ...setForm, status: e.target.value as QuestionSetStatus })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-semibold text-slate-900 bg-white"
                  >
                    <option value="READY">🟢 Sẵn sàng thi</option>
                    <option value="IN_USE">🔵 Đang sử dụng</option>
                    <option value="DRAFT">🟡 Bản nháp</option>
                    <option value="LOCKED">🔴 Đã khóa</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mô tả bộ đề</label>
                <textarea
                  rows={2}
                  value={setForm.description}
                  onChange={(e) => setSetForm({ ...setForm, description: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs text-slate-900 bg-white font-medium"
                />
              </div>

              {/* Cấu hình Ôn Luyện (Practice Mode Settings) */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-600" />
                    <span className="font-bold text-slate-800 text-xs">Cấu hình Chế độ Ôn Luyện</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={setForm.allow_practice}
                      onChange={(e) => setSetForm({ ...setForm, allow_practice: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                    <span className="ml-2 text-xs font-semibold text-slate-700">
                      {setForm.allow_practice ? 'Cho phép' : 'Khóa'}
                    </span>
                  </label>
                </div>

                {setForm.allow_practice && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={setForm.shuffle_questions}
                          onChange={(e) => setSetForm({ ...setForm, shuffle_questions: e.target.checked })}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] font-medium text-slate-700">🔀 Trộn thứ tự câu</span>
                      </label>

                      <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={setForm.shuffle_options}
                          onChange={(e) => setSetForm({ ...setForm, shuffle_options: e.target.checked })}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] font-medium text-slate-700">🔀 Trộn phương án (A,B..)</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Số câu ôn luyện (0 = tất cả)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={setForm.practice_question_count}
                          onChange={(e) => setSetForm({ ...setForm, practice_question_count: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Hạn giờ ôn (phút, 0 = ko giới hạn)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={180}
                          value={setForm.practice_time_limit_minutes}
                          onChange={(e) => setSetForm({ ...setForm, practice_time_limit_minutes: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold transition-colors shadow-sm"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* SETUP COMPETITION MODAL (CHỌN BỘ ĐỀ VÀ THIẾT LẬP KỲ THI) */}
      {showSetupModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Play className="w-5 h-5 fill-current" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Thiết Lập Đề Thi Cuộc Thi</h3>
                  <p className="text-xs text-slate-500">Cấu hình bộ đề và phương thức rút câu hỏi cho các máy thí sinh</p>
                </div>
              </div>
              <button
                onClick={() => setShowSetupModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleApplyCompetitionSet} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tên Cuộc Thi / Vòng Thi</label>
                <input
                  type="text"
                  value={setupForm.competitionName}
                  onChange={(e) => setSetupForm({ ...setupForm, competitionName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Chọn Bộ Đề Thi Chính Thức</label>
                <select
                  value={setupForm.setId}
                  onChange={(e) => setSetupForm({ ...setupForm, setId: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-bold text-slate-900"
                >
                  {questionSets.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.name} ({s.total_questions} câu • {s.duration_minutes} phút)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phương thức lấy câu hỏi cho đề thi</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSetupForm({ ...setupForm, mode: 'ALL' })}
                    className={`p-3 rounded-xl border text-center transition-colors ${
                      setupForm.mode === 'ALL'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <div className="font-semibold text-xs">Toàn bộ</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Tất cả câu trong bộ đề</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSetupForm({ ...setupForm, mode: 'FIRST_N' })}
                    className={`p-3 rounded-xl border text-center transition-colors ${
                      setupForm.mode === 'FIRST_N'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <div className="font-semibold text-xs">N câu đầu</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Lấy theo thứ tự 1..N</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSetupForm({ ...setupForm, mode: 'RANDOM_N' })}
                    className={`p-3 rounded-xl border text-center transition-colors ${
                      setupForm.mode === 'RANDOM_N'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <div className="font-semibold text-xs">Ngẫu nhiên N câu</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Rút ngẫu nhiên N câu</div>
                  </button>
                </div>
              </div>

              {(setupForm.mode === 'FIRST_N' || setupForm.mode === 'RANDOM_N') && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Số lượng câu hỏi (N)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={setupForm.countLimit}
                    onChange={(e) => setSetupForm({ ...setupForm, countLimit: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs font-bold"
                  />
                </div>
              )}

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-800 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  Quy tắc bảo mật đề thi độc lập từng máy
                </div>
                <p className="text-[11px] leading-relaxed text-amber-700">
                  Khi bắt đầu thi, mỗi máy thí sinh sẽ nhận bộ câu hỏi và 4 đáp án A, B, C, D được xáo trộn ngẫu nhiên độc lập dựa trên mã seed xác định. Điểm số và thời gian được tính toán tự động hoàn toàn trên máy chủ.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSetupModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold transition-colors shadow-sm flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  Áp Dụng Bộ Đề Thi
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* MOVE QUESTION MODAL */}
      {showMoveModal && movingQuestion && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-900">Chuyển Câu Hỏi Sang Bộ Đề Khác</h3>
              </div>
              <button
                onClick={() => setShowMoveModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
              <div className="font-bold text-slate-800 line-clamp-2">{movingQuestion.content}</div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">Chọn bộ đề đích:</label>
              <select
                value={targetMoveSetId}
                onChange={(e) => setTargetMoveSetId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 font-semibold"
              >
                {questionSets
                  .filter((s) => s.id !== selectedSet?.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.name} ({s.total_questions} câu)
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleMoveQuestion}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold transition-colors shadow-sm"
              >
                Chuyển câu hỏi
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* COMPETITION HISTORY MODAL */}
      {showHistoryModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] p-6 shadow-2xl flex flex-col space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Lịch Sử Các Kỳ Thi Đã Diễn Ra</h3>
                  <p className="text-xs text-slate-500">Lưu trữ kết quả các lượt thi cùng bộ đề tương ứng</p>
                </div>
              </div>
              <button
                onClick={() => setShowHistoryModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
              {competitionHistory.length === 0 ? (
                <div className="p-12 text-center text-slate-400">Chưa có lịch sử kỳ thi nào được lưu lại.</div>
              ) : (
                competitionHistory.map((hist) => (
                  <div key={hist.id} className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-sm text-slate-900">{hist.competition_name}</div>
                      <span className="text-[11px] text-slate-500">
                        {new Date(hist.completed_at_iso).toLocaleString('vi-VN')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1 text-[11px]">
                      <div className="bg-white p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-400">Bộ đề:</span>{' '}
                        <span className="font-bold text-indigo-600">[{hist.set_code}] {hist.set_name}</span>
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-400">Số câu / Thời gian:</span>{' '}
                        <span className="font-bold text-slate-800">{hist.total_questions} câu • {hist.duration_minutes}p</span>
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-400">Đội thi:</span>{' '}
                        <span className="font-bold text-slate-800">{hist.teams_count} đội</span>
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-400">Vô địch:</span>{' '}
                        <span className="font-bold text-amber-600">{hist.winner_team || 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-slate-100">
              <button
                onClick={() => setShowHistoryModal(false)}
                className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-semibold text-xs transition-colors"
              >
                Đóng
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* WORD IMPORT MODAL TARGETED TO SPECIFIC SET */}
      {showWordImportModal && (
        <WordImportModal
          isOpen={showWordImportModal}
          targetSetId={targetImportSet?.id}
          targetSetName={targetImportSet?.name}
          availableSets={questionSets}
          onClose={() => {
            setShowWordImportModal(false);
            setTargetImportSet(null);
          }}
          onImportSuccess={async () => {
            setShowWordImportModal(false);
            setTargetImportSet(null);
            showToast('Nạp câu hỏi từ file Word thành công!', 'success');
            await loadSets();
            if (selectedSet) {
              handleInspectSet(selectedSet);
            }
            if (onRefreshParent) onRefreshParent();
          }}
        />
      )}

      {/* CONFIRM DELETE SET MODAL */}
      {setToDelete && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Xác Nhận Xóa Bộ Đề</h3>
                  <p className="text-xs text-slate-500">Xóa bộ đề khỏi ngân hàng câu hỏi</p>
                </div>
              </div>
              <button
                onClick={() => !isDeleting && setSetToDelete(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-md">
                  {setToDelete.code}
                </span>
                <span className="text-[11px] font-medium text-slate-500">
                  Chủ đề: <strong className="text-slate-700">{setToDelete.category || 'Tổng hợp'}</strong>
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900 leading-snug">{setToDelete.name}</div>
              <div className="text-[11px] text-slate-600 flex items-center gap-2">
                <span>📚 {setToDelete.total_questions || 0} câu hỏi</span>
                <span>•</span>
                <span>⏱️ {setToDelete.duration_minutes || 30} phút</span>
              </div>
            </div>

            <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-rose-800 text-[11px] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                Cảnh báo không thể hoàn tác
              </div>
              <p className="leading-relaxed text-rose-700">
                Toàn bộ các câu hỏi thuộc bộ đề này sẽ bị xóa vĩnh viễn khỏi ngân hàng câu hỏi.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setSetToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={executeDeleteSet}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Đang xóa...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Xác nhận xóa bộ đề
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* CONFIRM DELETE CATEGORY (CHỦ ĐỀ) MODAL */}
      {categoryToDelete && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Xác Nhận Xóa Chủ Đề</h3>
                  <p className="text-xs text-slate-500">Xóa tất cả các bộ đề thuộc chủ đề này</p>
                </div>
              </div>
              <button
                onClick={() => !isDeleting && setCategoryToDelete(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
              <div className="text-[11px] text-slate-500 font-medium">Tên chủ đề cần xóa:</div>
              <div className="text-sm font-bold text-indigo-700">🏷️ {categoryToDelete}</div>
              <div className="text-[11px] text-slate-600">
                Bao gồm:{' '}
                <strong>
                  {
                    questionSets.filter(
                      (s) => (s.category || 'Tổng hợp').trim().toLowerCase() === categoryToDelete.trim().toLowerCase()
                    ).length
                  }
                </strong>{' '}
                bộ đề thi
              </div>
            </div>

            <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-rose-800 text-[11px] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                Cảnh báo xóa hàng loạt
              </div>
              <p className="leading-relaxed text-rose-700">
                Hành động này sẽ xóa toàn bộ các bộ đề và câu hỏi nằm trong chủ đề &quot;{categoryToDelete}&quot;.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setCategoryToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={executeDeleteCategory}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Đang xóa...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Xóa toàn bộ chủ đề
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* CONFIRM DUPLICATE SET MODAL */}
      {duplicateTargetSet && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <Copy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Nhân Bản Bộ Đề</h3>
                  <p className="text-xs text-slate-500">Tạo bản sao mới từ bộ đề hiện có</p>
                </div>
              </div>
              <button
                onClick={() => !isDuplicating && setDuplicateTargetSet(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="text-xs font-semibold text-slate-600">Bộ đề nguồn:</div>
              <div className="text-sm font-bold text-slate-900">
                [{duplicateTargetSet.code}] {duplicateTargetSet.name}
              </div>
              <div className="text-[11px] text-slate-500">
                Số lượng câu hỏi: <strong>{duplicateTargetSet.total_questions || 0} câu</strong>
              </div>
            </div>

            <p className="text-[11px] text-slate-600">
              Hệ thống sẽ sao chép toàn bộ câu hỏi và thiết lập sang một bộ đề mới với mã đề kế tiếp.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isDuplicating}
                onClick={() => setDuplicateTargetSet(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDuplicating}
                onClick={executeDuplicateSet}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDuplicating ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Đang sao chép...
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Nhân bản ngay
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};

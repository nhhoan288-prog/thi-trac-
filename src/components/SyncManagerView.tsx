import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  Cloud,
  Server,
  FileJson,
  CheckCircle2,
  AlertCircle,
  Clock,
  Trophy,
  Users,
  BookOpen,
  ArrowRight,
  ShieldCheck,
  Zap,
  Sparkles,
  ExternalLink,
  Layers,
  FileDown,
  FileUp,
} from 'lucide-react';
import { api } from '../services/api';
import { connectionManager } from '../services/connectionManager';
import {
  QuestionSet,
  Question,
  CompetitionHistoryItem,
  SyncQuestionSetsBundle,
  SyncResultsBundle,
  ConnectionStatus,
} from '../types';

interface SyncManagerViewProps {
  onNotify?: (text: string, type: 'success' | 'error' | 'info') => void;
  onRefreshData?: () => void;
}

export const SyncManagerView: React.FC<SyncManagerViewProps> = ({
  onNotify,
  onRefreshData,
}) => {
  const [status, setStatus] = useState<ConnectionStatus>(connectionManager.getStatus());
  const [cloudUrlInput, setCloudUrlInput] = useState<string>(status.onlineServerUrl);
  const [isSyncingDown, setIsSyncingDown] = useState<boolean>(false);
  const [isSyncingUp, setIsSyncingUp] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Local Data Overview
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [historyItems, setHistoryItems] = useState<CompetitionHistoryItem[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // File Inputs for 100% Offline Air-Gapped Transfer
  const bundleFileInputRef = useRef<HTMLInputElement>(null);
  const resultsFileInputRef = useRef<HTMLInputElement>(null);

  const fetchLocalData = async () => {
    try {
      setIsLoading(true);
      const [setsRes, qRes, histRes] = await Promise.all([
        api.getQuestionSets(),
        api.getQuestions(),
        api.getCompetitionHistory ? api.getCompetitionHistory() : Promise.resolve({ history: [] }),
      ]);
      setQuestionSets(setsRes.question_sets || []);
      setQuestions(qRes.questions || []);
      setHistoryItems(histRes.history || []);
      if (histRes.history && histRes.history.length > 0) {
        setSelectedQuizId(histRes.history[0].id);
      }
    } catch (err: any) {
      console.warn('Lỗi tải dữ liệu đồng bộ:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLocalData();
    const unsub = connectionManager.subscribe((s) => {
      setStatus(s);
      if (!cloudUrlInput) {
        setCloudUrlInput(s.onlineServerUrl);
      }
    });
    return () => unsub();
  }, []);

  // 1. Direct Sync: Cloud -> LAN (Download question sets)
  const handleDirectSyncDown = async () => {
    if (!cloudUrlInput) {
      onNotify?.('Vui lòng nhập địa chỉ máy chủ Cloud.', 'error');
      return;
    }
    setIsSyncingDown(true);
    setSyncMessage(null);
    try {
      const res = await api.syncCloudToLan(cloudUrlInput);
      if (res.success) {
        onNotify?.(res.message || 'Đồng bộ Cloud -> LAN thành công!', 'success');
        setSyncMessage(`✓ ${res.message}`);
        fetchLocalData();
        onRefreshData?.();
      } else {
        onNotify?.(res.message || 'Không thể đồng bộ', 'error');
      }
    } catch (err: any) {
      onNotify?.(err.message || 'Lỗi đồng bộ Cloud -> LAN', 'error');
      setSyncMessage(`✗ ${err.message}`);
    } finally {
      setIsSyncingDown(false);
    }
  };

  // 2. Direct Sync: LAN -> Cloud (Upload competition results)
  const handleDirectSyncUp = async () => {
    if (!cloudUrlInput) {
      onNotify?.('Vui lòng nhập địa chỉ máy chủ Cloud.', 'error');
      return;
    }
    setIsSyncingUp(true);
    setSyncMessage(null);
    try {
      const res = await api.syncLanToCloud(cloudUrlInput, selectedQuizId || undefined);
      if (res.success) {
        onNotify?.(res.message || 'Đồng bộ kết quả LAN -> Cloud thành công!', 'success');
        setSyncMessage(`✓ ${res.message}`);
      } else {
        onNotify?.(res.message || 'Không thể gửi kết quả lên Cloud', 'error');
      }
    } catch (err: any) {
      onNotify?.(err.message || 'Lỗi đồng bộ kết quả lên Cloud', 'error');
      setSyncMessage(`✗ ${err.message}`);
    } finally {
      setIsSyncingUp(false);
    }
  };

  // 3. Export Question Sets Bundle JSON (for offline USB transfer)
  const handleExportBundleFile = async () => {
    try {
      const bundle = await api.exportSyncBundle(status.activeServerMode, window.location.origin);
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(bundle, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `question_sets_bundle_${Date.now()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      onNotify?.('Đã xuất file gói bộ đề .json thành công!', 'success');
    } catch (err: any) {
      onNotify?.(`Lỗi xuất file: ${err.message}`, 'error');
    }
  };

  // 4. Import Question Sets Bundle JSON
  const handleImportBundleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const bundle = JSON.parse(text) as SyncQuestionSetsBundle;
        const res = await api.importSyncBundle(bundle, 'MERGE');
        if (res.success) {
          onNotify?.(res.message || 'Đã nạp gói bộ đề thành công!', 'success');
          fetchLocalData();
          onRefreshData?.();
        }
      } catch (err: any) {
        onNotify?.(`Lỗi nạp file gói bộ đề: ${err.message}`, 'error');
      } finally {
        if (bundleFileInputRef.current) bundleFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // 5. Export Results Bundle JSON
  const handleExportResultsFile = async () => {
    try {
      const bundle = await api.exportResultsBundle(selectedQuizId || undefined, status.activeServerMode);
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(bundle, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `quiz_results_${bundle.quizId}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      onNotify?.(`Đã xuất kết quả cuộc thi ${bundle.quizId} thành file .json!`, 'success');
    } catch (err: any) {
      onNotify?.(`Lỗi xuất file kết quả: ${err.message}`, 'error');
    }
  };

  // 6. Import Results Bundle JSON
  const handleImportResultsFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const bundle = JSON.parse(text) as SyncResultsBundle;
        const res = await api.importResultsBundle(bundle);
        if (res.success) {
          onNotify?.(res.message || 'Đã nạp kết quả cuộc thi thành công!', 'success');
          fetchLocalData();
        }
      } catch (err: any) {
        onNotify?.(`Lỗi nạp file kết quả: ${err.message}`, 'error');
      } finally {
        if (resultsFileInputRef.current) resultsFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner: Hybrid Synchronization Concept */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/80 to-slate-900 border border-indigo-700/40 rounded-2xl p-5 md:p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start space-x-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-600 flex items-center justify-center text-white font-black text-xl shadow-lg shadow-indigo-500/20 shrink-0">
              <RefreshCw className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-black text-white tracking-wide flex items-center space-x-2">
                <span>Trung tâm Đồng bộ Dữ liệu (Cloud ⟷ LAN)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-700 font-bold uppercase">
                  Hybrid Sync
                </span>
              </h2>
              <p className="text-slate-300 text-sm mt-1">
                Đồng bộ ngân hàng bộ đề từ Cloud xuống Local Server trước khi thi, và đẩy kết quả cuộc thi từ LAN lên Cloud sau khi kết thúc.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={fetchLocalData}
              disabled={isLoading}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Tải lại dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Global Sync Message Feedback */}
        {syncMessage && (
          <div className={`mt-4 p-3 rounded-xl border text-xs font-bold flex items-center space-x-2 ${
            syncMessage.startsWith('✓')
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
          }`}>
            {syncMessage.startsWith('✓') ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-rose-400" />}
            <span>{syncMessage}</span>
          </div>
        )}
      </div>

      {/* Cloud Server Target Input */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 md:p-6 space-y-3">
        <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
          <span>🌐 Địa chỉ máy chủ Cloud Server đích:</span>
          <span className="text-[11px] text-cyan-400 font-normal">Dùng cho đồng bộ trực tiếp 1-chạm</span>
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={cloudUrlInput}
            onChange={(e) => setCloudUrlInput(e.target.value)}
            placeholder="https://quiz.example.com"
            className="flex-1 bg-slate-950 border border-slate-700 text-white rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-cyan-500 font-mono"
          />
          <div className="flex items-center space-x-2 text-xs text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span>Cloud URL hiện tại</span>
          </div>
        </div>
      </div>

      {/* Two Column Sync Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SECTION 1: Cloud -> LAN (Đồng bộ bộ đề thi xuống Local) */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 md:p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/40 text-blue-400 flex items-center justify-center font-black">
                <DownloadCloud className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  1. Đồng bộ xuống LAN
                </h3>
                <span className="text-xs text-blue-400 font-medium">Cloud Server ➔ Local LAN Server</span>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Tải toàn bộ danh mục bộ đề thi, ngân hàng câu hỏi và cấu hình từ Cloud Server về máy chủ LAN để chuẩn bị thi offline.
            </p>

            {/* Current Sets Summary on This Server */}
            <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Số bộ đề hiện có:</span>
                <span className="font-bold text-white text-sm">{questionSets.length} bộ đề</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Tổng số câu hỏi:</span>
                <span className="font-bold text-cyan-400 text-sm">{questions.length} câu hỏi</span>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            {/* 1-Click Direct Sync Button */}
            <button
              onClick={handleDirectSyncDown}
              disabled={isSyncingDown}
              className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingDown ? 'animate-spin' : ''}`} />
              <span>{isSyncingDown ? 'Đang đồng bộ từ Cloud...' : 'Đồng bộ trực tiếp từ Cloud Server'}</span>
            </button>

            {/* Offline File Fallbacks */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={handleExportBundleFile}
                className="py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-blue-400" />
                <span>Xuất file gói đề (.json)</span>
              </button>

              <label className="py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors cursor-pointer text-center">
                <FileUp className="w-3.5 h-3.5 text-emerald-400" />
                <span>Nạp file gói đề (.json)</span>
                <input
                  ref={bundleFileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportBundleFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        {/* SECTION 2: LAN -> Cloud (Đồng bộ kết quả cuộc thi lên Cloud) */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 md:p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center font-black">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  2. Đồng bộ kết quả lên Cloud
                </h3>
                <span className="text-xs text-emerald-400 font-medium">Local LAN Server ➔ Cloud Server</span>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Sau khi cuộc thi mạng nội bộ kết thúc, đẩy toàn bộ dữ liệu điểm số, thời gian làm bài và bảng xếp hạng lên Cloud Server với mã <code>quizId</code> chống trùng lặp.
            </p>

            {/* Select specific history item if multiple */}
            <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2 text-xs">
              <label className="block text-[11px] font-bold text-slate-400 uppercase">
                Chọn kết quả cuộc thi cần đồng bộ:
              </label>
              {historyItems.length > 0 ? (
                <select
                  value={selectedQuizId}
                  onChange={(e) => setSelectedQuizId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-white rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-emerald-500"
                >
                  {historyItems.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.competition_name || 'Cuộc thi'} - {h.set_name || 'Bộ đề'} ({new Date(h.completed_at_iso).toLocaleString('vi-VN')})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-slate-400 text-[11px] py-1">
                  Đồng bộ phiên thi hiện tại (hoặc phiên vừa hoàn thành trên hệ thống).
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3 pt-2">
            {/* 1-Click Upload Button */}
            <button
              onClick={handleDirectSyncUp}
              disabled={isSyncingUp}
              className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/20 transition-all disabled:opacity-50"
            >
              <UploadCloud className={`w-4 h-4 ${isSyncingUp ? 'animate-spin' : ''}`} />
              <span>{isSyncingUp ? 'Đang gửi kết quả lên Cloud...' : 'Đẩy kết quả lên Cloud Server'}</span>
            </button>

            {/* Offline File Fallbacks */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={handleExportResultsFile}
                className="py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-emerald-400" />
                <span>Xuất file kết quả (.json)</span>
              </button>

              <label className="py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors cursor-pointer text-center">
                <FileUp className="w-3.5 h-3.5 text-cyan-400" />
                <span>Nạp file kết quả (.json)</span>
                <input
                  ref={resultsFileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportResultsFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

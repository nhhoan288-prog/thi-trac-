import React, { useState, useMemo } from 'react';
import {
  ShieldAlert,
  Shield,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Unlock,
  Trash2,
  RefreshCw,
  Search,
  Filter,
  Maximize,
  Copy,
  Clock,
  Eye,
  Sliders,
  AlertCircle,
  ExternalLink,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import {
  AntiCheatLog,
  AntiCheatSettings,
  TeamAntiCheatStats,
  AntiCheatRiskLevel,
  AntiCheatEventType,
} from '../types';
import { api } from '../services/api';

interface AntiCheatMonitorViewProps {
  summary: {
    teamsStats: TeamAntiCheatStats[];
    totalIncidents: number;
    highRiskCount: number;
    focusLostCount: number;
    fullscreenExitCount: number;
    possibleAiCount: number;
    confirmedAiCount: number;
    copyPasteCount: number;
    settings: AntiCheatSettings;
  } | null;
  logs: AntiCheatLog[];
  onRefresh: () => void;
  onShowToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  selectedTeamId?: string | null;
  onSelectTeamId: (teamId: string | null) => void;
}

export const AntiCheatMonitorView: React.FC<AntiCheatMonitorViewProps> = ({
  summary,
  logs,
  onRefresh,
  onShowToast,
  selectedTeamId,
  onSelectTeamId,
}) => {
  const [filterTeam, setFilterTeam] = useState<string>('ALL');
  const [filterLevel, setFilterLevel] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [settingsForm, setSettingsForm] = useState<Partial<AntiCheatSettings>>({});
  const [isUpdatingSettings, setIsUpdatingSettings] = useState<boolean>(false);

  // Selected Team Details
  const selectedTeamStats = useMemo(() => {
    if (!selectedTeamId || !summary?.teamsStats) return null;
    return summary.teamsStats.find(
      (t) => t.team_id.toLowerCase() === selectedTeamId.toLowerCase()
    );
  }, [selectedTeamId, summary?.teamsStats]);

  const selectedTeamLogs = useMemo(() => {
    if (!selectedTeamId || !logs) return [];
    return logs.filter(
      (l) => l.team_id.toLowerCase() === selectedTeamId.toLowerCase()
    );
  }, [selectedTeamId, logs]);

  // Filtered Logs for Audit Feed
  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (filterTeam !== 'ALL' && l.team_id.toLowerCase() !== filterTeam.toLowerCase()) {
        return false;
      }
      if (filterLevel !== 'ALL' && l.risk_level !== filterLevel) {
        return false;
      }
      if (filterType !== 'ALL' && l.event_type !== filterType) {
        return false;
      }
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const matchTeam = l.display_name.toLowerCase().includes(query) || l.team_id.toLowerCase().includes(query);
        const matchDesc = l.description.toLowerCase().includes(query);
        if (!matchTeam && !matchDesc) return false;
      }
      return true;
    });
  }, [logs, filterTeam, filterLevel, filterType, searchQuery]);

  // Actions: Lock / Unlock Team
  const handleToggleLock = async (teamId: string, currentLocked: boolean) => {
    try {
      const res = await api.lockTeamAntiCheat(
        teamId,
        !currentLocked,
        !currentLocked ? 'Admin đã chủ động khóa bài thi do phát hiện dấu hiệu vi phạm' : undefined
      );
      if (res.success) {
        onShowToast(
          `Đã ${!currentLocked ? 'khóa bài thi' : 'mở khóa'} cho đội ${teamId}`,
          !currentLocked ? 'error' : 'success'
        );
        onRefresh();
      }
    } catch (err: any) {
      onShowToast(err.message || 'Lỗi thay đổi trạng thái khóa', 'error');
    }
  };

  // Actions: Clear Team Violations
  const handleClearTeam = async (teamId: string) => {
    if (!window.confirm(`Bạn có chắc muốn xóa toàn bộ cờ vi phạm của đội ${teamId}?`)) return;
    try {
      const res = await api.clearTeamAntiCheat(teamId);
      if (res.success) {
        onShowToast(`Đã xóa cờ vi phạm của đội ${teamId}`, 'success');
        onRefresh();
      }
    } catch (err: any) {
      onShowToast(err.message || 'Lỗi xóa cờ vi phạm', 'error');
    }
  };

  // Actions: Clear All Anti-Cheat
  const handleClearAll = async () => {
    if (!window.confirm('Bạn có chắc muốn xóa TOÀN BỘ dữ liệu giám sát vi phạm của tất cả các đội?')) return;
    try {
      const res = await api.clearAllAntiCheat();
      if (res.success) {
        onShowToast('Đã xóa toàn bộ nhật ký vi phạm', 'success');
        onRefresh();
      }
    } catch (err: any) {
      onShowToast(err.message || 'Lỗi xóa dữ liệu', 'error');
    }
  };

  // Actions: Save Settings
  const handleOpenSettings = () => {
    if (summary?.settings) {
      setSettingsForm(summary.settings);
    }
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingSettings(true);
    try {
      await api.updateAntiCheatSettings(settingsForm);
      onShowToast('Đã lưu cấu hình giám sát Anti-Cheat', 'success');
      setShowSettingsModal(false);
      onRefresh();
    } catch (err: any) {
      onShowToast(err.message || 'Lỗi cập nhật cấu hình', 'error');
    } finally {
      setIsUpdatingSettings(false);
    }
  };

  const getRiskBadge = (level: AntiCheatRiskLevel, isLocked?: boolean) => {
    if (isLocked) {
      return (
        <span className="px-2.5 py-1 rounded-lg bg-rose-950/80 border border-rose-500 text-rose-300 font-extrabold text-[11px] flex items-center gap-1">
          <Lock className="w-3 h-3 text-rose-400" />
          BỊ KHÓA THI
        </span>
      );
    }
    switch (level) {
      case 'CRITICAL':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-rose-950/80 border border-rose-500/80 text-rose-300 font-extrabold text-[11px] flex items-center gap-1 animate-pulse shadow-sm">
            <ShieldAlert className="w-3 h-3 text-rose-400" />
            NGUY CƠ CAO
          </span>
        );
      case 'WARNING':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-orange-950/80 border border-orange-500/80 text-orange-300 font-bold text-[11px] flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-orange-400" />
            CẢNH BÁO
          </span>
        );
      case 'SUSPICIOUS':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-amber-950/80 border border-amber-500/70 text-amber-300 font-bold text-[11px] flex items-center gap-1">
            <AlertCircle className="w-3 h-3 text-amber-400" />
            NGHI VẤN
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            AN TOÀN
          </span>
        );
    }
  };

  return (
    <div id="anti-cheat-monitor-view" className="space-y-6">
      {/* KPI METRIC CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {/* Total Incidents */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#091124]/90 to-[#060b18]/90 border border-slate-700/80 shadow-lg">
          <span className="text-[11px] text-slate-400 font-bold uppercase flex items-center gap-1">
            <Shield className="w-3.5 h-3.5 text-cyan-400" />
            Tổng sự kiện
          </span>
          <div className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">
            {summary?.totalIncidents || 0}
          </div>
        </div>

        {/* High Risk Teams */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#1c080e]/90 to-[#0c0406]/90 border border-rose-500/50 shadow-lg">
          <span className="text-[11px] text-rose-400 font-bold uppercase flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            Đội nguy cơ cao
          </span>
          <div className="text-2xl sm:text-3xl font-black text-rose-300 mt-1 font-mono">
            {summary?.highRiskCount || 0}
          </div>
        </div>

        {/* Focus Lost (Tab switch / Blur) */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#180f03]/90 to-[#0c0701]/90 border border-amber-500/40 shadow-lg">
          <span className="text-[11px] text-amber-400 font-bold uppercase flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            Rời màn hình
          </span>
          <div className="text-2xl sm:text-3xl font-black text-amber-300 mt-1 font-mono">
            {summary?.focusLostCount || 0}
          </div>
        </div>

        {/* Fullscreen Exit */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#08151f]/90 to-[#03090e]/90 border border-cyan-500/40 shadow-lg">
          <span className="text-[11px] text-cyan-400 font-bold uppercase flex items-center gap-1">
            <Maximize className="w-3.5 h-3.5 text-cyan-400" />
            Thoát Fullscreen
          </span>
          <div className="text-2xl sm:text-3xl font-black text-cyan-300 mt-1 font-mono">
            {summary?.fullscreenExitCount || 0}
          </div>
        </div>

        {/* Possible AI Usage */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#150a24]/90 to-[#0a0414]/90 border border-purple-500/40 shadow-lg">
          <span className="text-[11px] text-purple-400 font-bold uppercase flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            Nghi vấn AI
          </span>
          <div className="text-2xl sm:text-3xl font-black text-purple-300 mt-1 font-mono">
            {summary?.possibleAiCount || 0}
          </div>
        </div>

        {/* Copy / Paste Attempts */}
        <div className="p-4 rounded-2xl bg-gradient-to-b from-[#051811]/90 to-[#020a07]/90 border border-emerald-500/40 shadow-lg">
          <span className="text-[11px] text-emerald-400 font-bold uppercase flex items-center gap-1">
            <Copy className="w-3.5 h-3.5 text-emerald-400" />
            Sao chép câu hỏi
          </span>
          <div className="text-2xl sm:text-3xl font-black text-emerald-300 mt-1 font-mono">
            {summary?.copyPasteCount || 0}
          </div>
        </div>
      </div>

      {/* ACTION BAR & CONTROLS */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0a1329]/95 border border-slate-700/80 rounded-2xl p-4 shadow-lg backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center font-bold text-white shadow-md">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-black text-white leading-tight">
              TRUNG TÂM GIÁM SÁT AN NINH THI (ANTI-CHEAT PROCTORING)
            </h2>
            <p className="text-xs text-slate-400">
              Phát hiện gian lận tự động theo thời gian thực và thông báo trực tiếp về màn hình Admin
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleOpenSettings}
            className="px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all shadow cursor-pointer active:scale-95"
          >
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span>Cấu hình ngưỡng</span>
          </button>

          <button
            type="button"
            onClick={handleClearAll}
            className="px-3.5 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-1.5 transition-all shadow cursor-pointer active:scale-95"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa toàn bộ vi phạm</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 border border-slate-700 text-slate-300 hover:text-white transition-all cursor-pointer active:scale-95"
            title="Làm mới"
          >
            <RefreshCw className="w-4 h-4 text-cyan-400" />
          </button>
        </div>
      </div>

      {/* MAIN TWO-COLUMN SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT / MAIN: 20 TEAMS RISK OVERVIEW TABLE (7 COLUMNS ON LARGE) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-gradient-to-b from-[#0a1329]/95 to-[#060b18]/98 border border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl backdrop-blur-xl">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800">
              <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-cyan-400" />
                <span>BẢNG THEO DÕI NGUY CƠ 20 ĐỘI THI</span>
              </h3>
              <span className="text-xs font-mono font-bold text-slate-400">
                Sắp xếp theo Điểm rủi ro (Risk Score)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#070d1e] text-slate-300 uppercase text-[11px] font-bold tracking-wider">
                    <th className="py-3 px-3">Đội thi</th>
                    <th className="py-3 px-2 text-center">Mức độ rủi ro</th>
                    <th className="py-3 px-2 text-center" title="Điểm rủi ro tổng lũy kế">Risk Score</th>
                    <th className="py-3 px-2 text-center" title="Số lần rời màn hình thi">Rời MH</th>
                    <th className="py-3 px-2 text-center" title="Số lần cảnh báo đã gửi">Cảnh báo / Đã hiểu</th>
                    <th className="py-3 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(summary?.teamsStats || []).map((t) => {
                    const isSelected = selectedTeamId?.toLowerCase() === t.team_id.toLowerCase();

                    return (
                      <tr
                        key={t.team_id}
                        onClick={() => onSelectTeamId(t.team_id)}
                        className={`transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-950/40 border-l-4 border-l-cyan-400'
                            : t.risk_level === 'CRITICAL'
                            ? 'hover:bg-rose-950/20 bg-rose-950/10'
                            : t.risk_level === 'WARNING'
                            ? 'hover:bg-orange-950/20 bg-orange-950/5'
                            : 'hover:bg-slate-800/40'
                        }`}
                      >
                        {/* Team Name */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs text-white shadow-sm flex-shrink-0"
                              style={{ backgroundColor: t.avatar_color || '#3B82F6' }}
                            >
                              {t.team_id.replace(/\D/g, '') || t.team_id.substring(0, 2)}
                            </div>
                            <div>
                              <div className="font-bold text-white leading-tight flex items-center gap-1.5">
                                <span>{t.display_name}</span>
                                {t.is_locked && <Lock className="w-3 h-3 text-rose-400" />}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">{t.team_id}</div>
                            </div>
                          </div>
                        </td>

                        {/* Risk Level Badge */}
                        <td className="py-3 px-2 text-center">
                          {getRiskBadge(t.risk_level, t.is_locked)}
                        </td>

                        {/* Risk Score */}
                        <td className="py-3 px-2 text-center">
                          <span
                            className={`font-mono font-black text-sm ${
                              t.risk_score >= 80
                                ? 'text-rose-400'
                                : t.risk_score >= 50
                                ? 'text-orange-400'
                                : t.risk_score >= 20
                                ? 'text-amber-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {t.risk_score}
                          </span>
                        </td>

                        {/* Focus Lost Stats */}
                        <td className="py-3 px-2 text-center font-mono">
                          <span className={t.focus_lost_count > 0 ? 'text-amber-300 font-bold' : 'text-slate-500'}>
                            {t.focus_lost_count}
                          </span>
                          {t.total_away_seconds > 0 && (
                            <span className="text-[10px] text-slate-400 block font-sans">
                              ({t.total_away_seconds}s)
                            </span>
                          )}
                        </td>

                        {/* Warnings / ACK count */}
                        <td className="py-3 px-2 text-center font-mono text-xs">
                          <span className="text-amber-400 font-bold">{t.total_warnings}</span>
                          <span className="text-slate-500"> / </span>
                          <span className="text-emerald-400 font-bold">{t.total_acknowledged}</span>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectTeamId(t.team_id)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 transition-all"
                              title="Xem chi tiết lịch sử"
                            >
                              <Eye className="w-3 h-3 text-cyan-400" />
                              <span className="hidden sm:inline">Chi tiết</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleLock(t.team_id, t.is_locked)}
                              className={`p-1.5 rounded-lg border transition-all ${
                                t.is_locked
                                  ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300 hover:bg-emerald-900'
                                  : 'bg-rose-950/80 border-rose-500/50 text-rose-300 hover:bg-rose-900'
                              }`}
                              title={t.is_locked ? 'Mở khóa thi' : 'Khóa quyền thi'}
                            >
                              {t.is_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                            </button>

                            {t.risk_score > 0 && (
                              <button
                                type="button"
                                onClick={() => handleClearTeam(t.team_id)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 border border-slate-700 transition-all"
                                title="Xóa cờ vi phạm của đội này"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* RIGHT: TEAM DETAIL DRAWER / AUDIT LOG FEED (5 COLUMNS) */}
        <div className="lg:col-span-5 space-y-4">
          {selectedTeamStats ? (
            <div className="bg-gradient-to-b from-[#0a1329]/95 to-[#060b18]/98 border border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl backdrop-blur-xl animate-in fade-in">
              <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm text-white shadow"
                    style={{ backgroundColor: selectedTeamStats.avatar_color || '#3B82F6' }}
                  >
                    {selectedTeamStats.team_id.replace(/\D/g, '')}
                  </div>
                  <div>
                    <h3 className="font-black text-white text-base leading-tight">
                      {selectedTeamStats.display_name}
                    </h3>
                    <div className="text-xs text-slate-400 font-mono">{selectedTeamStats.team_id}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectTeamId(null)}
                  className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded-lg bg-slate-800"
                >
                  Đóng
                </button>
              </div>

              {/* Team Risk Summary Row */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Risk Score</span>
                  <div className="text-lg font-black text-rose-400 font-mono mt-0.5">
                    {selectedTeamStats.risk_score}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Rời màn hình</span>
                  <div className="text-lg font-black text-amber-400 font-mono mt-0.5">
                    {selectedTeamStats.focus_lost_count} lần
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Xác nhận Đã hiểu</span>
                  <div className="text-lg font-black text-emerald-400 font-mono mt-0.5">
                    {selectedTeamStats.total_acknowledged}/{selectedTeamStats.total_warnings}
                  </div>
                </div>
              </div>

              {/* Chronological Team Incident Log */}
              <h4 className="text-xs font-black text-slate-300 uppercase tracking-wider mb-2.5 flex items-center justify-between">
                <span>Nhật ký vi phạm chi tiết</span>
                <span className="font-mono text-cyan-400 font-bold">{selectedTeamLogs.length} sự kiện</span>
              </h4>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1 custom-scrollbar">
                {selectedTeamLogs.length === 0 ? (
                  <div className="p-6 text-center text-slate-500 text-xs">
                    Không ghi nhận hành vi vi phạm nào từ đội thi này.
                  </div>
                ) : (
                  selectedTeamLogs.map((log) => {
                    const isAck = log.acknowledged;
                    return (
                      <div
                        key={log.id}
                        className={`p-3 rounded-xl border text-xs transition-all ${
                          log.risk_score_delta >= 25
                            ? 'bg-rose-950/40 border-rose-500/40 text-slate-200'
                            : log.risk_score_delta >= 10
                            ? 'bg-orange-950/30 border-orange-500/30 text-slate-200'
                            : 'bg-slate-900/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-400">
                              {new Date(log.timestamp_ms).toLocaleTimeString('vi-VN')}
                            </span>
                            {log.display_question_number && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-bold text-cyan-300">
                                Câu {log.display_question_number}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 font-mono font-bold">
                            <span className="text-rose-400">+{log.risk_score_delta}đ</span>
                            {isAck ? (
                              <span className="text-emerald-400 text-[10px] ml-1 flex items-center gap-0.5">
                                <CheckCircle2 className="w-3 h-3" />
                                Đã hiểu
                              </span>
                            ) : (
                              <span className="text-amber-400 text-[10px] ml-1">Chưa xác nhận</span>
                            )}
                          </div>
                        </div>

                        <p className="text-slate-300 text-xs leading-relaxed font-medium">
                          {log.description}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Action Buttons */}
              <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleLock(selectedTeamStats.team_id, selectedTeamStats.is_locked)}
                  className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                    selectedTeamStats.is_locked
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg'
                      : 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg'
                  }`}
                >
                  {selectedTeamStats.is_locked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Mở khóa cho đội</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Khóa bài thi đội này</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleClearTeam(selectedTeamStats.team_id)}
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-all"
                >
                  Xóa cờ
                </button>
              </div>
            </div>
          ) : (
            /* GENERAL AUDIT FEED (When no single team is selected) */
            <div className="bg-gradient-to-b from-[#0a1329]/95 to-[#060b18]/98 border border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800">
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <span>DÒNG SỰ KIỆN GIÁM SÁT TOÀN PHÒNG THI</span>
                </h3>
                <span className="font-mono text-xs font-bold text-cyan-400">
                  {filteredLogs.length} sự kiện
                </span>
              </div>

              {/* Filters toolbar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 transform -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm theo đội hoặc nội dung..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <select
                  value={filterLevel}
                  onChange={(e) => setFilterLevel(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300 focus:outline-none focus:border-cyan-400"
                >
                  <option value="ALL">Tất cả mức độ</option>
                  <option value="CRITICAL">Nguy cơ cao (CRITICAL)</option>
                  <option value="WARNING">Cảnh báo (WARNING)</option>
                  <option value="SUSPICIOUS">Nghi vấn (SUSPICIOUS)</option>
                </select>
              </div>

              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1 custom-scrollbar">
                {filteredLogs.length === 0 ? (
                  <div className="p-10 text-center text-slate-500 text-xs">
                    Không có sự kiện giám sát nào phù hợp bộ lọc.
                  </div>
                ) : (
                  filteredLogs.map((log) => {
                    const isCritical = log.risk_level === 'CRITICAL';
                    const isWarning = log.risk_level === 'WARNING';
                    const isSuspicious = log.risk_level === 'SUSPICIOUS';

                    return (
                      <div
                        key={log.id}
                        onClick={() => onSelectTeamId(log.team_id)}
                        className={`p-3 rounded-2xl border transition-all cursor-pointer hover:border-cyan-400 ${
                          isCritical
                            ? 'bg-rose-950/30 border-rose-500/40 hover:bg-rose-950/50'
                            : isWarning
                            ? 'bg-orange-950/20 border-orange-500/30 hover:bg-orange-950/40'
                            : isSuspicious
                            ? 'bg-amber-950/20 border-amber-500/30 hover:bg-amber-950/40'
                            : 'bg-slate-900/70 border-slate-800 hover:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="font-bold text-white text-xs px-2 py-0.5 rounded-md"
                              style={{ backgroundColor: '#1e293b' }}
                            >
                              {log.display_name}
                            </span>
                            {log.display_question_number && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-bold text-cyan-300">
                                Câu {log.display_question_number}
                              </span>
                            )}
                          </div>

                          <span className="font-mono text-[11px] font-bold text-slate-400">
                            {new Date(log.timestamp_ms).toLocaleTimeString('vi-VN')}
                          </span>
                        </div>

                        <p className="text-xs text-slate-300 font-medium leading-relaxed mb-1">
                          {log.description}
                        </p>

                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800/60">
                          <span className="font-mono text-rose-400 font-bold">
                            +{log.risk_score_delta}đ rủi ro
                          </span>
                          <span>{log.acknowledged ? '✓ Đội đã xác nhận' : '⚠️ Chưa xác nhận'}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SETTINGS MODAL */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-700 p-6 shadow-2xl text-slate-100 animate-in fade-in">
            <h3 className="text-lg font-black text-white flex items-center gap-2 mb-4">
              <Sliders className="w-5 h-5 text-cyan-400" />
              <span>CẤU HÌNH HỆ THỐNG GIÁM SÁT THI (ANTI-CHEAT)</span>
            </h3>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <label className="text-sm font-bold text-white block">Chế độ nghiêm ngặt (Strict Mode)</label>
                  <p className="text-xs text-slate-400">Bắt buộc khóa thao tác chuột phải, sao chép và DevTools</p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.strict_mode_enabled)}
                  onChange={(e) => setSettingsForm({ ...settingsForm, strict_mode_enabled: e.target.checked })}
                  className="w-5 h-5 accent-cyan-500 rounded cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <label className="text-sm font-bold text-white block">Tự động khóa khi vượt ngưỡng vi phạm</label>
                  <p className="text-xs text-slate-400">Tự động khóa bài thi nếu đội thi vượt quá giới hạn an toàn</p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.auto_lock_on_threshold)}
                  onChange={(e) => setSettingsForm({ ...settingsForm, auto_lock_on_threshold: e.target.checked })}
                  className="w-5 h-5 accent-rose-500 rounded cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Số lần vi phạm tối đa trước khi tự động khóa
                </label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={settingsForm.max_allowed_violations || 5}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, max_allowed_violations: parseInt(e.target.value, 10) || 5 })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Điểm rủi ro tối đa (Risk Score Threshold)
                </label>
                <input
                  type="number"
                  min="20"
                  max="200"
                  value={settingsForm.max_risk_score || 80}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, max_risk_score: parseInt(e.target.value, 10) || 80 })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white font-mono"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingSettings}
                  className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black shadow-lg shadow-cyan-500/25"
                >
                  {isUpdatingSettings ? 'Đang lưu...' : 'Lưu cấu hình'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

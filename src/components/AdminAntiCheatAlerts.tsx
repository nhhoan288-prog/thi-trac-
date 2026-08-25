import React from 'react';
import { ShieldAlert, AlertTriangle, CheckCircle2, Shield, X, ArrowRight, Volume2, VolumeX, Eye } from 'lucide-react';
import { AntiCheatLog, TeamAntiCheatStats } from '../types';

export interface AdminAntiCheatToastItem {
  id: string;
  type: 'ALERT' | 'ACK';
  level: 'SUSPICIOUS' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  team_id: string;
  team_name: string;
  display_name: string;
  avatar_color?: string;
  title: string;
  description: string;
  question_number?: number;
  timestamp_ms: number;
  timeFormatted: string;
  log?: AntiCheatLog;
  stats?: TeamAntiCheatStats;
  isPersistent?: boolean;
}

interface AdminAntiCheatAlertsProps {
  alerts: AdminAntiCheatToastItem[];
  onDismiss: (id: string) => void;
  onViewDetails: (teamId: string) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export const AdminAntiCheatAlerts: React.FC<AdminAntiCheatAlertsProps> = ({
  alerts,
  onDismiss,
  onViewDetails,
  soundEnabled,
  onToggleSound,
}) => {
  if (alerts.length === 0) return null;

  return (
    <div
      id="admin-anti-cheat-alerts-container"
      className="fixed top-20 right-4 sm:right-6 z-50 flex flex-col gap-3 max-w-sm sm:max-w-md w-full pointer-events-none select-none"
    >
      {alerts.map((item) => {
        const isCritical = item.level === 'CRITICAL';
        const isWarning = item.level === 'WARNING';
        const isSuspicious = item.level === 'SUSPICIOUS';
        const isSuccess = item.level === 'SUCCESS' || item.type === 'ACK';

        return (
          <div
            key={item.id}
            id={`admin-toast-${item.id}`}
            className={`pointer-events-auto w-full rounded-2xl p-4 sm:p-5 shadow-2xl backdrop-blur-2xl border transition-all duration-300 transform animate-in slide-in-from-right-5 relative overflow-hidden ${
              isCritical
                ? 'bg-slate-950/95 border-rose-500 text-slate-100 shadow-[0_0_40px_rgba(244,63,94,0.45)] ring-1 ring-rose-500/50'
                : isWarning
                ? 'bg-slate-950/95 border-orange-500 text-slate-100 shadow-[0_0_35px_rgba(249,115,22,0.35)] ring-1 ring-orange-500/40'
                : isSuspicious
                ? 'bg-slate-950/95 border-amber-400 text-slate-100 shadow-[0_0_30px_rgba(251,191,36,0.3)]'
                : 'bg-slate-950/95 border-emerald-500 text-slate-100 shadow-[0_0_30px_rgba(16,185,129,0.3)]'
            }`}
          >
            {/* Top glowing bar */}
            <div
              className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent ${
                isCritical
                  ? 'via-rose-500 animate-pulse'
                  : isWarning
                  ? 'via-orange-500'
                  : isSuspicious
                  ? 'via-amber-400'
                  : 'via-emerald-400'
              } to-transparent`}
            />

            {/* Header: Level Badge + Dismiss */}
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shadow-sm ${
                    isCritical
                      ? 'bg-rose-900/80 text-rose-300 border border-rose-500/70 animate-bounce'
                      : isWarning
                      ? 'bg-orange-900/80 text-orange-300 border border-orange-500/70'
                      : isSuspicious
                      ? 'bg-amber-900/80 text-amber-300 border border-amber-500/70'
                      : 'bg-emerald-900/80 text-emerald-300 border border-emerald-500/70'
                  }`}
                >
                  {isCritical ? (
                    <ShieldAlert className="w-4 h-4 text-rose-300" />
                  ) : isWarning ? (
                    <AlertTriangle className="w-4 h-4 text-orange-300" />
                  ) : isSuspicious ? (
                    <AlertTriangle className="w-4 h-4 text-amber-300" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  )}
                </span>

                <span
                  className={`text-xs font-black uppercase tracking-wider ${
                    isCritical
                      ? 'text-rose-400'
                      : isWarning
                      ? 'text-orange-400'
                      : isSuspicious
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {item.title}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleSound}
                  className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
                  title={soundEnabled ? 'Đang bật chuông cảnh báo' : 'Đã tắt chuông cảnh báo'}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onDismiss(item.id)}
                  className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                  title="Đóng thông báo này"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Team Identity */}
            <div className="flex items-center gap-2 mb-1.5">
              <span
                className="w-3 h-3 rounded-full flex-shrink-0"
                style={{ backgroundColor: item.avatar_color || '#3B82F6' }}
              />
              <span className="font-black text-base sm:text-lg text-white leading-snug">
                {item.display_name}
              </span>
              <span className="text-xs font-mono font-bold text-slate-400 bg-slate-900/80 px-2 py-0.5 rounded-md border border-slate-800">
                {item.team_id}
              </span>
            </div>

            {/* Event Description */}
            <p className="text-xs sm:text-sm text-slate-300 font-medium leading-relaxed mb-3">
              {item.description}
            </p>

            {/* Metadata Footer: Question + Timestamp */}
            <div className="flex items-center justify-between text-[11px] text-slate-400 pb-3 mb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2">
                {item.question_number ? (
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-bold text-cyan-300">
                    Câu {item.question_number}
                  </span>
                ) : (
                  <span className="font-semibold text-slate-400">Màn hình thi</span>
                )}
                <span>•</span>
                <span className="font-mono text-slate-300 font-bold">{item.timeFormatted}</span>
              </div>

              <div className="text-[10px] text-slate-400 italic">
                {isSuccess ? '✓ Đã xác nhận' : '⚠️ Đã ghi nhận'}
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onViewDetails(item.team_id)}
                className={`w-full py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  isCritical
                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/50'
                    : isWarning
                    ? 'bg-orange-600 hover:bg-orange-500 text-white shadow-lg shadow-orange-900/50'
                    : isSuspicious
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-900/50'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>XEM CHI TIẾT & NHẬT KÝ</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

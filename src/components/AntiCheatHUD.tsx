import React from 'react';
import { Shield, ShieldAlert, Maximize, Minimize, AlertCircle } from 'lucide-react';
import { TeamAntiCheatStats } from '../types';

interface AntiCheatHUDProps {
  stats: TeamAntiCheatStats | null;
  warningCount: number;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const AntiCheatHUD: React.FC<AntiCheatHUDProps> = ({
  stats,
  warningCount,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const riskLevel = stats?.risk_level || 'NORMAL';
  const isLocked = stats?.is_locked;

  // Determine badge styling based on risk level
  const getBadgeStyle = () => {
    if (isLocked) {
      return {
        bg: 'bg-rose-950/80 border-rose-500 text-rose-400',
        dot: 'bg-rose-500 animate-ping',
        text: 'Bị khóa thi',
      };
    }
    switch (riskLevel) {
      case 'CRITICAL':
        return {
          bg: 'bg-rose-950/80 border-rose-500/80 text-rose-300',
          dot: 'bg-rose-400 animate-pulse',
          text: 'Nguy cơ cao',
        };
      case 'WARNING':
        return {
          bg: 'bg-orange-950/80 border-orange-500/70 text-orange-300',
          dot: 'bg-orange-400',
          text: `Cảnh báo (${warningCount})`,
        };
      case 'SUSPICIOUS':
        return {
          bg: 'bg-amber-950/80 border-amber-500/60 text-amber-300',
          dot: 'bg-amber-400',
          text: `Nghi vấn (${warningCount})`,
        };
      default:
        return {
          bg: 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300',
          dot: 'bg-emerald-400',
          text: 'Giám sát an toàn',
        };
    }
  };

  const badge = getBadgeStyle();

  return (
    <div id="anti-cheat-hud-status" className="flex items-center gap-2">
      {/* Anti-Cheat Status Chip */}
      <div
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-sm backdrop-blur-md transition-colors ${badge.bg}`}
        title="Hệ thống giám sát thi tự động Anti-Cheat đang hoạt động"
      >
        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
        <Shield className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Anti-Cheat:</span>
        <span>{badge.text}</span>
      </div>

      {/* Fullscreen Toggle Button */}
      <button
        type="button"
        onClick={onToggleFullscreen}
        className={`p-2 rounded-xl border transition-all text-xs flex items-center gap-1.5 cursor-pointer ${
          isFullscreen
            ? 'bg-slate-900/80 border-slate-700 text-slate-300 hover:text-white hover:border-cyan-400'
            : 'bg-cyan-950/80 border-cyan-500/60 text-cyan-300 hover:bg-cyan-900/80 shadow-[0_0_10px_rgba(6,182,212,0.25)] animate-pulse'
        }`}
        title={isFullscreen ? 'Thoát toàn màn hình' : 'Mở toàn màn hình để làm bài'}
      >
        {isFullscreen ? (
          <>
            <Minimize className="w-3.5 h-3.5" />
            <span className="hidden md:inline font-bold">Thu nhỏ</span>
          </>
        ) : (
          <>
            <Maximize className="w-3.5 h-3.5" />
            <span className="hidden md:inline font-bold">Toàn màn hình</span>
          </>
        )}
      </button>
    </div>
  );
};

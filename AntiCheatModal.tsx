import React from 'react';
import { ShieldAlert, AlertTriangle, Maximize, CheckCircle2, Shield } from 'lucide-react';
import { AntiCheatModalData } from '../hooks/useAntiCheat';

interface AntiCheatModalProps {
  data: AntiCheatModalData | null;
  onAcknowledge: () => void;
  teamName?: string;
  teamId?: string;
}

export const AntiCheatModal: React.FC<AntiCheatModalProps> = ({
  data,
  onAcknowledge,
  teamName,
  teamId,
}) => {
  if (!data) return null;

  const isSevere = data.warningCount > 1;
  const isFullscreen = Boolean(data.isFullscreenRequired);

  return (
    <div
      id="anti-cheat-warning-modal"
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xl flex items-center justify-center p-4 sm:p-6 select-none animate-in fade-in duration-200"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        className={`w-full max-w-lg rounded-3xl p-6 sm:p-8 text-center relative overflow-hidden backdrop-blur-2xl transition-all duration-300 ${
          isSevere
            ? 'bg-slate-900/95 border-2 border-rose-500 shadow-[0_0_80px_rgba(244,63,94,0.4)]'
            : isFullscreen
            ? 'bg-slate-900/95 border-2 border-amber-500 shadow-[0_0_80px_rgba(245,158,11,0.35)]'
            : 'bg-slate-900/95 border-2 border-amber-400 shadow-[0_0_60px_rgba(251,191,36,0.3)]'
        }`}
      >
        {/* Top glowing edge */}
        <div
          className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent ${
            isSevere ? 'via-rose-500' : isFullscreen ? 'via-amber-500' : 'via-amber-400'
          } to-transparent`}
        />

        {/* Ambient background glows */}
        <div
          className={`absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl opacity-30 ${
            isSevere ? 'bg-rose-500' : 'bg-amber-500'
          }`}
        />
        <div
          className={`absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl opacity-20 ${
            isSevere ? 'bg-rose-600' : 'bg-amber-600'
          }`}
        />

        {/* Header Icon with pulse animation */}
        <div className="relative mb-6">
          <div
            className={`w-20 h-20 rounded-3xl mx-auto flex items-center justify-center border-2 transition-transform transform ${
              isSevere
                ? 'bg-rose-950/80 border-rose-500/80 text-rose-400 shadow-[0_0_30px_rgba(244,63,94,0.5)] animate-bounce'
                : isFullscreen
                ? 'bg-amber-950/80 border-amber-500/80 text-amber-300 shadow-[0_0_30px_rgba(245,158,11,0.4)]'
                : 'bg-amber-950/80 border-amber-400/80 text-amber-300 shadow-[0_0_30px_rgba(251,191,36,0.4)]'
            }`}
          >
            {isFullscreen ? (
              <Maximize className="w-10 h-10" />
            ) : isSevere ? (
              <ShieldAlert className="w-10 h-10" />
            ) : (
              <AlertTriangle className="w-10 h-10" />
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-950/80 border border-slate-800 text-[11px] font-bold text-slate-300 mt-4 shadow-sm">
            <Shield className="w-3.5 h-3.5 text-cyan-400" />
            <span>HỆ THỐNG GIÁM SÁT THI TRỰC TUYẾN</span>
            {data.warningCount > 0 && (
              <span className={`ml-1 font-extrabold ${isSevere ? 'text-rose-400' : 'text-amber-400'}`}>
                (Lần {data.warningCount})
              </span>
            )}
          </div>
        </div>

        {/* Modal Title */}
        <h2
          className={`text-2xl sm:text-3xl font-black tracking-tight mb-3 drop-shadow-md ${
            isSevere ? 'text-rose-400' : isFullscreen ? 'text-amber-300' : 'text-amber-400'
          }`}
        >
          {data.title}
        </h2>

        {/* Team Identification */}
        {teamName && (
          <p className="text-xs font-semibold text-slate-400 mb-4">
            Đội thi: <span className="text-white font-bold">{teamName}</span>{' '}
            {teamId && <span className="font-mono text-cyan-400">({teamId})</span>}
          </p>
        )}

        {/* Modal Warning Body Text */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 sm:p-5 mb-6 text-left shadow-inner">
          {data.message.split('\n').map((line, idx) => (
            <p
              key={idx}
              className={`text-sm leading-relaxed mb-2 last:mb-0 ${
                idx === 0
                  ? 'text-white font-bold'
                  : 'text-slate-300 font-medium'
              }`}
            >
              {line}
            </p>
          ))}

          <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Thời gian & bài làm vẫn đang được bảo toàn
            </span>
            <span className="font-mono text-slate-500">Mã: {data.eventType}</span>
          </div>
        </div>

        {/* Big Acknowledge Button */}
        <button
          id="btn-anti-cheat-acknowledge"
          type="button"
          onClick={onAcknowledge}
          className={`w-full py-4 px-6 rounded-2xl font-black text-base sm:text-lg tracking-wide uppercase shadow-2xl transition-all transform active:scale-98 cursor-pointer flex items-center justify-center gap-3 ${
            isSevere
              ? 'bg-gradient-to-r from-rose-600 via-rose-500 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white shadow-[0_0_35px_rgba(244,63,94,0.5)]'
              : 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 shadow-[0_0_35px_rgba(251,191,36,0.45)]'
          }`}
        >
          <span>{data.buttonText || 'ĐÃ HIỂU VÀ TIẾP TỤC'}</span>
        </button>

        <p className="text-[11px] text-slate-500 mt-3">
          Nhấn nút để xác nhận bạn đã đọc cảnh báo và tiếp tục làm bài thi bình thường.
        </p>
      </div>
    </div>
  );
};

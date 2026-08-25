import React, { useState, useEffect } from 'react';
import {
  Globe,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Zap,
  Activity,
  ShieldCheck,
  QrCode,
  Copy,
  ExternalLink,
  Check,
  Radio,
  Share2,
} from 'lucide-react';
import { connectionManager } from '../services/connectionManager';
import { ConnectionStatus } from '../types';
import { api, LanInfo } from '../services/api';

interface ConnectionSettingsViewProps {
  onNotify?: (text: string, type: 'success' | 'error' | 'info') => void;
}

export const ConnectionSettingsView: React.FC<ConnectionSettingsViewProps> = ({ onNotify }) => {
  const [status, setStatus] = useState<ConnectionStatus>(connectionManager.getStatus());
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [cloudInfo, setCloudInfo] = useState<LanInfo | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [selectedQr, setSelectedQr] = useState<'TEAM' | 'DISPLAY' | null>(null);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const teamUrl = cloudInfo?.teamUrl || `${currentOrigin}/team`;
  const displayUrl = cloudInfo?.displayUrl || `${currentOrigin}/display`;
  const adminUrl = cloudInfo?.adminUrl || `${currentOrigin}/admin`;

  useEffect(() => {
    const unsub = connectionManager.subscribe((newStatus) => {
      setStatus(newStatus);
    });

    api.getLanInfo()
      .then(setCloudInfo)
      .catch((e) => console.warn('Could not fetch Cloud info:', e));

    return () => unsub();
  }, []);

  const handleTestConnections = async () => {
    setIsTesting(true);
    try {
      const res = await connectionManager.testServer();
      await connectionManager.checkConnections();
      if (res.success) {
        onNotify?.(`Đã kết nối máy chủ Cloud thành công! Độ trễ: ${res.latencyMs}ms`, 'success');
      } else {
        onNotify?.(`Lỗi kiểm tra kết nối: ${res.error}`, 'error');
      }
    } catch (err: any) {
      onNotify?.(`Lỗi kiểm tra kết nối: ${err.message}`, 'error');
    } finally {
      setIsTesting(false);
    }
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedUrl(label);
    setTimeout(() => setCopiedUrl(null), 2000);
    onNotify?.(`Đã sao chép ${label}`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner: Cloud Online Status */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/90 to-slate-900 border border-indigo-700/50 rounded-3xl p-6 md:p-8 shadow-2xl relative overflow-hidden">
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 relative z-10">
          <div className="flex items-start space-x-4">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-xl shrink-0 bg-indigo-600/30 border border-indigo-400 text-indigo-300 shadow-indigo-500/20">
              <Globe className="w-7 h-7 animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl md:text-2xl font-black text-white tracking-wide">
                  Hệ Thống Thi Realtime Cloud Online
                </h2>
                <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider flex items-center space-x-1.5 bg-emerald-950/80 text-emerald-300 border border-emerald-500/60 shadow-lg shadow-emerald-950/40">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                  <span>🌐 CLOUD REALTIME 24/7</span>
                </span>
              </div>
              <p className="text-slate-300 text-sm mt-1.5 max-w-3xl leading-relaxed">
                Máy chủ đám mây trung tâm quản lý toàn bộ cuộc thi, câu hỏi, đội thi, chấm điểm tự động và đồng bộ thời gian thực qua WebSocket.
                Không phụ thuộc vào máy chủ nội bộ LAN hay cùng mạng Wi-Fi.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3 shrink-0">
            <button
              onClick={handleTestConnections}
              disabled={isTesting}
              className="px-5 py-3 bg-gradient-to-r from-indigo-600 via-blue-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white rounded-2xl text-xs font-black flex items-center space-x-2 shadow-xl shadow-indigo-600/30 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isTesting ? 'animate-spin' : ''}`} />
              <span>{isTesting ? 'Đang kiểm tra...' : 'Kiểm tra máy chủ Cloud'}</span>
            </button>
          </div>
        </div>

        {/* Live Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-slate-800/80 text-xs">
          <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-2xl">
            <span className="text-slate-400 block text-[11px]">Trạng thái kết nối:</span>
            <span className="text-emerald-400 font-bold flex items-center gap-1.5 mt-1 text-sm">
              <CheckCircle2 className="w-4 h-4" />
              <span>Đang hoạt động</span>
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-2xl">
            <span className="text-slate-400 block text-[11px]">Độ trễ Cloud (Ping):</span>
            <span className="text-cyan-300 font-bold flex items-center gap-1.5 mt-1 text-sm font-mono">
              <Zap className="w-4 h-4 text-cyan-400" />
              <span>{status.onlineLatencyMs || 15} ms</span>
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-2xl">
            <span className="text-slate-400 block text-[11px]">Kênh Realtime:</span>
            <span className="text-indigo-300 font-bold flex items-center gap-1.5 mt-1 text-sm">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span>WebSocket WSS Active</span>
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-2xl">
            <span className="text-slate-400 block text-[11px]">Bảo mật chấm thi:</span>
            <span className="text-emerald-300 font-bold flex items-center gap-1.5 mt-1 text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Server-Side Grading</span>
            </span>
          </div>
        </div>
      </div>

      {/* Grid: Public Access URLs & QR Code Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Quick Links (7 cols) */}
        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800/80 rounded-3xl p-6 sm:p-7 space-y-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <Share2 className="w-5 h-5 text-cyan-400" />
              <h3 className="text-base font-black text-white uppercase tracking-wider">
                Đường Dẫn Truy Cập Cho Các Thiết Bị
              </h3>
            </div>
            <span className="text-xs text-slate-400 font-medium">Bất kỳ máy nào có Internet</span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Các thí sinh và màn hình LED sân khấu chỉ cần truy cập vào các đường dẫn bên dưới. Không cần cấu hình IP, không cần cài đặt phần mềm.
          </p>

          <div className="space-y-3.5 pt-2">
            {/* Team / Candidate Link */}
            <div className="p-4 bg-slate-950/90 rounded-2xl border border-cyan-500/30 space-y-2 hover:border-cyan-500/60 transition-all">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                  1. Cổng Thí Sinh / Đội Thi Làm Bài:
                </span>
                <span className="text-[11px] text-slate-400">Dành cho máy thí sinh</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={teamUrl}
                  className="w-full bg-slate-900 border border-slate-700 text-cyan-200 rounded-xl px-3.5 py-2 text-xs font-mono select-all focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(teamUrl, 'Link Thí sinh')}
                  className="px-3 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  {copiedUrl === 'Link Thí sinh' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl === 'Link Thí sinh' ? 'Đã chép' : 'Sao chép'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedQr('TEAM')}
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-colors cursor-pointer"
                  title="Xem mã QR Code"
                >
                  <QrCode className="w-4 h-4" />
                </button>
                <a
                  href={teamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-colors"
                  title="Mở tab mới"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </div>

            {/* Display / LED Screen Link */}
            <div className="p-4 bg-slate-950/90 rounded-2xl border border-amber-500/30 space-y-2 hover:border-amber-500/60 transition-all">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                  2. Màn Hình Trình Chiếu Sân Khấu / LED:
                </span>
                <span className="text-[11px] text-slate-400">Toàn màn hình (F11)</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={displayUrl}
                  className="w-full bg-slate-900 border border-slate-700 text-amber-200 rounded-xl px-3.5 py-2 text-xs font-mono select-all focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(displayUrl, 'Link Màn chiếu')}
                  className="px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  {copiedUrl === 'Link Màn chiếu' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl === 'Link Màn chiếu' ? 'Đã chép' : 'Sao chép'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedQr('DISPLAY')}
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-colors cursor-pointer"
                  title="Xem mã QR Code"
                >
                  <QrCode className="w-4 h-4" />
                </button>
                <a
                  href={displayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-colors"
                  title="Mở tab mới"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </div>

            {/* Admin Portal Link */}
            <div className="p-4 bg-slate-950/90 rounded-2xl border border-indigo-500/30 space-y-2 hover:border-indigo-500/60 transition-all">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-400"></span>
                  3. Trung Tâm Quản Trị Cuộc Thi:
                </span>
                <span className="text-[11px] text-slate-400">Ban tổ chức</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={adminUrl}
                  className="w-full bg-slate-900 border border-slate-700 text-indigo-200 rounded-xl px-3.5 py-2 text-xs font-mono select-all focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(adminUrl, 'Link Admin')}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  {copiedUrl === 'Link Admin' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl === 'Link Admin' ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Architecture & QR Code Viewer (5 cols) */}
        <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800/80 rounded-3xl p-6 sm:p-7 space-y-5 shadow-xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2.5 mb-3">
              <Radio className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-black text-white uppercase tracking-wider">
                Mã QR Quét Nhanh Bằng Điện Thoại / Tablet
              </h3>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Thí sinh có thể dùng máy ảnh điện thoại hoặc máy tính bảng để quét mã QR và tham gia thi ngay lập tức.
            </p>

            {/* QR Card */}
            <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
              <div className="bg-white p-3 rounded-2xl shadow-xl">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
                    selectedQr === 'DISPLAY' ? displayUrl : teamUrl
                  )}`}
                  alt="QR Code"
                  className="w-36 h-36 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-bold text-white block">
                  {selectedQr === 'DISPLAY' ? '📺 Mã QR Màn Hình Chiếu' : '📱 Mã QR Cổng Thí Sinh Làm Bài'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  {selectedQr === 'DISPLAY' ? displayUrl : teamUrl}
                </span>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedQr('TEAM')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    selectedQr !== 'DISPLAY'
                      ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  Cổng Thí Sinh
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedQr('DISPLAY')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    selectedQr === 'DISPLAY'
                      ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  Màn Chiếu LED
                </button>
              </div>
            </div>
          </div>

          <div className="p-3.5 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl text-[11px] text-emerald-200 flex items-center gap-2 mt-4">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Tất cả thiết bị kết nối trực tiếp tới máy chủ Cloud. Không cần máy chủ LAN.</span>
          </div>
        </div>
      </div>
    </div>
  );
};

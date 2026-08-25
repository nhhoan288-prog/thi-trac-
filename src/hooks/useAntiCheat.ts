import { useEffect, useRef, useState, useCallback } from 'react';
import { socket } from '../services/socket';
import { api } from '../services/api';
import { AntiCheatEventType, AntiCheatLog, TeamAntiCheatStats } from '../types';

export interface AntiCheatModalData {
  id: string;
  title: string;
  message: string;
  buttonText: string;
  warningCount: number;
  eventType: AntiCheatEventType;
  isFullscreenRequired?: boolean;
}

interface UseAntiCheatProps {
  teamId?: string;
  sessionId?: string;
  currentQuestionId?: string;
  displayQuestionNumber?: number;
  isActive: boolean;
  onLocked?: (reason: string) => void;
}

export function useAntiCheat({
  teamId,
  sessionId,
  currentQuestionId,
  displayQuestionNumber,
  isActive,
  onLocked,
}: UseAntiCheatProps) {
  const [activeWarning, setActiveWarning] = useState<AntiCheatModalData | null>(null);
  const [warningCount, setWarningCount] = useState<number>(0);
  const [stats, setStats] = useState<TeamAntiCheatStats | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(Boolean(document.fullscreenElement));

  const awayStartTimeRef = useRef<number | null>(null);
  const isAwayRef = useRef<boolean>(false);
  const lastCopyTimeRef = useRef<number | null>(null);
  const lastReportedTimeRef = useRef<Record<string, number>>({});
  const warningCountRef = useRef<number>(0);

  // Keep ref updated
  useEffect(() => {
    warningCountRef.current = warningCount;
  }, [warningCount]);

  // Request Fullscreen helper
  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch (err) {
      console.warn('Fullscreen request denied or not allowed by browser permissions:', err);
    }
  }, []);

  // Exit Fullscreen helper
  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {
      console.warn('Exit fullscreen error:', err);
    }
  }, []);

  // Report Anti-Cheat event helper
  const reportEvent = useCallback(
    async (
      eventType: AntiCheatEventType,
      options?: {
        duration_away_sec?: number;
        description?: string;
        metadata?: Record<string, any>;
        forceModal?: boolean;
      }
    ) => {
      if (!teamId || !isActive) return;

      const now = Date.now();
      const lastReported = lastReportedTimeRef.current[eventType] || 0;
      // Debounce fast duplicates of identical event within 800ms
      if (now - lastReported < 800) {
        return;
      }
      lastReportedTimeRef.current[eventType] = now;

      const durationAway = options?.duration_away_sec || 0;

      // Special AI Workflow Check:
      // If user copied question text recently (< 60s) AND just left the screen for > 1.5s
      let actualEventType = eventType;
      let extraDesc = options?.description || '';
      let isAiSuspicion = false;

      if (
        (eventType === 'WINDOW_BLUR' || eventType === 'TAB_SWITCH') &&
        lastCopyTimeRef.current &&
        now - lastCopyTimeRef.current < 60000 &&
        durationAway >= 1.5
      ) {
        actualEventType = 'POSSIBLE_AI_USAGE';
        extraDesc = `Đã sao chép nội dung câu hỏi và rời màn hình trong ${durationAway.toFixed(1)}s (dấu hiệu tìm kiếm hoặc sử dụng công cụ AI bên ngoài).`;
        isAiSuspicion = true;
      }

      // 1. Send via WebSocket for instant live alert
      socket.send('ANTI_CHEAT_EVENT', {
        team_id: teamId,
        session_id: sessionId,
        event_type: actualEventType,
        duration_away_sec: durationAway,
        question_id: currentQuestionId,
        display_question_number: displayQuestionNumber,
        description: extraDesc,
        metadata: {
          ...options?.metadata,
          userAgent: navigator.userAgent,
          screenResolution: `${window.screen.width}x${window.screen.height}`,
          viewportSize: `${window.innerWidth}x${window.innerHeight}`,
          hasCopiedRecently: Boolean(lastCopyTimeRef.current && now - lastCopyTimeRef.current < 60000),
          isAiSuspicion,
        },
      });

      // 2. Also send REST backup
      api
        .reportAntiCheatEvent({
          team_id: teamId,
          session_id: sessionId,
          event_type: actualEventType,
          duration_away_sec: durationAway,
          question_id: currentQuestionId,
          display_question_number: displayQuestionNumber,
          description: extraDesc,
          metadata: options?.metadata,
        })
        .then((res) => {
          if (res?.stats) {
            setStats(res.stats);
          }
          if (res?.autoLocked) {
            onLocked?.('Hệ thống đã tự động khóa quyền thi do phát hiện nhiều vi phạm nghiêm trọng.');
          }
        })
        .catch((err) => {
          console.error('Anti-cheat reporting backup error:', err);
        });

      // 3. Trigger Modal UI on Team Client
      const newCount = warningCountRef.current + 1;
      setWarningCount(newCount);

      const warningId = `warn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      if (actualEventType === 'FULLSCREEN_EXIT') {
        setActiveWarning({
          id: warningId,
          title: '⚠️ VUI LÒNG QUAY LẠI MÀN HÌNH THI',
          message: 'Bạn đã thoát khỏi chế độ toàn màn hình.\nVui lòng quay lại chế độ toàn màn hình để tiếp tục làm bài thi.',
          buttonText: 'ĐÃ HIỂU VÀ BẬT TOÀN MÀN HÌNH',
          warningCount: newCount,
          eventType: actualEventType,
          isFullscreenRequired: true,
        });
      } else if (newCount > 1) {
        setActiveWarning({
          id: warningId,
          title: '⚠️ CẢNH BÁO NGHIÊM TRỌNG',
          message: 'Hệ thống tiếp tục phát hiện hành vi rời khỏi màn hình thi hoặc thao tác bất thường.\nCác sự kiện bất thường đang được ghi nhận và báo cáo trực tiếp cho Ban Tổ chức.',
          buttonText: 'ĐÃ HIỂU VÀ TIẾP TỤC',
          warningCount: newCount,
          eventType: actualEventType,
        });
      } else {
        setActiveWarning({
          id: warningId,
          title: '⚠️ CẢNH BÁO',
          message: 'Hệ thống phát hiện bạn vừa rời khỏi màn hình thi.\nVui lòng không chuyển sang cửa sổ, tab hoặc ứng dụng khác trong quá trình thi.\nHành vi bất thường có thể được ghi nhận và báo cáo cho Ban Tổ chức.',
          buttonText: 'ĐÃ HIỂU',
          warningCount: newCount,
          eventType: actualEventType,
        });
      }
    },
    [teamId, sessionId, currentQuestionId, displayQuestionNumber, isActive, onLocked]
  );

  // Acknowledge Warning ("ĐÃ HIỂU")
  const acknowledgeWarning = useCallback(async () => {
    if (!activeWarning || !teamId) {
      setActiveWarning(null);
      return;
    }

    const currentWarn = activeWarning;

    // Send ACK via WebSocket
    socket.send('ANTI_CHEAT_WARNING_ACK', {
      team_id: teamId,
      warning_id: currentWarn.id,
      session_id: sessionId,
      question_id: currentQuestionId,
    });

    // Backup via REST
    api
      .acknowledgeAntiCheatWarning({
        team_id: teamId,
        warning_id: currentWarn.id,
        session_id: sessionId,
        question_id: currentQuestionId,
      })
      .then((res) => {
        if (res?.stats) {
          setStats(res.stats);
        }
      })
      .catch((err) => console.error('ACK backup error:', err));

    // Request fullscreen if required
    if (currentWarn.isFullscreenRequired) {
      try {
        await enterFullscreen();
      } catch (e) {
        // browser gesture handled
      }
    }

    // Close modal
    setActiveWarning(null);
  }, [activeWarning, teamId, sessionId, currentQuestionId, enterFullscreen]);

  // Set up event listeners when active
  useEffect(() => {
    if (!isActive || !teamId) return;

    // 1. Visibility change listener (Tab switch / App minimize)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        awayStartTimeRef.current = Date.now();
        isAwayRef.current = true;
      } else if (document.visibilityState === 'visible' && isAwayRef.current) {
        const awayDuration = awayStartTimeRef.current
          ? (Date.now() - awayStartTimeRef.current) / 1000
          : 0;
        isAwayRef.current = false;
        awayStartTimeRef.current = null;

        // Trigger violation if away > 0.5s
        if (awayDuration >= 0.5) {
          reportEvent('TAB_SWITCH', {
            duration_away_sec: awayDuration,
            description: `Thí sinh chuyển sang tab khác hoặc thu nhỏ trình duyệt trong ${awayDuration.toFixed(1)}s`,
          });
        }
      }
    };

    // 2. Window blur & focus listener (Switch window / Open another app / DevTools)
    const handleWindowBlur = () => {
      if (!isAwayRef.current) {
        awayStartTimeRef.current = Date.now();
        isAwayRef.current = true;
      }
    };

    const handleWindowFocus = () => {
      if (isAwayRef.current) {
        const awayDuration = awayStartTimeRef.current
          ? (Date.now() - awayStartTimeRef.current) / 1000
          : 0;
        isAwayRef.current = false;
        awayStartTimeRef.current = null;

        if (awayDuration >= 0.5) {
          reportEvent('WINDOW_BLUR', {
            duration_away_sec: awayDuration,
            description: `Cửa sổ làm bài mất tiêu điểm (chuyển sang ứng dụng khác) trong ${awayDuration.toFixed(1)}s`,
          });
        }
      }
    };

    // 3. Fullscreen change listener
    const handleFullscreenChange = () => {
      const isNowFullscreen = Boolean(document.fullscreenElement);
      setIsFullscreen(isNowFullscreen);

      if (!isNowFullscreen && isActive) {
        reportEvent('FULLSCREEN_EXIT', {
          description: 'Thí sinh đã thoát khỏi chế độ thi toàn màn hình (Fullscreen)',
        });
      }
    };

    // 4. Clipboard listeners (Copy question text / Paste)
    const handleCopy = (e: ClipboardEvent) => {
      lastCopyTimeRef.current = Date.now();
      reportEvent('QUESTION_COPIED', {
        description: 'Thí sinh thực hiện thao tác sao chép (Copy) nội dung trên màn hình thi',
      });
    };

    const handlePaste = (e: ClipboardEvent) => {
      reportEvent('PASTE_ATTEMPT', {
        description: 'Thí sinh thực hiện thao tác dán (Paste) nội dung vào màn hình thi',
      });
    };

    // 5. Context menu (Right click)
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      reportEvent('CONTEXT_MENU_ATTEMPT', {
        description: 'Thí sinh nhấp chuột phải (Context Menu) trong khu vực làm bài',
      });
    };

    // 6. Keyboard Shortcuts Prevention (F12, Ctrl+Shift+I, Ctrl+U, etc.)
    const handleKeyDown = (e: KeyboardEvent) => {
      // F12 or Ctrl+Shift+I / Ctrl+Shift+J / Ctrl+Shift+C (DevTools)
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c'))
      ) {
        e.preventDefault();
        reportEvent('DEVTOOLS_OPEN_ATTEMPT', {
          description: `Thí sinh bấm phím tắt mở công cụ phát triển Developer Tools (${e.key})`,
        });
        return;
      }

      // Ctrl+U (View Source)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U')) {
        e.preventDefault();
        reportEvent('SHORTCUT_BLOCKED', {
          description: 'Thí sinh bấm phím tắt xem mã nguồn Ctrl+U',
        });
        return;
      }

      // Alt+Tab / Win key attempt warning (captured where possible)
      if (e.altKey && e.key === 'Tab') {
        reportEvent('TAB_SWITCH', {
          description: 'Thí sinh bấm tổ hợp phím Alt+Tab để chuyển ứng dụng',
        });
      }
    };

    // 7. PageHide (Browser navigation away / tab closed)
    const handlePageHide = () => {
      reportEvent('VISIBILITY_HIDDEN', {
        description: 'Thí sinh đóng hoặc rời khỏi trang thi (pagehide)',
      });
    };

    // Attach listeners
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isActive, teamId, reportEvent]);

  // Load team anti-cheat stats on mount / team change
  useEffect(() => {
    if (teamId) {
      api
        .getTeamAntiCheatDetails(teamId)
        .then((res) => {
          if (res?.stats) {
            setStats(res.stats);
            setWarningCount(res.stats.total_warnings || 0);
          }
        })
        .catch((err) => console.warn('Could not load team anti-cheat stats:', err));
    }
  }, [teamId]);

  return {
    activeWarning,
    warningCount,
    stats,
    isFullscreen,
    enterFullscreen,
    exitFullscreen,
    acknowledgeWarning,
    reportEvent,
  };
}

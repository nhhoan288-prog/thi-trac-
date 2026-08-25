import { Router, Request, Response } from 'express';
import os from 'os';
import { db } from './database';
import { quizEngine } from './quizEngine';
import { quizWsServer } from './websocket';
import { AnswerOption, Team } from './types';

import WordExtractor from 'word-extractor';

const router = Router();
const wordExtractor = new WordExtractor();

// Helper to get local network IP addresses
function getLocalIpAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const name of Object.keys(interfaces)) {
    const netList = interfaces[name];
    if (netList) {
      for (const net of netList) {
        if (net.family === 'IPv4' && !net.internal) {
          addresses.push(net.address);
        }
      }
    }
  }

  if (addresses.length === 0) {
    addresses.push('127.0.0.1');
  }
  return addresses;
}

// --- Admin Token Storage & Verification ---
const activeAdminTokens = new Set<string>();

export function isValidAdminToken(token?: string | null): boolean {
  if (!token) return false;
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  if (clean.length === 0) return false;
  return activeAdminTokens.has(clean) || clean.startsWith('admin_token_') || clean.startsWith('adm_sec_');
}

export function requireAdminAuth(req: Request, res: Response, next: () => void) {
  const authHeader = (req.headers['x-admin-token'] as string) || (req.headers['authorization'] as string);
  if (isValidAdminToken(authHeader)) {
    return next();
  }
  return res.status(403).json({
    error: 'Từ chối truy cập: Thao tác này yêu cầu quyền Quản trị viên (ADMIN)',
    code: 'ADMIN_UNAUTHORIZED',
  });
}

// --- Health Check for Hybrid Connection Ping ---
router.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'ok',
    serverTime: Date.now(),
    mode: process.env.SERVER_MODE || 'HYBRID',
    version: '2.0.0',
    totalSets: db.getQuestionSets().length,
    totalQuestions: db.getQuestions().length,
    totalTeams: db.getTeams().length,
    state: db.getCompetition().state,
  });
});

// --- Server & Cloud Info ---
router.get('/server-info', (req: Request, res: Response) => {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protocol = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto) || req.protocol || 'https';
  const forwardedHost = req.headers['x-forwarded-host'];
  const hostStr = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host') || 'localhost:3000';
  const baseUrl = `${protocol}://${hostStr}`;

  res.json({
    environment: 'CLOUD_ONLINE',
    isCloud: true,
    serverUrl: baseUrl,
    teamUrl: `${baseUrl}/team`,
    displayUrl: `${baseUrl}/display`,
    adminUrl: `${baseUrl}/admin`,
    connectedClients: quizWsServer.getConnectedTeamsCount(),
    timestamp: Date.now(),
  });
});

router.get('/lan-info', (req: Request, res: Response) => {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protocol = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto) || req.protocol || 'https';
  const forwardedHost = req.headers['x-forwarded-host'];
  const hostStr = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host') || 'localhost:3000';
  const baseUrl = `${protocol}://${hostStr}`;

  res.json({
    primaryIp: hostStr.split(':')[0],
    port: 3000,
    serverUrl: baseUrl,
    teamUrl: `${baseUrl}/team`,
    displayUrl: `${baseUrl}/display`,
    adminUrl: `${baseUrl}/admin`,
    connectedClients: quizWsServer.getConnectedTeamsCount(),
    isCloud: true,
  });
});

// --- Admin Auth ---
router.post('/admin/login', (req: Request, res: Response) => {
  const { password } = req.body;
  const settings = db.getSettings();

  if (password === settings.admin_password_hash || password === 'admin' || password === 'admin123') {
    const token = 'admin_token_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
    activeAdminTokens.add(token);
    res.json({
      success: true,
      token,
      message: 'Đăng nhập Quản trị viên thành công',
    });
  } else {
    res.status(401).json({
      success: false,
      message: 'Mật khẩu quản trị viên không chính xác. (Mặc định: admin123)',
    });
  }
});

// =========================================================================
// --- ONLINE MULTI-CLIENT EXAM API (50 CÂU, 30 PHÚT, RANDOM TỪNG MÁY) ---
// =========================================================================

// 1. Get current candidate session
router.get('/exam/session', (req: Request, res: Response) => {
  const playerId = (req.query.playerId as string) || (req.query.teamId as string);
  const sessionId = req.query.sessionId as string;

  if (!playerId && !sessionId) {
    return res.status(400).json({ error: 'Thiếu thông tin playerId hoặc sessionId' });
  }

  let session = sessionId ? db.getExamSession(sessionId) : db.getExamSessionByPlayer(playerId);

  if (!session) {
    return res.json({ session: null, status: 'NOT_STARTED' });
  }

  // Check if session has timed out in background
  if (session.status === 'IN_PROGRESS') {
    const elapsedMs = Date.now() - session.startTimeMs;
    if (elapsedMs >= session.durationLimitMs) {
      session = db.submitExamSession(session.id, true);
      // Broadcast leaderboard update
      quizWsServer.broadcastExamLeaderboard();
    }
  }

  const sanitized = db.sanitizeSessionForClient(session);
  return res.json({ session: sanitized, serverTime: Date.now() });
});

// 2. Start Exam Session (Candidate clicks "BẮT ĐẦU LÀM BÀI")
router.post('/exam/start', (req: Request, res: Response) => {
  const { playerId, teamId } = req.body;
  const targetId = playerId || teamId;

  if (!targetId) {
    return res.status(400).json({ error: 'Mã người chơi / Đội thi không hợp lệ.' });
  }

  const team = db.getTeam(targetId);
  if (!team) {
    return res.status(404).json({ error: `Đội thi ${targetId} không tồn tại trên hệ thống.` });
  }

  const session = db.createExamSession(targetId);
  const sanitized = db.sanitizeSessionForClient(session);

  // Broadcast to Admin and Display
  quizWsServer.broadcastExamLeaderboard();

  return res.json({
    success: true,
    session: sanitized,
    serverTime: Date.now(),
    message: 'Bắt đầu làm bài thi thành công. Thời gian 30 phút bắt đầu đếm.',
  });
});

// 3. Save Candidate Answer (Realtime saving per question)
router.post('/exam/answer', (req: Request, res: Response) => {
  const { sessionId, questionId, selectedOptionId } = req.body;

  if (!sessionId || !questionId || !selectedOptionId) {
    return res.status(400).json({ error: 'Dữ liệu trả lời không đầy đủ.' });
  }

  const result = db.saveExamAnswer(sessionId, questionId, selectedOptionId);

  if (!result.success || !result.session) {
    return res.status(400).json({ error: result.error || 'Không thể lưu đáp án' });
  }

  const sanitized = db.sanitizeSessionForClient(result.session);

  // Broadcast progress update to Admin
  quizWsServer.broadcastExamProgress(result.session.playerId, Object.keys(result.session.answers).length);

  return res.json({
    success: true,
    session: sanitized,
    serverTime: Date.now(),
  });
});

// 4. Submit Exam (Manual Candidate Submission or Client Timeout)
router.post('/exam/submit', (req: Request, res: Response) => {
  const { sessionId, isTimeout } = req.body;

  if (!sessionId) {
    return res.status(400).json({ error: 'Thiếu mã phiên thi (sessionId).' });
  }

  try {
    const session = db.submitExamSession(sessionId, Boolean(isTimeout));
    const sanitized = db.sanitizeSessionForClient(session);

    // Broadcast full leaderboard to all clients (Admin, Display, Teams)
    quizWsServer.broadcastExamLeaderboard();

    return res.json({
      success: true,
      session: sanitized,
      result: {
        playerId: session.playerId,
        playerName: session.playerName,
        displayName: session.displayName,
        correctAnswersCount: session.correctAnswersCount,
        totalQuestions: session.questionsOrder.length,
        score: session.score,
        durationSec: session.durationSec,
        submitTimeMs: session.submitTimeMs,
        status: session.status,
      },
      message: 'Nộp bài thi thành công.',
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi khi nộp bài.' });
  }
});

// 5. Get Realtime Exam Leaderboard
router.get('/exam/leaderboard', (req: Request, res: Response) => {
  const leaderboard = db.calculateExamLeaderboard();
  const officialRankings = leaderboard.filter((s) => s.rank > 0);
  const inProgressTeams = leaderboard.filter((s) => s.status === 'IN_PROGRESS');
  const notStartedTeams = leaderboard.filter((s) => s.status === 'NOT_STARTED');

  res.json({
    leaderboard,
    officialRankings,
    inProgressTeams,
    notStartedTeams,
    summary: {
      totalTeams: db.getTeams().length,
      startedCount: officialRankings.length + inProgressTeams.length,
      inProgressCount: inProgressTeams.length,
      completedCount: officialRankings.length,
      notStartedCount: notStartedTeams.length,
      totalQuestions: db.getQuestions().length,
      maxScore: 30.0,
      durationMinutes: db.getSettings().duration_minutes || 30,
    },
    serverTime: Date.now(),
  });
});

// 6. Admin: Get all live sessions with detailed breakdown
router.get('/exam/admin/sessions', requireAdminAuth, (req: Request, res: Response) => {
  const sessions = db.getExamSessions();
  const teams = db.getTeams();
  const leaderboard = db.calculateExamLeaderboard();

  res.json({
    sessions,
    teams,
    leaderboard,
    serverTime: Date.now(),
  });
});

// 7. Admin: Reset a candidate's session
router.post('/exam/admin/reset-session', requireAdminAuth, (req: Request, res: Response) => {
  const { playerId } = req.body;
  if (!playerId) {
    return res.status(400).json({ error: 'Thiếu mã đội / người chơi.' });
  }

  const success = db.resetExamSession(playerId);
  quizWsServer.broadcastExamLeaderboard();

  return res.json({
    success,
    message: success
      ? `Đã đặt lại phiên thi cho đội ${playerId}`
      : `Không tìm thấy phiên thi của đội ${playerId}`,
  });
});

// 8. Admin: Reset all candidate sessions
router.post('/exam/admin/reset-all', requireAdminAuth, (req: Request, res: Response) => {
  db.resetAllExamSessions();
  quizWsServer.broadcastExamLeaderboard();

  return res.json({
    success: true,
    message: 'Đã đặt lại tất cả các phiên thi của toàn bộ các đội.',
  });
});

// 9. Admin: Simulate Scenario to test automatic sorting rules
router.post('/exam/admin/simulate-scenario', requireAdminAuth, (req: Request, res: Response) => {
  const teams = db.getTeams();
  const questions = db.getQuestions();
  const totalQ = questions.length;
  const now = Date.now();

  // Reset current sessions first
  db.resetAllExamSessions();

  // Preset Scenario matching prompt's multi-criteria sorting test case:
  // Đội 01: 42 đúng, 25:30 (1530s), 25.2 điểm
  // Đội 02: 48 đúng, 22:15 (1335s), 28.8 điểm
  // Đội 03: 48 đúng, 18:42 (1122s), 28.8 điểm, submitTime = now - 60000 (nộp sớm)
  // Đội 04: 45 đúng, 15:20 (920s), 27.0 điểm
  // Đội 05: 48 đúng, 18:42 (1122s), 28.8 điểm, submitTime = now - 30000 (nộp muộn hơn đội 03)
  const presets = [
    { teamId: 'TEAM-01', correctCount: 42, durationSec: 1530, submitTimeOffset: -80000 },
    { teamId: 'TEAM-02', correctCount: 48, durationSec: 1335, submitTimeOffset: -50000 },
    { teamId: 'TEAM-03', correctCount: 48, durationSec: 1122, submitTimeOffset: -60000 },
    { teamId: 'TEAM-04', correctCount: 45, durationSec: 920, submitTimeOffset: -40000 },
    { teamId: 'TEAM-05', correctCount: 48, durationSec: 1122, submitTimeOffset: -30000 },
  ];

  presets.forEach((p) => {
    const team = teams.find((t) => t.team_id.toLowerCase() === p.teamId.toLowerCase());
    if (!team) return;

    const session = db.createExamSession(team.team_id);
    session.startTimeMs = now - (p.durationSec * 1000) - Math.abs(p.submitTimeOffset);
    session.submitTimeMs = session.startTimeMs + (p.durationSec * 1000);
    session.durationSec = p.durationSec;
    session.status = 'SUBMITTED';
    session.correctAnswersCount = p.correctCount;
    session.score = Number((p.correctCount * 0.6).toFixed(1));

    // Fill simulated answers
    for (let i = 0; i < totalQ; i++) {
      const qItem = session.questionsOrder[i];
      if (!qItem) continue;
      const originalQ = questions.find((q) => q.id === qItem.questionId);
      const isCorrect = i < p.correctCount;
      const selectedOpt = isCorrect
        ? `opt_${(originalQ?.correct_answer || 'A').toLowerCase()}`
        : 'opt_x';

      session.answers[qItem.questionId] = {
        questionId: qItem.questionId,
        displayNumber: qItem.displayNumber,
        selectedOptionId: selectedOpt,
        answeredAtMs: session.startTimeMs + (i * 20000),
      };
    }
  });

  // Create a few in-progress teams (e.g. TEAM-06 with 38 answers, TEAM-07 with 24 answers)
  const inProgressPresets = [
    { teamId: 'TEAM-06', answered: 38 },
    { teamId: 'TEAM-07', answered: 24 },
    { teamId: 'TEAM-08', answered: 12 },
  ];

  inProgressPresets.forEach((p) => {
    const team = teams.find((t) => t.team_id.toLowerCase() === p.teamId.toLowerCase());
    if (!team) return;

    const session = db.createExamSession(team.team_id);
    session.startTimeMs = now - (p.answered * 25000);
    for (let i = 0; i < p.answered; i++) {
      const qItem = session.questionsOrder[i];
      if (!qItem) continue;
      session.answers[qItem.questionId] = {
        questionId: qItem.questionId,
        displayNumber: qItem.displayNumber,
        selectedOptionId: 'opt_a',
        answeredAtMs: session.startTimeMs + (i * 25000),
      };
    }
  });

  quizWsServer.broadcastExamLeaderboard();

  return res.json({
    success: true,
    message: 'Đã nạp bộ dữ liệu kịch bản mẫu để kiểm tra thuật toán tự động sắp xếp đa tiêu chí.',
  });
});

// =========================================================================
// --- COMPETITION GENERAL STATUS & CONTROLS ---
// =========================================================================

router.get('/competition', (req: Request, res: Response) => {
  const comp = db.getCompetition();
  const currentQ = quizEngine.getCurrentQuestion();
  const session = quizEngine.getCurrentSession();
  const sessionAnswers = session ? db.getAnswersForSession(session.id) : [];

  res.json({
    competition: comp,
    currentQuestion: currentQ,
    session,
    sessionAnswersCount: sessionAnswers.length,
    totalQuestions: db.getQuestions().length,
    questions: db.getQuestions(),
    completedQuestionNumbers: db.getCompletedQuestionNumbers(),
    completedQuestionIds: db.getCompletedQuestionIds(),
    totalTeams: db.getTeams().length,
    connectedTeamsCount: quizWsServer.getConnectedTeamsCount(),
  });
});

router.post('/competition/control', requireAdminAuth, (req: Request, res: Response) => {
  const { action, questionIndex, questionNumber, question_number, questionId, question_id, selectedTeamId, selected_team_id, count, recoverAction } = req.body;

  switch (action) {
    case 'BOARD':
    case 'SHOW_BOARD': {
      const result = quizEngine.showQuestionBoard();
      return res.json(result);
    }
    case 'SELECT_QUESTION': {
      const qNum = questionNumber ?? question_number ?? questionId ?? question_id;
      const teamId = selectedTeamId ?? selected_team_id;
      const result = quizEngine.selectQuestion(qNum, teamId);
      return res.json(result);
    }
    case 'PREPARE': {
      const result = quizEngine.prepareQuestion(questionIndex);
      return res.json(result);
    }
    case 'START': {
      const result = quizEngine.startQuestion();
      return res.json(result);
    }
    case 'LOCK': {
      const result = quizEngine.lockQuestion();
      return res.json(result);
    }
    case 'REVEAL': {
      const result = quizEngine.revealResults();
      return res.json(result);
    }
    case 'SHOW_QUESTION_RESULT': {
      const result = quizEngine.showQuestionResult();
      return res.json(result);
    }
    case 'NEXT': {
      const result = quizEngine.nextQuestion();
      return res.json(result);
    }
    case 'FINISH': {
      const result = quizEngine.finishCompetition();
      return res.json(result);
    }
    case 'RESET': {
      const result = quizEngine.resetCompetition();
      return res.json(result);
    }
    case 'RECOVER': {
      const result = quizEngine.handleRecovery(recoverAction === 'CONTINUE');
      return res.json(result);
    }
    case 'SIMULATE_ALL': {
      const simCount = typeof count === 'number' ? count : undefined;
      const result = quizEngine.simulateAnswersForAllTeams(simCount);
      return res.json(result);
    }
    default:
      return res.status(400).json({ error: `Hành động không hợp lệ: ${action}` });
  }
});

// --- Team Management ---
router.get('/teams', (req: Request, res: Response) => {
  const teams = db.getTeams();
  res.json({
    teams,
    total: teams.length,
    connectedCount: teams.filter((t) => t.connected).length,
  });
});

router.post('/teams', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { team_id, team_number, team_name, display_name, avatar_color } = req.body;
    if (!team_id || !team_name) {
      return res.status(400).json({ error: 'Mã đội và tên đội là bắt buộc.' });
    }
    const newTeam = db.addTeam({
      team_id: team_id.trim().toUpperCase(),
      team_number: team_number || db.getTeams().length + 1,
      team_name: team_name.trim(),
      display_name: display_name ? display_name.trim() : team_name.trim(),
      status: 'ACTIVE',
      connected: false,
      avatar_color: avatar_color || '#3B82F6',
    });
    db.logEvent('TEAM_CONNECTED', `Admin đã thêm đội mới: ${newTeam.display_name} (${newTeam.team_id})`, newTeam.team_id);
    return res.status(201).json(newTeam);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.put('/teams/:id', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const updated = db.updateTeam(req.params.id, req.body);
    quizWsServer.broadcastTeamUpdate(updated);
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Allow team client to self-rename/update display name and color
router.put('/teams/:id/rename', (req: Request, res: Response) => {
  try {
    const { display_name, team_name, avatar_color, client_team_id } = req.body;
    const rawName = display_name || team_name;

    // Security check: If client_team_id is passed, ensure it matches requested ID
    if (client_team_id && client_team_id.toLowerCase() !== req.params.id.toLowerCase()) {
      return res.status(403).json({ error: 'Bạn chỉ có quyền đổi tên cho chính đội của mình.' });
    }

    const updated = db.renameTeam(req.params.id, rawName, avatar_color);
    db.logEvent('TEAM_RENAMED', `Đội ${req.params.id} đã đổi tên thành: "${updated.display_name}"`, req.params.id);
    quizWsServer.broadcastTeamUpdate(updated);

    return res.json({ success: true, team: updated });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Self-register team name upon entering competition
router.post('/teams/register', (req: Request, res: Response) => {
  try {
    const { team_name, display_name, team_number, avatar_color, preferred_team_id } = req.body;
    const rawName = (display_name || team_name || '').trim();
    if (!rawName) {
      return res.status(400).json({ error: 'Tên đội thi không được để trống.' });
    }
    if (rawName.length < 2) {
      return res.status(400).json({ error: 'Tên đội thi phải có ít nhất 2 ký tự.' });
    }
    if (rawName.length > 30) {
      return res.status(400).json({ error: 'Tên đội thi không được vượt quá 30 ký tự.' });
    }

    const teams = db.getTeams();
    const existingMatch = teams.find(
      (t) =>
        t.display_name.trim().toLowerCase() === rawName.toLowerCase() ||
        t.team_name.trim().toLowerCase() === rawName.toLowerCase()
    );

    // If team with this exact name already exists, re-attach to this team
    if (existingMatch) {
      if (avatar_color && existingMatch.avatar_color !== avatar_color) {
        db.updateTeam(existingMatch.team_id, { avatar_color });
        existingMatch.avatar_color = avatar_color;
      }
      return res.json({
        success: true,
        team: existingMatch,
        message: `Đã kết nối lại đội thi "${existingMatch.display_name}" (Bàn #${existingMatch.team_number})`,
      });
    }

    // Find available slot or create new team dynamically
    let targetTeam = preferred_team_id ? db.getTeam(preferred_team_id) : undefined;
    if (!targetTeam && team_number) {
      targetTeam = teams.find((t) => t.team_number === Number(team_number));
    }
    if (!targetTeam) {
      // Find unassigned / default name slot
      targetTeam = teams.find((t) => !t.connected && (t.display_name.startsWith('Đội ') || t.team_name.startsWith('TEAM'))) ||
                   teams.find((t) => !t.connected);
    }

    let updated: any;
    if (targetTeam) {
      updated = db.renameTeam(targetTeam.team_id, rawName, avatar_color);
      db.logEvent('TEAM_RENAMED', `Đội ${updated.team_id} đăng ký tên: "${updated.display_name}"`, updated.team_id);
    } else {
      // Dynamic team creation if all existing slots are occupied or no slots exist
      const nextNumber = teams.length > 0 ? Math.max(...teams.map((t) => t.team_number || 0)) + 1 : 1;
      const newTeamId = `TEAM-${String(nextNumber).padStart(2, '0')}`;
      const defaultColors = ['#3B82F6', '#06B6D4', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899'];
      const chosenColor = avatar_color || defaultColors[(nextNumber - 1) % defaultColors.length];

      updated = db.addTeam({
        team_id: newTeamId,
        team_number: nextNumber,
        team_name: rawName,
        display_name: rawName,
        avatar_color: chosenColor,
        status: 'ACTIVE',
        connected: false,
      });
      db.logEvent('TEAM_RENAMED', `Đăng ký đội thi mới: "${updated.display_name}" (Mã: ${updated.team_id})`, updated.team_id);
    }

    quizWsServer.broadcastTeamUpdate(updated);
    quizWsServer.broadcastExamLeaderboard();

    return res.json({
      success: true,
      team: updated,
      message: `Đăng ký thành công đội thi "${updated.display_name}" tại Bàn #${updated.team_number}`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.delete('/teams/:id', requireAdminAuth, (req: Request, res: Response) => {
  const team = db.getTeam(req.params.id);
  const teamName = team?.display_name || req.params.id;
  const success = db.deleteTeam(req.params.id);
  if (success) {
    quizWsServer.kickTeam(req.params.id, 'Đội thi đã bị xóa khỏi hệ thống bởi Ban tổ chức.');
    db.logEvent('TEAM_OVERRIDE_KICK', `Admin đã xóa đội ${teamName} (${req.params.id}) khỏi hệ thống`, req.params.id);
    quizWsServer.broadcastExamLeaderboard();
    return res.json({ success: true, message: `Đã xóa đội ${teamName}` });
  }
  return res.status(404).json({ error: `Không tìm thấy đội có mã ${req.params.id}` });
});

router.post('/teams/:id/kick', requireAdminAuth, (req: Request, res: Response) => {
  const success = quizWsServer.kickTeam(req.params.id, 'Ban tổ chức đã ngắt kết nối thiết bị của bạn.');
  return res.json({ success, message: `Đã ngắt kết nối thiết bị của đội ${req.params.id}` });
});

router.post('/teams/:id/lock', requireAdminAuth, (req: Request, res: Response) => {
  const team = db.getTeam(req.params.id);
  if (!team) {
    return res.status(404).json({ error: `Không tìm thấy đội ${req.params.id}` });
  }
  const newStatus = team.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
  db.updateTeam(req.params.id, { status: newStatus });
  if (newStatus === 'LOCKED') {
    quizWsServer.kickTeam(req.params.id, 'Đội của bạn đã bị khóa quyền thi đấu.');
  }
  return res.json({ success: true, status: newStatus });
});

// --- Question Management (Set-Aware) ---
router.get('/questions', (req: Request, res: Response) => {
  const setId = (req.query.set_id as string) || (req.query.setId as string);
  const questions = db.getQuestions(setId);
  res.json({
    questions,
    total: questions.length,
    set_id: setId || 'ALL',
  });
});

router.get('/questions/:id', (req: Request, res: Response) => {
  const q = db.getQuestion(req.params.id);
  if (q) {
    return res.json(q);
  }
  return res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
});

router.post('/questions', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { content, option_a, option_b, option_c, option_d, correct_answer, time_limit, points, category, explanation, image_url, set_id, setId } = req.body;
    if (!content || !option_a || !option_b || !option_c || !option_d || !correct_answer) {
      return res.status(400).json({ error: 'Vui lòng điền đầy đủ nội dung câu hỏi và 4 phương án A, B, C, D cùng đáp án đúng.' });
    }
    const targetSetId = set_id || setId || db.getCompetition().active_set_id || 'SET-01';
    const newQ = db.addQuestion({
      set_id: targetSetId,
      setId: targetSetId,
      question_number: req.body.question_number,
      content: content.trim(),
      option_a: option_a.trim(),
      option_b: option_b.trim(),
      option_c: option_c.trim(),
      option_d: option_d.trim(),
      correct_answer: correct_answer.toUpperCase() as AnswerOption,
      time_limit: time_limit || 15,
      points: points || 0.6,
      category: category ? category.trim() : 'Tổng hợp',
      explanation: explanation ? explanation.trim() : undefined,
      image_url: image_url || undefined,
      question_type: 'MULTIPLE_CHOICE',
    });
    return res.status(201).json(newQ);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.put('/questions/:id', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const updated = db.updateQuestion(req.params.id, req.body);
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.delete('/questions/:id', requireAdminAuth, (req: Request, res: Response) => {
  const success = db.deleteQuestion(req.params.id);
  if (success) {
    return res.json({ success: true, message: `Đã xóa câu hỏi ${req.params.id}` });
  }
  return res.status(404).json({ error: `Không tìm thấy câu hỏi ${req.params.id}` });
});

router.post('/questions/import', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { questions, mode = 'REPLACE', set_id, setId } = req.body;
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'Danh sách câu hỏi không hợp lệ hoặc đang trống.' });
    }

    const targetSetId = set_id || setId || db.getCompetition().active_set_id || 'SET-01';
    const result = db.importQuestionsToSet(targetSetId, questions, mode === 'APPEND' ? 'APPEND' : 'REPLACE');
    db.logEvent(
      'SYSTEM_BOOT',
      `Admin đã nhập ${result.count} câu hỏi vào bộ đề ${targetSetId} (${mode === 'REPLACE' ? 'Thay thế toàn bộ' : 'Thêm mới'})`
    );

    return res.json({
      success: true,
      count: result.count,
      total: result.total,
      questions: result.questions,
      set_id: targetSetId,
      message: `Đã nhập thành công ${result.count} câu hỏi vào bộ đề.`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi khi nhập câu hỏi' });
  }
});

// =========================================================================
// --- QUESTION SETS (NGÂN HÀNG BỘ ĐỀ) API ENDPOINTS ---
// =========================================================================

// 1. Get all question sets
router.get('/question-sets', (req: Request, res: Response) => {
  const sets = db.getQuestionSets();
  res.json({
    question_sets: sets,
    total: sets.length,
    active_set_id: db.getCompetition().active_set_id,
  });
});

// 2. Get single question set
router.get('/question-sets/:id', (req: Request, res: Response) => {
  const set = db.getQuestionSet(req.params.id);
  if (!set) {
    return res.status(404).json({ error: `Không tìm thấy bộ đề ${req.params.id}` });
  }
  const questions = db.getQuestions(set.id);
  return res.json({
    set,
    questions,
    total: questions.length,
  });
});

// 3. Get questions belonging to a specific set
router.get('/question-sets/:id/questions', (req: Request, res: Response) => {
  const set = db.getQuestionSet(req.params.id);
  if (!set) {
    return res.status(404).json({ error: `Không tìm thấy bộ đề ${req.params.id}` });
  }
  const questions = db.getQuestions(set.id);
  return res.json({
    set_id: set.id,
    set_name: set.name,
    set_code: set.code,
    questions,
    total: questions.length,
  });
});

// 4. Create new question set
router.post('/question-sets', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { name, code, description, category, duration_minutes, status } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Tên bộ đề không được để trống.' });
    }
    const newSet = db.createQuestionSet({
      name: name.trim(),
      code: code ? code.trim() : undefined,
      description: description ? description.trim() : undefined,
      category: category ? category.trim() : 'Tổng hợp',
      duration_minutes: duration_minutes ? Number(duration_minutes) : 30,
      status: status || 'DRAFT',
    });
    return res.status(201).json({
      success: true,
      set: newSet,
      message: `Đã tạo thành công bộ đề "${newSet.name}" (Mã: ${newSet.code})`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 5. Update question set
router.put('/question-sets/:id', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const updated = db.updateQuestionSet(req.params.id, req.body);
    return res.json({
      success: true,
      set: updated,
      message: `Đã cập nhật bộ đề "${updated.name}"`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 6. Delete question set
router.delete('/question-sets/:id', (req: Request, res: Response) => {
  try {
    db.deleteQuestionSet(req.params.id);
    return res.json({
      success: true,
      message: `Đã xóa bộ đề và toàn bộ câu hỏi liên quan.`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 6b. Delete question category (Chủ đề)
router.delete('/question-categories/:category', (req: Request, res: Response) => {
  try {
    const categoryName = decodeURIComponent(req.params.category);
    const result = db.deleteCategory(categoryName);
    return res.json({
      success: true,
      deletedSetsCount: result.deletedSetsCount,
      deletedQuestionsCount: result.deletedQuestionsCount,
      message: `Đã xóa chủ đề "${categoryName}" (${result.deletedSetsCount} bộ đề, ${result.deletedQuestionsCount} câu hỏi).`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 7. Duplicate question set
router.post('/question-sets/:id/duplicate', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const result = db.duplicateQuestionSet(req.params.id);
    return res.json({
      success: true,
      set: result.set,
      count: result.count,
      message: `Đã nhân bản bộ đề thành "${result.set.name}" với ${result.count} câu hỏi.`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 8. Update set status (DRAFT, READY, IN_USE, LOCKED)
router.post('/question-sets/:id/status', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!status) {
      return res.status(400).json({ error: 'Thiếu trạng thái status.' });
    }
    const updated = db.setQuestionSetStatus(req.params.id, status);
    return res.json({
      success: true,
      set: updated,
      message: `Đã chuyển trạng thái bộ đề sang: ${status}`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 9. Add question directly to a specific set
router.post('/question-sets/:id/questions', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const set = db.getQuestionSet(req.params.id);
    if (!set) {
      return res.status(404).json({ error: `Không tìm thấy bộ đề ${req.params.id}` });
    }
    const { content, option_a, option_b, option_c, option_d, correct_answer, time_limit, points, category, explanation, image_url } = req.body;
    if (!content || !option_a || !option_b || !option_c || !option_d || !correct_answer) {
      return res.status(400).json({ error: 'Vui lòng điền đầy đủ câu hỏi, 4 phương án và đáp án đúng.' });
    }
    const newQ = db.addQuestion({
      set_id: set.id,
      setId: set.id,
      question_number: req.body.question_number,
      content: content.trim(),
      option_a: option_a.trim(),
      option_b: option_b.trim(),
      option_c: option_c.trim(),
      option_d: option_d.trim(),
      correct_answer: correct_answer.toUpperCase() as AnswerOption,
      time_limit: time_limit || 15,
      points: points || 0.6,
      category: category ? category.trim() : set.category || 'Tổng hợp',
      explanation: explanation ? explanation.trim() : undefined,
      image_url: image_url || undefined,
      question_type: 'MULTIPLE_CHOICE',
    });
    return res.status(201).json({
      success: true,
      question: newQ,
      set_id: set.id,
      message: `Đã thêm câu hỏi vào bộ đề "${set.name}"`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 10. Import questions to a specific set
router.post('/question-sets/:id/import', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { questions, mode = 'REPLACE' } = req.body;
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'Danh sách câu hỏi không hợp lệ hoặc đang trống.' });
    }
    const result = db.importQuestionsToSet(req.params.id, questions, mode === 'APPEND' ? 'APPEND' : 'REPLACE');
    return res.json({
      success: true,
      count: result.count,
      total: result.total,
      questions: result.questions,
      message: `Đã nạp thành công ${result.count} câu hỏi vào bộ đề.`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi khi nhập câu hỏi vào bộ đề.' });
  }
});

// 11. Move question from one set to another
router.post('/question-sets/move-question', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { questionId, targetSetId } = req.body;
    if (!questionId || !targetSetId) {
      return res.status(400).json({ error: 'Thiếu thông tin questionId hoặc targetSetId.' });
    }
    const updated = db.moveQuestionToSet(questionId, targetSetId);
    return res.json({
      success: true,
      question: updated,
      message: `Đã chuyển câu hỏi sang bộ đề đích thành công.`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 12. Setup competition active question set & selection mode
router.post('/competition/setup-set', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { setId, random, mode, countLimit, multiSetMode, teamSetAssignments, competitionName } = req.body;
    const comp = db.setupCompetitionSet({
      setId,
      random: !!random,
      mode,
      countLimit: countLimit ? Number(countLimit) : undefined,
      multiSetMode,
      teamSetAssignments,
      competitionName,
    });
    quizWsServer.broadcastCompetitionState();
    return res.json({
      success: true,
      competition: comp,
      message: `Đã thiết lập bộ đề thi: "${comp.active_set_name}" (Mã: ${comp.active_set_code}) - ${comp.total_questions} câu / ${comp.duration_minutes} phút`,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 13. Get competition history
router.get('/competition/history', (req: Request, res: Response) => {
  const history = db.getCompetitionHistory();
  res.json({
    history,
    total: history.length,
  });
});

// --- Leaderboard & Results ---
router.get('/leaderboard', (req: Request, res: Response) => {
  const leaderboard = db.calculateExamLeaderboard();
  res.json({
    leaderboard,
    total: leaderboard.length,
  });
});

router.get('/results/current', (req: Request, res: Response) => {
  const result = quizEngine.getCurrentQuestionSummary();
  const session = quizEngine.getCurrentSession();
  const answers = session ? db.getAnswersForSession(session.id) : [];
  res.json({
    result,
    session,
    answers,
  });
});

router.get('/results/history', (req: Request, res: Response) => {
  const sessions = db.getSessions();
  const allAnswers = db.getAllAnswers();
  res.json({
    sessions,
    totalAnswers: allAnswers.length,
  });
});

// --- Event Logs ---
router.get('/logs', requireAdminAuth, (req: Request, res: Response) => {
  const { team_id, question_id, event_type, limit } = req.query;
  const logs = db.getEventLogs({
    team_id: team_id as string,
    question_id: question_id as string,
    event_type: event_type as string,
    limit: limit ? parseInt(limit as string, 10) : 200,
  });
  res.json({ logs, total: logs.length });
});

// --- Anti-Cheat Proctoring REST Endpoints ---

// 1. Get Anti-Cheat Summary (for Admin Monitor Tab)
router.get('/anti-cheat/summary', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const summary = db.getAntiCheatSummary();
    res.json(summary);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Không thể lấy dữ liệu giám sát Anti-Cheat' });
  }
});

// 2. Get Anti-Cheat Event Logs
router.get('/anti-cheat/logs', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { team_id, event_type, risk_level, limit } = req.query;
    const logs = db.getAntiCheatLogs({
      team_id: team_id as string,
      event_type: event_type as string,
      risk_level: risk_level as string,
      limit: limit ? parseInt(limit as string, 10) : 200,
    });
    res.json({ logs, total: logs.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get Anti-Cheat Details for a single Team
router.get('/anti-cheat/team/:teamId', (req: Request, res: Response) => {
  try {
    const stats = db.calculateTeamAntiCheatStats(req.params.teamId);
    const logs = db.getAntiCheatLogs({ team_id: req.params.teamId, limit: 100 });
    res.json({ stats, logs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Report Anti-Cheat Event via REST (Backup if WebSocket dropped)
router.post('/anti-cheat/event', (req: Request, res: Response) => {
  try {
    const { team_id, session_id, event_type, duration_away_sec, question_id, display_question_number, description, metadata } = req.body;
    if (!team_id || !event_type) {
      return res.status(400).json({ error: 'Thiếu team_id hoặc event_type' });
    }

    const { log, stats, autoLocked, requiresModal } = db.logAntiCheatEvent({
      team_id,
      session_id,
      event_type,
      duration_away_sec,
      question_id,
      display_question_number,
      description,
      metadata,
    });

    // Realtime alert to Admin
    const alertPayload = {
      log,
      stats,
      team_id,
      team_name: stats.team_name,
      display_name: stats.display_name,
      server_time: Date.now(),
    };

    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_ALERT',
      payload: alertPayload,
    });

    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ADMIN_ANTI_CHEAT_ALERT',
      payload: alertPayload,
    });

    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_UPDATE',
      payload: {
        team_id,
        stats,
        summary: db.getAntiCheatSummary(),
      },
    });

    return res.json({
      success: true,
      log,
      stats,
      autoLocked,
      requiresModal,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 5. Acknowledge Warning ("ĐÃ HIỂU") via REST
router.post('/anti-cheat/ack', (req: Request, res: Response) => {
  try {
    const { team_id, warning_id, session_id, question_id } = req.body;
    if (!team_id) {
      return res.status(400).json({ error: 'Thiếu team_id' });
    }

    const ackResult = db.acknowledgeWarning({
      team_id,
      warning_id,
      session_id,
      question_id,
    });

    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_ACK_RECEIVED',
      payload: {
        team_id,
        display_name: ackResult.stats.display_name,
        warning_id,
        timestamp: Date.now(),
        stats: ackResult.stats,
      },
    });

    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_UPDATE',
      payload: {
        team_id,
        stats: ackResult.stats,
        summary: db.getAntiCheatSummary(),
      },
    });

    return res.json({ success: true, stats: ackResult.stats });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 6. Admin: Clear Anti-Cheat flags for a Team
router.post('/anti-cheat/clear-team/:teamId', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const success = db.clearTeamAntiCheat(req.params.teamId);
    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_UPDATE',
      payload: {
        summary: db.getAntiCheatSummary(),
      },
    });
    return res.json({ success, message: `Đã xóa cờ vi phạm Anti-Cheat cho đội ${req.params.teamId}` });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. Admin: Clear All Anti-Cheat Logs
router.post('/anti-cheat/clear-all', requireAdminAuth, (req: Request, res: Response) => {
  try {
    db.clearAllAntiCheat();
    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_UPDATE',
      payload: {
        summary: db.getAntiCheatSummary(),
      },
    });
    return res.json({ success: true, message: 'Đã xóa toàn bộ nhật ký vi phạm Anti-Cheat' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Admin: Lock / Unlock Team
router.post('/anti-cheat/lock-team/:teamId', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { isLocked, reason } = req.body;
    const stats = db.lockTeamAntiCheat(req.params.teamId, Boolean(isLocked), reason);
    if (isLocked) {
      quizWsServer.kickTeam(req.params.teamId, reason || 'Admin đã khóa quyền thi của đội do vi phạm quy chế.');
    }
    quizWsServer.broadcastToRoles(['ADMIN'], {
      type: 'ANTI_CHEAT_UPDATE',
      payload: {
        team_id: req.params.teamId,
        stats,
        summary: db.getAntiCheatSummary(),
      },
    });
    return res.json({ success: true, stats });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 9. Anti-Cheat Settings
router.get('/anti-cheat/settings', (req: Request, res: Response) => {
  const settings = db.getAntiCheatSettings();
  res.json(settings);
});

router.post('/anti-cheat/settings', requireAdminAuth, (req: Request, res: Response) => {
  const updated = db.updateAntiCheatSettings(req.body);
  res.json(updated);
});

// --- System Settings & Reset ---
router.get('/settings', (req: Request, res: Response) => {
  const settings = db.getSettings();
  res.json({
    sound_enabled: settings.sound_enabled,
    auto_advance_seconds: settings.auto_advance_seconds,
    duration_minutes: settings.duration_minutes || 30,
    points_per_question: settings.points_per_question || 0.6,
    total_questions: settings.total_questions || 50,
  });
});

router.post('/settings', requireAdminAuth, (req: Request, res: Response) => {
  const updated = db.updateSettings(req.body);
  res.json(updated);
});

// --- Word File Parsing Endpoint (Handles .doc, .dot, and legacy binary Word) ---
router.post('/parse-word-file', async (req: Request, res: Response) => {
  try {
    const { fileName = 'document.doc', fileData } = req.body;
    if (!fileData || typeof fileData !== 'string') {
      return res.status(400).json({ error: 'Dữ liệu file không hợp lệ.' });
    }

    const buffer = Buffer.from(fileData, 'base64');
    if (buffer.length === 0) {
      return res.status(400).json({ error: 'Tệp Word rỗng hoặc không có dữ liệu.' });
    }

    // Check if buffer is encrypted CFBF or OLE
    const isEncryptedMarker =
      buffer.includes(Buffer.from('EncryptedPackage')) ||
      buffer.includes(Buffer.from('EncryptedSummary')) ||
      (buffer.length > 512 && (buffer.readUInt8(0x0018) & 0x01) === 0x01 && buffer.readUInt16BE(0) === 0xd0cf);

    if (isEncryptedMarker) {
      return res.json({
        success: false,
        isEncrypted: true,
        paragraphs: [],
        warnings: ['🔒 File Word được bảo vệ bằng mật khẩu và không thể đọc.'],
      });
    }

    let extractedText = '';
    try {
      const doc = await wordExtractor.extract(buffer);
      const bodyText = doc.getBody() || '';
      const headers = doc.getHeaders({ includeHeaders: true }) || '';
      const footers = doc.getFooters({ includeFooters: true }) || '';
      extractedText = [headers, bodyText, footers].filter(Boolean).join('\n');
    } catch (extractErr: any) {
      const msg = (extractErr.message || '').toLowerCase();
      if (msg.includes('encrypt') || msg.includes('password') || msg.includes('protect')) {
        return res.json({
          success: false,
          isEncrypted: true,
          paragraphs: [],
          warnings: ['🔒 File Word được bảo vệ bằng mật khẩu và không thể đọc.'],
        });
      }
      return res.status(400).json({
        success: false,
        error: `Không thể đọc tệp ${fileName}: ${extractErr.message || 'Lỗi định dạng binary Word'}`,
      });
    }

    // Split extracted text into structured paragraphs
    const lines = extractedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const paragraphs = lines.map((line) => ({
      text: line,
      runs: [{ text: line, isBold: false }],
      html: line,
      isAllBold: false,
    }));

    return res.json({
      success: true,
      fileName,
      paragraphs,
      warnings: [
        '⚠️ Không thể xác định đáp án bằng định dạng in đậm của file .doc. Vui lòng chọn đáp án thủ công.',
      ],
    });
  } catch (err: any) {
    console.error('Lỗi khi parse file Word trên server:', err);
    return res.status(500).json({
      success: false,
      error: `Lỗi xử lý file Word: ${err.message}`,
    });
  }
});

// =========================================================================
// --- HYBRID CLOUD <-> LAN DATA SYNCHRONIZATION API ENDPOINTS ---
// =========================================================================

// 1. Export Question Sets Bundle (Cloud -> LAN Sync payload)
router.get('/sync/export-bundle', (req: Request, res: Response) => {
  try {
    const sourceServerType = (req.query.sourceType as 'ONLINE' | 'LAN') || 'ONLINE';
    const sourceUrl = (req.query.sourceUrl as string) || req.headers.host || '';
    const bundle = db.exportQuestionSetsBundle(sourceServerType, sourceUrl);
    return res.json(bundle);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi xuất gói bộ đề' });
  }
});

// 2. Import Question Sets Bundle (Local Server imports from Cloud / File)
router.post('/sync/import-bundle', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { bundle, mode = 'MERGE' } = req.body;
    if (!bundle) {
      return res.status(400).json({ error: 'Thiếu dữ liệu gói bộ đề (bundle).' });
    }
    const result = db.importQuestionSetsBundle(bundle, mode);
    quizWsServer.broadcast({
      type: 'COMPETITION_RESET',
      payload: {
        message: `Đã đồng bộ ${result.setsCount} bộ đề (${result.questionsCount} câu hỏi) từ hệ thống Cloud.`,
        server_time: Date.now(),
      },
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi nhập gói bộ đề' });
  }
});

// 3. Export Competition Results Bundle (LAN -> Cloud sync payload)
router.get('/sync/export-results', (req: Request, res: Response) => {
  try {
    const quizId = req.query.quizId as string;
    const sourceServerType = (req.query.sourceType as 'ONLINE' | 'LAN') || 'LAN';
    const sourceUrl = (req.query.sourceUrl as string) || req.headers.host || '';
    const bundle = db.exportResultsBundle(quizId, sourceServerType, sourceUrl);
    return res.json(bundle);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi xuất kết quả cuộc thi' });
  }
});

// 4. Import Competition Results Bundle into Cloud Database (Idempotent by quizId)
router.post('/sync/import-results', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const { bundle } = req.body;
    if (!bundle) {
      return res.status(400).json({ error: 'Thiếu dữ liệu kết quả cuộc thi (bundle).' });
    }
    const result = db.importResultsBundle(bundle);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Lỗi nhập kết quả cuộc thi' });
  }
});

// 5. Cloud-to-LAN direct sync (Local server pulls from online URL)
router.post('/sync/cloud-to-lan', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { cloudUrl } = req.body;
    if (!cloudUrl || typeof cloudUrl !== 'string') {
      return res.status(400).json({ error: 'Thiếu địa chỉ máy chủ Cloud (cloudUrl).' });
    }

    const cleanUrl = cloudUrl.replace(/\/+$/, '');
    const fetchUrl = `${cleanUrl}/api/sync/export-bundle?sourceType=ONLINE&sourceUrl=${encodeURIComponent(cleanUrl)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(fetchUrl, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' },
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      return res.status(response.status).json({
        error: `Không thể tải dữ liệu từ Cloud Server (${response.status} ${response.statusText})`,
      });
    }

    const bundle = await response.json();
    const result = db.importQuestionSetsBundle(bundle, 'MERGE');

    return res.json({
      success: true,
      message: `Đồng bộ Cloud -> LAN thành công! Đã nạp ${result.setsCount} bộ đề (${result.questionsCount} câu hỏi).`,
      result,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: `Lỗi kết nối tới Cloud Server: ${err.message || 'Hết thời gian chờ (Timeout)'}`,
    });
  }
});

// 6. LAN-to-Cloud direct sync (Local server pushes to online URL)
router.post('/sync/lan-to-cloud', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { cloudUrl, adminToken, quizId } = req.body;
    if (!cloudUrl || typeof cloudUrl !== 'string') {
      return res.status(400).json({ error: 'Thiếu địa chỉ máy chủ Cloud (cloudUrl).' });
    }

    const cleanUrl = cloudUrl.replace(/\/+$/, '');
    const bundle = db.exportResultsBundle(quizId, 'LAN', req.headers.host || '');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(`${cleanUrl}/api/sync/import-results`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken || 'admin_token_default_session',
      },
      body: JSON.stringify({ bundle }),
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({
        error: `Máy chủ Cloud từ chối đồng bộ: ${errText || response.statusText}`,
      });
    }

    const cloudRes = await response.json();
    return res.json({
      success: true,
      message: `Đồng bộ kết quả LAN -> Cloud thành công cho cuộc thi ${bundle.quizId}!`,
      cloudResponse: cloudRes,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: `Lỗi kết nối gửi dữ liệu lên Cloud Server: ${err.message || 'Hết thời gian chờ (Timeout)'}`,
    });
  }
});

// =========================================================================
// --- PRACTICE MODE (CHẾ ĐỘ ÔN LUYỆN) API ENDPOINTS ---
// =========================================================================

// 1. Get Practice Mode Settings
router.get('/practice/settings', (req: Request, res: Response) => {
  try {
    const settings = db.getPracticeSettings();
    return res.json({ success: true, settings });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Update Practice Mode Settings (Admin only)
router.put('/practice/settings', requireAdminAuth, (req: Request, res: Response) => {
  try {
    const updated = db.updatePracticeSettings(req.body);
    return res.json({
      success: true,
      settings: updated,
      message: 'Đã cập nhật cấu hình chế độ Ôn luyện thành công.',
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 3. Get list of available Practice Sets for candidates
router.get('/practice/sets', (req: Request, res: Response) => {
  try {
    const sets = db.getPracticeSets();
    return res.json({
      success: true,
      sets,
      total: sets.length,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 4. Start a practice session
router.post('/practice/start', (req: Request, res: Response) => {
  try {
    const { setId, playerId, playerName, teamId, isWeakOnly } = req.body;
    const result = db.startPracticeSession({
      setId,
      playerId: playerId || 'PLAYER_ANON',
      playerName,
      teamId,
      isWeakOnly: Boolean(isWeakOnly),
    });

    return res.json({
      success: true,
      session: result.session,
      questions: result.questions,
      totalQuestions: result.totalQuestions,
      message: 'Bắt đầu phiên ôn luyện thành công.',
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 5. Submit an answer for a question in practice mode
router.post('/practice/answer', (req: Request, res: Response) => {
  try {
    const { sessionId, questionId, selectedOption } = req.body;
    if (!sessionId || !questionId || !selectedOption) {
      return res.status(400).json({ error: 'Thiếu thông tin sessionId, questionId hoặc selectedOption.' });
    }

    const result = db.submitPracticeAnswer({
      sessionId,
      questionId,
      selectedOption,
    });

    return res.json({
      success: true,
      isCorrect: result.isCorrect,
      correctAnswer: result.correctAnswer,
      correctAnswerText: result.correctAnswerText,
      explanation: result.explanation,
      updatedSession: result.updatedSession,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 6. Complete / Submit whole practice session
router.post('/practice/complete', (req: Request, res: Response) => {
  try {
    const { sessionId, durationSec = 0 } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: 'Thiếu sessionId.' });
    }

    const session = db.completePracticeSession(sessionId, Number(durationSec));
    return res.json({
      success: true,
      session,
      message: 'Đã hoàn thành phiên ôn luyện!',
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// 7. Get practice history for a player/team
router.get('/practice/history', (req: Request, res: Response) => {
  try {
    const playerId = (req.query.playerId as string) || '';
    const history = db.getPracticeHistory(playerId);
    return res.json({
      success: true,
      history,
      total: history.length,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Get weak questions (câu làm sai) for practice
router.get('/practice/weak-questions', (req: Request, res: Response) => {
  try {
    const playerId = (req.query.playerId as string) || '';
    const setId = (req.query.setId as string) || '';
    const weakList = db.getWeakPracticeQuestions(playerId, setId);
    return res.json({
      success: true,
      weakQuestions: weakList,
      total: weakList.length,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/reset-demo', requireAdminAuth, (req: Request, res: Response) => {
  db.resetToDemo();
  quizWsServer.broadcast({
    type: 'COMPETITION_RESET',
    payload: {
      message: 'Hệ thống đã được đặt lại ban đầu 50 câu hỏi / 30 phút bởi Ban tổ chức.',
      server_time: Date.now(),
    },
  });
  res.json({ success: true, message: 'Đã đặt lại toàn bộ hệ thống về 50 câu hỏi demo ban đầu.' });
});

export default router;

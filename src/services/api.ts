import {
  Competition,
  Question,
  QuestionSet,
  QuestionSetStatus,
  CompetitionHistoryItem,
  Team,
  TeamScoreStats,
  EventLog,
  QuestionSession,
  AnswerSubmission,
  QuestionSummaryResult,
  SanitizedQuizSession,
  QuizSession,
  AntiCheatLog,
  AntiCheatSettings,
  TeamAntiCheatStats,
  AntiCheatEventType,
  SyncQuestionSetsBundle,
  SyncResultsBundle,
  ServerMode,
  PracticeSession,
  PracticeAnswer,
  PracticeQuestionItem,
  WeakQuestionStat,
  PracticeSettings,
} from '../types';
import { connectionManager } from './connectionManager';

export interface LanInfo {
  ips: string[];
  primaryIp: string;
  port: number;
  serverUrl: string;
  teamUrl: string;
  displayUrl: string;
  adminUrl: string;
  connectedClients: number;
}

function getAdminToken(): string | null {
  return sessionStorage.getItem('lan_quiz_admin_token') || localStorage.getItem('lan_quiz_admin_token');
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getAdminToken();
  if (token) {
    headers['x-admin-token'] = token;
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export function resolveApiUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  return path.startsWith('/') ? path : `/${path}`;
}

/**
 * Safe JSON fetcher that verifies HTTP status and Content-Type before parsing JSON.
 * Throws clear, readable error messages if backend returns HTML or non-JSON payloads.
 */
export async function safeFetchJson<T = any>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const resolvedUrl = resolveApiUrl(url);
  const res = await fetch(resolvedUrl, options);
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let errorMsg = `Lỗi HTTP ${res.status}`;
    if (contentType.includes('application/json')) {
      try {
        const errJson = await res.json();
        errorMsg = errJson.error || errJson.message || `Lỗi máy chủ (${res.status})`;
      } catch {
        // Fallback
      }
    } else {
      const text = await res.text();
      console.error('API Non-JSON Error Response:', {
        url,
        status: res.status,
        contentType,
        responseSnippet: text.substring(0, 500),
      });
      errorMsg = `API Error ${res.status} [${res.statusText}]: ${text.substring(0, 200) || 'Không thể xử lý yêu cầu'}`;
    }
    throw new Error(errorMsg);
  }

  if (!contentType.includes('application/json')) {
    const text = await res.text();
    console.error('API không trả về JSON:', {
      url,
      status: res.status,
      contentType,
      responseSnippet: text.substring(0, 1000),
    });
    throw new Error(
      `Máy chủ không trả về định dạng JSON (Content-Type: ${contentType || 'không xác định'}). URL: ${url}`
    );
  }

  return res.json() as Promise<T>;
}

export const api = {
  async getLanInfo(): Promise<LanInfo> {
    return safeFetchJson<LanInfo>('/api/lan-info');
  },

  async adminLogin(password: string): Promise<{ success: boolean; token?: string; message: string }> {
    const data = await safeFetchJson<{ success: boolean; token?: string; message: string }>('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (data.success && data.token) {
      sessionStorage.setItem('lan_quiz_admin_token', data.token);
      sessionStorage.setItem('lan_quiz_admin_auth', 'true');
    }
    return data;
  },

  // =========================================================================
  // --- ONLINE EXAM 50 QUESTIONS / 30 MINUTES ---
  // =========================================================================

  async getExamSession(playerId?: string, sessionId?: string): Promise<{
    session: SanitizedQuizSession | null;
    serverTime: number;
    status?: string;
  }> {
    const params = new URLSearchParams();
    if (playerId) params.set('playerId', playerId);
    if (sessionId) params.set('sessionId', sessionId);

    return safeFetchJson<{
      session: SanitizedQuizSession | null;
      serverTime: number;
      status?: string;
    }>(`/api/exam/session?${params.toString()}`);
  },

  async startExam(playerId: string): Promise<{
    success: boolean;
    session: SanitizedQuizSession;
    serverTime: number;
    message?: string;
    error?: string;
  }> {
    return safeFetchJson<{
      success: boolean;
      session: SanitizedQuizSession;
      serverTime: number;
      message?: string;
      error?: string;
    }>('/api/exam/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId }),
    });
  },

  async saveExamAnswer(
    sessionId: string,
    questionId: string,
    selectedOptionId: string
  ): Promise<{
    success: boolean;
    session?: SanitizedQuizSession;
    error?: string;
    serverTime?: number;
  }> {
    return safeFetchJson<{
      success: boolean;
      session?: SanitizedQuizSession;
      error?: string;
      serverTime?: number;
    }>('/api/exam/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, questionId, selectedOptionId }),
    });
  },

  async submitExam(
    sessionId: string,
    isTimeout: boolean = false
  ): Promise<{
    success: boolean;
    session?: SanitizedQuizSession;
    result?: {
      playerId: string;
      playerName: string;
      displayName: string;
      correctAnswersCount: number;
      totalQuestions: number;
      score: number;
      durationSec: number;
      submitTimeMs: number;
      status: string;
    };
    error?: string;
    message?: string;
  }> {
    return safeFetchJson<{
      success: boolean;
      session?: SanitizedQuizSession;
      result?: any;
      error?: string;
      message?: string;
    }>('/api/exam/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, isTimeout }),
    });
  },

  async getExamLeaderboard(): Promise<{
    leaderboard: TeamScoreStats[];
    summary: {
      totalTeams: number;
      startedCount: number;
      inProgressCount: number;
      completedCount: number;
      totalQuestions: number;
      maxScore: number;
      durationMinutes: number;
    };
    serverTime: number;
  }> {
    return safeFetchJson<{
      leaderboard: TeamScoreStats[];
      summary: any;
      serverTime: number;
    }>('/api/exam/leaderboard');
  },

  async getAdminExamSessions(): Promise<{
    sessions: QuizSession[];
    teams: Team[];
    leaderboard: TeamScoreStats[];
    serverTime: number;
  }> {
    return safeFetchJson<{
      sessions: QuizSession[];
      teams: Team[];
      leaderboard: TeamScoreStats[];
      serverTime: number;
    }>('/api/exam/admin/sessions', {
      headers: getAuthHeaders(),
    });
  },

  async adminResetExamSession(playerId: string): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>('/api/exam/admin/reset-session', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ playerId }),
    });
  },

  async adminResetAllExamSessions(): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>('/api/exam/admin/reset-all', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async adminSimulateScenario(): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>('/api/exam/admin/simulate-scenario', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  // =========================================================================
  // --- COMPETITION GENERAL & TEAMS ---
  // =========================================================================

  async getCompetition(): Promise<{
    competition: Competition;
    currentQuestion?: Question;
    session?: QuestionSession;
    sessionAnswersCount: number;
    totalQuestions: number;
    totalTeams: number;
    connectedTeamsCount: number;
  }> {
    return safeFetchJson<{
      competition: Competition;
      currentQuestion?: Question;
      session?: QuestionSession;
      sessionAnswersCount: number;
      totalQuestions: number;
      totalTeams: number;
      connectedTeamsCount: number;
    }>('/api/competition', {
      headers: getAuthHeaders(),
    });
  },

  async controlCompetition(payload: {
    action: string;
    questionIndex?: number;
    question_number?: number;
    selected_team_id?: string;
    count?: number;
    recoverAction?: 'CONTINUE' | 'CANCEL';
  }): Promise<any> {
    return safeFetchJson<any>('/api/competition/control', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
  },

  async getTeams(): Promise<{ teams: Team[]; total: number; connectedCount: number }> {
    return safeFetchJson<{ teams: Team[]; total: number; connectedCount: number }>('/api/teams');
  },

  async addTeam(team: {
    team_id?: string;
    team_number?: number;
    team_name: string;
    display_name?: string;
    avatar_color?: string;
  }): Promise<Team> {
    return safeFetchJson<Team>('/api/teams', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(team),
    });
  },

  async updateTeam(id: string, updates: Partial<Team>): Promise<Team> {
    return safeFetchJson<Team>(`/api/teams/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updates),
    });
  },

  async registerTeam(payload: {
    team_name?: string;
    display_name: string;
    team_number?: number;
    avatar_color?: string;
    preferred_team_id?: string;
  }): Promise<{ success: boolean; team: Team; message?: string }> {
    return safeFetchJson<{ success: boolean; team: Team; message?: string }>('/api/teams/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async renameTeam(id: string, payload: { display_name: string; avatar_color?: string; client_team_id?: string }): Promise<{ success: boolean; team: Team }> {
    return safeFetchJson<{ success: boolean; team: Team }>(`/api/teams/${encodeURIComponent(id)}/rename`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async deleteTeam(id: string): Promise<{ success: boolean; message?: string }> {
    return safeFetchJson<{ success: boolean; message?: string }>(`/api/teams/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
  },

  async kickTeamDevice(id: string): Promise<{ success: boolean; message?: string }> {
    return safeFetchJson<{ success: boolean; message?: string }>(`/api/teams/${encodeURIComponent(id)}/kick`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async toggleTeamLock(id: string): Promise<{ success: boolean; status?: string }> {
    return safeFetchJson<{ success: boolean; status?: string }>(`/api/teams/${encodeURIComponent(id)}/lock`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  // --- Questions Management (Set-Aware) ---
  async getQuestions(setId?: string): Promise<{ questions: Question[]; total: number; set_id?: string }> {
    const url = setId ? `/api/questions?set_id=${encodeURIComponent(setId)}` : '/api/questions';
    return safeFetchJson<{ questions: Question[]; total: number; set_id?: string }>(url, {
      headers: getAuthHeaders(),
    });
  },

  async addQuestion(question: Omit<Question, 'id' | 'created_at'>): Promise<Question> {
    return safeFetchJson<Question>('/api/questions', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(question),
    });
  },

  async updateQuestion(id: string, updates: Partial<Question>): Promise<Question> {
    return safeFetchJson<Question>(`/api/questions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updates),
    });
  },

  async deleteQuestion(id: string): Promise<{ success: boolean; message?: string }> {
    return safeFetchJson<{ success: boolean; message?: string }>(`/api/questions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
  },

  async importQuestions(
    questions: Array<Omit<Question, 'id' | 'created_at'>>,
    mode: 'REPLACE' | 'APPEND' = 'REPLACE',
    setId?: string
  ): Promise<{ success: boolean; count: number; total: number; questions: Question[]; message: string; set_id?: string }> {
    return safeFetchJson<{ success: boolean; count: number; total: number; questions: Question[]; message: string; set_id?: string }>('/api/questions/import', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ questions, mode, set_id: setId }),
    });
  },

  // =========================================================================
  // --- QUESTION SETS (NGÂN HÀNG BỘ ĐỀ) API CLIENT ---
  // =========================================================================

  async getQuestionSets(): Promise<{ question_sets: QuestionSet[]; total: number; active_set_id: string }> {
    return safeFetchJson<{ question_sets: QuestionSet[]; total: number; active_set_id: string }>('/api/question-sets', {
      headers: getAuthHeaders(),
    });
  },

  async getQuestionSet(id: string): Promise<{ set: QuestionSet; questions: Question[]; total: number }> {
    return safeFetchJson<{ set: QuestionSet; questions: Question[]; total: number }>(`/api/question-sets/${encodeURIComponent(id)}`, {
      headers: getAuthHeaders(),
    });
  },

  async getSetQuestions(id: string): Promise<{ set_id: string; set_name: string; set_code: string; questions: Question[]; total: number }> {
    return safeFetchJson<{ set_id: string; set_name: string; set_code: string; questions: Question[]; total: number }>(`/api/question-sets/${encodeURIComponent(id)}/questions`, {
      headers: getAuthHeaders(),
    });
  },

  async createQuestionSet(data: {
    name: string;
    code?: string;
    description?: string;
    category?: string;
    duration_minutes?: number;
    status?: QuestionSetStatus;
    allow_practice?: boolean;
    allow_competition?: boolean;
    shuffle_questions?: boolean;
    shuffle_options?: boolean;
    practice_timer_enabled?: boolean;
    practice_time_limit_minutes?: number;
    practice_question_count?: number;
  }): Promise<{ success: boolean; set: QuestionSet; message: string }> {
    return safeFetchJson<{ success: boolean; set: QuestionSet; message: string }>('/api/question-sets', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
  },

  async updateQuestionSet(id: string, updates: Partial<QuestionSet>): Promise<{ success: boolean; set: QuestionSet; message: string }> {
    return safeFetchJson<{ success: boolean; set: QuestionSet; message: string }>(`/api/question-sets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updates),
    });
  },

  async deleteQuestionSet(id: string): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>(`/api/question-sets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
  },

  async deleteQuestionCategory(category: string): Promise<{ success: boolean; deletedSetsCount: number; deletedQuestionsCount: number; message: string }> {
    return safeFetchJson<{ success: boolean; deletedSetsCount: number; deletedQuestionsCount: number; message: string }>(`/api/question-categories/${encodeURIComponent(category)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
  },

  async duplicateQuestionSet(id: string): Promise<{ success: boolean; set: QuestionSet; count: number; message: string }> {
    return safeFetchJson<{ success: boolean; set: QuestionSet; count: number; message: string }>(`/api/question-sets/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async setQuestionSetStatus(id: string, status: QuestionSetStatus): Promise<{ success: boolean; set: QuestionSet; message: string }> {
    return safeFetchJson<{ success: boolean; set: QuestionSet; message: string }>(`/api/question-sets/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
  },

  async addQuestionToSet(
    setId: string,
    question: Omit<Question, 'id' | 'created_at'>
  ): Promise<{ success: boolean; question: Question; set_id: string; message: string }> {
    return safeFetchJson<{ success: boolean; question: Question; set_id: string; message: string }>(`/api/question-sets/${encodeURIComponent(setId)}/questions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(question),
    });
  },

  async importQuestionsToSet(
    setId: string,
    questions: Array<Omit<Question, 'id' | 'created_at'>>,
    mode: 'REPLACE' | 'APPEND' = 'REPLACE'
  ): Promise<{ success: boolean; count: number; total: number; questions: Question[]; message: string }> {
    return safeFetchJson<{ success: boolean; count: number; total: number; questions: Question[]; message: string }>(`/api/question-sets/${encodeURIComponent(setId)}/import`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ questions, mode }),
    });
  },

  async moveQuestionToSet(questionId: string, targetSetId: string): Promise<{ success: boolean; question: Question; message: string }> {
    return safeFetchJson<{ success: boolean; question: Question; message: string }>('/api/question-sets/move-question', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ questionId, targetSetId }),
    });
  },

  async setupCompetitionSet(options: {
    setId?: string;
    random?: boolean;
    mode?: 'ALL' | 'FIRST_N' | 'RANDOM_N';
    countLimit?: number;
    multiSetMode?: boolean;
    teamSetAssignments?: Record<string, string>;
    competitionName?: string;
  }): Promise<{ success: boolean; competition: Competition; message: string }> {
    return safeFetchJson<{ success: boolean; competition: Competition; message: string }>('/api/competition/setup-set', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(options),
    });
  },

  async getCompetitionHistory(): Promise<{ history: CompetitionHistoryItem[]; total: number }> {
    return safeFetchJson<{ history: CompetitionHistoryItem[]; total: number }>('/api/competition/history', {
      headers: getAuthHeaders(),
    });
  },

  async resetDemo(): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>('/api/reset-demo', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async getLeaderboard(): Promise<{ leaderboard: TeamScoreStats[]; total: number }> {
    return safeFetchJson<{ leaderboard: TeamScoreStats[]; total: number }>('/api/leaderboard');
  },

  async getCurrentResults(): Promise<{
    session: QuestionSession | null;
    answers: AnswerSubmission[];
    result?: QuestionSummaryResult | null;
  }> {
    return safeFetchJson<{
      session: QuestionSession | null;
      answers: AnswerSubmission[];
      result?: QuestionSummaryResult | null;
    }>('/api/results/current', {
      headers: getAuthHeaders(),
    });
  },

  async getLogs(filters?: {
    team_id?: string;
    question_id?: string;
    event_type?: string;
    limit?: number;
  }): Promise<{ logs: EventLog[]; total: number }> {
    const params = new URLSearchParams();
    if (filters?.team_id) params.set('team_id', filters.team_id);
    if (filters?.question_id) params.set('question_id', filters.question_id);
    if (filters?.event_type) params.set('event_type', filters.event_type);
    if (filters?.limit) params.set('limit', filters.limit.toString());

    return safeFetchJson<{ logs: EventLog[]; total: number }>(`/api/logs?${params.toString()}`, {
      headers: getAuthHeaders(),
    });
  },

  // =========================================================================
  // --- ANTI-CHEAT & PROCTORING API ---
  // =========================================================================

  async getAntiCheatSummary(): Promise<{
    teamsStats: TeamAntiCheatStats[];
    totalIncidents: number;
    highRiskCount: number;
    focusLostCount: number;
    fullscreenExitCount: number;
    possibleAiCount: number;
    confirmedAiCount: number;
    copyPasteCount: number;
    settings: AntiCheatSettings;
  }> {
    return safeFetchJson<{
      teamsStats: TeamAntiCheatStats[];
      totalIncidents: number;
      highRiskCount: number;
      focusLostCount: number;
      fullscreenExitCount: number;
      possibleAiCount: number;
      confirmedAiCount: number;
      copyPasteCount: number;
      settings: AntiCheatSettings;
    }>('/api/anti-cheat/summary', {
      headers: getAuthHeaders(),
    });
  },

  async getAntiCheatLogs(filters?: {
    team_id?: string;
    event_type?: string;
    risk_level?: string;
    limit?: number;
  }): Promise<{ logs: AntiCheatLog[]; total: number }> {
    const params = new URLSearchParams();
    if (filters?.team_id) params.set('team_id', filters.team_id);
    if (filters?.event_type) params.set('event_type', filters.event_type);
    if (filters?.risk_level) params.set('risk_level', filters.risk_level);
    if (filters?.limit) params.set('limit', filters.limit.toString());

    return safeFetchJson<{ logs: AntiCheatLog[]; total: number }>(`/api/anti-cheat/logs?${params.toString()}`, {
      headers: getAuthHeaders(),
    });
  },

  async getTeamAntiCheatDetails(teamId: string): Promise<{
    stats: TeamAntiCheatStats;
    logs: AntiCheatLog[];
  }> {
    return safeFetchJson<{
      stats: TeamAntiCheatStats;
      logs: AntiCheatLog[];
    }>(`/api/anti-cheat/team/${encodeURIComponent(teamId)}`);
  },

  async reportAntiCheatEvent(payload: {
    team_id: string;
    session_id?: string;
    event_type: AntiCheatEventType;
    duration_away_sec?: number;
    question_id?: string;
    display_question_number?: number;
    description?: string;
    metadata?: Record<string, any>;
  }): Promise<any> {
    return safeFetchJson<any>('/api/anti-cheat/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async acknowledgeAntiCheatWarning(payload: {
    team_id: string;
    warning_id?: string;
    session_id?: string;
    question_id?: string;
  }): Promise<{ success: boolean; stats: TeamAntiCheatStats }> {
    return safeFetchJson<{ success: boolean; stats: TeamAntiCheatStats }>('/api/anti-cheat/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async clearTeamAntiCheat(teamId: string): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>(`/api/anti-cheat/clear-team/${encodeURIComponent(teamId)}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async clearAllAntiCheat(): Promise<{ success: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; message: string }>('/api/anti-cheat/clear-all', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    });
  },

  async lockTeamAntiCheat(
    teamId: string,
    isLocked: boolean,
    reason?: string
  ): Promise<{ success: boolean; stats: TeamAntiCheatStats }> {
    return safeFetchJson<{ success: boolean; stats: TeamAntiCheatStats }>(`/api/anti-cheat/lock-team/${encodeURIComponent(teamId)}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isLocked, reason }),
    });
  },

  async getAntiCheatSettings(): Promise<AntiCheatSettings> {
    return safeFetchJson<AntiCheatSettings>('/api/anti-cheat/settings');
  },

  async updateAntiCheatSettings(settings: Partial<AntiCheatSettings>): Promise<AntiCheatSettings> {
    return safeFetchJson<AntiCheatSettings>('/api/anti-cheat/settings', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(settings),
    });
  },

  // =========================================================================
  // --- HYBRID CLOUD <-> LAN SYNCHRONIZATION API METHODS ---
  // =========================================================================

  async exportSyncBundle(sourceType: ServerMode = 'ONLINE', sourceUrl?: string): Promise<SyncQuestionSetsBundle> {
    const url = `/api/sync/export-bundle?sourceType=${sourceType}&sourceUrl=${encodeURIComponent(sourceUrl || '')}`;
    return safeFetchJson<SyncQuestionSetsBundle>(url);
  },

  async importSyncBundle(
    bundle: SyncQuestionSetsBundle,
    mode: 'REPLACE' | 'MERGE' = 'MERGE'
  ): Promise<{ success: boolean; setsCount: number; questionsCount: number; message: string }> {
    return safeFetchJson<{ success: boolean; setsCount: number; questionsCount: number; message: string }>(
      '/api/sync/import-bundle',
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ bundle, mode }),
      }
    );
  },

  async exportResultsBundle(quizId?: string, sourceType: ServerMode = 'LAN'): Promise<SyncResultsBundle> {
    const url = `/api/sync/export-results?sourceType=${sourceType}${quizId ? `&quizId=${encodeURIComponent(quizId)}` : ''}`;
    return safeFetchJson<SyncResultsBundle>(url);
  },

  async importResultsBundle(
    bundle: SyncResultsBundle
  ): Promise<{ success: boolean; quizId: string; isDuplicate: boolean; message: string }> {
    return safeFetchJson<{ success: boolean; quizId: string; isDuplicate: boolean; message: string }>(
      '/api/sync/import-results',
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ bundle }),
      }
    );
  },

  async syncCloudToLan(cloudUrl: string): Promise<{ success: boolean; message: string; result?: any }> {
    return safeFetchJson<{ success: boolean; message: string; result?: any }>('/api/sync/cloud-to-lan', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ cloudUrl }),
    });
  },

  async syncLanToCloud(
    cloudUrl: string,
    quizId?: string
  ): Promise<{ success: boolean; message: string; cloudResponse?: any }> {
    const adminToken = getAdminToken();
    return safeFetchJson<{ success: boolean; message: string; cloudResponse?: any }>('/api/sync/lan-to-cloud', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ cloudUrl, adminToken, quizId }),
    });
  },

  // =========================================================================
  // --- PRACTICE MODE (CHẾ ĐỘ ÔN LUYỆN) API CLIENT METHODS ---
  // =========================================================================

  async getPracticeSettings(): Promise<{ success: boolean; settings: PracticeSettings }> {
    return safeFetchJson<{ success: boolean; settings: PracticeSettings }>('/api/practice/settings');
  },

  async updatePracticeSettings(settings: Partial<PracticeSettings>): Promise<{ success: boolean; settings: PracticeSettings; message: string }> {
    return safeFetchJson<{ success: boolean; settings: PracticeSettings; message: string }>('/api/practice/settings', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(settings),
    });
  },

  async getPracticeSets(): Promise<{ success: boolean; sets: QuestionSet[]; total: number }> {
    return safeFetchJson<{ success: boolean; sets: QuestionSet[]; total: number }>('/api/practice/sets');
  },

  async startPracticeSession(params: {
    setId?: string;
    playerId: string;
    playerName?: string;
    teamId?: string;
    isWeakOnly?: boolean;
  }): Promise<{
    success: boolean;
    session: PracticeSession;
    questions: PracticeQuestionItem[];
    totalQuestions: number;
    message: string;
  }> {
    return safeFetchJson<{
      success: boolean;
      session: PracticeSession;
      questions: PracticeQuestionItem[];
      totalQuestions: number;
      message: string;
    }>('/api/practice/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  },

  async submitPracticeAnswer(params: {
    sessionId: string;
    questionId: string;
    selectedOption: string;
  }): Promise<{
    success: boolean;
    isCorrect: boolean;
    correctAnswer: string;
    correctAnswerText?: string;
    explanation?: string;
    updatedSession: PracticeSession;
  }> {
    return safeFetchJson<{
      success: boolean;
      isCorrect: boolean;
      correctAnswer: string;
      correctAnswerText?: string;
      explanation?: string;
      updatedSession: PracticeSession;
    }>('/api/practice/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  },

  async completePracticeSession(
    sessionId: string,
    durationSec: number = 0
  ): Promise<{ success: boolean; session: PracticeSession; message: string }> {
    return safeFetchJson<{ success: boolean; session: PracticeSession; message: string }>('/api/practice/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, durationSec }),
    });
  },

  async getPracticeHistory(
    playerId?: string
  ): Promise<{ success: boolean; history: PracticeSession[]; total: number }> {
    const url = `/api/practice/history${playerId ? `?playerId=${encodeURIComponent(playerId)}` : ''}`;
    return safeFetchJson<{ success: boolean; history: PracticeSession[]; total: number }>(url);
  },

  async getWeakPracticeQuestions(
    playerId?: string,
    setId?: string
  ): Promise<{ success: boolean; weakQuestions: WeakQuestionStat[]; total: number }> {
    const params = new URLSearchParams();
    if (playerId) params.set('playerId', playerId);
    if (setId) params.set('setId', setId);
    const url = `/api/practice/weak-questions${params.toString() ? `?${params.toString()}` : ''}`;
    return safeFetchJson<{ success: boolean; weakQuestions: WeakQuestionStat[]; total: number }>(url);
  },
};



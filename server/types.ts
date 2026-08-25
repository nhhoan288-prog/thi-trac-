export type QuizState =
  | 'IDLE'
  | 'QUESTION_BOARD'
  | 'QUESTION_READY'
  | 'RUNNING'
  | 'TIME_UP'
  | 'ANSWER_LOCKED'
  | 'RESULT'
  | 'SHOW_QUESTION_RESULT'
  | 'LEADERBOARD'
  | 'FINISHED'
  | 'RECOVERY_REQUIRED';

export type AnswerOption = 'A' | 'B' | 'C' | 'D' | string;

export type AnswerDetectionStatus =
  | 'CONFIRMED_HIGH'
  | 'CONFIRMED_MEDIUM'
  | 'CONFIRMED_LOW'
  | 'AMBIGUOUS'
  | 'NEEDS_REVIEW'
  | 'MANUAL_CONFIRMED'
  | 'EXPLICIT_TEXT';

export type AnswerDetectionConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export interface QuestionOptionFormatting {
  isBold: boolean;
  boldCharRatio: number;
  isItalic: boolean;
  isUnderline: boolean;
  fontColor?: string;
  colorHexNormalized?: string;
  isRedColor?: boolean;
  highlightColor?: string;
  isYellowHighlight?: boolean;
  fontFamily?: string;
  fontSizePt?: number;
  isStrike?: boolean;
  shadingColor?: string;
  rawSignals: string[];
}

export interface QuestionOption {
  id: string;
  labelOriginal: string; // e.g. "a", "A", "1", "A)"
  labelNormalized: string; // e.g. "A", "B", "C", "1"
  text: string;
  formatting?: QuestionOptionFormatting;
  detectedAnswerScore?: number;
}

export interface AnswerDetectionSettings {
  detectColor: boolean;
  detectHighlight: boolean;
  detectBold: boolean;
  detectUnderline: boolean;
  detectItalic: boolean;
  detectFont: boolean;
  detectSize: boolean;
  detectShading: boolean;
  boldThresholdRatio: number;
}

export type ExamStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'TIMEOUT';

export interface Team {
  team_id: string; // e.g. "TEAM01"
  team_number: number; // e.g. 1
  team_name: string; // e.g. "Đội 01"
  display_name: string; // e.g. "Đội 01 - Rồng Vàng"
  status: 'ACTIVE' | 'LOCKED';
  connected: boolean;
  active_client_id?: string;
  ip_address?: string;
  avatar_color?: string;
  created_at: string;
}

export type QuestionSetStatus = 'DRAFT' | 'READY' | 'IN_USE' | 'LOCKED';

export interface QuestionSet {
  id: string; // e.g. "SET-01", "SET-NET01"
  code: string; // e.g. "OLYMPIC50", "NET01"
  name: string; // e.g. "Tin học cơ bản", "Mạng máy tính cơ bản"
  description?: string;
  category: string; // e.g. "Tin học", "Mạng máy tính", "An toàn thông tin"
  duration_minutes: number; // e.g. 30
  total_questions: number; // count of questions belonging to this set
  status: QuestionSetStatus;
  is_default?: boolean;
  allow_practice?: boolean; // Default true: allows players to practice this set
  allow_competition?: boolean; // Default true: allows this set in official exams
  shuffle_questions?: boolean; // Randomize question order when practicing
  shuffle_options?: boolean; // Randomize options order when practicing
  practice_timer_enabled?: boolean; // Whether practice has time countdown
  practice_time_limit_minutes?: number; // Practice timer duration (e.g. 15, 30 mins)
  practice_question_count?: number; // 0 = all questions, or X random questions per session
  allow_download_original?: boolean; // False by default
  created_at: string;
  updated_at: string;
}

export interface Question {
  id: string;
  question_number: number;
  set_id?: string; // Foreign key linking to QuestionSet.id
  setId?: string; // Alias for compatibility
  content: string;
  options?: QuestionOption[];
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: AnswerOption;
  time_limit?: number; // in seconds
  points?: number; // 0.6 for standard 50 questions
  image_url?: string;
  question_type: 'MULTIPLE_CHOICE';
  explanation?: string;
  category?: string;
  answerDetectionStatus?: AnswerDetectionStatus;
  answerDetectionReason?: string;
  answerDetectionConfidence?: AnswerDetectionConfidence;
  created_at: string;
}

export interface SanitizedQuestion {
  id: string;
  question_number: number;
  set_id?: string;
  setId?: string;
  content: string;
  options?: QuestionOption[];
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  time_limit?: number;
  points?: number;
  image_url?: string;
  question_type: 'MULTIPLE_CHOICE';
  explanation?: string;
  category?: string;
}

// Option item in a candidate's randomized exam session
export interface SessionOptionItem {
  optionId: string; // e.g. "opt_a", "opt_b", "opt_c", "opt_d"
  displayLabel: 'A' | 'B' | 'C' | 'D' | string; // Shuffled label displayed to candidate
  labelOriginal?: string;
  content: string; // Option text
}

// Question item in a candidate's randomized exam session (Sanitized: NO correct answer)
export interface SessionQuestionItem {
  questionId: string;
  displayNumber: number; // 1 to 50
  originalNumber: number;
  content: string;
  options: SessionOptionItem[]; // Shuffled options
  image_url?: string;
  category?: string;
}

// Answer submitted by candidate for a specific question
export interface CandidateAnswer {
  questionId: string;
  selectedOptionId: string;
  answeredAtMs: number;
  displayNumber: number;
}

// Individual exam session for each candidate / team
export interface QuizSession {
  id: string; // e.g. "QS-TEAM01-..."
  playerId: string; // team_id
  playerName: string; // team_name
  displayName: string;
  avatarColor?: string;
  startTimeMs: number; // Server timestamp when started
  durationLimitMs: number; // Default 30 * 60 * 1000 = 1,800,000 ms
  submitTimeMs: number | null;
  durationSec: number | null;
  status: ExamStatus;
  answers: Record<string, CandidateAnswer>; // questionId -> answer
  correctAnswersCount: number;
  score: number; // correctAnswersCount * 0.6 (formatted to 1 decimal place)
  sessionSeed: string;
  questionsOrder: SessionQuestionItem[]; // 50 shuffled questions with shuffled options
  createdAt: string;
}

// Sanitized session sent to client (does NOT contain answers key mapping of other players)
export interface SanitizedQuizSession {
  id: string;
  playerId: string;
  playerName: string;
  displayName: string;
  avatarColor?: string;
  startTimeMs: number;
  durationLimitMs: number;
  serverTimeMs: number;
  remainingTimeSec: number;
  submitTimeMs: number | null;
  durationSec: number | null;
  status: ExamStatus;
  answers: Record<string, { questionId: string; selectedOptionId: string; answeredAtMs: number }>;
  questions: SessionQuestionItem[];
  totalQuestions: number;
  correctAnswersCount?: number; // Only returned if SUBMITTED or TIMEOUT
  score?: number; // Only returned if SUBMITTED or TIMEOUT
}

export interface Competition {
  id: string;
  name: string;
  description: string;
  organizer: string;
  event_date: string;
  logo_url?: string;
  is_active: boolean;
  current_question_index: number;
  current_session_id?: string;
  selected_team_id?: string;
  state: QuizState;
  completed_question_numbers?: number[];
  total_questions?: number;
  duration_minutes?: number;
  points_per_question?: number;
  // Multi-set & Active Set properties
  active_set_id?: string; // ID of the QuestionSet selected for current match
  active_set_name?: string;
  active_set_code?: string;
  question_selection_mode?: 'ALL' | 'FIRST_N' | 'RANDOM_N';
  question_count_limit?: number;
  multi_set_mode?: boolean;
  team_set_assignments?: Record<string, string>; // team_id -> set_id
}

export interface CompetitionHistoryItem {
  id: string;
  competition_id: string;
  competition_name: string;
  set_id: string;
  set_name: string;
  set_code: string;
  total_questions: number;
  duration_minutes: number;
  completed_at_iso: string;
  completed_at_ms: number;
  teams_count: number;
  leaderboard: TeamScoreStats[];
  winner_team?: string;
  winner_score?: number;
}

export interface QuestionSession {
  id: string;
  competition_id: string;
  question_id: string;
  question_number: number;
  selected_team_id?: string;
  status: QuizState;
  started_at_ms: number;
  ended_at_ms: number;
  time_limit_ms: number;
  correct_answer: AnswerOption;
  created_at: string;
}

export interface AnswerSubmission {
  id: string;
  question_session_id: string;
  question_id: string;
  team_id: string;
  answer: AnswerOption;
  received_at_ms: number;
  response_time_ms: number;
  is_correct: boolean;
  score: number;
  server_sequence: number;
  created_at: string;
}

export interface EventLog {
  id: string;
  timestamp_iso: string;
  timestamp_ms: number;
  event_type:
    | 'SYSTEM_BOOT'
    | 'EXAM_STARTED'
    | 'EXAM_ANSWER_SAVED'
    | 'EXAM_SUBMITTED'
    | 'EXAM_TIMEOUT'
    | 'EXAM_RESET'
    | 'QUESTION_READY'
    | 'QUESTION_STARTED'
    | 'ANSWER_SUBMITTED'
    | 'ANSWER_REJECTED'
    | 'QUESTION_TIME_UP'
    | 'QUESTION_LOCKED'
    | 'QUESTION_RESULT'
    | 'SCORE_UPDATED'
    | 'TEAM_CONNECTED'
    | 'TEAM_DISCONNECTED'
    | 'TEAM_OVERRIDE_KICK'
    | 'TEAM_UPDATED'
    | 'TEAM_RENAMED'
    | 'COMPETITION_RESET'
    | 'COMPETITION_FINISHED'
    | 'MANUAL_SCORE_ADJUST'
    | 'SIMULATION_TRIGGERED'
    | 'ANTI_CHEAT_VIOLATION'
    | 'ANTI_CHEAT_WARNING_ACK'
    | 'ANTI_CHEAT_LOCKED'
    | 'ANTI_CHEAT_CLEARED';
  team_id?: string;
  question_id?: string;
  description: string;
  metadata?: Record<string, unknown>;
}

// --- ANTI-CHEAT & PROCTORING SYSTEM TYPES ---
export type AntiCheatEventType =
  | 'WINDOW_BLUR'
  | 'EXAM_WINDOW_LOST_FOCUS'
  | 'TAB_SWITCH'
  | 'TAB_HIDDEN'
  | 'WINDOW_FOCUS'
  | 'EXIT_FULLSCREEN'
  | 'FULLSCREEN_EXIT'
  | 'POSSIBLE_AI_USAGE'
  | 'CONFIRMED_AI_SITE'
  | 'SUSPICIOUS_AI_WORKFLOW'
  | 'ABNORMAL_REQUEST'
  | 'DATA_TAMPER_ATTEMPT'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'DEVTOOLS_SHORTCUT'
  | 'RIGHT_CLICK_ATTEMPT'
  | 'PROLONGED_ABSENCE'
  | 'CONNECTION_LOST'
  | 'ANTI_CHEAT_WARNING_ACKNOWLEDGED';

export type AntiCheatRiskLevel = 'NORMAL' | 'SUSPICIOUS' | 'WARNING' | 'CRITICAL';

export interface AntiCheatLog {
  id: string;
  team_id: string;
  session_id?: string;
  team_name: string;
  display_name: string;
  event_type: AntiCheatEventType;
  risk_score_delta: number;
  risk_score_before: number;
  risk_score_after: number;
  risk_level: AntiCheatRiskLevel;
  duration_away_sec?: number;
  question_id?: string;
  display_question_number?: number;
  description: string;
  metadata?: Record<string, unknown>;
  timestamp_ms: number;
  timestamp_iso: string;
  warning_id?: string;
  acknowledged: boolean;
  acknowledged_at_ms?: number;
}

export interface TeamAntiCheatStats {
  team_id: string;
  team_name: string;
  display_name: string;
  avatar_color?: string;
  total_violations: number;
  total_warnings: number;
  total_acknowledged: number;
  risk_score: number;
  risk_level: AntiCheatRiskLevel;
  focus_lost_count: number;
  fullscreen_exit_count: number;
  possible_ai_count: number;
  confirmed_ai_count: number;
  abnormal_request_count: number;
  copy_paste_count: number;
  devtools_count: number;
  total_away_seconds: number;
  last_violation_type?: AntiCheatEventType;
  last_violation_time_ms?: number;
  last_violation_desc?: string;
  is_locked: boolean;
  lock_reason?: string;
}

export interface AntiCheatSettings {
  strict_mode_enabled: boolean;
  prevent_copy_paste: boolean;
  require_fullscreen: boolean;
  max_allowed_violations: number;
  max_risk_score: number;
  auto_lock_on_threshold: boolean;
  sound_alert_enabled: boolean;
}

export interface TeamScoreStats {
  team_id: string;
  team_number: number;
  team_name: string;
  display_name: string;
  total_score: number; // e.g. 27.0
  correct_count: number; // e.g. 45
  wrong_count: number;
  unanswered_count: number;
  answered_count: number;
  total_questions: number; // 50
  average_response_time_sec: number;
  total_response_time_sec: number; // durationSec
  status: ExamStatus;
  submit_time_ms: number | null;
  start_time_ms: number | null;
  rank: number;
  avatar_color?: string;
}

export interface QuestionResultItem {
  team_id: string;
  team_name: string;
  display_name: string;
  answer: AnswerOption | null;
  response_time_sec: number | null;
  is_correct: boolean;
  score: number;
  server_sequence: number;
  is_fastest: boolean;
}

export interface QuestionSummaryResult {
  session_id?: string;
  question_id: string;
  question_number: number;
  content: string;
  correct_answer: AnswerOption;
  explanation?: string;
  category?: string;
  options?: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  total_teams?: number;
  total_submissions?: number;
  total_submitted?: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  distribution?: {
    A: number;
    B: number;
    C: number;
    D: number;
    NO_ANSWER: number;
  };
  fastest_team?: {
    team_id: string;
    team_name: string;
    display_name: string;
    response_time_sec: number;
    answer: AnswerOption;
  };
  fastest_teams?: QuestionResultItem[];
  results?: QuestionResultItem[];
  all_results?: QuestionResultItem[];
}

// --- Hybrid Architecture & Sync Types ---
export type ConnectionMode = 'AUTO' | 'ONLINE' | 'LAN';
export type ServerMode = 'ONLINE' | 'LAN';

export interface ConnectionStatus {
  mode: ConnectionMode;
  activeServerMode: ServerMode;
  onlineServerUrl: string;
  lanServerUrl: string;
  activeServerUrl: string;
  isCompetitionLocked: boolean;
  onlineStatus: 'CONNECTED' | 'DISCONNECTED' | 'CHECKING';
  lanStatus: 'READY' | 'DISCONNECTED' | 'CHECKING';
  onlineLatencyMs?: number;
  lanLatencyMs?: number;
  lastCheckedAt?: number;
  errorDetails?: string;
}

export interface SyncQuestionSetsBundle {
  version: string;
  exportedAt: string;
  exportedAtMs: number;
  sourceServerType: ServerMode;
  sourceServerUrl?: string;
  question_sets: QuestionSet[];
  questions: Question[];
  categories: string[];
  settings?: {
    duration_minutes: number;
    points_per_question: number;
    total_questions: number;
  };
}

export interface SyncResultsBundle {
  version: string;
  exportedAt: string;
  exportedAtMs: number;
  quizId: string;
  competitionName: string;
  sourceServerType: ServerMode;
  sourceServerUrl?: string;
  historyItem: CompetitionHistoryItem;
  sessions: QuizSession[];
  leaderboard: TeamScoreStats[];
  teams: Team[];
  syncedAt?: string;
}

// ====================================================
// PRACTICE MODE (ÔN LUYỆN) TYPES
// ====================================================
export interface PracticeOptionItem {
  id: string;
  labelOriginal: string;
  labelNormalized: string;
  text: string;
  formatting?: QuestionOptionFormatting;
}

export interface PracticeQuestionItem {
  id: string;
  question_number: number;
  setId: string;
  setName?: string;
  content: string;
  options: PracticeOptionItem[];
  image_url?: string;
  category?: string;
  explanation?: string;
  correct_answer?: AnswerOption;
}

export interface PracticeAnswer {
  id: string;
  sessionId: string;
  questionId: string;
  selectedOption: string;
  isCorrect: boolean;
  correctAnswer: string;
  answeredAt: number;
  explanation?: string;
}

export interface PracticeSession {
  id: string;
  playerId: string;
  playerName: string;
  teamId?: string;
  setId: string;
  setName: string;
  mode: 'practice';
  startedAt: number;
  completedAt: number | null;
  totalQuestions: number;
  correctAnswers: number;
  wrongAnswers: number;
  score: number;
  durationSec: number;
  timeLimitMinutes?: number;
  isWeakOnly?: boolean;
  answers: Record<string, PracticeAnswer>;
}

export interface WeakQuestionStat {
  questionId: string;
  content: string;
  options?: QuestionOption[];
  category?: string;
  setId: string;
  setName: string;
  totalAttempts: number;
  wrongCount: number;
  accuracy: number;
  lastAttemptAt: number;
  explanation?: string;
}

export interface PracticeSettings {
  allow_practice_global: boolean;
}


import fs from 'fs';
import path from 'path';
import {
  Competition,
  Team,
  Question,
  QuestionSet,
  QuestionSetStatus,
  CompetitionHistoryItem,
  QuestionSession,
  AnswerSubmission,
  EventLog,
  TeamScoreStats,
  QuizState,
  QuizSession,
  SessionQuestionItem,
  SessionOptionItem,
  SanitizedQuizSession,
  AntiCheatLog,
  AntiCheatEventType,
  AntiCheatRiskLevel,
  TeamAntiCheatStats,
  AntiCheatSettings,
  ServerMode,
  SyncQuestionSetsBundle,
  SyncResultsBundle,
  PracticeSession,
  PracticeAnswer,
  PracticeQuestionItem,
  PracticeOptionItem,
  WeakQuestionStat,
  PracticeSettings,
} from './types';
import { DEMO_QUESTIONS, DEMO_TEAMS, DEFAULT_QUESTION_SETS, ALL_SEED_QUESTIONS } from './demoData';

interface DatabaseSchema {
  competition: Competition;
  teams: Team[];
  question_sets: QuestionSet[];
  questions: Question[];
  competition_history: CompetitionHistoryItem[];
  question_sessions: QuestionSession[];
  quiz_sessions: QuizSession[]; // Individual candidate / team exam sessions
  practice_sessions: PracticeSession[]; // Dedicated practice sessions (100% separate from competition)
  practice_answers: PracticeAnswer[]; // Answers recorded during practice
  practice_settings: PracticeSettings; // Global practice configurations
  answers: AnswerSubmission[];
  event_logs: EventLog[];
  anti_cheat_logs: AntiCheatLog[];
  anti_cheat_settings: AntiCheatSettings;
  settings: {
    admin_password_hash: string;
    sound_enabled: boolean;
    auto_advance_seconds: number;
    duration_minutes: number;
    points_per_question: number;
    total_questions: number;
  };
}

// Deterministic Mulberry32 PRNG
function createMulberry32(seedNum: number) {
  return function () {
    let t = (seedNum += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stringToSeed(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return hash;
}

function seededShuffle<T>(array: T[], randomFn: () => number): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

class QuizDatabase {
  private dataDir: string;
  private dbFilePath: string;
  private db: DatabaseSchema;
  private saveTimeout: NodeJS.Timeout | null = null;

  constructor() {
    this.dataDir = path.join(process.cwd(), 'data');
    this.dbFilePath = path.join(this.dataDir, 'quiz_database.json');
    this.db = this.initDatabase();
  }

  private initDatabase(): DatabaseSchema {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }

    if (fs.existsSync(this.dbFilePath)) {
      try {
        const raw = fs.readFileSync(this.dbFilePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.questions)) {
          // Initialize question_sets if missing or empty
          if (!Array.isArray(parsed.question_sets) || parsed.question_sets.length === 0) {
            parsed.question_sets = JSON.parse(JSON.stringify(DEFAULT_QUESTION_SETS));
          }

          // Backfill set_id on existing questions if missing
          let questionsModified = false;
          parsed.questions.forEach((q: Question) => {
            if (!q.set_id && !q.setId) {
              q.set_id = 'SET-01';
              q.setId = 'SET-01';
              questionsModified = true;
            }
          });

          // If other seed sets' questions are missing from the DB, append them
          const existingSetIds = new Set(parsed.questions.map((q: Question) => q.set_id || q.setId));
          if (!existingSetIds.has('SET-02')) {
            parsed.questions.push(...ALL_SEED_QUESTIONS.filter((q) => q.set_id !== 'SET-01'));
            questionsModified = true;
          }

          // Compute accurate total_questions for each set
          parsed.question_sets.forEach((set: QuestionSet) => {
            const count = parsed.questions.filter((q: Question) => (q.set_id || q.setId) === set.id).length;
            set.total_questions = count;
            if (count > 0 && set.status === 'DRAFT') {
              set.status = 'READY';
            }
          });

          if (!Array.isArray(parsed.competition_history)) {
            parsed.competition_history = [];
          }

          if (parsed.competition) {
            parsed.competition.name = parsed.competition.name || 'HỘI THI OLYMPIC CNTT NĂM 2026';
            if (!parsed.competition.active_set_id) {
              parsed.competition.active_set_id = 'SET-01';
              parsed.competition.active_set_name = 'Tin học & Mạng Olympic CNTT (Chuẩn 50 câu)';
              parsed.competition.active_set_code = 'OLYMPIC50';
            }
            parsed.competition.question_selection_mode = parsed.competition.question_selection_mode || 'ALL';
            parsed.competition.total_questions = parsed.competition.total_questions || 50;
            parsed.competition.duration_minutes = parsed.competition.duration_minutes || 30;
            parsed.competition.points_per_question = parsed.competition.points_per_question || 0.6;
          }

          if (!Array.isArray(parsed.quiz_sessions)) {
            parsed.quiz_sessions = [];
          }
          if (!Array.isArray(parsed.practice_sessions)) {
            parsed.practice_sessions = [];
          }
          if (!Array.isArray(parsed.practice_answers)) {
            parsed.practice_answers = [];
          }
          if (!parsed.practice_settings) {
            parsed.practice_settings = {
              allow_practice_global: true,
            };
          }
          if (!Array.isArray(parsed.anti_cheat_logs)) {
            parsed.anti_cheat_logs = [];
          }
          if (!parsed.anti_cheat_settings) {
            parsed.anti_cheat_settings = {
              strict_mode_enabled: true,
              prevent_copy_paste: true,
              require_fullscreen: false,
              max_allowed_violations: 5,
              max_risk_score: 80,
              auto_lock_on_threshold: false,
              sound_alert_enabled: true,
            };
          }

          return parsed;
        }
      } catch (err) {
        console.error('Failed to parse existing database file, creating fresh one:', err);
      }
    }

    // Default Fresh Seed
    const initialDb: DatabaseSchema = {
      competition: {
        id: 'COMP-2026-LAN',
        name: 'HỘI THI OLYMPIC CNTT NĂM 2026',
        description: 'Hội thi Olympic Công nghệ Thông tin năm 2026 - Thi trắc nghiệm trực tuyến 50 câu / 30 phút mạng LAN',
        organizer: 'BAN TỔ CHỨC HỘI THI',
        event_date: new Date().toISOString().split('T')[0],
        logo_url: '',
        is_active: true,
        current_question_index: 0,
        state: 'IDLE',
        active_set_id: 'SET-01',
        active_set_name: 'Tin học & Mạng Olympic CNTT (Chuẩn 50 câu)',
        active_set_code: 'OLYMPIC50',
        question_selection_mode: 'ALL',
        total_questions: 50,
        duration_minutes: 30,
        points_per_question: 0.6,
      },
      teams: [...DEMO_TEAMS],
      question_sets: JSON.parse(JSON.stringify(DEFAULT_QUESTION_SETS)),
      questions: JSON.parse(JSON.stringify(ALL_SEED_QUESTIONS)),
      competition_history: [],
      question_sessions: [],
      quiz_sessions: [],
      practice_sessions: [],
      practice_answers: [],
      practice_settings: {
        allow_practice_global: true,
      },
      answers: [],
      event_logs: [
        {
          id: 'LOG-INIT-' + Date.now(),
          timestamp_iso: new Date().toISOString(),
          timestamp_ms: Date.now(),
          event_type: 'SYSTEM_BOOT',
          description: 'Hệ thống thi trắc nghiệm trực tuyến khởi động với 4 bộ đề chuẩn và 20 đội thi.',
        },
      ],
      anti_cheat_logs: [],
      anti_cheat_settings: {
        strict_mode_enabled: true,
        prevent_copy_paste: true,
        require_fullscreen: false,
        max_allowed_violations: 5,
        max_risk_score: 80,
        auto_lock_on_threshold: false,
        sound_alert_enabled: true,
      },
      settings: {
        admin_password_hash: 'admin123',
        sound_enabled: true,
        auto_advance_seconds: 0,
        duration_minutes: 30,
        points_per_question: 0.6,
        total_questions: 50,
      },
    };

    this.saveSync(initialDb);
    return initialDb;
  }

  public save(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    this.saveTimeout = setTimeout(() => {
      this.saveSync(this.db);
    }, 50);
  }

  public saveSync(dataToSave: DatabaseSchema = this.db): void {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const tmpPath = this.dbFilePath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(dataToSave, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.dbFilePath);
    } catch (err) {
      console.error('Error saving database to file:', err);
    }
  }

  // --- Competition Methods ---
  public getCompetition(): Competition {
    return this.db.competition;
  }

  public updateCompetition(updates: Partial<Competition>): Competition {
    this.db.competition = { ...this.db.competition, ...updates };
    this.save();
    return this.db.competition;
  }

  public setQuizState(state: QuizState): void {
    this.db.competition.state = state;
    this.save();
  }

  // --- Teams Methods ---
  public getTeams(): Team[] {
    return this.db.teams;
  }

  public getTeam(teamId: string): Team | undefined {
    return this.db.teams.find((t) => t.team_id.toLowerCase() === teamId.toLowerCase());
  }

  public addTeam(teamData: Omit<Team, 'created_at'>): Team {
    const existing = this.getTeam(teamData.team_id);
    if (existing) {
      throw new Error(`Mã đội ${teamData.team_id} đã tồn tại`);
    }
    const newTeam: Team = {
      ...teamData,
      connected: false,
      created_at: new Date().toISOString(),
    };
    this.db.teams.push(newTeam);
    this.save();
    return newTeam;
  }

  public renameTeam(teamId: string, rawNewName: string, avatarColor?: string): Team {
    const index = this.db.teams.findIndex((t) => t.team_id.toLowerCase() === teamId.toLowerCase());
    if (index === -1) {
      throw new Error(`Không tìm thấy đội có mã ${teamId}`);
    }

    const trimmedName = (rawNewName || '').trim();
    if (!trimmedName) {
      throw new Error('Tên đội không được để trống.');
    }
    if (trimmedName.length > 30) {
      throw new Error('Tên đội không được vượt quá 30 ký tự.');
    }

    // Check duplicate team name across other teams
    const isDuplicate = this.db.teams.some(
      (t) =>
        t.team_id.toLowerCase() !== teamId.toLowerCase() &&
        (t.display_name.trim().toLowerCase() === trimmedName.toLowerCase() ||
         t.team_name.trim().toLowerCase() === trimmedName.toLowerCase())
    );

    if (isDuplicate) {
      throw new Error('Tên đội đã được sử dụng');
    }

    this.db.teams[index].display_name = trimmedName;
    this.db.teams[index].team_name = trimmedName;
    if (avatarColor) {
      this.db.teams[index].avatar_color = avatarColor;
    }

    // Also synchronize any quiz sessions for this team
    if (Array.isArray(this.db.quiz_sessions)) {
      this.db.quiz_sessions.forEach((s) => {
        if (s.playerId?.toLowerCase() === teamId.toLowerCase()) {
          s.playerName = trimmedName;
          s.displayName = trimmedName;
          if (avatarColor) s.avatarColor = avatarColor;
        }
      });
    }

    this.save();
    return this.db.teams[index];
  }

  public updateTeam(teamId: string, updates: Partial<Team>): Team {
    const index = this.db.teams.findIndex((t) => t.team_id.toLowerCase() === teamId.toLowerCase());
    if (index === -1) {
      throw new Error(`Không tìm thấy đội có mã ${teamId}`);
    }
    this.db.teams[index] = { ...this.db.teams[index], ...updates };
    this.save();
    return this.db.teams[index];
  }

  public deleteTeam(teamId: string): boolean {
    const initialLen = this.db.teams.length;
    this.db.teams = this.db.teams.filter((t) => t.team_id.toLowerCase() !== teamId.toLowerCase());
    
    // Clean up associated quiz sessions
    if (Array.isArray(this.db.quiz_sessions)) {
      this.db.quiz_sessions = this.db.quiz_sessions.filter(
        (s) => s.playerId?.toLowerCase() !== teamId.toLowerCase()
      );
    }

    // Clean up answers
    if (Array.isArray(this.db.answers)) {
      this.db.answers = this.db.answers.filter(
        (a) => a.team_id?.toLowerCase() !== teamId.toLowerCase()
      );
    }

    // Clean up anti-cheat logs
    if (Array.isArray(this.db.anti_cheat_logs)) {
      this.db.anti_cheat_logs = this.db.anti_cheat_logs.filter(
        (l) => l.team_id?.toLowerCase() !== teamId.toLowerCase()
      );
    }

    if (this.db.teams.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public setTeamConnection(teamId: string, connected: boolean, clientId?: string, ipAddress?: string): Team | undefined {
    const team = this.getTeam(teamId);
    if (team) {
      team.connected = connected;
      if (connected) {
        team.active_client_id = clientId;
        if (ipAddress) team.ip_address = ipAddress;
      } else {
        if (team.active_client_id === clientId) {
          team.active_client_id = undefined;
        }
      }
      this.save();
    }
    return team;
  }

  // =========================================================================
  // --- QUESTION SETS (NGÂN HÀNG BỘ ĐỀ) METHODS ---
  // =========================================================================

  public getQuestionSets(): QuestionSet[] {
    if (!Array.isArray(this.db.question_sets)) {
      this.db.question_sets = JSON.parse(JSON.stringify(DEFAULT_QUESTION_SETS));
    }
    // Update live question count for each set
    this.db.question_sets.forEach((set) => {
      const count = this.db.questions.filter((q) => (q.set_id || q.setId) === set.id).length;
      set.total_questions = count;
      // Mark as IN_USE if current active set in competition
      if (this.db.competition.active_set_id === set.id && (this.db.competition.state === 'RUNNING' || this.db.competition.state === 'QUESTION_BOARD')) {
        set.status = 'IN_USE';
      } else if (set.status === 'IN_USE') {
        set.status = count > 0 ? 'READY' : 'DRAFT';
      }
    });
    return this.db.question_sets;
  }

  public getQuestionSet(idOrCode: string): QuestionSet | undefined {
    const sets = this.getQuestionSets();
    return sets.find(
      (s) =>
        s.id.toLowerCase() === idOrCode.toLowerCase() ||
        s.code.toLowerCase() === idOrCode.toLowerCase()
    );
  }

  public createQuestionSet(data: {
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
    allow_download_original?: boolean;
  }): QuestionSet {
    const rawName = (data.name || '').trim();
    if (!rawName) {
      throw new Error('Tên bộ đề không được để trống.');
    }

    const sets = this.getQuestionSets();
    const cleanCode = (data.code || `SET${String(sets.length + 1).padStart(2, '0')}`).trim().toUpperCase();

    // Check duplicate code
    const existingCode = sets.find((s) => s.code.toUpperCase() === cleanCode);
    if (existingCode) {
      throw new Error(`Mã bộ đề "${cleanCode}" đã tồn tại. Vui lòng chọn mã khác.`);
    }

    const setId = `SET-${cleanCode}-${Date.now().toString(36).toUpperCase()}`;
    const newSet: QuestionSet = {
      id: setId,
      code: cleanCode,
      name: rawName,
      description: data.description ? data.description.trim() : undefined,
      category: (data.category || 'Tổng hợp').trim(),
      duration_minutes: data.duration_minutes && data.duration_minutes > 0 ? data.duration_minutes : 30,
      total_questions: 0,
      status: data.status || 'DRAFT',
      is_default: false,
      allow_practice: data.allow_practice !== undefined ? data.allow_practice : true,
      allow_competition: data.allow_competition !== undefined ? data.allow_competition : true,
      shuffle_questions: data.shuffle_questions || false,
      shuffle_options: data.shuffle_options || false,
      practice_timer_enabled: data.practice_timer_enabled || false,
      practice_time_limit_minutes: data.practice_time_limit_minutes || 30,
      practice_question_count: data.practice_question_count || 0,
      allow_download_original: data.allow_download_original || false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.db.question_sets.push(newSet);
    this.logEvent('SYSTEM_BOOT', `Tạo bộ đề mới: "${newSet.name}" (Mã: ${newSet.code})`);
    this.save();
    return newSet;
  }

  public updateQuestionSet(id: string, updates: Partial<QuestionSet>): QuestionSet {
    const index = this.db.question_sets.findIndex((s) => s.id.toLowerCase() === id.toLowerCase());
    if (index === -1) {
      throw new Error(`Không tìm thấy bộ đề với ID ${id}`);
    }

    const current = this.db.question_sets[index];

    // If updating code, ensure uniqueness
    if (updates.code && updates.code.toUpperCase() !== current.code.toUpperCase()) {
      const codeDuplicate = this.db.question_sets.find(
        (s) => s.id !== current.id && s.code.toUpperCase() === updates.code!.trim().toUpperCase()
      );
      if (codeDuplicate) {
        throw new Error(`Mã bộ đề "${updates.code}" đã được sử dụng.`);
      }
      updates.code = updates.code.trim().toUpperCase();
    }

    if (updates.name) {
      updates.name = updates.name.trim();
    }

    this.db.question_sets[index] = {
      ...current,
      ...updates,
      updated_at: new Date().toISOString(),
    };

    // If active set name was changed, sync competition metadata
    if (this.db.competition.active_set_id === id) {
      if (updates.name) this.db.competition.active_set_name = updates.name;
      if (updates.code) this.db.competition.active_set_code = updates.code;
      if (updates.duration_minutes) this.db.competition.duration_minutes = updates.duration_minutes;
    }

    this.save();
    return this.db.question_sets[index];
  }

  public deleteQuestionSet(id: string): boolean {
    const set = this.getQuestionSet(id);
    if (!set) {
      throw new Error(`Không tìm thấy bộ đề ${id}`);
    }

    // Safety check: Cannot delete set only if actively running in a live competition right now
    if (
      this.db.competition.active_set_id === set.id &&
      (this.db.competition.state === 'RUNNING' || this.db.competition.state === 'QUESTION_BOARD')
    ) {
      throw new Error('⚠️ Bộ đề này đang được sử dụng trong cuộc thi trực tiếp đang diễn ra và không thể xóa.');
    }

    // Remove all questions associated with this set
    const initialQCount = this.db.questions.length;
    this.db.questions = this.db.questions.filter((q) => (q.set_id || q.setId) !== set.id);

    // Remove the set
    this.db.question_sets = this.db.question_sets.filter((s) => s.id !== set.id);

    // If active set was deleted, switch active set to first available set
    if (this.db.competition.active_set_id === set.id) {
      const nextSet = this.db.question_sets[0];
      if (nextSet) {
        this.db.competition.active_set_id = nextSet.id;
        this.db.competition.active_set_name = nextSet.name;
        this.db.competition.active_set_code = nextSet.code;
        this.db.competition.duration_minutes = nextSet.duration_minutes;
      }
    }

    this.logEvent('SYSTEM_BOOT', `Xóa bộ đề "${set.name}" (${set.code}) và toàn bộ ${initialQCount - this.db.questions.length} câu hỏi liên quan.`);
    this.save();
    return true;
  }

  public deleteCategory(categoryName: string): { deletedSetsCount: number; deletedQuestionsCount: number } {
    const trimmedCat = categoryName.trim().toLowerCase();
    const setsToDelete = this.db.question_sets.filter(
      (s) => (s.category || 'Tổng hợp').trim().toLowerCase() === trimmedCat
    );
    const setIds = new Set(setsToDelete.map((s) => s.id));

    const initialQCount = this.db.questions.length;
    this.db.questions = this.db.questions.filter(
      (q) => !setIds.has(q.set_id || q.setId || '') && (q.category || '').trim().toLowerCase() !== trimmedCat
    );
    const deletedQuestionsCount = initialQCount - this.db.questions.length;

    this.db.question_sets = this.db.question_sets.filter((s) => !setIds.has(s.id));

    // If active set was deleted, switch active set to first available set
    if (setIds.has(this.db.competition.active_set_id)) {
      const nextSet = this.db.question_sets[0];
      if (nextSet) {
        this.db.competition.active_set_id = nextSet.id;
        this.db.competition.active_set_name = nextSet.name;
        this.db.competition.active_set_code = nextSet.code;
        this.db.competition.duration_minutes = nextSet.duration_minutes;
      }
    }

    this.logEvent('SYSTEM_BOOT', `Đã xóa toàn bộ chủ đề "${categoryName}" gồm ${setsToDelete.length} bộ đề và ${deletedQuestionsCount} câu hỏi.`);
    this.save();
    return { deletedSetsCount: setsToDelete.length, deletedQuestionsCount };
  }

  public duplicateQuestionSet(id: string): { set: QuestionSet; count: number } {
    const src = this.getQuestionSet(id);
    if (!src) {
      throw new Error(`Không tìm thấy bộ đề nguồn có ID ${id}`);
    }

    const sets = this.getQuestionSets();
    const copySuffix = `${Date.now().toString(36).toUpperCase().substring(2, 6)}`;
    const newCode = `${src.code}_COPY_${copySuffix}`;
    const newId = `SET-${newCode}`;
    const newName = `${src.name} (Bản sao)`;

    // Clone all questions belonging to source set
    const srcQuestions = this.db.questions.filter((q) => (q.set_id || q.setId) === src.id);
    const clonedQuestions: Question[] = srcQuestions.map((q, idx) => ({
      ...q,
      id: `Q_${newCode}_${String(idx + 1).padStart(2, '0')}_${Math.random().toString(36).substring(2, 6)}`,
      set_id: newId,
      setId: newId,
      question_number: idx + 1,
      created_at: new Date().toISOString(),
    }));

    const newSet: QuestionSet = {
      id: newId,
      code: newCode,
      name: newName,
      description: src.description ? `${src.description} (Sao chép từ ${src.name})` : undefined,
      category: src.category,
      duration_minutes: src.duration_minutes,
      total_questions: clonedQuestions.length,
      status: clonedQuestions.length > 0 ? 'READY' : 'DRAFT',
      is_default: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.db.question_sets.push(newSet);
    this.db.questions.push(...clonedQuestions);

    this.logEvent('SYSTEM_BOOT', `Sao chép bộ đề: "${src.name}" -> "${newName}" (${clonedQuestions.length} câu hỏi)`);
    this.save();

    return { set: newSet, count: clonedQuestions.length };
  }

  public setQuestionSetStatus(id: string, status: QuestionSetStatus): QuestionSet {
    return this.updateQuestionSet(id, { status });
  }

  // --- Questions Methods (Set-Aware) ---
  public getQuestions(setId?: string): Question[] {
    let list = this.db.questions;
    if (setId) {
      list = list.filter((q) => (q.set_id || q.setId) === setId);
    }
    return list.sort((a, b) => a.question_number - b.question_number);
  }

  public getQuestion(idOrNumber: string | number): Question | undefined {
    if (typeof idOrNumber === 'number') {
      return this.db.questions.find((q) => q.question_number === idOrNumber);
    }
    return this.db.questions.find((q) => q.id === idOrNumber || q.question_number.toString() === idOrNumber);
  }

  public getQuestionByIndex(index: number, setId?: string): Question | undefined {
    const sorted = this.getQuestions(setId);
    return sorted[index];
  }

  public addQuestion(question: Omit<Question, 'id' | 'created_at'>): Question {
    const targetSetId = question.set_id || question.setId || this.db.competition.active_set_id || 'SET-01';
    const setQuestions = this.getQuestions(targetSetId);
    const maxNum = setQuestions.reduce((max, q) => Math.max(max, q.question_number), 0);
    const newId = `Q_${targetSetId}_${String(maxNum + 1).padStart(2, '0')}_${Date.now().toString(36).substring(2, 6)}`;

    const newQuestion: Question = {
      ...question,
      id: newId,
      set_id: targetSetId,
      setId: targetSetId,
      question_number: question.question_number || maxNum + 1,
      points: question.points ?? 0.6,
      created_at: new Date().toISOString(),
    };
    this.db.questions.push(newQuestion);

    // Update set status to READY if it was DRAFT
    const targetSet = this.db.question_sets.find((s) => s.id === targetSetId);
    if (targetSet && targetSet.status === 'DRAFT') {
      targetSet.status = 'READY';
    }

    this.save();
    return newQuestion;
  }

  public updateQuestion(id: string, updates: Partial<Question>): Question {
    const index = this.db.questions.findIndex((q) => q.id === id);
    if (index === -1) {
      throw new Error(`Không tìm thấy câu hỏi với ID ${id}`);
    }
    this.db.questions[index] = {
      ...this.db.questions[index],
      ...updates,
      set_id: updates.set_id || updates.setId || this.db.questions[index].set_id,
      setId: updates.set_id || updates.setId || this.db.questions[index].set_id,
    };
    this.save();
    return this.db.questions[index];
  }

  public deleteQuestion(id: string): boolean {
    const qIndex = this.db.questions.findIndex((q) => q.id === id);
    if (qIndex === -1) return false;

    const targetSetId = this.db.questions[qIndex].set_id || this.db.questions[qIndex].setId;
    this.db.questions.splice(qIndex, 1);

    // Renumber remaining questions in that set
    if (targetSetId) {
      const setQuestions = this.getQuestions(targetSetId);
      setQuestions.forEach((q, idx) => {
        q.question_number = idx + 1;
      });
    }

    this.save();
    return true;
  }

  public moveQuestionToSet(questionId: string, targetSetId: string): Question {
    const question = this.db.questions.find((q) => q.id === questionId);
    if (!question) {
      throw new Error(`Không tìm thấy câu hỏi ${questionId}`);
    }

    const targetSet = this.getQuestionSet(targetSetId);
    if (!targetSet) {
      throw new Error(`Không tìm thấy bộ đề đích ${targetSetId}`);
    }

    const oldSetId = question.set_id || question.setId;
    const targetQuestions = this.getQuestions(targetSetId);
    const maxNum = targetQuestions.reduce((max, q) => Math.max(max, q.question_number), 0);

    question.set_id = targetSetId;
    question.setId = targetSetId;
    question.question_number = maxNum + 1;

    // Renumber old set
    if (oldSetId && oldSetId !== targetSetId) {
      const oldQuestions = this.getQuestions(oldSetId);
      oldQuestions.forEach((q, idx) => {
        q.question_number = idx + 1;
      });
    }

    if (targetSet.status === 'DRAFT') {
      targetSet.status = 'READY';
    }

    this.save();
    return question;
  }

  public importQuestionsToSet(
    targetSetId: string,
    newQuestions: Array<Omit<Question, 'id' | 'created_at'>>,
    mode: 'REPLACE' | 'APPEND' = 'REPLACE'
  ): { count: number; total: number; questions: Question[] } {
    let targetSet = this.getQuestionSet(targetSetId);
    if (!targetSet) {
      // Auto create target set if not found
      targetSet = this.createQuestionSet({
        name: `Bộ đề ${targetSetId}`,
        code: targetSetId.replace(/^SET-/, ''),
      });
    }

    if (mode === 'REPLACE') {
      // Delete existing questions in this set
      this.db.questions = this.db.questions.filter((q) => (q.set_id || q.setId) !== targetSet!.id);
    }

    const setQuestions = this.getQuestions(targetSet.id);
    const startNum = setQuestions.length;
    const added: Question[] = [];

    newQuestions.forEach((q, idx) => {
      const qNum = startNum + idx + 1;
      const newId = `Q_${targetSet!.code}_${String(qNum).padStart(2, '0')}_${Date.now().toString(36).substring(2, 6)}`;
      const questionObj: Question = {
        ...q,
        id: newId,
        set_id: targetSet!.id,
        setId: targetSet!.id,
        question_number: qNum,
        points: q.points ?? 0.6,
        created_at: new Date().toISOString(),
      };
      this.db.questions.push(questionObj);
      added.push(questionObj);
    });

    targetSet.total_questions = this.getQuestions(targetSet.id).length;
    targetSet.status = 'READY';
    targetSet.updated_at = new Date().toISOString();

    // If this set is currently active in competition, update competition total questions
    if (this.db.competition.active_set_id === targetSet.id) {
      this.db.competition.total_questions = targetSet.total_questions;
    }

    this.save();
    return {
      count: added.length,
      total: targetSet.total_questions,
      questions: this.getQuestions(targetSet.id),
    };
  }

  public importQuestions(
    newQuestions: Array<Omit<Question, 'id' | 'created_at'>>,
    mode: 'REPLACE' | 'APPEND' = 'REPLACE'
  ): { count: number; total: number; questions: Question[] } {
    const targetSetId = this.db.competition.active_set_id || 'SET-01';
    return this.importQuestionsToSet(targetSetId, newQuestions, mode);
  }

  // =========================================================================
  // --- COMPETITION SET CONFIGURATION & HISTORY ---
  // =========================================================================

  public selectRandomSet(): QuestionSet {
    const readySets = this.getQuestionSets().filter((s) => s.status === 'READY' || s.total_questions > 0);
    if (readySets.length === 0) {
      throw new Error('Không có bộ đề nào ở trạng thái Sẵn sàng.');
    }
    const randomIndex = Math.floor(Math.random() * readySets.length);
    const chosen = readySets[randomIndex];
    this.setupCompetitionSet({ setId: chosen.id });
    return chosen;
  }

  public setupCompetitionSet(options: {
    setId?: string;
    random?: boolean;
    mode?: 'ALL' | 'FIRST_N' | 'RANDOM_N';
    countLimit?: number;
    multiSetMode?: boolean;
    teamSetAssignments?: Record<string, string>;
    competitionName?: string;
  }): Competition {
    if (options.random) {
      return this.setupCompetitionSet({
        setId: this.selectRandomSet().id,
        mode: options.mode,
        countLimit: options.countLimit,
        competitionName: options.competitionName,
      });
    }

    const setId = options.setId || this.db.competition.active_set_id || 'SET-01';
    const targetSet = this.getQuestionSet(setId);
    if (!targetSet) {
      throw new Error(`Không tìm thấy bộ đề ${setId}`);
    }

    const setQuestions = this.getQuestions(targetSet.id);
    let totalQuestions = setQuestions.length;

    if (options.mode === 'FIRST_N' || options.mode === 'RANDOM_N') {
      if (options.countLimit && options.countLimit > 0) {
        totalQuestions = Math.min(options.countLimit, setQuestions.length);
      }
    }

    this.db.competition.active_set_id = targetSet.id;
    this.db.competition.active_set_name = targetSet.name;
    this.db.competition.active_set_code = targetSet.code;
    this.db.competition.duration_minutes = targetSet.duration_minutes || 30;
    this.db.competition.total_questions = totalQuestions;

    if (options.mode) {
      this.db.competition.question_selection_mode = options.mode;
    }
    if (options.countLimit) {
      this.db.competition.question_count_limit = options.countLimit;
    }
    if (options.multiSetMode !== undefined) {
      this.db.competition.multi_set_mode = options.multiSetMode;
    }
    if (options.teamSetAssignments) {
      this.db.competition.team_set_assignments = options.teamSetAssignments;
    }
    if (options.competitionName) {
      this.db.competition.name = options.competitionName;
    }

    this.logEvent(
      'SYSTEM_BOOT',
      `Thiết lập bộ đề thi: "${targetSet.name}" (${targetSet.code}) - ${totalQuestions} câu / ${targetSet.duration_minutes} phút [Chế độ: ${this.db.competition.question_selection_mode || 'ALL'}]`
    );

    this.save();
    return this.db.competition;
  }

  public getCompetitionHistory(): CompetitionHistoryItem[] {
    if (!Array.isArray(this.db.competition_history)) {
      this.db.competition_history = [];
    }
    return this.db.competition_history;
  }

  public recordCompetitionHistory(item?: Partial<CompetitionHistoryItem>): CompetitionHistoryItem {
    if (!Array.isArray(this.db.competition_history)) {
      this.db.competition_history = [];
    }

    const leaderboard = this.calculateExamLeaderboard();
    const winner = leaderboard.find((s) => s.rank === 1);
    const activeSet = this.getQuestionSet(this.db.competition.active_set_id || 'SET-01');

    const historyEntry: CompetitionHistoryItem = {
      id: `HIST-${Date.now()}`,
      competition_id: this.db.competition.id,
      competition_name: this.db.competition.name,
      set_id: activeSet?.id || 'SET-01',
      set_name: activeSet?.name || 'Tin học & Mạng Olympic CNTT',
      set_code: activeSet?.code || 'OLYMPIC50',
      total_questions: this.db.competition.total_questions || 50,
      duration_minutes: this.db.competition.duration_minutes || 30,
      completed_at_iso: new Date().toISOString(),
      completed_at_ms: Date.now(),
      teams_count: this.db.teams.length,
      leaderboard,
      winner_team: winner ? winner.display_name : undefined,
      winner_score: winner ? winner.total_score : undefined,
      ...item,
    };

    this.db.competition_history.unshift(historyEntry);
    this.save();
    return historyEntry;
  }

  // =========================================================================
  // --- INDIVIDUAL EXAM SESSIONS (30 PHÚT, 50 CÂU XÁO TRỘN ĐỘC LẬP) ---
  // =========================================================================

  public getExamSessions(): QuizSession[] {
    return this.db.quiz_sessions;
  }

  public getExamSession(sessionId: string): QuizSession | undefined {
    return this.db.quiz_sessions.find((s) => s.id === sessionId);
  }

  public getExamSessionByPlayer(playerId: string): QuizSession | undefined {
    // Return latest session for this player
    const list = this.db.quiz_sessions.filter((s) => s.playerId.toLowerCase() === playerId.toLowerCase());
    if (list.length === 0) return undefined;
    return list[list.length - 1];
  }

  public createExamSession(playerId: string): QuizSession {
    const team = this.getTeam(playerId);
    const existing = this.getExamSessionByPlayer(playerId);

    // If an in-progress or submitted session exists, return it! (DO NOT recreate or re-randomize)
    if (existing) {
      // Check if timed out in the background
      if (existing.status === 'IN_PROGRESS') {
        const elapsedMs = Date.now() - existing.startTimeMs;
        if (elapsedMs >= existing.durationLimitMs) {
          return this.submitExamSession(existing.id, true);
        }
      }
      return existing;
    }

    // Determine target question set for this candidate/team
    const targetSetId =
      (this.db.competition.multi_set_mode && this.db.competition.team_set_assignments?.[playerId]) ||
      this.db.competition.active_set_id ||
      'SET-01';

    const targetSet = this.getQuestionSet(targetSetId);
    let candidateQuestions = this.getQuestions(targetSetId);
    if (candidateQuestions.length === 0) {
      candidateQuestions = this.getQuestions();
    }

    // Question Selection Mode handling
    const selectionMode = this.db.competition.question_selection_mode || 'ALL';
    const limit = this.db.competition.question_count_limit;

    // 1. Generate unique random seed for this candidate
    const sessionSeed = `seed_${playerId}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const randomFn = createMulberry32(stringToSeed(sessionSeed));

    if (selectionMode === 'FIRST_N' && limit && limit > 0 && limit < candidateQuestions.length) {
      candidateQuestions = candidateQuestions.slice(0, limit);
    } else if (selectionMode === 'RANDOM_N' && limit && limit > 0 && limit < candidateQuestions.length) {
      const sampled = seededShuffle(candidateQuestions, randomFn);
      candidateQuestions = sampled.slice(0, limit);
    }

    const durationMinutes = targetSet?.duration_minutes || this.db.competition.duration_minutes || 30;
    const durationLimitMs = durationMinutes * 60 * 1000;

    // 2. Shuffle questions order for this candidate
    const shuffledQuestions = seededShuffle(candidateQuestions, randomFn);

    // 3. For each question, shuffle options order and assign labels A, B, C, D
    const displayLabels: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];
    const sessionQuestionsOrder: SessionQuestionItem[] = shuffledQuestions.map((q, qIdx) => {
      const rawOptions = [
        { optionId: 'opt_a', content: q.option_a },
        { optionId: 'opt_b', content: q.option_b },
        { optionId: 'opt_c', content: q.option_c },
        { optionId: 'opt_d', content: q.option_d },
      ];

      // Shuffle the 4 options using the session PRNG
      const shuffledOptions = seededShuffle(rawOptions, randomFn);

      const options: SessionOptionItem[] = shuffledOptions.map((opt, optIdx) => ({
        optionId: opt.optionId,
        displayLabel: displayLabels[optIdx],
        content: opt.content,
      }));

      return {
        questionId: q.id,
        displayNumber: qIdx + 1,
        originalNumber: q.question_number,
        content: q.content,
        options,
        image_url: q.image_url,
        category: q.category,
      };
    });

    const newSession: QuizSession = {
      id: `QS-${playerId.toUpperCase()}-${Date.now()}`,
      playerId: team ? team.team_id : playerId,
      playerName: team ? team.team_name : playerId,
      displayName: team ? team.display_name : playerId,
      avatarColor: team?.avatar_color || '#3B82F6',
      startTimeMs: Date.now(),
      durationLimitMs,
      submitTimeMs: null,
      durationSec: null,
      status: 'IN_PROGRESS',
      answers: {},
      correctAnswersCount: 0,
      score: 0,
      sessionSeed,
      questionsOrder: sessionQuestionsOrder,
      createdAt: new Date().toISOString(),
    };

    this.db.quiz_sessions.push(newSession);

    // Lock the set as IN_USE
    if (targetSet) {
      targetSet.status = 'IN_USE';
    }

    this.logEvent(
      'EXAM_STARTED',
      `Đội ${newSession.displayName} (${newSession.playerId}) đã bắt đầu làm bài [Bộ đề: ${targetSet?.name || targetSetId} - ${sessionQuestionsOrder.length} câu / ${durationMinutes} phút].`,
      newSession.playerId,
      undefined,
      { sessionId: newSession.id, seed: sessionSeed, setId: targetSetId }
    );

    this.save();
    return newSession;
  }

  public saveExamAnswer(
    sessionId: string,
    questionId: string,
    selectedOptionId: string
  ): { success: boolean; session?: QuizSession; error?: string } {
    const session = this.getExamSession(sessionId);
    if (!session) {
      return { success: false, error: 'Không tìm thấy phiên thi' };
    }

    // Check if session is still active
    if (session.status !== 'IN_PROGRESS') {
      return { success: false, error: 'Bài thi đã kết thúc, không thể thay đổi đáp án.' };
    }

    // Check server-side time limit
    const elapsedMs = Date.now() - session.startTimeMs;
    if (elapsedMs >= session.durationLimitMs) {
      // Auto timeout
      const finalized = this.submitExamSession(sessionId, true);
      return { success: false, session: finalized, error: 'Đã hết thời gian làm bài (30 phút).' };
    }

    // Validate question exists in session
    const qItem = session.questionsOrder.find((q) => q.questionId === questionId);
    if (!qItem) {
      return { success: false, error: 'Câu hỏi không tồn tại trong đề thi này.' };
    }

    // Save or update answer
    session.answers[questionId] = {
      questionId,
      selectedOptionId,
      answeredAtMs: Date.now(),
      displayNumber: qItem.displayNumber,
    };

    this.save();
    return { success: true, session };
  }

  public submitExamSession(sessionId: string, isTimeout: boolean = false): QuizSession {
    const session = this.getExamSession(sessionId);
    if (!session) {
      throw new Error('Không tìm thấy phiên thi.');
    }

    if (session.status === 'SUBMITTED' || session.status === 'TIMEOUT') {
      return session; // Already graded and submitted
    }

    const now = Date.now();
    session.submitTimeMs = isTimeout ? session.startTimeMs + session.durationLimitMs : now;
    const elapsedMs = Math.min(session.durationLimitMs, Math.max(0, session.submitTimeMs - session.startTimeMs));
    session.durationSec = Number((elapsedMs / 1000).toFixed(1));
    session.status = isTimeout ? 'TIMEOUT' : 'SUBMITTED';

    // Grade all 50 questions
    let correctCount = 0;
    const allQuestionsMap = new Map(this.getQuestions().map((q) => [q.id, q]));

    session.questionsOrder.forEach((qItem) => {
      const originalQ = allQuestionsMap.get(qItem.questionId);
      if (!originalQ) return;

      const correctOptionId = `opt_${originalQ.correct_answer.toLowerCase()}`;
      const candidateAns = session.answers[qItem.questionId];

      if (candidateAns && candidateAns.selectedOptionId === correctOptionId) {
        correctCount += 1;
      }
    });

    const pointsPerQ = this.db.settings.points_per_question || 0.6;
    session.correctAnswersCount = correctCount;
    session.score = Number((correctCount * pointsPerQ).toFixed(1));

    this.logEvent(
      isTimeout ? 'EXAM_TIMEOUT' : 'EXAM_SUBMITTED',
      `Đội ${session.displayName} đã ${isTimeout ? 'hết 30 phút và tự động nộp bài' : 'nộp bài'}: Đúng ${correctCount}/${session.questionsOrder.length} câu (${session.score}/30.0 điểm) trong ${session.durationSec}s.`,
      session.playerId,
      undefined,
      {
        sessionId: session.id,
        correctCount,
        score: session.score,
        durationSec: session.durationSec,
      }
    );

    this.save();
    return session;
  }

  public resetExamSession(playerId: string): boolean {
    const prevLen = this.db.quiz_sessions.length;
    this.db.quiz_sessions = this.db.quiz_sessions.filter(
      (s) => s.playerId.toLowerCase() !== playerId.toLowerCase()
    );
    if (this.db.quiz_sessions.length !== prevLen) {
      this.logEvent(
        'EXAM_RESET',
        `Admin đã đặt lại (reset) phiên thi của đội ${playerId}. Đội có thể bắt đầu lại phiên thi mới.`,
        playerId
      );
      this.save();
      return true;
    }
    return false;
  }

  public resetAllExamSessions(): void {
    this.db.quiz_sessions = [];
    this.logEvent('EXAM_RESET', 'Admin đã đặt lại toàn bộ các phiên thi của tất cả các đội.');
    this.save();
  }

  public calculateExamLeaderboard(): TeamScoreStats[] {
    const teams = this.getTeams();
    const sessions = this.getExamSessions();
    const totalQ = this.db.settings.total_questions || 50;

    const allStats: TeamScoreStats[] = teams.map((t) => {
      const session = sessions.find((s) => s.playerId.toLowerCase() === t.team_id.toLowerCase());

      if (!session) {
        return {
          team_id: t.team_id,
          team_number: t.team_number,
          team_name: t.team_name,
          display_name: t.display_name,
          total_score: 0,
          correct_count: 0,
          wrong_count: 0,
          unanswered_count: totalQ,
          answered_count: 0,
          total_questions: totalQ,
          average_response_time_sec: 0,
          total_response_time_sec: 0,
          status: 'NOT_STARTED',
          submit_time_ms: null,
          start_time_ms: null,
          rank: 0,
          avatar_color: t.avatar_color,
        };
      }

      const answeredCount = Object.keys(session.answers).length;
      const isCompleted = session.status === 'SUBMITTED' || session.status === 'TIMEOUT';
      const durationSec = session.durationSec || Math.max(0, (Date.now() - session.startTimeMs) / 1000);

      return {
        team_id: t.team_id,
        team_number: t.team_number,
        team_name: t.team_name,
        display_name: t.display_name,
        total_score: isCompleted ? session.score : 0,
        correct_count: isCompleted ? session.correctAnswersCount : 0,
        wrong_count: isCompleted ? totalQ - session.correctAnswersCount : 0,
        unanswered_count: Math.max(0, totalQ - answeredCount),
        answered_count: answeredCount,
        total_questions: totalQ,
        average_response_time_sec: answeredCount > 0 ? Number((durationSec / answeredCount).toFixed(2)) : 0,
        total_response_time_sec: Number(durationSec.toFixed(1)),
        status: session.status,
        submit_time_ms: session.submitTimeMs,
        start_time_ms: session.startTimeMs,
        rank: 0,
        avatar_color: t.avatar_color,
      };
    });

    // Separate into Completed (Official Standing), In-Progress, and Not-Started
    const completedList = allStats.filter((s) => s.status === 'SUBMITTED' || s.status === 'TIMEOUT');
    const inProgressList = allStats.filter((s) => s.status === 'IN_PROGRESS');
    const notStartedList = allStats.filter((s) => s.status === 'NOT_STARTED');

    // =========================================================================
    // OFFICIAL RANKING CRITERIA (STRICT SERVER-AUTHORITATIVE SORTING):
    // 1. correctAnswers DESC (Số câu đúng nhiều hơn xếp trên)
    // 2. duration ASC (Thời gian làm bài tính bằng giây/ms, ít hơn xếp trên)
    // 3. submitTime ASC (Thời điểm nộp bài sớm hơn xếp trên)
    // 4. Stable tie-breaker: team_number ASC (đảm bảo thứ tự hoàn toàn ổn định)
    // =========================================================================
    completedList.sort((a, b) => {
      // ƯU TIÊN 1: Số câu đúng (correct_count DESC)
      if (b.correct_count !== a.correct_count) {
        return b.correct_count - a.correct_count;
      }
      // ƯU TIÊN 2: Thời gian làm bài (duration in seconds ASC)
      if (a.total_response_time_sec !== b.total_response_time_sec) {
        return a.total_response_time_sec - b.total_response_time_sec;
      }
      // ƯU TIÊN 3: Thời điểm nộp bài (submit_time_ms ASC)
      if (a.submit_time_ms && b.submit_time_ms && a.submit_time_ms !== b.submit_time_ms) {
        return a.submit_time_ms - b.submit_time_ms;
      }
      // Stable Tie Breaker
      return a.team_number - b.team_number;
    });

    // Assign Official Ranks: 1, 2, 3, 4, 5...
    completedList.forEach((stat, idx) => {
      stat.rank = idx + 1;
    });

    // In-Progress Sorting: Sort by answered count DESC, then team number ASC
    inProgressList.sort((a, b) => {
      if (b.answered_count !== a.answered_count) {
        return b.answered_count - a.answered_count;
      }
      return a.team_number - b.team_number;
    });
    inProgressList.forEach((stat) => {
      stat.rank = 0; // Not ranked in official standings yet
    });

    // Not Started Sorting: By team number ASC
    notStartedList.sort((a, b) => a.team_number - b.team_number);
    notStartedList.forEach((stat) => {
      stat.rank = 0;
    });

    return [...completedList, ...inProgressList, ...notStartedList];
  }

  public checkAndAutoSubmitExpiredSessions(): boolean {
    const sessions = this.getExamSessions();
    const now = Date.now();
    let hasChanges = false;

    for (const session of sessions) {
      if (session.status === 'IN_PROGRESS') {
        const elapsedMs = now - session.startTimeMs;
        if (elapsedMs >= session.durationLimitMs) {
          try {
            this.submitExamSession(session.id, true);
            hasChanges = true;
          } catch (e) {
            console.error(`Auto-submit failed for session ${session.id}:`, e);
          }
        }
      }
    }

    return hasChanges;
  }

  public calculateLeaderboard(): TeamScoreStats[] {
    return this.calculateExamLeaderboard();
  }

  // --- Sanitizer for Client ---
  public sanitizeSessionForClient(session: QuizSession, serverTimeMs: number = Date.now()): SanitizedQuizSession {
    const elapsedMs = Math.max(0, serverTimeMs - session.startTimeMs);
    const remainingTimeMs = Math.max(0, session.durationLimitMs - elapsedMs);
    const remainingTimeSec = Math.floor(remainingTimeMs / 1000);

    const clientAnswers: Record<string, { questionId: string; selectedOptionId: string; answeredAtMs: number }> = {};
    Object.values(session.answers).forEach((ans) => {
      clientAnswers[ans.questionId] = {
        questionId: ans.questionId,
        selectedOptionId: ans.selectedOptionId,
        answeredAtMs: ans.answeredAtMs,
      };
    });

    const isCompleted = session.status === 'SUBMITTED' || session.status === 'TIMEOUT';

    return {
      id: session.id,
      playerId: session.playerId,
      playerName: session.playerName,
      displayName: session.displayName,
      avatarColor: session.avatarColor,
      startTimeMs: session.startTimeMs,
      durationLimitMs: session.durationLimitMs,
      serverTimeMs,
      remainingTimeSec: isCompleted ? 0 : remainingTimeSec,
      submitTimeMs: session.submitTimeMs,
      durationSec: session.durationSec,
      status: session.status,
      answers: clientAnswers,
      questions: session.questionsOrder,
      totalQuestions: session.questionsOrder.length,
      correctAnswersCount: isCompleted ? session.correctAnswersCount : undefined,
      score: isCompleted ? session.score : undefined,
    };
  }

  // --- Question Sessions (Legacy / Olympic Round Support) ---
  public createSession(sessionData: QuestionSession): QuestionSession {
    this.db.question_sessions.push(sessionData);
    this.db.competition.current_session_id = sessionData.id;
    this.save();
    return sessionData;
  }

  public getSession(sessionId: string): QuestionSession | undefined {
    return this.db.question_sessions.find((s) => s.id === sessionId);
  }

  public getSessions(): QuestionSession[] {
    return this.db.question_sessions;
  }

  public updateSession(sessionId: string, updates: Partial<QuestionSession>): QuestionSession | undefined {
    const session = this.getSession(sessionId);
    if (session) {
      Object.assign(session, updates);
      this.save();
    }
    return session;
  }

  // --- Answers ---
  public recordAnswer(answer: AnswerSubmission): AnswerSubmission {
    const existing = this.db.answers.find(
      (a) =>
        a.question_session_id === answer.question_session_id &&
        a.team_id.toLowerCase() === answer.team_id.toLowerCase()
    );
    if (existing) {
      throw new Error(`Đội ${answer.team_id} đã gửi câu trả lời cho câu hỏi này trước đó rồi.`);
    }
    this.db.answers.push(answer);
    this.save();
    return answer;
  }

  public getAnswersForSession(sessionId: string): AnswerSubmission[] {
    return this.db.answers.filter((a) => a.question_session_id === sessionId);
  }

  public getAllAnswers(): AnswerSubmission[] {
    return this.db.answers;
  }

  // --- Event Logs ---
  public logEvent(
    eventType: EventLog['event_type'],
    description: string,
    teamId?: string,
    questionId?: string,
    metadata?: Record<string, unknown>
  ): EventLog {
    const logEntry: EventLog = {
      id: `EVT-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp_iso: new Date().toISOString(),
      timestamp_ms: Date.now(),
      event_type: eventType,
      team_id: teamId,
      question_id: questionId,
      description,
      metadata,
    };
    this.db.event_logs.unshift(logEntry);
    if (this.db.event_logs.length > 1000) {
      this.db.event_logs = this.db.event_logs.slice(0, 1000);
    }
    this.save();
    return logEntry;
  }

  public getEventLogs(filters?: {
    team_id?: string;
    question_id?: string;
    event_type?: string;
    limit?: number;
  }): EventLog[] {
    let logs = this.db.event_logs;
    if (filters) {
      if (filters.team_id) {
        logs = logs.filter((l) => l.team_id?.toLowerCase() === filters.team_id?.toLowerCase());
      }
      if (filters.question_id) {
        logs = logs.filter((l) => l.question_id === filters.question_id);
      }
      if (filters.event_type && filters.event_type !== 'ALL') {
        logs = logs.filter((l) => l.event_type === filters.event_type);
      }
      if (filters.limit) {
        logs = logs.slice(0, filters.limit);
      }
    }
    return logs;
  }

  // --- Completed Questions Tracking ---
  public getCompletedQuestionIds(): string[] {
    const ids = new Set<string>();
    this.db.question_sessions.forEach((s) => {
      if (
        s.status === 'RESULT' ||
        s.status === 'TIME_UP' ||
        s.status === 'ANSWER_LOCKED' ||
        s.status === 'FINISHED'
      ) {
        ids.add(s.question_id);
      }
    });
    return Array.from(ids);
  }

  public getCompletedQuestionNumbers(): number[] {
    const nums = new Set<number>();
    this.db.question_sessions.forEach((s) => {
      if (
        s.status === 'RESULT' ||
        s.status === 'TIME_UP' ||
        s.status === 'ANSWER_LOCKED' ||
        s.status === 'FINISHED'
      ) {
        nums.add(s.question_number);
      }
    });
    return Array.from(nums);
  }

  public resetToDemo(): void {
    // Record history before resetting if there were completed sessions
    const completedSessions = this.db.quiz_sessions.filter((s) => s.status === 'SUBMITTED' || s.status === 'TIMEOUT');
    if (completedSessions.length > 0) {
      this.recordCompetitionHistory();
    }

    const defaultSet = this.getQuestionSet('SET-01') || this.db.question_sets[0];

    this.db.competition = {
      id: 'COMP-2026-LAN',
      name: 'HỘI THI OLYMPIC CNTT NĂM 2026',
      description: 'Hội thi Olympic Công nghệ Thông tin năm 2026 - Thi trắc nghiệm trực tuyến 50 câu / 30 phút mạng LAN',
      organizer: 'BAN TỔ CHỨC HỘI THI',
      event_date: new Date().toISOString().split('T')[0],
      logo_url: '',
      is_active: true,
      current_question_index: 0,
      state: 'IDLE',
      active_set_id: defaultSet ? defaultSet.id : 'SET-01',
      active_set_name: defaultSet ? defaultSet.name : 'Tin học & Mạng Olympic CNTT (Chuẩn 50 câu)',
      active_set_code: defaultSet ? defaultSet.code : 'OLYMPIC50',
      question_selection_mode: 'ALL',
      total_questions: defaultSet ? defaultSet.total_questions : 50,
      duration_minutes: defaultSet ? defaultSet.duration_minutes : 30,
      points_per_question: 0.6,
    };

    // Unlock all sets from IN_USE to READY if they have questions
    this.db.question_sets.forEach((set) => {
      if (set.total_questions > 0) {
        set.status = 'READY';
      }
    });

    this.db.question_sessions = [];
    this.db.quiz_sessions = [];
    this.db.answers = [];
    this.db.event_logs = [
      {
        id: 'LOG-RESET-' + Date.now(),
        timestamp_iso: new Date().toISOString(),
        timestamp_ms: Date.now(),
        event_type: 'SYSTEM_BOOT',
        description: 'Hệ thống thi trắc nghiệm đã được đặt lại ban đầu. Các bộ đề thi được giữ nguyên sẵn sàng.',
      },
    ];
    this.save();
  }

  // --- Settings ---
  public getSettings() {
    return this.db.settings;
  }

  public updateSettings(updates: Partial<DatabaseSchema['settings']>) {
    this.db.settings = { ...this.db.settings, ...updates };
    this.save();
    return this.db.settings;
  }

  // =========================================================================
  // --- ANTI-CHEAT & PROCTORING ENGINE METHODS ---
  // =========================================================================

  public getAntiCheatSettings(): AntiCheatSettings {
    if (!this.db.anti_cheat_settings) {
      this.db.anti_cheat_settings = {
        strict_mode_enabled: true,
        prevent_copy_paste: true,
        require_fullscreen: false,
        max_allowed_violations: 5,
        max_risk_score: 80,
        auto_lock_on_threshold: false,
        sound_alert_enabled: true,
      };
    }
    return this.db.anti_cheat_settings;
  }

  public updateAntiCheatSettings(updates: Partial<AntiCheatSettings>): AntiCheatSettings {
    const current = this.getAntiCheatSettings();
    this.db.anti_cheat_settings = { ...current, ...updates };
    this.save();
    return this.db.anti_cheat_settings;
  }

  public calculateRiskLevel(score: number): AntiCheatRiskLevel {
    if (score >= 80) return 'CRITICAL';
    if (score >= 50) return 'WARNING';
    if (score >= 20) return 'SUSPICIOUS';
    return 'NORMAL';
  }

  public calculateTeamAntiCheatStats(teamId: string): TeamAntiCheatStats {
    const team = this.getTeam(teamId);
    const teamName = team ? team.team_name : teamId;
    const displayName = team ? team.display_name : teamId;
    const avatarColor = team?.avatar_color || '#3B82F6';
    const isLocked = team?.status === 'LOCKED';

    if (!Array.isArray(this.db.anti_cheat_logs)) {
      this.db.anti_cheat_logs = [];
    }

    const teamLogs = this.db.anti_cheat_logs.filter((l) => l.team_id.toLowerCase() === teamId.toLowerCase());

    let totalScore = 0;
    let focusLostCount = 0;
    let fullscreenExitCount = 0;
    let possibleAiCount = 0;
    let confirmedAiCount = 0;
    let abnormalRequestCount = 0;
    let copyPasteCount = 0;
    let devtoolsCount = 0;
    let totalAwaySec = 0;
    let lastViolationType: AntiCheatEventType | undefined;
    let lastViolationTimeMs: number | undefined;
    let lastViolationDesc: string | undefined;
    let totalWarnings = 0;
    let totalAcknowledged = 0;

    teamLogs.forEach((log) => {
      totalScore += log.risk_score_delta || 0;
      if (log.duration_away_sec && log.duration_away_sec > 0) {
        totalAwaySec += log.duration_away_sec;
      }

      if (log.warning_id) {
        totalWarnings++;
      }
      if (log.acknowledged) {
        totalAcknowledged++;
      }

      switch (log.event_type) {
        case 'WINDOW_BLUR':
        case 'EXAM_WINDOW_LOST_FOCUS':
        case 'TAB_SWITCH':
        case 'TAB_HIDDEN':
        case 'PROLONGED_ABSENCE':
          focusLostCount++;
          break;
        case 'EXIT_FULLSCREEN':
        case 'FULLSCREEN_EXIT':
          fullscreenExitCount++;
          break;
        case 'POSSIBLE_AI_USAGE':
        case 'SUSPICIOUS_AI_WORKFLOW':
          possibleAiCount++;
          break;
        case 'CONFIRMED_AI_SITE':
          confirmedAiCount++;
          break;
        case 'ABNORMAL_REQUEST':
        case 'DATA_TAMPER_ATTEMPT':
          abnormalRequestCount++;
          break;
        case 'COPY_ATTEMPT':
        case 'PASTE_ATTEMPT':
          copyPasteCount++;
          break;
        case 'DEVTOOLS_SHORTCUT':
          devtoolsCount++;
          break;
        default:
          break;
      }

      if (
        log.event_type !== 'WINDOW_FOCUS' &&
        log.event_type !== 'CONNECTION_LOST' &&
        log.event_type !== 'ANTI_CHEAT_WARNING_ACKNOWLEDGED'
      ) {
        if (!lastViolationTimeMs || log.timestamp_ms > lastViolationTimeMs) {
          lastViolationTimeMs = log.timestamp_ms;
          lastViolationType = log.event_type;
          lastViolationDesc = log.description;
        }
      }
    });

    const totalViolations = teamLogs.filter(
      (l) =>
        l.event_type !== 'WINDOW_FOCUS' &&
        l.event_type !== 'CONNECTION_LOST' &&
        l.event_type !== 'ANTI_CHEAT_WARNING_ACKNOWLEDGED'
    ).length;

    const riskLevel = this.calculateRiskLevel(totalScore);

    return {
      team_id: teamId,
      team_name: teamName,
      display_name: displayName,
      avatar_color: avatarColor,
      total_violations: totalViolations,
      total_warnings: totalWarnings,
      total_acknowledged: totalAcknowledged,
      risk_score: totalScore,
      risk_level: riskLevel,
      focus_lost_count: focusLostCount,
      fullscreen_exit_count: fullscreenExitCount,
      possible_ai_count: possibleAiCount,
      confirmed_ai_count: confirmedAiCount,
      abnormal_request_count: abnormalRequestCount,
      copy_paste_count: copyPasteCount,
      devtools_count: devtoolsCount,
      total_away_seconds: Number(totalAwaySec.toFixed(1)),
      last_violation_type: lastViolationType,
      last_violation_time_ms: lastViolationTimeMs,
      last_violation_desc: lastViolationDesc,
      is_locked: isLocked,
    };
  }

  public logAntiCheatEvent(params: {
    team_id: string;
    session_id?: string;
    event_type: AntiCheatEventType;
    duration_away_sec?: number;
    question_id?: string;
    display_question_number?: number;
    description?: string;
    metadata?: Record<string, unknown>;
  }): { log: AntiCheatLog; stats: TeamAntiCheatStats; autoLocked: boolean; requiresModal: boolean } {
    if (!Array.isArray(this.db.anti_cheat_logs)) {
      this.db.anti_cheat_logs = [];
    }

    const team = this.getTeam(params.team_id);
    const teamName = team ? team.team_name : params.team_id;
    const displayName = team ? team.display_name : params.team_id;

    // Current team risk score before this event
    const currentStats = this.calculateTeamAntiCheatStats(params.team_id);
    const scoreBefore = currentStats.risk_score;

    // Calculate score delta based on exact requirements in Section VII
    let scoreDelta = 0;
    let defaultDesc = '';
    let requiresModal = false;

    switch (params.event_type) {
      case 'WINDOW_BLUR':
      case 'EXAM_WINDOW_LOST_FOCUS':
        scoreDelta = 10;
        defaultDesc = `Đội ${displayName} vừa rời khỏi màn hình làm bài thi (chuyển cửa sổ/ứng dụng).`;
        requiresModal = true;
        break;
      case 'TAB_SWITCH':
      case 'TAB_HIDDEN':
        scoreDelta = 10;
        defaultDesc = `Đội ${displayName} đã chuyển tab trình duyệt sang trang web khác.`;
        requiresModal = true;
        break;
      case 'EXIT_FULLSCREEN':
      case 'FULLSCREEN_EXIT':
        scoreDelta = 10;
        defaultDesc = `Đội ${displayName} đã thoát khỏi chế độ toàn màn hình (Fullscreen).`;
        requiresModal = true;
        break;
      case 'PROLONGED_ABSENCE':
        scoreDelta = 15;
        defaultDesc = `Đội ${displayName} rời khỏi màn hình thi quá lâu (${params.duration_away_sec ? params.duration_away_sec.toFixed(1) + 's' : '>15s'}).`;
        requiresModal = true;
        break;
      case 'POSSIBLE_AI_USAGE':
        scoreDelta = 30;
        defaultDesc = `Nghi vấn dấu hiệu hoạt động AI/tra cứu bên ngoài từ đội ${displayName}.`;
        requiresModal = true;
        break;
      case 'SUSPICIOUS_AI_WORKFLOW':
        scoreDelta = 30;
        defaultDesc = `Phát hiện dấu hiệu AI Workflow (Sao chép câu hỏi -> Rời màn hình -> Chọn đáp án siêu tốc).`;
        requiresModal = true;
        break;
      case 'CONFIRMED_AI_SITE':
        scoreDelta = 100;
        defaultDesc = `Xác nhận truy cập trang web AI hỗ trợ (ChatGPT / Gemini / Copilot) từ đội ${displayName}.`;
        requiresModal = true;
        break;
      case 'ABNORMAL_REQUEST':
        scoreDelta = 25;
        defaultDesc = `Phát hiện request bất thường hoặc ngoài trình tự từ đội ${displayName}.`;
        requiresModal = false;
        break;
      case 'DATA_TAMPER_ATTEMPT':
        scoreDelta = 50;
        defaultDesc = `Phát hiện hành vi cố ý can thiệp dữ liệu điểm/timer từ đội ${displayName}.`;
        requiresModal = true;
        break;
      case 'COPY_ATTEMPT':
        scoreDelta = 15;
        defaultDesc = `Đội ${displayName} cố tình sao chép nội dung câu hỏi ${params.display_question_number ? 'số ' + params.display_question_number : ''}.`;
        requiresModal = true;
        break;
      case 'PASTE_ATTEMPT':
        scoreDelta = 20;
        defaultDesc = `Đội ${displayName} cố tình dán (Paste) nội dung từ ngoài vào khu vực làm bài.`;
        requiresModal = true;
        break;
      case 'DEVTOOLS_SHORTCUT':
        scoreDelta = 30;
        defaultDesc = `Đội ${displayName} nhấn phím tắt mở DevTools/kiểm tra mã nguồn.`;
        requiresModal = true;
        break;
      case 'RIGHT_CLICK_ATTEMPT':
        scoreDelta = 5;
        defaultDesc = `Đội ${displayName} nhấp chuột phải trên khu vực làm bài.`;
        requiresModal = false;
        break;
      case 'CONNECTION_LOST':
        scoreDelta = 0; // Section XXI: Mất mạng KHÔNG được coi là gian lận
        defaultDesc = `Mất kết nối mạng hoặc ngắt kết nối WebSocket tạm thời với đội ${displayName}.`;
        requiresModal = false;
        break;
      case 'WINDOW_FOCUS':
        scoreDelta = 0;
        defaultDesc = `Đội ${displayName} quay lại màn hình thi sau ${params.duration_away_sec ? params.duration_away_sec.toFixed(1) + 's' : 'ít giây'}.`;
        requiresModal = false;
        break;
      case 'ANTI_CHEAT_WARNING_ACKNOWLEDGED':
        scoreDelta = 0;
        defaultDesc = `Đội ${displayName} đã nhấn "ĐÃ HIỂU" xác nhận cảnh báo giám sát.`;
        requiresModal = false;
        break;
      default:
        scoreDelta = 5;
        defaultDesc = `Ghi nhận sự kiện giám sát từ đội ${displayName}.`;
        break;
    }

    const scoreAfter = scoreBefore + scoreDelta;
    const warningId = requiresModal ? `WARN-${Date.now()}-${Math.random().toString(36).substring(2, 6)}` : undefined;

    const logEntry: AntiCheatLog = {
      id: `AC-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      team_id: params.team_id,
      session_id: params.session_id,
      team_name: teamName,
      display_name: displayName,
      event_type: params.event_type,
      risk_score_delta: scoreDelta,
      risk_score_before: scoreBefore,
      risk_score_after: scoreAfter,
      risk_level: this.calculateRiskLevel(scoreAfter),
      duration_away_sec: params.duration_away_sec,
      question_id: params.question_id,
      display_question_number: params.display_question_number,
      description: params.description || defaultDesc,
      metadata: params.metadata,
      timestamp_ms: Date.now(),
      timestamp_iso: new Date().toISOString(),
      warning_id: warningId,
      acknowledged: !requiresModal, // Auto-acknowledged if no modal required
    };

    this.db.anti_cheat_logs.unshift(logEntry);
    if (this.db.anti_cheat_logs.length > 3000) {
      this.db.anti_cheat_logs = this.db.anti_cheat_logs.slice(0, 3000);
    }

    // Write to central event log for audit log
    if (params.event_type !== 'WINDOW_FOCUS') {
      this.logEvent(
        'ANTI_CHEAT_VIOLATION',
        `[ANTI-CHEAT] ${logEntry.description} (Risk: +${scoreDelta} -> ${scoreAfter})`,
        params.team_id,
        params.question_id,
        {
          antiCheatId: logEntry.id,
          eventType: params.event_type,
          riskDelta: scoreDelta,
          scoreBefore,
          scoreAfter,
          warningId,
        }
      );
    }

    const stats = this.calculateTeamAntiCheatStats(params.team_id);
    let autoLocked = false;

    // Check auto lock condition if configured
    const settings = this.getAntiCheatSettings();
    if (settings.auto_lock_on_threshold && !stats.is_locked) {
      if (stats.total_violations >= settings.max_allowed_violations || stats.risk_score >= settings.max_risk_score) {
        this.updateTeam(params.team_id, { status: 'LOCKED' });
        stats.is_locked = true;
        stats.lock_reason = `Hệ thống tự động khóa do vượt ngưỡng vi phạm (${stats.total_violations} lần, Risk Score: ${stats.risk_score})`;
        autoLocked = true;
        this.logEvent(
          'ANTI_CHEAT_LOCKED',
          `[ANTI-CHEAT TỰ ĐỘNG KHÓA] Đội ${displayName} đã bị khóa phiên thi do vượt ngưỡng giám sát an toàn.`,
          params.team_id
        );
      }
    }

    this.save();
    return { log: logEntry, stats, autoLocked, requiresModal };
  }

  public acknowledgeWarning(params: {
    team_id: string;
    warning_id?: string;
    session_id?: string;
    question_id?: string;
  }): { success: boolean; log?: AntiCheatLog; stats: TeamAntiCheatStats } {
    if (!Array.isArray(this.db.anti_cheat_logs)) {
      this.db.anti_cheat_logs = [];
    }

    const now = Date.now();
    let targetLog: AntiCheatLog | undefined;

    if (params.warning_id) {
      targetLog = this.db.anti_cheat_logs.find((l) => l.warning_id === params.warning_id);
    }

    if (!targetLog) {
      // Find the latest unacknowledged warning for this team
      targetLog = this.db.anti_cheat_logs.find(
        (l) => l.team_id.toLowerCase() === params.team_id.toLowerCase() && !l.acknowledged
      );
    }

    if (targetLog) {
      targetLog.acknowledged = true;
      targetLog.acknowledged_at_ms = now;
    }

    const team = this.getTeam(params.team_id);
    const displayName = team ? team.display_name : params.team_id;

    // Record ACK log
    this.logEvent(
      'ANTI_CHEAT_WARNING_ACK',
      `[ANTI-CHEAT ACK] Đội ${displayName} đã xác nhận cảnh báo ("ĐÃ HIỂU").`,
      params.team_id,
      params.question_id,
      {
        warning_id: params.warning_id,
        session_id: params.session_id,
      }
    );

    this.save();
    const stats = this.calculateTeamAntiCheatStats(params.team_id);
    return { success: true, log: targetLog, stats };
  }

  public getAntiCheatSummary(): {
    teamsStats: TeamAntiCheatStats[];
    totalIncidents: number;
    highRiskCount: number;
    focusLostCount: number;
    fullscreenExitCount: number;
    possibleAiCount: number;
    confirmedAiCount: number;
    copyPasteCount: number;
    settings: AntiCheatSettings;
  } {
    const teams = this.getTeams();
    const teamsStats = teams.map((t) => this.calculateTeamAntiCheatStats(t.team_id));

    // Sort by risk score DESC
    teamsStats.sort((a, b) => b.risk_score - a.risk_score || b.total_violations - a.total_violations);

    const logs = this.db.anti_cheat_logs || [];
    const violationLogs = logs.filter(
      (l) =>
        l.event_type !== 'WINDOW_FOCUS' &&
        l.event_type !== 'CONNECTION_LOST' &&
        l.event_type !== 'ANTI_CHEAT_WARNING_ACKNOWLEDGED'
    );

    const totalIncidents = violationLogs.length;
    const highRiskCount = teamsStats.filter((t) => t.risk_level === 'WARNING' || t.risk_level === 'CRITICAL').length;
    const focusLostCount = teamsStats.reduce((sum, t) => sum + t.focus_lost_count, 0);
    const fullscreenExitCount = teamsStats.reduce((sum, t) => sum + t.fullscreen_exit_count, 0);
    const possibleAiCount = teamsStats.reduce((sum, t) => sum + t.possible_ai_count, 0);
    const confirmedAiCount = teamsStats.reduce((sum, t) => sum + t.confirmed_ai_count, 0);
    const copyPasteCount = teamsStats.reduce((sum, t) => sum + t.copy_paste_count, 0);

    return {
      teamsStats,
      totalIncidents,
      highRiskCount,
      focusLostCount,
      fullscreenExitCount,
      possibleAiCount,
      confirmedAiCount,
      copyPasteCount,
      settings: this.getAntiCheatSettings(),
    };
  }

  public getAntiCheatLogs(filters?: {
    team_id?: string;
    event_type?: string;
    risk_level?: string;
    limit?: number;
  }): AntiCheatLog[] {
    let logs = this.db.anti_cheat_logs || [];
    if (filters) {
      if (filters.team_id && filters.team_id !== 'ALL') {
        logs = logs.filter((l) => l.team_id.toLowerCase() === filters.team_id?.toLowerCase());
      }
      if (filters.event_type && filters.event_type !== 'ALL') {
        logs = logs.filter((l) => l.event_type === filters.event_type);
      }
      if (filters.risk_level && filters.risk_level !== 'ALL') {
        logs = logs.filter((l) => l.risk_level === filters.risk_level);
      }
      if (filters.limit) {
        logs = logs.slice(0, filters.limit);
      }
    }
    return logs;
  }

  public clearTeamAntiCheat(teamId: string): boolean {
    if (!Array.isArray(this.db.anti_cheat_logs)) {
      this.db.anti_cheat_logs = [];
      return true;
    }
    const initialLen = this.db.anti_cheat_logs.length;
    this.db.anti_cheat_logs = this.db.anti_cheat_logs.filter(
      (l) => l.team_id.toLowerCase() !== teamId.toLowerCase()
    );

    const team = this.getTeam(teamId);
    if (team && team.status === 'LOCKED') {
      this.updateTeam(teamId, { status: 'ACTIVE' });
    }

    this.logEvent(
      'ANTI_CHEAT_CLEARED',
      `Admin đã xóa toàn bộ cờ vi phạm Anti-Cheat và khôi phục trạng thái cho đội ${team?.display_name || teamId}.`,
      teamId
    );

    this.save();
    return this.db.anti_cheat_logs.length !== initialLen;
  }

  public clearAllAntiCheat(): void {
    this.db.anti_cheat_logs = [];
    this.logEvent(
      'ANTI_CHEAT_CLEARED',
      'Admin đã xóa toàn bộ dữ liệu nhật ký vi phạm Anti-Cheat của tất cả các đội thi.'
    );
    this.save();
  }

  public lockTeamAntiCheat(teamId: string, isLocked: boolean, reason?: string): TeamAntiCheatStats {
    const team = this.getTeam(teamId);
    if (!team) throw new Error(`Không tìm thấy đội ${teamId}`);

    this.updateTeam(teamId, { status: isLocked ? 'LOCKED' : 'ACTIVE' });

    this.logEvent(
      isLocked ? 'ANTI_CHEAT_LOCKED' : 'ANTI_CHEAT_CLEARED',
      isLocked
        ? `Admin đã khóa quyền thi của đội ${team.display_name} (${reason || 'Nghi vấn vi phạm quy chế'})`
        : `Admin đã mở khóa quyền thi cho đội ${team.display_name}`,
      teamId
    );

    this.save();
    return this.calculateTeamAntiCheatStats(teamId);
  }

  // =========================================================================
  // --- HYBRID CLOUD <-> LAN DATA SYNCHRONIZATION ---
  // =========================================================================

  /**
   * Export Question Sets Bundle (Used for Cloud -> LAN data sync or offline bundle download)
   */
  public exportQuestionSetsBundle(
    sourceServerType: ServerMode = 'ONLINE',
    sourceServerUrl?: string
  ): SyncQuestionSetsBundle {
    const question_sets = this.getQuestionSets();
    const questions = this.getQuestions();
    const categories = Array.from(new Set(questions.map((q) => q.category || 'Chung')));
    const settings = this.getSettings();

    return {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedAtMs: Date.now(),
      sourceServerType,
      sourceServerUrl,
      question_sets,
      questions,
      categories,
      settings: {
        duration_minutes: settings.duration_minutes || 30,
        points_per_question: settings.points_per_question || 0.6,
        total_questions: settings.total_questions || 50,
      },
    };
  }

  /**
   * Import Question Sets Bundle (Cloud -> LAN Sync or Offline Import)
   */
  public importQuestionSetsBundle(
    bundle: SyncQuestionSetsBundle,
    mode: 'REPLACE' | 'MERGE' = 'MERGE'
  ): { setsCount: number; questionsCount: number; message: string } {
    if (!bundle || !Array.isArray(bundle.question_sets) || !Array.isArray(bundle.questions)) {
      throw new Error('Dữ liệu gói bộ đề không hợp lệ.');
    }

    if (mode === 'REPLACE') {
      this.db.question_sets = JSON.parse(JSON.stringify(bundle.question_sets));
      this.db.questions = JSON.parse(JSON.stringify(bundle.questions));
    } else {
      // MERGE: Keep existing, update matching IDs, add new ones
      const existingSetsMap = new Map(this.db.question_sets.map((s) => [s.id, s]));
      bundle.question_sets.forEach((incomingSet) => {
        existingSetsMap.set(incomingSet.id, incomingSet);
      });
      this.db.question_sets = Array.from(existingSetsMap.values());

      const existingQuestionsMap = new Map(this.db.questions.map((q) => [q.id, q]));
      bundle.questions.forEach((incomingQ) => {
        existingQuestionsMap.set(incomingQ.id, incomingQ);
      });
      this.db.questions = Array.from(existingQuestionsMap.values());
    }

    // Recalculate counts
    this.db.question_sets.forEach((s) => {
      s.total_questions = this.db.questions.filter((q) => (q.set_id || q.setId) === s.id).length;
    });

    if (bundle.settings) {
      this.db.settings = {
        ...this.db.settings,
        duration_minutes: bundle.settings.duration_minutes || this.db.settings.duration_minutes,
        points_per_question: bundle.settings.points_per_question || this.db.settings.points_per_question,
        total_questions: bundle.settings.total_questions || this.db.settings.total_questions,
      };
    }

    this.logEvent(
      'SYSTEM_BOOT',
      `Đồng bộ thành công ${bundle.question_sets.length} bộ đề (${bundle.questions.length} câu hỏi) từ nguồn ${bundle.sourceServerType || 'Cloud Server'}.`
    );

    this.save();

    return {
      setsCount: this.db.question_sets.length,
      questionsCount: this.db.questions.length,
      message: `Đã đồng bộ thành công ${bundle.question_sets.length} bộ đề và ${bundle.questions.length} câu hỏi.`,
    };
  }

  /**
   * Export Competition Results Bundle (Used for LAN -> Cloud upload)
   */
  public exportResultsBundle(
    quizId?: string,
    sourceServerType: ServerMode = 'LAN',
    sourceServerUrl?: string
  ): SyncResultsBundle {
    const comp = this.getCompetition();
    const history = this.getCompetitionHistory();
    const sessions = this.getExamSessions();
    const leaderboard = this.calculateExamLeaderboard();
    const teams = this.getTeams();

    const actualQuizId = quizId || `QUIZ-${comp.active_set_id || 'COMP'}-${Date.now().toString(36).toUpperCase()}`;

    // Find or construct history item
    let historyItem = history.find((h) => h.id === quizId);
    if (!historyItem) {
      historyItem = {
        id: actualQuizId,
        competition_id: comp.id,
        competition_name: comp.name,
        set_id: comp.active_set_id || 'SET-01',
        set_name: comp.active_set_name || 'Bộ đề thi',
        set_code: comp.active_set_code || 'SET01',
        total_questions: comp.total_questions || 50,
        duration_minutes: comp.duration_minutes || 30,
        completed_at_iso: new Date().toISOString(),
        completed_at_ms: Date.now(),
        teams_count: teams.length,
        leaderboard,
        winner_team: leaderboard[0]?.team_name || leaderboard[0]?.display_name,
        winner_score: leaderboard[0]?.total_score || 0,
      };
    }

    return {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedAtMs: Date.now(),
      quizId: actualQuizId,
      competitionName: comp.name,
      sourceServerType,
      sourceServerUrl,
      historyItem,
      sessions,
      leaderboard,
      teams,
    };
  }

  /**
   * Import Competition Results Bundle into Cloud database
   */
  public importResultsBundle(bundle: SyncResultsBundle): {
    success: boolean;
    message: string;
    quizId: string;
    isDuplicate: boolean;
  } {
    if (!bundle || !bundle.quizId || !bundle.historyItem) {
      throw new Error('Dữ liệu kết quả cuộc thi không hợp lệ.');
    }

    if (!Array.isArray(this.db.competition_history)) {
      this.db.competition_history = [];
    }

    // Check duplicate by quizId
    const existingIndex = this.db.competition_history.findIndex(
      (h) => h.id === bundle.quizId || h.id === bundle.historyItem.id
    );

    let isDuplicate = false;
    if (existingIndex >= 0) {
      // Update existing record
      isDuplicate = true;
      this.db.competition_history[existingIndex] = {
        ...bundle.historyItem,
        id: bundle.quizId,
      };
    } else {
      // Append new record
      this.db.competition_history.unshift({
        ...bundle.historyItem,
        id: bundle.quizId,
      });
    }

    this.logEvent(
      'SYSTEM_BOOT',
      `Đã đồng bộ kết quả cuộc thi "${bundle.competitionName}" (Mã: ${bundle.quizId}) từ ${bundle.sourceServerType || 'LAN Server'}.`
    );

    this.save();

    return {
      success: true,
      quizId: bundle.quizId,
      isDuplicate,
      message: isDuplicate
        ? `Đã cập nhật kết quả cuộc thi ${bundle.quizId} (ghi đè bản ghi cũ).`
        : `Đã lưu thành công kết quả cuộc thi mới ${bundle.quizId} lên hệ thống Cloud.`,
    };
  }

  // =========================================================================
  // --- PRACTICE MODE (CHẾ ĐỘ ÔN LUYỆN) METHODS ---
  // =========================================================================

  public getPracticeSettings(): PracticeSettings {
    if (!this.db.practice_settings) {
      this.db.practice_settings = {
        allow_practice_global: true,
      };
    }
    return this.db.practice_settings;
  }

  public updatePracticeSettings(updates: Partial<PracticeSettings>): PracticeSettings {
    const current = this.getPracticeSettings();
    this.db.practice_settings = { ...current, ...updates };
    this.save();
    return this.db.practice_settings;
  }

  public getPracticeSets(): QuestionSet[] {
    const globalSettings = this.getPracticeSettings();
    if (!globalSettings.allow_practice_global) {
      return [];
    }

    const sets = this.getQuestionSets();
    return sets.filter((s) => s.allow_practice !== false && s.total_questions > 0);
  }

  public startPracticeSession(params: {
    setId?: string;
    playerId: string;
    playerName?: string;
    teamId?: string;
    isWeakOnly?: boolean;
  }): {
    session: PracticeSession;
    questions: PracticeQuestionItem[];
    totalQuestions: number;
  } {
    const globalSettings = this.getPracticeSettings();
    if (!globalSettings.allow_practice_global) {
      throw new Error('Chức năng ôn luyện hiện đang được Ban tổ chức khóa.');
    }

    const playerId = (params.playerId || 'PLAYER_ANON').trim();
    const playerName = (params.playerName || playerId).trim();
    let qList: Question[] = [];
    let setName = 'Bộ đề ôn luyện';
    let setId = params.setId || 'SET-01';
    let setObj: QuestionSet | undefined;

    if (params.isWeakOnly) {
      // Mode: Ôn câu sai (Practice Weak Questions)
      const weakStats = this.getWeakPracticeQuestions(playerId);
      if (weakStats.length === 0) {
        throw new Error('Bạn chưa có câu hỏi làm sai nào trong lịch sử ôn luyện để ôn lại.');
      }
      const weakQIds = new Set(weakStats.map((w) => w.questionId));
      qList = this.db.questions.filter((q) => weakQIds.has(q.id));
      if (qList.length === 0) {
        throw new Error('Không tìm thấy dữ liệu cho các câu hỏi sai.');
      }
      setName = 'Ôn tập câu hỏi sai (' + qList.length + ' câu)';
      setId = 'SET-WEAK-PRACTICE';
    } else {
      if (!params.setId) {
        throw new Error('Vui lòng chọn bộ đề để bắt đầu ôn luyện.');
      }
      setObj = this.getQuestionSet(params.setId);
      if (!setObj) {
        throw new Error(`Không tìm thấy bộ đề ${params.setId}`);
      }
      if (setObj.allow_practice === false) {
        throw new Error(`Bộ đề "${setObj.name}" không được phép ôn luyện.`);
      }

      setName = setObj.name;
      setId = setObj.id;
      qList = this.db.questions.filter((q) => (q.set_id || q.setId) === setObj!.id);

      if (qList.length === 0) {
        throw new Error(`Bộ đề "${setObj.name}" hiện chưa có câu hỏi nào.`);
      }

      // 1. Shuffle questions if enabled
      if (setObj.shuffle_questions) {
        const shuffled = [...qList];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        qList = shuffled;
      }

      // 2. Limit question count if configured
      if (setObj.practice_question_count && setObj.practice_question_count > 0 && setObj.practice_question_count < qList.length) {
        qList = qList.slice(0, setObj.practice_question_count);
      }
    }

    // Build sanitized questions for practice
    const standardAlphabet = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const sanitizedQuestions: PracticeQuestionItem[] = qList.map((q, index) => {
      let rawOptions: Array<{ id: string; labelOriginal: string; labelNormalized: string; text: string; formatting?: any }> = [];

      if (Array.isArray(q.options) && q.options.length > 0) {
        rawOptions = q.options.map((opt, optIdx) => {
          const norm = (opt.labelNormalized || opt.labelOriginal || standardAlphabet[optIdx] || String(optIdx + 1))
            .toString()
            .trim()
            .toUpperCase()
            .replace(/^OPT_/i, '')
            .replace(/[^A-Z0-9]/g, '') || standardAlphabet[optIdx] || 'A';

          return {
            id: norm,
            labelOriginal: opt.labelOriginal || norm,
            labelNormalized: norm,
            text: opt.text,
            formatting: opt.formatting,
          };
        });
      } else {
        // Fallback to option_a, b, c, d
        const labels: Array<{ key: 'option_a' | 'option_b' | 'option_c' | 'option_d'; label: string }> = [
          { key: 'option_a', label: 'A' },
          { key: 'option_b', label: 'B' },
          { key: 'option_c', label: 'C' },
          { key: 'option_d', label: 'D' },
        ];
        labels.forEach((l) => {
          if (q[l.key] && q[l.key].trim()) {
            rawOptions.push({
              id: l.label,
              labelOriginal: l.label,
              labelNormalized: l.label,
              text: q[l.key],
            });
          }
        });
      }

      // Shuffle options if configured on set (and update labelNormalized to standard sequential A, B, C, D)
      if (setObj?.shuffle_options && rawOptions.length > 1) {
        const shuffledOpts = [...rawOptions];
        for (let i = shuffledOpts.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffledOpts[i], shuffledOpts[j]] = [shuffledOpts[j], shuffledOpts[i]];
        }
        rawOptions = shuffledOpts.map((opt, optIdx) => {
          const newLabel = standardAlphabet[optIdx] || String(optIdx + 1);
          return {
            ...opt,
            id: newLabel,
            labelNormalized: newLabel,
          };
        });
      }

      return {
        id: q.id,
        question_number: index + 1,
        setId: q.set_id || q.setId || setId,
        setName: setName,
        content: q.content,
        options: rawOptions,
        image_url: q.image_url,
        category: q.category,
        explanation: q.explanation,
      };
    });

    const sessionId = `PRAC-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const newSession: PracticeSession = {
      id: sessionId,
      playerId,
      playerName,
      teamId: params.teamId || playerId,
      setId,
      setName,
      mode: 'practice',
      startedAt: Date.now(),
      completedAt: null,
      totalQuestions: sanitizedQuestions.length,
      correctAnswers: 0,
      wrongAnswers: 0,
      score: 0,
      durationSec: 0,
      timeLimitMinutes: setObj?.practice_timer_enabled ? (setObj.practice_time_limit_minutes || 30) : 0,
      isWeakOnly: Boolean(params.isWeakOnly),
      answers: {},
    };

    if (!Array.isArray(this.db.practice_sessions)) {
      this.db.practice_sessions = [];
    }

    this.db.practice_sessions.push(newSession);
    this.save();

    return {
      session: newSession,
      questions: sanitizedQuestions,
      totalQuestions: sanitizedQuestions.length,
    };
  }

  public submitPracticeAnswer(params: {
    sessionId: string;
    questionId: string;
    selectedOption: string;
  }): {
    isCorrect: boolean;
    correctAnswer: string;
    correctAnswerText?: string;
    explanation?: string;
    updatedSession: PracticeSession;
  } {
    if (!Array.isArray(this.db.practice_sessions)) {
      this.db.practice_sessions = [];
    }

    const session = this.db.practice_sessions.find((s) => s.id === params.sessionId);
    if (!session) {
      throw new Error(`Không tìm thấy phiên ôn luyện với mã ${params.sessionId}`);
    }

    const question = this.db.questions.find((q) => q.id === params.questionId);
    if (!question) {
      throw new Error(`Không tìm thấy câu hỏi với mã ${params.questionId}`);
    }

    // Helper to normalize any key format: 'opt_a' -> 'A', 'option_a' -> 'A', 'A.' -> 'A', '1' -> '1'
    const normalizeKey = (val: string | undefined | null): string => {
      if (!val) return '';
      let s = val.toString().trim().toUpperCase();
      if (s.startsWith('OPT_')) s = s.substring(4);
      if (s.startsWith('OPTION_')) s = s.substring(7);
      const match = s.match(/^([A-Z0-9])/);
      return match ? match[1] : s;
    };

    const cleanCorrectAnswer = normalizeKey(question.correct_answer || 'A');
    const cleanSelected = normalizeKey(params.selectedOption || '');

    // Check correctness: Match by normalized label or exact option text
    let isCorrect = cleanSelected === cleanCorrectAnswer && cleanSelected.length > 0;

    // Find human-readable correct answer text
    let correctAnswerText = '';
    if (Array.isArray(question.options) && question.options.length > 0) {
      const matchedOpt = question.options.find(
        (o) =>
          normalizeKey(o.labelNormalized) === cleanCorrectAnswer ||
          normalizeKey(o.labelOriginal) === cleanCorrectAnswer ||
          normalizeKey(o.id) === cleanCorrectAnswer
      );
      if (matchedOpt) {
        correctAnswerText = `${matchedOpt.labelNormalized || cleanCorrectAnswer}. ${matchedOpt.text}`;
      }
    } else {
      const keyMap: Record<string, string> = {
        A: question.option_a,
        B: question.option_b,
        C: question.option_c,
        D: question.option_d,
      };
      if (keyMap[cleanCorrectAnswer]) {
        correctAnswerText = `${cleanCorrectAnswer}. ${keyMap[cleanCorrectAnswer]}`;
      }
    }

    const practiceAnswer: PracticeAnswer = {
      id: `PANS-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      sessionId: session.id,
      questionId: question.id,
      selectedOption: cleanSelected || params.selectedOption,
      isCorrect,
      correctAnswer: cleanCorrectAnswer,
      answeredAt: Date.now(),
      explanation: question.explanation || '',
    };

    session.answers[question.id] = practiceAnswer;

    // Recalculate summary stats
    const allAnswers = Object.values(session.answers);
    session.correctAnswers = allAnswers.filter((a) => a.isCorrect).length;
    session.wrongAnswers = allAnswers.filter((a) => !a.isCorrect).length;
    session.score = session.totalQuestions > 0
      ? Math.round((session.correctAnswers / session.totalQuestions) * 100)
      : 0;

    // Append to global practice answers log
    if (!Array.isArray(this.db.practice_answers)) {
      this.db.practice_answers = [];
    }
    this.db.practice_answers.push(practiceAnswer);

    this.save();

    return {
      isCorrect,
      correctAnswer: cleanCorrectAnswer,
      correctAnswerText: correctAnswerText || cleanCorrectAnswer,
      explanation: question.explanation,
      updatedSession: session,
    };
  }

  public completePracticeSession(sessionId: string, durationSec: number): PracticeSession {
    if (!Array.isArray(this.db.practice_sessions)) {
      this.db.practice_sessions = [];
    }

    const session = this.db.practice_sessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new Error(`Không tìm thấy phiên ôn luyện ${sessionId}`);
    }

    session.completedAt = Date.now();
    session.durationSec = Math.max(0, Math.round(durationSec));

    const allAnswers = Object.values(session.answers || {});
    session.correctAnswers = allAnswers.filter((a) => a.isCorrect).length;
    session.wrongAnswers = allAnswers.filter((a) => !a.isCorrect).length;
    session.score = session.totalQuestions > 0
      ? Math.round((session.correctAnswers / session.totalQuestions) * 100)
      : 0;

    this.save();
    return session;
  }

  public getPracticeHistory(playerId?: string): PracticeSession[] {
    if (!Array.isArray(this.db.practice_sessions)) {
      return [];
    }

    let sessions = [...this.db.practice_sessions];
    if (playerId && playerId.trim()) {
      const cleanId = playerId.trim().toLowerCase();
      sessions = sessions.filter(
        (s) =>
          s.playerId?.toLowerCase() === cleanId ||
          s.teamId?.toLowerCase() === cleanId ||
          s.playerName?.toLowerCase() === cleanId
      );
    }

    return sessions.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  }

  public getWeakPracticeQuestions(playerId?: string, setId?: string): WeakQuestionStat[] {
    if (!Array.isArray(this.db.practice_sessions) || !Array.isArray(this.db.practice_answers)) {
      return [];
    }

    // Filter relevant sessions
    let relevantSessions = [...this.db.practice_sessions];
    if (playerId && playerId.trim()) {
      const cleanId = playerId.trim().toLowerCase();
      relevantSessions = relevantSessions.filter(
        (s) =>
          s.playerId?.toLowerCase() === cleanId ||
          s.teamId?.toLowerCase() === cleanId ||
          s.playerName?.toLowerCase() === cleanId
      );
    }

    const relevantSessionIds = new Set(relevantSessions.map((s) => s.id));

    // Aggregate answers for these sessions
    const questionStatsMap = new Map<string, { totalAttempts: number; wrongCount: number; lastAttemptAt: number }>();

    this.db.practice_answers.forEach((ans) => {
      if (relevantSessionIds.has(ans.sessionId)) {
        const curr = questionStatsMap.get(ans.questionId) || {
          totalAttempts: 0,
          wrongCount: 0,
          lastAttemptAt: 0,
        };
        curr.totalAttempts += 1;
        if (!ans.isCorrect) {
          curr.wrongCount += 1;
        }
        if (ans.answeredAt > curr.lastAttemptAt) {
          curr.lastAttemptAt = ans.answeredAt;
        }
        questionStatsMap.set(ans.questionId, curr);
      }
    });

    const weakList: WeakQuestionStat[] = [];

    questionStatsMap.forEach((stats, questionId) => {
      // Only questions with at least 1 wrong attempt
      if (stats.wrongCount > 0) {
        const question = this.db.questions.find((q) => q.id === questionId);
        if (question) {
          if (setId && (question.set_id || question.setId) !== setId) {
            return;
          }
          const setObj = this.getQuestionSet(question.set_id || question.setId || 'SET-01');
          const accuracy = Math.round(((stats.totalAttempts - stats.wrongCount) / stats.totalAttempts) * 100);

          weakList.push({
            questionId,
            content: question.content,
            options: question.options,
            category: question.category || setObj?.category || 'Tổng hợp',
            setId: question.set_id || question.setId || 'SET-01',
            setName: setObj?.name || 'Bộ đề',
            totalAttempts: stats.totalAttempts,
            wrongCount: stats.wrongCount,
            accuracy,
            lastAttemptAt: stats.lastAttemptAt,
            explanation: question.explanation,
          });
        }
      }
    });

    // Sort by most wrong count descending, then lowest accuracy
    return weakList.sort((a, b) => {
      if (b.wrongCount !== a.wrongCount) {
        return b.wrongCount - a.wrongCount;
      }
      return a.accuracy - b.accuracy;
    });
  }
}

export const db = new QuizDatabase();



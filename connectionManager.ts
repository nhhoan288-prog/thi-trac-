import {
  ConnectionMode,
  ServerMode,
  ConnectionStatus,
  SyncQuestionSetsBundle,
  SyncResultsBundle,
} from '../types';

const STORAGE_KEYS = {
  MODE: 'cloud_quiz_connection_mode',
  ONLINE_URL: 'cloud_quiz_online_url',
  LAN_URL: 'cloud_quiz_lan_url',
  ACTIVE_MODE: 'cloud_quiz_active_server_mode',
  IS_LOCKED: 'cloud_quiz_competition_locked',
  OFFLINE_QUEUE: 'cloud_quiz_offline_answers_queue',
};

interface QueuedAnswer {
  id: string;
  sessionId: string;
  questionId: string;
  selectedOptionId: string;
  queuedAtMs: number;
}

type ConnectionListener = (status: ConnectionStatus) => void;
type QueueListener = (count: number) => void;

class ConnectionManager {
  private mode: ConnectionMode = 'ONLINE';
  private onlineServerUrl: string = '';
  private lanServerUrl: string = '';
  private activeServerUrl: string = '';
  private activeServerMode: ServerMode = 'ONLINE';
  private isCompetitionLocked: boolean = false;

  private onlineStatus: 'CONNECTED' | 'DISCONNECTED' | 'CHECKING' = 'CONNECTED';
  private lanStatus: 'READY' | 'DISCONNECTED' | 'CHECKING' = 'READY';
  private onlineLatencyMs?: number = 15;
  private lanLatencyMs?: number = 15;
  private lastCheckedAt: number = 0;
  private errorDetails?: string;

  private listeners: Set<ConnectionListener> = new Set();
  private queueListeners: Set<QueueListener> = new Set();
  private offlineQueue: QueuedAnswer[] = [];
  private checkInterval: NodeJS.Timeout | null = null;
  private isFlushingQueue: boolean = false;

  constructor() {
    this.initFromStorage();
    this.loadOfflineQueue();
    // Run initial connection test
    this.checkConnections();
    // Periodic auto health check every 15s
    this.checkInterval = setInterval(() => {
      this.checkConnections();
    }, 15000);
  }

  private initFromStorage() {
    try {
      const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : '';
      this.onlineServerUrl = localStorage.getItem(STORAGE_KEYS.ONLINE_URL) || defaultOrigin;
      this.lanServerUrl = defaultOrigin;
      this.activeServerMode = 'ONLINE';
      this.mode = 'ONLINE';
      this.isCompetitionLocked = sessionStorage.getItem(STORAGE_KEYS.IS_LOCKED) === 'true';
      this.activeServerUrl = this.onlineServerUrl || defaultOrigin;
    } catch (e) {
      console.warn('ConnectionManager storage init error:', e);
      const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : '';
      this.onlineServerUrl = defaultOrigin;
      this.lanServerUrl = defaultOrigin;
      this.activeServerUrl = defaultOrigin;
    }
  }

  private loadOfflineQueue() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.OFFLINE_QUEUE);
      if (raw) {
        this.offlineQueue = JSON.parse(raw);
      }
    } catch {
      this.offlineQueue = [];
    }
  }

  private saveOfflineQueue() {
    try {
      localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(this.offlineQueue));
      this.notifyQueueListeners();
    } catch (e) {
      console.error('Failed to save offline queue:', e);
    }
  }

  public getStatus(): ConnectionStatus {
    return {
      mode: 'ONLINE',
      activeServerMode: 'ONLINE',
      onlineServerUrl: this.onlineServerUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
      lanServerUrl: this.lanServerUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
      activeServerUrl: this.getActiveServerUrl(),
      isCompetitionLocked: this.isCompetitionLocked,
      onlineStatus: this.onlineStatus,
      lanStatus: this.onlineStatus === 'CONNECTED' ? 'READY' : 'DISCONNECTED',
      onlineLatencyMs: this.onlineLatencyMs,
      lanLatencyMs: this.onlineLatencyMs,
      lastCheckedAt: this.lastCheckedAt,
      errorDetails: this.errorDetails,
    };
  }

  public getActiveServerUrl(): string {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return this.activeServerUrl || '';
  }

  public getActiveServerMode(): ServerMode {
    return 'ONLINE';
  }

  public getMode(): ConnectionMode {
    return 'ONLINE';
  }

  public isLocked(): boolean {
    return this.isCompetitionLocked;
  }

  public setCompetitionLock(locked: boolean) {
    this.isCompetitionLocked = locked;
    try {
      if (locked) {
        sessionStorage.setItem(STORAGE_KEYS.IS_LOCKED, 'true');
      } else {
        sessionStorage.removeItem(STORAGE_KEYS.IS_LOCKED);
      }
    } catch {
      // Ignored
    }
    this.notifyListeners();
  }

  public setConnectionMode(mode: ConnectionMode) {
    this.mode = 'ONLINE';
    this.activeServerMode = 'ONLINE';
    this.checkConnections();
  }

  public setServerUrls(onlineUrl?: string, lanUrl?: string) {
    if (onlineUrl) {
      this.onlineServerUrl = onlineUrl.replace(/\/+$/, '');
      localStorage.setItem(STORAGE_KEYS.ONLINE_URL, this.onlineServerUrl);
      this.activeServerUrl = this.onlineServerUrl;
    }
    this.checkConnections();
  }

  /**
   * Ping server URL to check health & latency
   */
  public async testServer(url?: string): Promise<{ success: boolean; latencyMs: number; data?: any; error?: string }> {
    const targetUrl = url ? url.replace(/\/+$/, '') : this.getActiveServerUrl();
    const startTime = performance.now();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(`${targetUrl}/api/health`, {
        signal: controller.signal,
        headers: { 'Accept': 'application/json' },
      });
      clearTimeout(timeoutId);

      const latencyMs = Math.round(performance.now() - startTime);

      if (res.ok) {
        const data = await res.json();
        return { success: true, latencyMs, data };
      }
      return { success: false, latencyMs, error: `HTTP ${res.status} ${res.statusText}` };
    } catch (err: any) {
      const latencyMs = Math.round(performance.now() - startTime);
      return { success: false, latencyMs, error: err.message || 'Không thể kết nối' };
    }
  }

  /**
   * Run health checks and auto-resolve active server
   */
  public async checkConnections(): Promise<ConnectionStatus> {
    this.lastCheckedAt = Date.now();
    const test = await this.testServer(this.getActiveServerUrl());

    this.onlineStatus = test.success ? 'CONNECTED' : 'DISCONNECTED';
    this.onlineLatencyMs = test.latencyMs;
    this.lanStatus = test.success ? 'READY' : 'DISCONNECTED';
    this.lanLatencyMs = test.latencyMs;
    this.activeServerMode = 'ONLINE';
    this.activeServerUrl = this.getActiveServerUrl();
    this.errorDetails = test.success ? undefined : test.error;

    if (test.success) {
      this.flushOfflineQueue();
    }

    this.notifyListeners();
    return this.getStatus();
  }

  // --- OFFLINE QUEUE MANAGEMENT ---

  public enqueueAnswer(sessionId: string, questionId: string, selectedOptionId: string) {
    const item: QueuedAnswer = {
      id: `QUE-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      sessionId,
      questionId,
      selectedOptionId,
      queuedAtMs: Date.now(),
    };
    this.offlineQueue = this.offlineQueue.filter(
      (q) => !(q.sessionId === sessionId && q.questionId === questionId)
    );
    this.offlineQueue.push(item);
    this.saveOfflineQueue();
  }

  public getOfflineQueueCount(): number {
    return this.offlineQueue.length;
  }

  public getQueuedCount(): number {
    return this.offlineQueue.length;
  }

  public getOfflineQueue(): QueuedAnswer[] {
    return [...this.offlineQueue];
  }

  public async flushOfflineQueue(): Promise<{ success: boolean; flushedCount: number }> {
    if (this.isFlushingQueue || this.offlineQueue.length === 0) {
      return { success: true, flushedCount: 0 };
    }

    this.isFlushingQueue = true;
    let flushedCount = 0;
    const remainingQueue: QueuedAnswer[] = [];

    try {
      for (const item of this.offlineQueue) {
        try {
          const res = await fetch(`${this.getActiveServerUrl()}/api/exam/answer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: item.sessionId,
              questionId: item.questionId,
              selectedOptionId: item.selectedOptionId,
            }),
          });
          if (res.ok) {
            flushedCount++;
          } else {
            remainingQueue.push(item);
          }
        } catch {
          remainingQueue.push(item);
        }
      }
      this.offlineQueue = remainingQueue;
      this.saveOfflineQueue();
    } finally {
      this.isFlushingQueue = false;
    }

    return { success: true, flushedCount };
  }

  // --- SUBSCRIPTIONS ---

  public subscribe(listener: ConnectionListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  public subscribeQueue(listener: QueueListener): () => void {
    this.queueListeners.add(listener);
    listener(this.offlineQueue.length);
    return () => this.queueListeners.delete(listener);
  }

  private notifyListeners() {
    const status = this.getStatus();
    this.listeners.forEach((l) => {
      try {
        l(status);
      } catch (e) {
        console.error('Listener notification error:', e);
      }
    });
  }

  private notifyQueueListeners() {
    const count = this.offlineQueue.length;
    this.queueListeners.forEach((l) => {
      try {
        l(count);
      } catch (e) {
        console.error('Queue listener notification error:', e);
      }
    });
  }
}

export const connectionManager = new ConnectionManager();

import { Injectable } from '@angular/core';
import { Question } from './quiz.service';

export interface QuizState {
  quizDate: string;
  currentQuestionIndex: number;
  answers: number[]; // -1 means unanswered
}

export interface Stats {
  gamesPlayed: number;
  currentStreak: number;
  maxStreak: number;
  scoreDistribution: {
    '0': number;
    '1': number;
    '2': number;
    '3': number;
    '4': number;
    '5': number;
  };
  lastPlayedDate: string | null;
}

export interface ResultsData {
  quizDate: string;
  score: number;
  answers: number[];
  questions: Question[];
}

@Injectable({
  providedIn: 'root'
})
export class StorageService {
  private readonly QUIZ_STATE_KEY = 'citizenshipDaily_quizState';
  private readonly STATS_KEY = 'citizenshipDaily_stats';
  private readonly SETTINGS_KEY = 'citizenshipDaily_settings';
  private readonly RESULTS_KEY = 'citizenshipDaily_results';

  private readJson<T>(key: string): T | null {
    try {
      const stored = localStorage.getItem(key);
      return stored ? (JSON.parse(stored) as T) : null;
    } catch (error) {
      console.warn(`Failed to parse localStorage key "${key}", resetting:`, error);
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore storage removal errors
      }
      return null;
    }
  }

  private writeJson(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.error(`Failed to save localStorage key "${key}":`, error);
    }
  }

  private calendarDaysBetween(fromDate: string, toDate: string): number | null {
    const fromMatch = fromDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const toMatch = toDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!fromMatch || !toMatch) return null;

    const fromUtc = Date.UTC(Number(fromMatch[1]), Number(fromMatch[2]) - 1, Number(fromMatch[3]));
    const toUtc = Date.UTC(Number(toMatch[1]), Number(toMatch[2]) - 1, Number(toMatch[3]));
    return Math.round((toUtc - fromUtc) / (1000 * 60 * 60 * 24));
  }

  getQuizState(): QuizState | null {
    return this.readJson<QuizState>(this.QUIZ_STATE_KEY);
  }

  saveQuizState(state: QuizState): void {
    this.writeJson(this.QUIZ_STATE_KEY, state);
  }

  clearQuizState(): void {
    try {
      localStorage.removeItem(this.QUIZ_STATE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  getStats(): Stats {
    const stored = this.readJson<Stats>(this.STATS_KEY);
    if (stored && stored.scoreDistribution) {
      return stored;
    }
    return {
      gamesPlayed: 0,
      currentStreak: 0,
      maxStreak: 0,
      scoreDistribution: { '0': 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      lastPlayedDate: null
    };
  }

  saveStats(stats: Stats): void {
    this.writeJson(this.STATS_KEY, stats);
  }

  updateStats(score: number, quizDate: string): void {
    const stats = this.getStats();

    // Prevent double-counting if stats for this date were already recorded
    if (stats.lastPlayedDate === quizDate) {
      return;
    }

    stats.gamesPlayed++;

    if (stats.lastPlayedDate) {
      const daysDiff = this.calendarDaysBetween(stats.lastPlayedDate, quizDate);
      if (daysDiff === 1) {
        stats.currentStreak++;
      } else if (daysDiff === null || daysDiff > 1 || daysDiff < 0) {
        stats.currentStreak = 1;
      }
    } else {
      stats.currentStreak = 1;
    }

    stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
    stats.lastPlayedDate = quizDate;

    const clampedScore = Math.max(0, Math.min(5, Math.round(score)));
    const scoreKey = String(clampedScore) as keyof typeof stats.scoreDistribution;
    stats.scoreDistribution[scoreKey] = (stats.scoreDistribution[scoreKey] || 0) + 1;

    this.saveStats(stats);
  }

  getSettings(): { darkMode: boolean } {
    const stored = this.readJson<{ darkMode?: boolean }>(this.SETTINGS_KEY);
    return { darkMode: Boolean(stored?.darkMode) };
  }

  saveSettings(settings: { darkMode: boolean }): void {
    this.writeJson(this.SETTINGS_KEY, settings);
  }

  isQuizCompletedForDate(quizDate: string): boolean {
    const stats = this.getStats();
    return stats.lastPlayedDate === quizDate;
  }

  saveResultsData(data: ResultsData): void {
    this.writeJson(this.RESULTS_KEY, data);
  }

  getResultsData(): ResultsData | null {
    return this.readJson<ResultsData>(this.RESULTS_KEY);
  }

  clearResultsData(): void {
    try {
      localStorage.removeItem(this.RESULTS_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

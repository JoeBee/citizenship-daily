import { Component, OnInit, AfterViewInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Question } from '../../services/quiz.service';
import { IconComponent } from '../../shared/icon.component';
import { StorageService } from '../../services/storage.service';
import { QuizService } from '../../services/quiz.service';

@Component({
  selector: 'app-results',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './results.component.html',
  styleUrl: './results.component.css'
})
export class ResultsComponent implements OnInit, AfterViewInit, OnDestroy {
  score = 0;
  totalQuestions = 5;
  answers: number[] = [];
  questions: Question[] = [];
  quizDate = '';
  showCopyNotification = false;
  expandedExplanations = new Set<number>();
  private shouldRedirect = false;
  private redirectTimeout: ReturnType<typeof setTimeout> | null = null;
  private copyNotificationTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private router: Router,
    private storageService: StorageService,
    private quizService: QuizService
  ) {}

  ngOnInit(): void {
    try {
      const state = history.state;
      const currentDate = this.quizService.getCurrentDateString();

      if (state && state.score !== undefined) {
        this.score = state.score;
        this.answers = state.answers || [];
        this.questions = state.questions || [];
        this.quizDate = state.quizDate || currentDate;

        this.storageService.saveResultsData({
          quizDate: this.quizDate,
          score: this.score,
          answers: this.answers,
          questions: this.questions
        });
      } else {
        const savedResults = this.storageService.getResultsData();

        if (savedResults && savedResults.quizDate === currentDate) {
          this.score = savedResults.score || 0;
          this.answers = savedResults.answers || [];
          this.questions = savedResults.questions || [];
          this.quizDate = savedResults.quizDate || currentDate;

          if (!this.questions || this.questions.length === 0) {
            console.warn('Results loaded but no questions found, will redirect to quiz');
            this.shouldRedirect = true;
            return;
          }
        } else if (savedResults && savedResults.quizDate !== currentDate) {
          this.storageService.clearResultsData();
          this.shouldRedirect = true;
          return;
        } else {
          this.shouldRedirect = true;
          return;
        }
      }

      if (!this.questions || this.questions.length === 0) {
        this.shouldRedirect = true;
      } else {
        this.totalQuestions = this.questions.length;
      }
    } catch (error) {
      console.error('Error initializing results component:', error);
      this.shouldRedirect = true;
    }
  }

  ngAfterViewInit(): void {
    if (this.shouldRedirect) {
      this.redirectTimeout = setTimeout(() => {
        if (this.router.url === '/results') {
          this.router.navigate(['/']).catch(err => {
            console.error('Error navigating away from results:', err);
          });
        }
      }, 100);
    }
  }

  ngOnDestroy(): void {
    if (this.redirectTimeout !== null) clearTimeout(this.redirectTimeout);
    if (this.copyNotificationTimeout !== null) clearTimeout(this.copyNotificationTimeout);
  }

  shareResults(): void {
    const shareText = this.generateShareText();
    this.copyToClipboard(shareText);
  }

  private triggerCopyNotification(): void {
    this.showCopyNotification = true;
    if (this.copyNotificationTimeout !== null) {
      clearTimeout(this.copyNotificationTimeout);
    }
    this.copyNotificationTimeout = setTimeout(() => {
      this.showCopyNotification = false;
      this.copyNotificationTimeout = null;
    }, 3000);
  }

  private copyToClipboard(text: string): void {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        this.triggerCopyNotification();
      }).catch(() => {
        this.fallbackCopy(text);
      });
    } else {
      this.fallbackCopy(text);
    }
  }

  private generateShareText(): string {
    const dateStr = this.quizDate || this.quizService.getCurrentDateString();
    const scoreIcons = this.getScoreIcons();
    const scoreLine = `Score: ${this.score}/${this.totalQuestions}`;

    const emojiGrid = this.answers.map((answer, index) => {
      const isCorrect = answer === this.questions[index]?.correctAnswerIndex;
      return isCorrect ? '✓' : '✗';
    }).join(' ');

    const appUrl = `https://${environment.firebase.projectId}.web.app`;
    return `Citizenship Daily ${dateStr}\n${scoreIcons}\n${scoreLine}\n${emojiGrid}\n\nTest your knowledge at\n${appUrl}`;
  }

  private fallbackCopy(text: string): void {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      this.triggerCopyNotification();
    } catch (err) {
      console.error('Failed to copy:', err);
    }
    document.body.removeChild(textArea);
  }

  isCorrect(index: number): boolean {
    return this.answers[index] === this.questions[index]?.correctAnswerIndex;
  }

  getScoreIcons(): string {
    switch (this.score) {
      case 1:
        return '🌟';
      case 2:
        return '🌟🌟';
      case 3:
        return '🌟🌟🌟';
      case 4:
        return '🌟🌟🌟🌟';
      case 5:
        return '🏆';
      default:
        return '';
    }
  }

  toggleExplanation(index: number): void {
    if (this.expandedExplanations.has(index)) {
      this.expandedExplanations.delete(index);
    } else {
      this.expandedExplanations.add(index);
    }
  }

  isExplanationExpanded(index: number): boolean {
    return this.expandedExplanations.has(index);
  }
}

import { Component, OnInit, signal, computed, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { QuizService, Question, QuizError, DailyQuiz } from '../../services/quiz.service';
import { StorageService, QuizState } from '../../services/storage.service';
import { Router } from '@angular/router';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-quiz',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './quiz.component.html',
  styleUrl: './quiz.component.css'
})
export class QuizComponent implements OnInit, OnDestroy {
  questions = signal<Question[]>([]);
  currentQuestionIndex = signal(0);
  answers = signal<number[]>([-1, -1, -1, -1, -1]);
  selectedAnswer = signal<number | null>(null);
  showFeedback = signal(false);
  isLoading = signal(true);
  isGenerating = signal(false);
  quizDate = signal('');
  quizCategory = signal<string>('');
  error = signal<QuizError | null>(null);
  private loadingTimeout: ReturnType<typeof setTimeout> | null = null;
  private redirectTimeout: ReturnType<typeof setTimeout> | null = null;
  private quizSub?: Subscription;

  currentQuestion = computed(() => {
    const index = this.currentQuestionIndex();
    const qs = this.questions();
    return qs.length > 0 && index >= 0 && index < qs.length ? qs[index] : null;
  });

  isLastQuestion = computed(() => {
    const count = this.questions().length;
    return count > 0 && this.currentQuestionIndex() === count - 1;
  });

  constructor(
    private quizService: QuizService,
    private storageService: StorageService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.loadQuiz();
  }

  ngOnDestroy(): void {
    this.clearTimers();
    this.quizSub?.unsubscribe();
  }

  private clearTimers(): void {
    if (this.loadingTimeout !== null) {
      clearTimeout(this.loadingTimeout);
      this.loadingTimeout = null;
    }
    if (this.redirectTimeout !== null) {
      clearTimeout(this.redirectTimeout);
      this.redirectTimeout = null;
    }
  }

  loadQuiz(): void {
    this.clearTimers();
    this.quizSub?.unsubscribe();

    this.isLoading.set(true);
    this.isGenerating.set(false);
    this.error.set(null);

    const currentDate = this.quizService.getCurrentDateString();
    this.quizDate.set(currentDate);

    // Check if today's quiz is already completed - redirect to results
    const savedResults = this.storageService.getResultsData();
    const isCompleted = this.storageService.isQuizCompletedForDate(currentDate);
    const hasResultsData = Boolean(
      savedResults &&
      savedResults.quizDate === currentDate &&
      savedResults.questions &&
      savedResults.questions.length > 0
    );

    if (isCompleted && hasResultsData && this.router.url !== '/results') {
      this.redirectTimeout = setTimeout(() => {
        if (this.router.url === '/') {
          this.router.navigate(['/results']).catch(err => {
            console.error('Error navigating to results:', err);
          });
        }
      }, 100);
      return;
    }

    if (isCompleted && !hasResultsData) {
      console.warn('Quiz marked as completed but no results data found, clearing stale results');
      this.storageService.clearResultsData();
    }

    // Safety guard so loading indicator can never hang forever
    this.loadingTimeout = setTimeout(() => {
      if (this.isLoading()) {
        console.warn('Loading timeout - forcing loading state to false');
        this.isLoading.set(false);
        this.isGenerating.set(false);
        this.error.set({
          message: 'Loading timed out. Please check your internet connection and try again.',
          type: 'timeout'
        });
      }
    }, 30000);

    const savedState = this.storageService.getQuizState();
    if (savedState && savedState.quizDate !== currentDate) {
      this.storageService.clearQuizState();
    }

    const handleQuizResponse = (quiz: DailyQuiz | QuizError) => {
      this.clearTimers();
      this.isLoading.set(false);
      this.isGenerating.set(false);

      if ('type' in quiz && 'message' in quiz) {
        this.error.set(quiz);
        this.questions.set([]);
        return;
      }

      const dailyQuiz = quiz as DailyQuiz;
      if (dailyQuiz && dailyQuiz.questions && dailyQuiz.questions.length > 0) {
        this.error.set(null);
        this.questions.set(dailyQuiz.questions);
        this.quizCategory.set(dailyQuiz.category || '');

        if (savedState && savedState.quizDate === currentDate) {
          const safeIndex = Math.max(
            0,
            Math.min(savedState.currentQuestionIndex, dailyQuiz.questions.length - 1)
          );
          const restoredAnswers =
            Array.isArray(savedState.answers) && savedState.answers.length === dailyQuiz.questions.length
              ? savedState.answers
              : Array(dailyQuiz.questions.length).fill(-1);

          this.currentQuestionIndex.set(safeIndex);
          this.answers.set(restoredAnswers);

          // Restore feedback lock if the user already answered this question before refreshing
          const answeredChoice = restoredAnswers[safeIndex];
          if (answeredChoice !== undefined && answeredChoice !== -1) {
            this.selectedAnswer.set(answeredChoice);
            this.showFeedback.set(true);
          } else {
            this.selectedAnswer.set(null);
            this.showFeedback.set(false);
          }
        } else {
          this.currentQuestionIndex.set(0);
          this.answers.set(Array(dailyQuiz.questions.length).fill(-1));
          this.selectedAnswer.set(null);
          this.showFeedback.set(false);
        }
      } else {
        this.error.set({
          message: 'No quiz available for today. Please try again later.',
          type: 'not_found'
        });
        this.questions.set([]);
      }
    };

    const handleError = (error: unknown) => {
      this.clearTimers();
      console.error('Error loading quiz:', error);
      this.isLoading.set(false);
      this.isGenerating.set(false);
      this.error.set({
        message: 'Failed to load quiz. Please check your internet connection and try again.',
        type: 'network_error'
      });
      this.questions.set([]);
    };

    // Single initial Firestore read; switches UI to generating state only if fallback generation runs
    this.quizSub = this.quizService
      .getDailyQuizWithAutoGenerate(currentDate, () => this.isGenerating.set(true))
      .subscribe({
        next: handleQuizResponse,
        error: handleError
      });
  }

  selectAnswer(index: number): void {
    if (this.showFeedback()) return;

    this.selectedAnswer.set(index);
    this.showFeedback.set(true);

    const currentIndex = this.currentQuestionIndex();
    const newAnswers = [...this.answers()];
    newAnswers[currentIndex] = index;
    this.answers.set(newAnswers);

    this.saveState();
  }

  nextQuestion(): void {
    if (this.isLastQuestion()) {
      const score = this.answers().filter((ans, idx) =>
        ans === this.questions()[idx]?.correctAnswerIndex
      ).length;

      this.storageService.updateStats(score, this.quizDate());
      this.storageService.saveResultsData({
        quizDate: this.quizDate(),
        score,
        answers: this.answers(),
        questions: this.questions()
      });
      this.storageService.clearQuizState();
      this.router.navigate(['/results'], {
        state: {
          score,
          answers: this.answers(),
          questions: this.questions(),
          quizDate: this.quizDate()
        }
      });
    } else {
      this.currentQuestionIndex.set(this.currentQuestionIndex() + 1);
      this.selectedAnswer.set(null);
      this.showFeedback.set(false);
      this.saveState();
    }
  }

  saveState(): void {
    const state: QuizState = {
      quizDate: this.quizDate(),
      currentQuestionIndex: this.currentQuestionIndex(),
      answers: this.answers()
    };
    this.storageService.saveQuizState(state);
  }

  isCorrect(index: number): boolean {
    const question = this.currentQuestion();
    if (!question) return false;
    return index === question.correctAnswerIndex;
  }

  isSelected(index: number): boolean {
    return this.selectedAnswer() === index;
  }

  getCorrectAnswerText(): string {
    const question = this.currentQuestion();
    if (!question) return '';
    return question.options[question.correctAnswerIndex] || '';
  }
}

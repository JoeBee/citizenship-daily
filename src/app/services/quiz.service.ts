import { Injectable, inject } from '@angular/core';
import { Firestore, doc, getDoc, DocumentSnapshot } from '@angular/fire/firestore';
import { HttpClient } from '@angular/common/http';
import { Observable, of, throwError, from, Subscription } from 'rxjs';
import { map, catchError, timeout, switchMap } from 'rxjs/operators';
import { environment } from '../../environments/environment';

export interface Question {
  questionText: string;
  options: string[];
  correctAnswerIndex: number;
  category?: string;
  explanation?: string;
}

export interface DailyQuiz {
  questions: Question[];
  category?: string;
}

export interface QuizError {
  message: string;
  type: 'not_found' | 'generation_failed' | 'network_error' | 'timeout';
}

@Injectable({
  providedIn: 'root'
})
export class QuizService {
  private firestore = inject(Firestore);
  private http = inject(HttpClient);

  private readonly generateFunctionUrl = `https://us-central1-${environment.firebase.projectId}.cloudfunctions.net/generateQuizManually`;

  getDailyQuiz(date: string): Observable<DailyQuiz | null> {
    try {
      const docRef = doc(this.firestore, 'citizenshipDaily', date);
      return from(getDoc(docRef)).pipe(
        timeout(5000),
        map((docSnapshot: DocumentSnapshot) => {
          if (docSnapshot.exists()) {
            const data = docSnapshot.data();
            return {
              questions: data['questions'] as Question[],
              category: data['category'] as string | undefined
            };
          }
          return null;
        }),
        catchError(error => {
          console.error('Error loading quiz:', error);
          return of(null);
        })
      );
    } catch (error) {
      console.error('Firebase initialization error:', error);
      return of(null);
    }
  }

  getCurrentDateString(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  }

  /**
   * Generate questions for a specific date by calling the Cloud Function.
   */
  generateQuizForDate(date: string): Observable<boolean> {
    const url = `${this.generateFunctionUrl}?date=${encodeURIComponent(date)}`;
    return this.http.get<{ success: boolean; date: string; questionCount: number }>(url).pipe(
      timeout(10000),
      map(() => true),
      catchError(error => {
        console.error('Error generating quiz:', error);
        if (error.name === 'TimeoutError' || error.message?.includes('timeout')) {
          return throwError(() => ({
            message: 'Request timed out. Please check your internet connection and try again.',
            type: 'timeout' as const
          }));
        }
        if (error.status === 0 || error.message?.includes('CORS')) {
          return throwError(() => ({
            message: 'Cloud Function is not available. Please ensure Cloud Functions are deployed.',
            type: 'network_error' as const
          }));
        }
        return throwError(() => ({
          message: 'Failed to generate quiz. Please try again later.',
          type: 'generation_failed' as const
        }));
      })
    );
  }

  /**
   * Get daily quiz, generating it via Cloud Function if it does not yet exist.
   * Performs a single initial Firestore read and invokes onGenerating() only if generation is needed.
   */
  getDailyQuizWithAutoGenerate(
    date: string,
    onGenerating?: () => void
  ): Observable<DailyQuiz | QuizError> {
    return this.getDailyQuiz(date).pipe(
      switchMap(quiz => {
        if (quiz && quiz.questions && quiz.questions.length > 0) {
          return of(quiz);
        }
        onGenerating?.();
        return this.generateQuizForDate(date).pipe(
          switchMap(() => this.pollForQuiz(date, 5)),
          catchError((error: QuizError) => {
            console.error('Failed to generate quiz:', error);
            return of(error);
          })
        );
      }),
      catchError(error => {
        console.error('Error in getDailyQuizWithAutoGenerate:', error);
        return of({
          message: 'Failed to load quiz. Please check your internet connection and try again.',
          type: 'network_error' as const
        } as QuizError);
      })
    );
  }

  /**
   * Poll Firestore for quiz until it exists or max attempts reached, with proper teardown.
   */
  private pollForQuiz(date: string, maxAttempts: number): Observable<DailyQuiz | QuizError> {
    return new Observable<DailyQuiz | QuizError>(observer => {
      let attempts = 0;
      let timerId: ReturnType<typeof setTimeout> | null = null;
      let activeSub: Subscription | null = null;
      let unsubscribed = false;

      const poll = () => {
        if (unsubscribed) return;
        attempts++;
        activeSub = this.getDailyQuiz(date).subscribe({
          next: (quiz) => {
            if (unsubscribed) return;
            if (quiz && quiz.questions && quiz.questions.length > 0) {
              observer.next(quiz);
              observer.complete();
            } else if (attempts < maxAttempts) {
              timerId = setTimeout(poll, 1000);
            } else {
              console.warn(`Quiz not found after ${maxAttempts} attempts`);
              observer.next({
                message: 'Quiz was generated but could not be loaded. Please refresh the page and try again.',
                type: 'not_found' as const
              } as QuizError);
              observer.complete();
            }
          },
          error: () => {
            if (unsubscribed) return;
            if (attempts < maxAttempts) {
              timerId = setTimeout(poll, 1000);
            } else {
              observer.next({
                message: 'Failed to load quiz after generation. Please check your internet connection and try again.',
                type: 'network_error' as const
              } as QuizError);
              observer.complete();
            }
          }
        });
      };

      timerId = setTimeout(poll, 1500);

      return () => {
        unsubscribed = true;
        if (timerId !== null) clearTimeout(timerId);
        activeSub?.unsubscribe();
      };
    });
  }
}

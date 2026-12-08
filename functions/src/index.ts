import { onSchedule } from "firebase-functions/v2/scheduler";
import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { generateDailyQuestions, Question } from "./question-bank";

// Initialize Firebase Admin
if (!getApps().length) {
  initializeApp();
}
const db = getFirestore();

/**
 * Returns today's date in YYYY-MM-DD format using America/New_York timezone.
 */
function getTodayNycDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Validates that a YYYY-MM-DD string represents an actual calendar date.
 */
function isValidDateString(dateStr: string): boolean {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function getPrimaryCategory(questions: Question[]): string {
  const categoryCounts = new Map<string, number>();
  questions.forEach((q) => {
    categoryCounts.set(q.category, (categoryCounts.get(q.category) || 0) + 1);
  });
  let primaryCategory = "";
  let maxCount = 0;
  categoryCounts.forEach((count, category) => {
    if (count > maxCount) {
      maxCount = count;
      primaryCategory = category;
    }
  });
  return primaryCategory;
}

function buildQuizDocument(dateString: string, questions: Question[], manuallyGenerated = false) {
  return {
    questions: questions.map((q) => ({
      questionText: q.questionText,
      options: q.options,
      correctAnswerIndex: q.correctAnswerIndex,
      category: q.category,
      explanation: q.explanation,
    })),
    generatedAt: FieldValue.serverTimestamp(),
    date: dateString,
    category: getPrimaryCategory(questions),
    ...(manuallyGenerated ? { manuallyGenerated: true } : {}),
  };
}

/**
 * Scheduled Cloud Function that runs daily at midnight NYC time (America/New_York)
 * Generates 5 questions for the current day and saves them to Firestore.
 */
export const generateDailyQuiz = onSchedule(
  {
    schedule: "every day 00:00",
    timeZone: "America/New_York",
  },
  async () => {
    const dateString = getTodayNycDateString();
    logger.info(`Generating daily quiz for ${dateString} (NYC time)`);

    try {
      const docRef = db.collection("citizenshipDaily").doc(dateString);
      const docSnapshot = await docRef.get();

      if (docSnapshot.exists) {
        logger.info(`Quiz for ${dateString} already exists, skipping generation`);
        return;
      }

      const questions = generateDailyQuestions(dateString);
      await docRef.set(buildQuizDocument(dateString, questions));

      logger.info(`Successfully generated quiz for ${dateString} with ${questions.length} questions`);
    } catch (error) {
      logger.error(`Error generating quiz for ${dateString}:`, error);
      throw error;
    }
  }
);

/**
 * HTTP-triggered fallback function to generate today's quiz on demand if not yet created.
 * Restricted to today's NYC date with no public overwrite to prevent unauthorized writes.
 */
export const generateQuizManually = onRequest(
  {
    cors: true,
  },
  async (req, res) => {
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Origin", "*");
      res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type");
      res.status(204).send("");
      return;
    }

    if (req.method !== "GET" && req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    res.set("Access-Control-Allow-Origin", "*");

    const todayDateString = getTodayNycDateString();
    let dateString = todayDateString;

    if (req.query.date && typeof req.query.date === "string") {
      if (!isValidDateString(req.query.date)) {
        res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD" });
        return;
      }
      if (req.query.date !== todayDateString) {
        res.status(403).json({ error: "Quiz generation is only permitted for today's date" });
        return;
      }
      dateString = req.query.date;
    }

    logger.info(`Ensuring daily quiz exists for ${dateString}`);

    try {
      const docRef = db.collection("citizenshipDaily").doc(dateString);
      const docSnapshot = await docRef.get();

      if (docSnapshot.exists) {
        logger.info(`Quiz for ${dateString} already exists`);
        res.json({
          success: true,
          date: dateString,
          questionCount: docSnapshot.data()?.questions?.length || 0,
          message: `Quiz already exists for ${dateString}`,
          alreadyExists: true,
        });
        return;
      }

      const questions = generateDailyQuestions(dateString);
      await docRef.set(buildQuizDocument(dateString, questions, true));

      logger.info(`Successfully generated quiz for ${dateString}`);

      res.json({
        success: true,
        date: dateString,
        questionCount: questions.length,
        message: `Quiz generated for ${dateString}`,
      });
    } catch (error) {
      logger.error(`Error generating quiz for ${dateString}:`, error);
      res.status(500).json({
        error: "Failed to generate quiz",
      });
    }
  }
);

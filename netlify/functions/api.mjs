import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { detectShiftLabel, gradeSubmission } from './lib/grading.mjs';
import {
  getStorageMode,
  getPaperCompletionStats,
  createAttempt,
  getAttemptById,
  updateAttempt,
  deleteAttempt,
  listAttemptsSummary,
  addViolation,
  getViolationsForAttempt,
} from './lib/storage.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getAdminPin() {
  return String(process.env.ADMIN_PIN || '2468');
}

function getMaxViolations() {
  return Number(process.env.MAX_VIOLATIONS || 3);
}

function resolvePapersDir() {
  const candidates = [
    path.join(__dirname, 'papers'),
    path.resolve(process.cwd(), 'netlify', 'functions', 'papers'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function loadAllPapers() {
  const dir = resolvePapersDir();
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const papers = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      papers.push(JSON.parse(raw));
    } catch (err) {
      console.error(`Failed to parse ${file}:`, err.message);
    }
  }
  return papers.sort((a, b) => (a.day || 0) - (b.day || 0));
}

function getPaperById(paperId) {
  return loadAllPapers().find((p) => p.id === paperId) || null;
}

function summarizePaper(paper) {
  const subjects = {};
  for (const q of paper.questions) {
    subjects[q.subject] = (subjects[q.subject] || 0) + 1;
  }
  return {
    id: paper.id,
    day: paper.day,
    title: paper.title,
    examType: paper.examType,
    shiftRecommended: paper.shiftRecommended,
    durationMinutes: paper.durationMinutes,
    marking: paper.marking,
    totalQuestions: paper.questions.length,
    subjects,
    chapters: paper.chapters,
  };
}

function sanitizePaperForStudent(paper) {
  return {
    id: paper.id,
    day: paper.day,
    title: paper.title,
    examType: paper.examType,
    shiftRecommended: paper.shiftRecommended,
    durationMinutes: paper.durationMinutes,
    marking: paper.marking,
    totalQuestions: paper.questions.length,
    chapters: paper.chapters,
    maxViolations: getMaxViolations(),
    questions: paper.questions.map((q) => ({
      qNo: q.qNo,
      subject: q.subject,
      chapter: q.chapter,
      text: q.text,
      options: q.options,
    })),
  };
}

function isValidAdminPin(provided) {
  const expected = getAdminPin();
  const pinStr = String(provided || '');
  if (pinStr.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(pinStr), Buffer.from(expected));
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizePath(urlPathname) {
  let p = urlPathname;
  if (p.startsWith('/.netlify/functions/api')) {
    p = p.slice('/.netlify/functions/api'.length) || '/';
  } else if (p.startsWith('/api')) {
    p = p.slice('/api'.length) || '/';
  }
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

export default async function handler(req) {
  try {
    const url = new URL(req.url);
    const route = normalizePath(url.pathname);
    const method = req.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }

    // Health
    if (method === 'GET' && route === '/health') {
      return jsonResponse({
        ok: true,
        storage: getStorageMode(),
        papersLoaded: loadAllPapers().length,
        time: new Date().toISOString(),
      });
    }

    // List papers
    if (method === 'GET' && route === '/papers') {
      const papers = loadAllPapers().map(summarizePaper);
      const statsMap = await getPaperCompletionStats();
      return jsonResponse({
        papers: papers.map((p) => ({
          ...p,
          attemptsCount: statsMap[p.id]?.attemptsCount || 0,
          bestScore: statsMap[p.id]?.bestScore ?? null,
        })),
        maxViolations: getMaxViolations(),
        storage: getStorageMode(),
      });
    }

    // Get sanitized paper for student (NEVER returns answers, solutions, or level tags)
    const paperMatch = route.match(/^\/papers\/([^/]+)$/);
    if (method === 'GET' && paperMatch) {
      const paper = getPaperById(decodeURIComponent(paperMatch[1]));
      if (!paper) return jsonResponse({ error: 'Paper not found' }, 404);
      return jsonResponse({ paper: sanitizePaperForStudent(paper) });
    }

    // Start attempt
    if (method === 'POST' && route === '/attempts/start') {
      const body = await req.json().catch(() => ({}));
      const paper = getPaperById(String(body.paperId || ''));
      if (!paper) return jsonResponse({ error: 'Paper not found' }, 404);

      const studentName = String(body.studentName || 'Student').trim().slice(0, 60) || 'Student';
      const attemptId = crypto.randomUUID();
      const now = new Date();
      const shiftLabel = detectShiftLabel(now);

      await createAttempt({
        id: attemptId,
        paper_id: paper.id,
        paper_title: paper.title,
        day_number: paper.day || 1,
        exam_type: paper.examType || 'TS EAMCET',
        student_name: studentName,
        shift_label: shiftLabel,
        started_at: now.toISOString(),
        submitted_at: null,
        duration_minutes: paper.durationMinutes || 60,
        time_taken_sec: 0,
        status: 'in_progress',
        auto_submit_reason: null,
        score: 0,
        max_score: 0,
        right_count: 0,
        wrong_count: 0,
        unattempted_count: 0,
        true_score: 0,
        lucky_score: 0,
        simulated_mains_score: 0,
        violation_count: 0,
        answers_json: null,
        analytics_json: null,
      });

      return jsonResponse(
        {
          attemptId,
          startedAt: now.toISOString(),
          shiftLabel,
          maxViolations: getMaxViolations(),
        },
        201
      );
    }

    // Log violation strike
    const violationMatch = route.match(/^\/attempts\/([^/]+)\/violation$/);
    if (method === 'POST' && violationMatch) {
      const attemptId = decodeURIComponent(violationMatch[1]);
      const attempt = await getAttemptById(attemptId);
      if (!attempt) return jsonResponse({ error: 'Attempt not found' }, 404);

      const maxV = getMaxViolations();
      if (attempt.status !== 'in_progress') {
        return jsonResponse({ violationCount: attempt.violation_count, maxViolations: maxV });
      }

      const body = await req.json().catch(() => ({}));
      const type = String(body.type || 'tab-switch').slice(0, 40);
      const detail = String(body.detail || '').slice(0, 200);
      const questionNo = body.questionNo ? Number(body.questionNo) : null;
      const occurredAt = new Date().toISOString();

      await addViolation({
        attempt_id: attemptId,
        type,
        detail,
        question_no: questionNo,
        occurred_at: occurredAt,
      });

      const newCount = Number(attempt.violation_count || 0) + 1;
      await updateAttempt(attemptId, { violation_count: newCount });

      return jsonResponse({
        violationCount: newCount,
        maxViolations: maxV,
        shouldAutoSubmit: newCount >= maxV,
      });
    }

    // Submit attempt (server-side grading; returns ONLY score + right/wrong counts to student)
    const submitMatch = route.match(/^\/attempts\/([^/]+)\/submit$/);
    if (method === 'POST' && submitMatch) {
      const attemptId = decodeURIComponent(submitMatch[1]);
      const attempt = await getAttemptById(attemptId);
      if (!attempt) return jsonResponse({ error: 'Attempt not found' }, 404);

      const paper = getPaperById(attempt.paper_id);
      if (!paper) return jsonResponse({ error: 'Paper not found' }, 404);

      if (attempt.status === 'submitted') {
        const saved = attempt.analytics_json || {};
        return jsonResponse({
          attemptId,
          paperTitle: attempt.paper_title,
          score: Number(attempt.score),
          maxScore: Number(attempt.max_score),
          rightCount: attempt.right_count,
          wrongCount: attempt.wrong_count,
          unattemptedCount: attempt.unattempted_count,
          timeTakenSec: attempt.time_taken_sec,
          violationCount: attempt.violation_count,
          autoSubmitReason: attempt.auto_submit_reason,
          subjectSummary: saved.studentSubjectSummary || {},
          questionOutcomes: saved.questionOutcomes || [],
        });
      }

      const body = await req.json().catch(() => ({}));
      const responses = body.responses && typeof body.responses === 'object' ? body.responses : {};
      const timeMap = body.timeSpent && typeof body.timeSpent === 'object' ? body.timeSpent : {};
      const autoSubmitReason = body.autoSubmitReason ? String(body.autoSubmitReason).slice(0, 60) : null;

      const submittedAt = new Date();
      const startedAt = new Date(attempt.started_at);
      const timeTakenSec = Math.max(1, Math.round((submittedAt.getTime() - startedAt.getTime()) / 1000));

      const graded = gradeSubmission(paper, responses, timeMap);

      await updateAttempt(attemptId, {
        submitted_at: submittedAt.toISOString(),
        time_taken_sec: timeTakenSec,
        status: 'submitted',
        auto_submit_reason: autoSubmitReason,
        score: graded.score,
        max_score: graded.maxScore,
        right_count: graded.rightCount,
        wrong_count: graded.wrongCount,
        unattempted_count: graded.unattemptedCount,
        true_score: graded.trueScore,
        lucky_score: graded.luckyScore,
        simulated_mains_score: graded.simulatedMainsScore,
        answers_json: graded.detailedItems,
        analytics_json: graded.analytics,
      });

      // Student receives ONLY score, right/wrong/unattempted counts, and right/wrong status per Q (NO solutions or keys)
      return jsonResponse({
        attemptId,
        paperTitle: attempt.paper_title,
        score: graded.score,
        maxScore: graded.maxScore,
        rightCount: graded.rightCount,
        wrongCount: graded.wrongCount,
        unattemptedCount: graded.unattemptedCount,
        timeTakenSec,
        violationCount: attempt.violation_count,
        autoSubmitReason,
        subjectSummary: graded.studentSubjectSummary,
        questionOutcomes: graded.questionOutcomes,
      });
    }

    // ==================== ADMIN ENDPOINTS (4-DIGIT PIN) ====================
    if (method === 'POST' && route === '/admin/auth') {
      const body = await req.json().catch(() => ({}));
      if (!isValidAdminPin(body.pin)) {
        return jsonResponse({ error: 'Invalid PIN' }, 401);
      }
      return jsonResponse({ ok: true, storage: getStorageMode() });
    }

    if (route.startsWith('/admin/')) {
      const pinHeader = req.headers.get('x-admin-pin') || '';
      if (!isValidAdminPin(pinHeader)) {
        return jsonResponse({ error: 'Admin PIN required' }, 401);
      }

      if (method === 'GET' && route === '/admin/attempts') {
        const attempts = await listAttemptsSummary();
        return jsonResponse({ attempts, storage: getStorageMode() });
      }

      const adminAttemptMatch = route.match(/^\/admin\/attempts\/([^/]+)$/);
      if (method === 'GET' && adminAttemptMatch) {
        const attemptId = decodeURIComponent(adminAttemptMatch[1]);
        const attempt = await getAttemptById(attemptId);
        if (!attempt) return jsonResponse({ error: 'Attempt not found' }, 404);
        const violations = await getViolationsForAttempt(attemptId);

        return jsonResponse({
          attempt: {
            id: attempt.id,
            paperId: attempt.paper_id,
            paperTitle: attempt.paper_title,
            dayNumber: attempt.day_number,
            examType: attempt.exam_type,
            studentName: attempt.student_name,
            shiftLabel: attempt.shift_label,
            startedAt: attempt.started_at,
            submittedAt: attempt.submitted_at,
            durationMinutes: attempt.duration_minutes,
            timeTakenSec: attempt.time_taken_sec,
            status: attempt.status,
            autoSubmitReason: attempt.auto_submit_reason,
            score: Number(attempt.score),
            maxScore: Number(attempt.max_score),
            rightCount: attempt.right_count,
            wrongCount: attempt.wrong_count,
            unattemptedCount: attempt.unattempted_count,
            trueScore: Number(attempt.true_score),
            luckyScore: Number(attempt.lucky_score),
            simulatedMainsScore: Number(attempt.simulated_mains_score),
            violationCount: attempt.violation_count,
          },
          analytics: attempt.analytics_json || {},
          items: attempt.answers_json || [],
          violations,
        });
      }

      if (method === 'DELETE' && adminAttemptMatch) {
        const attemptId = decodeURIComponent(adminAttemptMatch[1]);
        await deleteAttempt(attemptId);
        return jsonResponse({ ok: true });
      }

      const keyMatch = route.match(/^\/admin\/papers\/([^/]+)\/key$/);
      if (method === 'GET' && keyMatch) {
        const paper = getPaperById(decodeURIComponent(keyMatch[1]));
        if (!paper) return jsonResponse({ error: 'Paper not found' }, 404);
        return jsonResponse({ paper });
      }
    }

    return jsonResponse({ error: 'Not Found' }, 404);
  } catch (err) {
    console.error('API Error:', err);
    return jsonResponse({ error: err.message || 'Internal Server Error' }, 500);
  }
}

export function detectShiftLabel(date = new Date()) {
  // Convert to IST (UTC+5:30) so Netlify (UTC) logs accurate Indian exam shifts
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const hour = ist.getUTCHours();
  const min = ist.getUTCMinutes();
  if (hour >= 8 && hour < 13) return 'Morning (09:00–12:00 IST)';
  if (hour >= 13 && hour < 18) return 'Afternoon (14:00–17:00 IST)';
  return `Off-Slot (${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')} IST)`;
}

export function gradeSubmission(paper, responsesMap = {}, timeMap = {}) {
  const pos = Number(paper.marking?.correct ?? 1);
  const neg = Number(paper.marking?.wrong ?? 0);

  let score = 0;
  let rightCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  let trueScore = 0;
  let luckyScore = 0;
  let simulatedMainsScore = 0;

  const subjectStats = {};
  const chapterStats = {};
  const levelStats = {
    0: { total: 0, right: 0, wrong: 0, unattempted: 0 },
    1: { total: 0, right: 0, wrong: 0, unattempted: 0 },
    2: { total: 0, right: 0, wrong: 0, unattempted: 0 },
  };

  const questionOutcomes = [];
  const detailedItems = [];

  for (const q of paper.questions) {
    const key = String(q.qNo);
    const resp = responsesMap[key] || {};
    const selected = typeof resp.selected === 'number' ? resp.selected : null;
    const guessed = Boolean(resp.guessed);
    const timeSpentSec = Math.max(0, Math.round(Number(timeMap[key] ?? resp.timeSpentSec ?? 0)));

    if (!subjectStats[q.subject]) {
      subjectStats[q.subject] = { total: 0, right: 0, wrong: 0, unattempted: 0, score: 0, timeSec: 0 };
    }
    if (!chapterStats[q.chapter]) {
      chapterStats[q.chapter] = { subject: q.subject, total: 0, right: 0, wrong: 0, unattempted: 0, timeSec: 0 };
    }
    const lvl = q.level ?? 0;
    if (!levelStats[lvl]) {
      levelStats[lvl] = { total: 0, right: 0, wrong: 0, unattempted: 0 };
    }

    subjectStats[q.subject].total += 1;
    subjectStats[q.subject].timeSec += timeSpentSec;
    chapterStats[q.chapter].total += 1;
    chapterStats[q.chapter].timeSec += timeSpentSec;
    levelStats[lvl].total += 1;

    let status = 'unattempted';
    if (selected === null || selected === undefined) {
      unattemptedCount += 1;
      subjectStats[q.subject].unattempted += 1;
      chapterStats[q.chapter].unattempted += 1;
      levelStats[lvl].unattempted += 1;
    } else if (selected === q.answer) {
      status = 'right';
      rightCount += 1;
      score += pos;
      simulatedMainsScore += 4;
      subjectStats[q.subject].right += 1;
      subjectStats[q.subject].score += pos;
      chapterStats[q.chapter].right += 1;
      levelStats[lvl].right += 1;
      if (guessed) {
        luckyScore += pos;
      } else {
        trueScore += pos;
      }
    } else {
      status = 'wrong';
      wrongCount += 1;
      score += neg;
      simulatedMainsScore -= 1;
      subjectStats[q.subject].wrong += 1;
      subjectStats[q.subject].score += neg;
      chapterStats[q.chapter].wrong += 1;
      levelStats[lvl].wrong += 1;
    }

    questionOutcomes.push({
      qNo: q.qNo,
      subject: q.subject,
      status,
    });

    detailedItems.push({
      qNo: q.qNo,
      subject: q.subject,
      chapter: q.chapter,
      level: lvl,
      text: q.text,
      options: q.options,
      selected,
      correctAnswer: q.answer,
      status,
      guessed,
      timeSpentSec,
      formula: q.formula || '',
      solution: q.solution || '',
    });
  }

  const maxScore = paper.questions.length * pos;
  const timeSinks = detailedItems
    .filter((i) => i.status === 'wrong' || i.status === 'unattempted')
    .sort((a, b) => b.timeSpentSec - a.timeSpentSec)
    .slice(0, 8)
    .map((i) => ({
      qNo: i.qNo,
      subject: i.subject,
      chapter: i.chapter,
      level: i.level,
      status: i.status,
      timeSpentSec: i.timeSpentSec,
    }));

  const studentSubjectSummary = {};
  for (const [subj, st] of Object.entries(subjectStats)) {
    studentSubjectSummary[subj] = {
      total: st.total,
      right: st.right,
      wrong: st.wrong,
      unattempted: st.unattempted,
    };
  }

  return {
    score,
    maxScore,
    rightCount,
    wrongCount,
    unattemptedCount,
    trueScore,
    luckyScore,
    simulatedMainsScore,
    analytics: {
      subjectStats,
      chapterStats,
      levelStats,
      timeSinks,
      studentSubjectSummary,
      questionOutcomes,
    },
    questionOutcomes,
    studentSubjectSummary,
    detailedItems,
  };
}

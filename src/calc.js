/**
 * NSU CGPA Calculator — Pure Calculation Engine
 *
 * Strictly decoupled from the DOM and UI state.
 * All policy assumptions are explicit parameters rather than hidden constants.
 * Grading scale follows the 4.00 scale documented in the project workbook:
 * A (4.0) through D (1.0) and F (0.0). Non-numeric markers (I, W, R) are not
 * treated as 0.0 automatically because their policy treatment varies.
 */

export const GRADE_SCALE = Object.freeze({
  A: 4.0,
  'A-': 3.7,
  'B+': 3.3,
  B: 3.0,
  'B-': 2.7,
  'C+': 2.3,
  C: 2.0,
  'C-': 1.7,
  'D+': 1.3,
  D: 1.0,
  F: 0.0,
});

export const GRADE_OPTIONS = Object.freeze([
  { label: 'A (4.0)', value: 'A', points: 4.0 },
  { label: 'A- (3.7)', value: 'A-', points: 3.7 },
  { label: 'B+ (3.3)', value: 'B+', points: 3.3 },
  { label: 'B (3.0)', value: 'B', points: 3.0 },
  { label: 'B- (2.7)', value: 'B-', points: 2.7 },
  { label: 'C+ (2.3)', value: 'C+', points: 2.3 },
  { label: 'C (2.0)', value: 'C', points: 2.0 },
  { label: 'C- (1.7)', value: 'C-', points: 1.7 },
  { label: 'D+ (1.3)', value: 'D+', points: 1.3 },
  { label: 'D (1.0)', value: 'D', points: 1.0 },
  { label: 'F (0.0)', value: 'F', points: 0.0 },
]);

export const RETAKE_POLICIES = Object.freeze({
  REPLACEMENT: 'replacement',
  BOTH: 'both',
});

const EPSILON = 1e-9;

export function isValidGrade(grade) {
  return typeof grade === 'string' && Object.prototype.hasOwnProperty.call(GRADE_SCALE, grade);
}

export function getGradePoint(grade) {
  if (!isValidGrade(grade)) return null;
  return GRADE_SCALE[grade];
}

export function toNumber(value) {
  if (value === '' || value === null || value === undefined) return NaN;
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

export function calculateGradePoints(credits, grade) {
  const c = toNumber(credits);
  const gp = getGradePoint(grade);
  if (!Number.isFinite(c) || c <= 0 || gp === null) return null;
  return roundFloat(c * gp);
}

function roundFloat(num) {
  return Math.round((num + Number.EPSILON) * 1e6) / 1e6;
}

export function formatCGPA(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

/**
 * Calculates the baseline historical record from either:
 * - entryMode: 'detailed' (list of attempts)
 * - entryMode: 'quick' (summaryCGPA + countedCredits)
 */
export function calculateHistoricalRecord(record) {
  const warnings = [];
  const errors = [];
  const mode = record?.entryMode === 'quick' ? 'quick' : 'detailed';

  if (mode === 'quick') {
    const cgpaRaw = record?.summaryCGPA;
    const creditsRaw = record?.countedCredits;
    const credits = toNumber(creditsRaw);
    const hasCredits = creditsRaw !== '' && creditsRaw !== null && creditsRaw !== undefined;

    if (!hasCredits || !Number.isFinite(credits) || credits < 0) {
      errors.push('Enter a valid non-negative number for counted credits (use 0 if you are a first-semester student).');
      return {
        mode,
        countedCredits: 0,
        gradePoints: 0,
        cgpa: null,
        valid: false,
        errors,
        warnings,
      };
    }

    if (credits === 0) {
      return {
        mode,
        countedCredits: 0,
        gradePoints: 0,
        cgpa: null,
        valid: true,
        errors,
        warnings: ['Starting with 0 previous credits (first-semester projection).'],
      };
    }

    const cgpa = toNumber(cgpaRaw);
    if (cgpaRaw === '' || cgpaRaw === null || cgpaRaw === undefined || !Number.isFinite(cgpa)) {
      errors.push('Enter your current CGPA (0.00 to 4.00).');
      return {
        mode,
        countedCredits: credits,
        gradePoints: 0,
        cgpa: null,
        valid: false,
        errors,
        warnings,
      };
    }

    if (cgpa < 0 || cgpa > 4) {
      errors.push('Current CGPA must be between 0.00 and 4.00.');
      return {
        mode,
        countedCredits: credits,
        gradePoints: 0,
        cgpa: null,
        valid: false,
        errors,
        warnings,
      };
    }

    const gradePoints = roundFloat(cgpa * credits);
    warnings.push(
      'Quick entry estimates starting grade points as CGPA × counted credits. Rounded summary CGPAs may introduce a small difference.'
    );

    return {
      mode,
      countedCredits: roundFloat(credits),
      gradePoints,
      cgpa: roundFloat(cgpa),
      valid: true,
      errors,
      warnings,
    };
  }

  // Detailed mode
  const attempts = Array.isArray(record?.attempts) ? record.attempts : [];
  let totalCredits = 0;
  let totalPoints = 0;
  const codeCounts = new Map();

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    const rowLabel = attempt.courseCode?.trim() || `Previous course #${i + 1}`;
    const c = toNumber(attempt.credits);
    const hasGrade = attempt.grade !== '' && attempt.grade !== null && attempt.grade !== undefined;

    if (!Number.isFinite(c) || c <= 0) {
      errors.push(`${rowLabel}: enter positive credits (e.g., 1, 2, 3, or 4).`);
      continue;
    }

    if (!hasGrade || !isValidGrade(attempt.grade)) {
      errors.push(`${rowLabel}: select an original grade.`);
      continue;
    }

    const normalizedCode = (attempt.courseCode || '').trim().toUpperCase();
    if (normalizedCode) {
      codeCounts.set(normalizedCode, (codeCounts.get(normalizedCode) || 0) + 1);
    }

    totalCredits += c;
    totalPoints += c * GRADE_SCALE[attempt.grade];
  }

  for (const [code, count] of codeCounts.entries()) {
    if (count > 1) {
      warnings.push(
        `Course code "${code}" appears ${count} times in your previous record. All listed rows are counted here; confirm whether they reflect prior attempts.`
      );
    }
  }

  const countedCredits = roundFloat(totalCredits);
  const gradePoints = roundFloat(totalPoints);
  const cgpa = countedCredits > 0 ? roundFloat(gradePoints / countedCredits) : null;

  return {
    mode,
    countedCredits,
    gradePoints,
    cgpa,
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Applies a single planned course (new or retake) to a running total.
 * Does not mutate inputs.
 */
export function applyPlannedCourse(state, plannedCourse, policy, attemptsById, mode) {
  const expectedPoints = getGradePoint(plannedCourse.expectedGrade);
  const label = plannedCourse.courseCode?.trim() || (plannedCourse.type === 'retake' ? 'Retake' : 'New course');

  if (plannedCourse.type === 'retake') {
    let credits = NaN;
    let oldGrade = null;
    let oldCode = '';

    if (mode === 'detailed') {
      const linked = attemptsById.get(plannedCourse.linkedAttemptId);
      if (!linked) {
        return {
          ok: false,
          error: `${label}: select a previous course attempt to retake.`,
          state,
          delta: null,
        };
      }
      credits = toNumber(linked.credits);
      oldGrade = linked.grade;
      oldCode = linked.courseCode?.trim() || 'Previous course';
    } else {
      credits = toNumber(plannedCourse.credits);
      oldGrade = plannedCourse.originalGrade;
      oldCode = plannedCourse.courseCode?.trim() || 'Retake course';
    }

    if (!Number.isFinite(credits) || credits <= 0) {
      return { ok: false, error: `${oldCode}: credits must be positive.`, state, delta: null };
    }
    if (!isValidGrade(oldGrade)) {
      return { ok: false, error: `${oldCode}: select the original grade for the retake.`, state, delta: null };
    }
    if (expectedPoints === null) {
      return { ok: false, error: `${oldCode}: select an expected grade.`, state, delta: null };
    }

    const oldPoints = roundFloat(credits * GRADE_SCALE[oldGrade]);
    const newPoints = roundFloat(credits * expectedPoints);

    if (policy === RETAKE_POLICIES.REPLACEMENT) {
      const nextPoints = roundFloat(state.gradePoints - oldPoints + newPoints);
      const nextCredits = roundFloat(state.countedCredits);
      return {
        ok: true,
        state: { gradePoints: nextPoints, countedCredits: nextCredits },
        delta: {
          type: 'retake',
          policy,
          label: oldCode,
          credits,
          oldGrade,
          newGrade: plannedCourse.expectedGrade,
          removedPoints: oldPoints,
          addedPoints: newPoints,
          netPointChange: roundFloat(newPoints - oldPoints),
          addedCredits: 0,
          semesterPoints: newPoints,
          semesterCredits: credits,
          isLowerGrade: expectedPoints < GRADE_SCALE[oldGrade],
        },
      };
    }

    // Both attempts count
    const nextPoints = roundFloat(state.gradePoints + newPoints);
    const nextCredits = roundFloat(state.countedCredits + credits);
    return {
      ok: true,
      state: { gradePoints: nextPoints, countedCredits: nextCredits },
      delta: {
        type: 'retake',
        policy,
        label: oldCode,
        credits,
        oldGrade,
        newGrade: plannedCourse.expectedGrade,
        removedPoints: 0,
        addedPoints: newPoints,
        netPointChange: newPoints,
        addedCredits: credits,
        semesterPoints: newPoints,
        semesterCredits: credits,
        isLowerGrade: expectedPoints < GRADE_SCALE[oldGrade],
      },
    };
  }

  // New course
  const credits = toNumber(plannedCourse.credits);
  if (!Number.isFinite(credits) || credits <= 0) {
    return { ok: false, error: `${label}: enter positive credits.`, state, delta: null };
  }
  if (expectedPoints === null) {
    return { ok: false, error: `${label}: select an expected grade.`, state, delta: null };
  }

  const addedPoints = roundFloat(credits * expectedPoints);
  return {
    ok: true,
    state: {
      gradePoints: roundFloat(state.gradePoints + addedPoints),
      countedCredits: roundFloat(state.countedCredits + credits),
    },
    delta: {
      type: 'new',
      policy,
      label,
      credits,
      oldGrade: null,
      newGrade: plannedCourse.expectedGrade,
      removedPoints: 0,
      addedPoints,
      netPointChange: addedPoints,
      addedCredits: credits,
      semesterPoints: addedPoints,
      semesterCredits: credits,
      isLowerGrade: false,
    },
  };
}

/**
 * Evaluates target status explicitly using >= ("at least target").
 */
export function getTargetGap(projectedCGPA, target, strictAbove = false) {
  const t = toNumber(target);
  if (target === '' || target === null || target === undefined || !Number.isFinite(t)) {
    return { hasTarget: false, valid: true, target: null, diff: null, reached: null, label: 'No target set' };
  }
  if (t < 0 || t > 4) {
    return {
      hasTarget: true,
      valid: false,
      target: t,
      diff: null,
      reached: null,
      label: 'Target CGPA must be between 0.00 and 4.00',
    };
  }
  if (projectedCGPA === null || !Number.isFinite(projectedCGPA)) {
    return {
      hasTarget: true,
      valid: true,
      target: roundFloat(t),
      diff: null,
      reached: null,
      label: 'Enter a valid academic record to compare against your target',
    };
  }

  const diff = roundFloat(projectedCGPA - t);
  const reached = strictAbove ? projectedCGPA > t + EPSILON : projectedCGPA + EPSILON >= t;

  let label;
  if (Math.abs(diff) <= 1e-6) {
    label = strictAbove
      ? `Right at ${t.toFixed(2)} (strictly above target not met)`
      : `Target exactly met (${t.toFixed(2)}) under selected assumptions`;
  } else if (reached) {
    label = `Target reached (+${diff.toFixed(2)} above ${t.toFixed(2)}) under selected assumptions`;
  } else {
    label = `${Math.abs(diff).toFixed(2)} below target ${t.toFixed(2)} under selected assumptions`;
  }

  return {
    hasTarget: true,
    valid: true,
    target: roundFloat(t),
    diff,
    reached,
    label,
  };
}

/**
 * Calculates how many additional new credits at a given assumed grade
 * would be needed to reach targetCGPA from the current projected state.
 */
export function calculateCreditsNeededForTarget(currentPoints, currentCredits, targetCGPA, assumedGrade) {
  const gp = getGradePoint(assumedGrade);
  const target = toNumber(targetCGPA);

  if (gp === null || !Number.isFinite(target) || target < 0 || target > 4) {
    return { possible: false, credits: null, reason: 'Invalid target or grade.' };
  }
  if (!Number.isFinite(currentCredits) || currentCredits < 0 || !Number.isFinite(currentPoints)) {
    return { possible: false, credits: null, reason: 'Invalid current academic record.' };
  }

  if (currentCredits > 0 && currentPoints / currentCredits + EPSILON >= target) {
    return { possible: true, alreadyMet: true, credits: 0, reason: 'Target already reached.' };
  }

  if (gp <= target) {
    return {
      possible: false,
      credits: null,
      reason: `An assumed grade of ${assumedGrade} (${gp.toFixed(1)}) cannot raise your CGPA to ${target.toFixed(2)}. Choose a higher grade.`,
    };
  }

  const needed = (target * currentCredits - currentPoints) / (gp - target);
  if (needed <= 0) {
    return { possible: true, alreadyMet: true, credits: 0, reason: 'Target already reached.' };
  }

  const roundedCredits = Math.ceil(needed);
  return {
    possible: true,
    alreadyMet: false,
    exactCredits: roundFloat(needed),
    credits: roundedCredits,
    reason: `At least ${roundedCredits} new credits of ${assumedGrade} (${gp.toFixed(1)}) — exact: ${needed.toFixed(2)} credits.`,
  };
}

/**
 * Full scenario calculation combining historical record, planned courses,
 * retake policy, and target CGPA.
 */
export function calculateScenario(record, plannedCourses = [], target = 2.0, policy = RETAKE_POLICIES.REPLACEMENT) {
  const activePolicy = policy === RETAKE_POLICIES.BOTH ? RETAKE_POLICIES.BOTH : RETAKE_POLICIES.REPLACEMENT;
  const historical = calculateHistoricalRecord(record);
  const warnings = [...historical.warnings];
  const errors = [...historical.errors];
  const deltas = [];

  const attemptsById = new Map();
  if (historical.mode === 'detailed' && Array.isArray(record?.attempts)) {
    for (const attempt of record.attempts) {
      if (attempt.id) attemptsById.set(attempt.id, attempt);
    }
  }

  let running = {
    gradePoints: historical.gradePoints,
    countedCredits: historical.countedCredits,
  };

  let addedPoints = 0;
  let removedPoints = 0;
  let semesterPoints = 0;
  let semesterCredits = 0;
  let addedCredits = 0;
  let quickRetakeTotalCredits = 0;

  const seenRetakeIds = new Set();

  for (let i = 0; i < plannedCourses.length; i += 1) {
    const course = plannedCourses[i];

    if (course.type === 'retake' && historical.mode === 'detailed' && course.linkedAttemptId) {
      if (seenRetakeIds.has(course.linkedAttemptId)) {
        errors.push('The same previous course attempt is selected more than once for retake.');
        continue;
      }
      seenRetakeIds.add(course.linkedAttemptId);
    }

    const result = applyPlannedCourse(running, course, activePolicy, attemptsById, historical.mode);
    if (!result.ok) {
      errors.push(result.error);
      continue;
    }

    running = result.state;
    const d = result.delta;
    deltas.push(d);

    addedPoints += d.addedPoints;
    removedPoints += d.removedPoints;
    addedCredits += d.addedCredits;
    semesterPoints += d.semesterPoints;
    semesterCredits += d.semesterCredits;

    if (course.type === 'retake' && historical.mode === 'quick') {
      quickRetakeTotalCredits += d.credits;
    }

    if (d.isLowerGrade) {
      warnings.push(
        `Retake of "${d.label}" has a lower expected grade (${d.newGrade}) than the original (${d.oldGrade}).`
      );
    }
  }

  if (historical.mode === 'quick' && quickRetakeTotalCredits > 0) {
    if (quickRetakeTotalCredits > historical.countedCredits + EPSILON) {
      warnings.push(
        'Total retake credits exceed your starting counted credits in Quick entry. Verify that your starting summary already includes those attempts.'
      );
    } else {
      warnings.push(
        'Retakes in Quick entry assume the original attempt grade and credits are already included in your starting CGPA and counted credits.'
      );
    }
  }

  const finalPoints = roundFloat(running.gradePoints);
  const finalCredits = roundFloat(running.countedCredits);
  const projectedCGPA = finalCredits > 0 ? roundFloat(finalPoints / finalCredits) : null;
  const semesterEstimate = semesterCredits > 0 ? roundFloat(semesterPoints / semesterCredits) : null;
  const targetStatus = getTargetGap(projectedCGPA, target);

  if (!targetStatus.valid) {
    errors.push(targetStatus.label);
  }

  if (finalCredits === 0 && errors.length === 0) {
    warnings.push('Enter a valid academic record or add at least one upcoming course to calculate projected CGPA.');
  }

  // Build alternate policy comparison if there is at least one retake
  const hasRetakes = deltas.some((d) => d.type === 'retake');
  let alternatePolicyResult = null;
  if (hasRetakes && errors.length === 0) {
    const otherPolicy =
      activePolicy === RETAKE_POLICIES.REPLACEMENT ? RETAKE_POLICIES.BOTH : RETAKE_POLICIES.REPLACEMENT;
    let altRunning = {
      gradePoints: historical.gradePoints,
      countedCredits: historical.countedCredits,
    };
    let altValid = true;
    for (const course of plannedCourses) {
      const res = applyPlannedCourse(altRunning, course, otherPolicy, attemptsById, historical.mode);
      if (!res.ok) {
        altValid = false;
        break;
      }
      altRunning = res.state;
    }
    if (altValid && altRunning.countedCredits > 0) {
      alternatePolicyResult = {
        policy: otherPolicy,
        gradePoints: roundFloat(altRunning.gradePoints),
        countedCredits: roundFloat(altRunning.countedCredits),
        projectedCGPA: roundFloat(altRunning.gradePoints / altRunning.countedCredits),
      };
    }
  }

  return {
    policy: activePolicy,
    mode: historical.mode,
    startingCGPA: historical.cgpa,
    startingPoints: historical.gradePoints,
    startingCredits: historical.countedCredits,
    addedPoints: roundFloat(addedPoints),
    removedPoints: roundFloat(removedPoints),
    addedCredits: roundFloat(addedCredits),
    finalPoints,
    finalCredits,
    semesterPoints: roundFloat(semesterPoints),
    semesterCredits: roundFloat(semesterCredits),
    semesterEstimate,
    projectedCGPA,
    targetStatus,
    deltas,
    hasRetakes,
    alternatePolicyResult,
    warnings,
    errors,
    valid: errors.length === 0,
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRADE_SCALE,
  RETAKE_POLICIES,
  calculateGradePoints,
  calculateScenario,
  calculateCreditsNeededForTarget,
  getTargetGap,
} from '../src/calc.js';

test('grade point calculation for A and F in 3-credit courses', () => {
  assert.equal(calculateGradePoints(3, 'A'), 12);
  assert.equal(calculateGradePoints(3, 'F'), 0);
  assert.equal(calculateGradePoints(1, 'B'), 3);
  assert.equal(GRADE_SCALE['A-'], 3.7);
  assert.equal(GRADE_SCALE['D'], 1.0);
});

test('3 credits A + 1 credit B equals 3.75', () => {
  const result = calculateScenario(
    {
      entryMode: 'detailed',
      attempts: [
        { id: '1', courseCode: 'CSE115', credits: 3, grade: 'A' },
        { id: '2', courseCode: 'CSE115L', credits: 1, grade: 'B' },
      ],
    },
    [],
    3.5
  );
  assert.equal(result.valid, true);
  assert.equal(result.startingCredits, 4);
  assert.equal(result.startingPoints, 15);
  assert.equal(result.projectedCGPA, 3.75);
});

test('quick entry: 1.80 x 9 + A in 3 credits equals 2.35', () => {
  const result = calculateScenario(
    { entryMode: 'quick', summaryCGPA: 1.8, countedCredits: 9 },
    [{ id: 'p1', type: 'new', courseCode: 'ENG105', credits: 3, expectedGrade: 'A' }],
    2.0
  );
  assert.equal(result.valid, true);
  assert.equal(result.startingPoints, 16.2);
  assert.equal(result.addedPoints, 12);
  assert.equal(result.finalCredits, 12);
  assert.equal(result.projectedCGPA, 2.35);
  assert.equal(result.targetStatus.reached, true);
});

test('retake replacement vs both-attempts counting produce different results', () => {
  const record = {
    entryMode: 'detailed',
    attempts: [
      { id: 'a1', courseCode: 'ECO101', credits: 3, grade: 'C' },   // 6.0
      { id: 'a2', courseCode: 'ENG103', credits: 3, grade: 'B-' },  // 8.1
      { id: 'a3', courseCode: 'MIS107', credits: 3, grade: 'F' },   // 0.0
    ],
  };
  const planned = [
    { id: 'p1', type: 'retake', linkedAttemptId: 'a3', expectedGrade: 'A' },
  ];

  const replacement = calculateScenario(record, planned, 2.5, RETAKE_POLICIES.REPLACEMENT);
  const both = calculateScenario(record, planned, 2.5, RETAKE_POLICIES.BOTH);

  // Replacement: (6 + 8.1 + 12) / 9 = 26.1 / 9 = 2.90
  assert.equal(replacement.valid, true);
  assert.equal(replacement.finalCredits, 9);
  assert.equal(replacement.finalPoints, 26.1);
  assert.equal(replacement.projectedCGPA, 2.9);

  // Both attempts: (6 + 8.1 + 0 + 12) / 12 = 26.1 / 12 = 2.175
  assert.equal(both.valid, true);
  assert.equal(both.finalCredits, 12);
  assert.equal(both.finalPoints, 26.1);
  assert.equal(both.projectedCGPA, 2.175);

  // Alternate comparison populated automatically
  assert.equal(replacement.alternatePolicyResult.projectedCGPA, 2.175);
  assert.equal(both.alternatePolicyResult.projectedCGPA, 2.9);
});

test('target exactly met uses explicit >= rule', () => {
  const met = getTargetGap(2.0, 2.0, false);
  assert.equal(met.reached, true);
  assert.match(met.label, /exactly met/i);

  const strict = getTargetGap(2.0, 2.0, true);
  assert.equal(strict.reached, false);
});

test('rejects CGPA greater than 4', () => {
  const result = calculateScenario(
    { entryMode: 'quick', summaryCGPA: 4.5, countedCredits: 12 },
    [],
    2.0
  );
  assert.equal(result.valid, false);
  assert.match(result.errors[0], /0\.00 and 4\.00/);
});

test('zero counted credits with no planned courses produces null CGPA', () => {
  const result = calculateScenario(
    { entryMode: 'detailed', attempts: [] },
    [],
    2.0
  );
  assert.equal(result.valid, true);
  assert.equal(result.projectedCGPA, null);
});

test('prevents selecting the same previous attempt twice for retake', () => {
  const record = {
    entryMode: 'detailed',
    attempts: [{ id: 'a1', courseCode: 'MIS107', credits: 3, grade: 'F' }],
  };
  const planned = [
    { id: 'p1', type: 'retake', linkedAttemptId: 'a1', expectedGrade: 'B' },
    { id: 'p2', type: 'retake', linkedAttemptId: 'a1', expectedGrade: 'A' },
  ];
  const result = calculateScenario(record, planned, 2.0);
  assert.equal(result.valid, false);
  assert.match(result.errors[0], /more than once/);
});

test('credits needed calculator returns accurate credits', () => {
  // Starting 1.80 x 9 = 16.2, target 2.50, assumed grade A (4.0)
  // (2.5 * 9 - 16.2) / (4.0 - 2.5) = 6.3 / 1.5 = 4.2 -> ceil 5
  const needed = calculateCreditsNeededForTarget(16.2, 9, 2.5, 'A');
  assert.equal(needed.possible, true);
  assert.equal(needed.credits, 5);

  const impossible = calculateCreditsNeededForTarget(16.2, 9, 3.0, 'B');
  assert.equal(impossible.possible, false);
});

test('retake with lower expected grade triggers warning', () => {
  const record = {
    entryMode: 'detailed',
    attempts: [{ id: 'a1', courseCode: 'ENG103', credits: 3, grade: 'B' }],
  };
  const planned = [{ id: 'p1', type: 'retake', linkedAttemptId: 'a1', expectedGrade: 'C' }];
  const result = calculateScenario(record, planned, 2.0, RETAKE_POLICIES.REPLACEMENT);
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some((w) => /lower expected grade/i.test(w)));
});

import {
  GRADE_OPTIONS,
  GRADE_SCALE,
  RETAKE_POLICIES,
  calculateCreditsNeededForTarget,
  calculateGradePoints,
  calculateScenario,
  formatCGPA,
} from './calc.js';

const STORAGE_KEY = 'nsu-cgpa-calculator-state-v1';
const THEME_KEY = 'nsu-cgpa-calculator-theme';
const MAX_ATTEMPTS = 80;
const MAX_PLANNED = 30;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_GRADES = new Set(Object.keys(GRADE_SCALE));

let undoSnapshot = null;
let undoTimer = null;

function sanitizeString(value, maxLen = 20) {
  if (typeof value !== 'string') return '';
  return value.slice(0, maxLen);
}

function sanitizeId(value, prefix) {
  if (typeof value === 'string' && SAFE_ID_RE.test(value)) return value;
  return nextId(prefix);
}

function sanitizeNumericString(value, maxLen = 12) {
  if (value === null || value === undefined) return '';
  const str = String(value).trim().slice(0, maxLen);
  if (str === '') return '';
  const num = Number(str);
  return Number.isFinite(num) ? str : '';
}

function sanitizeGrade(value) {
  return typeof value === 'string' && VALID_GRADES.has(value) ? value : '';
}

function sanitizeLoadedState(parsed) {
  const base = createBlankState();
  const entryMode = parsed.entryMode === 'quick' ? 'quick' : 'detailed';
  const retakePolicy =
    parsed.retakePolicy === RETAKE_POLICIES.BOTH ? RETAKE_POLICIES.BOTH : RETAKE_POLICIES.REPLACEMENT;

  const attempts = Array.isArray(parsed.attempts)
    ? parsed.attempts.slice(0, MAX_ATTEMPTS).map((att) => ({
        id: sanitizeId(att?.id, 'att'),
        courseCode: sanitizeString(att?.courseCode, 20),
        credits: sanitizeNumericString(att?.credits),
        grade: sanitizeGrade(att?.grade),
        semester: sanitizeString(att?.semester, 20),
      }))
    : [];

  const attemptIds = new Set(attempts.map((a) => a.id));

  const plannedCourses = Array.isArray(parsed.plannedCourses)
    ? parsed.plannedCourses.slice(0, MAX_PLANNED).map((p) => {
        const type = p?.type === 'retake' ? 'retake' : 'new';
        const linkedRaw = typeof p?.linkedAttemptId === 'string' ? p.linkedAttemptId : null;
        return {
          id: sanitizeId(p?.id, 'plan'),
          type,
          linkedAttemptId: linkedRaw && attemptIds.has(linkedRaw) ? linkedRaw : null,
          courseCode: sanitizeString(p?.courseCode, 20),
          credits: sanitizeNumericString(p?.credits),
          originalGrade: sanitizeGrade(p?.originalGrade),
          expectedGrade: sanitizeGrade(p?.expectedGrade),
        };
      })
    : [];

  const estimatorGrade =
    typeof parsed.estimatorGrade === 'string' &&
    VALID_GRADES.has(parsed.estimatorGrade) &&
    GRADE_SCALE[parsed.estimatorGrade] > 0
      ? parsed.estimatorGrade
      : base.estimatorGrade;

  return {
    entryMode,
    quickRecord: {
      summaryCGPA: sanitizeNumericString(parsed.quickRecord?.summaryCGPA),
      countedCredits: sanitizeNumericString(parsed.quickRecord?.countedCredits),
    },
    attempts,
    plannedCourses,
    targetCGPA: sanitizeNumericString(parsed.targetCGPA) || base.targetCGPA,
    retakePolicy,
    estimatorGrade,
    persistEnabled: parsed.persistEnabled !== false,
  };
}

let idCounter = 1;
function nextId(prefix) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

function createSampleState() {
  return {
    entryMode: 'detailed',
    quickRecord: {
      summaryCGPA: '1.80',
      countedCredits: '9',
    },
    attempts: [
      { id: nextId('att'), courseCode: 'ECO101', credits: '3', grade: 'C', semester: 'Prior' },
      { id: nextId('att'), courseCode: 'ENG103', credits: '3', grade: 'B-', semester: 'Prior' },
      { id: nextId('att'), courseCode: 'MIS107', credits: '3', grade: 'F', semester: 'Prior' },
    ],
    plannedCourses: [
      {
        id: nextId('plan'),
        type: 'retake',
        linkedAttemptId: null, // wired below
        courseCode: 'MIS107',
        credits: '3',
        originalGrade: 'F',
        expectedGrade: 'A',
      },
      {
        id: nextId('plan'),
        type: 'new',
        courseCode: 'ENG105',
        credits: '3',
        expectedGrade: 'B+',
      },
    ],
    targetCGPA: '2.50',
    retakePolicy: RETAKE_POLICIES.REPLACEMENT,
    estimatorGrade: 'A',
    persistEnabled: true,
  };
}

function createBlankState() {
  return {
    entryMode: 'detailed',
    quickRecord: {
      summaryCGPA: '',
      countedCredits: '',
    },
    attempts: [{ id: nextId('att'), courseCode: '', credits: '3', grade: '', semester: '' }],
    plannedCourses: [{ id: nextId('plan'), type: 'new', courseCode: '', credits: '3', expectedGrade: 'A' }],
    targetCGPA: '2.00',
    retakePolicy: RETAKE_POLICIES.REPLACEMENT,
    estimatorGrade: 'A',
    persistEnabled: true,
  };
}

function wireSampleRetake(sample) {
  const mis = sample.attempts.find((a) => a.courseCode === 'MIS107');
  const retake = sample.plannedCourses.find((p) => p.type === 'retake');
  if (mis && retake) {
    retake.linkedAttemptId = mis.id;
  }
  return sample;
}

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw && raw.length < 200_000) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return sanitizeLoadedState(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return wireSampleRetake(createSampleState());
}

let state = loadInitialState();

// DOM references
const els = {
  themeToggle: document.getElementById('theme-toggle'),
  themeIcon: document.getElementById('theme-icon'),
  themeLabel: document.getElementById('theme-label'),
  modeDetailedBtn: document.getElementById('mode-detailed-btn'),
  modeQuickBtn: document.getElementById('mode-quick-btn'),
  modeSwitchNote: document.getElementById('mode-switch-note'),
  loadSampleBtn: document.getElementById('load-sample-btn'),
  resetBtn: document.getElementById('reset-btn'),

  detailedPanel: document.getElementById('detailed-panel'),
  quickPanel: document.getElementById('quick-panel'),
  previousList: document.getElementById('previous-courses-list'),
  addPreviousBtn: document.getElementById('add-previous-btn'),
  clearPreviousBtn: document.getElementById('clear-previous-btn'),
  quickCgpa: document.getElementById('quick-cgpa'),
  quickCredits: document.getElementById('quick-credits'),

  prevCreditsStat: document.getElementById('prev-credits-stat'),
  prevPointsStat: document.getElementById('prev-points-stat'),
  prevCgpaStat: document.getElementById('prev-cgpa-stat'),

  plannedList: document.getElementById('planned-courses-list'),
  addNewCourseBtn: document.getElementById('add-new-course-btn'),
  addRetakeBtn: document.getElementById('add-retake-btn'),
  semCreditsStat: document.getElementById('sem-credits-stat'),
  semGpaStat: document.getElementById('sem-gpa-stat'),

  targetCgpa: document.getElementById('target-cgpa'),
  presetBtns: Array.from(document.querySelectorAll('.pill-btn[data-target]')),
  policyRadios: Array.from(document.querySelectorAll('input[name="retake-policy"]')),
  policyReplacementCard: document.getElementById('policy-replacement-card'),
  policyBothCard: document.getElementById('policy-both-card'),

  estimatorGrade: document.getElementById('estimator-grade'),
  estimatorTargetLabel: document.getElementById('estimator-target-label'),
  estimatorOutput: document.getElementById('estimator-output'),

  messagesArea: document.getElementById('messages-area'),

  activePolicyChip: document.getElementById('active-policy-chip'),
  sumPrevCgpa: document.getElementById('sum-prev-cgpa'),
  sumPrevCredits: document.getElementById('sum-prev-credits'),
  sumPrevPoints: document.getElementById('sum-prev-points'),
  sumRemovedPoints: document.getElementById('sum-removed-points'),
  sumAddedPoints: document.getElementById('sum-added-points'),
  sumAddedCredits: document.getElementById('sum-added-credits'),
  sumFinalPoints: document.getElementById('sum-final-points'),
  sumFinalCredits: document.getElementById('sum-final-credits'),
  sumSemGpa: document.getElementById('sum-sem-gpa'),
  formulaText: document.getElementById('formula-text'),

  comparisonBox: document.getElementById('comparison-box'),
  compCurrentLabel: document.getElementById('comp-current-label'),
  compCurrentValue: document.getElementById('comp-current-value'),
  compAltLabel: document.getElementById('comp-alt-label'),
  compAltValue: document.getElementById('comp-alt-value'),

  finalCgpaValue: document.getElementById('final-cgpa-value'),
  targetStatusPill: document.getElementById('target-status-pill'),
  heroPrevCgpa: document.getElementById('hero-prev-cgpa'),
  heroDelta: document.getElementById('hero-delta'),
  heroSemGpa: document.getElementById('hero-sem-gpa'),
  copySummaryBtn: document.getElementById('copy-summary-btn'),
  printSummaryBtn: document.getElementById('print-summary-btn'),
  copyFeedback: document.getElementById('copy-feedback'),

  quickGradeBtns: Array.from(document.querySelectorAll('[data-set-all-grade]')),
  undoToast: document.getElementById('undo-toast'),
  undoToastText: document.getElementById('undo-toast-text'),
  undoBtn: document.getElementById('undo-btn'),

  persistToggle: document.getElementById('persist-toggle'),
  clearStorageBtn: document.getElementById('clear-storage-btn'),
  scaleGrid: document.getElementById('scale-grid'),
};

function saveState() {
  if (!state.persistEnabled) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', normalized);
  els.themeIcon.textContent = normalized === 'dark' ? '☀️' : '🌙';
  els.themeLabel.textContent = normalized === 'dark' ? 'Light' : 'Dark';
  try {
    localStorage.setItem(THEME_KEY, normalized);
  } catch {
    // ignore
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    // ignore
  }
  if (saved) {
    applyTheme(saved);
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    applyTheme('dark');
  } else {
    applyTheme('light');
  }
}

function buildGradeSelectOptions(selectedValue, placeholder = 'Select grade') {
  const opts = [`<option value="">${placeholder}</option>`];
  for (const g of GRADE_OPTIONS) {
    const sel = selectedValue === g.value ? 'selected' : '';
    opts.push(`<option value="${g.value}" ${sel}>${g.label}</option>`);
  }
  return opts.join('');
}

function escapeAttr(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function showUndo(message, previousState) {
  undoSnapshot = JSON.parse(JSON.stringify(previousState));
  els.undoToastText.textContent = message;
  els.undoToast.hidden = false;
  if (undoTimer) clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    els.undoToast.hidden = true;
    undoSnapshot = null;
  }, 6000);
}

function formatCredits(num) {
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
}

function renderScaleReference() {
  els.scaleGrid.innerHTML = GRADE_OPTIONS.map(
    (g) => `<div class="scale-chip"><strong>${g.value}</strong><span>${g.points.toFixed(1)}</span></div>`
  ).join('');
}

function renderPreviousCourses() {
  if (state.attempts.length === 0) {
    els.previousList.innerHTML =
      '<div class="empty-state">No previous courses yet. Click <strong>+ Add previous course</strong> below or switch to Quick entry.</div>';
    return;
  }

  els.previousList.innerHTML = state.attempts
    .map((attempt, idx) => {
      const pts = calculateGradePoints(attempt.credits, attempt.grade);
      const ptsLabel = pts === null ? '—' : `${pts.toFixed(2)} pts`;
      return `
        <div class="course-card" data-attempt-id="${escapeAttr(attempt.id)}">
          <div class="course-card-header">
            <span class="course-type-badge">Previous #${idx + 1}</span>
            <button type="button" class="btn-icon-remove" data-remove-attempt="${escapeAttr(attempt.id)}" aria-label="Remove previous course ${idx + 1}">
              Remove
            </button>
          </div>
          <div class="course-card-grid grid-detailed-prev">
            <div class="field">
              <label for="att-code-${escapeAttr(attempt.id)}">Course code</label>
              <input
                id="att-code-${escapeAttr(attempt.id)}"
                type="text"
                maxlength="20"
                autocomplete="off"
                placeholder="e.g. MIS107"
                value="${escapeAttr(attempt.courseCode)}"
                data-attempt-field="courseCode"
                data-attempt-id="${escapeAttr(attempt.id)}"
              />
            </div>
            <div class="field">
              <label for="att-credits-${escapeAttr(attempt.id)}">Credits</label>
              <input
                id="att-credits-${escapeAttr(attempt.id)}"
                type="number"
                inputmode="decimal"
                list="credit-suggestions"
                min="0.5"
                max="12"
                step="0.5"
                autocomplete="off"
                placeholder="3"
                value="${escapeAttr(attempt.credits)}"
                data-attempt-field="credits"
                data-attempt-id="${escapeAttr(attempt.id)}"
              />
            </div>
            <div class="field">
              <label for="att-grade-${escapeAttr(attempt.id)}">Original grade</label>
              <select
                id="att-grade-${escapeAttr(attempt.id)}"
                data-attempt-field="grade"
                data-attempt-id="${escapeAttr(attempt.id)}"
              >
                ${buildGradeSelectOptions(attempt.grade)}
              </select>
            </div>
            <div class="field">
              <label>Grade points</label>
              <div class="field-points" data-attempt-pts="${escapeAttr(attempt.id)}">${ptsLabel}</div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderPlannedCourses() {
  if (state.plannedCourses.length === 0) {
    els.plannedList.innerHTML =
      '<div class="empty-state">No upcoming courses added yet. Add a new course or a retake to project your CGPA.</div>';
    return;
  }

  const chosenRetakeIds = new Set(
    state.plannedCourses
      .filter((p) => p.type === 'retake' && p.linkedAttemptId)
      .map((p) => p.linkedAttemptId)
  );

  els.plannedList.innerHTML = state.plannedCourses
    .map((course, idx) => {
      if (course.type === 'retake') {
        if (state.entryMode === 'detailed') {
          const options = ['<option value="">Select previous course…</option>'];
          for (const att of state.attempts) {
            const labelCode = att.courseCode?.trim() || 'Untitled course';
            const labelGrade = att.grade || 'no grade';
            const labelCredits = att.credits ? `${att.credits} cr` : '? cr';
            const isSelected = course.linkedAttemptId === att.id;
            const takenElsewhere = !isSelected && chosenRetakeIds.has(att.id);
            options.push(
              `<option value="${escapeAttr(att.id)}" ${isSelected ? 'selected' : ''} ${takenElsewhere ? 'disabled' : ''}>
                ${escapeAttr(labelCode)} • ${escapeAttr(labelGrade)} • ${escapeAttr(labelCredits)}${takenElsewhere ? ' (already selected)' : ''}
              </option>`
            );
          }

          const linked = state.attempts.find((a) => a.id === course.linkedAttemptId);
          let previewHtml = '';
          if (linked && linked.grade && course.expectedGrade && linked.credits) {
            const oldPts = calculateGradePoints(linked.credits, linked.grade);
            const newPts = calculateGradePoints(linked.credits, course.expectedGrade);
            if (oldPts !== null && newPts !== null) {
              const delta = newPts - oldPts;
              const sign = delta >= 0 ? '+' : '';
              const desc =
                state.retakePolicy === RETAKE_POLICIES.REPLACEMENT
                  ? `Replacement Δ: <strong>${sign}${delta.toFixed(2)} pts</strong>`
                  : `Both-attempts adds <strong>+${newPts.toFixed(2)} pts</strong> &amp; ${formatCredits(Number(linked.credits))} cr`;
              previewHtml = `
                <div class="retake-preview">
                  <span>${escapeAttr(linked.grade)} (${GRADE_SCALE[linked.grade].toFixed(1)}) → <strong>${escapeAttr(course.expectedGrade)} (${GRADE_SCALE[course.expectedGrade].toFixed(1)})</strong></span>
                  <span aria-hidden="true">•</span>
                  <span>${desc}</span>
                </div>
              `;
            }
          }

          return `
            <div class="course-card is-retake" data-planned-id="${escapeAttr(course.id)}">
              <div class="course-card-header">
                <span class="course-type-badge badge-retake">↻ Retake #${idx + 1}</span>
                <button type="button" class="btn-icon-remove" data-remove-planned="${escapeAttr(course.id)}" aria-label="Remove retake ${idx + 1}">
                  Remove
                </button>
              </div>
              <div class="course-card-grid grid-retake-detailed">
                <div class="field">
                  <label for="plan-link-${escapeAttr(course.id)}">Previous course to retake</label>
                  <select
                    id="plan-link-${escapeAttr(course.id)}"
                    data-planned-field="linkedAttemptId"
                    data-planned-id="${escapeAttr(course.id)}"
                  >
                    ${options.join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="plan-exp-${escapeAttr(course.id)}">Expected grade</label>
                  <select
                    id="plan-exp-${escapeAttr(course.id)}"
                    data-planned-field="expectedGrade"
                    data-planned-id="${escapeAttr(course.id)}"
                  >
                    ${buildGradeSelectOptions(course.expectedGrade)}
                  </select>
                </div>
              </div>
              ${previewHtml}
            </div>
          `;
        }

        // Quick mode retake card
        let quickPreviewHtml = '';
        if (course.originalGrade && course.expectedGrade && course.credits) {
          const oldPts = calculateGradePoints(course.credits, course.originalGrade);
          const newPts = calculateGradePoints(course.credits, course.expectedGrade);
          if (oldPts !== null && newPts !== null) {
            const delta = newPts - oldPts;
            const sign = delta >= 0 ? '+' : '';
            const desc =
              state.retakePolicy === RETAKE_POLICIES.REPLACEMENT
                ? `Replacement Δ: <strong>${sign}${delta.toFixed(2)} pts</strong>`
                : `Both-attempts adds <strong>+${newPts.toFixed(2)} pts</strong> &amp; ${formatCredits(Number(course.credits))} cr`;
            quickPreviewHtml = `
              <div class="retake-preview">
                <span>${escapeAttr(course.originalGrade)} → <strong>${escapeAttr(course.expectedGrade)}</strong></span>
                <span aria-hidden="true">•</span>
                <span>${desc}</span>
              </div>
            `;
          }
        }

        return `
          <div class="course-card is-retake" data-planned-id="${escapeAttr(course.id)}">
            <div class="course-card-header">
              <span class="course-type-badge badge-retake">↻ Retake #${idx + 1} (Quick entry)</span>
              <button type="button" class="btn-icon-remove" data-remove-planned="${escapeAttr(course.id)}" aria-label="Remove retake ${idx + 1}">
                Remove
              </button>
            </div>
            <div class="course-card-grid grid-retake-quick">
              <div class="field">
                <label for="plan-code-${escapeAttr(course.id)}">Course code (opt.)</label>
                <input
                  id="plan-code-${escapeAttr(course.id)}"
                  type="text"
                  placeholder="e.g. MIS107"
                  value="${escapeAttr(course.courseCode)}"
                  data-planned-field="courseCode"
                  data-planned-id="${escapeAttr(course.id)}"
                />
              </div>
              <div class="field">
                <label for="plan-cr-${escapeAttr(course.id)}">Credits</label>
                <input
                  id="plan-cr-${escapeAttr(course.id)}"
                  type="number"
                  inputmode="decimal"
                  min="0.5"
                  max="12"
                  step="0.5"
                  placeholder="3"
                  value="${escapeAttr(course.credits)}"
                  data-planned-field="credits"
                  data-planned-id="${escapeAttr(course.id)}"
                />
              </div>
              <div class="field">
                <label for="plan-orig-${escapeAttr(course.id)}">Original grade</label>
                <select
                  id="plan-orig-${escapeAttr(course.id)}"
                  data-planned-field="originalGrade"
                  data-planned-id="${escapeAttr(course.id)}"
                >
                  ${buildGradeSelectOptions(course.originalGrade)}
                </select>
              </div>
              <div class="field">
                <label for="plan-exp-${escapeAttr(course.id)}">Expected grade</label>
                <select
                  id="plan-exp-${escapeAttr(course.id)}"
                  data-planned-field="expectedGrade"
                  data-planned-id="${escapeAttr(course.id)}"
                >
                  ${buildGradeSelectOptions(course.expectedGrade)}
                </select>
              </div>
            </div>
            ${quickPreviewHtml}
          </div>
        `;
      }

      // New course card
      return `
        <div class="course-card" data-planned-id="${escapeAttr(course.id)}">
          <div class="course-card-header">
            <span class="course-type-badge">New course #${idx + 1}</span>
            <button type="button" class="btn-icon-remove" data-remove-planned="${escapeAttr(course.id)}" aria-label="Remove new course ${idx + 1}">
              Remove
            </button>
          </div>
          <div class="course-card-grid grid-new-course">
            <div class="field">
              <label for="plan-code-${escapeAttr(course.id)}">Course code (optional)</label>
              <input
                id="plan-code-${escapeAttr(course.id)}"
                type="text"
                placeholder="e.g. ENG105"
                value="${escapeAttr(course.courseCode)}"
                data-planned-field="courseCode"
                data-planned-id="${escapeAttr(course.id)}"
              />
            </div>
            <div class="field">
              <label for="plan-cr-${escapeAttr(course.id)}">Credits</label>
              <input
                id="plan-cr-${escapeAttr(course.id)}"
                type="number"
                inputmode="decimal"
                min="0.5"
                max="12"
                step="0.5"
                placeholder="3"
                value="${escapeAttr(course.credits)}"
                data-planned-field="credits"
                data-planned-id="${escapeAttr(course.id)}"
              />
            </div>
            <div class="field">
              <label for="plan-exp-${escapeAttr(course.id)}">Expected grade</label>
              <select
                id="plan-exp-${escapeAttr(course.id)}"
                data-planned-field="expectedGrade"
                data-planned-id="${escapeAttr(course.id)}"
              >
                ${buildGradeSelectOptions(course.expectedGrade)}
              </select>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

let lastCalculation = null;

function updateResults() {
  const record =
    state.entryMode === 'quick'
      ? {
          entryMode: 'quick',
          summaryCGPA: state.quickRecord.summaryCGPA,
          countedCredits: state.quickRecord.countedCredits,
        }
      : {
          entryMode: 'detailed',
          attempts: state.attempts,
        };

  const res = calculateScenario(record, state.plannedCourses, state.targetCGPA, state.retakePolicy);
  lastCalculation = res;

  // Mini stats
  els.prevCreditsStat.textContent = formatCredits(res.startingCredits);
  els.prevPointsStat.textContent = res.startingPoints.toFixed(2);
  els.prevCgpaStat.textContent = formatCGPA(res.startingCGPA);

  els.semCreditsStat.textContent = formatCredits(res.semesterCredits);
  els.semGpaStat.textContent = formatCGPA(res.semesterEstimate);

  // Target preset pills
  const targetNum = Number(state.targetCGPA);
  for (const btn of els.presetBtns) {
    const val = Number(btn.getAttribute('data-target'));
    const active = state.targetCGPA !== '' && Math.abs(targetNum - val) < 1e-6;
    btn.classList.toggle('is-active', active);
  }

  // Policy cards
  els.policyReplacementCard.classList.toggle('is-selected', state.retakePolicy === RETAKE_POLICIES.REPLACEMENT);
  els.policyBothCard.classList.toggle('is-selected', state.retakePolicy === RETAKE_POLICIES.BOTH);
  els.activePolicyChip.textContent =
    state.retakePolicy === RETAKE_POLICIES.REPLACEMENT
      ? 'Assumption: Grade replacement'
      : 'Assumption: Both attempts count';

  // Messages rendered safely with textContent (no innerHTML interpolation)
  els.messagesArea.textContent = '';
  for (const err of res.errors) {
    const div = document.createElement('div');
    div.className = 'alert alert-error';
    div.setAttribute('role', 'alert');
    const strong = document.createElement('strong');
    strong.textContent = 'Fix input: ';
    div.append(strong, document.createTextNode(err));
    els.messagesArea.appendChild(div);
  }
  for (const warn of res.warnings) {
    const div = document.createElement('div');
    div.className = 'alert alert-warning';
    div.setAttribute('role', 'status');
    const strong = document.createElement('strong');
    strong.textContent = 'Note: ';
    div.append(strong, document.createTextNode(warn));
    els.messagesArea.appendChild(div);
  }

  // Breakdown table
  els.sumPrevCgpa.textContent = formatCGPA(res.startingCGPA);
  els.sumPrevCredits.textContent = formatCredits(res.startingCredits);
  els.sumPrevPoints.textContent = res.startingPoints.toFixed(2);
  els.sumRemovedPoints.textContent = res.removedPoints > 0 ? `-${res.removedPoints.toFixed(2)}` : '0.00';
  els.sumAddedPoints.textContent = `+${res.addedPoints.toFixed(2)}`;
  els.sumAddedCredits.textContent = `+${formatCredits(res.addedCredits)}`;
  els.sumFinalPoints.textContent = res.finalPoints.toFixed(2);
  els.sumFinalCredits.textContent = formatCredits(res.finalCredits);
  els.sumSemGpa.textContent = formatCGPA(res.semesterEstimate);

  if (res.finalCredits > 0) {
    els.formulaText.textContent = `${res.finalPoints.toFixed(2)} ÷ ${formatCredits(res.finalCredits)} = ${formatCGPA(res.projectedCGPA, 4)} (displayed ${formatCGPA(res.projectedCGPA, 2)})`;
  } else {
    els.formulaText.textContent = 'Projected CGPA = Total Grade Points ÷ Total Counted Credits';
  }

  // Policy comparison
  if (res.hasRetakes && res.alternatePolicyResult) {
    els.comparisonBox.hidden = false;
    els.compCurrentLabel.textContent =
      res.policy === RETAKE_POLICIES.REPLACEMENT ? 'Grade replacement (selected)' : 'Both attempts count (selected)';
    els.compCurrentValue.textContent = formatCGPA(res.projectedCGPA);

    els.compAltLabel.textContent =
      res.alternatePolicyResult.policy === RETAKE_POLICIES.REPLACEMENT ? 'Grade replacement' : 'Both attempts count';
    els.compAltValue.textContent = formatCGPA(res.alternatePolicyResult.projectedCGPA);
  } else {
    els.comparisonBox.hidden = true;
  }

  // Final hero
  els.finalCgpaValue.textContent = res.errors.length === 0 ? formatCGPA(res.projectedCGPA) : '—';
  els.heroPrevCgpa.textContent = formatCGPA(res.startingCGPA);
  els.heroSemGpa.textContent = formatCGPA(res.semesterEstimate);

  if (res.errors.length === 0 && res.startingCGPA !== null && res.projectedCGPA !== null) {
    const diff = res.projectedCGPA - res.startingCGPA;
    const sign = diff >= 0 ? '+' : '';
    els.heroDelta.textContent = `${sign}${diff.toFixed(2)}`;
  } else {
    els.heroDelta.textContent = '—';
  }

  els.targetStatusPill.classList.remove('is-met', 'is-below');
  if (res.errors.length > 0) {
    els.targetStatusPill.textContent = 'Fix the highlighted input above to calculate';
  } else if (res.targetStatus.reached === true) {
    els.targetStatusPill.textContent = res.targetStatus.label;
    els.targetStatusPill.classList.add('is-met');
  } else if (res.targetStatus.reached === false) {
    els.targetStatusPill.textContent = res.targetStatus.label;
    els.targetStatusPill.classList.add('is-below');
  } else {
    els.targetStatusPill.textContent = res.targetStatus.label;
  }

  // Credits needed estimator
  els.estimatorTargetLabel.textContent =
    state.targetCGPA !== '' && Number.isFinite(Number(state.targetCGPA))
      ? Number(state.targetCGPA).toFixed(2)
      : 'target';
  const est = calculateCreditsNeededForTarget(
    res.finalPoints,
    res.finalCredits,
    state.targetCGPA,
    state.estimatorGrade
  );
  els.estimatorOutput.textContent = est.reason;

  saveState();
}

function renderAll() {
  const isDetailed = state.entryMode === 'detailed';
  els.modeDetailedBtn.classList.toggle('is-active', isDetailed);
  els.modeDetailedBtn.setAttribute('aria-pressed', String(isDetailed));
  els.modeQuickBtn.classList.toggle('is-active', !isDetailed);
  els.modeQuickBtn.setAttribute('aria-pressed', String(!isDetailed));
  els.detailedPanel.hidden = !isDetailed;
  els.quickPanel.hidden = isDetailed;

  els.quickCgpa.value = state.quickRecord.summaryCGPA;
  els.quickCredits.value = state.quickRecord.countedCredits;
  els.targetCgpa.value = state.targetCGPA;
  els.persistToggle.checked = Boolean(state.persistEnabled);
  els.estimatorGrade.value = state.estimatorGrade;

  for (const radio of els.policyRadios) {
    radio.checked = radio.value === state.retakePolicy;
  }

  renderPreviousCourses();
  renderPlannedCourses();
  updateResults();
}

function setMode(mode) {
  if (state.entryMode === mode) return;
  state.entryMode = mode;
  els.modeSwitchNote.hidden = false;
  if (mode === 'quick') {
    els.modeSwitchNote.textContent =
      'Switched to Quick entry. Your Detailed courses are kept safe in memory — switch back anytime. Retake rows now ask for original grade and credits manually.';
  } else {
    els.modeSwitchNote.textContent =
      'Switched to Detailed entry. Your Quick summary is kept safe in memory. Select a previous course row for any retake.';
  }
  renderAll();
}

function initEvents() {
  els.themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  els.modeDetailedBtn.addEventListener('click', () => setMode('detailed'));
  els.modeQuickBtn.addEventListener('click', () => setMode('quick'));

  els.loadSampleBtn.addEventListener('click', () => {
    state = wireSampleRetake(createSampleState());
    els.modeSwitchNote.hidden = true;
    renderAll();
  });

  els.resetBtn.addEventListener('click', () => {
    const snapshot = state;
    state = createBlankState();
    els.modeSwitchNote.hidden = true;
    renderAll();
    showUndo('Calculator reset', snapshot);
  });

  els.addPreviousBtn.addEventListener('click', () => {
    if (state.attempts.length >= MAX_ATTEMPTS) return;
    state.attempts.push({ id: nextId('att'), courseCode: '', credits: '3', grade: '', semester: '' });
    renderPreviousCourses();
    renderPlannedCourses();
    updateResults();
  });

  els.clearPreviousBtn.addEventListener('click', () => {
    if (state.attempts.length === 0) return;
    const snapshot = state;
    state = {
      ...state,
      attempts: [],
      plannedCourses: state.plannedCourses.map((p) =>
        p.type === 'retake' ? { ...p, linkedAttemptId: null } : p
      ),
    };
    renderPreviousCourses();
    renderPlannedCourses();
    updateResults();
    showUndo('Cleared previous courses', snapshot);
  });

  els.previousList.addEventListener('input', (e) => {
    const target = e.target;
    const id = target.getAttribute('data-attempt-id');
    const field = target.getAttribute('data-attempt-field');
    if (!id || !field) return;
    const attempt = state.attempts.find((a) => a.id === id);
    if (!attempt) return;
    attempt[field] = target.value;

    // Update row points display live without losing focus
    const ptsEl = els.previousList.querySelector(`[data-attempt-pts="${CSS.escape(id)}"]`);
    if (ptsEl) {
      const pts = calculateGradePoints(attempt.credits, attempt.grade);
      ptsEl.textContent = pts === null ? '—' : `${pts.toFixed(2)} pts`;
    }
    renderPlannedCourses();
    updateResults();
  });

  els.previousList.addEventListener('click', (e) => {
    const removeId = e.target.getAttribute('data-remove-attempt');
    if (!removeId) return;
    const snapshot = state;
    state = {
      ...state,
      attempts: state.attempts.filter((a) => a.id !== removeId),
      plannedCourses: state.plannedCourses.map((p) =>
        p.type === 'retake' && p.linkedAttemptId === removeId ? { ...p, linkedAttemptId: null } : p
      ),
    };
    renderPreviousCourses();
    renderPlannedCourses();
    updateResults();
    showUndo('Previous course removed', snapshot);
  });

  els.quickCgpa.addEventListener('input', () => {
    state.quickRecord.summaryCGPA = els.quickCgpa.value;
    updateResults();
  });

  els.quickCredits.addEventListener('input', () => {
    state.quickRecord.countedCredits = els.quickCredits.value;
    updateResults();
  });

  els.addNewCourseBtn.addEventListener('click', () => {
    if (state.plannedCourses.length >= MAX_PLANNED) return;
    state.plannedCourses.push({
      id: nextId('plan'),
      type: 'new',
      courseCode: '',
      credits: '3',
      expectedGrade: 'A',
    });
    renderPlannedCourses();
    updateResults();
  });

  els.addRetakeBtn.addEventListener('click', () => {
    if (state.plannedCourses.length >= MAX_PLANNED) return;
    const usedIds = new Set(
      state.plannedCourses.filter((p) => p.type === 'retake' && p.linkedAttemptId).map((p) => p.linkedAttemptId)
    );
    const firstAvailable = state.attempts.find((a) => !usedIds.has(a.id) && a.grade === 'F') ||
      state.attempts.find((a) => !usedIds.has(a.id));

    state.plannedCourses.push({
      id: nextId('plan'),
      type: 'retake',
      linkedAttemptId: state.entryMode === 'detailed' && firstAvailable ? firstAvailable.id : null,
      courseCode: '',
      credits: '3',
      originalGrade: 'F',
      expectedGrade: 'A',
    });
    renderPlannedCourses();
    updateResults();
  });

  for (const btn of els.quickGradeBtns) {
    btn.addEventListener('click', () => {
      const grade = btn.getAttribute('data-set-all-grade');
      if (!grade || !VALID_GRADES.has(grade) || state.plannedCourses.length === 0) return;
      const snapshot = state;
      state = {
        ...state,
        plannedCourses: state.plannedCourses.map((p) => ({ ...p, expectedGrade: grade })),
      };
      renderPlannedCourses();
      updateResults();
      showUndo(`Set all upcoming grades to ${grade}`, snapshot);
    });
  }

  els.undoBtn.addEventListener('click', () => {
    if (!undoSnapshot) return;
    state = undoSnapshot;
    undoSnapshot = null;
    if (undoTimer) clearTimeout(undoTimer);
    els.undoToast.hidden = true;
    renderAll();
  });

  els.plannedList.addEventListener('input', (e) => {
    const target = e.target;
    const id = target.getAttribute('data-planned-id');
    const field = target.getAttribute('data-planned-field');
    if (!id || !field) return;
    const course = state.plannedCourses.find((p) => p.id === id);
    if (!course) return;
    course[field] = target.value;

    // Re-render previews if dropdowns changed; avoid breaking text typing focus
    if (target.tagName === 'SELECT') {
      renderPlannedCourses();
    }
    updateResults();
  });

  els.plannedList.addEventListener('click', (e) => {
    const removeId = e.target.getAttribute('data-remove-planned');
    if (!removeId) return;
    state.plannedCourses = state.plannedCourses.filter((p) => p.id !== removeId);
    renderPlannedCourses();
    updateResults();
  });

  els.targetCgpa.addEventListener('input', () => {
    state.targetCGPA = els.targetCgpa.value;
    updateResults();
  });

  for (const btn of els.presetBtns) {
    btn.addEventListener('click', () => {
      state.targetCGPA = btn.getAttribute('data-target');
      els.targetCgpa.value = state.targetCGPA;
      updateResults();
    });
  }

  for (const radio of els.policyRadios) {
    radio.addEventListener('change', () => {
      if (radio.checked) {
        state.retakePolicy = radio.value;
        renderPlannedCourses();
        updateResults();
      }
    });
  }

  els.estimatorGrade.addEventListener('change', () => {
    state.estimatorGrade = els.estimatorGrade.value;
    updateResults();
  });

  els.persistToggle.addEventListener('change', () => {
    state.persistEnabled = els.persistToggle.checked;
    if (state.persistEnabled) {
      saveState();
    }
  });

  els.clearStorageBtn.addEventListener('click', () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    els.copyFeedback.textContent = 'Saved data cleared';
    setTimeout(() => {
      els.copyFeedback.textContent = '';
    }, 2200);
  });

  els.printSummaryBtn.addEventListener('click', () => {
    window.print();
  });

  els.copySummaryBtn.addEventListener('click', async () => {
    if (!lastCalculation) return;
    const r = lastCalculation;
    const policyName =
      r.policy === RETAKE_POLICIES.REPLACEMENT ? 'Grade replacement' : 'Both attempts count';
    const lines = [
      'NSU CGPA Calculator (Unofficial Projection)',
      `Policy assumption: ${policyName}`,
      `Previous CGPA: ${formatCGPA(r.startingCGPA)} (${formatCredits(r.startingCredits)} credits, ${r.startingPoints.toFixed(2)} pts)`,
      `Upcoming semester: ${formatCredits(r.semesterCredits)} credits, Est. GPA: ${formatCGPA(r.semesterEstimate)}`,
      `Final total: ${r.finalPoints.toFixed(2)} pts ÷ ${formatCredits(r.finalCredits)} credits`,
      `Projected CGPA: ${formatCGPA(r.projectedCGPA)} / 4.00`,
      `Target status: ${r.targetStatus.label}`,
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      els.copyFeedback.textContent = 'Summary copied to clipboard!';
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      els.copyFeedback.textContent = ok ? 'Summary copied to clipboard!' : 'Copy unavailable';
    }
    setTimeout(() => {
      els.copyFeedback.textContent = '';
    }, 2200);
  });
}

// Initialize
initTheme();
renderScaleReference();
els.estimatorGrade.innerHTML = GRADE_OPTIONS.filter((g) => g.points > 0)
  .map((g) => `<option value="${g.value}">${g.label}</option>`)
  .join('');
initEvents();
renderAll();

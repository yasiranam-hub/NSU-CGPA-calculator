# NSU CGPA Calculator

A lightweight, mobile-friendly, privacy-first **academic projection sandbox** for North South University (NSU) students. Enter your previous academic record once, experiment with upcoming courses and retakes, and inspect the transparent formula behind your projected cumulative CGPA.

> **Disclaimer:** This is an **unofficial** personal project, not affiliated with or endorsed by North South University. All results are projections under your selected assumptions, not official probation clearance, tuition waiver, or university determinations. Always verify retake and grading rules with official NSU sources.

## Features

- **Two entry modes:**
  - **Detailed entry:** Enter previous courses (code, credits, original grade) for exact grade points and linked retakes.
  - **Quick entry:** Enter your current CGPA and counted credits for fast new-course projections (also supports manual retakes with clear assumptions).
  - Switching between modes keeps your data in memory so nothing is silently discarded.
- **Upcoming semester planner:** Add new courses and link retakes directly to previous attempts, with live grade-point delta previews.
- **Explicit retake simulation models:** Toggle between **Grade replacement** and **Both attempts count**, and compare both results side by side whenever a retake is included.
- **Target CGPA & estimator:** Preset pills (`2.00`, `2.50`, `3.00`, `3.50`) or custom target (`0.00–4.00`), evaluated explicitly as `≥ target`, plus a "Credits needed estimator" for what-if planning.
- **Transparent calculation breakdown:** Full table of previous points, removed/added points, credit changes, estimated semester GPA, and exact formula.
- **Privacy-first:** Pure static HTML/CSS/JavaScript. No backend, no login, no student IDs. Optional browser `localStorage` auto-save with a clear toggle and reset button.
- **Accessible & responsive:** Mobile-first card layout, keyboard friendly, light/dark mode toggle, and color + text status labels.

## Grading Scale (4.00)

| Grade | Points | Grade | Points |
|-------|--------|-------|--------|
| A     | 4.0    | C+    | 2.3    |
| A-    | 3.7    | C     | 2.0    |
| B+    | 3.3    | C-    | 1.7    |
| B     | 3.0    | D+    | 1.3    |
| B-    | 2.7    | D     | 1.0    |
|       |        | F     | 0.0    |

Non-numeric markers (`I`, `W`, `R`) are not automatically treated as `0.00` because their CGPA treatment depends on official policy.

## Project Structure

```text
nsu-cgpa-calculator/
├── index.html                  # Semantic mobile-first UI
├── styles.css                  # Light/dark theme & responsive layout
├── src/
│   ├── calc.js                 # Pure calculation engine (zero DOM dependencies)
│   └── app.js                  # UI controller & local state management
├── tests/
│   └── calc.test.js            # Automated unit tests (node --test)
└── .github/workflows/
    └── deploy.yml              # GitHub Pages auto-deployment
```

## Running Tests

Requires Node.js 18+:

```bash
node --test tests/calc.test.js
```

## Local Preview

Because the app uses ES modules (`type="module"`), serve it with any static HTTP server:

```bash
npx serve .
# or
python -m http.server 8000
```

Then open `http://localhost:8000` in your browser.

## Publishing with GitHub Pages

1. Push this repository to GitHub (branch `main`).
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The included [deploy.yml](.github/workflows/deploy.yml) workflow will publish the site automatically at `https://<your-username>.github.io/<repo-name>/`.

## License

MIT License — see [LICENSE](LICENSE).

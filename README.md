# Recall Radar v2.1 (Exam-Agnostic)

Exam-agnostic spaced-repetition analytics, live zero-friction queue HUD, leech repair workbench, targeted speed/weakness drills, and offline JSON telemetry bridge for RemNote.

## Key Features

1. **100% Exam-Agnostic Profiles & Live Config (`Config & Profiles` tab)**
   - Create and switch between multiple Exam/Study Profiles (or leave **Exam Date** blank for Lifelong mode).
   - Pick any **Exam Date**, **Root RemNote Folder**, **Daily New-Card Cap**, **Slow-Recall Threshold**, and **Subjects & Weightages** live inside the dashboard — or import a `priorities.json` map in 1 click.
   - 3-step subject grouping: explicit chapter overrides → RemNote subfolders → profile matchers/tags.
   - Explicit 1-to-1 **`Chapter ↔ topic_id` Alias Map** for clean external mock-tool joins.
2. **Mathematically Honest Telemetry (`src/core/metrics.ts`, `src/core/readiness.ts`)**
   - **Outlier-safe speed & study time:** Median of last 5 SRS reviews + 60-second per-review cap.
   - **Current Retrievability ($R_{\text{now}}$)** + **Unscheduled Exam-Day Decay Risk** (flags ONLY cards due *after* your exam date whose projected $R(\text{examDate}) < 85\%$).
   - **Card-Type Diagnostics** (`Basic` vs. `Cloze` vs. `MCQ` — exposes Cloze cueing).
   - **20-Minute Gap Session Segmentation** for real **Session Fatigue** (cards 1–30 vs. 31–60 vs. 61–100 vs. 101+) and **Peak-Hour Performance**.
   - **Freeze-Date Pace Forecaster:** Projects days to finish unseen cards vs. your D−14 freeze.
3. **Zero-Friction Queue HUD (`WidgetLocation.FlashcardUnder`)**
   - Live recall timer, risk badges (`Leech`, `Fragile`, `Slow`, `Exam Decay Risk`), and a single `⚑ Flag for Repair` toggle.
4. **7 Targeted Drill Modes & Repair Workbench**
   - **Leech Crusher**, **Speed Blitz**, **Weakest-30 Sprint**, **Fragile HARDs**, **Exam-Day Decay Rescue**, **Missed Last 7 Days**, and **External Mock-Gap Drill**, plus 1-click **Leech Digest Doc** and **X vs Y Contrast Card** creation inside RemNote.
5. **Offline Telemetry Bridge (`Export / Bridge` tab)**
   - 1-click **Download Snapshot JSON (v2.1)**, **Copy JSON to Clipboard**, **Download Full CSV**, **Copy Markdown Tracker Rows**, and **Import Mock Mistake Log (JSONL/JSON)** for Illusion of Competence detection.

## Commands

| Command | Shortcut | Action |
|---|---|---|
| `Recall Radar: Open Dashboard` | `/rr` | Opens the 7-tab Command Center in a split pane |
| `Recall Radar: Sync Active Profile Folder` | — | Fast scoped sync of your configured Root Folder |
| `Recall Radar: Rebuild Full KB Statistics` | — | Full background rebuild across all RemNote cards |
| `Recall Radar: Generate Leech & Weak-Spot Digest Doc` | — | Creates a dated passive revision doc in RemNote |
| `Recall Radar: Fix Window String Error` | — | Resets window layout if RemNote pane parser stalls |

## Build

```sh
cd config/recall-radar-v2
npm run check-types && npm run build
```

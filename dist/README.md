<div align="center">
  <img src="https://raw.githubusercontent.com/xoraus/Recall-Radar/main/public/icon.png" alt="Recall Radar Logo" width="120" height="120">
  <h1>Recall Radar</h1>
  <p><b>Advanced analytics and targeted practice for RemNote.</b></p>
</div>

---

**Recall Radar** is a powerful analytics and targeted practice plugin for RemNote. It acts as your study copilot, giving you deep insights into your learning patterns and letting you drill exactly what you're struggling with.

While RemNote’s built-in Spaced Repetition System (SRS) is fantastic at scheduling reviews based on when you are likely to forget a card, **Recall Radar** focuses on analyzing your *historical performance* to uncover your weakest links—whether that's a specific concept, an entire chapter, or a broad subject.

## 🌟 Why Recall Radar?

RemNote's default queue is designed for long-term retention. But what if you have an exam tomorrow and need to quickly cram your weakest areas? What if you want to know *which* topics you consistently fail at so you can re-read the material? 

Recall Radar solves this by tracking your review history and calculating a dynamic **Weakness Score** for every card. It then provides a comprehensive dashboard to visualize your stats and launch targeted practice sessions.

## ✨ Features

- 📊 **Comprehensive Dashboard**: View your overall accuracy, total reviews, longest streaks, and forgotten cards over time (Today, This Week, This Month).
- 🎯 **Targeted Practice Drills**: Don't wait for the SRS algorithm. Force a practice session for your weakest cards, cards you missed today, or cards matching a specific tag or text search.
- 🧮 **Custom Weakness Formula**: Recall Radar computes a "Weakness Score" for each card using customizable weights based on:
  - Total lifetime misses
  - Consecutive misses (current wrong streak)
  - Overall accuracy percentage
  - Days since the card was last answered correctly
- 📂 **Contextual Awareness**: See your weakest *Subjects* and *Chapters* (based on your RemNote folder structure), not just individual cards.
- ⚡ **Scoped Rebuilds**: Got a massive knowledge base? Rebuild stats for just the document you are currently studying, or scan your entire database.
- 📈 **Visual Charts**: Understand your learning trends at a glance.

## 🚀 How it Works

1. **Automatic Tracking**: Once installed, Recall Radar quietly runs in the background. Every time you answer a flashcard in RemNote's normal queue, Recall Radar logs the outcome and updates the card's stats.
2. **Dashboard Activation**: Open the dashboard via the Omnibar by typing `/rr` or selecting `Recall Radar: Open Dashboard`. It opens seamlessly in a 50/50 split pane next to your notes.
3. **Rebuilding Stats**: On first run (or whenever you want to sync historical data), click **Rebuild This Doc** to scan the document you're currently viewing, or run the `/Recall Radar: Rebuild All Statistics` command to scan your entire knowledge base.

## 🛠️ Usage & Commands

| Command | Action |
| :--- | :--- |
| `/rr` (Open Dashboard) | Opens the main Recall Radar analytics dashboard in a split pane. |
| `/Recall Radar: Rebuild Statistics for Current Document` | Scans and builds statistics *only* for the document you currently have open. Extremely fast for large knowledge bases. |
| `/Recall Radar: Rebuild All Statistics` | Scans your entire RemNote knowledge base. Best run initially to build your historical cache. |
| `/Recall Radar: Fix Window String Error` | (Troubleshooting) Use this if your window layout ever gets permanently stuck or frozen due to a RemNote pane-parsing bug with hyphenated document names. |

## ⚙️ Settings & Customization

You can fine-tune how Recall Radar identifies "weak" cards by adjusting the formula weights in the plugin settings:

- **Weakness weight: total misses**: How much raw incorrect answers penalize a card.
- **Weakness weight: consecutive misses**: Heavily penalizes cards you are *currently* failing repeatedly.
- **Weakness weight: (100 - accuracy)**: Factors in your overall success rate for the card.
- **Weakness weight: days since last correct**: Penalizes cards that haven't been successfully recalled recently.
- **Minimum miss count / accuracy threshold**: Define the baseline for what qualifies a card to appear in your "Weak Cards" list.
- **Feed Scheduler**: Choose whether your targeted practice drills in Recall Radar should update RemNote's official SRS schedule.

## 🤝 Complementing RemNote

Recall Radar doesn't replace RemNote's spaced repetition—it enhances it. 
- Use **RemNote** for your daily, long-term memory maintenance.
- Use **Recall Radar** for pre-exam cramming, identifying structural knowledge gaps, and reviewing your study analytics.

## 💻 Development & Technical Architecture

Recall Radar is built with React, TypeScript, and the RemNote Plugin SDK. The architecture is designed to handle massive knowledge bases (100,000+ Rems) without blocking RemNote's UI thread.

### Core Modules

- `src/lib/storage.ts`: Manages caching using RemNote's Key-Value store. Instead of parsing the entire knowledge base on every load, stats are cached and incrementally updated.
- `src/lib/stats.ts`: Houses the core logic for querying RemNote's internal `repetitionHistory`, calculating the dynamic Weakness Score, and walking the Rem tree to determine context (e.g., resolving the top-level "Notebook" name).
- `src/lib/reviewTracker.ts`: Handles background synchronization. Listens to `AppEvents.QueueCompleteCard` for real-time updates and manages the batch-processing logic for the `/rebuild` commands.
- `src/lib/analytics.ts`: Aggregates raw card statistics into the high-level metrics displayed on the dashboard (e.g., accuracy, streaks, top forgotten).
- `src/widgets/dashboard.tsx`: The main React component that renders the split-pane analytics UI and practice drill interfaces.

### Performance Optimizations

Because querying tens of thousands of cards via Inter-Process Communication (IPC) can freeze the UI, Recall Radar implements several safeguards:
1. **Batch Processing**: Background rebuilds yield to the main thread every 200 cards using `setTimeout(0)`.
2. **IPC Timeouts**: Tree-crawling functions (like finding a card's parent document) are capped at a maximum depth and wrapped in `Promise.race` timeouts to prevent a single corrupted or excessively deep Rem from stalling the rebuild.
3. **Scoped Rebuilds**: Users can optionally rebuild stats *only* for the currently focused document, reducing the search space from thousands of cards to just a few dozen.

### Getting Started for Contributors

1. Clone the repository and run `npm install`.
2. Run `npm run dev` to start the local development server.
3. In RemNote, go to Settings -> Plugins -> Build -> Add Local Plugin, and point it to the local port (default 8080).
4. Run `npm run check-types` to ensure TypeScript compliance.
5. Run `npm run build` to generate the production bundle in the `dist/` folder.

---

*Built with ❤️ for the RemNote community.*

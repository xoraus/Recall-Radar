import {
  AppEvents,
  declareIndexPlugin,
  ReactRNPlugin,
  WidgetLocation,
} from '@remnote/plugin-sdk';
import { rebuildAllStats, resolveCompletedCardId, updateSingleCardStats } from '../lib/reviewTracker';
import { getLastRebuildTime } from '../lib/storage';
import { DEFAULT_WEIGHTS } from '../lib/types';

async function registerSettings(plugin: ReactRNPlugin) {
  const settingDefs = [
    () => plugin.settings.registerNumberSetting({
      id: 'rr-weight-miss',
      title: 'Weakness weight: total misses',
      defaultValue: DEFAULT_WEIGHTS.missWeight,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-weight-consecutive-miss',
      title: 'Weakness weight: consecutive misses',
      defaultValue: DEFAULT_WEIGHTS.consecutiveMissWeight,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-weight-accuracy',
      title: 'Weakness weight: (100 - accuracy)',
      defaultValue: DEFAULT_WEIGHTS.accuracyWeight,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-weight-days-since-correct',
      title: 'Weakness weight: days since last correct',
      defaultValue: DEFAULT_WEIGHTS.daysSinceCorrectWeight,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-min-miss-count',
      title: 'Minimum miss count to count as "weak"',
      defaultValue: 1,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-min-accuracy-threshold',
      title: 'Minimum accuracy % to count as "weak"',
      defaultValue: 80,
    }),
    () => plugin.settings.registerNumberSetting({
      id: 'rr-mastery-consecutive-correct',
      title: 'Practice-until-mastered: consecutive correct required',
      defaultValue: 2,
    }),
    () => plugin.settings.registerBooleanSetting({
      id: 'rr-feed-scheduler',
      title: 'Also update RemNote\u2019s built-in SRS schedule during practice sessions',
      defaultValue: true,
    }),
  ];

  // Register each setting defensively — a single failure must not abort activation.
  for (const register of settingDefs) {
    try {
      await register();
    } catch (e) {
      console.warn('[Recall Radar] Failed to register a setting (non-fatal):', e);
    }
  }
}

async function onActivate(plugin: ReactRNPlugin) {
  // ----- Settings -------------------------------------------------------
  // Each setting is wrapped individually so any failure is non-fatal.
  await registerSettings(plugin);

  // ----- Widgets --------------------------------------------------------
  try {
    await plugin.app.registerWidget('dashboard', WidgetLocation.Pane, {
      widgetTabTitle: 'Recall Radar',
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register dashboard widget:', e);
  }

  // Sidebar widget registration removed entirely to prevent RemNote from
  // attempting to parse it in the window layout, which is the root cause
  // of the "Cannot parse window string" errors on hyphenated documents.
  // try {
  //   await plugin.app.registerWidget('sidebar', WidgetLocation.RightSidebar, {
  //     dimensions: { height: 'auto', width: 350 },
  //     dontOpenByDefaultInTabLocation: true,
  //   });
  // } catch (e) {
  //   console.error('[Recall Radar] Failed to register sidebar widget:', e);
  // }

  // ----- Commands -------------------------------------------------------
  try {
    await plugin.app.registerCommand({
      id: 'rr-open-dashboard',
      name: 'Recall Radar: Open Dashboard',
      quickCode: 'rr',
      action: async () => {
        await plugin.window.openWidgetInPane('dashboard');
      },
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register rr-open-dashboard command:', e);
  }

  try {
    await plugin.app.registerCommand({
      id: 'rr-fix-window-error',
      name: 'Recall Radar: Fix Window String Error',
      action: async () => {
        try {
          const rem = await plugin.focus.getFocusedRem();
          if (rem) {
            await plugin.window.setCurrentWindowTreeFromString(rem._id);
            await plugin.app.toast('Window layout reset! The errors should stop now.');
          } else {
            await plugin.app.toast('Please focus on a document first to reset the layout.');
          }
        } catch (e) {
          await plugin.app.toast('Failed to reset window layout.');
        }
      },
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register rr-fix-window-error command:', e);
  }

  try {
    await plugin.app.registerCommand({
      id: 'rr-rebuild-stats',
      name: 'Recall Radar: Rebuild All Statistics',
      action: async () => {
        await plugin.app.toast('Recall Radar: rebuilding all statistics\u2026');
        try {
          await rebuildAllStats(plugin);
          await plugin.app.toast('Recall Radar: statistics rebuilt successfully.');
        } catch (e: any) {
          await plugin.app.toast(`Recall Radar rebuild failed: ${e?.message ?? e}`);
        }
      },
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register rr-rebuild-stats command:', e);
  }

  try {
    await plugin.app.registerCommand({
      id: 'rr-rebuild-focused',
      name: 'Recall Radar: Rebuild Statistics for Current Document',
      action: async () => {
        await plugin.app.toast('Recall Radar: rebuilding statistics for current document\u2026');
        try {
          await rebuildAllStats(plugin, undefined, 200, true);
          await plugin.app.toast('Recall Radar: document statistics rebuilt.');
        } catch (e: any) {
          await plugin.app.toast(
            e?.message?.includes('No focused')
              ? 'Recall Radar: Please open a document first.'
              : `Recall Radar rebuild failed: ${e?.message ?? e}`
          );
        }
      },
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register rr-rebuild-focused command:', e);
  }

  // --- Automatic review tracking -----------------------------------------
  // Fires once per answered card in the normal flashcard queue. We only
  // touch the single affected card's cache entry (see reviewTracker.ts),
  // so this adds negligible overhead to normal reviews.
  try {
    plugin.event.addListener(AppEvents.QueueCompleteCard, undefined, async (...args: any[]) => {
      try {
        const cardId = await resolveCompletedCardId(plugin, ...args);
        if (cardId) {
          await updateSingleCardStats(plugin, cardId);
        }
      } catch (e) {
        console.warn('[Recall Radar] Failed to update single card stats (non-fatal):', e);
      }
    });
  } catch (e) {
    console.warn('[Recall Radar] Failed to register QueueCompleteCard listener:', e);
  }

  // Safety net: run a full background rebuild whenever a queue session ends.
  // Uses the non-scoped card.getAll() path — no focused document required.
  // rebuildAllStats yields to the UI thread every 200 cards, never blocks.
  try {
    plugin.event.addListener(AppEvents.QueueExit, undefined, async () => {
      rebuildAllStats(plugin).catch((e) => {
        console.warn('[Recall Radar] Background rebuild after QueueExit failed (non-fatal):', e);
      });
    });
  } catch (e) {
    console.warn('[Recall Radar] Failed to register QueueExit listener:', e);
  }

  // Build the cache on first install if it doesn't exist yet.
  try {
    const lastRebuild = await getLastRebuildTime(plugin);
    if (!lastRebuild) {
      // Fire and forget; the dashboard shows a "building..." state until done.
      rebuildAllStats(plugin).catch((e) => {
        console.warn('[Recall Radar] Initial rebuild failed (non-fatal):', e);
      });
    }
  } catch (e) {
    console.warn('[Recall Radar] Could not check last rebuild time:', e);
  }
}

async function onDeactivate(_: ReactRNPlugin) {
  // No teardown required: registerWidget/registerCommand/settings are
  // automatically cleaned up by RemNote when the plugin is disabled.
}

declareIndexPlugin(onActivate, onDeactivate);

import {
  AppEvents,
  declareIndexPlugin,
  PluginCommandMenuLocation,
  ReactRNPlugin,
  SpecialPluginCallback,
  WidgetLocation,
} from '@remnote/plugin-sdk';
import {
  extractCardIdFromEvent,
  handleQueueLoadCard,
  rebuildMetrics,
  updateSingleCard,
} from '../core/scanner';
import {
  getLastRebuildTime,
  getSettings,
  loadAllMetrics,
  loadTriageMap,
  setActiveQueueCard,
  setFocusChapterRequest,
  setInjectionSessionCount,
} from '../core/storage';
import { pickNextInjectedCard } from '../core/drills';
import { createLeechDigestDocInRemNote } from '../core/repair';
import { richTextToPlain } from '../core/richtext';

async function onActivate(plugin: ReactRNPlugin) {
  // 1. Main Dashboard Pane (RightSidebar intentionally omitted to avoid window-string parser bug)
  try {
    await plugin.app.registerWidget('dashboard', WidgetLocation.Pane, {
      widgetTabTitle: 'Recall Radar',
    });
  } catch (e) {
    console.error('[Recall Radar] Failed to register dashboard pane:', e);
  }

  // 2. Zero-Friction Live Queue HUD (WidgetLocation.FlashcardUnder)
  try {
    const flashcardUnder = (WidgetLocation as any).FlashcardUnder;
    if (flashcardUnder) {
      await plugin.app.registerWidget('queue_hud', flashcardUnder, {
        dimensions: { height: 'auto', width: '100%' },
      });
    }
  } catch (e) {
    console.warn('[Recall Radar] FlashcardUnder widget unavailable on this SDK:', e);
  }

  // 3. Document Menu Quick Actions (PluginCommandMenuLocation.DocumentMenu)
  try {
    const docMenuLoc = (PluginCommandMenuLocation as any).DocumentMenu;
    if (docMenuLoc && typeof (plugin.app as any).registerMenuItem === 'function') {
      await (plugin.app as any).registerMenuItem({
        id: 'rr2-doc-analyze',
        location: docMenuLoc,
        name: 'Recall Radar: Analyze Chapter',
        action: async () => {
          const focused = await plugin.focus.getFocusedRem();
          if (focused) {
            const title = await richTextToPlain(plugin, focused.text, 120);
            await setFocusChapterRequest(plugin, {
              documentId: focused._id,
              documentName: title || 'Current Chapter',
              autoStartDrill: false,
              requestedAt: Date.now(),
            });
          }
          await plugin.window.openWidgetInPane('dashboard');
        },
      });
      await (plugin.app as any).registerMenuItem({
        id: 'rr2-doc-drill',
        location: docMenuLoc,
        name: 'Recall Radar: Drill Weak Cards in Chapter',
        action: async () => {
          const focused = await plugin.focus.getFocusedRem();
          if (focused) {
            const title = await richTextToPlain(plugin, focused.text, 120);
            await setFocusChapterRequest(plugin, {
              documentId: focused._id,
              documentName: title || 'Current Chapter',
              autoStartDrill: true,
              requestedAt: Date.now(),
            });
          }
          await plugin.window.openWidgetInPane('dashboard');
        },
      });
    }
  } catch (e) {
    console.warn('[Recall Radar] DocumentMenu items unavailable:', e);
  }

  // 4. Omnibar Commands
  const commands = [
    {
      id: 'rr2-open-dashboard',
      name: 'Recall Radar: Open Dashboard',
      quickCode: 'rr',
      action: async () => {
        await plugin.window.openWidgetInPane('dashboard');
      },
    },
    {
      id: 'rr2-sync-folder',
      name: 'Recall Radar: Sync Active Profile Folder',
      action: async () => {
        await plugin.app.toast('Recall Radar: syncing active profile…');
        try {
          await rebuildMetrics(plugin, 'exam-folder');
          await plugin.app.toast('Recall Radar: sync complete.');
        } catch (e: any) {
          await plugin.app.toast(`Recall Radar: ${e?.message ?? e}`);
        }
      },
    },
    {
      id: 'rr2-sync-full-kb',
      name: 'Recall Radar: Rebuild Full KB Statistics',
      action: async () => {
        await plugin.app.toast('Recall Radar: rebuilding full KB…');
        try {
          await rebuildMetrics(plugin, 'full-kb');
          await plugin.app.toast('Recall Radar: full KB rebuilt.');
        } catch (e: any) {
          await plugin.app.toast(`Recall Radar: ${e?.message ?? e}`);
        }
      },
    },
    {
      id: 'rr2-generate-leech-digest',
      name: 'Recall Radar: Generate Leech & Weak-Spot Digest Doc',
      action: async () => {
        try {
          const [allMap, triageMap, settings] = await Promise.all([
            loadAllMetrics(plugin),
            loadTriageMap(plugin),
            getSettings(plugin),
          ]);
          const msg = await createLeechDigestDocInRemNote(
            plugin,
            Object.values(allMap),
            triageMap,
            settings
          );
          await plugin.app.toast(msg);
        } catch (e: any) {
          await plugin.app.toast(`Recall Radar: ${e?.message ?? e}`);
        }
      },
    },
    {
      id: 'rr2-fix-window-error',
      name: 'Recall Radar: Fix Window String Error',
      action: async () => {
        const rem = await plugin.focus.getFocusedRem();
        if (rem) {
          await plugin.window.setCurrentWindowTreeFromString(rem._id);
          await plugin.app.toast('Window layout reset.');
        } else {
          await plugin.app.toast('Focus a document first to reset the layout.');
        }
      },
    },
  ];

  for (const cmd of commands) {
    try {
      await plugin.app.registerCommand(cmd);
    } catch (e) {
      console.warn(`[Recall Radar] Command ${cmd.id} failed:`, e);
    }
  }

  // 5. Optional Native Queue Injection (SpecialPluginCallback.GetNextCard)
  try {
    const getNextCardCb = (SpecialPluginCallback as any)?.GetNextCard;
    if (getNextCardCb && typeof (plugin.app as any).registerCallback === 'function') {
      await (plugin.app as any).registerCallback(getNextCardCb, async () => {
        const settings = await getSettings(plugin);
        if (!settings.enableNativeQueueInjection) return undefined;
        const cardId = await pickNextInjectedCard(plugin, settings);
        return cardId ? { cardId } : undefined;
      });
    }
  } catch (e) {
    console.warn('[Recall Radar] GetNextCard callback registration skipped:', e);
  }

  // 6. Live Queue Event Listeners
  try {
    const loadEvent = (AppEvents as any).QueueLoadCard;
    if (loadEvent) {
      plugin.event.addListener(loadEvent, undefined, async (...args: any[]) => {
        await handleQueueLoadCard(plugin, ...args).catch(() => {});
      });
    }
  } catch {
    // non-fatal
  }

  try {
    plugin.event.addListener(AppEvents.QueueCompleteCard, undefined, async (...args: any[]) => {
      const cardId = extractCardIdFromEvent(...args);
      if (cardId) {
        await updateSingleCard(plugin, cardId).catch(() => {});
      }
    });
  } catch {
    // non-fatal
  }

  try {
    plugin.event.addListener(AppEvents.QueueExit, undefined, async () => {
      await setActiveQueueCard(plugin, undefined).catch(() => {});
      await setInjectionSessionCount(plugin, 0).catch(() => {});
      rebuildMetrics(plugin, 'exam-folder').catch(() => {
        rebuildMetrics(plugin, 'full-kb').catch(() => {});
      });
    });
  } catch {
    // non-fatal
  }

  // Initial sync on first install
  try {
    const last = await getLastRebuildTime(plugin);
    if (!last) {
      rebuildMetrics(plugin, 'exam-folder').catch(() => {
        rebuildMetrics(plugin, 'full-kb').catch(() => {});
      });
    }
  } catch {
    // ignore
  }
}

async function onDeactivate(_: ReactRNPlugin) {
  // RemNote cleans up sandboxed plugin registrations automatically.
}

declareIndexPlugin(onActivate, onDeactivate);

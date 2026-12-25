/**
 * Shared shortcut definitions for player controls and shortcut UI.
 */

/** Hotkey registrations used by usePlayerKeyboard. */
export const PLAYER_HOTKEYS = {
  togglePlay: { key: 'Space' },
  cycleSkipTimeUp: 'W',
  cycleSkipTimeDown: 'S',
  skipBackward: 'A',
  skipForward: 'D',
  skipBackwardArrow: 'ArrowLeft',
  skipForwardArrow: 'ArrowRight',
  stepFrameBackward: ',',
  stepFrameForward: '.',
  createSegment: 'N',
  pushStartTimestamp: 'E',
  pushEndTimestamp: 'F',
  toggleMute: 'M',
  toggleFullscreen: 'F11',
  toggleSubtitles: 'C',
  increaseSpeed: 'Alt+.',
  decreaseSpeed: 'Alt+,',
} as const

/** Hotkeys for stepping to the Adjacent Episode, registered by EpisodeNavigation in the header. */
export const EPISODE_HOTKEYS = {
  previousEpisode: 'Shift+P',
  nextEpisode: 'Shift+N',
} as const

/** Toggles the shortcuts dialog, registered by PlayerSettingsMenu. */
export const SHORTCUTS_DIALOG_HOTKEY = '?'

/** The shortcuts dialog's content, grouped by task: a superset of PLAYER_HOTKEYS.
 *  Includes shortcuts registered in PlayerEditor (Mod+S, Mod+C, Mod+V, Mod+Z, Mod+Shift+Z, Mod+Y,
 *  Delete, [, ], Shift+E, Shift+F),
 *  EPISODE_HOTKEYS, SHORTCUTS_DIALOG_HOTKEY and the header's search. */
export const PLAYER_SHORTCUT_GROUPS = Object.freeze([
  {
    labelKey: 'shortcuts.groupPlayback',
    shortcuts: [
      // togglePlay uses { key } shape because useHotkey receives it as a KeyboardEvent.key value
      {
        labelKey: 'shortcuts.playPause',
        hotkeys: [PLAYER_HOTKEYS.togglePlay.key],
      },
      {
        labelKey: 'shortcuts.skipBackForward',
        hotkeys: [
          PLAYER_HOTKEYS.skipBackward,
          PLAYER_HOTKEYS.skipForward,
          PLAYER_HOTKEYS.skipBackwardArrow,
          PLAYER_HOTKEYS.skipForwardArrow,
        ],
      },
      {
        labelKey: 'shortcuts.changeSkipTime',
        hotkeys: [
          PLAYER_HOTKEYS.cycleSkipTimeUp,
          PLAYER_HOTKEYS.cycleSkipTimeDown,
        ],
      },
      {
        labelKey: 'shortcuts.stepFrameBackForward',
        hotkeys: [
          PLAYER_HOTKEYS.stepFrameBackward,
          PLAYER_HOTKEYS.stepFrameForward,
        ],
      },
      {
        labelKey: 'shortcuts.increaseSpeed',
        hotkeys: [PLAYER_HOTKEYS.increaseSpeed],
      },
      {
        labelKey: 'shortcuts.decreaseSpeed',
        hotkeys: [PLAYER_HOTKEYS.decreaseSpeed],
      },
    ],
  },
  {
    labelKey: 'shortcuts.groupSegments',
    shortcuts: [
      {
        labelKey: 'editor.newSegment',
        hotkeys: [PLAYER_HOTKEYS.createSegment],
      },
      {
        labelKey: 'shortcuts.setStartTime',
        hotkeys: [PLAYER_HOTKEYS.pushStartTimestamp],
      },
      {
        labelKey: 'shortcuts.setEndTime',
        hotkeys: [PLAYER_HOTKEYS.pushEndTimestamp],
      },
      { labelKey: 'shortcuts.seekToStart', hotkeys: ['Shift+E'] },
      { labelKey: 'shortcuts.seekToEnd', hotkeys: ['Shift+F'] },
      { labelKey: 'shortcuts.prevSegment', hotkeys: ['['] },
      { labelKey: 'shortcuts.nextSegment', hotkeys: [']'] },
      { labelKey: 'accessibility.deleteSegment', hotkeys: ['Delete'] },
      { labelKey: 'editor.copyAll', hotkeys: ['Mod+C'] },
      { labelKey: 'editor.paste', hotkeys: ['Mod+V'] },
      { labelKey: 'shortcuts.undo', hotkeys: ['Mod+Z'] },
      { labelKey: 'shortcuts.redo', hotkeys: ['Mod+Shift+Z', 'Mod+Y'] },
      { labelKey: 'shortcuts.saveAll', hotkeys: ['Mod+S'] },
    ],
  },
  {
    labelKey: 'shortcuts.groupViewNavigation',
    shortcuts: [
      {
        labelKey: 'shortcuts.toggleMute',
        hotkeys: [PLAYER_HOTKEYS.toggleMute],
      },
      {
        labelKey: 'shortcuts.toggleSubtitles',
        hotkeys: [PLAYER_HOTKEYS.toggleSubtitles],
      },
      {
        labelKey: 'shortcuts.toggleFullscreen',
        hotkeys: [PLAYER_HOTKEYS.toggleFullscreen],
      },
      {
        labelKey: 'shortcuts.prevEpisode',
        hotkeys: [EPISODE_HOTKEYS.previousEpisode],
      },
      {
        labelKey: 'shortcuts.nextEpisode',
        hotkeys: [EPISODE_HOTKEYS.nextEpisode],
      },
      { labelKey: 'search.open', hotkeys: ['Mod+K', '/'] },
      {
        labelKey: 'player.keyboardShortcuts',
        hotkeys: [SHORTCUTS_DIALOG_HOTKEY],
      },
    ],
  },
] as const)

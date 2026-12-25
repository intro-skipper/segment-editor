import type { ParseKeys } from 'i18next'
import { useTranslation } from 'react-i18next'
import { formatForDisplay } from '@tanstack/react-hotkeys'

import { PLAYER_SHORTCUT_GROUPS } from '@/lib/player-shortcuts'
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'

/** The keys whose symbols few people know, by the key of their name. */
const NAMED_KEYS: Partial<Record<string, ParseKeys>> = {
  [formatForDisplay('Space')]: 'shortcuts.space',
  [formatForDisplay('Delete')]: 'shortcuts.delete',
}

const SHORTCUT_GROUPS_DISPLAY = PLAYER_SHORTCUT_GROUPS.map((group) => ({
  labelKey: group.labelKey,
  shortcuts: group.shortcuts.map((shortcut) => ({
    labelKey: shortcut.labelKey,
    displayKeys: shortcut.hotkeys.map((hotkey) => formatForDisplay(hotkey)),
  })),
}))

/** Every player-page shortcut, grouped by task. */
export function PlayerShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-(--spacing-dialog-wide-max-width)">
        <DialogCloseButton />
        <DialogTitle>{t('player.keyboardShortcuts')}</DialogTitle>
        <div className="flex max-h-(--spacing-popup-max-height) flex-wrap gap-x-8 gap-y-6 overflow-y-auto scroll-shade">
          {SHORTCUT_GROUPS_DISPLAY.map((group) => (
            <section key={group.labelKey} className="flex-1 basis-52">
              <h3 className="text-xs font-semibold mbe-1">
                {t(group.labelKey)}
              </h3>
              <dl>
                {group.shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.labelKey}
                    className="flex items-center justify-between gap-3 py-1.5"
                  >
                    <dt className="min-w-0">{t(shortcut.labelKey)}</dt>
                    <dd className="flex shrink-0 gap-1">
                      {shortcut.displayKeys.map((key) => {
                        const name = NAMED_KEYS[key]
                        return <kbd key={key}>{name ? t(name) : key}</kbd>
                      })}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

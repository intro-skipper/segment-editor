import { useTranslation } from 'react-i18next'
import { formatForDisplay } from '@tanstack/react-hotkeys'
import { ClipboardPaste, Loader, Save, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Pre-computed platform-aware shortcut displays for the button titles */
const MOD_S_DISPLAY = formatForDisplay('Mod+S')
const MOD_Z_DISPLAY = formatForDisplay('Mod+Z')

/** Sticky bottom toolbar: dirty/saving status plus undo, discard, paste and save. */
export function EditorActionBar({
  isDirty,
  isSaving,
  canUndo,
  segmentCount,
  onUndo,
  onDiscard,
  onPaste,
  onSave,
}: {
  isDirty: boolean
  isSaving: boolean
  canUndo: boolean
  segmentCount: number
  onUndo: () => void
  onDiscard: () => void
  onPaste: () => void
  onSave: () => void
}) {
  const { t } = useTranslation()

  return (
    <div className="sticky inset-be-0 z-20 -mx-px mbs-auto short:static side:col-span-full bg-background px-px border-bs border-border/40 pbe-safe">
      <div
        className="flex items-center justify-between gap-3 py-3"
        role="toolbar"
        aria-label={t('editor.actions', 'Segment actions')}
      >
        <p
          className="flex items-center gap-2 text-sm text-muted-foreground min-w-0"
          role="status"
          aria-live="polite"
        >
          {isDirty ? (
            <>
              <span
                className="size-2 rounded-full bg-warning shrink-0"
                aria-hidden="true"
              />
              <span className="line-clamp-2 hyphens-auto max-sm:text-xs max-[22rem]:sr-only">
                {isSaving
                  ? t('editor.saving', 'Saving…')
                  : t('editor.unsavedChanges', 'Unsaved changes')}
              </span>
            </>
          ) : (
            <span className="truncate tabular-nums">
              {t('editor.segmentCount', {
                count: segmentCount,
                defaultValue: '{{count}} segments',
              })}
            </span>
          )}
        </p>

        <div className="flex items-center gap-2 shrink-0 max-sm:gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={t('editor.undo')}
            title={`${t('editor.undo')} (${MOD_Z_DISPLAY})`}
          >
            <Undo2 className="size-4" aria-hidden="true" />
          </Button>
          {isDirty && !isSaving && (
            <Button variant="ghost" onClick={onDiscard}>
              {t('editor.discard', 'Discard')}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={onPaste}
            // On a phone, Discard needs its room.
            className={isDirty ? 'max-sm:hidden' : undefined}
            aria-label={t('editor.paste', 'Paste segment from clipboard')}
          >
            <ClipboardPaste className="size-4" aria-hidden="true" />
            <span className="max-[22rem]:hidden">
              {t('editor.paste', 'Paste')}
            </span>
          </Button>
          <Button
            onClick={onSave}
            // Keeps the focus in a time field, so an unusable time stays there to be corrected.
            onMouseDown={(event) => event.preventDefault()}
            disabled={isSaving || !isDirty}
            aria-label={t('editor.saveSegment', 'Save all segments')}
            aria-busy={isSaving}
            title={`${t('editor.saveSegment', 'Save')} (${MOD_S_DISPLAY})`}
          >
            {isSaving ? (
              <Loader className="size-4" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            {isSaving && <span className="sr-only">{t('editor.saving')}</span>}
            {t('editor.saveSegment')}
          </Button>
        </div>
      </div>
    </div>
  )
}

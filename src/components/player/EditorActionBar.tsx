import { useTranslation } from 'react-i18next'
import { formatForDisplay } from '@tanstack/react-hotkeys'
import { ClipboardPaste, Loader, Save, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { BaseItemDto } from '@/types/jellyfin'
import { NextEpisodeButton } from './NextEpisodeButton'

/** Pre-computed platform-aware shortcut displays for the button titles */
const MOD_S_DISPLAY = formatForDisplay('Mod+S')
const MOD_Z_DISPLAY = formatForDisplay('Mod+Z')

/** Sticky bottom bar: dirty/saving status plus undo, discard, paste, save and the next episode. */
export function EditorActionBar({
  item,
  canSave,
  isDirty,
  isSaving,
  canUndo,
  segmentCount,
  onUndo,
  onDiscard,
  onPaste,
  onSave,
}: {
  item: BaseItemDto
  canSave: boolean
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
    <div
      className="@container sticky inset-be-0 z-20 -mx-px mbs-auto border-bs border-border/40 bg-background px-px pbe-safe short:static side:sticky"
      data-stays
    >
      <div
        className={cn(
          'flex items-center justify-between gap-3 py-3 short:py-1.5',
          !canSave && 'flex-wrap',
        )}
        role="group"
        aria-label={t('editor.actions', 'Segment actions')}
      >
        <p
          className={cn(
            'flex items-center gap-2 text-sm text-muted-foreground min-w-0',
            canSave && isDirty && '@max-md:sr-only',
          )}
          role="status"
          aria-live="polite"
        >
          {!canSave || isDirty ? (
            <>
              <span
                className="size-2 shrink-0 rounded-full bg-warning"
                aria-hidden="true"
              />
              <span
                className={
                  canSave
                    ? 'line-clamp-2 leading-tight @max-lg:text-xs'
                    : undefined
                }
              >
                {!canSave
                  ? t('editor.cannotSave')
                  : isSaving
                    ? t('editor.saving', 'Saving…')
                    : t('editor.unsavedChanges', 'Unsaved changes')}
              </span>
            </>
          ) : (
            <span className="truncate tabular-nums @max-md:text-xs">
              {t('editor.segmentCount', {
                count: segmentCount,
                defaultValue: '{{count}} segments',
              })}
            </span>
          )}
        </p>

        <div className="ms-auto flex shrink-0 items-center gap-2 @max-md:gap-1">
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
          {/* The empty list has its own Paste. */}
          {segmentCount > 0 && (
            <Button
              variant="outline"
              // The longest translations of Discard and Save need a phone's whole bar.
              className={isDirty ? '@max-sm:hidden' : undefined}
              onClick={onPaste}
              aria-label={t('editor.paste', 'Paste segment from clipboard')}
            >
              <ClipboardPaste className="size-4" aria-hidden="true" />
              <span className={isDirty ? '@max-2xl:hidden' : '@max-sm:hidden'}>
                {t('editor.paste', 'Paste')}
              </span>
            </Button>
          )}
          <Button
            onClick={onSave}
            // Keeps the focus in a time field, so an unusable time stays there to be corrected.
            onMouseDown={(event) => event.preventDefault()}
            disabled={!canSave || isSaving || !isDirty}
            aria-label={t('editor.saveSegment', 'Save all segments')}
            aria-busy={isSaving}
            title={`${t('editor.saveSegment', 'Save')} (${MOD_S_DISPLAY})`}
          >
            {isSaving ? (
              <Loader className="size-4" aria-hidden="true" />
            ) : (
              <Save className="size-4 @max-sm:hidden" aria-hidden="true" />
            )}
            {isSaving && <span className="sr-only">{t('editor.saving')}</span>}
            {t('editor.saveSegment')}
          </Button>
          {item.Type === 'Episode' && (
            <NextEpisodeButton episode={item} isDirty={isDirty} />
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The confirmation dialogs PlayerEditor opens: clipboard import and the
 * unsaved-changes navigation guard.
 */

import { useEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useValueWhileOpen } from '@/hooks/use-value-while-open'

/** Title + description alert with the footer buttons as children. */
function EditorAlertDialog({
  open,
  onDismiss,
  title,
  description,
  popupRef,
  initialFocus,
  children,
}: {
  open: boolean
  /** Called when the dialog is closed by escape, overlay click, etc. */
  onDismiss: () => void
  title: ReactNode
  description: ReactNode
  popupRef?: RefObject<HTMLDivElement | null>
  /** The first button unless set. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss()
      }}
    >
      <AlertDialogContent ref={popupRef} initialFocus={initialFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>{children}</AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ImportSegmentsDialog({
  open,
  existingCount,
  onDismiss,
  onMerge,
  onReplace,
}: {
  open: boolean
  existingCount: number
  onDismiss: () => void
  onMerge: () => void
  onReplace: () => void
}) {
  const { t } = useTranslation()
  const shownCount = useValueWhileOpen(open, existingCount)
  const mergeRef = useRef<HTMLButtonElement>(null)

  return (
    <EditorAlertDialog
      open={open}
      onDismiss={onDismiss}
      title={t('editor.importTitle')}
      description={t('editor.importDescription', { count: shownCount })}
      initialFocus={mergeRef}
    >
      <AlertDialogCancel onClick={onDismiss}>
        {t('common.cancel', 'Cancel')}
      </AlertDialogCancel>
      <AlertDialogAction variant="outline" onClick={onReplace}>
        {t('editor.importReplace')}
      </AlertDialogAction>
      <AlertDialogAction ref={mergeRef} onClick={onMerge}>
        {t('editor.importMerge')}
      </AlertDialogAction>
    </EditorAlertDialog>
  )
}

/**
 * Navigation guard shown while edits are unsaved. During an in-flight save
 * the only exits are "stay" and "leave" (the save finishes in the
 * background). A failed save brings the first choice back.
 */
export function UnsavedChangesDialog({
  open,
  canSave,
  isSaving,
  onStay,
  onLeave,
  onDiscardAndLeave,
  onSaveAndLeave,
}: {
  open: boolean
  canSave: boolean
  isSaving: boolean
  onStay: () => void
  onLeave: () => void
  onDiscardAndLeave: () => void
  onSaveAndLeave: () => void
}) {
  const { t } = useTranslation()
  const popupRef = useRef<HTMLDivElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  // A finished save closes the dialog, which keeps its text while it fades.
  const showSaving = useValueWhileOpen(open, isSaving)
  // No button has the focus during a save, so that holding Enter on "Save &
  // leave" cannot press "Leave" before the save has succeeded.
  const focusRef = showSaving || !canSave ? popupRef : saveRef
  useEffect(() => {
    focusRef.current?.focus()
  }, [focusRef])

  return (
    <EditorAlertDialog
      open={open}
      onDismiss={onStay}
      title={
        showSaving
          ? t('editor.saveInProgressTitle', 'Save in progress')
          : canSave
            ? t('editor.unsavedTitle')
            : t('editor.cannotSave')
      }
      description={
        showSaving
          ? t(
              'editor.saveInProgressDescription',
              'Your segment edits are still being saved. If you leave now, the save will finish in the background.',
            )
          : t('editor.unsavedDescription')
      }
      popupRef={popupRef}
      initialFocus={focusRef}
    >
      {!showSaving && (
        <AlertDialogAction
          variant="destructive"
          className="sm:me-auto"
          onClick={onDiscardAndLeave}
        >
          {t('editor.discard')}
        </AlertDialogAction>
      )}
      <AlertDialogCancel onClick={onStay}>
        {showSaving ? t('editor.stay', 'Stay') : t('common.cancel', 'Cancel')}
      </AlertDialogCancel>
      {showSaving ? (
        // Cancelling the save is not safe: for older providers it deletes
        // the existing segments before recreating them, so an abort between
        // the two phases would wipe the item's segments remotely. Leaving
        // lets the in-flight save finish in the background.
        <AlertDialogAction onClick={onLeave}>
          {t('editor.leave', 'Leave')}
        </AlertDialogAction>
      ) : (
        canSave && (
          <AlertDialogAction ref={saveRef} onClick={onSaveAndLeave}>
            {t('editor.saveAndLeave')}
          </AlertDialogAction>
        )
      )}
    </EditorAlertDialog>
  )
}

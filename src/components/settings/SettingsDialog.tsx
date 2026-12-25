import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Settings2 } from 'lucide-react'

import { AppearanceSection } from './sections/AppearanceSection'
import { CodecCompatibilitySection } from './sections/CodecCompatibilitySection'
import { LanguageSection } from './sections/LanguageSection'
import { JellyfinPlaybackSyncSection } from './sections/JellyfinPlaybackSyncSection'
import { PageSizeSection } from './sections/PageSizeSection'
import { SegmentSkipModeSection } from './sections/SegmentSkipModeSection'
import { ServerConnectionSection } from './sections/ServerConnectionSection'
import { ViewModeSection } from './sections/ViewModeSection'
import { useSessionStore } from '@/stores/session-store'
import { isPluginMode } from '@/services/jellyfin'
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { IconDisc } from '@/components/ui/icon-disc'

export default function SettingsDialog({
  onOpenChangeComplete,
}: {
  onOpenChangeComplete: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const triggerRef = useRef<HTMLElement | null>(null)

  const settingsOpen = useSessionStore((s) => s.settingsOpen)
  const setSettingsOpen = useSessionStore((s) => s.setSettingsOpen)

  const pluginMode = isPluginMode()

  const handleOpenChange = (open: boolean) => {
    if (open) {
      const active = document.activeElement
      // Keep the previous trigger when focus sits on a non-HTML element (an
      // inline SVG control, or null mid-transition) so close still restores it.
      if (active instanceof HTMLElement) triggerRef.current = active
    }
    setSettingsOpen(open)
    if (!open) {
      requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }

  return (
    <Dialog
      open={settingsOpen}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-md gap-0 p-0 overflow-clip">
        <DialogCloseButton />
        <SettingsHeader title={t('settings.title')} />

        <div className="max-h-(--spacing-dialog-body-max-height) scroll-shade overflow-y-auto px-3 pbe-3">
          {!pluginMode && <ServerConnectionSection />}
          <AppearanceSection />
          <LanguageSection />
          <PageSizeSection />
          <ViewModeSection />
          <CodecCompatibilitySection />
          <SegmentSkipModeSection />
          <JellyfinPlaybackSyncSection />
        </div>
        {!pluginMode && (
          <div className="px-5 py-3 border-bs border-border/50 text-center">
            <a
              href="https://github.com/intro-skipper/.github/blob/main/PRIVACY.md#website-privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {t('settings.privacyPolicy', 'Privacy Policy')}
            </a>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SettingsHeader({ title }: { title: string }) {
  const { t } = useTranslation()

  return (
    <div className="flex items-center gap-3 px-5 pbs-5 pbe-3 pe-14">
      <IconDisc tone="primary">
        <Settings2 />
      </IconDisc>
      <div className="min-w-0">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription id="settings-description" className="sr-only">
          {t('settings.description')}
        </DialogDescription>
      </div>
    </div>
  )
}

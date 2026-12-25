import { Suspense, lazy, useState } from 'react'
import { Link, Outlet, useCanGoBack, useRouter } from '@tanstack/react-router'

import { useTranslation } from 'react-i18next'
import { ArrowLeft, Home, RefreshCw, SearchX } from 'lucide-react'
import { HotkeysProvider } from '@tanstack/react-hotkeys'

import Header from '../components/Header'
import { SettingsDialog } from '../components/lazy-components'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Toaster } from '../components/ui/sonner'
import { Button } from '../components/ui/button'
import { buttonVariants } from '../components/ui/button-variants'
import { ErrorCard } from '../components/ui/error-card'
import { isPopupFocused } from '../lib/popup-focus'
import { cn } from '../lib/utils'

import { useConnectionInit } from '../hooks/use-connection-init'
import { useIsPageShown } from '../hooks/use-is-page-shown'
import { useMountedUntilClosed } from '../hooks/use-mounted-until-closed'
import { isPluginMode } from '../services/jellyfin/core'
import { useSessionStore } from '../stores/session-store'

const loadDevTools = () => import('../components/DevTools')
const loadConnectionWizard = () =>
  import('../components/connection/ConnectionWizard')

const DevTools = import.meta.env.DEV ? lazy(loadDevTools) : null

const ConnectionWizard = lazy(() =>
  loadConnectionWizard().then((module) => ({
    default: module.ConnectionWizard,
  })),
)

const selectSettingsOpen = (
  state: ReturnType<typeof useSessionStore.getState>,
) => state.settingsOpen

const pluginMode = isPluginMode()

/** A key pressed in a dialog or a menu is not meant for the page behind it. */
const PAGE_HOTKEY_DEFAULTS = { hotkey: { enabled: () => !isPopupFocused() } }

function HeaderFallback() {
  const { t } = useTranslation()
  const router = useRouter()

  const handleRefresh = () => {
    void router.invalidate()
  }

  return (
    <header className="sticky inset-bs-0 z-40 bg-background border-be border-border/40">
      <nav className="px-fluid-md py-4">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/"
            className="font-display text-fluid-display font-semibold tracking-tight"
          >
            {t('app.name', 'Segment Editor')}
          </Link>
          <Button
            variant="subtle"
            size="icon"
            onClick={handleRefresh}
            className="size-11"
            aria-label={t('common.reload', 'Reload')}
          >
            <RefreshCw className="size-5" aria-hidden />
          </Button>
        </div>
      </nav>
    </header>
  )
}

export function NotFoundComponent() {
  const { t } = useTranslation()
  const router = useRouter()
  const canGoBack = useCanGoBack()

  return (
    <ErrorCard
      icon={<SearchX />}
      tone="muted"
      title={t('error.not_found', 'Page Not Found')}
      description={t(
        'error.not_found_description',
        "The page you're looking for doesn't exist or has been moved.",
      )}
      actions={
        <>
          {canGoBack && (
            <Button variant="outline" onClick={() => router.history.back()}>
              <ArrowLeft className="size-4" />
              {t('common.go_back', 'Go Back')}
            </Button>
          )}
          <Link
            to="/"
            className={buttonVariants()}
            data-interactive-transition="true"
          >
            <Home className="size-4" />
            {t('common.home', 'Home')}
          </Link>
        </>
      }
    />
  )
}

export function RootComponent() {
  const { t } = useTranslation()
  const showSkipToMain = !pluginMode
  const isPageShown = useIsPageShown()

  const { showWizard } = useConnectionInit()
  const settingsOpen = useSessionStore(selectSettingsOpen)
  const [settingsMounted, onSettingsOpenChangeComplete] =
    useMountedUntilClosed(settingsOpen)

  // Latch the wizard open the first time it is needed: showWizard flips
  // false as soon as auth succeeds, but the wizard must stay mounted through
  // its success step. 'closed' is sticky for the session; afterwards the
  // not-connected empty state is the entry point back to configuration.
  const [wizardState, setWizardState] = useState<'idle' | 'open' | 'closed'>(
    'idle',
  )

  if (showWizard && wizardState === 'idle') {
    setWizardState('open')
  }

  const wizardOpen = wizardState === 'open'
  const closeWizard = () => setWizardState('closed')

  const handleWizardOpenChange = (open: boolean) => {
    if (!open) closeWizard()
  }

  return (
    // `enabled` has no effect without a scope name.
    <HotkeysProvider
      scope="editor"
      enabled={isPageShown}
      defaultOptions={PAGE_HOTKEY_DEFAULTS}
    >
      <div className="flex min-h-dvh flex-col">
        {showSkipToMain ? (
          <a
            href="#main-content"
            className={cn(
              buttonVariants(),
              'sr-only focus:not-sr-only focus:absolute focus:inset-bs-4 focus:inset-s-4 focus:z-50 focus:h-9 focus:px-4 focus:whitespace-nowrap',
            )}
          >
            {t('accessibility.skipToMain', 'Skip to main content')}
          </a>
        ) : null}
        <ErrorBoundary componentName="Header" fallback={<HeaderFallback />}>
          <Header />
        </ErrorBoundary>
        <main
          id="main-content"
          aria-label={t('accessibility.mainContent', 'Main content')}
          tabIndex={-1}
          className="flex flex-1 flex-col pbe-safe outline-hidden"
        >
          <ErrorBoundary componentName="MainContent">
            <Outlet />
          </ErrorBoundary>
        </main>
        {settingsMounted ? (
          <ErrorBoundary componentName="SettingsDialog">
            <Suspense fallback={null}>
              <SettingsDialog
                onOpenChangeComplete={onSettingsOpenChangeComplete}
              />
            </Suspense>
          </ErrorBoundary>
        ) : null}
        {wizardOpen ? (
          <Suspense fallback={null}>
            <ConnectionWizard
              open={wizardOpen}
              onOpenChange={handleWizardOpenChange}
              onComplete={closeWizard}
            />
          </Suspense>
        ) : null}
        <Toaster />
        {DevTools ? (
          <Suspense fallback={null}>
            <DevTools />
          </Suspense>
        ) : null}
      </div>
    </HotkeysProvider>
  )
}

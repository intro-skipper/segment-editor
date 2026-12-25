import { useRef } from 'react'
import {
  AlertTriangle,
  Check,
  Loader,
  Server,
  Shield,
  ShieldAlert,
  ShieldOff,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  WizardActions,
  WizardBackAction,
  WizardContinueAction,
} from '../WizardActions'
import { RecommendedServerInfoScore } from '@/types/jellyfin'
import type { RecommendedServerInfo } from '@/types/jellyfin'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { getScoreDisplay } from '@/services/jellyfin/discovery'
import { staggerDelay, STAGGER_SLOW } from '@/lib/animation-utils'

interface SelectStepProps {
  servers: Array<RecommendedServerInfo>
  selectedServer: RecommendedServerInfo | null
  isLoading: boolean
  error: string | null
  onSelect: (server: RecommendedServerInfo) => void
  onBack: () => void
  onContinue: () => void
}

function renderScoreIcon(score: RecommendedServerInfoScore) {
  switch (score) {
    case RecommendedServerInfoScore.GREAT:
    case RecommendedServerInfoScore.GOOD:
      return <Shield className="size-3" aria-hidden />
    case RecommendedServerInfoScore.OK:
      return <ShieldAlert className="size-3" aria-hidden />
    default:
      return <ShieldOff className="size-3" aria-hidden />
  }
}

interface ServerItemProps {
  server: RecommendedServerInfo
  isSelected: boolean
  onSelect: () => void
  index: number
  buttonRef?: (element: HTMLButtonElement | null) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void
}

function ServerItem({
  server,
  isSelected,
  onSelect,
  index,
  buttonRef,
  onKeyDown,
}: ServerItemProps) {
  const scoreDisplay = getScoreDisplay(server.score)
  const scoreIcon = renderScoreIcon(server.score)

  const serverName = server.systemInfo?.ServerName ?? 'Jellyfin Server'
  const serverVersion = server.systemInfo?.Version ?? 'Unknown version'
  const isHttps = server.address.toLowerCase().startsWith('https://')

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onSelect}
      onKeyDown={onKeyDown}
      aria-pressed={isSelected}
      data-interactive-transition="true"
      aria-label={`${serverName} at ${server.address}, ${scoreDisplay.label} connection quality`}
      className={cn(
        'group w-full text-start px-3 py-2.5 rounded-xl',
        isSelected
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-muted/80 text-foreground',
        'animate-in fade-in motion-safe:slide-in-from-bottom-2 fill-mode-both',
      )}
      style={{ animationDelay: staggerDelay(index, STAGGER_SLOW) }}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            'size-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150',
            isSelected
              ? 'bg-primary/20 text-primary'
              : 'bg-muted/60 text-muted-foreground group-hover:bg-muted group-hover:text-foreground',
          )}
        >
          <Server className="size-5" aria-hidden />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mbe-1">
            <span className="font-medium truncate">{serverName}</span>
            {isSelected && (
              <Check className="size-4 text-primary shrink-0" aria-hidden />
            )}
          </div>

          <div className="text-sm text-muted-foreground truncate mbe-2">
            {server.address}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              variant={
                scoreDisplay.variant === 'error'
                  ? 'destructive'
                  : scoreDisplay.variant
              }
            >
              {scoreIcon}
              {scoreDisplay.label}
            </Badge>
            <Badge variant="outline">v{serverVersion}</Badge>
            {isHttps && <Badge variant="success">HTTPS</Badge>}
            {server.responseTime > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {server.responseTime}ms
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  )
}

interface ServerListProps {
  servers: Array<RecommendedServerInfo>
  selectedServer: RecommendedServerInfo | null
  onSelect: (server: RecommendedServerInfo) => void
  isLoading: boolean
  error: string | null
}

function ServerList({
  servers,
  selectedServer,
  onSelect,
  isLoading,
  error,
}: ServerListProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const focusedGenerationRef = useRef<string | null>(null)

  const discoveryGeneration = isLoading
    ? null
    : servers.map((server) => server.address).join('\u001f')

  const focusFirstServerButton = (element: HTMLButtonElement | null) => {
    if (!element || !discoveryGeneration) return
    if (focusedGenerationRef.current === discoveryGeneration) return

    focusedGenerationRef.current = discoveryGeneration
    element.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!listRef.current) return

    const buttons = Array.from(listRef.current.querySelectorAll('button'))
    const currentIndex = buttons.findIndex(
      (btn) => btn === document.activeElement,
    )

    let nextIndex = currentIndex
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        nextIndex = Math.min(currentIndex + 1, buttons.length - 1)
        break
      case 'ArrowUp':
        e.preventDefault()
        nextIndex = Math.max(currentIndex - 1, 0)
        break
      case 'Home':
        e.preventDefault()
        nextIndex = 0
        break
      case 'End':
        e.preventDefault()
        nextIndex = buttons.length - 1
        break
      default:
        return
    }
    buttons[nextIndex]?.focus()
  }

  if (isLoading) {
    return <EmptyState icon={<Loader />} message="Discovering servers…" />
  }

  if (error) {
    return (
      <EmptyState
        tone="destructive"
        icon={<ShieldOff />}
        title="Discovery Failed"
        message={error}
      />
    )
  }

  if (servers.length === 0) {
    return (
      <EmptyState
        icon={<Server />}
        title="No Servers Found"
        message="Check the server address and try again."
      />
    )
  }

  return (
    <div
      ref={listRef}
      aria-label="Discovered servers"
      className="flex flex-col gap-2"
    >
      {servers.map((server, index) => (
        <ServerItem
          key={server.address}
          server={server}
          isSelected={selectedServer?.address === server.address}
          onSelect={() => onSelect(server)}
          index={index}
          buttonRef={index === 0 ? focusFirstServerButton : undefined}
          onKeyDown={handleKeyDown}
        />
      ))}
    </div>
  )
}

export function SelectStep({
  servers,
  selectedServer,
  isLoading,
  error,
  onSelect,
  onBack,
  onContinue,
}: SelectStepProps) {
  const { t } = useTranslation()
  const serverCountText =
    servers.length === 1 ? 'Found 1 server' : `Found ${servers.length} servers`

  const isMixedContent =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    selectedServer &&
    !selectedServer.address.toLowerCase().startsWith('https://')

  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h2 className="text-lg font-semibold mbe-1">Select Server</h2>
        <p className="text-sm text-muted-foreground">{serverCountText}</p>
      </div>

      <ServerList
        servers={servers}
        selectedServer={selectedServer}
        onSelect={onSelect}
        isLoading={isLoading}
        error={error}
      />

      {isMixedContent && (
        <div
          className="flex items-start gap-3 p-3 rounded-xl bg-warning/10"
          role="alert"
        >
          <AlertTriangle
            className="size-5 text-warning shrink-0 mbs-0.5"
            aria-hidden
          />
          <div className="flex flex-col gap-1">
            <p className="font-medium text-warning">
              {t('login.http_warning.title')}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('login.http_warning.message')}
            </p>
            <p className="text-xs text-muted-foreground mbs-1">
              {t('login.http_warning.browser_recommendation')}
            </p>
          </div>
        </div>
      )}

      <WizardActions>
        <WizardBackAction onBack={onBack} disabled={isLoading} />
        <WizardContinueAction
          onContinue={onContinue}
          disabled={!selectedServer || isLoading}
        />
      </WizardActions>
    </div>
  )
}

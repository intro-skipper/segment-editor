import { useTranslation } from 'react-i18next'
import { formatForDisplay } from '@tanstack/react-hotkeys'
import { ChevronRight } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { useAdjacentEpisodes } from '@/services/items/queries'
import { useEpisodeRouteNavigation } from '@/components/header/use-episode-route-navigation'
import { Button } from '@/components/ui/button'
import { formatEpisodeLabel } from '@/lib/header-utils'
import { EPISODE_HOTKEYS } from '@/lib/player-shortcuts'

const NEXT_HOTKEY_DISPLAY = formatForDisplay(EPISODE_HOTKEYS.nextEpisode)

/** Leads to the next episode; stays visible but disabled at the last one of the series. */
export function NextEpisodeButton({
  episode,
  isDirty,
}: {
  episode: BaseItemDto
  isDirty: boolean
}) {
  const { t } = useTranslation()
  const { data: adjacent } = useAdjacentEpisodes(episode)
  const { goToEpisode } = useEpisodeRouteNavigation()
  const nextId = adjacent?.next?.Id
  const label = t('player.nextEpisode')
  const nextLabel = formatEpisodeLabel(adjacent?.next ?? null)

  return (
    <Button
      variant="outline"
      className={isDirty ? '@max-xs:hidden' : undefined}
      disabled={!nextId}
      onClick={() => {
        if (nextId) goToEpisode(nextId)
      }}
      aria-label={nextLabel ? `${label}: ${nextLabel}` : label}
      title={`${nextLabel ?? label} (${NEXT_HOTKEY_DISPLAY})`}
    >
      <span className={isDirty ? '@max-2xl:hidden' : '@max-lg:hidden'}>
        {label}
      </span>
      <ChevronRight className="size-5" aria-hidden />
    </Button>
  )
}

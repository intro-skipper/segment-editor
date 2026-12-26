import { useEffect } from 'react'
import { useHotkey } from '@tanstack/react-hotkeys'

import type { BaseItemDto } from '@/types/jellyfin'
import { useAdjacentEpisodes } from '@/services/items/queries'
import EpisodeSwitcher from '@/components/header/EpisodeSwitcher'
import { EPISODE_HOTKEYS } from '@/lib/player-shortcuts'
import { useEpisodeRouteNavigation } from './use-episode-route-navigation'

interface EpisodeNavigationProps {
  currentEpisode: BaseItemDto
  className?: string
}

/**
 * Header control for the player page: the Episode Switcher, plus Shift+N for
 * the next episode and Shift+P for the previous one.
 */
export default function EpisodeNavigation({
  currentEpisode,
  className,
}: EpisodeNavigationProps) {
  const { data: adjacent } = useAdjacentEpisodes(currentEpisode)
  const { goToEpisode, preloadEpisode } = useEpisodeRouteNavigation()
  const previous = adjacent?.previous ?? null
  const next = adjacent?.next ?? null

  // A sweep through a season waits for the next episode every time.
  const nextId = next?.Id
  useEffect(() => {
    if (nextId) preloadEpisode(nextId)
  }, [nextId, preloadEpisode])

  useHotkey(EPISODE_HOTKEYS.previousEpisode, () => {
    if (previous?.Id) goToEpisode(previous.Id)
  })
  useHotkey(EPISODE_HOTKEYS.nextEpisode, () => {
    if (next?.Id) goToEpisode(next.Id)
  })

  if (!currentEpisode.SeriesId || currentEpisode.Type !== 'Episode') return null

  return (
    <EpisodeSwitcher currentEpisode={currentEpisode} className={className} />
  )
}

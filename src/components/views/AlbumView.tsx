import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Music, Play } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { ItemImage } from '@/components/media/ItemImage'
import { InteractiveCard } from '@/components/ui/interactive-card'
import { EmptyState } from '@/components/ui/empty-state'
import { formatReadableTime, ticksToSeconds } from '@/lib/time-utils'

interface AlbumViewProps {
  album: BaseItemDto
  tracks: Array<BaseItemDto>
}

interface TrackRowProps {
  track: BaseItemDto
  trackId: string
  index: number
  onTrackSelect: (trackId: string) => void
}

const TrackRow = function TrackRowComponent({
  track,
  trackId,
  index,
  onTrackSelect,
}: TrackRowProps) {
  const { t } = useTranslation()
  const trackNumber = track.IndexNumber ?? index
  const trackName = track.Name || t('music.track', { number: trackNumber })
  const duration = track.RunTimeTicks
    ? formatReadableTime(Math.floor(ticksToSeconds(track.RunTimeTicks)))
    : '--:--'

  const handleSelectTrack = () => {
    onTrackSelect(trackId)
  }

  return (
    <InteractiveCard
      onClick={handleSelectTrack}
      aria-label={`${trackNumber}. ${trackName}, ${duration}`}
    >
      <div
        className="w-8 text-center text-muted-foreground tabular-nums"
        aria-hidden="true"
      >
        <span className="group-hover:hidden">{trackNumber}</span>
        <Play className="size-4 hidden group-hover:inline" />
      </div>

      <div className="flex-grow min-w-0">
        <p className="text-sm font-medium truncate">{trackName}</p>
      </div>

      <div className="text-sm text-muted-foreground tabular-nums">
        {duration}
      </div>
    </InteractiveCard>
  )
}

export function AlbumView({ album, tracks }: AlbumViewProps) {
  const { t } = useTranslation()
  const navigate = useNavigate({ from: '/album/$itemId' })

  const trackCount = t('music.trackCount', { count: tracks.length })
  const artistName =
    album.AlbumArtist || album.Artists?.[0] || t('music.unknownArtist')
  const handleTrackClick = (trackId: string) => {
    void navigate({
      to: '/player/$itemId',
      params: { itemId: trackId },
      search: { fetchSegments: 'true' },
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col sm:flex-row gap-fluid-md">
        <div className="shrink-0 size-(--spacing-thumbnail-sm) sm:size-(--spacing-thumbnail-md) bg-muted rounded-2xl overflow-clip mx-auto sm:mx-0">
          <ItemImage
            item={album}
            maxWidth={200}
            aspectRatio="aspect-square"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex min-w-0 flex-col justify-end text-center sm:text-start">
          <p className="text-fluid-body font-medium text-foreground break-words">
            {artistName}
          </p>
          <p className="text-sm text-muted-foreground mbs-1">
            {album.ProductionYear && `${album.ProductionYear} · `}
            {trackCount}
          </p>
        </div>
      </div>

      {tracks.length === 0 ? (
        <EmptyState icon={<Music />} message={t('music.noTracks')} />
      ) : (
        <ul className="flex flex-col gap-2 md:gap-3" aria-label={trackCount}>
          {tracks.map((track, index) => (
            <li
              key={track.Id}
              style={{
                contentVisibility: 'auto',
                containIntrinsicSize: '0 64px',
              }}
            >
              <TrackRow
                track={track}
                trackId={track.Id || ''}
                index={index + 1}
                onTrackSelect={handleTrackClick}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

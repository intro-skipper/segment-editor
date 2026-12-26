import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Disc3 } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { ItemImage } from '@/components/media/ItemImage'
import { InteractiveCard } from '@/components/ui/interactive-card'
import { EmptyState } from '@/components/ui/empty-state'

interface ArtistViewProps {
  artist: BaseItemDto
  albums: Array<BaseItemDto>
}

interface AlbumCardProps {
  album: BaseItemDto
  albumId: string
  onAlbumSelect: (albumId: string) => void
}

const AlbumCard = function AlbumCardComponent({
  album,
  albumId,
  onAlbumSelect,
}: AlbumCardProps) {
  const { t } = useTranslation()
  const albumName = album.Name || t('music.unknownAlbum')
  const year = album.ProductionYear ? ` (${album.ProductionYear})` : ''
  const ariaLabel = t('accessibility.mediaCard.viewAlbum', {
    name: `${albumName}${year}`,
  })

  const handleSelectAlbum = () => {
    onAlbumSelect(albumId)
  }

  return (
    <InteractiveCard
      variant="tile"
      onClick={handleSelectAlbum}
      aria-label={ariaLabel}
    >
      <div className="aspect-square bg-muted">
        <ItemImage
          item={album}
          maxWidth={200}
          aspectRatio="aspect-square"
          className="w-full h-full object-cover"
        />
      </div>

      <div className="px-fluid-sm py-2.5 md:py-3">
        <p
          className="text-fluid-body font-semibold truncate leading-snug text-foreground"
          title={album.Name || undefined}
        >
          {albumName}
        </p>
        {album.ProductionYear && (
          <p className="text-xs md:text-sm font-medium truncate text-muted-foreground">
            {album.ProductionYear}
          </p>
        )}
      </div>
    </InteractiveCard>
  )
}

export function ArtistView({ artist, albums }: ArtistViewProps) {
  const { t } = useTranslation()
  const navigate = useNavigate({ from: '/artist/$itemId' })

  const artistName =
    artist.Name || albums[0]?.AlbumArtist || t('music.unknownArtist')
  const handleAlbumClick = (albumId: string) => {
    void navigate({ to: '/album/$itemId', params: { itemId: albumId } })
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      {albums.length === 0 ? (
        <EmptyState icon={<Disc3 />} message={t('music.noAlbums')} />
      ) : (
        <ul
          className="grid grid-cols-media gap-fluid-md"
          aria-label={t('music.albumsBy', { name: artistName })}
        >
          {albums.map((album) => (
            <li
              key={album.Id}
              style={{
                contentVisibility: 'auto',
                containIntrinsicSize: '0 220px',
              }}
            >
              <AlbumCard
                album={album}
                albumId={album.Id || ''}
                onAlbumSelect={handleAlbumClick}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

import { lazyRouteComponent } from '@tanstack/react-router'

// Not React.lazy, which suspends once even when its code is there. React then
// shows it 300 ms late, and what is typed until then misses its field.
export const CommandPalette = lazyRouteComponent(
  () => import('@/components/header/CommandPalette'),
)

export const EpisodeNavigation = lazyRouteComponent(
  () => import('@/components/header/EpisodeNavigation'),
)

export const SettingsDialog = lazyRouteComponent(
  () => import('@/components/settings'),
)

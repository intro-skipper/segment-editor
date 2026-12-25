import { useSyncExternalStore } from 'react'
import { Toaster as Sonner } from 'sonner'
import {
  CircleCheckIcon,
  InfoIcon,
  LoaderIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import type { ToasterProps } from 'sonner'
import { buttonVariants } from '@/components/ui/button-variants'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/stores/app-store'

/**
 * Resolves the theme for sonner based on app store theme setting.
 * Handles 'auto' by detecting system preference.
 */
function resolveTheme(theme: 'auto' | 'dark' | 'light'): 'light' | 'dark' {
  if (theme === 'auto') {
    if (typeof window !== 'undefined') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    return 'light'
  }
  return theme
}

const TOAST_OFFSET = { top: '0.75rem', bottom: 'var(--spacing-toast-offset)' }

const phoneQuery = window.matchMedia('(width < 40rem) and (height >= 30rem)')
const subscribeToPhoneQuery = (listener: () => void) => {
  phoneQuery.addEventListener('change', listener)
  return () => phoneQuery.removeEventListener('change', listener)
}

/**
 * Toast notification component using sonner.
 * Integrates with the app's theme system via Zustand store.
 * Displays notifications at the bottom centre with auto-dismiss, clear of the
 * buttons in the editor's action bar. On a phone they are at the top, as they
 * would cover the segment being edited.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useAppStore((state) => state.theme)
  const resolvedTheme = resolveTheme(theme)
  const isPhone = useSyncExternalStore(
    subscribeToPhoneQuery,
    () => phoneQuery.matches,
  )

  return (
    <Sonner
      theme={resolvedTheme}
      position={isPhone ? 'top-center' : 'bottom-center'}
      offset={TOAST_OFFSET}
      mobileOffset={TOAST_OFFSET}
      toastOptions={{
        classNames: {
          toast: 'short:py-2!',
          actionButton: cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            'h-8! rounded-lg! border! border-border! bg-transparent! px-3! text-sm! text-foreground!',
          ),
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <LoaderIcon className="size-4" aria-hidden="true" />,
      }}
      style={
        // SAFETY: CSSProperties declares no index signature for custom
        // properties, but React forwards `--*` keys to the DOM untouched.
        {
          // Above dialogs, below menus.
          zIndex: 55,
          fontFamily: 'inherit',
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border':
            'color-mix(in oklch, var(--foreground) 5%, transparent)',
          '--border-radius': 'calc(var(--radius) + 0.25rem)',
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }

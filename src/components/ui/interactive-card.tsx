import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const interactiveCardVariants = cva(
  'group w-full cursor-pointer overflow-clip rounded-2xl border border-border/50 bg-card text-start',
  {
    variants: {
      variant: {
        // not-active lets the shared press scale win over the hover lift.
        tile: 'motion-safe:hover:not-active:scale-102',
        row: 'flex items-center gap-fluid-sm p-3 hover:border-border',
      },
    },
    defaultVariants: {
      variant: 'row',
    },
  },
)

type InteractiveCardProps = React.ComponentProps<'button'> &
  VariantProps<typeof interactiveCardVariants> & {
    'data-grid-index'?: number
  }

/**
 * Clickable card for media tiles and list rows. Owns the card chrome and hover
 * feedback so callers only add layout. `tile` is for image-led grid cells,
 * `row` for horizontal list entries.
 */
export function InteractiveCard({
  variant,
  className,
  ...props
}: InteractiveCardProps) {
  return (
    <button
      type="button"
      data-interactive-transition="true"
      className={cn(interactiveCardVariants({ variant }), className)}
      {...props}
    />
  )
}

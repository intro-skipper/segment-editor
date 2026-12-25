import { cva } from 'class-variance-authority'

/**
 * Button component variants.
 *
 * Touch target compliance (WCAG 2.5.5):
 * - All interactive sizes meet 44x44px minimum on touch devices via CSS media query
 * - Visual sizes may be smaller but touch area is expanded via CSS
 * - See styles.css `@media (pointer: coarse)` for touch target expansion
 */
export const buttonVariants = cva(
  "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-full border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none shrink-0 [&_svg]:shrink-0 outline-hidden group/button select-none",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/80',
        outline:
          'border-border bg-input/30 hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-checked:border-primary aria-checked:bg-primary/10 aria-checked:text-primary aria-checked:hover:bg-primary/15',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
        /** Ghost with a muted resting color, for secondary icon actions. */
        'ghost-muted':
          'text-muted-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
        /** Translucent secondary, for the header's round chrome buttons. */
        subtle:
          'bg-secondary/60 text-secondary-foreground hover:bg-secondary aria-expanded:bg-secondary',
        destructive:
          'bg-destructive/10 hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/20 text-destructive focus-visible:border-destructive/40 dark:hover:bg-destructive/30',
        link: 'text-primary underline-offset-4 hover:underline',
        /** Player control bar. `aria-pressed` switches it to the active shape and tint. */
        player:
          'border-2 border-border bg-input/30 hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:rounded-3xl aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:hover:bg-primary/15',
      },
      size: {
        default:
          'h-9 gap-1.5 px-3 has-data-[icon=inline-end]:pe-2.5 has-data-[icon=inline-start]:ps-2.5',
        xs: "h-6 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1 px-3 has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2',
        lg: 'h-10 gap-1.5 px-4 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3',
        icon: 'size-9',
        'icon-xs': "size-6 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8',
        /** As `icon-sm`, as wide as a label beside the icon needs. */
        'icon-sm-label': 'h-8 min-w-8 gap-1.5 px-1.5 text-xs',
        'icon-lg': 'size-10',
        'icon-xl':
          "h-10 w-10 min-w-0 shrink touch-shrink pointer-coarse:h-12 pointer-coarse:w-12 [&_svg:not([class*='size-'])]:size-5",
        /** As `icon-xl`, with room for a label that shows from a container of `xl`. */
        'icon-xl-label':
          "h-10 w-10 min-w-0 shrink touch-shrink gap-1.5 pointer-coarse:h-12 pointer-coarse:@max-xl:w-12 [&_svg:not([class*='size-'])]:size-5 @xl:w-auto @xl:px-3.5 short:w-10 short:px-0 short:pointer-coarse:w-12",
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

import * as React from 'react'
import { useTranslation } from 'react-i18next'

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from 'lucide-react'
import type { VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button-variants'

function Pagination({ className, ...props }: React.ComponentProps<'nav'>) {
  return (
    <nav
      aria-label="pagination"
      data-slot="pagination"
      className={cn('mx-auto flex w-full justify-center', className)}
      {...props}
    />
  )
}

function PaginationContent({
  className,
  ...props
}: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn('gap-2 flex items-center', className)}
      {...props}
    />
  )
}

function PaginationItem({ ...props }: React.ComponentProps<'li'>) {
  return <li data-slot="pagination-item" {...props} />
}

type PaginationLinkProps = {
  isActive?: boolean
} & Pick<VariantProps<typeof buttonVariants>, 'size'> &
  (
    | ({ href: string } & React.ComponentProps<'a'>)
    | ({ href?: undefined } & React.ComponentProps<'button'>)
  )

function getPaginationLinkClassName({
  className,
  isActive,
  size = 'icon',
}: {
  className?: string
  isActive?: boolean
  size?: VariantProps<typeof buttonVariants>['size']
}) {
  return cn(
    'aria-disabled:pointer-events-none aria-disabled:opacity-50',
    buttonVariants({ variant: isActive ? 'default' : 'ghost', size }),
    className,
  )
}

function getPaginationLinkSharedProps({
  ariaLabel,
  className,
  isActive,
  size,
}: {
  ariaLabel?: string
  className?: string
  isActive?: boolean
  size?: VariantProps<typeof buttonVariants>['size']
}) {
  return {
    'aria-label': ariaLabel,
    'aria-current': isActive ? 'page' : undefined,
    'data-slot': 'pagination-link',
    'data-active': isActive,
    'data-interactive-transition': 'true',
    className: getPaginationLinkClassName({ className, isActive, size }),
  } as const
}

function PaginationLink(props: PaginationLinkProps) {
  if (props.href !== undefined) {
    const {
      className,
      isActive,
      size = 'icon',
      children,
      'aria-label': ariaLabel,
      ...anchorProps
    } = props
    return (
      <a
        {...getPaginationLinkSharedProps({
          ariaLabel,
          className,
          isActive,
          size,
        })}
        {...anchorProps}
      >
        {children}
      </a>
    )
  }

  const {
    className,
    isActive,
    size = 'icon',
    children,
    'aria-label': ariaLabel,
    ...buttonProps
  } = props
  return (
    <button
      type="button"
      {...getPaginationLinkSharedProps({
        ariaLabel,
        className,
        isActive,
        size,
      })}
      {...buttonProps}
    >
      {children}
    </button>
  )
}

function PaginationPrevious({
  className,
  ...props
}: React.ComponentProps<typeof PaginationLink>) {
  const { t } = useTranslation()
  return (
    <PaginationLink
      aria-label={t('accessibility.pagination.previous')}
      size="default"
      className={className}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" />
      <span className="hidden sm:block">{t('items.previousPage')}</span>
    </PaginationLink>
  )
}

function PaginationNext({
  className,
  ...props
}: React.ComponentProps<typeof PaginationLink>) {
  const { t } = useTranslation()
  return (
    <PaginationLink
      aria-label={t('accessibility.pagination.next')}
      size="default"
      className={className}
      {...props}
    >
      <span className="hidden sm:block">{t('items.nextPage')}</span>
      <ChevronRightIcon data-icon="inline-end" />
    </PaginationLink>
  )
}

function PaginationEllipsis({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "size-9 [&_svg:not([class*='size-'])]:size-4 flex items-center justify-center",
        className,
      )}
      {...props}
    >
      <MoreHorizontalIcon aria-hidden="true" />
    </span>
  )
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
}

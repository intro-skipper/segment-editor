/**
 * Zod validation schemas for runtime type validation.
 * Use schemas directly with .parse() or .safeParse() - no wrapper functions needed.
 *
 * Security: All schemas enforce strict validation to prevent injection attacks
 * and ensure data integrity before use in application logic.
 */

import * as z from 'zod/mini'

/**
 * Jellyfin ID schema - accepts both standard UUID format (with dashes)
 * and Jellyfin's 32-character hex format (without dashes).
 * Security: Strict regex prevents injection via malformed IDs.
 */
export const JellyfinIdSchema = z
  .string()
  .check(
    z.regex(
      /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i,
      'Invalid Jellyfin ID format',
    ),
  )

/** The `$itemId` path parameter every detail route takes. */
export const ItemParamsSchema = z.object({ itemId: JellyfinIdSchema })

const MediaSegmentTypeSchema = z.enum([
  'Intro',
  'Outro',
  'Preview',
  'Recap',
  'Commercial',
  'Unknown',
])

/**
 * Media segment schema with strict validation.
 * Security: Validates all fields to prevent malformed segment data.
 */
export const MediaSegmentSchema = z.object({
  Id: z.optional(JellyfinIdSchema),
  ItemId: z.optional(JellyfinIdSchema),
  Type: MediaSegmentTypeSchema,
  StartTicks: z.number().check(z.nonnegative()),
  EndTicks: z.number().check(z.nonnegative()),
})

export const MediaSegmentArraySchema = z.array(MediaSegmentSchema)

/**
 * Base item schema for Jellyfin media items.
 * Uses passthrough() to allow additional fields from API while validating core fields.
 */
const BaseItemSchema = z.looseObject({
  Id: z.optional(JellyfinIdSchema),
  Name: z.optional(z.string()),
  Type: z.optional(z.string()),
  ParentId: z.nullish(JellyfinIdSchema),
  SeriesId: z.nullish(JellyfinIdSchema),
  SeasonId: z.nullish(JellyfinIdSchema),
  RunTimeTicks: z.nullish(z.number().check(z.nonnegative())),
  IndexNumber: z.nullish(z.int()),
  ParentIndexNumber: z.nullish(z.int()),
})

export const BaseItemArraySchema = z.array(BaseItemSchema)

const VirtualFolderSchema = z.looseObject({
  Name: z.optional(z.string()),
  ItemId: z.optional(z.string()),
  CollectionType: z.nullish(z.string()),
})

export const VirtualFolderArraySchema = z.array(VirtualFolderSchema)

export const isValidItemId = (id: string | null | undefined): id is string =>
  JellyfinIdSchema.safeParse(id).success

/**
 * Safely encodes a value for use in URL path segments.
 * Security: Ensures proper encoding to prevent URL injection.
 */
export const encodeUrlParam = (value: string): string => {
  return encodeURIComponent(value)
}

import { orderVariants, planProvesAd } from '../core/merge.js';
import type { MediaItem, PlaybackPlan } from '../core/types.js';
import { AppError } from './errors.js';

export interface AudioVariantChoice {
  plan: PlaybackPlan;
  variant: MediaItem;
  provenAd: boolean;
  tried: number;
}

/**
 * Resolve variants one by one: AD-hinted first, then the others, newest first.
 * A hint is never evidence. A proven AD track wins; otherwise the first playable
 * standard variant is kept. A failed variant moves on to the next one.
 */
export async function chooseAudioVariant(
  variants: MediaItem[],
  resolve: (item: MediaItem) => Promise<PlaybackPlan>,
): Promise<AudioVariantChoice> {
  const ordered = orderVariants(variants);
  let fallback: AudioVariantChoice | null = null;
  let lastError: unknown = null;
  let tried = 0;

  for (const variant of ordered) {
    tried += 1;
    try {
      const plan = await resolve(variant);
      const provenAd = planProvesAd(plan);
      const choice: AudioVariantChoice = { plan, variant, provenAd, tried };
      if (provenAd) return choice;
      if (!fallback) fallback = choice;
    } catch (error) {
      if (error instanceof AppError && error.code === 'ABORT') throw error;
      lastError = error;
    }
  }

  if (fallback) return { ...fallback, tried };
  if (lastError instanceof Error) throw lastError;
  throw new AppError('UNAVAILABLE', 'No playable stream is available for this item.');
}

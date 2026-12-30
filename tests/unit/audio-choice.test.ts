import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import { chooseAudioVariant } from '../../src/app/audio-choice.js';
import { AppError } from '../../src/app/errors.js';
import type { MediaItem, PlaybackPlan } from '../../src/core/types.js';

function item(overrides: Partial<MediaItem> & Pick<MediaItem, 'title'>): MediaItem {
  return {
    id: overrides.id ?? overrides.title,
    source: overrides.source ?? 'zdf',
    publicUrl: overrides.publicUrl ?? 'https://www.zdf.de/video/test-100',
    adStatus: overrides.adStatus ?? AD_STATUS.UNVERIFIED,
    ...overrides,
  };
}

function plan(overrides: Partial<PlaybackPlan> = {}): PlaybackPlan {
  return {
    mediaItem: item({ title: 'Titel' }),
    kind: 'progressive',
    streamUrl: 'https://media.example/stream.mp4',
    adStatus: AD_STATUS.UNVERIFIED,
    adEvidence: AD_EVIDENCE.NONE,
    audioTracks: [],
    manifestAudioRenditions: [],
    ...overrides,
  };
}

function provenHlsPlan(title: string): PlaybackPlan {
  return plan({
    mediaItem: item({ title }),
    kind: 'hls',
    streamUrl: 'https://media.example/master.m3u8',
    adStatus: AD_STATUS.SEPARATE_AD_TRACK,
    adEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
    manifestAudioRenditions: [
      {
        index: 0,
        groupId: 'audio0',
        name: 'Audiodeskription',
        language: 'de',
        default: false,
        autoselect: false,
        channels: '2',
        characteristics: '',
        uri: 'audio/ad.m3u8',
        isAudioDescription: true,
      },
    ],
  });
}

describe('audio choice on tap', () => {
  it('step 1: tries variants with an AD hint first, then the others, newest first', async () => {
    const variants = [
      item({ id: 'plain-new', title: 'Film', publishedAt: 500 }),
      item({ id: 'hint-old', title: 'Film (Hörfassung)', publishedAt: 100 }),
      item({ id: 'plain-old', title: 'Film', publishedAt: 50 }),
      item({ id: 'hint-new', title: 'Hörfassung: Film', publishedAt: 400 }),
    ];
    const order: string[] = [];
    const choice = await chooseAudioVariant(variants, async (variant) => {
      order.push(variant.id);
      return plan({ mediaItem: variant });
    });
    expect(order).toEqual(['hint-new', 'hint-old', 'plain-new', 'plain-old']);
    expect(choice.tried).toBe(4);
    expect(choice.provenAd).toBe(false);
  });

  it('step 2: a title hint is not evidence and does not prove AD', async () => {
    const hint = item({ id: 'hint', title: 'Film (Hörfassung)' });
    const resolver = async (variant: MediaItem) => plan({ mediaItem: variant });
    const choice = await chooseAudioVariant([hint], resolver);
    expect(choice.provenAd).toBe(false);
    expect(choice.plan.adEvidence).toBe('none');
  });

  it('step 3: selects a proven AD track and otherwise plays normal audio', async () => {
    const hint = item({ id: 'hint', title: 'Hörfassung: Film', publishedAt: 200 });
    const normal = item({ id: 'normal', title: 'Film', publishedAt: 100 });
    const withProof = await chooseAudioVariant([hint, normal], async (variant) =>
      variant.id === 'hint' ? provenHlsPlan(variant.title) : plan({ mediaItem: variant }),
    );
    expect(withProof.provenAd).toBe(true);
    expect(withProof.variant.id).toBe('hint');
    expect(withProof.plan.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);

    const withoutProof = await chooseAudioVariant([hint, normal], async (variant) =>
      plan({ mediaItem: variant }),
    );
    expect(withoutProof.provenAd).toBe(false);
    expect(withoutProof.plan.adEvidence).toBe('none');
    expect(withoutProof.variant.id).toBe('hint');
  });

  it('step 4: tries the next variant when a variant fails', async () => {
    const first = item({ id: 'hint', title: 'Hörfassung: Film', publishedAt: 200 });
    const second = item({ id: 'normal', title: 'Film', publishedAt: 100 });
    const calls: string[] = [];
    const choice = await chooseAudioVariant([first, second], async (variant) => {
      calls.push(variant.id);
      if (variant.id === 'hint') {
        throw new AppError('UNAVAILABLE', 'The item is gone.');
      }
      return plan({ mediaItem: variant });
    });
    expect(calls).toEqual(['hint', 'normal']);
    expect(choice.variant.id).toBe('normal');
    expect(choice.tried).toBe(2);

    await expect(
      chooseAudioVariant([first], async () => {
        throw new AppError('UNAVAILABLE', 'The item is gone.');
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });

    await expect(
      chooseAudioVariant([first], async () => {
        throw new AppError('ABORT', 'The request was cancelled.');
      }),
    ).rejects.toMatchObject({ code: 'ABORT' });
  });
});

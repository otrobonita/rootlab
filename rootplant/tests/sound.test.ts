import { describe, expect, it } from 'vitest';
import { SOUND_VOLUME, playClick, playDetent, playSwoosh, playThunk, stopSwoosh, unlockSound } from '../src/ui/sound';

// jsdom has no AudioContext, so every sound must be a silent no-op rather than an error.
describe('UI sounds', () => {
  it('plays at 20 % volume by default', () => {
    expect(SOUND_VOLUME).toBe(0.2);
  });

  it('does nothing and does not throw without an AudioContext', () => {
    expect(() => {
      unlockSound();
      playDetent();
      playClick();
      playThunk();
      playSwoosh();
      stopSwoosh();
    }).not.toThrow();
  });
});

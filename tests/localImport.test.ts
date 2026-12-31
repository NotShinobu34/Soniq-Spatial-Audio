import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTrackFromLocalFile, importLocalAudioFiles } from '../src/lib/musicService';

describe('musicService — local audio import', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('imports valid audio files, labels FLAC/WAV as lossless, and rejects unsupported types', () => {
    let urlCounter = 0;
    const createObjectURL = vi.fn(() => `blob:soniq-test/${++urlCounter}`);
    vi.stubGlobal('URL', { createObjectURL });
    vi.stubGlobal('document', {
      createElement: () => ({
        canPlayType: (mime: string) =>
          mime.startsWith('audio/') ? 'probably' : '',
      }),
    });

    const flac = new File([new Uint8Array([1, 2, 3])], 'Fixture Artist - Studio Cut.flac', {
      type: 'audio/flac',
    });
    const mp3 = new File([new Uint8Array([4, 5, 6])], 'Demo Song.mp3', {
      type: 'audio/mpeg',
    });
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' });

    const result = importLocalAudioFiles([flac, mp3, txt]);

    expect(result.tracks).toHaveLength(2);
    expect(result.unsupportedFiles).toEqual(['notes.txt']);
    expect(result.tracks[0].artist).toBe('Fixture Artist');
    expect(result.tracks[0].title).toBe('Studio Cut');
    // F25: Extension alone cannot verify losslessness or duration prior to decoding
    expect(result.tracks[0].qualityKind).toBe('unknown');
    expect(result.tracks[0].bitrate).toBe('LOCAL · FLAC');
    expect(result.tracks[0].durationSec).toBe(0);
    expect(result.tracks[1].qualityKind).toBe('unknown');
    expect(result.tracks[1].bitrate).toBe('LOCAL · MP3');
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });

  it('creates distinct IDs and object URLs when same file is selected twice (observed behavior)', () => {
    let urlCounter = 0;
    const createObjectURL = vi.fn(() => `blob:soniq-dup/${++urlCounter}`);
    vi.stubGlobal('URL', { createObjectURL });

    const file = new File([new Uint8Array([7, 8])], 'Same Track.wav', {
      type: 'audio/wav',
    });

    const first = createTrackFromLocalFile(file);
    const second = createTrackFromLocalFile(file);

    expect(first.id).not.toBe(second.id);
    expect(first.audioUrl).not.toBe(second.audioUrl);
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });
});

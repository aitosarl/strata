export interface StereoPcmBufferLike {
  sampleRate: number;
  numSamples: number;
  left: Float32Array;
  right: Float32Array;
}

/**
 * Encodes a stereo Float32 [-1..1] PCM buffer into a standards-compliant
 * 16-bit PCM RIFF/WAVE Uint8Array (usable in both Browser and Node.js).
 */
export function encodeStereoPcm16Wav(mix: StereoPcmBufferLike): Uint8Array {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = mix.sampleRate * blockAlign;
  const dataBytes = mix.numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, mix.sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < mix.numSamples; i++) {
    const l = Math.max(-1, Math.min(1, mix.left[i]));
    const r = Math.max(-1, Math.min(1, mix.right[i]));
    view.setInt16(offset, Math.round(l * 32767), true);
    view.setInt16(offset + 2, Math.round(r * 32767), true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}

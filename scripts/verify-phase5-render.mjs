import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildPhase5RenderCommand,
  encodeStereoPcm16Wav,
  generatePhase5Subtitles,
  synthesizePhase5AudioMix,
} from '../src/ligneClaire/phase5AudioEngine.ts';

console.log('=== Phase 5 Gate Verification: Contact-Timed SFX WAV, Arabic SRT & Playwright+FFmpeg Pipeline ===');

// 1. Deterministic 48kHz stereo contact-timed SFX synthesis
const mixA = synthesizePhase5AudioMix(48000, 158205);
const mixB = synthesizePhase5AudioMix(48000, 158205);
assert.equal(mixA.sampleRate, 48000);
assert.equal(mixA.durationSec, 15.0);
assert.equal(mixA.numSamples, 720000);
assert.equal(mixA.cueTriggerCount, 11, 'Expected 8 impact sparks + 3 shot cut transitions');
assert.ok(mixA.peakAmplitude > 0.15 && mixA.peakAmplitude <= 0.96, `Unexpected peak ${mixA.peakAmplitude}`);

for (let i = 0; i < 4096; i++) {
  assert.equal(mixA.left[i], mixB.left[i], `Non-deterministic audio sample L[${i}]`);
  assert.equal(mixA.right[i], mixB.right[i], `Non-deterministic audio sample R[${i}]`);
}

// 2. RIFF/WAVE PCM16 encoding check
const wav = encodeStereoPcm16Wav(mixA);
assert.equal(wav.byteLength, 44 + mixA.numSamples * 4);
const ascii = (start, len) => String.fromCharCode(...wav.slice(start, start + len));
assert.equal(ascii(0, 4), 'RIFF');
assert.equal(ascii(8, 4), 'WAVE');
assert.equal(ascii(12, 4), 'fmt ');
assert.equal(ascii(36, 4), 'data');
console.log(
  `[PASS] 48kHz contact-timed SFX WAV verified (${(wav.byteLength / 1024).toFixed(1)} KB, ${mixA.cueTriggerCount} contact cues, peak=${mixA.peakAmplitude}).`
);

// 3. Arabic / Bilingual SRT & WebVTT subtitle generation
const srt = generatePhase5Subtitles('srt', 'bilingual');
const vtt = generatePhase5Subtitles('vtt', 'ar');
assert.ok(srt.includes('00:00:00,000 --> 00:00:03,750'));
assert.ok(srt.includes('00:00:11,250 --> 00:00:15,042'));
assert.ok(srt.includes('في روما عام ١٥٨٢'));
assert.ok(vtt.startsWith('WEBVTT'));
console.log('[PASS] Frame-aligned Arabic & English SRT/VTT subtitle tracks verified.');

// 4. Playwright + FFmpeg CLI dry-run check (1080p & 4K)
const cli4k = buildPhase5RenderCommand({ preset: '4k', burnSubtitles: true });
assert.ok(cli4k.includes('--preset 4k') && cli4k.includes('--burn-subs'));

const dryOut = execFileSync(
  'npx',
  ['tsx', 'scripts/render-phase5-video.mjs', '--dry-run', '--preset', '1080p', '--burn-subs'],
  { encoding: 'utf8' }
);
assert.ok(dryOut.includes('1920x1080 @ 24fps (361 frames)'), 'Dry-run missing 1080p frame spec');
assert.ok(dryOut.includes('libx264') && dryOut.includes('yuv420p'), 'Dry-run missing H.264 flags');

const workDir = path.resolve(process.cwd(), 'exports', '_phase5_work_1080p');
assert.ok(fs.existsSync(path.join(workDir, 'contact_sfx_48k.wav')));
assert.ok(fs.existsSync(path.join(workDir, 'arabic_vo_cues.srt')));
fs.rmSync(workDir, { recursive: true, force: true });

console.log('[PASS] Playwright + FFmpeg 1080p/4K dry-run pipeline verified cleanly.');
console.log('=== PHASE 5 GATE VERIFICATION PASSED ===');

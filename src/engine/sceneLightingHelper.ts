import type { BeatLightingConfig, ChannelPreset, UniversalBeat } from '../types/story3d';
import { getChannelDefaultLighting } from '../scene3d/sceneConfigResolvers';

/** Lightweight helper resolving beat lighting without UI inspector override wrapper. */
export function resolveBeatLighting(
  channel: ChannelPreset,
  beat: UniversalBeat
): BeatLightingConfig {
  return {
    ...getChannelDefaultLighting(channel),
    ...(beat.lighting ?? {}),
  };
}

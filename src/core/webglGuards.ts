import type * as THREE from 'three';

let cachedSoftwareWebGL: boolean | null = null;

/**
 * Detects software WebGL rasterizers (SwiftShader, llvmpipe, Mesa OffScreen, Basic Render Driver)
 * once per session so 3D stages can adapt DPR, shadow resolution, and frame pacing safely.
 */
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareWebGL !== null) return cachedSoftwareWebGL;
  if (typeof document === 'undefined') {
    cachedSoftwareWebGL = false;
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedSoftwareWebGL = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    cachedSoftwareWebGL = /SwiftShader|llvmpipe|Software|Mesa OffScreen|Basic Render Driver/i.test(
      rendererStr
    );
    return cachedSoftwareWebGL;
  } catch {
    cachedSoftwareWebGL = false;
    return false;
  }
}

/**
 * Software-WebGL GPU fence pacing helper so interactive render loops never queue frames
 * ahead on SwiftShader/llvmpipe while remaining zero-overhead on hardware GPUs.
 */
export function scheduleAfterDrawFence(
  renderer: THREE.WebGLRenderer,
  isDisposed: () => boolean,
  callback: () => void,
  useFence = true
): void {
  if (isDisposed()) return;
  if (useFence) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (sync) {
        const poll = () => {
          if (isDisposed()) {
            gl.deleteSync(sync);
            return;
          }
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
            gl.deleteSync(sync);
            requestAnimationFrame(callback);
          } else {
            setTimeout(poll, 8);
          }
        };
        setTimeout(poll, 8);
        return;
      }
    }
  }
  requestAnimationFrame(callback);
}

/**
 * postprocessing.js
 * 
 * Lightweight post-processing using A-Frame's built-in renderer.
 * NO external three.js post-processing imports needed.
 * Just provides screen-shake via CSS transform and collision flash.
 */

// ─── Screen Shake via CSS (no three.js dependency) ─────────────────
window.triggerScreenShake = function (intensity) {
  const canvas = document.querySelector('canvas');
  if (!canvas) return;

  const dur = 300; // ms
  const start = performance.now();
  const baseIntensity = (intensity || 0.015) * 800; // convert to px

  function shake() {
    const elapsed = performance.now() - start;
    if (elapsed > dur) {
      canvas.style.transform = '';
      return;
    }
    const decay = 1 - (elapsed / dur);
    const dx = (Math.random() - 0.5) * baseIntensity * decay;
    const dy = (Math.random() - 0.5) * baseIntensity * decay;
    canvas.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(shake);
  }
  requestAnimationFrame(shake);
};

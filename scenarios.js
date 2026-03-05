/**
 * scenarios.js
 * 
 * PERFORMANCE-OPTIMIZED hazard system.
 * Key changes:
 * - Only 3 triggers spawned initially (was 10)
 * - Triggers are removed from DOM after firing
 * - Hazard system tick is throttled (checks every 200ms, not every frame)
 * - Hazard cleanup is faster (2-3s instead of 4-5s)
 * - Only 1 hazard entity + 1 ring alive at a time (queue is tiny)
 * - All materials use shader: flat
 */

const SCENARIOS = [
  { id: 1, name: 'Pedestrian Crossing', type: 'pedestrian', icon: '🚶' },
  { id: 2, name: 'Car Braking Ahead', type: 'car', icon: '🚗' },
  { id: 3, name: 'Blind Spot Motorcycle', type: 'motorcycle', icon: '🏍️' },
  { id: 4, name: 'Animal Crossing', type: 'animal', icon: '🦌' }
];

// ═══════════════════════════════════════════════════════════════════
// TOAST NOTIFICATION HELPER
// ═══════════════════════════════════════════════════════════════════
function showToast(message, type, durationMs) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  // Limit to max 3 toasts at once
  while (container.children.length >= 3) {
    container.removeChild(container.firstChild);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type || 'warning'}`;

  let icon = '⚠️';
  if (type === 'danger') icon = '💥';
  if (type === 'success') icon = '✅';

  toast.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-message">${message}</span>`;
  container.appendChild(toast);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('visible'));
  });

  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 300);
  }, durationMs || 2000);
}

// ═══════════════════════════════════════════════════════════════════
// HAZARD SYSTEM
// ═══════════════════════════════════════════════════════════════════
AFRAME.registerComponent('hazard-system', {
  init: function () {
    this.player = document.getElementById('player');
    this.activeHazard = null;
    this.hazardQueue = [];
    this.furthestTriggerZ = -80;
    this.triggers = [];    // Track trigger entities for cleanup

    window.addEventListener('reaction-measured', this.onReactionMeasured.bind(this));

    this.resultStrip = document.getElementById('result-strip');
    this.flashOverlay = document.getElementById('collision-flash');

    // Only 3 initial triggers
    this.generateTriggers(3);
  },

  generateTriggers: function (count) {
    for (let i = 0; i < count; i++) {
      const scenario = SCENARIOS[Math.floor(Math.random() * SCENARIOS.length)];
      const trigger = document.createElement('a-entity');
      trigger.setAttribute('hazard-trigger', `scenario: ${scenario.id}; spawnZ: ${this.furthestTriggerZ}`);
      trigger.setAttribute('position', `0 0 ${this.furthestTriggerZ}`);
      this.el.appendChild(trigger);
      this.triggers.push(trigger);
      this.furthestTriggerZ -= (100 + Math.random() * 80);
    }
  },

  onReactionMeasured: function (e) {
    if (this.activeHazard && !this.activeHazard.reacted) {
      this.activeHazard.reactionTime = e.detail.time;
      this.activeHazard.reacted = true;
    }
  },

  // THROTTLED: only run every 200ms
  tick: function (time) {
    if (!this.player) return;
    if (time - (this._lastTick || 0) < 200) return;
    this._lastTick = time;

    const playerZ = this.player.object3D.position.z;

    // Spawn more triggers ahead (only 2 at a time)
    if (playerZ < this.furthestTriggerZ + 300) {
      this.generateTriggers(2);
    }

    // Clean up old fired triggers that are far behind the player
    for (let i = this.triggers.length - 1; i >= 0; i--) {
      const t = this.triggers[i];
      const tc = t.components['hazard-trigger'];
      if (tc && tc.triggered && t._roadZ !== undefined && t._roadZ > playerZ + 100) {
        if (t.parentNode) t.parentNode.removeChild(t);
        this.triggers.splice(i, 1);
      }
    }

    // Process active hazard
    if (!this.activeHazard || !this.activeHazard.entity) {
      if (this.hazardQueue.length > 0) {
        this.activeHazard = this.hazardQueue.shift();
      }
      return;
    }

    const haz = this.activeHazard;
    if (!haz.entity.object3D) return;

    const hazardPos = new THREE.Vector3();
    haz.entity.object3D.getWorldPosition(hazardPos);
    const playerPos = new THREE.Vector3();
    this.player.object3D.getWorldPosition(playerPos);

    const dx = Math.abs(playerPos.x - hazardPos.x);
    const dz = Math.abs(playerPos.z - hazardPos.z);

    // Collision
    if (dx < haz.collisionRadius.x && dz < haz.collisionRadius.z && !haz.collided && !haz.completed) {
      haz.collided = true;
      this.handleCollision();
      return;
    }

    // Safe passage
    if (playerPos.z < hazardPos.z - 10 && !haz.collided && !haz.completed) {
      haz.completed = true;
      this.handleSafePassage();
    }
  },

  handleCollision: function () {
    const haz = this.activeHazard;
    window.gameState.speed *= 0.15;

    if (window.triggerScreenShake) window.triggerScreenShake(0.02);
    if (this.flashOverlay) {
      this.flashOverlay.classList.add('active');
      setTimeout(() => this.flashOverlay.classList.remove('active'), 250);
    }

    showToast('COLLISION!', 'danger', 2000);

    const rt = haz.reactionTime ? `${(haz.reactionTime / 1000).toFixed(2)}s` : 'No Brake';
    this.showResultStrip(haz.name, 'COLLISION', rt, false);
    this.cleanupHazard(2500);
  },

  handleSafePassage: function () {
    const haz = this.activeHazard;
    const rt = haz.reactionTime ? `${(haz.reactionTime / 1000).toFixed(2)}s` : 'No Brake';

    showToast('Hazard Avoided', 'success', 1800);
    this.showResultStrip(haz.name, 'SAFE', rt, true);
    this.cleanupHazard(2000);
  },

  showResultStrip: function (scenario, result, reaction, isSafe) {
    if (!this.resultStrip) return;
    this.resultStrip.querySelector('.strip-title').textContent = scenario;
    this.resultStrip.querySelector('.result-val').textContent = result;
    this.resultStrip.querySelector('.result-val').className = 'strip-val result-val ' + (isSafe ? 'result-safe' : 'result-collision');
    this.resultStrip.querySelector('.reaction-val').textContent = reaction;
    this.resultStrip.classList.add('visible');

    const vrAlert = document.getElementById('vr-alert');
    if (vrAlert) {
      vrAlert.setAttribute('value', `${result}: ${scenario}`);
      setTimeout(() => vrAlert.setAttribute('value', ''), 2500);
    }
  },

  cleanupHazard: function (ms) {
    setTimeout(() => {
      if (this.resultStrip) this.resultStrip.classList.remove('visible');
      if (this.activeHazard && this.activeHazard.entity) {
        const e = this.activeHazard.entity;
        if (e.parentNode) e.parentNode.removeChild(e);
      }
      this.activeHazard = null;
    }, ms);
  }
});

// ═══════════════════════════════════════════════════════════════════
// HAZARD TRIGGER — marks itself for cleanup after firing
// ═══════════════════════════════════════════════════════════════════
AFRAME.registerComponent('hazard-trigger', {
  schema: {
    scenario: { type: 'int', default: 1 },
    spawnZ: { type: 'number', default: 0 }
  },

  init: function () {
    this.player = document.getElementById('player');
    this.triggered = false;
    this.el._roadZ = this.data.spawnZ; // For cleanup
  },

  // THROTTLED: only check every 300ms
  tick: function (time) {
    if (this.triggered || !this.player) return;
    if (time - (this._lastCheck || 0) < 300) return;
    this._lastCheck = time;

    if (this.player.object3D.position.z < this.data.spawnZ + 40) {
      this.triggered = true;
      this.spawnHazard();
    }
  },

  spawnHazard: function () {
    const scene = this.el.sceneEl;
    const hazardSys = scene.components['hazard-system'];
    const def = SCENARIOS.find(s => s.id === this.data.scenario);
    const playerPos = this.player.object3D.position;

    const hazardEntity = document.createElement('a-entity');
    let collisionRadius = { x: 2.5, z: 3.0 };

    window.gameState.reactionTimeStart = performance.now();

    switch (def.type) {
      case 'pedestrian':
        this.buildPedestrian(hazardEntity, playerPos);
        collisionRadius = { x: 1.5, z: 1.5 };
        break;
      case 'car':
        this.buildCar(hazardEntity, playerPos);
        collisionRadius = { x: 2.0, z: 3.5 };
        break;
      case 'motorcycle':
        this.buildMotorcycle(hazardEntity, playerPos);
        collisionRadius = { x: 1.5, z: 2.5 };
        break;
      case 'animal':
        this.buildAnimal(hazardEntity, playerPos);
        collisionRadius = { x: 1.5, z: 1.5 };
        break;
    }

    // Simple warning ring (1 entity)
    const ring = document.createElement('a-ring');
    ring.setAttribute('radius-inner', '2');
    ring.setAttribute('radius-outer', '2.4');
    ring.setAttribute('rotation', '-90 0 0');
    ring.setAttribute('position', '0 0.03 0');
    ring.setAttribute('material', 'shader: flat; color: #ff2222; opacity: 0.4; side: double');
    ring.setAttribute('animation', 'property: material.opacity; from: 0.4; to: 0.1; dur: 800; loop: true; dir: alternate');
    hazardEntity.appendChild(ring);

    scene.appendChild(hazardEntity);

    const hazardData = {
      name: def.name,
      entity: hazardEntity,
      reactionTime: 0,
      reacted: false,
      collided: false,
      completed: false,
      collisionRadius: collisionRadius
    };

    if (hazardSys.activeHazard && !hazardSys.activeHazard.collided && !hazardSys.activeHazard.completed) {
      hazardSys.hazardQueue.push(hazardData);
    } else {
      hazardSys.activeHazard = hazardData;
    }

    showToast(`${def.icon} ${def.name}`, 'warning', 2000);
  },

  // ─── PEDESTRIAN ─────────────────────────────────────────────────
  buildPedestrian: function (parent, playerPos) {
    const sz = playerPos.z - 40;
    parent.setAttribute('position', `-12 0 ${sz}`);

    // Simplified: 3 entities (torso, head, legs-box)
    const torso = document.createElement('a-box');
    torso.setAttribute('width', '0.45'); torso.setAttribute('height', '0.65'); torso.setAttribute('depth', '0.3');
    torso.setAttribute('position', '0 1.15 0');
    torso.setAttribute('material', 'color: #f59e0b; shader: flat');
    parent.appendChild(torso);

    const head = document.createElement('a-sphere');
    head.setAttribute('radius', '0.18');
    head.setAttribute('position', '0 1.68 0');
    head.setAttribute('segments-height', '4');
    head.setAttribute('segments-width', '6');
    head.setAttribute('material', 'color: #fcd34d; shader: flat');
    parent.appendChild(head);

    const legs = document.createElement('a-box');
    legs.setAttribute('width', '0.35'); legs.setAttribute('height', '0.7'); legs.setAttribute('depth', '0.25');
    legs.setAttribute('position', '0 0.45 0');
    legs.setAttribute('material', 'color: #1e3a5f; shader: flat');
    parent.appendChild(legs);

    parent.setAttribute('animation', `property: position; to: 12 0 ${sz}; dur: 3000; easing: linear`);
  },

  // ─── CAR ────────────────────────────────────────────────────────
  buildCar: function (parent, playerPos) {
    const sz = playerPos.z - 35;
    parent.setAttribute('position', `0 0 ${sz}`);

    // Simplified: body + cabin + 2 brake lights = 4 entities
    const body = document.createElement('a-box');
    body.setAttribute('width', '2.2'); body.setAttribute('height', '1.1'); body.setAttribute('depth', '4.5');
    body.setAttribute('position', '0 0.65 0');
    body.setAttribute('material', 'color: #1e40af; shader: flat');
    parent.appendChild(body);

    const cabin = document.createElement('a-box');
    cabin.setAttribute('width', '1.9'); cabin.setAttribute('height', '0.75'); cabin.setAttribute('depth', '2.2');
    cabin.setAttribute('position', '0 1.55 0.3');
    cabin.setAttribute('material', 'color: #1e3a8a; shader: flat');
    parent.appendChild(cabin);

    // Brake lights
    [[-0.9, 0.65, 2.28], [0.9, 0.65, 2.28]].forEach(pos => {
      const bl = document.createElement('a-sphere');
      bl.setAttribute('radius', '0.12');
      bl.setAttribute('position', pos.join(' '));
      bl.setAttribute('segments-height', '3');
      bl.setAttribute('segments-width', '4');
      bl.setAttribute('material', 'color: #ff0000; emissive: #ff0000; emissiveIntensity: 0.85; shader: flat');
      bl.setAttribute('animation', 'property: material.emissiveIntensity; from: 0.85; to: 0.2; dur: 500; loop: true; dir: alternate');
      parent.appendChild(bl);
    });

    parent.setAttribute('animation', `property: position; to: 0 0 ${sz + 15}; dur: 1600; easing: easeOutQuad`);
  },

  // ─── MOTORCYCLE ────────────────────────────────────────────────
  buildMotorcycle: function (parent, playerPos) {
    const sz = playerPos.z + 5;
    parent.setAttribute('position', `4 0 ${sz}`);

    // Simplified: bike body + rider + headlight = 3 entities
    const bike = document.createElement('a-box');
    bike.setAttribute('width', '0.5'); bike.setAttribute('height', '0.6'); bike.setAttribute('depth', '2.0');
    bike.setAttribute('position', '0 0.55 0');
    bike.setAttribute('material', 'color: #ea580c; shader: flat');
    parent.appendChild(bike);

    const rider = document.createElement('a-box');
    rider.setAttribute('width', '0.4'); rider.setAttribute('height', '0.8'); rider.setAttribute('depth', '0.35');
    rider.setAttribute('position', '0 1.2 0.1');
    rider.setAttribute('rotation', '-15 0 0');
    rider.setAttribute('material', 'color: #1c1917; shader: flat');
    parent.appendChild(rider);

    const hl = document.createElement('a-sphere');
    hl.setAttribute('radius', '0.07');
    hl.setAttribute('position', '0 0.65 -1.05');
    hl.setAttribute('segments-height', '3');
    hl.setAttribute('segments-width', '4');
    hl.setAttribute('material', 'color: #fff; emissive: #ffffaa; emissiveIntensity: 0.7; shader: flat');
    parent.appendChild(hl);

    parent.setAttribute('animation', `property: position; to: -1 0 ${playerPos.z - 65}; dur: 2200; easing: easeInOutQuad`);
  },

  // ─── ANIMAL (Deer) ──────────────────────────────────────────────
  buildAnimal: function (parent, playerPos) {
    const sz = playerPos.z - 28;
    parent.setAttribute('position', `10 0 ${sz}`);

    // Simplified: body + head + 4 legs = 6 entities
    const body = document.createElement('a-cylinder');
    body.setAttribute('radius', '0.35'); body.setAttribute('height', '1.4');
    body.setAttribute('rotation', '0 0 90');
    body.setAttribute('position', '0 0.9 0');
    body.setAttribute('segments-radial', '6');
    body.setAttribute('material', 'color: #7c4a1f; shader: flat');
    parent.appendChild(body);

    const head = document.createElement('a-sphere');
    head.setAttribute('radius', '0.2');
    head.setAttribute('position', '0 1.15 -0.75');
    head.setAttribute('segments-height', '4');
    head.setAttribute('segments-width', '5');
    head.setAttribute('material', 'color: #8b5e34; shader: flat');
    parent.appendChild(head);

    // Simplified legs (4 cylinders, animated)
    [
      { p: '-0.2 0.35 -0.4', f: '-15 0 0', t: '15 0 0' },
      { p: '0.2 0.35 -0.4', f: '15 0 0', t: '-15 0 0' },
      { p: '-0.2 0.35 0.4', f: '15 0 0', t: '-15 0 0' },
      { p: '0.2 0.35 0.4', f: '-15 0 0', t: '15 0 0' }
    ].forEach(ld => {
      const leg = document.createElement('a-cylinder');
      leg.setAttribute('radius', '0.06'); leg.setAttribute('height', '0.65');
      leg.setAttribute('position', ld.p);
      leg.setAttribute('segments-radial', '4');
      leg.setAttribute('material', 'color: #6d4c1d; shader: flat');
      leg.setAttribute('animation', `property: rotation; from: ${ld.f}; to: ${ld.t}; dur: 250; loop: true; dir: alternate`);
      parent.appendChild(leg);
    });

    parent.setAttribute('animation', `property: position; to: -10 0 ${sz}; dur: 1600; easing: linear`);
  }
});

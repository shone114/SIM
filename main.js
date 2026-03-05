/**
 * main.js
 * 
 * PERFORMANCE-OPTIMIZED version.
 * Key changes:
 * - Longer road segments (200m) with only 1 center line per segment (not 25 dashes)
 * - Max 6 segments alive at once (was 12)
 * - Only 2-3 roadside objects per segment (was 3-6)
 * - Hazard triggers are removed after firing
 * - All materials use shader: flat
 */

// ═══════════════════════════════════════════════════════════════════
// GAME STATE
// ═══════════════════════════════════════════════════════════════════
window.gameState = {
    speed: 0,
    maxSpeed: 30,
    acceleration: 7,
    braking: 22,
    steering: 1.8,
    friction: 2.0,
    engineBrake: 3.5,
    isBraking: false,
    reactionTimeStart: 0,
    gear: 1,
    rpm: 800,
    keys: { w: false, a: false, s: false, d: false }
};

// ═══════════════════════════════════════════════════════════════════
// KEYBOARD INPUT
// ═══════════════════════════════════════════════════════════════════
window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (window.gameState.keys.hasOwnProperty(key)) {
        window.gameState.keys[key] = true;
        if (key === 's' && window.gameState.reactionTimeStart > 0) {
            const reactionMs = performance.now() - window.gameState.reactionTimeStart;
            window.dispatchEvent(new CustomEvent('reaction-measured', { detail: { time: reactionMs } }));
            window.gameState.reactionTimeStart = 0;
        }
    }
});

window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (window.gameState.keys.hasOwnProperty(key)) {
        window.gameState.keys[key] = false;
    }
});

// ═══════════════════════════════════════════════════════════════════
// PROCEDURAL ENGINE AUDIO
// ═══════════════════════════════════════════════════════════════════
AFRAME.registerComponent('engine-audio', {
    init: function () {
        this.started = false;
        this.audioCtx = null;

        const startAudio = () => {
            if (this.started) return;
            this.started = true;
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();

            this.osc1 = this.audioCtx.createOscillator();
            this.osc1.type = 'sawtooth';
            this.osc1.frequency.value = 60;

            this.osc2 = this.audioCtx.createOscillator();
            this.osc2.type = 'square';
            this.osc2.frequency.value = 30;

            this.gainMain = this.audioCtx.createGain();
            this.gainMain.gain.value = 0;
            this.gain2 = this.audioCtx.createGain();
            this.gain2.gain.value = 0;

            this.filter = this.audioCtx.createBiquadFilter();
            this.filter.type = 'lowpass';
            this.filter.frequency.value = 400;
            this.filter.Q.value = 5;

            this.osc1.connect(this.gainMain);
            this.osc2.connect(this.gain2);
            this.gainMain.connect(this.filter);
            this.gain2.connect(this.filter);
            this.filter.connect(this.audioCtx.destination);
            this.osc1.start();
            this.osc2.start();

            document.removeEventListener('keydown', startAudio);
            document.removeEventListener('click', startAudio);
        };

        document.addEventListener('keydown', startAudio);
        document.addEventListener('click', startAudio);
    },

    // Throttle audio updates: only every 3rd frame
    tick: function (time) {
        if (!this.started || !this.audioCtx) return;
        if (time - (this._lastAudio || 0) < 50) return;
        this._lastAudio = time;

        const sn = window.gameState.speed / window.gameState.maxSpeed;
        this.osc1.frequency.value = 55 + sn * 140;
        this.osc2.frequency.value = (55 + sn * 140) * 0.5;
        const tv = 0.015 + sn * 0.06;
        this.gainMain.gain.value += (tv - this.gainMain.gain.value) * 0.1;
        this.gain2.gain.value += (tv * 0.4 - this.gain2.gain.value) * 0.1;
        this.filter.frequency.value = 300 + sn * 800;
    }
});

// ═══════════════════════════════════════════════════════════════════
// DRIVING CONTROLS
// ═══════════════════════════════════════════════════════════════════
AFRAME.registerComponent('driving-controls', {
    init: function () {
        this.direction = new THREE.Vector3(0, 0, -1);
        this.currentTilt = 0;
        this.speedValue = document.getElementById('speed-value');
        this.gaugeFill = document.getElementById('gauge-fill');
        this.gearValue = document.getElementById('gear-value');
        this.rpmValue = document.getElementById('rpm-value');
        this.brakeLeftEl = document.getElementById('brake-left');
        this.brakeRightEl = document.getElementById('brake-right');
        this._lastBrakeState = false;
    },

    tick: function (time, timeDelta) {
        const dt = timeDelta / 1000;
        if (dt === 0 || dt > 0.1) return;

        const s = window.gameState;

        if (s.keys.w) {
            s.speed += s.acceleration * (1.0 - (s.speed / s.maxSpeed) * 0.5) * dt;
        }
        if (s.keys.s) {
            s.speed -= s.braking * dt;
        }
        if (!s.keys.w && !s.keys.s) {
            s.speed -= (s.friction + s.engineBrake * (s.speed / s.maxSpeed)) * dt;
        }
        s.speed = Math.max(0, Math.min(s.speed, s.maxSpeed));
        s.isBraking = s.keys.s;

        if (s.speed > 0.2) {
            const sf = 1.0 - (s.speed / s.maxSpeed) * 0.6;
            let turn = 0;
            if (s.keys.a) turn += s.steering * sf * dt;
            if (s.keys.d) turn -= s.steering * sf * dt;
            this.el.object3D.rotation.y += turn;
            const tt = turn * 12;
            this.currentTilt += (tt - this.currentTilt) * 0.08;
            this.el.object3D.rotation.z = this.currentTilt;
        } else {
            this.currentTilt *= 0.92;
            this.el.object3D.rotation.z = this.currentTilt;
        }

        this.direction.set(0, 0, -1);
        this.direction.applyEuler(this.el.object3D.rotation);
        this.el.object3D.position.addScaledVector(this.direction, s.speed * dt);
        this.el.object3D.position.x = Math.max(-10, Math.min(10, this.el.object3D.position.x));

        // Gear & RPM
        const speedKmh = Math.round(s.speed * 3.6);
        if (speedKmh < 15) s.gear = 1;
        else if (speedKmh < 35) s.gear = 2;
        else if (speedKmh < 55) s.gear = 3;
        else if (speedKmh < 75) s.gear = 4;
        else s.gear = 5;

        const gs = [0, 15, 35, 55, 75, 110];
        s.rpm = Math.round(800 + Math.min(1, (speedKmh - gs[s.gear - 1]) / (gs[s.gear] - gs[s.gear - 1])) * 6200);

        // HUD (throttled to ~20fps)
        if (time - (this._lastHud || 0) > 50) {
            this._lastHud = time;
            if (this.speedValue) this.speedValue.textContent = speedKmh;
            if (this.gaugeFill) {
                this.gaugeFill.style.strokeDashoffset = Math.max(0, 188 - (speedKmh / 120) * 188);
            }
            if (this.gearValue) this.gearValue.textContent = s.gear;
            if (this.rpmValue) this.rpmValue.textContent = s.rpm;
        }

        // Brake Lights (only update on state change)
        if (s.isBraking !== this._lastBrakeState) {
            this._lastBrakeState = s.isBraking;
            if (this.brakeLeftEl && this.brakeRightEl) {
                const bc = s.isBraking ? '#ff1a1a' : '#330000';
                const em = s.isBraking ? '#ff0000' : '#000000';
                const ei = s.isBraking ? 0.9 : 0.1;
                this.brakeLeftEl.setAttribute('material', `color: ${bc}; emissive: ${em}; emissiveIntensity: ${ei}`);
                this.brakeRightEl.setAttribute('material', `color: ${bc}; emissive: ${em}; emissiveIntensity: ${ei}`);
            }
        }
    }
});

// ═══════════════════════════════════════════════════════════════════
// INFINITE ROAD — ULTRA-LEAN (minimal entity count)
//
// Per segment: 1 road + 1 centerline + 2 edges + 2 grass = 6 entities
//              + 2-3 roadside objects = 8-9 entities total
// Max 6 segments alive = ~54 entities for entire road
// ═══════════════════════════════════════════════════════════════════
AFRAME.registerComponent('road-system', {
    init: function () {
        this.player = document.getElementById('player');
        this.segments = [];
        this.segLen = 200;     // 200m per segment (longer = fewer segments)
        this.maxSegs = 6;      // Hard max
        this.aheadSegs = 4;
        this.nextSpawnZ = 0;
        this.roadW = 14;

        // Seed initial segments
        for (let i = 0; i < this.maxSegs; i++) {
            this.spawnSegment();
        }
    },

    spawnSegment: function () {
        const z = this.nextSpawnZ;
        this.nextSpawnZ -= this.segLen;

        const seg = document.createElement('a-entity');
        seg.setAttribute('position', `0 0 ${z}`);
        seg._roadZ = z;

        const halfLen = this.segLen / 2;

        // 1. Road surface (single plane)
        const road = document.createElement('a-plane');
        road.setAttribute('rotation', '-90 0 0');
        road.setAttribute('width', this.roadW);
        road.setAttribute('height', this.segLen);
        road.setAttribute('position', `0 0.01 ${-halfLen}`);
        road.setAttribute('material', 'color: #1a1a1a; shader: flat');
        seg.appendChild(road);

        // 2. Center line (single dashed plane — just one entity, not 25)
        const center = document.createElement('a-plane');
        center.setAttribute('rotation', '-90 0 0');
        center.setAttribute('width', '0.18');
        center.setAttribute('height', this.segLen);
        center.setAttribute('position', `0 0.025 ${-halfLen}`);
        center.setAttribute('material', 'shader: flat; color: #ffffff; opacity: 0.7');
        seg.appendChild(center);

        // 3. Edge lines (2 entities)
        [-1, 1].forEach(side => {
            const edge = document.createElement('a-plane');
            edge.setAttribute('rotation', '-90 0 0');
            edge.setAttribute('width', '0.12');
            edge.setAttribute('height', this.segLen);
            edge.setAttribute('position', `${side * (this.roadW / 2 - 0.5)} 0.02 ${-halfLen}`);
            edge.setAttribute('material', 'shader: flat; color: #ffffff; opacity: 0.4');
            seg.appendChild(edge);
        });

        // 4. Grass strips (2 entities, one per side)
        [-1, 1].forEach(side => {
            const grass = document.createElement('a-plane');
            grass.setAttribute('rotation', '-90 0 0');
            grass.setAttribute('width', '100');
            grass.setAttribute('height', this.segLen);
            grass.setAttribute('position', `${side * (this.roadW / 2 + 50)} 0 ${-halfLen}`);
            grass.setAttribute('material', 'color: #0d1a08; shader: flat');
            seg.appendChild(grass);
        });

        // 5. Roadside objects (only 2-3 per segment)
        const objCount = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < objCount; i++) {
            const d = 20 + (i / objCount) * (this.segLen - 40);
            const side = Math.random() > 0.5 ? 1 : -1;
            const xOff = (this.roadW / 2 + 3 + Math.random() * 5) * side;

            if (Math.random() < 0.5) {
                this.addTree(seg, xOff, -d);
            } else {
                this.addLamp(seg, (this.roadW / 2 + 1.5) * side, -d);
            }
        }

        this.el.appendChild(seg);
        this.segments.push(seg);
    },

    addTree: function (p, x, z) {
        const t = document.createElement('a-entity');
        t.setAttribute('position', `${x} 0 ${z}`);

        const h = 3 + Math.random() * 2;
        const trunk = document.createElement('a-cylinder');
        trunk.setAttribute('radius', '0.2');
        trunk.setAttribute('height', h);
        trunk.setAttribute('position', `0 ${h / 2} 0`);
        trunk.setAttribute('segments-radial', '6');
        trunk.setAttribute('material', 'color: #3e2723; shader: flat');
        t.appendChild(trunk);

        const fol = document.createElement('a-sphere');
        fol.setAttribute('radius', 1.5 + Math.random());
        fol.setAttribute('position', `0 ${h + 1} 0`);
        fol.setAttribute('segments-height', '4');
        fol.setAttribute('segments-width', '6');
        fol.setAttribute('material', `color: hsl(${120 + Math.floor(Math.random() * 20)}, 60%, ${25 + Math.floor(Math.random() * 10)}%); shader: flat`);
        t.appendChild(fol);

        p.appendChild(t);
    },

    addLamp: function (p, x, z) {
        const l = document.createElement('a-entity');
        l.setAttribute('position', `${x} 0 ${z}`);

        const pole = document.createElement('a-cylinder');
        pole.setAttribute('radius', '0.06');
        pole.setAttribute('height', '5');
        pole.setAttribute('position', '0 2.5 0');
        pole.setAttribute('segments-radial', '5');
        pole.setAttribute('material', 'color: #555; shader: flat');
        l.appendChild(pole);

        const bulb = document.createElement('a-sphere');
        bulb.setAttribute('radius', '0.12');
        bulb.setAttribute('position', '0 5 0');
        bulb.setAttribute('segments-height', '3');
        bulb.setAttribute('segments-width', '4');
        bulb.setAttribute('material', 'color: #ffd54f; emissive: #ffa000; emissiveIntensity: 0.8; shader: flat');
        l.appendChild(bulb);

        p.appendChild(l);
    },

    // Throttled tick — only check every 500ms
    tick: function (time) {
        if (!this.player) return;
        if (time - (this._lastCheck || 0) < 500) return;
        this._lastCheck = time;

        const pz = this.player.object3D.position.z;

        // Remove segments behind player
        while (this.segments.length > 0 && this.segments[0]._roadZ > pz + this.segLen) {
            const old = this.segments.shift();
            if (old.parentNode) old.parentNode.removeChild(old);
        }

        // Spawn new segments ahead
        while (this.nextSpawnZ > pz - this.segLen * this.aheadSegs) {
            this.spawnSegment();
        }

        // Hard cap
        while (this.segments.length > this.maxSegs) {
            const old = this.segments.shift();
            if (old.parentNode) old.parentNode.removeChild(old);
        }
    }
});

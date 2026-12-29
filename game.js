'use strict';

(function () {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    console.error('Canvas element #game-canvas not found.');
    return;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    console.error('Failed to initialize 2D rendering context.');
    return;
  }

  // Offscreen canvas for the darkness overlay mask
  const darknessCanvas = document.createElement('canvas');
  darknessCanvas.width = canvas.width;
  darknessCanvas.height = canvas.height;
  const darknessCtx = darknessCanvas.getContext('2d');

  const GameState = Object.freeze({
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    LEVEL_COMPLETE: 'LEVEL_COMPLETE',
    WIN: 'WIN',
    GAMEOVER: 'GAMEOVER',
  });

  const CONFIG = Object.freeze({
    tileSize: 40,
    playerRadius: 12,
    playerSpeed: 180,
    interactRange: 46,
    light: {
      maxEnergy: 100,
      drainRate: 2.2,
      starterDrainRate: 1.1,
      minRadius: 30,
      maxRadius: 135,
      lowThreshold: 30,
    },
    pulse: {
      cooldown: 1.5,
      speed: 260,
      maxRadius: 280,
      ringWidth: 42,
    },
  });

  const LIGHT_CONFIG = CONFIG.light;
  const PULSE_CONFIG = CONFIG.pulse;
  const TILE_SIZE = CONFIG.tileSize;

  // Legend: '#' = Wall, '.' = Floor corridor, 'S' = Start point, 'G' = Exit gate
  const LEVEL_1_MAP = [
    '################################',
    '#S....#..........#.............#',
    '###.#.#.########.#.###########.#',
    '#...#...#......#.#.#.........#.#',
    '#.#######.####.#.#.#.#######.#.#',
    '#.#.......#..#...#...#.....#.#.#',
    '#.#.#######..#########.#.#.#.#.#',
    '#.#.#......#...........#.#.#...#',
    '#.#.#.####.#############.#.###.#',
    '#...#....#.............#.#...#.#',
    '########.#############.#.###.#.#',
    '#........#...........#.#...#.#.#',
    '#.########.#########.#.###.#.#.#',
    '#.#........#.......#.#...#.#...#',
    '#.#.########.#####.#.###.#.###.#',
    '#.#..........#...#.#.....#...#.#',
    '#.############.#.#.#########.#.#',
    '#..............#.............#G#',
    '################################',
  ];

  const LEVEL_2_MAP = [
    '################################',
    '#S..#...........#..............#',
    '#.#.#.#########.#.############.#',
    '#.#...#.......#.#.#..........#.#',
    '#.#####.#####.#.#.#.########.#.#',
    '#.....#.#...#.#...#.#......#.#.#',
    '#####.#.#.#.#.#####.#.####.#.#.#',
    '#...#.#...#.#.......#.#..#.#...#',
    '#.#.#.#####.#########.#..#.###.#',
    '#.#.#.....#...........#..#...#.#',
    '#.#.#####.#############.####.#.#',
    '#.#.....#.#...........#......#.#',
    '#.#####.#.#.#########.#.######.#',
    '#.....#.#.#.#.......#.#.#......#',
    '#####.#.#.#.#.#####.#.#.#.######',
    '#.....#...#...#...#.#...#......#',
    '#.#############.#.#.##########.#',
    '#...............#.............G#',
    '################################',
  ];

  const LEVEL_MAPS = [LEVEL_1_MAP, LEVEL_2_MAP];

  // Hazards per level (coordinates in tile units, converted to world px on load)
  const LEVEL_HAZARDS = [
    [
      { col: 9, row: 1, radius: 13, type: 'patrol', vx: 55, vy: 0, minCol: 7, maxCol: 14 },
      { col: 19, row: 7, radius: 13, type: 'static' },
      { col: 11, row: 11, radius: 13, type: 'patrol', vx: 65, vy: 0, minCol: 10, maxCol: 19 },
      { col: 27, row: 15, radius: 13, type: 'static' },
    ],
    [
      { col: 6, row: 1, radius: 13, type: 'patrol', vx: 65, vy: 0, minCol: 5, maxCol: 14 },
      { col: 19, row: 3, radius: 13, type: 'patrol', vx: 70, vy: 0, minCol: 18, maxCol: 27 },
      { col: 11, row: 9, radius: 13, type: 'static' },
      { col: 13, row: 11, radius: 13, type: 'patrol', vx: 75, vy: 0, minCol: 11, maxCol: 20 },
      { col: 25, row: 15, radius: 13, type: 'static' },
    ],
  ];

  const hazards = [];
  const switches = [];
  const doors = [];

  const LEVEL_SWITCHES = [
    [
      {
        id: 'sw1',
        col: 3,
        row: 7,
        doorCol: 29,
        doorRow: 15,
      },
    ],
    [
      {
        id: 'sw2',
        col: 13,
        row: 7,
        doorCol: 30,
        doorRow: 15,
      },
    ],
  ];

  function loadSwitchesForLevel(levelNumber) {
    switches.length = 0;
    doors.length = 0;
    const defs = LEVEL_SWITCHES[levelNumber - 1] || [];
    for (const d of defs) {
      const sw = {
        id: d.id,
        x: (d.col + 0.5) * TILE_SIZE,
        y: (d.row + 0.5) * TILE_SIZE,
        radius: 10,
        active: false,
      };
      const door = {
        id: `door_${d.id}`,
        x: d.doorCol * TILE_SIZE,
        y: d.doorRow * TILE_SIZE,
        width: TILE_SIZE,
        height: TILE_SIZE,
        locked: true,
      };
      sw.door = door;
      switches.push(sw);
      doors.push(door);
    }
  }

  function loadHazardsForLevel(levelNumber) {
    hazards.length = 0;
    const defs = LEVEL_HAZARDS[levelNumber - 1] || [];
    for (const d of defs) {
      hazards.push({
        x: (d.col + 0.5) * TILE_SIZE,
        y: (d.row + 0.5) * TILE_SIZE,
        radius: d.radius || 13,
        type: d.type || 'static',
        vx: d.vx || 0,
        vy: d.vy || 0,
        minX: d.minCol !== undefined ? (d.minCol + 0.5) * TILE_SIZE : null,
        maxX: d.maxCol !== undefined ? (d.maxCol + 0.5) * TILE_SIZE : null,
        minY: d.minRow !== undefined ? (d.minRow + 0.5) * TILE_SIZE : null,
        maxY: d.maxRow !== undefined ? (d.maxRow + 0.5) * TILE_SIZE : null,
        revealTimer: 0,
      });
    }
  }

  function parseMap(grid, tileSize = TILE_SIZE) {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    const walls = [];
    const walkableZones = [];
    let startPoint = null;
    let exitGate = null;

    for (let row = 0; row < rows; row++) {
      const line = grid[row];
      for (let col = 0; col < cols; col++) {
        const ch = line[col];
        const x = col * tileSize;
        const y = row * tileSize;
        const rect = { x, y, width: tileSize, height: tileSize, row, col };

        if (ch === '#') {
          walls.push(rect);
        } else {
          walkableZones.push(rect);
          if (ch === 'S') {
            startPoint = {
              x: x + tileSize / 2,
              y: y + tileSize / 2,
              row,
              col,
            };
          } else if (ch === 'G') {
            exitGate = rect;
          }
        }
      }
    }

    return {
      grid,
      rows,
      cols,
      tileSize,
      width: cols * tileSize,
      height: rows * tileSize,
      walls,
      walkableZones,
      startPoint,
      exitGate,
    };
  }

  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: CONFIG.playerRadius,
    speed: CONFIG.playerSpeed,
    facing: 0,
  };

  function resetPlayerToStart() {
    if (currentMap && currentMap.startPoint) {
      player.x = currentMap.startPoint.x;
      player.y = currentMap.startPoint.y;
    } else {
      player.x = canvas.width / 2;
      player.y = canvas.height / 2;
    }
    player.vx = 0;
    player.vy = 0;
    player.facing = 0;
  }

  let currentMap = null;

  function loadLevel(levelNumber) {
    const index = levelNumber - 1;
    const grid = LEVEL_MAPS[index];
    if (!grid) {
      console.warn(`Level ${levelNumber} map not found.`);
      return null;
    }
    simulation.level = levelNumber;
    simulation.levelStartTime = simulation.elapsedTime;
    simulation.exitRevealTimer = 0;
    simulation.maxPulseCharges = levelNumber === 1 ? 6 : 4;
    simulation.pulseCharges = simulation.maxPulseCharges;
    simulation.emptyPulseFeedbackTimer = 0;
    currentMap = parseMap(grid, TILE_SIZE);
    resetPlayerToStart();
    loadHazardsForLevel(levelNumber);
    loadSwitchesForLevel(levelNumber);
    loadCollectiblesForLevel(levelNumber);
    return currentMap;
  }

  const VALID_STATES = new Set(Object.values(GameState));

  const LIGHT_CONFIG = Object.freeze({
    maxEnergy: 100,
    drainRate: 2.2, // energy drained per second
    minRadius: 30,
    maxRadius: 135,
    lowThreshold: 30,
  });

  const PULSE_CONFIG = Object.freeze({
    cooldown: 1.5, // seconds between pulses
    speed: 260, // expansion speed in px/s
    maxRadius: 280,
    ringWidth: 42, // thickness of the darkness cutout ring
  });

  const simulation = {
    elapsedTime: 0,
    levelStartTime: 0,
    level: 1,
    score: 0,
    paused: false,
    lightEnergy: LIGHT_CONFIG.maxEnergy,
    lightRadius: LIGHT_CONFIG.maxRadius,
    lightFlicker: 1,
    pulseCooldown: 0,
    pulseCharges: 6,
    maxPulseCharges: 6,
    emptyPulseFeedbackTimer: 0,
    exitRevealTimer: 0,
    shakeTime: 0,
    shakeDuration: 0,
    shakeIntensity: 0,
    transitionAlpha: 0,
  };

  const dustParticles = Array.from({ length: 28 }, () => ({
    angle: Math.random() * Math.PI * 2,
    dist: Math.random(),
    speed: 0.15 + Math.random() * 0.35,
    drift: (Math.random() - 0.5) * 0.4,
    size: 0.8 + Math.random() * 1.4,
    alpha: 0.15 + Math.random() * 0.3,
  }));

  function triggerCameraShake(intensity, duration) {
    simulation.shakeIntensity = Math.max(simulation.shakeIntensity, intensity);
    simulation.shakeDuration = Math.max(simulation.shakeDuration, duration);
    simulation.shakeTime = simulation.shakeDuration;
  }

  const soundPulses = [];
  const collectibles = [];

  const LEVEL_COLLECTIBLES = [
    [
      { col: 1, row: 15, type: 'battery' },
      { col: 14, row: 5, type: 'flare' },
    ],
    [
      { col: 1, row: 11, type: 'battery' },
      { col: 23, row: 7, type: 'flare' },
      { col: 13, row: 15, type: 'battery' },
    ],
  ];

  function loadCollectiblesForLevel(levelNumber) {
    collectibles.length = 0;
    const defs = LEVEL_COLLECTIBLES[levelNumber - 1] || [];
    for (const d of defs) {
      collectibles.push({
        x: (d.col + 0.5) * TILE_SIZE,
        y: (d.row + 0.5) * TILE_SIZE,
        radius: 8,
        type: d.type,
        collected: false,
      });
    }
  }

  const PREVENT_SCROLL_KEYS = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    ' ',
    'Spacebar',
  ]);

  const input = {
    keys: Object.create(null),
    actions: {
      soundPulse: false,
      interact: false,
    },
  };

  function clearInput() {
    for (const key in input.keys) {
      delete input.keys[key];
    }
    input.actions.soundPulse = false;
    input.actions.interact = false;
  }

  function normalizeKey(e) {
    if (e.code === 'Space' || e.key === ' ') {
      return 'Space';
    }
    return e.key.length === 1 ? e.key.toLowerCase() : e.key;
  }

  const audio = {
    ctx: null,
    masterGain: null,
    ambientGain: null,
    ambientOsc: null,
    muted: false,
    initialized: false,
    stepTimer: 0,
    stepInterval: 0.36,
  };

  function initAudio() {
    if (audio.initialized) {
      if (audio.ctx && audio.ctx.state === 'suspended') {
        audio.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return;
    }

    try {
      audio.ctx = new AudioCtx();
      audio.masterGain = audio.ctx.createGain();
      audio.masterGain.gain.value = audio.muted ? 0 : 1;
      audio.masterGain.connect(audio.ctx.destination);

      // Subtle ambient tunnel hum
      const osc = audio.ctx.createOscillator();
      const filter = audio.ctx.createBiquadFilter();
      const gain = audio.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.value = 46;

      filter.type = 'lowpass';
      filter.frequency.value = 95;
      filter.Q.value = 2;

      gain.gain.value = 0.035;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(audio.masterGain);
      osc.start();

      audio.ambientOsc = osc;
      audio.ambientGain = gain;
      audio.initialized = true;
    } catch {
      // Silently ignore audio initialization failures
    }
  }

  function setMuted(muted) {
    audio.muted = Boolean(muted);
    if (audio.masterGain && audio.ctx) {
      audio.masterGain.gain.setTargetAtTime(audio.muted ? 0 : 1, audio.ctx.currentTime, 0.04);
    }
  }

  function toggleMute() {
    setMuted(!audio.muted);
    return audio.muted;
  }

  function playEchoPing() {
    if (!audio.initialized || !audio.ctx || !audio.masterGain || audio.muted) {
      return;
    }

    const now = audio.ctx.currentTime;
    const delays = [0, 0.22, 0.48];
    const gains = [0.16, 0.07, 0.03];
    const freqs = [560, 520, 480];

    for (let i = 0; i < delays.length; i++) {
      const start = now + delays[i];
      const osc = audio.ctx.createOscillator();
      const gain = audio.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], start);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, start + 0.35);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gains[i], start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(gain);
      gain.connect(audio.masterGain);
      osc.start(start);
      osc.stop(start + 0.45);
    }
  }

  function playSwitchClick() {
    if (!audio.initialized || !audio.ctx || !audio.masterGain || audio.muted) {
      return;
    }

    const now = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(gain);
    gain.connect(audio.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  function playFootstep() {
    if (!audio.initialized || !audio.ctx || !audio.masterGain || audio.muted) {
      return;
    }

    const now = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const filter = audio.ctx.createBiquadFilter();
    const gain = audio.ctx.createGain();

    const baseFreq = 68 + Math.random() * 18;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.07);

    filter.type = 'lowpass';
    filter.frequency.value = 180;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audio.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  function updateFootsteps(dt) {
    const moving = Math.hypot(player.vx, player.vy) > 10;
    if (!moving) {
      audio.stepTimer = 0.1;
      return;
    }

    audio.stepTimer -= dt;
    if (audio.stepTimer <= 0) {
      playFootstep();
      audio.stepTimer = audio.stepInterval;
    }
  }

  function handleStateShortcut(key) {
    if (key === 'r') {
      resetSimulation();
      setState(GameState.PLAYING);
      return true;
    }

    if (key !== 'Enter' && key !== 'Space') {
      return false;
    }

    if (currentState === GameState.MENU) {
      setState(GameState.PLAYING);
      return true;
    }
    if (currentState === GameState.LEVEL_COMPLETE) {
      loadLevel(simulation.level + 1);
      setState(GameState.PLAYING);
      return true;
    }
    if (currentState === GameState.GAMEOVER || currentState === GameState.WIN) {
      resetSimulation();
      setState(GameState.PLAYING);
      return true;
    }
    return false;
  }

  function handleKeyDown(e) {
    initAudio();

    if (currentState === GameState.PLAYING && PREVENT_SCROLL_KEYS.has(e.key)) {
      e.preventDefault();
    }

    const key = normalizeKey(e);
    if (key === 'r') {
      e.preventDefault();
      resetSimulation();
      setState(GameState.PLAYING);
      return;
    }

    if (currentState !== GameState.PLAYING && handleStateShortcut(key)) {
      e.preventDefault();
      return;
    }

    if (!input.keys[key]) {
      if (key === 'Space') {
        input.actions.soundPulse = true;
      } else if (key === 'e') {
        input.actions.interact = true;
      } else if (key === 'm') {
        toggleMute();
      }
    }
    input.keys[key] = true;
  }

  function handleKeyUp(e) {
    const key = normalizeKey(e);
    input.keys[key] = false;
  }

  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('pointerdown', initAudio, { once: true });
  window.addEventListener('blur', clearInput);

  const uiButtons = [];

  function getCanvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handleCanvasClick(e) {
    initAudio();
    const pos = getCanvasCoords(e);
    for (const btn of uiButtons) {
      if (
        pos.x >= btn.x &&
        pos.x <= btn.x + btn.width &&
        pos.y >= btn.y &&
        pos.y <= btn.y + btn.height
      ) {
        btn.onClick();
        return;
      }
    }
  }

  canvas.addEventListener('click', handleCanvasClick);
  canvas.addEventListener('mousemove', (e) => {
    const pos = getCanvasCoords(e);
    const hovering = uiButtons.some(
      (btn) =>
        pos.x >= btn.x &&
        pos.x <= btn.x + btn.width &&
        pos.y >= btn.y &&
        pos.y <= btn.y + btn.height
    );
    canvas.style.cursor = hovering ? 'pointer' : 'default';
  });

  function resetSimulation() {
    simulation.elapsedTime = 0;
    simulation.levelStartTime = 0;
    simulation.level = 1;
    simulation.score = 0;
    simulation.paused = false;
    simulation.lightEnergy = LIGHT_CONFIG.maxEnergy;
    simulation.lightRadius = LIGHT_CONFIG.maxRadius;
    simulation.lightFlicker = 1;
    simulation.pulseCooldown = 0;
    simulation.maxPulseCharges = 6;
    simulation.pulseCharges = simulation.maxPulseCharges;
    simulation.emptyPulseFeedbackTimer = 0;
    soundPulses.length = 0;
    clearInput();
    loadLevel(1);
  }

  let currentState = GameState.MENU;
  let lastTimestamp = 0;
  let rafId = null;

  function setState(nextState) {
    if (!VALID_STATES.has(nextState)) {
      console.warn(`Invalid game state: ${nextState}`);
      return;
    }

    if (nextState === currentState) {
      return;
    }

    // Cleanly pause or reset simulation logic on state transitions
    if (nextState === GameState.MENU) {
      resetSimulation();
    } else if (nextState === GameState.PLAYING) {
      if (currentState === GameState.MENU || currentState === GameState.WIN || currentState === GameState.GAMEOVER) {
        resetSimulation();
      }
      simulation.paused = false;
    } else {
      // LEVEL_COMPLETE, WIN, GAMEOVER pause active simulation updates
      simulation.paused = true;
      clearInput();
    }

    currentState = nextState;
    simulation.transitionAlpha = 0.7;
    lastTimestamp = performance.now();
  }

  function circleIntersectsRect(cx, cy, radius, rect) {
    const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.width));
    const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.height));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < radius * radius;
  }

  function resolveWallCollisions(axis) {
    if (!currentMap) {
      return;
    }

    const r = player.radius;
    const obstacles = currentMap.walls.concat(doors.filter((d) => d.locked));
    for (const wall of obstacles) {
      if (!circleIntersectsRect(player.x, player.y, r, wall)) {
        continue;
      }

      if (axis === 'x') {
        if (player.vx > 0) {
          player.x = wall.x - r;
        } else if (player.vx < 0) {
          player.x = wall.x + wall.width + r;
        } else {
          const wallCenterX = wall.x + wall.width / 2;
          player.x = player.x < wallCenterX ? wall.x - r : wall.x + wall.width + r;
        }
        player.vx = 0;
      } else if (axis === 'y') {
        if (player.vy > 0) {
          player.y = wall.y - r;
        } else if (player.vy < 0) {
          player.y = wall.y + wall.height + r;
        } else {
          const wallCenterY = wall.y + wall.height / 2;
          player.y = player.y < wallCenterY ? wall.y - r : wall.y + wall.height + r;
        }
        player.vy = 0;
      }
    }

    // Clamp player within map/canvas bounds
    const maxX = (currentMap ? currentMap.width : canvas.width) - r;
    const maxY = (currentMap ? currentMap.height : canvas.height) - r;
    player.x = Math.max(r, Math.min(player.x, maxX));
    player.y = Math.max(r, Math.min(player.y, maxY));
  }

  function updatePlayer(dt) {
    let moveX = 0;
    let moveY = 0;

    if (input.keys.w || input.keys.ArrowUp) moveY -= 1;
    if (input.keys.s || input.keys.ArrowDown) moveY += 1;
    if (input.keys.a || input.keys.ArrowLeft) moveX -= 1;
    if (input.keys.d || input.keys.ArrowRight) moveX += 1;

    if (moveX !== 0 || moveY !== 0) {
      const length = Math.hypot(moveX, moveY);
      moveX /= length;
      moveY /= length;
      player.facing = Math.atan2(moveY, moveX);
    }

    player.vx = moveX * player.speed;
    player.vy = moveY * player.speed;

    // Clamp velocity to prevent jitter
    const speedSq = player.vx * player.vx + player.vy * player.vy;
    const maxSpeedSq = player.speed * player.speed;
    if (speedSq > maxSpeedSq) {
      const scale = player.speed / Math.sqrt(speedSq);
      player.vx *= scale;
      player.vy *= scale;
    }
    if (Math.abs(player.vx) < 0.01) player.vx = 0;
    if (Math.abs(player.vy) < 0.01) player.vy = 0;

    // Resolve X and Y axes separately so the player slides cleanly along walls
    player.x += player.vx * dt;
    resolveWallCollisions('x');

    player.y += player.vy * dt;
    resolveWallCollisions('y');
  }

  function updateLight(dt) {
    // Level 1 (guided starter stage) has a generous, slower light drain rate
    const drainRate =
      simulation.level === 1 ? LIGHT_CONFIG.starterDrainRate : LIGHT_CONFIG.drainRate;
    simulation.lightEnergy = Math.max(0, simulation.lightEnergy - drainRate * dt);
    const ratio = simulation.lightEnergy / LIGHT_CONFIG.maxEnergy;

    let flicker = 1;
    if (simulation.lightEnergy <= LIGHT_CONFIG.lowThreshold) {
      const lowFactor = 1 - simulation.lightEnergy / LIGHT_CONFIG.lowThreshold;
      const jitter = (Math.random() - 0.5) * 0.28 * (0.4 + lowFactor);
      const dropout = Math.random() < 0.04 * (0.3 + lowFactor) ? 0.65 : 1;
      flicker = Math.max(0.55, Math.min(1.08, (1 + jitter) * dropout));
    }

    simulation.lightFlicker = flicker;
    const baseRadius =
      LIGHT_CONFIG.minRadius + (LIGHT_CONFIG.maxRadius - LIGHT_CONFIG.minRadius) * ratio;
    simulation.lightRadius = baseRadius * flicker;
  }

  function emitSoundPulse() {
    if (simulation.pulseCharges <= 0) {
      simulation.emptyPulseFeedbackTimer = 1.2;
      return;
    }
    simulation.pulseCharges -= 1;
    soundPulses.push({
      x: player.x,
      y: player.y,
      radius: 10,
      maxRadius: PULSE_CONFIG.maxRadius,
      alpha: 1,
    });
    simulation.pulseCooldown = PULSE_CONFIG.cooldown;
    triggerCameraShake(2.5, 0.14);
    playEchoPing();
  }

  function updateSoundPulses(dt) {
    if (simulation.pulseCooldown > 0) {
      simulation.pulseCooldown = Math.max(0, simulation.pulseCooldown - dt);
    }
    if (simulation.emptyPulseFeedbackTimer > 0) {
      simulation.emptyPulseFeedbackTimer = Math.max(0, simulation.emptyPulseFeedbackTimer - dt);
    }

    if (input.actions.soundPulse) {
      input.actions.soundPulse = false;
      if (simulation.pulseCharges <= 0) {
        simulation.emptyPulseFeedbackTimer = 1.2;
      } else if (simulation.pulseCooldown <= 0) {
        emitSoundPulse();
      }
    }

    for (let i = soundPulses.length - 1; i >= 0; i--) {
      const pulse = soundPulses[i];
      pulse.radius += PULSE_CONFIG.speed * dt;
      const progress = Math.min(1, pulse.radius / pulse.maxRadius);
      // Smooth quadratic fade-out as the ring expands
      pulse.alpha = Math.pow(1 - progress, 1.6);
      if (pulse.radius >= pulse.maxRadius) {
        soundPulses.splice(i, 1);
      }
    }
  }

  function updateHazards(dt) {
    for (const h of hazards) {
      if (h.revealTimer > 0) {
        h.revealTimer = Math.max(0, h.revealTimer - dt);
      }

      if (h.type === 'patrol') {
        h.x += h.vx * dt;
        h.y += h.vy * dt;

        if (h.minX !== null && h.maxX !== null) {
          if (h.x < h.minX) {
            h.x = h.minX;
            h.vx = Math.abs(h.vx);
          } else if (h.x > h.maxX) {
            h.x = h.maxX;
            h.vx = -Math.abs(h.vx);
          }
        }
        if (h.minY !== null && h.maxY !== null) {
          if (h.y < h.minY) {
            h.y = h.minY;
            h.vy = Math.abs(h.vy);
          } else if (h.y > h.maxY) {
            h.y = h.maxY;
            h.vy = -Math.abs(h.vy);
          }
        }
      }

      // Check if touched by any active sound pulse ring
      for (const pulse of soundPulses) {
        const dist = Math.hypot(h.x - pulse.x, h.y - pulse.y);
        if (Math.abs(dist - pulse.radius) < PULSE_CONFIG.ringWidth * 0.75) {
          h.revealTimer = Math.max(h.revealTimer, 1.35);
        }
      }

      // Player vs hazard collision triggers GAMEOVER
      const dx = player.x - h.x;
      const dy = player.y - h.y;
      const hitDist = player.radius + h.radius - 2;
      if (dx * dx + dy * dy <= hitDist * hitDist) {
        triggerCameraShake(8, 0.35);
        setState(GameState.GAMEOVER);
        return;
      }
    }
  }

  function updateExitGate(dt) {
    if (!currentMap || !currentMap.exitGate) {
      return;
    }

    if (simulation.exitRevealTimer > 0) {
      simulation.exitRevealTimer = Math.max(0, simulation.exitRevealTimer - dt);
    }

    const g = currentMap.exitGate;
    const gx = g.x + g.width / 2;
    const gy = g.y + g.height / 2;

    // Glow faintly when player is close or pings near the exit gate
    const distToPlayer = Math.hypot(player.x - gx, player.y - gy);
    if (distToPlayer < 160) {
      simulation.exitRevealTimer = Math.max(simulation.exitRevealTimer, 0.35);
    }

    for (const pulse of soundPulses) {
      const distToPulse = Math.hypot(gx - pulse.x, gy - pulse.y);
      if (Math.abs(distToPulse - pulse.radius) < PULSE_CONFIG.ringWidth * 0.85) {
        simulation.exitRevealTimer = Math.max(simulation.exitRevealTimer, 1.8);
      }
    }

    if (circleIntersectsRect(player.x, player.y, player.radius, g)) {
      // Award score for fast completion, unused resources, and clean run
      const levelTime = simulation.elapsedTime - simulation.levelStartTime;
      const speedBonus = Math.max(0, Math.round(500 - levelTime * 8));
      const resourceBonus =
        Math.round(simulation.lightEnergy * 3) + simulation.pulseCharges * 50;
      const cleanBonus = 200;
      simulation.score += speedBonus + resourceBonus + cleanBonus;

      if (simulation.level < LEVEL_MAPS.length) {
        setState(GameState.LEVEL_COMPLETE);
      } else {
        setState(GameState.WIN);
      }
    }
  }

  function updateSwitches() {
    if (!input.actions.interact) {
      return;
    }
    input.actions.interact = false;

    const interactRange = CONFIG.interactRange;
    for (const sw of switches) {
      const dist = Math.hypot(player.x - sw.x, player.y - sw.y);
      if (dist <= interactRange) {
        sw.active = !sw.active;
        if (sw.door) {
          sw.door.locked = !sw.active;
        }
        triggerCameraShake(3.2, 0.16);
        playSwitchClick();
        break;
      }
    }
  }

  function updateCollectibles() {
    for (const item of collectibles) {
      if (item.collected) {
        continue;
      }
      const dist = Math.hypot(player.x - item.x, player.y - item.y);
      if (dist <= player.radius + item.radius) {
        item.collected = true;
        if (item.type === 'battery') {
          simulation.lightEnergy = Math.min(LIGHT_CONFIG.maxEnergy, simulation.lightEnergy + 35);
        } else if (item.type === 'flare') {
          simulation.pulseCharges = Math.min(
            simulation.maxPulseCharges,
            simulation.pulseCharges + 2
          );
        }
        playSwitchClick();
      }
    }
  }

  function updateAtmosphere(dt) {
    if (simulation.shakeTime > 0) {
      simulation.shakeTime = Math.max(0, simulation.shakeTime - dt);
      if (simulation.shakeTime === 0) {
        simulation.shakeIntensity = 0;
        simulation.shakeDuration = 0;
      }
    }

    if (simulation.transitionAlpha > 0) {
      simulation.transitionAlpha = Math.max(0, simulation.transitionAlpha - dt * 1.8);
    }

    for (const p of dustParticles) {
      p.angle += p.drift * dt;
      p.dist += p.speed * 0.12 * dt;
      if (p.dist > 1) {
        p.dist = 0.05;
        p.angle = Math.random() * Math.PI * 2;
      }
    }
  }

  function update(dt) {
    updateAtmosphere(dt);

    if (currentState !== GameState.PLAYING || simulation.paused) {
      return;
    }

    simulation.elapsedTime += dt;
    updatePlayer(dt);
    updateFootsteps(dt);
    updateLight(dt);
    updateSoundPulses(dt);
    updateSwitches();
    updateCollectibles();
    updateHazards(dt);
    updateExitGate(dt);
  }

  function renderMap() {
    if (!currentMap) {
      return;
    }

    // Center the grid within the 1280x720 canvas
    const offsetX = Math.floor((canvas.width - currentMap.width) / 2);
    const offsetY = Math.floor((canvas.height - currentMap.height) / 2);

    ctx.save();
    ctx.translate(offsetX, offsetY);

    // Draw walkable floor corridors
    ctx.fillStyle = '#111018';
    for (const zone of currentMap.walkableZones) {
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
    }

    // Draw tunnel walls
    ctx.fillStyle = '#1f1c2b';
    ctx.strokeStyle = '#2b273b';
    ctx.lineWidth = 1;
    for (const wall of currentMap.walls) {
      ctx.fillRect(wall.x, wall.y, wall.width, wall.height);
      ctx.strokeRect(wall.x + 0.5, wall.y + 0.5, wall.width - 1, wall.height - 1);
    }

    // Draw start point marker
    if (currentMap.startPoint) {
      ctx.fillStyle = '#3a6b8c';
      ctx.beginPath();
      ctx.arc(currentMap.startPoint.x, currentMap.startPoint.y, currentMap.tileSize * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw exit gate
    if (currentMap.exitGate) {
      const g = currentMap.exitGate;
      ctx.fillStyle = '#2d7a4f';
      ctx.fillRect(g.x + 4, g.y + 4, g.width - 8, g.height - 8);
    }

    // Draw linked doors / barriers
    for (const door of doors) {
      if (door.locked) {
        ctx.fillStyle = '#4c262b';
        ctx.fillRect(door.x + 2, door.y + 2, door.width - 4, door.height - 4);
        ctx.strokeStyle = '#a84452';
        ctx.lineWidth = 2;
        ctx.strokeRect(door.x + 3, door.y + 3, door.width - 6, door.height - 6);
      } else {
        ctx.strokeStyle = 'rgba(80, 200, 140, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(door.x + 4, door.y + 4, door.width - 8, door.height - 8);
      }
    }

    // Draw interactive switches
    for (const sw of switches) {
      ctx.fillStyle = sw.active ? '#45c486' : '#d49a35';
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14121b';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Draw rare collectibles (battery cells & acoustic flares)
    for (const item of collectibles) {
      if (item.collected) {
        continue;
      }
      ctx.fillStyle = item.type === 'battery' ? '#e0b84c' : '#64b8ff';
      ctx.beginPath();
      ctx.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14121b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Draw hazards (drawn under the darkness mask; glint drawn on top when pinged)
    for (const h of hazards) {
      ctx.fillStyle = '#6b1824';
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    renderPlayer();

    ctx.restore();
  }

  function renderPlayer() {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.facing);

    // Subtle light-radius silhouette glow
    const glow = ctx.createRadialGradient(0, 0, player.radius * 0.3, 0, 0, player.radius * 2.4);
    glow.addColorStop(0, 'rgba(210, 220, 240, 0.18)');
    glow.addColorStop(1, 'rgba(210, 220, 240, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, player.radius * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Minimal player silhouette
    ctx.fillStyle = '#d8d4e2';
    ctx.beginPath();
    ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
    ctx.fill();

    // Directional indicator
    ctx.fillStyle = '#14121b';
    ctx.beginPath();
    ctx.arc(player.radius * 0.45, 0, player.radius * 0.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function renderDarknessOverlay(offsetX, offsetY) {
    if (!darknessCtx) {
      return;
    }

    darknessCtx.save();
    darknessCtx.globalCompositeOperation = 'source-over';
    darknessCtx.clearRect(0, 0, darknessCanvas.width, darknessCanvas.height);

    // Fill with solid near-black darkness to simulate the tunnel
    darknessCtx.fillStyle = 'rgba(2, 2, 5, 0.97)';
    darknessCtx.fillRect(0, 0, darknessCanvas.width, darknessCanvas.height);

    // Punch visibility holes out of the darkness mask
    darknessCtx.globalCompositeOperation = 'destination-out';

    const px = player.x + offsetX;
    const py = player.y + offsetY;
    const lightRadius = Math.max(12, simulation.lightRadius);
    const innerRadius = Math.min(lightRadius * 0.2, 20);
    const centerAlpha = Math.max(0.75, Math.min(1, simulation.lightFlicker));

    const playerLight = darknessCtx.createRadialGradient(px, py, innerRadius, px, py, lightRadius);
    playerLight.addColorStop(0, `rgba(0, 0, 0, ${centerAlpha})`);
    playerLight.addColorStop(0.55, `rgba(0, 0, 0, ${0.8 * centerAlpha})`);
    playerLight.addColorStop(1, 'rgba(0, 0, 0, 0)');

    darknessCtx.fillStyle = playerLight;
    darknessCtx.beginPath();
    darknessCtx.arc(px, py, lightRadius, 0, Math.PI * 2);
    darknessCtx.fill();

    // Punch expanding echolocation rings out of the darkness mask
    for (const pulse of soundPulses) {
      const sx = pulse.x + offsetX;
      const sy = pulse.y + offsetY;
      darknessCtx.strokeStyle = `rgba(0, 0, 0, ${pulse.alpha * 0.9})`;
      darknessCtx.lineWidth = PULSE_CONFIG.ringWidth;
      darknessCtx.beginPath();
      darknessCtx.arc(sx, sy, pulse.radius, 0, Math.PI * 2);
      darknessCtx.stroke();
    }

    // Faintly reveal exit gate when player is close or pings near it
    if (currentMap && currentMap.exitGate && simulation.exitRevealTimer > 0) {
      const g = currentMap.exitGate;
      const gx = g.x + g.width / 2 + offsetX;
      const gy = g.y + g.height / 2 + offsetY;
      const exitAlpha = Math.min(1, simulation.exitRevealTimer / 0.6);
      const exitGlow = darknessCtx.createRadialGradient(gx, gy, 6, gx, gy, 68);
      exitGlow.addColorStop(0, `rgba(0, 0, 0, ${0.85 * exitAlpha})`);
      exitGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      darknessCtx.fillStyle = exitGlow;
      darknessCtx.beginPath();
      darknessCtx.arc(gx, gy, 68, 0, Math.PI * 2);
      darknessCtx.fill();
    }

    darknessCtx.restore();

    // Composite the darkness layer on top of the main scene
    ctx.drawImage(darknessCanvas, 0, 0);

    // Subtle green glow on the exit gate when revealed
    if (currentMap && currentMap.exitGate && simulation.exitRevealTimer > 0) {
      const g = currentMap.exitGate;
      const gx = g.x + g.width / 2 + offsetX;
      const gy = g.y + g.height / 2 + offsetY;
      const exitAlpha = Math.min(1, simulation.exitRevealTimer / 0.6);
      ctx.save();
      ctx.strokeStyle = `rgba(80, 220, 140, ${exitAlpha * 0.7})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(g.x + offsetX + 4, g.y + offsetY + 4, g.width - 8, g.height - 8);
      ctx.restore();
    }

    // Draw crisp echolocation wave outlines on top for readability
    if (soundPulses.length > 0) {
      ctx.save();
      for (const pulse of soundPulses) {
        const sx = pulse.x + offsetX;
        const sy = pulse.y + offsetY;
        ctx.strokeStyle = `rgba(140, 210, 255, ${pulse.alpha * 0.65})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, pulse.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Briefly reveal hazard silhouettes / red glints when hit by a sound pulse
    ctx.save();
    for (const h of hazards) {
      if (h.revealTimer <= 0) {
        continue;
      }
      const alpha = Math.min(1, h.revealTimer / 0.6);
      const hx = h.x + offsetX;
      const hy = h.y + offsetY;

      ctx.strokeStyle = `rgba(255, 65, 85, ${alpha * 0.9})`;
      ctx.fillStyle = `rgba(255, 45, 70, ${alpha * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawButton(label, x, y, width, height, onClick, accent = '#2e2a3d') {
    uiButtons.push({ x, y, width, height, onClick });

    ctx.save();
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#5c5473';
    ctx.lineWidth = 1.5;
    ctx.fillRect(x, y, width, height);
    ctx.strokeRect(x, y, width, height);

    ctx.fillStyle = '#e6e2f0';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + width / 2, y + height / 2);
    ctx.restore();
  }

  function renderOverlayScreen(title, subtitle, buttons) {
    ctx.save();
    ctx.fillStyle = 'rgba(4, 4, 7, 0.84)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    ctx.fillStyle = '#e6e2f0';
    ctx.font = '700 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, cx, cy - 68);

    if (subtitle) {
      ctx.fillStyle = '#a29bb3';
      ctx.font = '18px system-ui, -apple-system, sans-serif';
      ctx.fillText(subtitle, cx, cy - 22);
    }

    const btnW = 160;
    const btnH = 42;
    const gap = 18;
    const totalW = buttons.length * btnW + (buttons.length - 1) * gap;
    let startX = cx - totalW / 2;
    const btnY = cy + 28;

    for (const b of buttons) {
      drawButton(b.label, startX, btnY, btnW, btnH, b.onClick, b.accent);
      startX += btnW + gap;
    }

    ctx.restore();
  }

  function render() {
    uiButtons.length = 0;
    ctx.fillStyle = '#07070a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (currentState === GameState.PLAYING) {
      let shakeX = 0;
      let shakeY = 0;
      if (simulation.shakeTime > 0 && simulation.shakeDuration > 0) {
        const mag = simulation.shakeIntensity * (simulation.shakeTime / simulation.shakeDuration);
        shakeX = (Math.random() - 0.5) * 2 * mag;
        shakeY = (Math.random() - 0.5) * 2 * mag;
      }

      const offsetX = (currentMap ? Math.floor((canvas.width - currentMap.width) / 2) : 0) + shakeX;
      const offsetY = (currentMap ? Math.floor((canvas.height - currentMap.height) / 2) : 0) + shakeY;

      ctx.save();
      ctx.translate(shakeX, shakeY);
      renderMap();
      renderDarknessOverlay(offsetX, offsetY);

      // Faint dust particles floating inside the player's light radius
      const px = player.x + offsetX;
      const py = player.y + offsetY;
      for (const p of dustParticles) {
        const r = p.dist * simulation.lightRadius * 0.9;
        const dx = px + Math.cos(p.angle) * r;
        const dy = py + Math.sin(p.angle) * r;
        const fade = (1 - p.dist) * p.alpha;
        ctx.fillStyle = `rgba(215, 210, 225, ${fade})`;
        ctx.beginPath();
        ctx.arc(dx, dy, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = 'rgba(200, 196, 208, 0.6)';
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(audio.muted ? 'Sound: MUTED [M]' : 'Sound: ON [M]', canvas.width - 14, 12);
      ctx.fillStyle = 'rgba(220, 215, 230, 0.85)';
      ctx.fillText(
        `LVL ${simulation.level}  •  ${simulation.elapsedTime.toFixed(1)}s  •  SCORE ${simulation.score}`,
        canvas.width - 14,
        30
      );

      // Accessible Restart button during gameplay
      drawButton('Restart [R]', canvas.width - 114, 52, 100, 26, () => {
        resetSimulation();
        setState(GameState.PLAYING);
      });

      // Resource HUD (Light Battery & Sound Pulse Charges)
      ctx.textAlign = 'left';
      ctx.fillStyle = simulation.lightEnergy <= 0 ? '#e05252' : 'rgba(220, 215, 230, 0.85)';
      ctx.fillText(
        `Light: ${Math.ceil(simulation.lightEnergy)}%${simulation.lightEnergy <= 0 ? ' (DEPLETED)' : ''}`,
        14,
        12
      );
      ctx.fillStyle = simulation.pulseCharges <= 0 ? '#e05252' : 'rgba(140, 210, 255, 0.85)';
      ctx.fillText(
        `Pulses: ${simulation.pulseCharges}/${simulation.maxPulseCharges}${simulation.pulseCharges <= 0 ? ' (EMPTY)' : ''}`,
        14,
        30
      );

      if (simulation.emptyPulseFeedbackTimer > 0) {
        const warnAlpha = Math.min(1, simulation.emptyPulseFeedbackTimer / 0.4);
        ctx.fillStyle = `rgba(255, 90, 90, ${warnAlpha})`;
        ctx.font = '600 14px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('NO PULSE CHARGES LEFT', canvas.width / 2, 24);
      }

      // Subtle switch interaction prompt when player is in range
      for (const sw of switches) {
        if (Math.hypot(player.x - sw.x, player.y - sw.y) <= 46) {
          ctx.fillStyle = 'rgba(235, 230, 240, 0.85)';
          ctx.font = '13px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(
            sw.active ? '[E] Close Door' : '[E] Open Door',
            sw.x + offsetX,
            sw.y + offsetY - 18
          );
          break;
        }
      }

      // Subtle guided cues on Level 1
      if (simulation.level === 1 && simulation.elapsedTime < 18) {
        const cueAlpha = Math.min(0.75, Math.max(0, (18 - simulation.elapsedTime) / 4));
        ctx.fillStyle = `rgba(200, 196, 208, ${cueAlpha})`;
        ctx.font = '14px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          'WASD / Arrows: Move   •   SPACE: Sound Pulse   •   Reach the Green Exit',
          canvas.width / 2,
          canvas.height - 14
        );
      }

      if (simulation.transitionAlpha > 0) {
        ctx.fillStyle = `rgba(4, 4, 7, ${simulation.transitionAlpha})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    if (currentState === GameState.MENU) {
      renderOverlayScreen(
        'DARK TUNNEL',
        'Navigate the darkness using limited light and echolocation.',
        [
          {
            label: 'Start Game',
            accent: '#2d5a43',
            onClick: () => setState(GameState.PLAYING),
          },
        ]
      );
    } else if (currentState === GameState.LEVEL_COMPLETE) {
      renderOverlayScreen(
        `LEVEL ${simulation.level} COMPLETE`,
        `Time: ${simulation.elapsedTime.toFixed(1)}s   •   Score: ${simulation.score}`,
        [
          {
            label: 'Next Level',
            accent: '#2d5a43',
            onClick: () => {
              loadLevel(simulation.level + 1);
              setState(GameState.PLAYING);
            },
          },
          {
            label: 'Restart',
            onClick: () => {
              resetSimulation();
              setState(GameState.PLAYING);
            },
          },
        ]
      );
    } else if (currentState === GameState.WIN) {
      renderOverlayScreen(
        'YOU ESCAPED',
        `Final Time: ${simulation.elapsedTime.toFixed(1)}s   •   Final Score: ${simulation.score}`,
        [
          {
            label: 'Play Again',
            accent: '#2d5a43',
            onClick: () => {
              resetSimulation();
              setState(GameState.PLAYING);
            },
          },
        ]
      );
    } else if (currentState === GameState.GAMEOVER) {
      renderOverlayScreen(
        'GAME OVER',
        `Time: ${simulation.elapsedTime.toFixed(1)}s   •   Score: ${simulation.score}`,
        [
          {
            label: 'Restart',
            accent: '#5c2630',
            onClick: () => {
              resetSimulation();
              setState(GameState.PLAYING);
            },
          },
        ]
      );
    }
  }

  function gameLoop(timestamp) {
    if (!lastTimestamp) {
      lastTimestamp = timestamp;
    }

    // Delta time in seconds, clamped to avoid large spikes after tab switches
    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
    lastTimestamp = timestamp;

    update(dt);
    render();

    rafId = requestAnimationFrame(gameLoop);
  }

  // Expose minimal state API for debugging and upcoming input/UI phases
  window.Game = Object.freeze({
    States: GameState,
    getState: () => currentState,
    setState,
    reset: resetSimulation,
    loadLevel,
    getMap: () => currentMap,
    player,
    input,
    audio,
    toggleMute,
  });

  loadLevel(1);
  rafId = requestAnimationFrame(gameLoop);
})();

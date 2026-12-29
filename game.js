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

  const GameState = Object.freeze({
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    LEVEL_COMPLETE: 'LEVEL_COMPLETE',
    WIN: 'WIN',
    GAMEOVER: 'GAMEOVER',
  });

  const VALID_STATES = new Set(Object.values(GameState));

  const simulation = {
    elapsedTime: 0,
    level: 1,
    paused: false,
  };

  function resetSimulation() {
    simulation.elapsedTime = 0;
    simulation.level = 1;
    simulation.paused = false;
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
    }

    currentState = nextState;
    lastTimestamp = performance.now();
  }

  function update(dt) {
    if (currentState !== GameState.PLAYING || simulation.paused) {
      return;
    }

    simulation.elapsedTime += dt;
  }

  function render() {
    ctx.fillStyle = '#07070a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#c8c4d0';
    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`STATE: ${currentState}`, canvas.width / 2, canvas.height / 2);

    if (currentState === GameState.PLAYING) {
      ctx.fillStyle = '#7e788a';
      ctx.font = '16px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Time: ${simulation.elapsedTime.toFixed(2)}s`,
        canvas.width / 2,
        canvas.height / 2 + 40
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
  });

  rafId = requestAnimationFrame(gameLoop);
})();

import {
  BASE_VERTEX_SHADER,
  CLEAR_SHADER,
  SPLAT_SHADER,
  OBSTACLE_SPLAT_SHADER,
  CURL_SHADER,
  VORTICITY_SHADER,
  DIVERGENCE_SHADER,
  PRESSURE_SHADER,
  GRADIENT_SUBTRACT_SHADER,
  ADVECTION_SHADER,
  DISPLAY_SHADER,
  createProgram
} from './shaders.js';

const SIM_RES = 160;
const DYE_RES = 768;
const PRESSURE_ITERATIONS = 22;

const PALETTES = {
  cyber: ['#00f5d4', '#00bbf9', '#9b5de5', '#f15bb5'],
  solar: ['#ff4800', '#ff7900', '#ffb700', '#ff0054'],
  ocean: ['#06d6a0', '#118ab2', '#38bdf8', '#818cf8']
};

const config = {
  curl: 30,
  dyeDissipation: 0.8,
  velocityDissipation: 0.22,
  pressureDissipation: 0.8,
  splatRadius: 0.25,
  splatForce: 6000,
  palette: 'cyber',
  brush: 'fluid',
  windTunnel: false,
  shading: true,
  paused: false
};

const canvas = document.getElementById('fluid-canvas');
const statGpu = document.getElementById('stat-gpu');
const statGrid = document.getElementById('stat-grid');
const statFps = document.getElementById('stat-fps');
const errorOverlay = document.getElementById('webgl-error');

const brushButtons = document.querySelectorAll('.brush-btn');
const btnWind = document.getElementById('btn-wind');
const btnShading = document.getElementById('btn-shading');
const btnPause = document.getElementById('btn-pause');
const btnCapture = document.getElementById('btn-capture');
const paletteSelect = document.getElementById('palette-select');
const rangeCurl = document.getElementById('range-curl');
const valCurl = document.getElementById('val-curl');
const rangeDissipation = document.getElementById('range-dissipation');
const valDissipation = document.getElementById('val-dissipation');
const rangeRadius = document.getElementById('range-radius');
const valRadius = document.getElementById('val-radius');
const btnSplat = document.getElementById('btn-splat');
const btnClear = document.getElementById('btn-clear');
const btnClearObs = document.getElementById('btn-clear-obs');
const btnTogglePanel = document.getElementById('btn-toggle-panel');
const panelBody = document.getElementById('panel-body');

function showFatalError(msg) {
  errorOverlay.textContent = msg;
  errorOverlay.classList.remove('hidden');
}

const gl = canvas.getContext('webgl2', {
  alpha: false,
  depth: false,
  stencil: false,
  antialias: false,
  preserveDrawingBuffer: true
});

if (!gl) {
  showFatalError('Tu navegador o dispositivo no soporta WebGL2.');
  throw new Error('WebGL2 no disponible');
}

const floatExt =
  gl.getExtension('EXT_color_buffer_float') ||
  gl.getExtension('EXT_color_buffer_half_float');

if (!floatExt) {
  showFatalError('Tu GPU no soporta renderizado en texturas flotantes.');
  throw new Error('EXT_color_buffer_float no disponible');
}

const quadVao = gl.createVertexArray();
gl.bindVertexArray(quadVao);
const quadVbo = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

const programs = {
  clear: createProgram(gl, BASE_VERTEX_SHADER, CLEAR_SHADER),
  splat: createProgram(gl, BASE_VERTEX_SHADER, SPLAT_SHADER),
  obstacleSplat: createProgram(gl, BASE_VERTEX_SHADER, OBSTACLE_SPLAT_SHADER),
  curl: createProgram(gl, BASE_VERTEX_SHADER, CURL_SHADER),
  vorticity: createProgram(gl, BASE_VERTEX_SHADER, VORTICITY_SHADER),
  divergence: createProgram(gl, BASE_VERTEX_SHADER, DIVERGENCE_SHADER),
  pressure: createProgram(gl, BASE_VERTEX_SHADER, PRESSURE_SHADER),
  gradientSubtract: createProgram(gl, BASE_VERTEX_SHADER, GRADIENT_SUBTRACT_SHADER),
  advection: createProgram(gl, BASE_VERTEX_SHADER, ADVECTION_SHADER),
  display: createProgram(gl, BASE_VERTEX_SHADER, DISPLAY_SHADER)
};

function createFBO(w, h, filtering) {
  gl.activeTexture(gl.TEXTURE0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtering);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtering);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  return {
    texture,
    fbo,
    width: w,
    height: h,
    texelSizeX: 1.0 / w,
    texelSizeY: 1.0 / h,
    attach(unit) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      return unit;
    }
  };
}

function createDoubleFBO(w, h, filtering) {
  let fbo1 = createFBO(w, h, filtering);
  let fbo2 = createFBO(w, h, filtering);
  return {
    width: w,
    height: h,
    texelSizeX: fbo1.texelSizeX,
    texelSizeY: fbo1.texelSizeY,
    get read() { return fbo1; },
    get write() { return fbo2; },
    swap() { [fbo1, fbo2] = [fbo2, fbo1]; }
  };
}

function getResolution(baseRes) {
  let aspectRatio = gl.drawingBufferWidth / gl.drawingBufferHeight;
  if (aspectRatio < 1) aspectRatio = 1.0 / aspectRatio;
  const min = Math.round(baseRes);
  const max = Math.round(baseRes * aspectRatio);
  return gl.drawingBufferWidth > gl.drawingBufferHeight
    ? { width: max, height: min }
    : { width: min, height: max };
}

let dye;
let velocity;
let obstacles;
let divergence;
let curl;
let pressure;

function initFramebuffers() {
  const simRes = getResolution(SIM_RES);
  const dyeRes = getResolution(DYE_RES);

  dye = createDoubleFBO(dyeRes.width, dyeRes.height, gl.LINEAR);
  velocity = createDoubleFBO(simRes.width, simRes.height, gl.LINEAR);
  obstacles = createDoubleFBO(simRes.width, simRes.height, gl.NEAREST);
  divergence = createFBO(simRes.width, simRes.height, gl.NEAREST);
  curl = createFBO(simRes.width, simRes.height, gl.NEAREST);
  pressure = createDoubleFBO(simRes.width, simRes.height, gl.NEAREST);

  statGrid.textContent = `${simRes.width}×${simRes.height} / ${dyeRes.width}×${dyeRes.height}`;
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(canvas.clientWidth * dpr);
  const h = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    initFramebuffers();
  }
}

function blit(target) {
  if (target) {
    gl.viewport(0, 0, target.width, target.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  } else {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function useProg(progObj) {
  gl.useProgram(progObj.program);
  return progObj.uniforms;
}

function hexToRgb(hex, scale = 1.0) {
  const n = parseInt(hex.replace('#', ''), 16);
  return {
    r: ((n >> 16) & 255) / 255 * scale,
    g: ((n >> 8) & 255) / 255 * scale,
    b: (n & 255) / 255 * scale
  };
}

function pickPaletteColor() {
  const list = PALETTES[config.palette] || PALETTES.cyber;
  return hexToRgb(list[Math.floor(Math.random() * list.length)], 0.45);
}

function splat(x, y, dx, dy, color, customRadius = null) {
  const aspect = canvas.width / canvas.height;
  const rVal = customRadius ?? config.splatRadius;
  const radius = (rVal / 100.0) * (aspect > 1 ? aspect : 1.0);

  const uVel = useProg(programs.splat);
  gl.uniform2f(uVel.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uVel.uTarget, velocity.read.attach(0));
  gl.uniform1f(uVel.uAspectRatio, aspect);
  gl.uniform2f(uVel.uPoint, x, y);
  gl.uniform3f(uVel.uColor, dx, dy, 0.0);
  gl.uniform1f(uVel.uRadius, radius);
  blit(velocity.write);
  velocity.swap();

  const uDye = useProg(programs.splat);
  gl.uniform1i(uDye.uTarget, dye.read.attach(0));
  gl.uniform3f(uDye.uColor, color.r, color.g, color.b);
  blit(dye.write);
  dye.swap();
}

function splatObstacle(x, y, value, customRadius = null) {
  const aspect = canvas.width / canvas.height;
  const rVal = customRadius ?? config.splatRadius;
  const radius = (rVal / 100.0) * (aspect > 1 ? aspect : 1.0);

  const uObs = useProg(programs.obstacleSplat);
  gl.uniform2f(uObs.texelSize, obstacles.texelSizeX, obstacles.texelSizeY);
  gl.uniform1i(uObs.uTarget, obstacles.read.attach(0));
  gl.uniform1f(uObs.uAspectRatio, aspect);
  gl.uniform2f(uObs.uPoint, x, y);
  gl.uniform1f(uObs.uRadius, radius);
  gl.uniform1f(uObs.uValue, value);
  blit(obstacles.write);
  obstacles.swap();
}

function clearTarget(doubleFbo) {
  const uClr = useProg(programs.clear);
  gl.uniform2f(uClr.texelSize, doubleFbo.texelSizeX, doubleFbo.texelSizeY);
  gl.uniform1f(uClr.uValue, 0.0);
  gl.uniform1i(uClr.uTexture, doubleFbo.read.attach(0));
  blit(doubleFbo.write);
  doubleFbo.swap();
}

function multipleSplats(amount) {
  for (let i = 0; i < amount; i++) {
    const color = pickPaletteColor();
    color.r *= 2.4;
    color.g *= 2.4;
    color.b *= 2.4;
    const x = 0.2 + Math.random() * 0.6;
    const y = 0.2 + Math.random() * 0.6;
    const angle = Math.random() * Math.PI * 2;
    const speed = 700 + Math.random() * 600;
    splat(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, color);
  }
}

function stepWindTunnel(elapsedSec) {
  const list = PALETTES[config.palette] || PALETTES.cyber;
  const idx = Math.floor(elapsedSec * 0.8) % list.length;
  const col = hexToRgb(list[idx], 0.26);

  const yCenter = 0.5 + Math.sin(elapsedSec * 4.5) * 0.012;
  splat(0.03, yCenter, 420, 0, col, 0.22);
}

function stepSimulation(dt) {
  gl.disable(gl.BLEND);

  const uCurl = useProg(programs.curl);
  gl.uniform2f(uCurl.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uCurl.uVelocity, velocity.read.attach(0));
  blit(curl);

  const uVort = useProg(programs.vorticity);
  gl.uniform2f(uVort.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uVort.uVelocity, velocity.read.attach(0));
  gl.uniform1i(uVort.uCurl, curl.attach(1));
  gl.uniform1f(uVort.uCurlStrength, config.curl);
  gl.uniform1f(uVort.dt, dt);
  blit(velocity.write);
  velocity.swap();

  const uDiv = useProg(programs.divergence);
  gl.uniform2f(uDiv.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uDiv.uVelocity, velocity.read.attach(0));
  gl.uniform1i(uDiv.uObstacles, obstacles.read.attach(1));
  blit(divergence);

  const uClear = useProg(programs.clear);
  gl.uniform2f(uClear.texelSize, pressure.texelSizeX, pressure.texelSizeY);
  gl.uniform1i(uClear.uTexture, pressure.read.attach(0));
  gl.uniform1f(uClear.uValue, config.pressureDissipation);
  blit(pressure.write);
  pressure.swap();

  const uPres = useProg(programs.pressure);
  gl.uniform2f(uPres.texelSize, pressure.texelSizeX, pressure.texelSizeY);
  gl.uniform1i(uPres.uDivergence, divergence.attach(0));
  gl.uniform1i(uPres.uObstacles, obstacles.read.attach(1));
  for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
    gl.uniform1i(uPres.uPressure, pressure.read.attach(2));
    blit(pressure.write);
    pressure.swap();
  }

  const uGrad = useProg(programs.gradientSubtract);
  gl.uniform2f(uGrad.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uGrad.uPressure, pressure.read.attach(0));
  gl.uniform1i(uGrad.uVelocity, velocity.read.attach(1));
  gl.uniform1i(uGrad.uObstacles, obstacles.read.attach(2));
  blit(velocity.write);
  velocity.swap();

  const uAdv = useProg(programs.advection);
  gl.uniform2f(uAdv.texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(uAdv.uVelocity, velocity.read.attach(0));
  gl.uniform1i(uAdv.uSource, velocity.read.attach(0));
  gl.uniform1i(uAdv.uObstacles, obstacles.read.attach(1));
  gl.uniform1f(uAdv.dt, dt);
  gl.uniform1f(uAdv.uDissipation, config.velocityDissipation);
  blit(velocity.write);
  velocity.swap();

  gl.uniform1i(uAdv.uVelocity, velocity.read.attach(0));
  gl.uniform1i(uAdv.uSource, dye.read.attach(2));
  gl.uniform1i(uAdv.uObstacles, obstacles.read.attach(1));
  gl.uniform1f(uAdv.uDissipation, config.dyeDissipation);
  blit(dye.write);
  dye.swap();
}

function renderScreen() {
  const uDisp = useProg(programs.display);
  gl.uniform2f(uDisp.texelSize, dye.texelSizeX, dye.texelSizeY);
  gl.uniform1i(uDisp.uTexture, dye.read.attach(0));
  gl.uniform1i(uDisp.uObstacles, obstacles.read.attach(1));
  gl.uniform1f(uDisp.uShading, config.shading ? 1.0 : 0.0);
  blit(null);
}

// Punteros
const pointers = new Map();

function getNormCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width,
    y: 1.0 - (e.clientY - rect.top) / rect.height
  };
}

canvas.addEventListener('pointerdown', (e) => {
  const pos = getNormCoords(e);
  pointers.set(e.pointerId, {
    x: pos.x,
    y: pos.y,
    down: true,
    color: pickPaletteColor()
  });

  if (config.brush === 'obstacle') splatObstacle(pos.x, pos.y, 1.0);
  else if (config.brush === 'erase') splatObstacle(pos.x, pos.y, 0.0);
});

canvas.addEventListener('pointermove', (e) => {
  const pos = getNormCoords(e);
  let p = pointers.get(e.pointerId);

  if (config.brush === 'obstacle' || config.brush === 'erase') {
    if (p?.down) {
      splatObstacle(pos.x, pos.y, config.brush === 'obstacle' ? 1.0 : 0.0);
      p.x = pos.x;
      p.y = pos.y;
    }
    return;
  }

  if (!p && e.pointerType === 'mouse') {
    p = { x: pos.x, y: pos.y, down: false, color: pickPaletteColor() };
    pointers.set(e.pointerId, p);
  }
  if (!p) return;

  const dx = (pos.x - p.x) * config.splatForce;
  const dy = (pos.y - p.y) * config.splatForce;
  p.x = pos.x;
  p.y = pos.y;

  if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
    splat(p.x, p.y, dx, dy, p.color);
  }
});

const stopPointer = (e) => pointers.delete(e.pointerId);
canvas.addEventListener('pointerup', stopPointer);
canvas.addEventListener('pointercancel', stopPointer);

// Controles UI
function togglePause() {
  config.paused = !config.paused;
  btnPause.classList.toggle('active', config.paused);
  btnPause.textContent = config.paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)';
  btnPause.setAttribute('aria-pressed', String(config.paused));
}

function captureSnapshot() {
  renderScreen();
  const link = document.createElement('a');
  link.download = `navierflow-${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

brushButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    brushButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    config.brush = btn.dataset.brush;
  });
});

btnWind.addEventListener('click', () => {
  config.windTunnel = !config.windTunnel;
  btnWind.classList.toggle('wind-on', config.windTunnel);
  btnWind.textContent = config.windTunnel ? 'Túnel de Viento: ON' : 'Túnel de Viento: OFF';
  btnWind.setAttribute('aria-pressed', String(config.windTunnel));
  if (config.windTunnel) {
    splatObstacle(0.28, 0.5, 1.0, 0.28);
  }
});

btnShading.addEventListener('click', () => {
  config.shading = !config.shading;
  btnShading.classList.toggle('active', config.shading);
  btnShading.textContent = config.shading ? 'Sombreado 3D: ON' : 'Sombreado 3D: OFF';
  btnShading.setAttribute('aria-pressed', String(config.shading));
});

btnPause.addEventListener('click', togglePause);
btnCapture.addEventListener('click', captureSnapshot);

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    togglePause();
  }
});

paletteSelect.addEventListener('change', (e) => { config.palette = e.target.value; });
rangeCurl.addEventListener('input', (e) => {
  config.curl = Number(e.target.value);
  valCurl.textContent = String(config.curl);
});
rangeDissipation.addEventListener('input', (e) => {
  config.dyeDissipation = Number(e.target.value);
  valDissipation.textContent = config.dyeDissipation.toFixed(1);
});
rangeRadius.addEventListener('input', (e) => {
  config.splatRadius = Number(e.target.value);
  valRadius.textContent = config.splatRadius.toFixed(2);
});

btnSplat.addEventListener('click', () => multipleSplats(6));
btnClear.addEventListener('click', () => clearTarget(dye));
btnClearObs.addEventListener('click', () => clearTarget(obstacles));
btnTogglePanel.addEventListener('click', () => {
  const hidden = panelBody.classList.toggle('hidden');
  btnTogglePanel.textContent = hidden ? '+' : '−';
});

window.addEventListener('resize', resizeCanvas);

// Arranque
resizeCanvas();
statGpu.textContent = gl.getParameter(gl.RENDERER)?.slice(0, 20) || 'WebGL2 GPU';
multipleSplats(5);

let lastTime = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;

function loop(now) {
  const dt = Math.min(0.0167, (now - lastTime) / 1000);
  lastTime = now;

  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    statFps.textContent = String(Math.round(fpsFrames / fpsAcc));
    fpsAcc = 0;
    fpsFrames = 0;
  }

  resizeCanvas();
  if (!config.paused) {
    if (config.windTunnel) {
      stepWindTunnel(now / 1000);
    }
    stepSimulation(dt);
  }
  renderScreen();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
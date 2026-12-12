/**
 * Shaders GLSL ES 3.00 para Navier-Stokes 2D con Obstáculos Sólidos y Sombreado 3D
 */

export const BASE_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 aPosition;
uniform vec2 texelSize;

out vec2 vUv;
out vec2 vL;
out vec2 vR;
out vec2 vT;
out vec2 vB;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const CLEAR_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in vec2 vUv;
uniform sampler2D uTexture;
uniform float uValue;

out vec4 fragColor;

void main() {
  fragColor = uValue * texture(uTexture, vUv);
}
`;

export const SPLAT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
uniform sampler2D uTarget;
uniform float uAspectRatio;
uniform vec2 uPoint;
uniform vec3 uColor;
uniform float uRadius;

out vec4 fragColor;

void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspectRatio;
  vec3 splat = exp(-dot(p, p) / uRadius) * uColor;
  vec3 base = texture(uTarget, vUv).xyz;
  fragColor = vec4(base + splat, 1.0);
}
`;

export const OBSTACLE_SPLAT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
uniform sampler2D uTarget;
uniform float uAspectRatio;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uValue;

out vec4 fragColor;

void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspectRatio;
  float distSq = dot(p, p);
  float existing = texture(uTarget, vUv).x;
  float result = distSq < uRadius ? uValue : existing;
  fragColor = vec4(result, 0.0, 0.0, 1.0);
}
`;

export const CURL_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uVelocity;

out vec4 fragColor;

void main() {
  float L = texture(uVelocity, vL).y;
  float R = texture(uVelocity, vR).y;
  float T = texture(uVelocity, vT).x;
  float B = texture(uVelocity, vB).x;
  float vorticity = R - L - T + B;
  fragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}
`;

export const VORTICITY_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float uCurlStrength;
uniform float dt;

out vec4 fragColor;

void main() {
  float L = texture(uCurl, vL).x;
  float R = texture(uCurl, vR).x;
  float T = texture(uCurl, vT).x;
  float B = texture(uCurl, vB).x;
  float C = texture(uCurl, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= uCurlStrength * C;
  force.y *= -1.0;

  vec2 vel = texture(uVelocity, vUv).xy;
  vel += force * dt;
  vel = clamp(vel, -1000.0, 1000.0);
  fragColor = vec4(vel, 0.0, 1.0);
}
`;

export const DIVERGENCE_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uVelocity;
uniform sampler2D uObstacles;

out vec4 fragColor;

void main() {
  float obsC = texture(uObstacles, vUv).x;
  if (obsC > 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float L = texture(uVelocity, vL).x;
  float R = texture(uVelocity, vR).x;
  float T = texture(uVelocity, vT).y;
  float B = texture(uVelocity, vB).y;
  vec2 C = texture(uVelocity, vUv).xy;

  if (vL.x < 0.0 || texture(uObstacles, vL).x > 0.5) L = -C.x;
  if (vR.x > 1.0 || texture(uObstacles, vR).x > 0.5) R = -C.x;
  if (vT.y > 1.0 || texture(uObstacles, vT).x > 0.5) T = -C.y;
  if (vB.y < 0.0 || texture(uObstacles, vB).x > 0.5) B = -C.y;

  float div = 0.5 * (R - L + T - B);
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

export const PRESSURE_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform sampler2D uObstacles;

out vec4 fragColor;

void main() {
  if (texture(uObstacles, vUv).x > 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float pC = texture(uPressure, vUv).x;
  float L = texture(uObstacles, vL).x > 0.5 ? pC : texture(uPressure, vL).x;
  float R = texture(uObstacles, vR).x > 0.5 ? pC : texture(uPressure, vR).x;
  float T = texture(uObstacles, vT).x > 0.5 ? pC : texture(uPressure, vT).x;
  float B = texture(uObstacles, vB).x > 0.5 ? pC : texture(uPressure, vB).x;
  float divergence = texture(uDivergence, vUv).x;

  float pressure = (L + R + B + T - divergence) * 0.25;
  fragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`;

export const GRADIENT_SUBTRACT_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform sampler2D uObstacles;

out vec4 fragColor;

void main() {
  if (texture(uObstacles, vUv).x > 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float pC = texture(uPressure, vUv).x;
  float L = texture(uObstacles, vL).x > 0.5 ? pC : texture(uPressure, vL).x;
  float R = texture(uObstacles, vR).x > 0.5 ? pC : texture(uPressure, vR).x;
  float T = texture(uObstacles, vT).x > 0.5 ? pC : texture(uPressure, vT).x;
  float B = texture(uObstacles, vB).x > 0.5 ? pC : texture(uPressure, vB).x;

  vec2 velocity = texture(uVelocity, vUv).xy;
  velocity -= 0.5 * vec2(R - L, T - B);
  fragColor = vec4(velocity, 0.0, 1.0);
}
`;

export const ADVECTION_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform sampler2D uObstacles;
uniform vec2 texelSize;
uniform float dt;
uniform float uDissipation;

out vec4 fragColor;

void main() {
  if (texture(uObstacles, vUv).x > 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 coord = vUv - dt * texture(uVelocity, vUv).xy * texelSize;
  vec4 result = texture(uSource, coord);
  float decay = 1.0 + uDissipation * dt;
  fragColor = result / decay;
}
`;

export const DISPLAY_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uTexture;
uniform sampler2D uObstacles;
uniform float uShading;

out vec4 fragColor;

void main() {
  float obs = texture(uObstacles, vUv).x;

  if (obs > 0.5) {
    float edge =
      (1.0 - step(0.5, texture(uObstacles, vL).x)) +
      (1.0 - step(0.5, texture(uObstacles, vR).x)) +
      (1.0 - step(0.5, texture(uObstacles, vT).x)) +
      (1.0 - step(0.5, texture(uObstacles, vB).x));
    vec3 wallCol = vec3(0.08, 0.11, 0.17) + clamp(edge, 0.0, 1.0) * vec3(0.14, 0.45, 0.65);
    fragColor = vec4(wallCol, 1.0);
    return;
  }

  vec3 c = texture(uTexture, vUv).rgb;

  if (uShading > 0.5) {
    vec3 lc = texture(uTexture, vL).rgb;
    vec3 rc = texture(uTexture, vR).rgb;
    vec3 tc = texture(uTexture, vT).rgb;
    vec3 bc = texture(uTexture, vB).rgb;

    float dx = length(rc) - length(lc);
    float dy = length(tc) - length(bc);

    vec3 normal = normalize(vec3(dx, dy, 0.055));
    vec3 lightDir = normalize(vec3(0.5, 0.6, 1.0));
    float diffuse = clamp(dot(normal, lightDir), 0.72, 1.28);
    float spec = pow(max(dot(normal, lightDir), 0.0), 16.0) * 0.25;
    c = c * diffuse + spec * length(c);
  }

  c = c / (1.0 + c * 0.35);
  fragColor = vec4(c, 1.0);
}
`;

export function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source.trimStart());
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Error compilando shader GLSL: ${info}`);
  }
  return shader;
}

export function createProgram(gl, vertexSrc, fragmentSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Error enlazando programa GLSL: ${gl.getProgramInfoLog(program)}`);
  }

  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(program, i).name;
    uniforms[name] = gl.getUniformLocation(program, name);
  }

  return { program, uniforms };
}
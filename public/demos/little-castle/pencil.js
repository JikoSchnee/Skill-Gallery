import * as THREE from 'three';

// Widths are measured in CSS pixels. The mark itself is sampled in the
// part's local coordinates, so its pressure and grain travel with the part.
export const pencilResolution = new THREE.Vector2(1, 1);

const grainNoise = `
  float hashGrain(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float grain(vec3 p) {
    vec3 cell = floor(p);
    vec3 f = fract(p);
    f = f * f * (3. - 2. * f);
    vec4 back = vec4(
      hashGrain(cell),
      hashGrain(cell + vec3(1, 0, 0)),
      hashGrain(cell + vec3(0, 1, 0)),
      hashGrain(cell + vec3(1, 1, 0))
    );
    vec4 front = vec4(
      hashGrain(cell + vec3(0, 0, 1)),
      hashGrain(cell + vec3(1, 0, 1)),
      hashGrain(cell + vec3(0, 1, 1)),
      hashGrain(cell + vec3(1, 1, 1))
    );
    vec4 corners = mix(back, front, f.z);
    return mix(mix(corners.x, corners.y, f.x), mix(corners.z, corners.w, f.x), f.y);
  }

`;

const graphite = `
  ${grainNoise}
  float graphiteDeposit(vec3 p) {
    vec3 fiber = p * 4.6;
    // Reduce the finest grain when several grains fall inside one pixel.
    float footprint = max(length(dFdx(fiber)), length(dFdy(fiber)));
    float tooth = mix(grain(fiber), .5, smoothstep(.8, 3.2, footprint));
    return mix(.43, 1., smoothstep(.12, .88, tooth));
  }
`;

const strokeScale = `
  uniform vec2 resolution;
  float pencilScale() {
    return mix(.72, 1., smoothstep(300., 760., resolution.x));
  }
`;

function pencilMaterial(halfWidth, opacity, sway, guide = 0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      resolution: { value: pencilResolution },
      halfWidth: { value: halfWidth },
      opacity: { value: opacity },
      sway: { value: sway },
      guide: { value: guide },
    },
    vertexShader: `
      uniform vec2 resolution;
      attribute vec3 otherEnd;
      attribute vec2 corner;
      attribute vec2 gesture;
      varying vec3 vPart;
      varying vec2 vStroke;
      varying float vLength;
      varying vec2 vGesture;

      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        vec4 other = projectionMatrix * modelViewMatrix * vec4(otherEnd, 1.);
        vec2 span = (other.xy / other.w - clip.xy / clip.w) * resolution * .5 * corner.x;
        float len = length(span);
        vec2 tangent = len > .0001 ? span / len : vec2(1., 0.);
        vec2 normal = vec2(-tangent.y, tangent.x);

        const float gutter = 3.45;
        const float cap = 2.7;
        float across = corner.y * gutter;
        float beyond = -corner.x * cap;
        clip.xy += (normal * across + tangent * beyond) * 2. / resolution * clip.w;
        vPart = position;
        vStroke = vec2((corner.x > 0. ? 0. : len) + beyond, across);
        vLength = len;
        vGesture = gesture;
        gl_Position = clip;
      }
    `,
    fragmentShader: `
      uniform float halfWidth;
      uniform float opacity;
      uniform float sway;
      uniform float guide;
      varying vec3 vPart;
      varying vec2 vStroke;
      varying float vLength;
      varying vec2 vGesture;
      ${graphite}
      ${strokeScale}

      void main() {
        float pressure = grain(vPart * .34 + vec3(3.1, 0., 7.));
        float scale = pencilScale();
        float drift = sway * scale * (grain(vPart * .54 + vec3(2., 9., 0.)) - .5);
        float progress = clamp(vStroke.x / max(vLength, .001), 0., 1.);
        float longStroke = vGesture.y * smoothstep(18., 50., vLength);
        float direction = vGesture.x < .5 ? progress : 1. - progress;
        float bow = 4. * progress * (1. - progress);
        float arc = (vGesture.x - .5) * 3.3 * bow * (1. + .32 * (progress - .5));
        float overshoot = longStroke * smoothstep(.75, .95, vGesture.x) * 1.55 * scale;
        float tip = max(max(-vStroke.x, vStroke.x - vLength - overshoot), 0.);
        // Short segments still join into a continuous curve.
        float join = smoothstep(0., 2.4, min(vStroke.x, vLength - vStroke.x));
        float across = vStroke.y - drift * join - arc * longStroke * sway * scale;
        float contact = mix(.6, 1., smoothstep(0., .19, direction))
          * mix(1., .51, smoothstep(.67, 1., direction));
        float radius = halfWidth * scale * mix(.68, 1.38, pressure);
        radius *= mix(1., mix(.59, 1.14, contact), longStroke);
        float distance = length(vec2(across, tip));
        float aa = clamp(fwidth(vStroke.y) * .62, .23, .73);
        float core = 1. - smoothstep(radius - aa, radius + aa, distance);
        float smudge = (1. - smoothstep(radius, radius + .75, distance)) * .12;
        float deposit = graphiteDeposit(vPart + vec3(.13, .24, .41) * vStroke.y);
        float alpha = (core + smudge * (1. - core)) * deposit * opacity;
        alpha *= mix(.72, 1., pressure) * smoothstep(.01, .65, vLength);
        alpha *= mix(1., contact, longStroke * .85);
        float graphiteGuide = (1. - smoothstep(.16, .65, length(vec2(vStroke.y, tip))))
          * deposit * guide * longStroke;
        alpha = max(alpha, graphiteGuide);
        gl_FragColor = vec4(vec3(.13), alpha);
      }
    `,
  });
}

export const ink = pencilMaterial(.84, .99, 1.15, .23);
export const fine = pencilMaterial(.64, .83, .92);
export const light = pencilMaterial(.48, .58, .77);
export const retrace = pencilMaterial(.48, .57, 1.17);

export function pencilSegments(points, material = fine) {
  const positions = [];
  const ends = [];
  const corners = [];
  const gestures = [];
  const triangles = [];
  for (let i = 0; i + 5 < points.length; i += 6) {
    const start = [points[i], points[i + 1], points[i + 2]];
    const end = [points[i + 3], points[i + 4], points[i + 5]];
    const vertex = positions.length / 3;
    const length = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
    const phase = Math.sin(start[0] * 1.81 + end[1] * 2.93 + end[2] * 4.17 + length * 5.51) * 12343.37;
    const seed = phase - Math.floor(phase);
    const weight = THREE.MathUtils.smoothstep(length, 9, 24);
    positions.push(...start, ...start, ...end, ...end);
    ends.push(...end, ...end, ...start, ...start);
    corners.push(1, -1, 1, 1, -1, -1, -1, 1);
    gestures.push(seed, weight, seed, weight, seed, weight, seed, weight);
    triangles.push(vertex, vertex + 2, vertex + 1, vertex + 2, vertex + 3, vertex + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('otherEnd', new THREE.Float32BufferAttribute(ends, 3));
  geometry.setAttribute('corner', new THREE.Int8BufferAttribute(corners, 2));
  geometry.setAttribute('gesture', new THREE.Float32BufferAttribute(gestures, 2));
  geometry.setIndex(triangles);
  return new THREE.Mesh(geometry, material);
}

// The opaque model has already filled the depth buffer when this back-face
// hull is drawn. The only part left visible is the curved silhouette.
export const silhouette = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  transparent: true,
  depthWrite: false,
  uniforms: { resolution: { value: pencilResolution } },
  vertexShader: `
    varying vec3 vPart;
    ${grainNoise}
    ${strokeScale}

    void main() {
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      vec2 direction = (projectionMatrix * vec4(normalMatrix * normal, 0.)).xy * resolution;
      float len = length(direction);
      float pressure = grain(position * .54 + vec3(2., 9., 0.));
      float width = pencilScale() * mix(.43, 1.16, pressure);
      if (len > .00001) clip.xy += width * 2. * direction / len / resolution * clip.w;
      vPart = position;
      gl_Position = clip;
    }
  `,
  fragmentShader: `
    varying vec3 vPart;
    ${graphite}

    void main() {
      float pressure = grain(vPart * .34 + vec3(3.1, 0., 7.));
      gl_FragColor = vec4(vec3(.13), graphiteDeposit(vPart) * mix(.64, .97, pressure));
    }
  `,
});

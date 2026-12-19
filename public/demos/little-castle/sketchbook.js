import * as THREE from 'three';

const noise = `
  float hash(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * .1031);
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
  }

  float grain(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(
      mix(hash(cell), hash(cell + vec2(1., 0.)), f.x),
      mix(hash(cell + vec2(0., 1.)), hash(cell + 1.), f.x),
      f.y
    );
  }
`;

// These opaque faces write depth even where they are free of pencil marks.
// The contour strokes and the hatch marks are therefore occluded together.
export const castlePaper = new THREE.ShaderMaterial({
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
  vertexShader: `
    varying vec3 vWorld;
    varying vec3 vNormal;

    void main() {
      vec4 world = modelMatrix * vec4(position, 1.);
      vWorld = world.xyz;
      // The castle's parts use rotation and translation only.
      vNormal = mat3(modelMatrix) * normal;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: `
    varying vec3 vWorld;
    varying vec3 vNormal;
    ${noise}

    float below(float y, float edge, float reach) {
      return smoothstep(edge - reach, edge, y) * (1. - smoothstep(edge, edge + .4, y));
    }

    vec2 towerOffset(vec3 p) {
      #ifdef RIDGE_CASTLE
        return p.xz - vec2(81., 36.);
      #else
      vec2 quadrant = 2. * step(vec2(0.), p.xz) - 1.;
      return p.xz - quadrant * vec2(67., 47.);
      #endif
    }

    float shadow(vec3 p, vec3 normal) {
      vec3 light = normalize(vec3(-.74, .66, .43));
      float shade = .65 * (1. - smoothstep(-.67, .64, dot(normal, light)));
      float upright = 1. - smoothstep(.26, .86, abs(normal.y));
      #ifdef RIDGE_CASTLE
      vec2 keepOffset = abs(p.xz - vec2(14., -11.));
      float keep = (1. - smoothstep(25., 28., keepOffset.x))
        * (1. - smoothstep(23., 26., keepOffset.y));
      shade += keep * upright * below(p.y, 107., 16.) * .29;
      float tunnel = (1. - smoothstep(11.1, 11.65, abs(p.z + 19.)))
        * (1. - smoothstep(4.9, 7., abs(p.x - 96.))) * (1. - step(49., p.y));
      shade += tunnel * .62;
      float tower = 1. - smoothstep(16.7, 19.5, length(towerOffset(p)));
      shade += tower * upright * below(p.y, 75., 9.) * .27;
      #ifdef RIDGE_ROCK
      float seam = grain(vec2(p.x + p.z * .37, p.y * 3.2) * .13);
      shade = shade * .70 + upright * (.10 + seam * .23);
      #endif
      #else
      float keep = (1. - smoothstep(26.5, 28.2, abs(p.x + 4.)))
        * (1. - smoothstep(19.2, 20.6, abs(p.z + 23.)));
      shade += keep * upright * below(p.y, 72.6, 15.) * .31;

      float tunnel = (1. - smoothstep(10.04, 10.37, abs(p.x)))
        * (1. - smoothstep(6.5, 8.55, abs(p.z - 47.)))
        * (1. - step(25.1, p.y));
      shade += tunnel * .64;

      float tower = 1. - smoothstep(17.8, 19.3, length(towerOffset(p)));
      float collar = p.z > 0. ? 49. : 56.;
      shade += tower * upright * (.25 * below(p.y, collar, 8.)
        + .17 * (1. - smoothstep(1., 11., p.y)));
      #endif
      return clamp(shade, 0., 1.);
    }

    float hatch(vec2 p, mat2 footprint, float pressure, float angle, float spacing, float salt) {
      float c = cos(angle);
      float s = sin(angle);
      mat2 rotate = mat2(c, -s, s, c);
      vec2 q = rotate * p;
      vec2 sketch = vec2(q.x, q.y / spacing);
      sketch.y += .61 * (grain(vec2(q.x * .11, q.y * .45) + salt) - .5);
      float row = floor(sketch.y);
      float line = fract(sketch.y) - mix(.33, .67, hash(vec2(row, salt)));
      float required = mix(.09, .77, hash(vec2(row, salt + 12.)));
      float along = grain(vec2(q.x * .15 + salt, row * .29));
      float continuity = smoothstep(.17, .58, along + pressure * .24);
      float weight = smoothstep(required - .09, required + .16, pressure + (along - .5) * .24);

      // Feather each mark at its edges and average the finest strokes at distance.
      mat2 samples = rotate * footprint;
      float pixel = max((abs(samples[0].y) + abs(samples[1].y)) / spacing, .015);
      float width = mix(.11, .235, pressure);
      float mark = 1. - smoothstep(width - .5 * pixel, width + .5 * pixel, abs(line));
      mark = mix(mark, width * 2., smoothstep(.38, 1.1, pixel));
      float tooth = mix(.48, 1., grain(q * 4.1 + salt));
      return mark * continuity * weight * tooth;
    }

    float strokes(vec2 p, mat2 footprint, float shade) {
      #ifdef RIDGE_ROCK
      float first = hatch(p, footprint, shade, -.22, 2.2, 6.6);
      float second = hatch(p, footprint, shade, .57, 2.9, 8.8) * smoothstep(.47, .87, shade);
      return first * .41 + second * .20;
      #else
      float first = hatch(p, footprint, shade, -.98, 1.52, 1.1);
      float second = hatch(p, footprint, shade, .64, 1.77, 4.7) * smoothstep(.50, .91, shade);
      return first * .44 + second * .25;
      #endif
    }

    float towerStrokes(vec2 radial, float height, vec3 dx, vec3 dy, float shade) {
      // Unroll the curve into a continuous sheet. Put its join on the lit side.
      vec2 seam = normalize(vec2(-.74, .43));
      float turn = atan(dot(radial, vec2(-seam.y, seam.x)), -dot(radial, seam));
      vec2 derivative = vec2(radial.y, -radial.x) * 15. / dot(radial, radial);
      mat2 footprint = mat2(vec2(dot(derivative, dx.xz), dx.y), vec2(dot(derivative, dy.xz), dy.y));
      return strokes(vec2(turn * 15., height), footprint, shade)
        * (1. - smoothstep(2.94, 3.14, abs(turn)));
    }

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 dx = dFdx(vWorld);
      vec3 dy = dFdy(vWorld);
      float shade = shadow(vWorld, normal);
      #ifdef SLATE_ROOF
      shade = .56 + shade * .41;
      #endif
      float marks = 0.;
      if (shade > .035) {
        vec2 radial = towerOffset(vWorld);
        float radius = length(radial);
        #ifdef RIDGE_CASTLE
        float crown = 72.;
        #else
        float crown = vWorld.z > 0. ? 53. : 60.;
        #endif
        bool roundTower = radius > 14.8 && radius < 18.1 && vWorld.y < crown + 1.6
          && dot(normal.xz, radial / radius) > .86;
        if (roundTower) {
          marks = towerStrokes(radial, vWorld.y, dx, dy, shade);
        } else {
          vec3 blend = pow(abs(normal), vec3(7.));
          blend /= dot(blend, vec3(1.));
          if (blend.x > .015) marks += blend.x * strokes(vWorld.zy, mat2(dx.zy, dy.zy), shade);
          if (blend.y > .015) marks += blend.y * strokes(vWorld.xz, mat2(dx.xz, dy.xz), shade);
          if (blend.z > .015) marks += blend.z * strokes(vWorld.xy, mat2(dx.xy, dy.xy), shade);
        }
      }
      #ifdef SLATE_ROOF
      gl_FragColor = vec4(vec3(.94 - marks - .09 * shade), 1.);
      #else
      gl_FragColor = vec4(vec3(1. - marks * .63 - .029 * shade * shade), 1.);
      #endif
    }
  `,
});

export function ridgePaper(rock = false) {
  const material = castlePaper.clone();
  material.defines.RIDGE_CASTLE = 1;
  if (rock) material.defines.RIDGE_ROCK = 1;
  return material;
}

// Apply the same sheet to the whole drawing after the depth-tested scene.
// Paper stays on the page when the drawing turns or zooms.
export function sketchbookPaper() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    uniforms: { pixelsPerCssPixel: { value: 1 } },
    vertexShader: `
      void main() { gl_Position = vec4(position.xy, 0., 1.); }
    `,
    fragmentShader: `
      uniform float pixelsPerCssPixel;
      ${noise}

      void main() {
        vec2 p = gl_FragCoord.xy / pixelsPerCssPixel;
        float pulp = grain(p * .032) - .5;
        float tooth = grain(p * .91 + 2.4) - .5;
        vec2 fiber = vec2(p.x + .29 * p.y, p.y - .29 * p.x);
        float threads = smoothstep(.64, .94, grain(fiber * vec2(.29, 1.46)));
        float texture = pulp * .016 + tooth * .032 - threads * .023;
        gl_FragColor = vec4(vec3(.984, .974, .949) + texture, 1.);
      }
    `,
  });
  const page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  page.frustumCulled = false;
  scene.add(page);

  return renderer => {
    material.uniforms.pixelsPerCssPixel.value = renderer.getPixelRatio();
    renderer.render(scene, camera);
  };
}

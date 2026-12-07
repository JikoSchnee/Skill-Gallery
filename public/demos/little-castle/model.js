import * as THREE from 'three';
import { fine, ink, light, pencilResolution, pencilSegments, retrace, silhouette } from './pencil.js';
import { castlePaper } from './sketchbook.js';

const TAU = 2 * Math.PI;

function group(parent, x = 0, y = 0, z = 0, bearing = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  node.rotation.y = bearing;
  parent.add(node);
  return node;
}

function solid(parent, geometry, x = 0, y = 0, z = 0, curved = false) {
  const part = group(parent, x, y, z);
  part.add(new THREE.Mesh(geometry, castlePaper));
  if (curved) {
    const hull = new THREE.Mesh(geometry, silhouette);
    hull.renderOrder = 1;
    part.add(hull);
  }
  const creases = new THREE.EdgesGeometry(geometry, 23);
  const edges = pencilSegments(creases.attributes.position.array, ink);
  creases.dispose();
  edges.renderOrder = 2;
  part.add(edges);
  return part;
}

function box(parent, w, h, d, x, y, z) {
  return solid(parent, new THREE.BoxGeometry(w, h, d), x, y, z);
}

function extrude(parent, shape, depth, x = 0, y = 0, z = 0) {
  return solid(parent, new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: false, curveSegments: 24,
  }), x, y, z);
}

function segments(parent, points, material = fine) {
  if (!points.length) return;
  const lines = pencilSegments(points.flat(), material);
  lines.renderOrder = 3;
  parent.add(lines);
}

function trace(target, points, closed = false) {
  for (let i = 1; i < points.length; i++) target.push(points[i - 1], points[i]);
  if (closed) target.push(points.at(-1), points[0]);
}

function markVariation(row, column, seed) {
  const value = Math.sin((row + 1) * 13.71 + (column + 1) * 37.43 + seed * 8.13) * 4327.33;
  return value - Math.floor(value);
}

function polygon(points) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

function plinth(parent, w, d, corner, bottom, height) {
  const a = w / 2;
  const b = d / 2;
  extrude(parent, polygon([
    [-a + corner, -b], [a - corner, -b], [a, -b + corner], [a, b - corner],
    [a - corner, b], [-a + corner, b], [-a, b - corner], [-a, -b + corner],
  ]), height, 0, bottom, 9).rotation.x = -Math.PI / 2;
}

function archPoints(x, bottom, spring, radius) {
  return [
    [x + radius, bottom],
    ...Array.from({ length: 25 }, (_, i) => {
      const angle = Math.PI * i / 24;
      return [x + radius * Math.cos(angle), spring + radius * Math.sin(angle)];
    }),
    [x - radius, bottom],
  ];
}

function archHole(shape, opening) {
  const path = new THREE.Path();
  const points = archPoints(opening.x, opening.bottom, opening.spring, opening.radius);
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  path.closePath();
  shape.holes.push(path);
}

function stoneCourses(parent, width, height, z, trim = [], pitch = 7) {
  const lines = [];
  const faint = [];
  const left = -width / 2;
  const right = width / 2;
  const seed = width + height + parent.position.z + parent.rotation.y;

  // Clip mortar joints against the actual arch outlines.
  function joint(target, start, end, position, axis) {
    const along = 1 - axis;
    const covered = [];
    for (const border of trim) {
      const crossings = [];
      for (let i = 0; i < border.length; i++) {
        const a = border[i];
        const b = border[(i + 1) % border.length];
        if ((a[axis] > position) !== (b[axis] > position)) {
          const t = (position - a[axis]) / (b[axis] - a[axis]);
          crossings.push(THREE.MathUtils.lerp(a[along], b[along], t));
        }
      }
      if (crossings.length) covered.push([Math.min(...crossings), Math.max(...crossings)]);
    }
    const point = v => axis === 1 ? [v, position, z] : [position, v, z];
    let cursor = start;
    for (const [low, high] of covered.sort((a, b) => a[0] - b[0])) {
      if (low >= end) break;
      if (low > cursor) target.push(point(cursor), point(low));
      cursor = Math.max(cursor, high);
    }
    if (cursor < end) target.push(point(cursor), point(end));
  }

  const course = row => row * pitch + (markVariation(row, 0, seed) - .5) * 1.45;
  for (let row = 0; row * pitch < height; row++) {
    const y = row ? course(row) : 0;
    const top = Math.min(course(row + 1), height);
    if (y >= height || top <= y) break;
    if (row > 0) {
      const fade = markVariation(row, 8, seed);
      if (fade < .38) {
        const a = left + width * (.24 + fade);
        const b = Math.min(right, a + width * .24);
        joint(lines, left, a, y, 1);
        joint(faint, a, b, y, 1);
        joint(lines, b, right, y, 1);
      } else {
        joint(lines, left, right, y, 1);
      }
    }
    const start = left + 9 + (row % 2) * 6;
    for (let column = 0, x = start; x < right - 2; column++, x += 12) {
      const variation = markVariation(row, column + 2, seed);
      if (variation < .18) continue;
      const offset = (markVariation(row, column + 21, seed) - .5) * 4;
      const short = variation < .47;
      const half = y + (top - y) * (.4 + variation * .4);
      const atX = Math.min(right - 1, x + offset);
      if (short && column % 2) joint(faint, half, top, atX, 0);
      else joint(short ? faint : lines, y, short ? half : top, atX, 0);
    }
  }
  segments(parent, lines);
  segments(parent, faint, light);
}

function merlons(parent, width, y, depth, count, height) {
  const spacing = width / count;
  for (let i = 0; i < count; i++) {
    const x = -width / 2 + (i + .5) * spacing;
    box(parent, spacing * .58, height, depth, x, y + height / 2, 0);
    box(parent, spacing * .65, 1, depth + 1, x, y + height + .5, 0);
  }
}

function curtain(parent, x, z, bearing, width, count) {
  const wall = group(parent, x, 0, z, bearing);
  box(wall, width, 3, 11, 0, 1.5, 0);
  box(wall, width, 24, 8, 0, 15, 0);
  box(wall, width, 2, 10, 0, 28, 0);
  merlons(wall, width, 29, 8, count, 5.5);
  for (const angle of [0, Math.PI]) {
    const face = group(wall, 0, 3, 0, angle);
    stoneCourses(face, width, 24, 4.007, [], 6);
  }
}

function radialPoint(angle, radius, height) {
  return [radius * Math.sin(angle), height, radius * Math.cos(angle)];
}

function arc(a, b, radius, h) {
  const count = Math.ceil((b - a) * 20);
  return Array.from({ length: count + 1 }, (_, i) => {
    return radialPoint(a + (b - a) * i / count, radius, h);
  });
}

function crownSegment(parent, a, b, inner, outer, y, height) {
  const points = [
    ...arc(a, b, outer, 0),
    ...arc(a, b, inner, 0).reverse(),
  ].map(([x, , z]) => [x, -z]);
  extrude(parent, polygon(points), height, 0, y, 0).rotation.x = -Math.PI / 2;
}

function tower(parent, x, z, height) {
  const t = group(parent, x, 0, z);
  const radius = 15;
  const phase = Math.PI / 8;
  const slitHeight = height - 16;
  solid(t, new THREE.CylinderGeometry(16, 18, 4, 96), 0, 2, 0, true);
  solid(t, new THREE.CylinderGeometry(radius, 16, 4, 96), 0, 6, 0, true);
  solid(t, new THREE.CylinderGeometry(radius, radius, height - 12, 96), 0, (height + 4) / 2, 0, true);
  solid(t, new THREE.CylinderGeometry(17, radius, 4, 96), 0, height - 2, 0, true);
  solid(t, new THREE.CylinderGeometry(17.7, 17.7, 1.6, 96), 0, height + .8, 0, true);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8 + phase;
    crownSegment(t, a - .196, a + .196, 13, 17, height + 1.6, 6);
    crownSegment(t, a - .217, a + .217, 12.7, 17.45, height + 7.6, .95);
  }

  const stone = [];
  const faintStone = [];
  const openings = [];
  for (let y = 8, row = 0; y < height - 4; y += 6, row++) {
    const top = Math.min(y + 6, height - 4);
    const spring = slitHeight + 3;
    const limit = y < slitHeight - 4 || y > spring + 1.4
      ? 0
      : Math.sqrt(1.4 ** 2 - Math.max(0, y - spring) ** 2) / radius;
    for (let face = 0; face < 4; face++) {
      const start = face * Math.PI / 2;
      if (y > 8) trace(stone, arc(start + limit, start + Math.PI / 2 - limit, radius + .017, y));
      const offset = row % 2 ? .5 : 0;
      for (let i = 1; i < 5; i++) {
        const variation = markVariation(row, face * 4 + i, x + z);
        if (variation < .17) continue;
        const a = start + (i - offset) * Math.PI / 10 + (variation - .5) * .11;
        const short = variation < .48;
        const low = short && i % 2 ? y + (top - y) * .43 : y;
        const high = short && !(i % 2) ? y + (top - y) * .55 : top;
        (short ? faintStone : stone).push(radialPoint(a, radius + .017, low), radialPoint(a, radius + .017, high));
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    for (const [bottom, width] of [[slitHeight - 4, 1.4], [slitHeight - 3.2, .68]]) {
      const points = archPoints(0, bottom, slitHeight + 3, width);
      const threshold = points.pop();
      trace(openings, [
        ...points,
        threshold,
        [0, bottom],
      ].map(([u, y]) => radialPoint(a + u / radius, radius + .023, y)), true);
    }
  }
  segments(t, stone);
  segments(t, faintStone, light);
  segments(t, openings, ink);
  const baseMarks = [];
  for (let side = 0; side < 4; side++) {
    const a = side * Math.PI / 2 + markVariation(side, 0, x + z) * .6;
    const y = 1.05 + markVariation(side, 1, x + z) * .54;
    trace(baseMarks, arc(a, a + .55, 18 - y * .5 + .024, y));
  }
  segments(t, baseMarks, retrace);
}

function archTrim(parent, radius, outer, spring, z, count) {
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI / count;
    const b = (i + 1) * Math.PI / count;
    const points = [outer, radius].flatMap((r, ring) =>
      Array.from({ length: 6 }, (_, j) => {
        const theta = a + (b - a) * (ring ? 5 - j : j) / 5;
        return [r * Math.cos(theta), spring + r * Math.sin(theta)];
      }));
    extrude(parent, polygon(points), .68, 0, 0, z);
  }
  for (const side of [-1, 1]) {
    const courses = Math.ceil(spring / 4);
    for (let i = 0; i < courses; i++) {
      box(parent, outer - radius, spring / courses, .68,
        side * (outer + radius) / 2, (i + .5) * spring / courses, z + .34);
    }
  }
}

function gatehouse(parent) {
  const gate = group(parent, 0, 0, 47);
  const width = 50;
  const height = 35;
  const radius = 10;
  const spring = 15;
  const arch = archPoints(0, 0, spring, radius).reverse();
  extrude(gate, polygon([
    [-width / 2, 0], ...arch, [width / 2, 0], [width / 2, height], [-width / 2, height],
  ]), 17, 0, 0, -8.5);
  for (const face of [group(gate), group(gate, 0, 0, 0, Math.PI)]) {
    archTrim(face, radius, 13.2, spring, 8.51, 9);
    stoneCourses(face, width, height, 8.507, [archPoints(0, 0, spring, 13.2)], 5.8);
    const touchups = [];
    const r = radius + .63;
    trace(touchups, Array.from({ length: 11 }, (_, i) => {
      const angle = .56 + i * .14;
      return [r * Math.cos(angle), spring + r * Math.sin(angle), 9.202];
    }));
    touchups.push([-r, 3.4, 9.202], [-r, 11.8, 9.202]);
    segments(face, touchups, retrace);
  }
  box(gate, 51, 2, 18, 0, 36, 0);
  box(gate, 52, 1.2, 19.5, 0, 37.6, 0);
  for (const side of [-1, 1]) {
    merlons(group(gate, 0, 0, side * 7.4), 49, 38.2, 4, 5, 5.4);
  }

  const bridge = group(parent, 0, .78, 57.1);
  const boards = [];
  const length = 23.5;
  box(parent, 20, .5, 1.5, 0, .25, 56.35);
  box(bridge, 19.2, 1.5, length, 0, 0, length / 2);
  for (const x of [-9.35, 9.35]) {
    const hinge = solid(parent, new THREE.CylinderGeometry(.82, .82, 1.2, 32), x, .78, 57.1, true);
    hinge.rotation.z = Math.PI / 2;
  }
  for (let x = -8; x < 9; x += 2) {
    boards.push([x, .757, 0], [x, .757, length], [x, -.757, 0], [x, -.757, length]);
  }
  for (const x of [-7.3, 7.3]) box(bridge, 1.3, .68, length, x, 1.09, length / 2);
  for (const z of [2, length * .52, length - 1.65]) {
    boards.push([-9.6, -.757, z], [9.6, -.757, z]);
  }
  segments(bridge, boards);
  return bridge;
}

function keepFace(parent, width, height, openings, door) {
  const bottom = door ? archPoints(0, 0, 11, 5).reverse() : [];
  const shape = polygon([[-width / 2, 0], ...bottom, [width / 2, 0], [width / 2, height], [-width / 2, height]]);
  for (const opening of openings) archHole(shape, opening);
  extrude(parent, shape, 2.1, 0, 0, -2.1);
  const borders = [];
  for (const { x, bottom, spring, radius } of openings) {
    const trim = archPoints(x, bottom, spring, radius + .85);
    const outline = [];
    trace(outline, trim.map(([u, y]) => [u, y, .013]), true);
    segments(parent, outline, ink);
    box(parent, (radius + 1.6) * 2, 1, 1.8, x, bottom - .5, .35);
    box(parent, .55, spring + radius - bottom, .4, x, (spring + radius + bottom) / 2, -1.3);
    borders.push(trim);
  }
  if (door) {
    archTrim(parent, 5, 6.7, 11, .012, 7);
    borders.push(archPoints(0, 0, 11, 6.7));
  }
  stoneCourses(parent, width, height, .008, borders);
}

function keep(parent) {
  const k = group(parent, -4, 0, -23);
  const w = 54;
  const d = 39;
  const h = 73;
  const frontWindows = [-14, 14].flatMap(x => [
    { x, bottom: 32, spring: 39, radius: 3.25 },
    { x, bottom: 52, spring: 61, radius: 4.25 },
  ]);
  const sideWindows = [-9, 9].map(x => ({ x, bottom: 53, spring: 60, radius: 3.2 }));
  keepFace(group(k, 0, 0, d / 2), w, h, frontWindows, true);
  keepFace(group(k, 0, 0, -d / 2, Math.PI), w, h, frontWindows, false);
  for (const side of [-1, 1]) {
    keepFace(group(k, side * w / 2, 0, 0, side * Math.PI / 2), d - 4.2, h,
      [...sideWindows, { x: 0, bottom: 29, spring: 38, radius: 3.5 }], false);
    box(k, 2.5, 2.4, d + 1, side * (w + .7) / 2, 1.2, 0);
  }
  box(k, w + 3, 1.5, d + 3, 0, 72.5, 0);
  for (let i = 0; i < 3; i++) box(k, 12 + 2 * i, (3 - i) * .62, 1.65, 0, (3 - i) * .31, d / 2 + (i + .5) * 1.65);

  const roofW = 57.5;
  const roofD = 43;
  const rise = 26;
  const roof = group(k, 0, h, 0);
  extrude(roof, polygon([[-roofW / 2, 0], [roofW / 2, 0], [0, rise]]), roofD, 0, 0, -roofD / 2);
  const tiles = [];
  const faintTiles = [];
  const eaves = [];
  const rows = [0, .105, .224, .35, .444, .574, .674, .797, .904, 1];
  for (const side of [-1, 1]) {
    const at = (t, z) => [side * (1 - t) * roofW / 2, rise * t + .009, z];
    for (let row = 0; row < rows.length - 1; row++) {
      const t = rows[row];
      const next = rows[row + 1];
      if (row > 0) {
        const split = (markVariation(row, 0, side) - .5) * 21;
        if (row % 3 !== 1) tiles.push(at(t, -roofD / 2), at(t, roofD / 2));
        else {
          tiles.push(at(t, -roofD / 2), at(t, split - 5), at(t, split + 6), at(t, roofD / 2));
          faintTiles.push(at(t, split - 5), at(t, split + 6));
        }
      }
      const start = -roofD / 2 + 3 + (row % 2) * 2.5;
      for (let column = 0, z = start; z < roofD / 2 - 1; column++, z += 5) {
        const variation = markVariation(row, column + 2, side);
        if (variation < .23) continue;
        const joint = Math.min(roofD / 2 - .35, z + (variation - .5) * 2.5);
        const short = variation < .5;
        const middle = t + (next - t) * .54;
        const from = short && column % 2 ? middle : t;
        const to = short && !(column % 2) ? middle : next;
        (short ? faintTiles : tiles).push(at(from, joint), at(to, joint));
      }
    }
    const x = side * (w + 3.024) / 2;
    eaves.push([x, -.58, -20.1], [x, -.55, -4.5], [x, -.44, 2.7], [x, -.41, 13.4]);
  }
  segments(roof, tiles);
  segments(roof, faintTiles, light);
  segments(roof, eaves, retrace);
  for (const z of [-roofD / 2, roofD / 2]) {
    const p = [[-20, 3], [20, 3], [0, 21], [-20, 3]];
    const gable = [];
    trace(gable, p.map(([x, y]) => [x, y, z + Math.sign(z) * .01]));
    segments(roof, gable);
  }
  box(k, 5.4, 12, 6, -9.6, 95, -11);
  box(k, 6.7, 1.4, 7.3, -9.6, 101, -11);
  const flag = group(k, 0, 99, 17.5);
  solid(flag, new THREE.CylinderGeometry(.35, .43, 18, 20), 0, 9, 0, true);
  const pennant = polygon([[0, 17.5], [18, 16], [13.7, 13.7], [17, 10.7], [0, 12]]);
  extrude(flag, pennant, .14, 0, 0, -.07);
}

function courtyard(parent) {
  const paving = [];
  for (let y = 3; y < 47 - .001; y += 4.4) {
    const left = -14 + (47 - y) * .09;
    const right = 12 - (47 - y) * .15;
    const j = [];
    trace(j, [[left, .013, y], [right, .013, y]]);
    for (let x = left + 4 + (Math.round(y / 4.4) % 2) * 2.8; x < right - 1; x += 5.6) {
      trace(j, [[x, .013, y], [x + .27, .013, y + 4.4]]);
    }
    paving.push(...j);
  }
  trace(paving, [[-10.04, .013, 3], [-14, .013, 47], [12, .013, 47], [5.4, .013, 3]]);
  segments(parent, paving);
  const well = group(parent, 34, 0, 12);
  solid(well, new THREE.CylinderGeometry(9.5, 10, 1, 48), 0, .5, 0, true);
  const profile = [[6.3, 1], [8, 1], [8, 6], [8.5, 6], [8.5, 7.2], [6, 7.2], [6, 6], [6.3, 6], [6.3, 1]];
  solid(well, new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 64), 0, 0, 0, true);
}

export function buildCastle() {
  const root = new THREE.Group();
  plinth(root, 187, 169, 11, -8, 3.5);
  plinth(root, 183, 165, 10, -4.5, 2);
  plinth(root, 185, 167, 10.5, -2.5, 2.5);
  courtyard(root);

  curtain(root, 0, -47, 0, 134, 11);
  for (const side of [-1, 1]) {
    curtain(root, side * 67, 0, Math.PI / 2, 94, 8);
    curtain(root, side * 46, 47, 0, 42, 4);
    for (const z of [-47, 47]) tower(root, side * 67, z, z < 0 ? 60 : 53);
  }
  keep(root);
  const bridge = gatehouse(root);
  return { root, bridge, resolution: pencilResolution };
}

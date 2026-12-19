import * as THREE from 'three';
import { fine, ink, pencilSegments, silhouette } from '../little-castle/pencil.js';

// The surface strokes use model coordinates. Only the paper grain stays on the screen.
function faceMaterial(surface) {
  const tone = { recess: .74, timber: .36, lauze: .24, leaf: .24, hedge: .16, cliff: .10 };
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    defines: { [surface.toUpperCase()]: 1 },
    uniforms: { baseTone: {value: tone[surface] || 0} },
    vertexShader: `
      varying float closeView; varying vec3 point, direction; varying vec2 tile;
      void main() {
        closeView=projectionMatrix[3][3]<0.5 ? 1. : 0.;
        point=(modelMatrix*vec4(position,1.)).xyz;
        direction=normalize(mat3(modelMatrix)*normal);
        tile=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float closeView; varying vec3 point, direction; varying vec2 tile;
      uniform float baseTone;
      float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      float pencil(float p,float width) {
        float aa=clamp(fwidth(p),.025,.48);
        return 1.-smoothstep(width-aa*.5,width+aa*.5,abs(fract(p+.5)-.5));
      }
      void main() {
        vec3 n=normalize(direction);
        float shade=clamp((.76-dot(n,normalize(vec3(-.55,.76,.34))))*.65,0.,1.);
        vec2 q=vec2(point.x*.81+point.z*.57,point.y+.28*point.z);
        q*=mix(1.,4.,closeView);
        float pressure=grain(q*.19);
        float wave=grain(q*.34)*.22+sin(q.x*.11)*.13;
        float a=pencil(dot(q,vec2(.49,.87))+wave,.095);
        float b=pencil(dot(q,vec2(-.81,.42))+wave,.085);
        float dark=clamp(baseTone+shade*.63,0.,1.);
        float deposit=dark*.19+mix(1.,.68,closeView)*(a*dark*.83+b*smoothstep(.42,.94,dark)*.45)*(.32+.68*pressure);
        #ifdef RECESS
        deposit+=.33;
        #endif
        #if defined(LIMESTONE) || defined(LAUZE)
        vec2 block=tile*vec2(4.8,9.);
        block.y+=.09*grain(tile*18.);
        block.x+=hash(vec2(floor(block.y),7.))*.8;
        float wear=smoothstep(.39,.83,grain(tile*12.+vec2(4.,0.)));
        deposit+=(pencil(block.y,.036)+pencil(block.x,.021)*.65)*wear*.36;
        #endif
        gl_FragColor=vec4(vec3(1.-clamp(deposit,0.,.87)),1.);
      }`
  });
}

export function applyGraphite(root) {
  const materials = new Map();
  const solids = [];
  root.traverse(node => { if (node.isMesh) solids.push(node); });
  for (const solid of solids) {
    const surface = solid.material.name;
    if (!materials.has(surface)) materials.set(surface, faceMaterial(surface));
    solid.material = materials.get(surface);
    const geometry = solid.geometry;
    const curved = ['CylinderGeometry', 'LatheGeometry', 'IcosahedronGeometry'].includes(geometry.type);
    if (curved) {
      const hull = new THREE.Mesh(geometry, silhouette);
      hull.renderOrder = 1;
      solid.add(hull);
    }
    if (surface === 'leaf') continue;
    const edges = new THREE.EdgesGeometry(geometry, surface === 'cliff' ? 40 : 25);
    const line = pencilSegments(edges.attributes.position.array, ['coping','hedge','recess','cliff'].includes(surface) ? fine : ink);
    line.renderOrder = 2;
    solid.add(line);
    edges.dispose();
  }
  return root;
}

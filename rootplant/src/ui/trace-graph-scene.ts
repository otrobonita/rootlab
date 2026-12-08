/**
 * Trace graphs (Inspector, Traces tab): the WebGL drawing (RP-UX-071).
 *
 * Each graph is a fabric of lines whose height is computed in the vertex shader, plus a layer of numbered nodes,
 * arcs and the barrier. Positions and shape values come from the trace (see `trace-graph-data.ts`); nothing here
 * knows a template or an agent name. This module is the only one that imports three.js, and it is loaded on demand,
 * so the panel itself does not carry the library.
 */

import * as THREE from 'three';
import { MAX_GRAPH_AGENTS, type GraphTrace } from './trace-graph-data.ts';

/** The orchestrator and the agents. The shaders are compiled for this many nodes. */
const MAX_NODES = MAX_GRAPH_AGENTS + 1;

const VERTEX_SHADER = `
    precision highp float;
    uniform float uTime;
    uniform float uCenterWell;
    uniform float uRippleAmp;
    uniform int uNodeCount;
    uniform vec2 uNodePos[${MAX_NODES}];
    // x: depth of the well, y: LLM vortex, z: lift into a ridge, w: fault spike
    uniform vec4 uNodeShape[${MAX_NODES}];

    varying float vElevation;
    varying float vStrain;
    varying float vEdgeFade;
    varying float vFaultZone;
    varying float vLlmZone;

    float computeHeight(vec2 xz, float t) {
        float r2 = dot(xz, xz);
        float h = -1.15 * uCenterWell * exp(-r2 / 1.65);
        float r = sqrt(r2 + 0.01);
        h += sin(r * 5.2 - t * 3.0) * 0.11 * uRippleAmp * exp(-r * 0.28);

        for (int i = 0; i < ${MAX_NODES}; i++) {
            if (i >= uNodeCount) break;
            vec2 p = xz - uNodePos[i];
            float d2 = dot(p, p);
            vec4 s = uNodeShape[i];
            h -= (s.x + 1.15 * s.y) * exp(-d2 / (0.45 + 0.20 * s.y));
            h += sin(sqrt(d2) * 8.5 - t * 5.0) * 0.12 * s.y * exp(-d2 / 0.7);
            if (s.z > 0.0) h += (s.x + 0.4 + 0.5 * s.z) * exp(-d2 / 0.52);
            h += 1.1 * s.w * exp(-d2 / 0.30);
        }
        return h;
    }

    void main() {
        vec2 xz = position.xz;
        float y = computeHeight(xz, uTime);

        float eps = 0.08;
        float yx = computeHeight(xz + vec2(eps, 0.0), uTime);
        float yz = computeHeight(xz + vec2(0.0, eps), uTime);
        vec2 grad = vec2(yx - y, yz - y) / eps;
        vStrain = clamp(length(grad) * 0.65, 0.0, 1.6);

        float faultZone = 0.0;
        float llmZone = 0.0;
        for (int i = 0; i < ${MAX_NODES}; i++) {
            if (i >= uNodeCount) break;
            vec2 p = xz - uNodePos[i];
            float d2 = dot(p, p);
            faultZone += exp(-d2 / 0.55) * uNodeShape[i].w;
            llmZone += exp(-d2 / 0.75) * uNodeShape[i].y;
        }
        vFaultZone = faultZone;
        vLlmZone = llmZone;

        vElevation = y;
        vEdgeFade = 1.0 - smoothstep(3.2, 4.6, length(xz));

        vec4 mvPosition = modelViewMatrix * vec4(xz.x, y, xz.y, 1.0);
        gl_Position = projectionMatrix * mvPosition;
    }
`;

const FRAGMENT_SHADER = `
    precision highp float;
    uniform float uTime;
    varying float vElevation;
    varying float vStrain;
    varying float vEdgeFade;
    varying float vFaultZone;
    varying float vLlmZone;

    void main() {
        if (vEdgeFade <= 0.01) discard;

        vec3 cyan    = vec3(0.0, 0.95, 1.0);
        vec3 violet  = vec3(0.75, 0.24, 1.0);
        vec3 magenta = vec3(1.0, 0.18, 0.85);
        vec3 amber   = vec3(1.0, 0.62, 0.10);
        vec3 crimson = vec3(1.0, 0.08, 0.26);

        vec3 col = cyan;
        if (vElevation < -0.15) {
            col = mix(cyan, violet, clamp((-vElevation - 0.15) / 1.25, 0.0, 1.0));
        }
        if (vLlmZone > 0.1) {
            col = mix(col, magenta, clamp(vLlmZone * 0.85, 0.0, 1.0));
        }
        if (vElevation > 0.04) {
            float ridge = clamp((vElevation - 0.02) / 0.9, 0.0, 1.0);
            col = mix(col, amber, ridge);
        }
        if (vFaultZone > 0.1) {
            col = mix(col, crimson, clamp(vFaultZone * 1.15, 0.0, 1.0));
        }

        float contour = abs(fract(vElevation * 3.5 - uTime * 0.35) - 0.5);
        float isobar = smoothstep(0.08, 0.0, contour) * 0.6;

        vec3 finalCol = col * (0.58 + vStrain * 0.72) + vec3(0.95, 0.98, 1.0) * isobar;
        float alpha = clamp((0.32 + vStrain * 0.40 + isobar * 0.42) * vEdgeFade, 0.0, 1.0);
        gl_FragColor = vec4(finalCol, alpha);
    }
`;

/** The fabric: this many lines in each direction, each with this many points, over this width. */
const LINES = 54;
const STEPS = 84;
const SPAN = 8.6;

const CLEAR_COLOR = 0x02040a;
/** Seconds of shader time per second of real time. */
const TIME_SCALE = 1.25;
/** Shader time used for a still picture, when motion is reduced. */
const STILL_TIME = 2.0;
const ROT_X_MIN = -0.35;
const ROT_X_MAX = 0.45;
const KEY_STEP = 0.08;

export interface GraphStage {
  dispose(): void;
}

export interface GraphStageOptions {
  /** False draws a still picture, and redraws only when the view is turned or resized. */
  animate: boolean;
}

interface Viewer {
  el: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rootGroup: THREE.Group;
  uniforms: { uTime: { value: number } };
}

function buildFabric(rootGroup: THREE.Group, material: THREE.ShaderMaterial): void {
  for (let dir = 0; dir < 2; dir++) {
    for (let i = 0; i < LINES; i++) {
      const fixed = (i / (LINES - 1) - 0.5) * SPAN;
      const geom = new THREE.BufferGeometry();
      const pos = new Float32Array(STEPS * 3);
      for (let j = 0; j < STEPS; j++) {
        const v = (j / (STEPS - 1) - 0.5) * SPAN;
        pos[j * 3] = dir === 0 ? v : fixed;
        pos[j * 3 + 1] = 0;
        pos[j * 3 + 2] = dir === 0 ? fixed : v;
      }
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      rootGroup.add(new THREE.Line(geom, material));
    }
  }
}

const GREEN = 0x00e699;
const CYAN = 0x00f2ff;
const RED = 0xff1e4a;
const AMBER = 0xff9d1c;
const VIOLET = 0xd855ff;
const MAGENTA = 0xff33e6;

/** A round plate with the node's number, always turned to the viewer. The list under the graph has the same numbers. */
function buildNumber(value: number): THREE.Sprite {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 4, 10, 0.82)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(235, 245, 255, 0.7)';
    ctx.stroke();
    ctx.fillStyle = '#f2f8ff';
    ctx.font = `bold ${value > 9 ? 30 : 38}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(value), size / 2, size / 2 + 2);
  }
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }),
  );
  sprite.scale.set(0.42, 0.42, 1);
  sprite.renderOrder = 2;
  return sprite;
}

/** The layer above the fabric: numbered nodes on stems, arcs in the order the agents ran, and the barrier. */
function buildDag(trace: GraphTrace): THREE.Group {
  const dag = new THREE.Group();
  const nodes = trace.nodes.slice(0, MAX_NODES);
  const denied = trace.denyFrom !== null;
  const last = nodes.length - 1;

  const placed = nodes.map((node) => {
    const isRoot = node.number === 0;
    const breached = trace.barrier?.breached === true && trace.barrier.node === node.number;
    let color = isRoot ? CYAN : GREEN;
    if (node.llm > 0) color = VIOLET;
    if (breached) color = AMBER;
    if (node.errors.length > 0 || (denied && !isRoot && node.number === last)) color = RED;
    return { node, color, pos: new THREE.Vector3(node.x, isRoot ? 0.45 : 0.36, node.z), r: isRoot ? 0.19 : 0.14 };
  });

  for (const { node, color, pos, r } of placed) {
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(r, 1),
      new THREE.MeshBasicMaterial({ color, wireframe: true }),
    );
    mesh.position.copy(pos);
    dag.add(mesh);

    const stem = new THREE.BufferGeometry().setFromPoints([pos, new THREE.Vector3(pos.x, -0.7, pos.z)]);
    dag.add(new THREE.Line(stem, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.4 })));

    const number = buildNumber(node.number);
    number.position.set(pos.x, pos.y + 0.34, pos.z);
    dag.add(number);

    if (node.llm > 0) {
      const llm = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.22, 1),
        new THREE.MeshBasicMaterial({ color: MAGENTA, wireframe: true }),
      );
      llm.position.set(pos.x, -0.95, pos.z);
      dag.add(llm);
    }
    if (node.errors.length > 0) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.62, 6),
        new THREE.MeshBasicMaterial({ color: RED, wireframe: true }),
      );
      cone.position.set(pos.x, 1.3, pos.z);
      dag.add(cone);
    }
  }

  // Arcs between the agents, in the order they ran. From the node where a denial starts, they are red.
  for (let i = 1; i < placed.length - 1; i++) {
    const s = placed[i].pos;
    const e = placed[i + 1].pos;
    const m = s.clone().lerp(e, 0.5);
    m.y += 0.52;
    const curve = new THREE.QuadraticBezierCurve3(s, m, e);
    const cGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(28));
    const col = trace.denyFrom !== null && i >= trace.denyFrom ? RED : CYAN;
    dag.add(new THREE.Line(cGeo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 })));
  }

  const barrierAt = trace.barrier ? placed[trace.barrier.node] : undefined;
  if (trace.barrier && barrierAt) {
    const at = barrierAt.pos;
    const breached = trace.barrier.breached;
    const ringGeo = new THREE.RingGeometry(0.4, 0.47, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: breached ? RED : GREEN, side: THREE.DoubleSide }),
    );
    ring.position.set(at.x, 0.08, at.z);
    dag.add(ring);

    if (breached) {
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 0.9, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: RED, wireframe: true, transparent: true, opacity: 0.6 }),
      );
      cyl.position.set(at.x, 0.25, at.z);
      dag.add(cyl);
    }
  }
  return dag;
}

function createViewer(el: HTMLElement, trace: GraphTrace): Viewer {
  const width = Math.max(1, el.clientWidth);
  const height = Math.max(1, el.clientHeight);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setClearColor(CLEAR_COLOR, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  el.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
  camera.position.set(0, 4.2, 7.1);
  camera.lookAt(0, -0.15, 0);

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const nodePos = Array.from({ length: MAX_NODES }, () => new THREE.Vector2());
  const nodeShape = Array.from({ length: MAX_NODES }, () => new THREE.Vector4());
  trace.nodes.slice(0, MAX_NODES).forEach((node, i) => {
    nodePos[i].set(node.x, node.z);
    nodeShape[i].set(node.well, node.llm, node.lift, node.fault);
  });
  const uniforms = {
    uTime: { value: 0 },
    uCenterWell: { value: trace.centerWell },
    uRippleAmp: { value: trace.ripple },
    uNodeCount: { value: Math.min(trace.nodes.length, MAX_NODES) },
    uNodePos: { value: nodePos },
    uNodeShape: { value: nodeShape },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  buildFabric(rootGroup, material);
  rootGroup.add(buildDag(trace));

  return { el, renderer, scene, camera, rootGroup, uniforms };
}

function disposeViewer(viewer: Viewer): void {
  const materials = new Set<THREE.Material>();
  viewer.scene.traverse((obj) => {
    const drawable = obj as Partial<THREE.Mesh>;
    drawable.geometry?.dispose();
    const mat = drawable.material;
    if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
    else if (mat) materials.add(mat);
  });
  materials.forEach((m) => {
    (m as Partial<THREE.SpriteMaterial>).map?.dispose();
    m.dispose();
  });
  viewer.renderer.dispose();
  viewer.renderer.forceContextLoss();
  viewer.renderer.domElement.remove();
}

/**
 * Draws one graph in each element, and keeps them turning together: a drag or an arrow key on any graph turns all of
 * them. Throws if WebGL is not available.
 */
export function mountGraphStage(
  items: Array<{ el: HTMLElement; trace: GraphTrace }>,
  options: GraphStageOptions,
): GraphStage {
  const viewers: Viewer[] = [];
  try {
    for (const item of items) viewers.push(createViewer(item.el, item.trace));
  } catch (err) {
    viewers.forEach(disposeViewer);
    throw err;
  }

  let rotY = 0.28;
  let rotX = 0.05;
  let time = options.animate ? 0 : STILL_TIME;
  let dirty = true;
  let frame = 0;
  let last = performance.now();
  const cleanups: Array<() => void> = [];

  const turn = (dy: number, dx: number): void => {
    rotY += dy;
    rotX = Math.max(ROT_X_MIN, Math.min(ROT_X_MAX, rotX + dx));
    dirty = true;
  };

  for (const viewer of viewers) {
    const el = viewer.el;
    let down = false;
    let px = 0;
    let py = 0;

    const onDown = (e: PointerEvent): void => {
      down = true;
      px = e.clientX;
      py = e.clientY;
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-grabbed');
    };
    const onMove = (e: PointerEvent): void => {
      if (!down) return;
      turn((e.clientX - px) * 0.01, (e.clientY - py) * 0.007);
      px = e.clientX;
      py = e.clientY;
    };
    const onUp = (): void => {
      down = false;
      el.classList.remove('is-grabbed');
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft') turn(-KEY_STEP, 0);
      else if (e.key === 'ArrowRight') turn(KEY_STEP, 0);
      else if (e.key === 'ArrowUp') turn(0, -KEY_STEP);
      else if (e.key === 'ArrowDown') turn(0, KEY_STEP);
      else return;
      e.preventDefault();
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('keydown', onKey);

    const observer = new ResizeObserver(() => {
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      viewer.camera.aspect = w / h;
      viewer.camera.updateProjectionMatrix();
      viewer.renderer.setSize(w, h, false);
      dirty = true;
    });
    observer.observe(el);

    cleanups.push(() => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('keydown', onKey);
      el.classList.remove('is-grabbed');
      observer.disconnect();
    });
  }

  const tick = (now: number): void => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) * 0.001, 0.05);
    last = now;
    if (options.animate) time += dt * TIME_SCALE;
    else if (!dirty) return;
    dirty = false;

    for (const viewer of viewers) {
      viewer.uniforms.uTime.value = time;
      viewer.rootGroup.rotation.y = rotY + Math.sin(time * 0.25) * 0.1;
      viewer.rootGroup.rotation.x = rotX;
      viewer.renderer.render(viewer.scene, viewer.camera);
    }
  };
  frame = requestAnimationFrame(tick);

  return {
    dispose(): void {
      cancelAnimationFrame(frame);
      cleanups.forEach((fn) => fn());
      viewers.forEach(disposeViewer);
    },
  };
}

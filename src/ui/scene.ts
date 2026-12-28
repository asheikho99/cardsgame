// The match in 3D. It draws what the table screen already shows: the elements of that screen stay where they are and
// keep doing the work (clicks, keyboard, wiping, votes), and this puts cards, players and a room in their place.
import {
  ACESFilmicToneMapping, AdditiveBlending, BoxGeometry, type BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, HemisphereLight,
  InstancedMesh, type Material, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, Path, PerspectiveCamera, PlaneGeometry,
  Quaternion, RepeatWrapping, SRGBColorSpace, Scene, Shape, ShapeGeometry, SphereGeometry, SpotLight, Texture, Vector3, WebGLRenderer,
} from 'three';
import { SUITS } from '../game/cards';
import { type Match, isIn } from '../game/rules';
import type { Session } from '../net/session';
import { blankCanvas, context, hex, stampPiece } from '../paint/render';
import { POTS } from './colors';
import { playerColor } from './dom';

const FOV = 36, EYE = new Vector3(0, 5, 8.6), LOOK = new Vector3(0, 0.4, 0);
const TABLE = { a: 5.3, b: 2.75 }; // half the width and half the depth
const PAPER = '#fbf1da', RATIO = 1.4;
const TALL = 380; // the height of a cardboard figure, whose portrait is the top 152
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => 1 - (1 - t) ** 3;
const damp = (from: number, to: number, speed: number, dt: number) => MathUtils.lerp(from, to, 1 - Math.exp(-speed * dt));

// ---- textures -------------------------------------------------------------------------

function textureOf(c: HTMLCanvasElement) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function paint(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = blankCanvas(w, h);
  draw(context(c));
  return c;
}
function tiled(c: HTMLCanvasElement, u: number, v: number) {
  const t = textureOf(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(u, v);
  return t;
}
const woodGrain = (base: string, line: string, planks: number) => paint(512, 512, x => {
  x.fillStyle = base;
  x.fillRect(0, 0, 512, 512);
  x.strokeStyle = line;
  for (let i = 0; i < 90; i++) {
    const y = (i * 512) / 90, sway = 2 + (i % 7);
    x.globalAlpha = 0.08 + (i % 5) * 0.05;
    x.lineWidth = 1 + (i % 3);
    x.beginPath();
    x.moveTo(0, y);
    x.bezierCurveTo(170, y + sway, 340, y - sway, 512, y);
    x.stroke();
  }
  x.globalAlpha = 0.6;
  x.lineWidth = 3;
  for (let i = 0; i < planks; i++) { const y = (i * 512) / planks; x.beginPath(); x.moveTo(0, y); x.lineTo(512, y); x.stroke(); }
});
const backArt = () => paint(300, 420, x => {
  x.fillStyle = PAPER;
  x.fillRect(0, 0, 300, 420);
  x.beginPath();
  x.roundRect(18, 18, 264, 384, 14);
  x.clip();
  x.fillStyle = '#23686f';
  x.fillRect(0, 0, 300, 420);
  x.strokeStyle = '#2f8a94';
  x.lineWidth = 17;
  for (let i = -420; i < 420; i += 48) { x.beginPath(); x.moveTo(i, 420); x.lineTo(i + 420, 0); x.stroke(); }
});
const feltArt = () => paint(256, 256, x => {
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) { x.fillStyle = i % 2 ? '#0000000f' : '#ffffff26'; x.fillRect((i * 97) % 256, (i * 57 + ((i * i) % 131)) % 256, 2, 1); }
});

/** A player as a cardboard figure: their portrait, a pale edge around it, and a body below. `arm` shows the painting arm. */
async function figureArt(svg: SVGElement, color: string, out: boolean, arm: boolean) {
  const copy = svg.cloneNode(true) as SVGElement, S = 4, drawn = !!copy.querySelector('image');
  if (!arm) copy.querySelector('.arm')?.remove();
  copy.setAttribute('width', String(128 * S));
  copy.setAttribute('height', String(152 * S));
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await image.decode();
  const figure = paint(128 * S, TALL * S, x => {
    const [l, r] = drawn ? [26, 102] : [12, 116];
    x.fillStyle = color;
    x.fillRect(l * S, 146 * S, (r - l) * S, (TALL - 146) * S);
    x.fillStyle = '#0000003d';
    x.fillRect((r - 28) * S, 151 * S, 28 * S, (TALL - 151) * S);
    x.drawImage(image, 0, 0);
  });
  const edge = paint(figure.width, figure.height, x => { x.drawImage(figure, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = PAPER; x.fillRect(0, 0, figure.width, figure.height); });
  return paint(figure.width, figure.height, x => {
    if (out) x.filter = 'grayscale(1) brightness(.45)';
    for (let i = 0; i < 20; i++) x.drawImage(edge, Math.cos((i / 20) * Math.PI * 2) * 10, Math.sin((i / 20) * Math.PI * 2) * 10);
    x.drawImage(figure, 0, 0);
  });
}

// ---- cards ------------------------------------------------------------------------------

const outline = (() => {
  const s = new Shape(), w = 0.5, h = RATIO / 2, r = 0.06;
  s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
  return s;
})();
const THICK = 0.022;
function cardParts() {
  const face = new ShapeGeometry(outline, 6), at = face.getAttribute('position'), uv = face.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) + 0.5, at.getY(i) / RATIO + 0.5);
  const edge = new ExtrudeGeometry(outline, { depth: THICK, bevelEnabled: false, curveSegments: 6 });
  edge.translate(0, 0, -THICK / 2);
  // The colors of a card must be exactly the ones that were painted, on every card alike, so light does not touch its face.
  const back = new MeshBasicMaterial({ map: textureOf(backArt()), toneMapped: false }), side = new MeshStandardMaterial({ color: '#d9cba6', roughness: 1 });
  return { face, edge, back, side };
}
type Parts = ReturnType<typeof cardParts>;
class CardModel {
  readonly root = new Group(); // where it is
  readonly turn = new Group(); // which side it shows
  readonly front = new MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  constructor(parts: Parts) {
    const front = new Mesh(parts.face, this.front), back = new Mesh(parts.face, parts.back), edge = new Mesh(parts.edge, parts.side);
    front.position.z = THICK / 2 + 0.001;
    back.position.z = -THICK / 2 - 0.001;
    back.rotation.y = Math.PI;
    edge.castShadow = true;
    this.turn.add(edge, back, front);
    this.root.add(this.turn);
  }
  show(c: HTMLCanvasElement) {
    this.front.map?.dispose();
    this.front.map = textureOf(c);
    this.front.needsUpdate = true;
  }
  dispose() { this.front.map?.dispose(); this.front.dispose(); this.root.removeFromParent(); }
}
interface Flight { from: Vector3; turned: Quaternion; size: number; at: number; ms: number; high: number; then?: () => void }
interface Pose { at: Vector3; turned: Quaternion; size: number }

// ---- the room -------------------------------------------------------------------------------

function ellipse(a: number, b: number) { const s = new Shape(); s.absellipse(0, 0, a, b, 0, Math.PI * 2, false, 0); return s; }

function buildRoom(scene: Scene) {
  const wood = new MeshStandardMaterial({ map: tiled(woodGrain('#8a5a33', '#4d2d14', 0), 0.5, 0.5), roughness: 0.55 });
  const dark = new MeshStandardMaterial({ map: tiled(woodGrain('#5b3a22', '#2d190b', 0), 0.4, 0.4), roughness: 0.75 });
  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number, parent: Object3D = scene) => {
    const m = new Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  // floor and walls
  add(new PlaneGeometry(40, 30), new MeshStandardMaterial({ map: tiled(woodGrain('#6d4629', '#2f1b0e', 6), 6, 5), roughness: 0.7 }), 0, -3, 2).rotation.x = -Math.PI / 2;
  const wall = new MeshStandardMaterial({ color: '#1f5a63', roughness: 1 });
  add(new PlaneGeometry(40, 14), wall, 0, 3, -7.2);
  add(new BoxGeometry(40, 1.9, 0.14), dark, 0, -2.05, -7.12);
  add(new BoxGeometry(40, 0.16, 0.3), wood, 0, -1.05, -7.05);
  // pictures of the four suits
  SUITS.forEach((_, k) => {
    [-1, 1].forEach(side => {
      const x = side * (1.55 + k * 2.75), g = new Group();
      g.position.set(x, 0.75 + (k % 2) * 0.22, -7);
      g.rotation.z = side * (k % 2 ? 0.025 : -0.02);
      add(new BoxGeometry(1.75, 2.05, 0.14), wood, 0, 0, 0, g);
      const suit = (k + (side > 0 ? 0 : 2)) % 4, art = paint(300, 360, c => { c.fillStyle = ['#f0dfb8', '#d9e6df', '#f3d9c4', '#dfe2ee'][k]!; c.fillRect(0, 0, 300, 360); const p = stampPiece(suit, 11 + k * 9 + side); c.drawImage(p, 25, 48, 250, (250 * p.height) / p.width); });
      add(new PlaneGeometry(1.45, 1.75), new MeshStandardMaterial({ map: textureOf(art), color: '#a89f90', roughness: 1 }), 0, 0, 0.08, g);
      scene.add(g);
    });
  });
  // the table
  const top = add(new ShapeGeometry(ellipse(TABLE.a - 0.2, TABLE.b - 0.2), 96), new MeshStandardMaterial({ color: '#14565f', map: tiled(feltArt(), 1, 1), roughness: 1 }), 0, 0, 0);
  top.rotation.x = -Math.PI / 2;
  top.castShadow = false;
  const ring = ellipse(TABLE.a + 0.12, TABLE.b + 0.12), hole = new Path();
  hole.absellipse(0, 0, TABLE.a - 0.22, TABLE.b - 0.22, 0, Math.PI * 2, true, 0);
  ring.holes.push(hole);
  add(new ExtrudeGeometry(ring, { depth: 0.16, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 4, curveSegments: 72 }), wood, 0, -0.13, 0).rotation.x = -Math.PI / 2;
  const skirt = add(new CylinderGeometry(1, 0.86, 0.5, 72, 1, true), dark, 0, -0.36, 0);
  skirt.scale.set(TABLE.a, 1, TABLE.b);
  // paint pots and brushes
  const tin = new MeshStandardMaterial({ color: '#e9dcc0', roughness: 0.6 });
  POTS.forEach(([, color], i) => {
    const left = i < 5, k = i % 5, x = (left ? -1 : 1) * (3.35 + (k % 3) * 0.42 + (k > 2 ? 0.2 : 0)), z = -0.85 + (k > 2 ? 0.42 : 0);
    add(new CylinderGeometry(0.17, 0.14, 0.24, 20), tin, x, 0.12, z);
    add(new CylinderGeometry(0.145, 0.145, 0.02, 20), new MeshStandardMaterial({ color: hex(color), roughness: 0.25 }), x, 0.24, z).castShadow = false;
  });
  for (const [x, z, turn] of [[3.45, 0.15, 0.5], [-3.3, 0.0, -0.7]] as const) {
    const g = new Group();
    g.position.set(x, 0.05, z);
    g.rotation.set(0, turn, Math.PI / 2);
    add(new CylinderGeometry(0.025, 0.035, 1, 8), wood, 0, 0, 0, g);
    add(new CylinderGeometry(0.045, 0.04, 0.12, 8), new MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.8, roughness: 0.3 }), 0, 0.54, 0, g);
    add(new CylinderGeometry(0.008, 0.05, 0.2, 8), new MeshStandardMaterial({ color: x > 0 ? '#c9264a' : '#2355c4', roughness: 0.5 }), 0, 0.7, 0, g);
    scene.add(g);
  }
  // light
  scene.add(new HemisphereLight('#cfeeea', '#3a2414', 1.15));
  const lamp = new SpotLight('#ffe3b0', 260, 30, 0.82, 0.75, 1.7);
  lamp.position.set(-1.2, 8, 2.6);
  lamp.target.position.set(0, 0, -0.8);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.03;
  lamp.shadow.camera.near = 2;
  lamp.shadow.camera.far = 20;
  scene.add(lamp, lamp.target);
  return { wood, dark, lamp };
}

/** The stand that holds a card up. One unit wide, like the card, with its foot at zero. */
function buildStand(wood: Material) {
  const g = new Group(), bar = (w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) => {
    const m = new Mesh(new BoxGeometry(w, h, d), wood);
    m.position.set(x, y, z);
    m.rotation.z = turn;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  bar(0.07, 1.62, 0.05, -0.3, 0.77, -0.07, -0.12);
  bar(0.07, 1.62, 0.05, 0.3, 0.77, -0.07, 0.12);
  bar(0.62, 0.07, 0.05, 0, 0.8, -0.06);
  bar(1.12, 0.07, 0.17, 0, -0.035, 0.02);
  return g;
}

interface Seat { key: string; root: Group; body: Mesh; shade: Mesh; looks: { rest: Texture | null; busy: Texture | null }; busy: boolean; fan: Group; cards: number; dx: number; dy: number; home: Vector3; new: boolean }

// ---- the scene -------------------------------------------------------------------------------

export function createScene(el: HTMLElement, session: Session) {
  const canvas = document.createElement('canvas');
  canvas.className = 'stage';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); // throws when there is no 3D here
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  el.prepend(canvas);
  el.classList.add('three');

  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, 0.1, 60), rest = new PerspectiveCamera(FOV, 1, 0.1, 60); // rest: where the camera is when nothing moves it
  scene.background = new Color('#0f3036');
  scene.add(camera);
  const { wood, dark, lamp } = buildRoom(scene), parts = cardParts();
  const spot = new SpotLight('#ffd27a', 0, 14, 0.24, 0.7, 1.2); // on whoever's turn it is
  spot.position.set(0, 6.5, 1.5);
  scene.add(spot, spot.target);

  const find = <T extends HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const slots = [...el.querySelectorAll<HTMLElement>('.cards .slot')] as [HTMLElement, HTMLElement], captions = [...el.querySelectorAll<HTMLElement>('.cards figcaption')];
  const seatRow = find('.seats'), handRow = find('.hand');
  const stands = slots.map(() => { const g = buildStand(wood); scene.add(g); return g; });
  const poses: Pose[] = slots.map(() => ({ at: new Vector3(), turned: new Quaternion(), size: 1 }));

  // ---- from the page to the room ----
  let wide = 1, high = 1, originX = 0, originY = 0;
  const tan = Math.tan(MathUtils.degToRad(FOV / 2)), forward = new Vector3(), up = new Vector3(), v = new Vector3(), aim = new Vector3(), foot = new Vector3(), q = new Quaternion(), q2 = new Quaternion(), Y = new Vector3(0, 1, 0);
  function resize() {
    const r = el.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    originX = r.left; originY = r.top;
    if (w === wide && h === high) return;
    wide = w; high = h;
    renderer.setSize(w, h, false);
    for (const c of [camera, rest]) { c.aspect = w / h; c.updateProjectionMatrix(); }
    rest.position.copy(EYE);
    rest.lookAt(LOOK);
    rest.updateMatrixWorld();
    rest.getWorldDirection(forward);
    up.set(0, 1, 0).applyQuaternion(rest.quaternion);
  }
  const ray = (x: number, y: number) => aim.set(((x - originX) / wide) * 2 - 1, 1 - ((y - originY) / high) * 2, 0.5).unproject(rest).sub(rest.position).normalize();
  const perPixel = (p: Vector3) => ((p.x - rest.position.x) * forward.x + (p.y - rest.position.y) * forward.y + (p.z - rest.position.z) * forward.z) * 2 * tan / high;
  const onPage = (p: Vector3, c: PerspectiveCamera) => { v.copy(p).project(c); return [((v.x + 1) / 2) * wide, ((1 - v.y) / 2) * high] as const; };
  /** How far something in the room has moved on the page because the camera did. */
  function drift(p: Vector3) { const [ax, ay] = onPage(p, camera), [bx, by] = onPage(p, rest); return [ax - bx, ay - by] as const; }

  // ---- the two cards on the table ----
  let targetNode: Element | null = null, playNode: Element | null = null, playCard: CardModel | null = null, flight: Flight | null = null, wiping: HTMLCanvasElement | null = null;
  const targetCard = new CardModel(parts);
  targetCard.root.visible = false;
  scene.add(targetCard.root);
  let targetFlight: Flight | null = null, stampMesh: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null, stampAt = 0, verdict = { fake: false, caught: false };
  const leaving: { card: CardModel; flight: Flight; to: Pose }[] = [];
  const pile = new Group(); // cards that were played and stay on the table
  pile.position.set(-3.55, 0, 0.75);
  scene.add(pile);
  const deck = new Group();
  deck.position.set(-4.35, 0, 0.35);
  deck.rotation.y = 0.18;
  for (let i = 0; i < 9; i++) { const c = flatCard(); c.position.set(Math.sin(i * 7) * 0.015, 0.02 + i * 0.026, Math.cos(i * 5) * 0.015); deck.add(c); }
  scene.add(deck);
  /** A card that lies face down. */
  function flatCard(size = 0.62) {
    const g = new Group(), back = new Mesh(parts.face, parts.back), edge = new Mesh(parts.edge, parts.side);
    back.position.z = THICK / 2 + 0.002;
    edge.castShadow = edge.receiveShadow = true;
    g.add(back, edge);
    g.rotation.x = -Math.PI / 2;
    g.scale.setScalar(size);
    return g;
  }
  const merged = (node: Element) => {
    const all = [...node.querySelectorAll('canvas')], first = all[0];
    return first ? paint(first.width, first.height, x => { x.fillStyle = PAPER; x.fillRect(0, 0, first.width, first.height); for (const c of all) x.drawImage(c, 0, 0, first.width, first.height); }) : null;
  };
  const poseOf = (o: Object3D): Pose => ({ at: o.getWorldPosition(new Vector3()), turned: o.getWorldQuaternion(new Quaternion()), size: o.getWorldScale(new Vector3()).x });
  const fly = (from: Pose, ms: number, high_: number, then?: () => void): Flight => ({ from: from.at.clone(), turned: from.turned.clone(), size: from.size, at: performance.now(), ms: calm() ? 1 : ms, high: high_, then });
  /** Moves a card along its flight, or keeps it where it belongs. Returns false once it has landed. */
  function move(card: CardModel, to: Pose, f: Flight | null, now: number, dt: number) {
    if (!f) {
      const k = 1 - Math.exp(-14 * dt);
      card.root.position.lerp(to.at, k);
      card.root.quaternion.slerp(to.turned, k);
      card.root.scale.setScalar(MathUtils.lerp(card.root.scale.x, to.size, k));
      return false;
    }
    const t = Math.min(1, (now - f.at) / f.ms), k = ease(t);
    card.root.position.lerpVectors(f.from, to.at, k);
    card.root.position.y += Math.sin(Math.min(1, k) * Math.PI) * f.high;
    card.root.quaternion.slerpQuaternions(f.turned, to.turned, k);
    card.root.scale.setScalar(MathUtils.lerp(f.size, to.size, k));
    if (t < 1) return true;
    f.then?.();
    return false;
  }

  // ---- the hand, which moves with the camera ----
  const hand = new Group(), held: { button: HTMLElement; card: CardModel; raise: number }[] = [], pointer = { x: 0, y: 0 };
  camera.add(hand);
  let lastPlayed: Pose | null = null;
  function syncHand() {
    const buttons = [...handRow.children] as HTMLElement[];
    if (buttons.length === held.length && buttons.every((b, i) => b === held[i]!.button)) return;
    const old = held.splice(0);
    buttons.forEach((button, i) => {
      const card = old[i]?.card ?? new CardModel(parts), face = button.querySelector('canvas');
      if (face) card.show(face);
      if (!old[i]) {
        hand.add(card.root);
        card.root.position.set(-0.5, 0.35, -5); // dealt from the table
        card.root.scale.setScalar(0.2);
      }
      held.push({ button, card, raise: 0 });
    });
    old.slice(buttons.length).forEach(o => o.card.dispose());
  }
  function drawHand(dt: number) {
    const D = 3, unit = (2 * tan * D) / high, middle = (held.length - 1) / 2;
    held.forEach((o, i) => {
      const r = o.button.getBoundingClientRect(), card = o.button.firstElementChild as HTMLElement, on = o.button.matches(':hover:enabled, :focus-visible:enabled');
      const cos = Math.cos(((i - middle) * 2.2 * Math.PI) / 180), sin = Math.sin(((i - middle) * 2.2 * Math.PI) / 180), lean = on ? 0 : -((i - middle) * 2.2 * Math.PI) / 180;
      // The button may be narrower than its card, which starts at the button's left side.
      const shift = (card.offsetWidth - o.button.offsetWidth) / 2, cx = r.left + r.width / 2 - originX + shift * (on ? 1 : cos), cy = r.top + r.height / 2 - originY + (on ? 0 : shift * sin);
      o.raise = damp(o.raise, on ? 1 : 0, 14, dt);
      const p = o.card.root, k = 1 - Math.exp(-16 * dt), near = 1 - o.raise * 0.09;
      v.set((cx - wide / 2) * unit * near, (high / 2 - cy) * unit * near, -D * near + i * 0.012);
      p.position.lerp(v, k);
      p.scale.setScalar(MathUtils.lerp(p.scale.x, card.offsetWidth * unit * (1 + o.raise * 0.04), k));
      q.setFromAxisAngle(v.set(0, 0, 1), lean);
      q2.setFromAxisAngle(Y, (i - middle) * -0.055 + o.raise * pointer.x * 0.35);
      q.multiply(q2);
      q2.setFromAxisAngle(v.set(1, 0, 0), -0.16 + o.raise * (0.12 - pointer.y * 0.25));
      p.quaternion.slerp(q.multiply(q2), k);
      if (on) lastPlayed = poseOf(p);
      o.card.front.color.setScalar(damp(o.card.front.color.r, (o.button as HTMLButtonElement).disabled ? 0.5 : 1, 8, dt)); // the rest of the room gets the light
    });
    hand.visible = !el.querySelector('.easel');
  }

  // ---- the others ----
  const seats: Seat[] = [], figure = new PlaneGeometry(1, TALL / 128).translate(0, (76 - TALL / 2) / 128, 0), chairBack = new BoxGeometry(1.02, 2.6, 0.1);
  const lookOf = (m: Match, i: number) => { const n = m.players.length; return m.players[(Math.max(0, session.seat) + 1 + i) % n]; };
  const seatOfPlayer = (m: Match, by: number) => { const n = m.players.length; return seats[(by - Math.max(0, session.seat) - 1 + n) % n]; };
  function newSeat(): Seat {
    const root = new Group();
    const body = new Mesh(figure, new MeshBasicMaterial({ alphaTest: 0.5, side: DoubleSide, toneMapped: false })), // in the player's exact color
      shade = new Mesh(figure, new MeshStandardMaterial({ alphaTest: 0.5, side: DoubleSide, roughness: 1, color: '#6e5334' })), chair = new Mesh(chairBack, dark);
    body.castShadow = true;
    shade.position.z = -0.035;
    chair.position.set(0, -1.33, -0.14);
    chair.castShadow = chair.receiveShadow = true;
    body.visible = shade.visible = false;
    root.add(body, shade, chair);
    const fan = new Group();
    scene.add(root, fan);
    return { key: '', root, body, shade, looks: { rest: null, busy: null }, busy: false, fan, cards: -1, dx: 0, dy: 0, home: new Vector3(), new: true };
  }
  function dropSeat(s: Seat) { s.looks.rest?.dispose(); s.looks.busy?.dispose(); (s.body.material as Material).dispose(); (s.shade.material as Material).dispose(); s.root.removeFromParent(); s.fan.removeFromParent(); }
  function wear(s: Seat) {
    const map = s.busy ? s.looks.busy : s.looks.rest;
    if (!map) return;
    const a = s.body.material as MeshBasicMaterial, b = s.shade.material as MeshStandardMaterial;
    a.map = map;
    b.map = map;
    a.needsUpdate = b.needsUpdate = true;
    s.body.visible = s.shade.visible = true;
  }
  function syncSeats(m: Match) {
    const boxes = [...seatRow.children];
    while (seats.length < boxes.length) seats.push(newSeat());
    while (seats.length > boxes.length) dropSeat(seats.pop()!);
    boxes.forEach((box, i) => {
      const p = lookOf(m, i), svg = box.querySelector<SVGElement>(':scope > .animal'), s = seats[i]!;
      if (!p || !svg) return;
      const key = JSON.stringify([p.id, p.animal, p.color, !!p.out, session.faces.get(p.id)?.length ?? 0, session.faceCount]);
      if (key !== s.key) {
        s.key = key;
        void Promise.all([figureArt(svg, playerColor(p.color)!, !!p.out, false), figureArt(svg, playerColor(p.color)!, !!p.out, true)]).then(([a, b]) => {
          if (closed || s.key !== key) return;
          s.looks.rest?.dispose(); s.looks.busy?.dispose();
          s.looks = { rest: textureOf(a), busy: textureOf(b) };
          wear(s);
        }, () => {});
      }
      const busy = m.phase === 'turn' && m.players[m.turn] === p;
      if (busy !== s.busy) { s.busy = busy; wear(s); }
      const cards = isIn(p) ? p.hand.length : 0;
      if (cards !== s.cards) {
        s.cards = cards;
        s.fan.clear();
        for (let c = 0; c < cards; c++) { const f = flatCard(0.46), t = c - (cards - 1) / 2; f.position.set(t * 0.15, 0.02 + c * 0.008, t * t * 0.008); f.rotation.z = -t * 0.07; s.fan.add(f); }
      }
    });
  }
  function drawSeats(m: Match, now: number, dt: number) {
    const moves: [HTMLElement, number, number][] = [];
    [...seatRow.children].forEach((box, i) => {
      const s = seats[i], art = box.querySelector(':scope > .animal');
      if (!s || !art) return;
      const r = art.getBoundingClientRect(), x = r.left + r.width / 2 - s.dx, y = r.top + r.height / 2 - s.dy, d = ray(x, y);
      let z = -3.4;
      for (let k = 0; k < 3; k++) { // just outside the edge of the table, which curves towards the sides
        v.copy(rest.position).addScaledVector(d, (z - rest.position.z) / d.z);
        z = Math.min(-1.1, -3.4 * Math.sqrt(Math.max(0, 1 - (v.x / (TABLE.a + 0.75)) ** 2)));
      }
      const size = r.width * perPixel(v), turn = Math.atan2(rest.position.x - v.x, rest.position.z - v.z) * 0.9;
      if (s.new) { s.new = false; s.home.copy(v); s.root.scale.setScalar(size); }
      s.home.lerp(v, 1 - Math.exp(-12 * dt));
      s.root.scale.setScalar(damp(s.root.scale.x, size, 12, dt));
      s.root.position.copy(s.home);
      const still = calm() ? 0 : 1;
      s.root.position.y += still * Math.sin(now / 900 + i * 1.7) * 0.012;
      s.root.rotation.set(0, turn + still * Math.sin(now / 1500 + i) * 0.03, still * (s.busy ? Math.sin(now / 130) * 0.022 : Math.sin(now / 1200 + i * 2) * 0.008));
      const light = (s.body.material as MeshBasicMaterial).color;
      light.setScalar(damp(light.r, s.busy ? 1 : 0.8, 6, dt));
      // their cards lie in front of them
      const a = Math.atan2(s.home.z * 1.5, s.home.x), edge = 0.78;
      s.fan.position.set(Math.cos(a) * TABLE.a * edge, 0, Math.sin(a) * TABLE.b * edge);
      s.fan.rotation.y = -Math.atan2(s.fan.position.x, -s.fan.position.z) * 0.55;
      const [dx, dy] = drift(s.home);
      moves.push([box as HTMLElement, dx, dy]);
      s.dx = dx; s.dy = dy;
      if (m.phase === 'turn' && s.busy) { spot.target.position.lerp(s.home, 1 - Math.exp(-6 * dt)); }
    });
    for (const [box, dx, dy] of moves) { box.style.setProperty('--dx', `${dx.toFixed(1)}px`); box.style.setProperty('--dy', `${dy.toFixed(1)}px`); } // the names stay on the figures
    spot.intensity = damp(spot.intensity, seats.some(s => s.busy) ? 130 : 0, 5, dt);
  }

  // ---- paint that flies when a card turns out to be a fake ----
  const drops = new InstancedMesh(new SphereGeometry(0.05, 8, 6), new MeshStandardMaterial({ roughness: 0.3 }), 46), speeds: Vector3[] = [], places: Vector3[] = [], M = new Matrix4();
  drops.frustumCulled = false;
  drops.visible = false;
  scene.add(drops);
  let burstAt = 0;
  function burst(at: Vector3, colors: readonly string[]) {
    if (calm()) return;
    burstAt = performance.now();
    drops.visible = true;
    for (let i = 0; i < drops.count; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.8 + Math.random() * 2.2;
      places[i] = at.clone().add(v.set(Math.cos(a) * 0.4, Math.sin(a) * 0.5, 0.05));
      speeds[i] = new Vector3(Math.cos(a) * s, 1.6 + Math.random() * 2.6, Math.sin(a) * s * 0.6 + 0.8);
      drops.setColorAt(i, new Color(colors[i % colors.length]));
    }
    drops.instanceColor!.needsUpdate = true;
  }
  function drawDrops(now: number, dt: number) {
    if (!drops.visible) return;
    const t = (now - burstAt) / 1000;
    if (t > 2.4) { drops.visible = false; return; }
    for (let i = 0; i < drops.count; i++) {
      const p = places[i]!, s = speeds[i]!;
      if (p.y > 0.03 || s.y > 0) { s.y -= 9 * dt; p.addScaledVector(s, dt); if (p.y < 0.03) p.y = 0.03; }
      const flat = p.y <= 0.031, k = Math.min(1, (2.4 - t) * 2) * (0.6 + (i % 5) * 0.18);
      M.makeScale(k * (flat ? 1.8 : 1), k * (flat ? 0.25 : 1), k * (flat ? 1.8 : 1)).setPosition(p);
      drops.setMatrixAt(i, M);
    }
    drops.instanceMatrix.needsUpdate = true;
  }

  // The cloth that wipes the paint off.
  const rag = new SphereGeometry(0.27, 40, 28), dots = rag.getAttribute('position');
  for (let i = 0; i < dots.count; i++) { // crumpled, with a ragged outline
    const x = dots.getX(i), y = dots.getY(i), a = Math.atan2(y, x), r = 1 + 0.13 * Math.sin(a * 5 + 1) + 0.07 * Math.sin(a * 9) + 0.05 * Math.sin(x * 40 + y * 23);
    dots.setXYZ(i, x * r * 1.1, y * r * 0.85, dots.getZ(i) * 0.24 + 0.03 * Math.sin(x * 26 + y * 9) + 0.02 * Math.sin(y * 34 - x * 12));
  }
  rag.computeVertexNormals();
  const cloth = new Mesh(rag, new MeshStandardMaterial({ map: tiled(paint(64, 64, x => { x.fillStyle = '#ece8f4'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#8fa6dd'; x.fillRect(0, 0, 22, 64); x.fillStyle = '#c9264a'; x.fillRect(30, 0, 5, 64); }), 9, 1), roughness: 1 }));
  cloth.castShadow = true;
  cloth.visible = false;
  // A soft glow behind the card everyone looks at.
  const glow = new Mesh(new PlaneGeometry(2.5, 3), new MeshBasicMaterial({ map: textureOf(paint(128, 128, x => { const g = x.createRadialGradient(64, 64, 8, 64, 64, 62); g.addColorStop(0, '#ffe2a0'); g.addColorStop(1, '#00000000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); })), transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0, toneMapped: false }));
  scene.add(glow);

  function stampOn(card: CardModel, node: Element) {
    const fake = node.classList.contains('fake'), color = fake ? '#c9264a' : '#2f8f4e';
    const art = paint(420, 200, x => {
      x.fillStyle = '#fffdf5f0'; x.strokeStyle = color; x.lineWidth = 15;
      x.beginPath(); x.roundRect(12, 12, 396, 176, 30); x.fill(); x.stroke();
      x.fillStyle = color; x.font = "400 132px 'Caveat Brush', cursive"; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(node.textContent ?? '', 210, 106);
    });
    stampMesh = new Mesh(new PlaneGeometry(0.94, 0.448), new MeshBasicMaterial({ map: textureOf(art), transparent: true, toneMapped: false }));
    stampMesh.rotation.z = 0.24;
    stampMesh.position.z = THICK / 2 + 0.03;
    card.turn.add(stampMesh);
    stampAt = performance.now();
  }
  function unstamp() { if (!stampMesh) return; stampMesh.material.map?.dispose(); stampMesh.material.dispose(); stampMesh.geometry.dispose(); stampMesh.removeFromParent(); stampMesh = null; }

  function syncCards(m: Match) {
    const t = slots[0].firstElementChild;
    if (t !== targetNode) {
      targetNode = t;
      const c = t && merged(t);
      if (c) {
        targetCard.show(c);
        targetCard.root.visible = true;
        targetFlight = fly({ at: new Vector3(-4.35, 0.4, 0.35), turned: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), size: 0.62 }, 900, 1.1);
        targetCard.turn.rotation.y = 0;
      }
    }
    const node = slots[1].firstElementChild;
    if (m.doubt) verdict = { fake: m.doubt.fake, caught: m.doubt.caught };
    if (node === playNode) return;
    playNode = node;
    wiping = null;
    unstamp();
    cloth.visible = false;
    cloth.removeFromParent();
    if (!node) { sendAway(); return; }
    if (!playCard) {
      playCard = new CardModel(parts);
      scene.add(playCard.root);
      const by = m.play?.by ?? session.seat, s = by === session.seat ? undefined : seatOfPlayer(m, by);
      const from: Pose = s ? { at: s.fan.position.clone().setY(0.3), turned: new Quaternion().setFromEuler(s.fan.children[0]?.rotation ?? s.root.rotation), size: 0.46 }
        : lastPlayed ?? { at: new Vector3(0, 2.6, 5.5), turned: rest.quaternion.clone(), size: 0.5 };
      flight = fly(from, 850, s ? 1 : 0.5);
      playCard.turn.rotation.y = node.classList.contains('back') || s ? Math.PI : 0;
      verdict = { fake: false, caught: false };
    }
    const face = merged(node);
    if (face) playCard.show(face);
    if (node.classList.contains('wiping') && face) { wiping = face; playCard.turn.add(cloth); }
    const label = slots[1].querySelector('.stamp');
    if (label) { stampOn(playCard, label); burst(poses[1]!.at, label.classList.contains('fake') ? ['#c9264a', '#f5b52e', '#1b1c1f', '#e8536b'] : ['#2f8f4e', '#7ed492', '#f5b52e', '#fbf1da']); }
  }
  /** Back to whoever was caught, or onto the pile. */
  function sendAway() {
    const card = playCard, m = session.match;
    if (!card) return;
    playCard = null;
    flight = null;
    const last = m?.log.at(-1), s = verdict.caught && last && last.by !== session.seat && m ? seatOfPlayer(m, last.by) : undefined;
    const lying = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    const onPile = !verdict.caught, to: Pose = s ? { at: s.fan.position.clone().setY(0.1), turned: lying, size: 0.46 } : onPile ? { at: pile.position.clone().setY(0.03 + pile.children.length * 0.024), turned: lying, size: 0.62 } : { at: new Vector3(0, 2.4, 6.5), turned: rest.quaternion.clone(), size: 0.3 };
    leaving.push({ card, to, flight: fly(poseOf(card.root), 700, 0.7, () => {
      card.dispose();
      if (!onPile) return;
      const c = flatCard();
      if (pile.children.length > 11) pile.clear();
      c.position.set(Math.random() * 0.12 - 0.06, 0.02 + pile.children.length * 0.024, Math.random() * 0.12 - 0.06);
      c.rotation.z = Math.random() * 0.7 - 0.35;
      pile.add(c);
    }) });
  }
  function drawCards(now: number, dt: number) {
    slots.forEach((slot, i) => {
      const r = slot.getBoundingClientRect(), x = r.left + r.width / 2, d = ray(x, r.bottom), far = (0.09 - rest.position.y) / d.y, pose = poses[i]!; // where that point of the page touches the table
      v.copy(rest.position).addScaledVector(d, far);
      pose.size = r.width * perPixel(v);
      stands[i]!.position.copy(v);
      stands[i]!.scale.setScalar(pose.size);
      pose.turned.copy(rest.quaternion).multiply(q.setFromAxisAngle(Y, i ? -0.09 : 0.09));
      stands[i]!.quaternion.copy(pose.turned);
      pose.at.copy(v).addScaledVector(up, (pose.size * RATIO) / 2);
    });
    if (targetCard.root.visible && !move(targetCard, poses[0]!, targetFlight, now, dt)) targetFlight = null;
    if (playCard) {
      if (!move(playCard, poses[1]!, flight, now, dt)) flight = null;
      const back = !!playNode?.classList.contains('back');
      if (!flight || flight.at + flight.ms * 0.45 < now) playCard.turn.rotation.y = damp(playCard.turn.rotation.y, back ? Math.PI : 0, 9, dt);
      if (wiping && playNode?.classList.contains('wiping')) {
        const x = context(wiping);
        x.fillStyle = PAPER;
        x.fillRect(0, 0, wiping.width, wiping.height);
        for (const c of playNode.querySelectorAll('canvas')) x.drawImage(c, 0, 0, wiping.width, wiping.height);
        playCard.front.map!.needsUpdate = true;
        const wiper = playNode.querySelector<HTMLElement>('.cloth');
        cloth.visible = Number(wiper?.style.opacity || 0) > 0;
        if (wiper) { cloth.position.set(parseFloat(wiper.style.left) / 100 - 0.5, (0.5 - parseFloat(wiper.style.top) / 100) * RATIO, 0.07); cloth.rotation.z = Math.sin(now / 90) * 0.3; }
      }
      if (stampMesh) { const t = Math.min(1, (now - stampAt) / 260); stampMesh.scale.setScalar(2.6 - 1.6 * ease(t)); stampMesh.position.z = 0.04 + (1 - ease(t)) * 1.1; stampMesh.material.opacity = Math.min(1, t * 2); }
    }
    for (const o of leaving.splice(0)) if (move(o.card, o.to, o.flight, now, dt)) { o.card.turn.rotation.y = damp(o.card.turn.rotation.y, Math.PI * (verdict.caught ? 0 : 1), 7, dt); leaving.push(o); }
  }

  // ---- the camera ----
  let near = 0, swayX = 0, swayY = 0;
  const NEAR: Partial<Record<Match['phase'], number>> = { reveal: 0.12, settled: 0.05, doubt: 0.02 };
  function drawCamera(m: Match, dt: number) {
    const still = calm();
    near = damp(near, still ? 0 : NEAR[m.phase] ?? 0, 2.6, dt);
    swayX = damp(swayX, still ? 0 : pointer.x * 0.32, 3, dt);
    swayY = damp(swayY, still ? 0 : pointer.y * 0.16, 3, dt);
    camera.position.copy(rest.position);
    camera.quaternion.copy(rest.quaternion);
    // Towards a point above the played card, level with the heads: the card grows, and nobody slides under the band at the top.
    const slot = slots[1].getBoundingClientRect(), far = poses[1]!.at.distanceTo(rest.position);
    camera.position.addScaledVector(ray(slot.left + slot.width / 2, seatRow.getBoundingClientRect().top), far * near);
    camera.position.x += swayX; camera.position.y -= swayY;
    camera.rotateY(swayX * 0.1); camera.rotateX(swayY * 0.1);
    camera.updateMatrixWorld();
    const g = glow.material;
    g.opacity = damp(g.opacity, m.phase === 'reveal' ? 0.5 : m.phase === 'settled' ? 0.3 : 0, 5, dt);
    glow.visible = g.opacity > 0.01;
    glow.position.copy(poses[1]!.at).addScaledVector(forward, 0.25);
    glow.quaternion.copy(rest.quaternion);
    glow.scale.setScalar(poses[1]!.size);
    captions.forEach((c, i) => { const p = poses[i]!, [x, y] = drift(foot.copy(p.at).addScaledVector(up, -p.size * 0.76)); c.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`; });
  }

  // ---- every frame ----
  let closed = false, frame = 0, last = performance.now(), count = 0, slow = 0, sharp = Math.min(2, devicePixelRatio || 1);
  renderer.setPixelRatio(sharp);
  function draw(now: number) {
    if (closed) return;
    frame = requestAnimationFrame(draw);
    const m = session.match;
    count++;
    if (!m || (el.querySelector('.easel') && count % 12)) return; // the easel covers nearly everything
    const gap = now - last, dt = Math.min(0.1, gap / 1000);
    last = now;
    // On a slow computer: fewer pixels first, then no shadows.
    if (gap < 400) slow = slow * 0.97 + gap * 0.03;
    if (count % 90 === 0 && slow > 30 && !el.querySelector('.easel')) {
      if (sharp > 0.8) renderer.setPixelRatio(sharp = Math.max(0.75, sharp * 0.75)); else if (lamp.castShadow) lamp.castShadow = false;
      wide = 0;
    }
    resize();
    syncSeats(m);
    syncCards(m);
    syncHand();
    drawCamera(m, dt);
    drawCards(now, dt);
    drawSeats(m, now, dt);
    drawHand(dt);
    drawDrops(now, dt);
    renderer.render(scene, camera);
  }
  const follow = (e: PointerEvent) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = (e.clientY / innerHeight) * 2 - 1; };
  addEventListener('pointermove', follow);
  resize();
  frame = requestAnimationFrame(draw);

  return {
    close() {
      closed = true;
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', follow);
      scene.traverse(o => {
        const mesh = o as Mesh;
        mesh.geometry?.dispose();
        for (const mat of [mesh.material ?? []].flat() as MeshStandardMaterial[]) { mat.map?.dispose(); mat.dispose(); }
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

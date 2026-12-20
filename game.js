import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const canvas = $('world');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#a9b5a0');
scene.fog = new THREE.FogExp2('#9aa995', 0.0085);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 260);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
scene.add(new THREE.HemisphereLight(0xd9eddd, 0x46584b, 2.0));
const sun = new THREE.DirectionalLight(0xffe6bb, 3.2);
sun.position.set(-35, 55, 20); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -80; sun.shadow.camera.right = 80; sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80;
scene.add(sun);

const MAT = (color, roughness = .8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const mats = {
  ground: MAT('#788a6a'), grass: MAT('#92a078'), darkGrass: MAT('#596e59'), trunk: MAT('#594a38'), leaf: MAT('#354f42'), leaf2: MAT('#52694b'), stone: MAT('#77796b'), concrete: MAT('#777e70'), wall: MAT('#9b9a83'), roof: MAT('#3b4b44'), teal: MAT('#3ad7ba', .35, .3), lime: MAT('#c7fa67', .4, .1), red: MAT('#f36c55', .4), player: MAT('#d4dbbd'), navy: MAT('#263d42'), gun: MAT('#222c2a', .35, .4), crate: MAT('#b48651'), glow: new THREE.MeshBasicMaterial({ color: '#bfff69' })
};
const terrain = new THREE.Group(); scene.add(terrain);
const obstacles = [];
const pickups = [];
const bots = [];
const effects = [];
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const tempV = new THREE.Vector3();
const ARENA = 76;
let running = false, paused = false, ended = false, lastTime = 0, matchStart = 0;
let yaw = 0, pitch = 0, mouseDown = false, fireHeld = false, reloadUntil = 0, fireAt = 0, phaseUntil = 0, shieldUntil = 0, lastPhase = -99, lastShield = -99, medkits = 2;
let ammo = 30, reserve = 120, kills = 0, damageDealt = 0, health = 100, armor = 75, zoneRadius = 69, toastUntil = 0, lastToast = '';
const keys = new Set();
const player = { group: new THREE.Group(), pos: new THREE.Vector3(0, 0, 14), vel: new THREE.Vector3(), speed: 6.5, invulnerable: 0 };
let shieldMesh, zoneMesh, zoneGlow, playerMuzzle;
const input = { x: 0, y: 0, pointerX: 0, pointerY: 0, mobileFire: false };

function box(parent, size, material, pos, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material); mesh.position.set(...pos); mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function cylinder(parent, rt, rb, h, material, pos, radial = 8) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, radial), material); mesh.position.set(...pos); mesh.castShadow = true; parent.add(mesh); return mesh;
}
function groundHeight(x, z) {
  return Math.sin(x * .085) * .32 + Math.cos(z * .08) * .28 + Math.sin((x + z) * .05) * .2;
}
function makeTerrain() {
  const geo = new THREE.PlaneGeometry(190, 190, 80, 80); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals(); const floor = new THREE.Mesh(geo, mats.ground); floor.receiveShadow = true; terrain.add(floor);
  const grid = new THREE.GridHelper(180, 90, 0x738a72, 0x536750); grid.position.y = -.28; grid.material.transparent = true; grid.material.opacity = .11; terrain.add(grid);
  // pale roads through the abandoned frontier
  const roadMat = new THREE.MeshStandardMaterial({ color: '#a3a18a', roughness: 1 });
  for (const [x, z, sx, sz, rot] of [[0, 0, 7, 190, 0], [0, -4, 190, 6, 0], [27, 24, 5, 65, .35], [-34, -26, 5, 58, -.32]]) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), roadMat); road.rotation.x = -Math.PI / 2; road.rotation.z = rot; road.position.set(x, groundHeight(x, z) + .035, z); terrain.add(road);
  }
  // Landmark clusters: modular ruined outpost, watchtower, and roadside shelters.
  makeBuilding(0, -27, 12, 8, 'relay'); makeBuilding(24, 23, 12, 10, 'compound'); makeBuilding(-34, -24, 10, 8, 'depot'); makeBuilding(39, -34, 8, 9, 'tower');
  makeBuilding(-5, 41, 12, 9, 'ruin'); makeBuilding(-49, 12, 8, 8, 'cabin');
  // Scatter trees, boulders, scrap and cover away from the roads and structures.
  let seed = 93741; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 140; i++) {
    let x = (rand() - .5) * 145, z = (rand() - .5) * 145;
    if (Math.abs(x) < 10 || Math.abs(z) < 9 || Math.hypot(x, z) < 12) continue;
    if (obstacles.some(o => Math.abs(o.x - x) < o.r + 2 && Math.abs(o.z - z) < o.r + 2)) continue;
    if (rand() < .72) makeTree(x, z, .7 + rand() * .8); else makeRock(x, z, .65 + rand() * 1.2);
  }
  for (let i = 0; i < 30; i++) { const x = (rand() - .5) * 128, z = (rand() - .5) * 128; if (Math.hypot(x, z) > 10) makeCrate(x, z, rand() < .3); }
  makeZone();
  makePlayer();
  for (let i = 0; i < 10; i++) makeBot(i);
}
function makeBuilding(x, z, w, d, type) {
  const y = groundHeight(x, z), g = new THREE.Group(); g.position.set(x, y, z); terrain.add(g);
  const wall = type === 'relay' ? MAT('#a69c7b') : type === 'depot' ? MAT('#8c927c') : mats.wall;
  box(g, [w, 4.1, d], wall, [0, 2.05, 0]);
  // Chunky roof lip and readable color-coded landmark trim.
  box(g, [w + .8, .35, d + .8], mats.roof, [0, 4.2, 0]);
  const trim = type === 'relay' ? mats.teal : type === 'tower' ? mats.red : mats.crate;
  box(g, [w * .56, .12, .17], trim, [0, 3.15, d / 2 + .09], false);
  for (const side of [-1, 1]) {
    box(g, [.2, 1.4, .18], mats.gun, [side * w * .27, 2.2, d / 2 + .1], false);
    const win = box(g, [1.25, .75, .12], MAT('#334b49', .35), [side * w * .27, 2.65, d / 2 + .12], false);
  }
  const door = box(g, [1.45, 2.3, .15], mats.roof, [0, 1.15, d / 2 + .1]);
  if (type === 'tower') { box(g, [w * .6, .45, d * .6], mats.roof, [0, 5.25, 0]); cylinder(g, .22, .22, 3.2, mats.gun, [0, 6.9, 0], 8); cylinder(g, .28, .28, .12, mats.red, [0, 8.5, 0], 8); }
  if (type === 'relay') { cylinder(g, .22, .34, 2.1, mats.gun, [w * .3, 5.35, -d * .3]); cylinder(g, .08, .08, 3.1, mats.teal, [w * .3, 6.8, -d * .3]); }
  obstacles.push({ x, z, r: Math.max(w, d) * .48 + .5 });
  // A few doors are open silhouettes so the structures feel traversable at a glance.
  return g;
}
function makeTree(x, z, scale) {
  const g = new THREE.Group(); g.position.set(x, groundHeight(x, z), z); g.scale.setScalar(scale); terrain.add(g);
  cylinder(g, .18, .28, 2.1, mats.trunk, [0, 1.05, 0], 7);
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.8, 7), randMat(x + z)); c1.position.y = 2.65; c1.castShadow = true; g.add(c1);
  const c2 = new THREE.Mesh(new THREE.ConeGeometry(.98, 2.1, 7), mats.leaf); c2.position.y = 3.65; c2.castShadow = true; g.add(c2);
  obstacles.push({ x, z, r: .75 * scale });
}
function randMat(n) { return Math.abs(Math.round(n)) % 2 ? mats.leaf : mats.leaf2; }
function makeRock(x, z, s) {
  const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), mats.stone); mesh.position.set(x, groundHeight(x, z) + s * .55, z); mesh.scale.y = .65; mesh.rotation.set(.2, x * .2, z * .17); mesh.castShadow = true; mesh.receiveShadow = true; terrain.add(mesh); obstacles.push({ x, z, r: s * .8 });
}
function makeCrate(x, z, loot = false) {
  const group = new THREE.Group(); group.position.set(x, groundHeight(x, z), z); terrain.add(group);
  const material = loot ? mats.crate : MAT('#65715d');
  box(group, [1.35, 1.15, 1.2], material, [0, .58, 0]);
  box(group, [1.4, .12, .12], mats.gun, [0, .58, .62], false); box(group, [.12, 1.12, .12], mats.gun, [-.4, .58, .63], false); box(group, [.12, 1.12, .12], mats.gun, [.4, .58, .63], false);
  obstacles.push({ x, z, r: .85 });
  if (loot) {
    const glow = new THREE.PointLight(0xc5ff73, 1.1, 5); glow.position.y = 1.4; group.add(glow);
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(.25), mats.glow); beacon.position.y = 1.55; group.add(beacon);
    pickups.push({ group, x, z, kind: Math.random() < .5 ? 'ammo' : 'med', beacon });
  }
}
function makeZone() {
  const ringGeo = new THREE.TorusGeometry(1, .16, 5, 160); ringGeo.rotateX(Math.PI / 2);
  zoneMesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#d8ff80', transparent: true, opacity: .8 })); zoneMesh.position.y = 1.7; scene.add(zoneMesh);
  zoneGlow = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3, 100, 1, true), new THREE.MeshBasicMaterial({ color: '#c4f974', transparent: true, opacity: .055, side: THREE.DoubleSide })); zoneGlow.position.y = 1.25; scene.add(zoneGlow);
}
function makePlayer() {
  const g = player.group; scene.add(g);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.65, 16), new THREE.MeshBasicMaterial({ color: '#13201b', transparent: true, opacity: .32 })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = .045; g.add(shadow);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.43, .76, 4, 8), mats.player); torso.position.y = 1.25; torso.castShadow = true; g.add(torso);
  const pack = box(g, [.52, .6, .27], mats.navy, [0, 1.34, .42]);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.28, 10, 8), MAT('#d1b294')); head.position.y = 2.02; head.castShadow = true; g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(.31, 10, 6, 0, Math.PI * 2, 0, Math.PI * .55), mats.navy); helmet.position.y = 2.12; helmet.castShadow = true; g.add(helmet);
  for (const side of [-1, 1]) { const arm = box(g, [.2, .75, .22], mats.player, [side * .49, 1.25, -.06]); arm.rotation.z = side * -.14; const leg = box(g, [.28, .76, .3], mats.navy, [side * .22, .48, 0]); }
  const gun = box(g, [.16, .15, 1.05], mats.gun, [0, 1.52, -.65]); box(g, [.2, .3, .22], mats.gun, [0, 1.38, -.43]);
  playerMuzzle = new THREE.PointLight(0xcaff7b, 0, 4); playerMuzzle.position.set(0, 1.55, -1.2); g.add(playerMuzzle);
  shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), new THREE.MeshBasicMaterial({ color: '#79e9dd', transparent: true, opacity: .12, wireframe: true })); shieldMesh.visible = false; g.add(shieldMesh); shieldMesh.position.y = 1.25;
}
function makeBot(i) {
  const a = i / 10 * Math.PI * 2 + .25, r = 30 + (i % 3) * 8;
  const bot = { id: i, pos: new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), health: 100, alive: true, fireAt: 1 + Math.random() * 3, wander: Math.random() * 6, target: new THREE.Vector3(), group: new THREE.Group(), flash: 0, armor: 25 };
  const g = bot.group; scene.add(g);
  const tint = i % 3 === 0 ? MAT('#8f6650') : i % 3 === 1 ? MAT('#5d7768') : MAT('#6a6980');
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.4, .72, 4, 7), tint); torso.position.y = 1.19; torso.castShadow = true; g.add(torso);
  box(g, [.49, .55, .25], mats.gun, [0, 1.3, .39]);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.26, 8, 7), MAT('#b89271')); head.position.y = 1.94; head.castShadow = true; g.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(.29, 8, 6), mats.roof); helm.position.y = 2.02; g.add(helm);
  box(g, [.13, .14, .92], mats.gun, [0, 1.47, -.57]);
  bot.marker = new THREE.Mesh(new THREE.RingGeometry(.35, .48, 16), new THREE.MeshBasicMaterial({ color: '#ff7a63', side: THREE.DoubleSide })); bot.marker.rotation.x = -Math.PI / 2; bot.marker.position.y = 2.5; g.add(bot.marker);
  bots.push(bot);
}

function showToast(message, duration = 1900) { lastToast = message; toastUntil = performance.now() + duration; $('toast').textContent = message; $('toast').classList.remove('hidden'); }
function addFeed(message) { $('feed-message').textContent = message; }
function startGame() {
  health = 100; armor = 75; ammo = 30; reserve = 120; kills = 0; damageDealt = 0; medkits = 2; ended = false; paused = false; running = true;
  player.pos.set(0, 0, 14); player.invulnerable = 2; yaw = 0; pitch = 0;
  bots.forEach((b, i) => { const a = i / 10 * Math.PI * 2 + .25, r = 30 + (i % 3) * 8; b.pos.set(Math.cos(a) * r, 0, Math.sin(a) * r); b.health = 100; b.alive = true; b.group.visible = true; b.fireAt = 1.5 + Math.random() * 2; b.armor = 25; });
  pickups.forEach(p => { p.group.visible = true; });
  $('title-screen').classList.add('hidden'); $('end-screen').classList.add('hidden'); $('pause-screen').classList.add('hidden'); $('hud').classList.remove('hidden');
  $('kill-count').textContent = '00'; $('med-count').textContent = medkits; addFeed('Relay synced. Good hunting.');
  matchStart = performance.now(); lastTime = 0; zoneRadius = 69; fireAt = 0; reloadUntil = 0; phaseUntil = 0; shieldUntil = 0; lastPhase = -99; lastShield = -99;
  document.body.requestPointerLock?.(); showToast('DROP COMPLETE — HOSTILES IN THE SECTOR');
}
function endGame(victory) {
  if (ended) return; ended = true; running = false; document.exitPointerLock?.();
  $('end-eyebrow').textContent = victory ? 'SIGNAL SECURED' : 'SIGNAL LOST';
  $('end-title').textContent = victory ? 'YOU SURVIVED.' : 'ELIMINATED';
  $('end-copy').textContent = victory ? 'The frontier is yours. For now.' : 'The frontier remembers.';
  $('end-kills').textContent = String(kills).padStart(2, '0'); $('end-time').textContent = formatTime((performance.now() - matchStart) / 1000); $('end-damage').textContent = String(Math.round(damageDealt)).padStart(3, '0');
  $('end-screen').classList.remove('hidden');
}
function formatTime(seconds) { const n = Math.max(0, Math.floor(seconds)); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
function togglePause(force) {
  if (!running || ended) return; paused = force ?? !paused;
  $('pause-screen').classList.toggle('hidden', !paused); if (paused) document.exitPointerLock?.(); else document.body.requestPointerLock?.();
}
function activatePhase() {
  const now = performance.now() / 1000;
  if (!running || paused || now - lastPhase < 9) return;
  lastPhase = now; phaseUntil = now + .65; player.invulnerable = .72;
  const forward = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)); player.pos.addScaledVector(forward, 8);
  player.pos.x = THREE.MathUtils.clamp(player.pos.x, -ARENA, ARENA); player.pos.z = THREE.MathUtils.clamp(player.pos.z, -ARENA, ARENA);
  showToast('PHASE SHIFT — INVULNERABLE');
}
function activateMedkit() {
  if (!running || paused || medkits <= 0 || health >= 100) return;
  medkits--; health = Math.min(100, health + 45); $('med-count').textContent = medkits; updateVitals(); showToast('MEDKIT APPLIED  +45 VITALS');
}
function activateShield() {
  const now = performance.now() / 1000;
  if (!running || paused || now - lastShield < 18) return;
  lastShield = now; shieldUntil = now + 5; shieldMesh.visible = true; showToast('AEGIS SHIELD ONLINE — 5 SEC');
}
function reload() {
  if (!running || paused || ammo >= 30 || reserve <= 0 || performance.now() < reloadUntil) return;
  reloadUntil = performance.now() + 1250; $('weapon-state').textContent = 'RELOADING';
  setTimeout(() => { if (!running) return; const loaded = Math.min(30 - ammo, reserve); ammo += loaded; reserve -= loaded; $('ammo-current').textContent = ammo; $('ammo-reserve').textContent = reserve; $('weapon-state').textContent = 'READY'; }, 1250);
}
function shoot() {
  const now = performance.now();
  if (!running || paused || now < fireAt || now < reloadUntil) return;
  if (ammo <= 0) { if (reserve) reload(); else showToast('OUT OF AMMO — FIND SUPPLIES'); fireAt = now + 350; return; }
  fireAt = now + 145; ammo--; $('ammo-current').textContent = ammo;
  playerMuzzle.intensity = 4; setTimeout(() => { if (playerMuzzle) playerMuzzle.intensity = 0; }, 52);
  const origin = player.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
  const direction = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
  // Subtle cone spread keeps the rifle readable and rewards closer engagements.
  direction.x += (Math.random() - .5) * .019; direction.y += (Math.random() - .5) * .014; direction.z += (Math.random() - .5) * .019; direction.normalize();
  let nearest = null, nearestD = 62;
  for (const bot of bots) {
    if (!bot.alive) continue;
    const center = bot.pos.clone().add(new THREE.Vector3(0, 1.15, 0)); const to = center.sub(origin); const dist = to.length();
    if (dist > nearestD || dist < 0.1) continue;
    if (to.normalize().dot(direction) > .991 - dist * .00004) { nearest = bot; nearestD = dist; }
  }
  if (nearest) {
    const damage = 26 + Math.random() * 10; nearest.health -= damage; damageDealt += damage; nearest.flash = now + 100;
    showHitMarker(); spawnTracer(origin, nearest.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), '#e3fa9a');
    if (nearest.health <= 0) { nearest.alive = false; nearest.group.visible = false; kills++; $('kill-count').textContent = String(kills).padStart(2, '0'); addFeed(`Operator ${String(nearest.id + 1).padStart(2, '0')} neutralized.`); showToast('HOSTILE DOWN — OPERATOR ELIMINATED'); if (bots.every(b => !b.alive)) endGame(true); }
  } else spawnTracer(origin, origin.clone().addScaledVector(direction, 31), '#ddf496');
  if (ammo === 0 && reserve > 0) reload();
}
function showHitMarker() { const hit = $('hit-marker'); hit.classList.add('show'); setTimeout(() => hit.classList.remove('show'), 130); }
function spawnTracer(a, b, color) {
  const geometry = new THREE.BufferGeometry().setFromPoints([a, b]); const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: .8 })); scene.add(line); effects.push({ object: line, expires: performance.now() + 85 });
}
function updatePlayer(dt, now) {
  let forwardInput = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) - input.y;
  let sideInput = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + input.x;
  const length = Math.hypot(forwardInput, sideInput); if (length > 1) { forwardInput /= length; sideInput /= length; }
  const forward = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)); const right = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 10 : player.speed;
  const move = forward.multiplyScalar(forwardInput).add(right.multiplyScalar(sideInput));
  const nextX = THREE.MathUtils.clamp(player.pos.x + move.x * speed * dt, -ARENA, ARENA);
  const nextZ = THREE.MathUtils.clamp(player.pos.z + move.z * speed * dt, -ARENA, ARENA);
  if (!collides(nextX, player.pos.z, .55)) player.pos.x = nextX;
  if (!collides(player.pos.x, nextZ, .55)) player.pos.z = nextZ;
  player.pos.y = groundHeight(player.pos.x, player.pos.z); player.group.position.copy(player.pos); player.group.rotation.y = -yaw;
  player.group.visible = now > phaseUntil;
  shieldMesh.visible = now < shieldUntil;
  if (fireHeld || mouseDown || input.mobileFire) shoot();
  camera.position.set(player.pos.x - Math.sin(yaw) * 8.6, player.pos.y + 7.1, player.pos.z + Math.cos(yaw) * 8.6);
  const look = player.pos.clone().add(new THREE.Vector3(Math.sin(yaw) * 3, 1.35 + pitch * 1.7, -Math.cos(yaw) * 3)); camera.lookAt(look);
  camera.fov = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 65 : 60; camera.updateProjectionMatrix();
  const spread = length > .1 ? 1.3 + length * .5 : 1; $('reticle').style.transform = `translate(-50%,-50%) scale(${spread})`;
}
function collides(x, z, radius) { return obstacles.some(o => Math.hypot(x - o.x, z - o.z) < o.r + radius); }
function updateBots(dt, elapsed, now) {
  for (const bot of bots) {
    if (!bot.alive) continue;
    bot.group.position.copy(bot.pos); bot.pos.y = groundHeight(bot.pos.x, bot.pos.z); bot.group.position.y = bot.pos.y;
    const dx = player.pos.x - bot.pos.x, dz = player.pos.z - bot.pos.z, distance = Math.hypot(dx, dz);
    if (distance > 10) {
      bot.wander += dt; const stride = distance > 25 ? 2.4 : 1.45;
      const nx = bot.pos.x + dx / distance * stride * dt + Math.sin(bot.wander) * dt * .7;
      const nz = bot.pos.z + dz / distance * stride * dt + Math.cos(bot.wander) * dt * .7;
      if (!collides(nx, nz, .55)) { bot.pos.x = nx; bot.pos.z = nz; }
    } else { bot.wander += dt; bot.pos.x += Math.cos(bot.wander * .7) * dt * .7; bot.pos.z += Math.sin(bot.wander * .7) * dt * .7; }
    bot.group.rotation.y = -Math.atan2(dx, -dz); bot.marker.visible = distance < 30;
    if (distance < 47) {
      bot.fireAt -= dt;
      if (bot.fireAt <= 0) {
        bot.fireAt = 2.3 + Math.random() * 1.8;
        const accuracy = Math.max(.22, .77 - distance / 95);
        if (Math.random() < accuracy && now > player.invulnerable && now > shieldUntil) {
          takeDamage(6 + Math.random() * 6);
          const from = bot.pos.clone().add(new THREE.Vector3(0, 1.5, 0)); spawnTracer(from, player.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), '#ff886d');
        } else if (Math.random() < .28) spawnTracer(bot.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), player.pos.clone().add(new THREE.Vector3((Math.random() - .5) * 4, 1.3, (Math.random() - .5) * 4)), '#ff886d');
      }
    }
  }
}
function takeDamage(amount) {
  if (ended) return;
  const absorbed = Math.min(armor, amount * .72); armor -= absorbed; health = Math.max(0, health - (amount - absorbed));
  updateVitals(); const flash = $('damage-flash'); flash.classList.add('show'); setTimeout(() => flash.classList.remove('show'), 150);
  if (health <= 0) endGame(false);
}
function updateVitals() {
  $('health-text').textContent = `${Math.ceil(health)} / 100`; $('armor-text').textContent = `${Math.ceil(armor)} / 100`;
  $('health-bar').style.width = `${health}%`; $('armor-bar').style.width = `${armor}%`;
}
function updateZone(elapsed, dt) {
  const startDelay = 35, shrinkDuration = 150, t = THREE.MathUtils.clamp((elapsed - startDelay) / shrinkDuration, 0, 1);
  zoneRadius = 69 - t * 57;
  zoneMesh.scale.set(zoneRadius, zoneRadius, zoneRadius); zoneGlow.scale.set(zoneRadius, 1, zoneRadius);
  zoneMesh.position.x = zoneGlow.position.x = 0; zoneMesh.position.z = zoneGlow.position.z = 0;
  if (elapsed < startDelay) { $('zone-timer').textContent = formatTime(startDelay - elapsed); $('phase-label').textContent = 'THE HUNT IS ON'; }
  else if (t < 1) { $('zone-timer').textContent = formatTime(shrinkDuration * (1 - t)); $('phase-label').textContent = t > .65 ? 'RIFT CLOSING FAST' : 'RIFT COLLAPSE'; }
  else { $('zone-timer').textContent = '00:00'; $('phase-label').textContent = 'EXTRACTION WINDOW'; }
  $('objective').textContent = elapsed < startDelay ? 'SURVIVE THE COLLAPSE' : 'STAY INSIDE THE RIFT';
  $('objective-detail').textContent = elapsed < startDelay ? 'Eliminate hostiles or outlast them.' : 'The safe zone is shrinking. Keep moving.';
  const distance = Math.hypot(player.pos.x, player.pos.z);
  if (distance > zoneRadius && elapsed > startDelay) { takeDamage(5 * dt); if (Math.floor(elapsed) % 4 === 0) addFeed('Warning: outside the safe zone.'); }
  for (const bot of bots) if (bot.alive && Math.hypot(bot.pos.x, bot.pos.z) > zoneRadius && elapsed > startDelay) { bot.health -= 9 * dt; if (bot.health <= 0) { bot.alive = false; bot.group.visible = false; } }
  if (elapsed >= 220 && !ended) endGame(true);
}
function nearestPickup() {
  let nearest = null, dMin = 2.5;
  for (const item of pickups) if (item.group.visible) { const d = Math.hypot(player.pos.x - item.x, player.pos.z - item.z); if (d < dMin) { nearest = item; dMin = d; } }
  $('interact-prompt').classList.toggle('hidden', !nearest);
  return nearest;
}
function collectPickup() {
  const item = nearestPickup(); if (!item) return;
  item.group.visible = false;
  if (item.kind === 'ammo') { reserve += 45; $('ammo-reserve').textContent = reserve; showToast('AMMO CACHE — +45 RIFLE ROUNDS'); }
  else { medkits = Math.min(4, medkits + 1); $('med-count').textContent = medkits; showToast('FIELD MEDKIT ACQUIRED'); }
}
function updateHud(elapsed, now) {
  $('alive-count').textContent = String(1 + bots.filter(b => b.alive).length).padStart(2, '0');
  $('objective-line')?.style.setProperty('width', '35%');
  const fill = document.querySelector('.objective-line i'); if (fill) fill.style.width = `${Math.max(8, kills / 10 * 100)}%`;
  const coordX = Math.floor((player.pos.x + ARENA) / (ARENA * 2) * 8), coordZ = Math.floor((player.pos.z + ARENA) / (ARENA * 2) * 8);
  $('grid-coordinate').textContent = `${String.fromCharCode(65 + THREE.MathUtils.clamp(coordX, 0, 7))}-${String(THREE.MathUtils.clamp(8 - coordZ, 1, 8)).padStart(2, '0')}`;
  const phaseLeft = Math.max(0, 9 - (now - lastPhase)); $('phase-ability').disabled = phaseLeft > 0;
  $('phase-ability').querySelector('.cooldown-overlay').style.top = `${phaseLeft / 9 * 100}%`;
  const shieldLeft = Math.max(0, 18 - (now - lastShield)); $('shield-ability').disabled = shieldLeft > 0;
  $('shield-ability').querySelector('.cooldown-overlay').style.top = `${shieldLeft / 18 * 100}%`;
  const toast = $('toast'); if (toastUntil < performance.now()) toast.classList.add('hidden');
  drawMinimap();
}
function drawMinimap() {
  const c = $('minimap'), ctx = c.getContext('2d'), w = c.width, h = c.height, scale = w / (ARENA * 2);
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#31483c'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#7b816d'; ctx.fillRect(w * .47, 0, w * .06, h); ctx.fillRect(0, h * .47, w, h * .06);
  ctx.strokeStyle = 'rgba(217,235,208,.16)'; ctx.lineWidth = 1;
  for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(i * w / 8, 0); ctx.lineTo(i * w / 8, h); ctx.moveTo(0, i * h / 8); ctx.lineTo(w, i * h / 8); ctx.stroke(); }
  for (const ob of obstacles) if (ob.r > 4) { const x = (ob.x + ARENA) * scale, y = (ob.z + ARENA) * scale; ctx.fillStyle = '#6e7667'; ctx.fillRect(x - ob.r * scale * .45, y - ob.r * scale * .45, ob.r * scale * .9, ob.r * scale * .9); }
  ctx.strokeStyle = 'rgba(199,250,103,.83)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(w / 2, h / 2, zoneRadius * scale, 0, Math.PI * 2); ctx.stroke();
  for (const b of bots) if (b.alive) { const x = (b.pos.x + ARENA) * scale, y = (b.pos.z + ARENA) * scale; ctx.fillStyle = '#ff7465'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
  for (const p of pickups) if (p.group.visible) { ctx.fillStyle = '#f2d579'; ctx.fillRect((p.x + ARENA) * scale - 1.5, (p.z + ARENA) * scale - 1.5, 3, 3); }
  const px = (player.pos.x + ARENA) * scale, py = (player.pos.z + ARENA) * scale;
  ctx.save(); ctx.translate(px, py); ctx.rotate(yaw); ctx.fillStyle = '#d7ff83'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 4); ctx.lineTo(0, 2); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill(); ctx.restore();
}
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), .045), now = performance.now() / 1000;
  if (running && !paused && !ended) {
    const elapsed = (performance.now() - matchStart) / 1000;
    updatePlayer(dt, now); updateBots(dt, elapsed, now); updateZone(elapsed, dt); updateHud(elapsed, now);
    for (const item of pickups) if (item.group.visible) item.beacon.rotation.y += dt * 1.8;
  } else {
    if (!running && !paused) { terrain.rotation.y = Math.sin(now * .08) * .025; camera.position.set(Math.sin(now * .035) * 38, 31, 48); camera.lookAt(0, 0, 0); }
    if (paused) { camera.position.lerp(new THREE.Vector3(player.pos.x - Math.sin(yaw) * 8.6, player.pos.y + 7.1, player.pos.z + Math.cos(yaw) * 8.6), .08); camera.lookAt(player.pos.x, player.pos.y + 1.3, player.pos.z); }
  }
  for (let i = effects.length - 1; i >= 0; i--) if (effects[i].expires < performance.now()) { scene.remove(effects[i].object); effects[i].object.geometry.dispose(); effects[i].object.material.dispose(); effects.splice(i, 1); }
  renderer.render(scene, camera);
}
function useKey(code) {
  if (code === 'KeyQ') activatePhase(); if (code === 'KeyE') activateMedkit(); if (code === 'KeyG') activateShield(); if (code === 'KeyR') reload(); if (code === 'KeyF') collectPickup(); if (code === 'Escape') togglePause();
}
window.addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!e.repeat) useKey(e.code); keys.add(e.code);
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('mousemove', e => {
  if (document.pointerLockElement === document.body) { yaw -= e.movementX * .0024; pitch = THREE.MathUtils.clamp(pitch - e.movementY * .0014, -.35, .55); }
});
window.addEventListener('mousedown', e => { if (e.button === 0 && running && !paused) { if (document.pointerLockElement !== document.body) document.body.requestPointerLock?.(); mouseDown = true; } });
window.addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; });
window.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('blur', () => { keys.clear(); mouseDown = false; input.mobileFire = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden && running) togglePause(true); });
$('start-button').addEventListener('click', startGame); $('replay-button').addEventListener('click', startGame);
$('pause-button').addEventListener('click', () => togglePause()); $('resume-button').addEventListener('click', () => togglePause(false));
$('phase-ability').addEventListener('click', activatePhase); $('med-ability').addEventListener('click', activateMedkit); $('shield-ability').addEventListener('click', activateShield);
$('mobile-phase').addEventListener('pointerdown', e => { e.preventDefault(); activatePhase(); });
$('mobile-reload').addEventListener('pointerdown', e => { e.preventDefault(); reload(); });
const mobileFire = $('mobile-fire'); mobileFire.addEventListener('pointerdown', e => { e.preventDefault(); input.mobileFire = true; mobileFire.setPointerCapture(e.pointerId); }); mobileFire.addEventListener('pointerup', () => input.mobileFire = false); mobileFire.addEventListener('pointercancel', () => input.mobileFire = false);
const stickZone = $('stick-zone'), stickKnob = $('stick-knob'); let stickPointer = null;
stickZone.addEventListener('pointerdown', e => { e.preventDefault(); stickPointer = e.pointerId; stickZone.setPointerCapture(e.pointerId); updateStick(e); });
stickZone.addEventListener('pointermove', e => { if (e.pointerId === stickPointer) updateStick(e); });
function updateStick(e) { const r = stickZone.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), dist = Math.min(37, Math.hypot(dx, dy)), a = Math.atan2(dy, dx); const x = Math.cos(a) * dist, y = Math.sin(a) * dist; stickKnob.style.transform = `translate(${x}px,${y}px)`; input.x = x / 37; input.y = y / 37; }
function resetStick(e) { if (e.pointerId !== stickPointer) return; stickPointer = null; input.x = 0; input.y = 0; stickKnob.style.transform = 'translate(0,0)'; }
stickZone.addEventListener('pointerup', resetStick); stickZone.addEventListener('pointercancel', resetStick);
window.addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65)); });
makeTerrain();
player.group.position.copy(player.pos);
camera.position.set(0, 31, 48); camera.lookAt(0, 0, 0);
$('ammo-current').textContent = ammo; $('ammo-reserve').textContent = reserve;
tick();

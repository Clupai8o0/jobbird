// The fairy-wren mascot: one bird that pecks, chirps, shuffles, hops (and, if allowed, flies and follows the cursor).
// Single source: the app imports this file, and docs/ui-directions/logos/build_bird_alive.py inlines it into the demo page.
// Edit here, then run that builder (it also regenerates bird-svg.js from final/fairywren.svg).
import { BIRD_SVG } from "./bird-svg.js";

// Geometry of the traced bird, in its viewBox units (see build_bird_alive.py).
const VB = { x: 40, y: 120, w: 420, h: 360 };
const FOOT = { x: 245, y: 463 };            // where the bird stands
const HIP = { x: 245, y: 395 };             // the upper body tilts here
// Legs are drawn in code, two segments each (thigh hidden in the belly, shin, toes), so they bend and never detach.
const LEGS = {
  l: { hip: [258, 376], foot: [217, 449] },
  r: { hip: [337, 364], foot: [303, 449] },
};
for (const leg of Object.values(LEGS)) {
  const d0 = Math.hypot(leg.foot[0] - leg.hip[0], leg.foot[1] - leg.hip[1]);
  leg.a = d0 * 0.34;
  leg.b = d0 * 0.70;
}
const TOES = [[[-29, 6], [-37, 13]], [[-19, 13]], [[14, 6]]];   // two front toes (one hooked), one hind toe
const SHOULDER = [248, 288];
const TAIL_SEAM_END = [372, 322];          // past where the cut between wedge and feathers meets the tail's lower edge (the patch is clipped to the tail)
const TAILBASE = [352, 252];               // the tail feathers swing at the notch where they leave the back (the wedge on the back stays put)
const BEAK = [121, 198];                    // beak hinge
const BEAK_TIP = [99, 199];
// While pecking, the legs come together under the belly (where they join the body, and the feet), so it stands over them.
const GATHER = { l: { hip: [266, 388], foot: 238 }, r: { hip: [290, 390], foot: 268 } };
const PECK_Y = FOOT.y - 21;                 // the beak hits the floor a little behind the feet (further from us)
const LEG_LEN = FOOT.y - HIP.y;
const ABORT = Symbol("abort");
const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = {
  io: (p) => (p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  out: (p) => 1 - (1 - p) ** 3,
  in: (p) => p * p * p,
  lin: (p) => p,
};
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (weights) => {
  let r = Math.random() * weights.reduce((t, [, w]) => t + w, 0);
  for (const [name, w] of weights) {
    r -= w;
    if (r <= 0) {
      return name;
    }
  }
  return weights[0][0];
};

export class Wren
{
  constructor(stage, opts)
  {
    this.stage = stage;
    this.o = Object.assign({ size: 190, fly: true, follow: true, calm: false, floor: 0.5, minX: 0, depth: true }, opts);
    this.k = this.o.size / VB.w;
    this.s = { x: 0, lift: 0, face: 1, tilt: 0, crouch: 0, tuck: 0, legL: 0, legR: 0, pL: 0, pR: 0, wing: 0, flap: 0, beak: 0, tail: 0, z: 1, gather: 0 };
    this.d = { tilt: 0, crouch: 0, tail: 0 };   // what is drawn: springs chase the targets in this.s
    this.v = { tilt: 0, crouch: 0, tail: 0 };
    this.vy = 0;
    this.prevLift = 0;
    this.blinkAt = performance.now() + rand(1500, 4000);
    this.jobs = [];
    this.queue = [];
    this.gen = 0;
    this.auto = !REDUCE;
    this.cursor = null;
    this.busy = false;
    this.followUntil = 0;
    this.coolUntil = 0;
    this.phase = 0;
    this.breath = REDUCE ? 0 : Math.random() * 6;

    this.shadow = document.createElement("div");
    this.shadow.className = "shadow";
    this.el = document.createElement("div");
    this.el.className = "bird";
    const tpl = document.createElement("template");
    tpl.innerHTML = BIRD_SVG;
    this.el.append(tpl.content);
    // Give this bird's clip path and gradients their own ids, so no bird depends on another's defs.
    const tag = `-${Wren.count = (Wren.count || 0) + 1}`;
    for (const node of this.el.querySelectorAll("[id]")) {
      const old = node.id;
      node.id = old + tag;
      for (const user of this.el.querySelectorAll(`[fill="url(#${old})"], [clip-path="url(#${old})"]`)) {
        for (const attr of ["fill", "clip-path"]) {
          if (user.getAttribute(attr) === `url(#${old})`) {
            user.setAttribute(attr, `url(#${old + tag})`);
          }
        }
      }
    }
    stage.append(this.shadow, this.el);
    const q = (sel) => this.el.querySelector(sel);
    this.parts = {
      upper: q(".upper"), tail: q(".tail"), joint: q(".tail-joint"), wing: q(".wing"), wingFar: q(".wing-far"),
      up: q(".beak-up"), lo: q(".beak-lo"), lid: q(".lid"),
      limb: { l: q(".limb-l"), r: q(".limb-r") }, toes: { l: q(".toes-l"), r: q(".toes-r") },
    };
    this.el.style.width = `${this.o.size}px`;
    this.el.style.height = `${VB.h * this.k}px`;
    this.el.style.transformOrigin = `${(FOOT.x - VB.x) * this.k}px ${(FOOT.y - VB.y) * this.k}px`;
    this.s.x = this.o.startX ?? (this.bounds()[0] + this.bounds()[1]) / 2;
    this.eye = { x: 175, y: 196, r: 12 };        // the eye, measured from a render of final/fairywren.svg

    this.el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      this.interrupt(() => this.chirp(2));
    });
    if (this.o.follow) {
      this.onMove = (e) => this.onPointer(e);
      this.onLeave = () => {
        this.cursor = null;
      };
      stage.addEventListener("pointermove", this.onMove);
      stage.addEventListener("pointerleave", this.onLeave);
    }
    this.onResize = () => {
      const [lo, hi] = this.bounds();
      this.s.x = clamp(this.s.x, lo, Math.max(lo, hi));
      this.s.lift = Math.min(this.s.lift, this.maxLift());
    };
    addEventListener("resize", this.onResize);
    this.dead = false;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
    this.run();
  }
  // Stop for good: no more frames or actions, listeners and elements removed (React unmounts call this).
  destroy()
  {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    removeEventListener("resize", this.onResize);
    if (this.onMove) {
      this.stage.removeEventListener("pointermove", this.onMove);
      this.stage.removeEventListener("pointerleave", this.onLeave);
    }
    this.el.remove();
    this.shadow.remove();
  }

  // ---- layout helpers -------------------------------------------------
  get W() { return this.stage.clientWidth; }
  get H() { return this.stage.clientHeight; }
  // The floor has depth: z < 1 stands further back (higher up and smaller), z > 1 closer.
  get ground() { return this.H - this.H * 0.24 * this.o.floor - (1 - this.s.z) * (this.o.depth ? this.H * 0.5 : 0); }
  get birdH() { return VB.h * this.k; }
  bounds()
  {
    const m = this.o.size * 0.5 * this.s.z;
    return [Math.max(m, this.o.minX + m * 0.6), this.W - m];
  }
  maxLift() { return Math.max(0, this.ground - this.birdH * this.s.z * 0.95 - 8); }
  // A point on the upper body (viewBox units) -> stage pixels, following tilt, crouch and facing.
  upperPoint(ux, uy)
  {
    const s = this.s, [rx, ry] = this.upperLocal(ux, uy), kz = this.k * s.z;
    return [s.x + s.face * (rx - FOOT.x) * kz, this.ground - s.lift + (ry - FOOT.y) * kz];
  }
  // A point on the upper body -> the bird's own viewBox units, after squash, tilt and crouch (as drawn).
  upperLocal(ux, uy)
  {
    const t = this.tf || { sx: 1, sy: 1, tilt: 0, drop: 0 }, a = t.tilt * Math.PI / 180;
    const dx = (ux - HIP.x) * t.sx, dy = (uy - HIP.y) * t.sy;
    return [HIP.x + dx * Math.cos(a) - dy * Math.sin(a), HIP.y + dx * Math.sin(a) + dy * Math.cos(a) + t.drop];
  }

  // ---- animation core ---------------------------------------------------
  anim(ms, fn, e = ease.io)
  {
    const gen = this.gen;
    return new Promise((res, rej) => this.jobs.push({ t: 0, ms, fn, e, gen, res, rej }));
  }
  tween(to, ms, e = ease.io)
  {
    const from = {};
    for (const key in to) {
      from[key] = this.s[key];
    }
    return this.anim(ms, (p) => {
      for (const key in to) {
        this.s[key] = from[key] + (to[key] - from[key]) * p;
      }
    }, e);
  }
  wait(ms) { return this.anim(ms, () => {}); }
  interrupt(job)
  {
    if (job) {
      this.queue.push(job);
    }
    this.gen++;
  }

  frame(now)
  {
    const dt = Math.min(50, now - this.last);
    this.last = now;
    for (const job of this.jobs.slice()) {
      if (job.gen !== this.gen) {
        this.jobs.splice(this.jobs.indexOf(job), 1);
        job.rej(ABORT);
        continue;
      }
      job.t += dt;
      const p = Math.min(1, job.t / job.ms);
      job.fn(job.e(p));
      if (p >= 1) {
        this.jobs.splice(this.jobs.indexOf(job), 1);
        job.res();
      }
    }
    const sec = Math.max(dt, 1) / 1000;
    this.vy += ((this.s.lift - this.prevLift) / sec - this.vy) * 0.5;
    this.prevLift = this.s.lift;
    // Springs: tilt and crouch follow closely (smooths every seam between actions);
    // the tail lags and overshoots, so it swings after hops and landings (follow-through).
    const tailGoal = this.s.tail + clamp(this.vy * 0.03, -14, 16);
    for (let left = sec; left > 0; left -= 0.004) {
      const h = Math.min(0.004, left);
      this.spring("tilt", this.s.tilt, 0.09, 1, h);
      this.spring("crouch", this.s.crouch, 0.08, 1, h);
      this.spring("tail", tailGoal, 0.34, 0.38, h);
    }
    const bt = now - this.blinkAt;
    this.blink = !REDUCE && bt > 0 && bt < 150 ? Math.sin(Math.PI * bt / 150) : 0;
    if (bt >= 150) {
      this.blinkAt = now + (Math.random() < 0.2 ? 220 : rand(2200, 6000));   // sometimes a double blink
    }
    this.phase += dt / 1000 * Math.PI * 2 * 5.5;
    if (!REDUCE) {
      this.breath += dt / 1000 * Math.PI * 2 / 2.6;
    }
    this.render();
    if (!this.dead) {
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }
  }

  spring(key, goal, response, damping, h)
  {
    const w = 2 * Math.PI / response;
    this.v[key] += (w * w * (goal - this.d[key]) - 2 * damping * w * this.v[key]) * h;
    this.d[key] += this.v[key] * h;
  }

  render()
  {
    const s = this.s, d = this.d, k = this.k, P = this.parts;
    const left = s.x - (FOOT.x - VB.x) * k;
    const top = this.ground - s.lift - (FOOT.y - VB.y) * k;
    // Turning is a real rotation about the vertical axis, with perspective, instead of a flat flip.
    const turn = Math.acos(clamp(s.face, -1, 1)) * 180 / Math.PI;
    this.el.style.transform = `translate(${left}px, ${top}px) scale(${s.z}) perspective(${this.o.size * 4}px) rotateY(${turn}deg)`;

    const still = REDUCE && !this.busy;
    const breathe = s.flap > 0.05 || still ? 1 : 1 + 0.014 * Math.sin(this.breath);
    const stretch = clamp(Math.abs(this.vy) / (this.o.size * 9), 0, 0.07);   // squash and stretch with speed
    const sway = still ? 0 : 1.1 * Math.sin(this.breath * 0.45);
    this.tf = { sx: 1 / Math.sqrt(1 + stretch), sy: breathe * (1 + stretch), tilt: d.tilt + sway, drop: LEG_LEN * 0.36 * d.crouch };
    const t = this.tf;
    P.upper.setAttribute("transform",
      `translate(0 ${t.drop}) rotate(${t.tilt} ${HIP.x} ${HIP.y}) `
      + `translate(${HIP.x} ${HIP.y}) scale(${t.sx} ${t.sy}) translate(${-HIP.x} ${-HIP.y})`);
    P.tail.setAttribute("transform", `rotate(${d.tail} ${TAILBASE[0]} ${TAILBASE[1]})`);
    // Raising the tail opens a small gap under the joint, between the wedge and the feathers: fill it.
    if (d.tail < 0) {
      // A strip along the cut, 3 units into the wedge and 3 into the swung feathers, so no hairline shows either side.
      const a = d.tail * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), [px, py] = TAILBASE, [bx, by] = TAIL_SEAM_END;
      const rot = (x, y) => `${(px + (x - px) * c - (y - py) * sn).toFixed(1)},${(py + (x - px) * sn + (y - py) * c).toFixed(1)}`;
      P.joint.setAttribute("points", `${px - 3},${py} ${bx - 3},${by} ${rot(bx + 3, by)} ${rot(px + 3, py)}`);
    } else {
      P.joint.setAttribute("points", "0,0 0,0 0,0");
    }
    const flap = s.flap * (50 + 40 * Math.sin(this.phase));
    const flapFar = s.flap * (50 + 40 * Math.sin(this.phase - 0.7));
    P.wing.setAttribute("transform", `rotate(${s.wing - flap} ${SHOULDER[0]} ${SHOULDER[1]})`);
    P.wingFar.setAttribute("transform", `translate(-10 -8) rotate(${s.wing - flapFar * 1.1} ${SHOULDER[0]} ${SHOULDER[1]})`);
    P.wingFar.style.opacity = String(Math.min(1, s.flap * 2));
    P.up.setAttribute("transform", `rotate(${24 * s.beak} ${BEAK[0]} ${BEAK[1]})`);
    P.lo.setAttribute("transform", `rotate(${-17 * s.beak} ${BEAK[0]} ${BEAK[1]})`);
    const lid = this.blink || 0;
    P.lid.style.display = lid > 0.02 ? "" : "none";
    P.lid.setAttribute("cx", this.eye.x);
    P.lid.setAttribute("cy", this.eye.y);
    P.lid.setAttribute("rx", this.eye.r + 1.5);
    P.lid.setAttribute("ry", (this.eye.r + 1.5) * lid);

    // Legs: hip rides on the body, foot stays planted (or folds up in flight), the joint between them is solved (2-bone IK).
    for (const side of ["l", "r"]) {
      const L = LEGS[side], u = (side === "l" ? s.legL : s.legR) / 24;
      const G = GATHER[side], g = s.gather;
      const [hx, hy] = this.upperLocal(L.hip[0] + (G.hip[0] - L.hip[0]) * g, L.hip[1] + (G.hip[1] - L.hip[1]) * g);
      let fx = L.foot[0] + (G.foot - L.foot[0]) * g - 22 * u + (side === "l" ? s.pL : s.pR), fy = L.foot[1] - 12 * Math.max(0, u);
      fx += (hx + 16 - fx) * s.tuck;
      fy += (hy + 38 - fy) * s.tuck;
      let dx = fx - hx, dy = fy - hy, dist = Math.hypot(dx, dy) || 1;
      if (dist > L.a + L.b) {                    // out of reach: the heel lifts instead of the leg stretching
        fx = hx + dx / dist * (L.a + L.b);
        fy = hy + dy / dist * (L.a + L.b);
        dx = fx - hx;
        dy = fy - hy;
        dist = L.a + L.b;
      }
      let kx, ky;
      if (dist >= L.a + L.b - 0.01) {
        kx = hx + dx * L.a / (L.a + L.b);
        ky = hy + dy * L.a / (L.a + L.b);
      } else {
        const along = (L.a * L.a - L.b * L.b + dist * dist) / (2 * dist);
        const off = Math.sqrt(Math.max(0, L.a * L.a - along * along));
        let px = -dy / dist, py = dx / dist;
        if (px < 0) {
          px = -px;
          py = -py;
        }
        kx = hx + dx / dist * along + px * off;
        ky = hy + dy / dist * along + py * off;
      }
      P.limb[side].setAttribute("d", `M${hx.toFixed(1)} ${hy.toFixed(1)}L${kx.toFixed(1)} ${ky.toFixed(1)}L${fx.toFixed(1)} ${fy.toFixed(1)}`);
      const c = (-42 * s.tuck - 16 * Math.max(0, u)) * Math.PI / 180, cos = Math.cos(c), sin = Math.sin(c);
      const pt = ([x, y]) => `${(fx + x * cos - y * sin).toFixed(1)} ${(fy + x * sin + y * cos).toFixed(1)}`;
      P.toes[side].setAttribute("d", TOES.map((toe) => `M${fx.toFixed(1)} ${fy.toFixed(1)}` + toe.map((q) => `L${pt(q)}`).join("")).join(""));
    }

    const w = this.o.size * 0.62 * s.z, h = this.o.size * 0.085 * s.z;
    const sc = 1 - Math.min(0.7, s.lift / Math.max(1, this.H * 0.8));
    this.shadow.style.width = `${w}px`;
    this.shadow.style.height = `${h}px`;
    this.shadow.style.transform = `translate(${s.x - w / 2}px, ${this.ground - h / 2}px) scale(${sc})`;
    this.shadow.style.opacity = `${0.35 + 0.65 * sc}`;
  }

  // ---- little effects ----------------------------------------------------
  notes()
  {
    const [x, y] = this.upperPoint(84, 188);
    const n = document.createElement("div");
    n.className = "wren-note";
    n.innerHTML = '<svg viewBox="0 0 26 26"><path d="M9 7 q-4 6 0 12"/><path d="M4 4 q-6 9 0 18"/></svg>';
    n.style.left = `${x - this.s.face * 8}px`;
    n.style.top = `${y - 6}px`;
    n.style.setProperty("--dx", `${-this.s.face * 14}px`);
    if (this.s.face < 0) {
      n.firstChild.style.transform = "scaleX(-1)";
    }
    this.stage.append(n);
    setTimeout(() => n.remove(), 800);
  }
  crumbs()
  {
    const [x] = this.upperPoint(BEAK_TIP[0], BEAK_TIP[1]);
    for (let i = 0; i < 3; i++) {
      const c = document.createElement("div");
      c.className = "crumb";
      c.style.left = `${x + rand(-6, 6)}px`;
      c.style.top = `${this.upperPoint(BEAK_TIP[0], BEAK_TIP[1])[1] - rand(0, 3)}px`;
      c.style.setProperty("--dx", `${rand(-12, 12)}px`);
      this.stage.append(c);
      setTimeout(() => c.remove(), 500);
    }
  }

  // ---- behaviours ----------------------------------------------------------
  async faceTo(dir, ms = 170)
  {
    const f = dir > 0 ? -1 : 1;            // the art faces left; -1 flips it to face right
    if (this.s.face !== f) {
      await this.tween({ face: f }, ms);
    }
  }
  async settle()
  {
    if (this.s.lift > 0.5) {
      await this.landAt(this.s.x);
    }
    const s = this.s, rest = { tilt: 0, crouch: 0, beak: 0, tail: 0, legL: 0, legR: 0, pL: 0, pR: 0, tuck: 0, flap: 0, gather: 0 };
    if (Object.keys(rest).some((key) => Math.abs(s[key]) > 0.01)) {
      await this.tween(rest, 180);
    }
    if (Math.abs(s.face) !== 1) {
      await this.tween({ face: s.face < 0 ? -1 : 1 }, 100);
    }
  }
  async idle(ms)
  {
    const r = Math.random();
    if (r < 0.35) {
      await this.tween({ tail: -14 }, 110, ease.out);
      await this.tween({ tail: 0 }, 260);
    } else if (r < 0.5) {
      await this.tween({ tilt: 7 }, 300);
      await this.wait(rand(200, 500));
      await this.tween({ tilt: 0 }, 300);
    }
    await this.wait(ms);
  }
  async peck(n = 1 + Math.floor(Math.random() * 3))
  {
    const crouch = 0.1, down = this.peckTilt(crouch, PECK_Y), up = down + 18;
    await this.gatherLegs(1);                    // legs come in under the belly, so it leans over them
    await this.tween({ crouch, tilt: up * 0.6 }, 200);
    for (let i = 0; i < n; i++) {
      await this.tween({ tilt: down, tail: -16 }, 110, ease.in);   // beak tip reaches the floor
      this.crumbs();
      await this.tween({ tilt: up, tail: -6 }, 140, ease.out);
      await this.wait(rand(40, 140));
    }
    await this.tween({ tilt: 0, crouch: 0, tail: 0 }, 240);
    await this.gatherLegs(0);
  }
  // A quick step with each foot (lifted while it moves) to bring the legs together (1) or back apart (0).
  async gatherLegs(to)
  {
    const g0 = this.s.gather;
    for (const leg of ["legR", "legL"]) {
      await this.tween({ [leg]: 12, gather: g0 + (to - g0) * (leg === "legR" ? 0.3 : 0.75) }, 80, ease.out);
      await this.tween({ [leg]: 0, gather: g0 + (to - g0) * (leg === "legR" ? 0.5 : 1) }, 80);
    }
  }
  async chirp(n = 2 + Math.floor(Math.random() * 2))
  {
    await this.tween({ tilt: 9, crouch: -0.1 }, 160);
    for (let i = 0; i < n; i++) {
      this.notes();
      await this.tween({ beak: 1, tail: -12 }, 80, ease.out);
      await this.tween({ beak: 0, tail: -4 }, 110);
      await this.wait(rand(60, 160));
    }
    await this.tween({ tilt: 0, crouch: 0, tail: 0 }, 220);
  }
  async shuffle(steps = 4 + Math.floor(Math.random() * 4))
  {
    const [lo, hi] = this.bounds();
    let dir = this.s.face > 0 ? -1 : 1;
    for (let i = 0; i < steps; i++) {
      const leg = i % 2 ? "legR" : "legL";
      const nx = this.s.x + dir * this.o.size * 0.045;
      if (nx < lo || nx > hi) {
        dir = -dir;
        await this.faceTo(dir);
      }
      // The stepping foot swings forward; the standing foot stays put on the floor while the body passes over it.
      const plant = i % 2 ? "pL" : "pR", swing = i % 2 ? "pR" : "pL", half = 9.45 / this.s.z;
      await this.tween({ [leg]: 24, [swing]: 0, [plant]: this.s[plant] + half, x: this.s.x + dir * this.o.size * 0.045 * 0.5, crouch: -0.06 }, 110, ease.out);
      await this.tween({ [leg]: 0, [plant]: this.s[plant] + half, x: this.s.x + dir * this.o.size * 0.045 * 0.5, crouch: 0 }, 120);
    }
  }
  async hop(dx, dz = 0)
  {
    await this.faceTo(dx);
    const x0 = this.s.x, z0 = this.s.z, h = this.o.size * 0.16 * clamp(Math.abs(dx) / (this.o.size * 0.35), 0.5, 1.2);
    await this.tween({ crouch: 0.5 }, 80, ease.out);
    await this.anim(270, (p) => {
      this.s.x = x0 + dx * p;
      this.s.z = z0 + dz * p;
      this.s.lift = h * 4 * p * (1 - p);
      this.s.crouch = Math.max(0, 0.5 - p * 3) - 0.08 * Math.sin(Math.PI * p);
      this.s.tuck = 0.35 * Math.sin(Math.PI * p);
      this.s.tail = -10 * Math.sin(Math.PI * p);
    }, ease.lin);
    this.s.lift = 0;
    await this.tween({ crouch: 0.32, tuck: 0, tail: 4 }, 60, ease.out);
    await this.tween({ crouch: 0, tail: 0 }, 120);
  }
  async hopTo(tx, tz = this.s.z)
  {
    const step = this.o.size * (this.o.calm ? 0.25 : 0.36);
    while (Math.abs(tx - this.s.x) > 4) {
      const dx = clamp(tx - this.s.x, -step, step);
      const left = Math.ceil(Math.abs(tx - this.s.x) / step - 0.01);
      await this.hop(dx, (tz - this.s.z) / Math.max(1, left));
      await this.wait(rand(30, 120));
    }
  }
  // The tilt (degrees, head down is negative) that puts the beak tip at floor height y for a given crouch.
  peckTilt(crouch, y)
  {
    const r = Math.hypot(BEAK_TIP[0] - HIP.x, BEAK_TIP[1] - HIP.y);
    const a0 = Math.atan2(BEAK_TIP[1] - HIP.y, BEAK_TIP[0] - HIP.x);
    const sin = clamp((y - HIP.y - LEG_LEN * 0.36 * crouch) / r, -1, 1);
    let a = (Math.PI - Math.asin(sin)) - a0;      // rotate the head forward and down, past horizontal
    a = ((a + Math.PI) % (2 * Math.PI)) - Math.PI;
    if (a > 0) {
      a -= 2 * Math.PI;
    }
    return a * 180 / Math.PI;
  }
  async takeOff()
  {
    await this.tween({ crouch: 0.6 }, 110, ease.out);
    const l0 = this.s.lift;
    await this.anim(340, (p) => {
      this.s.lift = l0 + this.o.size * 0.18 * p;
      this.s.crouch = 0.6 * (1 - p);
      this.s.tuck = p;
      this.s.flap = p;
      this.s.tilt = -10 * p;
    }, ease.out);
  }
  async flySeg(tx, tl, ms, tz = this.s.z)
  {
    const x0 = this.s.x, l0 = this.s.lift, z0 = this.s.z;
    const bump = Math.min(this.o.size * 0.5, Math.abs(tx - x0) * 0.25);
    this.faceTo(tx - x0, 150).catch(() => {});
    await this.anim(ms, (p) => {
      this.s.x = x0 + (tx - x0) * p;
      this.s.z = z0 + (tz - z0) * p;
      this.s.lift = clamp(l0 + (tl - l0) * p + bump * 4 * p * (1 - p), 0, this.maxLift());
    }, ease.io);
  }
  async landAt(tx)
  {
    if (this.s.flap < 0.9) {
      await this.tween({ flap: 1, tuck: 1, tilt: -10 }, 120);
    }
    const x0 = this.s.x, l0 = this.s.lift;
    this.faceTo(tx - x0, 150).catch(() => {});
    const ms = 560 + Math.hypot(tx - x0, l0) * 2.2;
    await this.anim(ms, (p) => {
      this.s.x = x0 + (tx - x0) * p;
      this.s.lift = l0 * (1 - p) * (1 - p);
      this.s.tuck = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
      this.s.tilt = -10 + 16 * p;           // flares, head up, as it lands
    }, ease.out);
    this.s.lift = 0;
    await this.tween({ flap: 0, crouch: 0.4, tilt: 4 }, 110, ease.out);
    await this.tween({ crouch: 0, tilt: 0 }, 180);
  }
  depthGoal() { return this.o.depth ? rand(0.8, 1.06) : 1; }
  async flyAround()
  {
    const [lo, hi] = this.bounds();
    await this.takeOff();
    const legs = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < legs; i++) {
      const tx = rand(lo, hi), tl = rand(this.maxLift() * 0.35, this.maxLift());
      await this.flySeg(tx, tl, 900 + Math.hypot(tx - this.s.x, tl - this.s.lift) * 3.2, this.depthGoal());
      await this.wait(rand(80, 260));   // a short hover before the next turn
    }
    await this.landAt(rand(lo, hi));
  }

  // ---- following the cursor ------------------------------------------------
  onPointer(e)
  {
    const r = this.stage.getBoundingClientRect();
    this.cursor = { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
    const now = performance.now();
    if (now > this.followUntil && now > this.coolUntil && this.auto && !this.busy && !this.queue.length) {
      this.startFollow(4500);
    }
  }
  startFollow(ms)
  {
    this.followUntil = performance.now() + ms;
    this.interrupt();
  }
  async follow()
  {
    try {
      await this.followLoop();
    } finally {
      this.coolUntil = performance.now() + 7000;   // also after an interrupted follow
    }
  }
  async followLoop()
  {
    if (this.s.lift > 0.5) {                       // start from a clean pose; stay airborne if flying
      await this.tween({ tilt: -10, crouch: 0, beak: 0, tail: 0, legL: 0, legR: 0, pL: 0, pR: 0, tuck: 1, flap: 1, gather: 0 }, 150);
    } else {
      await this.settle();
    }
    while (performance.now() < this.followUntil) {
      const c = this.cursor;
      if (!c || performance.now() - c.t > 2500) {
        await this.idle(150);
        continue;
      }
      const [lo, hi] = this.bounds();
      const side = c.x > this.s.x ? -1 : 1;       // stop short of the cursor, on the side the bird is on
      const tx = clamp(c.x + side * this.o.size * 0.42, lo, hi);
      const high = this.ground - c.y > this.birdH * 1.35;
      if (high && this.o.fly) {
        if (this.s.lift < 1) {
          await this.faceTo(c.x - this.s.x);
          await this.takeOff();
        }
        const tl = clamp(this.ground - c.y - this.birdH * 0.45, this.o.size * 0.2, this.maxLift());
        await this.faceTo(c.x - this.s.x, 120);
        await this.flySeg(tx, tl, 700);
      } else if (this.s.lift > 1) {
        await this.landAt(tx);
      } else if (Math.abs(tx - this.s.x) > this.o.size * 0.15) {
        await this.hop(clamp(tx - this.s.x, -this.o.size * 0.4, this.o.size * 0.4));
      } else {
        await this.faceTo(c.x - this.s.x);
        if (Math.random() < 0.3) {
          await this.chirp(1);
        } else {
          await this.idle(200);
        }
      }
    }
    if (this.s.lift > 0.5) {
      await this.landAt(this.s.x);
    }
  }

  // ---- the life loop: one driver, so actions never overlap ------------------
  async run()
  {
    while (!this.dead) {
      try {
        if (this.queue.length) {
          const job = this.queue.shift();
          this.busy = true;
          try {
            await this.settle();
            await job();
          } finally {
            this.busy = false;
          }
        } else if (performance.now() < this.followUntil) {
          await this.follow();
        } else if (!this.auto) {
          await this.settle();
          await this.wait(300);
        } else {
          await this.settle();
          await this.act();
        }
      } catch (err) {
        if (err !== ABORT) {
          console.error(err);
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }
  }
  async act()
  {
    const calm = this.o.calm;
    const what = pick([
      ["idle", calm ? 7 : 3], ["peck", 2], ["chirp", calm ? 0.6 : 1.2], ["shuffle", 1.2],
      ["hop", calm ? 1 : 2], ["fly", this.o.fly ? 0.9 : 0], ["turn", 0.7],
    ]);
    const [lo, hi] = this.bounds();
    if (what === "idle") {
      await this.idle(calm ? rand(2500, 6000) : rand(700, 2000));
    } else if (what === "peck") {
      await this.peck();
    } else if (what === "chirp") {
      await this.chirp();
    } else if (what === "shuffle") {
      await this.shuffle();
    } else if (what === "hop") {
      let tx = rand(lo, hi);
      if (Math.abs(tx - this.s.x) < this.o.size * 0.4) {
        tx = clamp(this.s.x + (tx < this.s.x ? -1 : 1) * this.o.size * 0.8, lo, hi);
      }
      await this.hopTo(tx, this.depthGoal());
    } else if (what === "fly") {
      await this.flyAround();
    } else {
      await this.faceTo(this.s.face > 0 ? 1 : -1);
      await this.wait(rand(300, 900));
    }
    await this.wait(calm ? rand(400, 1200) : rand(100, 400));
  }
}

import { locations } from './locations';
import { icons, type CityIcon } from './collection';
import { areaFor, drawFootprint, drawProp, drawLandmark, measuredHeight, metrics, monas, type Area } from './atlas';
import { CARD_TEMPLATES, GROUPS } from '../game/data';
import type { CardTemplate, Lot } from '../game/types';

export type Point = [number, number, number];
export type Face = { vertices: Point[]; color: number; light: number; lot: number; start: number; moving: number };
export interface Plot extends Lot { x: number; z: number; height: number; card: CardTemplate }
export type District = { faces: Face[]; plots: Plot[]; side: number; highest: number; center?: Point; pedestal?: boolean };

const TAU = Math.PI * 2;
const white = 0xfff3d7;
const cream = 0xf3e0b8;
const slate = 0x38495e;
const navy = 0x1d3a57;
const lagoon = 0x2abbb3;
const ocean = 0x268ea1;
const ochre = 0xe39d3b;
const gold = 0xffdd64;
const tile = 0xcf5540;
const crimson = 0xd93832;
const emerald = 0x28936a;
const ice = 0xa8eeee;
const warm = 0xffd578;
const cyanGlow = 0x5ff0ff;
const wood = 0x8f5534;
const steel = 0x95a8b8;
const concrete = 0xcfcbb9;

// Grow outwards from a public square. A deed never moves to another street.
function streets(rings: number) {
  const result: [number, number][] = [];
  for (let ring = 1; ring <= rings; ring++) {
    for (let i = -ring; i < ring; i++) result.push([i, -ring]);
    for (let i = -ring; i < ring; i++) result.push([ring, i]);
    for (let i = ring; i > -ring; i--) result.push([i, ring]);
    for (let i = ring; i > -ring; i--) result.push([-ring, i]);
  }
  return result;
}

// Four tiers from repeat builds or points. Market targets grow about 140 times in
// a run, so the steps are wide enough to keep buildings growing until the end.
function prosperityTier(level: number, points: number): number {
  const byPoints = points >= 40000 ? 3 : points >= 9000 ? 2 : points >= 1500 ? 1 : 0;
  return Math.max(byPoints, Math.max(0, Math.min(3, level - 1)));
}

class Model {
  faces: Face[] = [];
  x = 0;
  z = 0;
  lot = 0;
  start = -1;
  moving = 0;
  top = 0;
  distant = false;
  closeup = false;

  polygon(vertices: Point[], color: number, shade = 1, light = 0) {
    const channel = (n: number) => Math.min(255, Math.round(((color >> n) & 255) * shade));
    const tint = (channel(16) << 16) + (channel(8) << 8) + channel(0);
    this.faces.push({
      vertices: vertices.map(([x, y, z]) => {
        this.top = Math.max(y, this.top);
        return [x + this.x, y, z + this.z];
      }),
      color: tint,
      light,
      lot: this.lot,
      start: this.start,
      moving: this.moving,
    });
  }

  plane(x: number, y: number, z: number, w: number, d: number, color: number, light = 0) {
    w /= 2; d /= 2;
    this.polygon([[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d]], color, 1, light);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, light = 0) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h;
    this.polygon([[a, y, e], [b, y, e], [b, t, e], [a, t, e]], color, .94, light);
    this.polygon([[a, y, c], [a, t, c], [b, t, c], [b, y, c]], color, .71, light);
    this.polygon([[b, y, c], [b, t, c], [b, t, e], [b, y, e]], color, .69, light);
    this.polygon([[a, y, c], [a, y, e], [a, t, e], [a, t, c]], color, .83, light);
    this.polygon([[a, t, c], [b, t, c], [b, t, e], [a, t, e]], color, 1.13, light);
  }

  round(x: number, y: number, z: number, r: number, h: number, t: number, color: number, n = 8, light = 0) {
    const ring = (radius: number, base: number): Point[] => Array.from({ length: n }, (_, i) =>
      [x + radius * Math.cos(i * TAU / n), base, z + radius * Math.sin(i * TAU / n)]);
    const a = ring(r, y), b = ring(t, y + h);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.polygon([a[i], a[j], b[j], b[i]], color, .82 + .21 * Math.sin((i + .5) * TAU / n - .7), light);
    }
    if (t > 0) this.polygon(b, color, 1.12, light);
  }

  roof(x: number, y: number, z: number, w: number, d: number, h: number, color: number) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2;
    const p: Point = [a + w * .19, y + h, z], q: Point = [b - w * .19, y + h, z];
    this.polygon([[a, y, c], [b, y, c], q, p], color, .76);
    this.polygon([[a, y, e], [b, y, e], q, p], color, 1.11);
    this.polygon([[a, y, c], [a, y, e], p], color, .98);
    this.polygon([[b, y, c], [b, y, e], q], color, .68);
  }

  gable(x: number, y: number, z: number, w: number, d: number, h: number, color: number, alongZ = false, gableWall = color) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h;
    if (!alongZ) {
      this.polygon([[a, y, c], [b, y, c], [b, t, z], [a, t, z]], color, .76);
      this.polygon([[a, y, e], [b, y, e], [b, t, z], [a, t, z]], color, 1.10);
      this.polygon([[a, y, c], [a, y, e], [a, t, z]], gableWall, .92);
      this.polygon([[b, y, c], [b, y, e], [b, t, z]], gableWall, .70);
    } else {
      this.polygon([[a, y, c], [a, y, e], [x, t, e], [x, t, c]], color, .95);
      this.polygon([[b, y, c], [b, y, e], [x, t, e], [x, t, c]], color, .72);
      this.polygon([[a, y, c], [b, y, c], [x, t, c]], gableWall, .74);
      this.polygon([[a, y, e], [b, y, e], [x, t, e]], gableWall, 1.02);
    }
  }

  dome(x: number, y: number, z: number, r: number, h: number, color: number, n = 8, light = 0) {
    this.round(x, y, z, r, h * .55, r * .74, color, n, light);
    this.round(x, y + h * .55, z, r * .74, h * .45, r * .12, color, n, light);
  }

  // Slender 9-face coconut palm for coastal & tropical assets.
  palm(x: number, y: number, z: number, h = .42) {
    this.round(x, y, z, .026, h, .014, 0x8f5d38, 4);
    const ty = y + h;
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 + .3;
      const dx = Math.cos(a), dz = Math.sin(a);
      const px = -dz * .055, pz = dx * .055;
      this.polygon([
        [x, ty, z],
        [x + dx * .12 + px, ty + .035, z + dz * .12 + pz],
        [x + dx * .24, ty - .055, z + dz * .24],
        [x + dx * .12 - px, ty + .035, z + dz * .12 - pz],
      ], i % 2 ? 0x3b9e5f : 0x52b55b, .92 + .08 * (i % 2));
    }
  }

  // Compact pedestrian figure (10 faces).
  person(x: number, y: number, z: number, shirt: number) {
    this.box(x, y, z, .042, .085, .036, shirt);
    this.box(x, y + .085, z, .034, .036, .034, 0xf2c69c);
  }

  // Indonesian kaki-lima street food cart (gerobak) with warm glowing food box.
  gerobak(x: number, y: number, z: number, canopy: number, rotate = false) {
    const w = rotate ? .13 : .22, d = rotate ? .22 : .13;
    this.box(x, y + .02, z, w, .085, d, 0x26798f);
    this.box(x, y + .105, z, w * .92, .07, d * .88, warm, .88);
    this.box(x, y + .18, z, w * 1.12, .028, d * 1.12, canopy);
  }

  // Crisp low-poly road vehicle (13-18 faces) with headlights & taillights.
  vehicle(x: number, y: number, z: number, body: number, alongX = true, bus = false, dir = 1) {
    const len = bus ? .46 : .25, wid = bus ? .14 : .11, bh = bus ? .13 : .065;
    const w = alongX ? len : wid, d = alongX ? wid : len;
    this.box(x, y + .015, z, w, bh, d, body);
    if (bus) {
      this.box(x, y + .085, z, w * .92, .048, d + (alongX ? .008 : -.04), 0x286784, .55);
      this.box(x, y + .145, z, w * .85, .018, d * .85, white);
    } else {
      this.box(x, y + .08, z, w * (alongX ? .62 : .88), .046, d * (alongX ? .88 : .62), ice, .48);
    }
    // Front warm headlights and rear red taillights.
    const hx = alongX ? x + dir * (len / 2 + .004) : x;
    const hz = alongX ? z : z + dir * (len / 2 + .004);
    const tx = alongX ? x - dir * (len / 2 + .004) : x;
    const tz = alongX ? z : z - dir * (len / 2 + .004);
    this.plane(hx, y + .045, hz, alongX ? .012 : wid * .7, alongX ? wid * .7 : .012, 0xfff1a6, .95);
    this.plane(tx, y + .045, tz, alongX ? .012 : wid * .6, alongX ? wid * .6 : .012, 0xff4942, .88);
  }

  // Pointed wooden Indonesian jukung canoe for floating market & coastal scenes.
  jukung(x: number, y: number, z: number, len: number, wid: number, produce: number, canopyColor = 0, alongZ = true) {
    const hw = alongZ ? wid / 2 : len / 2, hd = alongZ ? len / 2 : wid / 2;
    const p1: Point = alongZ ? [x, y + .052, z - hd] : [x - hw, y + .052, z];
    const p2: Point = alongZ ? [x, y + .052, z + hd] : [x + hw, y + .052, z];
    const s1: Point = alongZ ? [x - hw, y + .035, z] : [x, y + .035, z - hd];
    const s2: Point = alongZ ? [x + hw, y + .035, z] : [x, y + .035, z + hd];
    const b1: Point = alongZ ? [x - hw * .65, y, z] : [x, y, z - hd * .65];
    const b2: Point = alongZ ? [x + hw * .65, y, z] : [x, y, z + hd * .65];
    this.polygon([p1, s1, b1], wood, .9);
    this.polygon([p1, b2, s2], wood, .75);
    this.polygon([p2, s2, b2], wood, .78);
    this.polygon([p2, b1, s1], wood, .95);
    this.polygon([p1, s2, p2, s1], 0x5c3720, .82);
    // Colorful produce pile + conical caping hat or woven canopy.
    this.box(x, y + .042, z, alongZ ? wid * .68 : len * .45, .052, alongZ ? len * .45 : wid * .68, produce);
    if (canopyColor) {
      this.gable(x, y + .095, z, alongZ ? wid * .9 : len * .38, alongZ ? len * .38 : wid * .9, .065, canopyColor, alongZ);
    } else {
      this.round(x, y + .095, z + (alongZ ? len * .16 : 0), .055, .042, .008, 0xe8c474, 5);
    }
  }

  // Striped market/shop awning.
  awning(x: number, y: number, z: number, w: number, d: number, c1: number, c2: number, stripes = 5) {
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      const sx = x - w / 2 + (i + .5) * sw;
      this.box(sx, y, z, sw * .98, .045, d, i % 2 === 0 ? c1 : c2);
    }
  }

  // Glowing corner bollard / garden lamp.
  lantern(x: number, y: number, z: number, h = .18, glow = warm) {
    this.box(x, y, z, .026, h, .026, slate);
    this.box(x, y + h, z, .052, .052, .052, glow, .95);
  }

  tree(x: number, z: number, size: number, kind: number) {
    const leaf = [0x41966c, 0x3ea681, 0x9abb54, 0x65b757, 0xe2934d][kind % 5];
    if (this.distant) {
      this.round(x, .057, z, .048 * size, .141 * size, .04 * size, 0x925e3d, 3);
      this.round(x, .04 + .156 * size, z, .198 * size, .349 * size, .014 * size, leaf, 4);
      return;
    }
    this.plane(x + .022, .058, z, .29 * size, .29 * size, 0x51855d);
    this.box(x, .051, z, .055, .24 * size, .055, 0x925e3d);
    this.round(x, .17 * size + .04, z, .105 * size, .14 * size, .185 * size, leaf, 6);
    this.round(x, .31 * size + .04, z, .185 * size, .195 * size, .065 * size, leaf, 6);
  }

  park(seed: number, lively = false) {
    this.box(0, .01, 0, 1.5, .04, 1.5, 0x90c86a);
    this.plane(0, .055, 0, .15, 1.5, 0xdcce98);
    this.plane(0, .057, .08, 1.5, .15, 0xdcce98);
    this.tree(-.48, -.38, 1.05, seed);
    this.tree(-.3, .38, .84, seed + 1);
    this.tree(.42, -.42, 1.35, seed + 2);
    this.tree(.4, .43, .74, seed % 3);
    if (lively && seed % 3 === 0) {
      this.round(0, .058, .08, .22, .026, .22, cream, 8);
      this.round(0, .084, .08, .16, .016, .16, lagoon, 8, .35);
      this.person(.26, .058, .26, [crimson, ochre, lagoon, 0x6f75c9][seed % 4]);
    } else {
      this.box(.16, .058, .41, .11, .06, .30, 0xc67546);
      if (lively && seed % 2 === 0) this.person(-.22, .058, -.16, [ochre, crimson, emerald][seed % 3]);
    }
  }

  landmark(count: number) {
    this.box(0, .01, 0, 1.5, .04, 1.5, 0x8ac469);
    for (const angle of [0, 1]) this.plane(0, .055, 0, angle ? .23 : 1.5, angle ? 1.5 : .23, 0xf0dcac);
    this.round(0, .056, 0, .71, .034, .71, white, 16);
    this.round(0, .090, 0, .68, .022, .68, 0x45bfce, 16, .32);
    this.round(0, .112, 0, .63, .035, .61, white, 16);
    drawLandmark(this, monas.model!, .147, undefined, .95 + Math.min(count, 22) * .012);
    for (const x of [-.56, .56]) for (const z of [-.56, .56]) this.tree(x, z, .56, 0);
    // City life in Merdeka Square scaled to city size.
    if (count >= 4) {
      this.person(-.26, .058, .58, crimson);
      this.person(-.18, .058, .55, ochre);
      this.gerobak(.38, .058, .58, tile);
    }
    if (count >= 16) {
      this.person(.48, .058, -.42, lagoon);
      this.person(-.46, .058, -.35, 0x7b68d6);
      this.gerobak(-.42, .058, -.58, lagoon, true);
    }
  }

  // =========================================================================
  // LOT PLINTH & PROSPERITY TIER FRAME
  // =========================================================================
  lotPad(tier: number, groundColor: number) {
    const outer = tier >= 3 ? 0x3a4a5e : tier >= 2 ? 0xf2e1b6 : tier >= 1 ? 0xebd9aa : 0xe4d19f;
    this.box(0, .01, 0, 1.52, .04, 1.52, outer);
    if (tier >= 3) {
      // Prestige gilded curb rim that reads clearly on upgraded lots.
      this.plane(0, .052, 0, 1.50, 1.50, gold, .48);
      this.plane(0, .056, 0, 1.40, 1.40, groundColor);
    } else if (tier >= 2) {
      this.plane(0, .053, 0, 1.46, 1.46, cream, .12);
      this.plane(0, .056, 0, 1.40, 1.40, groundColor);
    } else {
      this.plane(0, .056, 0, 1.44, 1.44, groundColor);
    }
  }

  // Tier-responsive plaza richness: lighting, visitors, signage, gold finials.
  tierPlaza(tier: number, wet = false, skipCorner = false) {
    if (tier >= 1 && !wet) {
      this.lantern(.64, .058, .64, .18, warm);
    }
    if (tier >= 2 && !wet) {
      this.lantern(-.64, .058, .64, .18, warm);
      if (!skipCorner) this.person(.48, .058, .62, ochre);
    }
    if (tier >= 3 && !wet) {
      this.lantern(-.64, .058, -.64, .18, gold);
      this.lantern(.64, .058, -.64, .18, gold);
      if (!skipCorner) {
        this.person(.39, .058, .64, crimson);
        this.person(-.46, .058, .62, lagoon);
      }
    }
  }

  // =========================================================================
  // COMMERCIAL ASSETS
  // =========================================================================
  // 1. Warung Tegal (Warteg): cyan-cream facade, striped curtain, glowing etalase, stools.
  warteg(tier: number) {
    this.lotPad(tier, 0xe8d4a8);
    const floors = tier >= 3 ? 2 : 1;
    const h = .38 + (floors - 1) * .28;
    // Main warteg body in signature cyan-teal & cream.
    this.box(-.04, .058, -.12, .96, h, .74, 0x3ab6ad);
    this.box(-.04, .058, -.12, .98, .12, .76, cream);
    // Glowing glass etalase food showcase facing front with colorful food trays inside!
    this.box(-.04, .062, .29, .62, .16, .16, 0x2a6978);
    this.box(-.04, .13, .31, .56, .11, .14, warm, .94);
    for (let i = -2; i <= 2; i++) {
      this.box(-.04 + i * .10, .145, .32, .072, .035, .07, [crimson, ochre, emerald, 0xf2b949, tile][i + 2], .75);
    }
    // Signature blue-and-white vertical striped Warteg curtain (tirai) under corrugated tin awning!
    this.awning(-.04, .34, .36, 1.02, .28, 0x1e8ec9, white, 7);
    for (let i = 0; i < 6; i++) {
      this.box(-.44 + i * .16, .25, .49, .08, .11, .022, i % 2 ? white : 0x1e8ec9);
    }
    // Sloped corrugated roof + tier signage.
    this.gable(-.04, .058 + h, -.12, 1.08, .86, .19, tile);
    // Front wooden bench & red plastic stools.
    this.box(-.22, .058, .54, .34, .055, .10, wood);
    for (const sx of [.12, .26]) this.box(sx, .058, .54, .075, .055, .075, crimson);
    if (tier >= 1) {
      // Illuminated yellow Warteg signboard on awning.
      this.box(-.04, .40, .43, .74, .10, .032, gold, .92);
      this.box(-.04, .42, .45, .58, .04, .016, crimson, .85);
    }
    if (tier >= 2) {
      // Side outdoor dining annex with umbrella & drink cooler.
      this.box(.54, .058, -.06, .28, .26, .54, cream);
      this.roof(.54, .32, -.06, .34, .60, .10, 0x1e8ec9);
      this.box(.54, .14, .22, .18, .10, .02, warm, .85);
      this.person(.12, .115, .54, ochre);
    }
    if (tier >= 3) {
      // Second floor aligned windows, gold roofline trim, side gerobak.
      for (const wx of [-.34, -.04, .26]) this.box(wx, .44, .255, .18, .10, .016, warm, .90);
      for (const wz of [-.32, .08]) this.box(.445, .44, wz, .016, .10, .18, warm, .85);
      this.box(-.04, .058 + h - .02, -.12, 1.00, .028, .78, gold, .48);
      this.gerobak(-.52, .058, .44, crimson, true);
    }
    this.tree(-.58, -.52, .72, 1);
    this.tierPlaza(tier);
  }

  // 2. Warung Tenda (C): vibrant Pecel Lele tarpaulin A-frame tent, spanduk banner, wok gerobak.
  warungTenda(tier: number) {
    this.lotPad(tier, 0xd8c79e);
    const w = tier >= 2 ? 1.12 : .88;
    // Open tent poles + bright blue/orange tarpaulin A-frame canopy.
    for (const sx of [-w / 2 + .04, w / 2 - .04]) for (const sz of [-.34, .28]) {
      this.box(sx, .058, sz, .028, .32, .028, steel);
    }
    this.gable(0, .36, -.03, w + .08, .72, .22, 0x1d7cc4, false, 0xf27b29);
    // Iconic brightly painted cloth spanduk wrap around sides & front fascia!
    this.box(0, .08, -.35, w, .24, .024, 0xf59d2a, .55);
    this.box(0, .15, -.335, w * .82, .08, .016, crimson, .65);
    this.box(-w / 2 + .03, .10, -.03, .024, .22, .62, 0xf59d2a, .45);
    // Warm hanging bare bulbs glowing inside the tent!
    for (const bx of tier >= 2 ? [-.28, 0, .28] : [-.14, .14]) {
      this.box(bx, .34, -.03, .048, .048, .048, 0xfff094, 1);
    }
    // Long wooden dining table & benches inside.
    this.box(-.06, .058, -.02, w * .68, .09, .20, wood);
    this.box(-.06, .058, .15, w * .68, .05, .07, 0xb86d3b);
    this.box(-.06, .058, -.19, w * .68, .05, .07, 0xb86d3b);
    // Front cooking gerobak with wok & glowing food case.
    this.gerobak(.38, .058, .44, crimson);
    this.box(.22, .058, .46, .07, .11, .07, emerald); // 3kg green LPG canister!
    if (tier >= 1) {
      // Illuminated neon-style tent marquee bar & second table.
      this.box(0, .35, .34, w * .86, .075, .028, gold, .95);
      this.person(-.24, .058, .15, crimson);
    }
    if (tier >= 2) {
      // Second side tent awning & extra gerobak.
      this.gerobak(-.44, .058, .46, ochre);
      this.box(0, .58, -.03, w * .72, .04, .04, gold, .75);
    }
    if (tier >= 3) {
      // Festive glowing lantern string & bustling diners.
      for (let i = -2; i <= 2; i++) this.box(i * .24, .32, .48, .05, .05, .05, i % 2 ? gold : crimson, .95);
      this.person(.12, .058, .15, lagoon);
      this.person(-.04, .058, -.19, 0x8e6bd6);
    }
    this.tree(-.58, -.54, .68, 2);
    this.tierPlaza(tier);
  }

  // 3. Pasar Terapung (Banjarmasin): pointed jukung boats with colorful produce & wooden stilt dock.
  floatingMarket(tier: number) {
    this.lotPad(tier, ocean);
    // Water ripples.
    for (let i = 0; i < 4; i++) this.plane(-.42 + i * .28, .060, .50 - (i % 2) * .22, .16, .016, ice, .18);
    // Wooden stilt pier (dermaga) with visible pilings & starter shade stall on back bank.
    this.box(0, .082, -.48, 1.38, .09, .38, wood);
    this.box(0, .172, -.48, 1.38, .024, .38, 0xc28550);
    for (const px of [-.58, -.20, .20, .58]) this.box(px, .058, -.30, .045, .12, .045, 0x5c3720);
    this.box(-.44, .196, -.48, .36, .18, .24, cream);
    this.gable(-.44, .376, -.48, .44, .30, .12, tile);
    this.lantern(-.18, .196, -.32, .16, warm);
    // Cluster of sleek pointed wooden jukung boats loaded with vibrant produce!
    this.jukung(-.38, .058, .20, .64, .24, ochre, tile, true);
    this.jukung(.04, .058, .28, .66, .24, emerald, 0x1d9590, true);
    this.jukung(.44, .058, .14, .60, .22, crimson, 0, true);
    if (tier >= 1) {
      this.jukung(-.14, .058, -.06, .54, .20, gold, ochre, false);
      this.box(.02, .196, -.48, .38, .20, .26, 0xf2d194);
      this.roof(.02, .396, -.48, .46, .32, .12, ochre);
    }
    if (tier >= 2) {
      this.jukung(.38, .058, -.08, .50, .19, 0xe86b99, 0x2a88c4, false);
      this.box(.44, .196, -.48, .40, .24, .28, white);
      this.roof(.44, .436, -.48, .48, .34, .14, 0x1e8b84);
      this.box(.44, .27, -.335, .28, .09, .018, warm, .88);
    }
    if (tier >= 3) {
      // Grand riverside pavilion with golden roof trim & floating lanterns.
      this.box(.02, .396, -.48, .44, .03, .30, gold, .65);
      for (const lx of [-.56, .18, .56]) this.lantern(lx, .196, -.31, .18, gold);
      this.palm(-.60, .18, -.54, .38);
    }
  }

  // 4. Pasar Beringharjo (Yogyakarta): green & cream colonial-Javanese arched entrance + tiered roof.
  beringharjo(tier: number) {
    this.lotPad(tier, 0xe4d5ad);
    const h = .36 + tier * .09;
    // Main historic hall in cream & deep Beringharjo green.
    this.box(0, .058, -.08, 1.24, h, .88, cream);
    this.box(0, .058, -.08, 1.26, .10, .90, 0x1f6b4b);
    this.windows(.18, 1.24, .88, 0, 0x1d4f3d, 4);
    // Double-tiered Javanese hipped terracotta roof with clerestory vent strip.
    this.roof(0, .058 + h, -.08, 1.32, .96, .16, tile);
    this.box(0, .058 + h + .12, -.08, .82, .10, .48, 0x1f6b4b);
    this.box(0, .058 + h + .14, .17, .64, .05, .02, warm, .85);
    this.roof(0, .058 + h + .22, -.08, .90, .56, .14, tile);
    // Iconic stepped arched entrance pavilion (Gapura Beringharjo) at front!
    this.box(0, .058, .44, .54, h + .14, .22, 0x1f6b4b);
    this.box(0, .058, .55, .24, .22, .04, warm, .90); // Glowing main archway!
    this.box(0, .058 + h + .14, .44, .36, .09, .24, cream);
    this.box(0, .058 + h + .23, .44, .20, .06, .20, tier >= 2 ? gold : tile, tier >= 2 ? .7 : 0);
    // Colorful batik fabric stalls along front arcade.
    this.awning(-.44, .24, .44, .34, .18, crimson, gold, 3);
    this.awning(.44, .24, .44, .34, .18, ochre, 0x1f6b4b, 3);
    if (tier >= 1) this.box(0, .058 + h + .08, .56, .42, .065, .02, gold, .9);
    if (tier >= 2) this.box(0, .058 + h + .30, -.08, .12, .14, .12, gold, .7);
    if (tier >= 3) {
      this.box(0, .058 + h - .02, -.08, 1.28, .035, .92, gold, .6);
      this.gerobak(-.52, .058, .58, ochre);
    }
    this.tree(.60, -.58, .66, 0);
    this.tierPlaza(tier);
  }

  // 5. Pasar Atas Bukittinggi: sweeping curved Minang gonjong roofs!
  minang(tier: number) {
    this.lotPad(tier, 0xe8d5aa);
    const h = .44 + tier * .08;
    this.box(0, .058, 0, 1.12, h, .80, 0xefb648);
    this.windows(.18, 1.12, .80, 0, 0x193b4d, 4);
    if (tier >= 2) this.windows(.42, 1.12, .80, 1, 0x193b4d, 4);
    this.box(0, .058 + h * .65, 0, 1.17, .065, .84, tile);
    // Sweeping horn-tipped gonjong roof.
    const drawGonjong = (y0: number, span: number, depth: number, rise: number) => {
      for (const side of [-1, 1]) {
        const ridge = (x: number) => y0 + .22 + Math.pow(Math.abs(x) / span, 3) * rise;
        const eave = (x: number) => y0 + Math.pow(Math.abs(x) / span, 3) * (rise * .44);
        for (let j = 0; j < 8; j++) {
          const step = (span * 2) / 8;
          const x = -span + j * step, u = x + step;
          this.polygon([[x, ridge(x), 0], [u, ridge(u), 0], [u, eave(u), side * depth], [x, eave(x), side * depth]],
            side > 0 ? 0x453943 : 0x302e40, .86 + .16 * (j % 2));
          this.polygon([[x, eave(x), side * (depth + .003)], [u, eave(u), side * (depth + .003)],
            [u, eave(u) - .038, side * (depth + .003)], [x, eave(x) - .038, side * (depth + .003)]], gold, 1, tier >= 2 ? .55 : .15);
        }
      }
    };
    drawGonjong(.058 + h, .68, .50, .48);
    if (tier >= 1) {
      // Glowing ground market arcade front.
      this.box(0, .058, .42, .56, .20, .08, warm, .85);
      this.gable(0, .26, .45, .64, .18, .10, crimson);
    }
    if (tier >= 2) {
      // Second upper nested Minang crown spire!
      drawGonjong(.058 + h + .22, .42, .30, .38);
    }
    if (tier >= 3) {
      // Festive marawa (red-gold-black) ceremonial poles.
      for (const sx of [-.54, .54]) {
        this.box(sx, .058, .56, .024, .34, .024, slate);
        this.box(sx, .30, .56, .08, .09, .02, crimson, .7);
        this.box(sx, .22, .56, .08, .08, .02, gold, .7);
      }
    }
    this.tree(-.56, -.54, .64, 1);
    this.tree(.56, -.54, .64, 2);
    this.tierPlaza(tier);
  }

  // 6. Ruko Cibubur (P): crisp suburban paired shophouses with rolling doors & lit signboards.
  rukoCibubur(tier: number) {
    this.lotPad(tier, 0xe2d6bc);
    const floors = 2 + Math.min(2, tier);
    const h = .24 * floors + .12;
    const cols = [0xe8a86b, 0x7bc2b8, 0xf2cfa0];
    const count = tier >= 2 ? 3 : 2;
    const w = count === 3 ? .38 : .52;
    for (let i = 0; i < count; i++) {
      const cx = (i - (count - 1) / 2) * (w + .04);
      this.box(cx, .058, -.10, w, h, .74, cols[i % 3]);
      // Ground rolling shutter + glowing shopfront.
      this.box(cx, .062, .28, w * .82, .18, .024, i % 2 ? warm : 0x2c6878, i % 2 ? .85 : .4);
      // Colorful illuminated signboard band!
      this.box(cx, .26, .29, w * .92, .085, .035, [crimson, 0x1e8ec9, emerald][i % 3], .9);
      for (let f = 1; f < floors; f++) {
        this.box(cx, .14 + f * .24, .28, w * .72, .09, .016, f % 2 ? warm : 0x27596f, f % 2 ? .85 : .2);
      }
      // Stepped parapet roof + sloped front visor + AC unit.
      this.box(cx, .058 + h, -.10, w + .03, .055, .78, cream);
      this.roof(cx, .058 + h + .055, -.14, w, .62, .08, i % 2 ? tile : 0x267580);
      this.box(cx + w * .22, .058 + h + .055, -.34, .09, .07, .09, steel);
    }
    // Parked car in front apron + crisp shopfront awning.
    this.awning(0, .23, .35, count * (w + .03), .15, tile, white, 6);
    this.vehicle(-.20, .058, .52, crimson, true, false, 1);
    if (tier >= 1) this.vehicle(.28, .058, .52, 0x24829c, true, false, -1);
    if (tier >= 2) this.box(0, .058 + h + .10, .24, .76, .15, .04, gold, .90); // Rooftop billboard!
    if (tier >= 3) {
      this.box(0, .058 + h + .04, .29, count * (w + .03), .03, .03, gold, .65);
      this.box(0, .058 + h + .25, .24, .58, .045, .045, cyanGlow, .95);
    }
    this.tree(.58, -.54, .64, 3);
    this.tierPlaza(tier);
  }

  // 7. Ruko Depok (C): bustling Margonda student corridor L-corner shophouse + warkop + rooftop water tank.
  rukoDepok(tier: number) {
    this.lotPad(tier, 0xd8ceba);
    const h = .54 + tier * .22;
    // L-shaped corner ruko in warm ochre & teal accents.
    this.box(-.16, .058, -.16, .88, h, .74, 0xe8b96a);
    this.box(.36, .058, -.28, .44, h * .78, .50, 0x5caeb0);
    // Vibrant neon student-corridor signboard bands (copy-shop, warkop, laundry).
    this.box(-.16, .24, .22, .84, .08, .035, 0x2299d4, .92);
    this.box(.36, .24, -.02, .42, .08, .035, crimson, .92);
    this.box(-.16, .062, .22, .72, .16, .024, warm, .88);
    for (let f = 1; f < 2 + tier; f++) {
      this.box(-.16, .14 + f * .21, .22, .70, .09, .016, f % 2 ? warm : 0x26546c, f % 2 ? .88 : .2);
    }
    // Signature blue Indonesian rooftop water tank (toren)!
    this.round(-.42, .058 + h, -.34, .11, .16, .11, 0x1e88d4, 8);
    // Front student warkop awning & parked scooter.
    this.awning(.36, .24, .12, .44, .24, ochre, white, 4);
    this.gerobak(.38, .058, .44, lagoon);
    if (tier >= 1) this.box(-.16, .058 + h, -.16, .92, .05, .78, cream);
    if (tier >= 2) {
      // Rooftop student hangout cafe pergola!
      this.box(.02, .058 + h, -.12, .46, .18, .42, warm, .82);
      this.roof(.02, .058 + h + .18, -.12, .54, .48, .10, tile);
    }
    if (tier >= 3) {
      this.box(-.16, .058 + h + .04, .22, .86, .05, .04, gold, .95);
    }
    this.tree(-.58, .50, .62, 1);
    this.tierPlaza(tier);
  }

  // 8. Ruko BSD (C): modern cantilevered glass-and-timber commercial pavilion.
  rukoBsd(tier: number) {
    this.lotPad(tier, 0xe3dfd2);
    const h = .38 + tier * .18;
    // Sleek contemporary white & warm timber pavilion.
    this.box(0, .058, -.08, 1.18, h, .82, white);
    // Wrap-around glowing floor-to-ceiling glass storefront.
    this.box(0, .078, -.08, 1.20, .22, .84, 0x2a6980, .65);
    this.box(0, .10, .35, .96, .16, .02, warm, .90);
    // Bold overhanging cantilevered dark-teak visor canopy with teal-gold accent band.
    this.box(0, .058 + h, -.04, 1.32, .065, .98, 0x454e59);
    this.box(0, .058 + h + .01, .46, 1.32, .04, .03, tier >= 2 ? gold : lagoon, .92);
    if (tier >= 1) {
      // Illuminated freestanding commercial totem pylon at front corner.
      this.box(-.54, .058, .52, .12, .42, .06, slate);
      this.box(-.54, .26, .555, .10, .16, .016, cyanGlow, .95);
    }
    if (tier >= 2) {
      // Upper glass mezzanine & slatted timber screen.
      this.box(0, .058 + h + .065, -.12, .84, .26, .58, 0x3b8ea5, .72);
      this.box(0, .058 + h + .325, -.12, .94, .05, .68, wood);
    }
    if (tier >= 3) {
      // Rooftop solar pergola + golden architectural frame.
      for (const sx of [-.22, .22]) this.box(sx, .058 + h + .375, -.12, .34, .03, .42, 0x1e4d78, .35);
      this.box(0, .058 + h + .375, .20, .86, .045, .04, gold, .9);
    }
    this.tree(.58, -.54, .70, 0);
    this.tierPlaza(tier);
  }

  // 9. Kios Pasar (C): vibrant twin traditional market stalls with produce crates & warm bulbs.
  kiosPasar(tier: number) {
    this.lotPad(tier, 0xdecda4);
    const cols = [0x24829c, tile, emerald];
    const count = tier >= 2 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const cx = (i - (count - 1) / 2) * .42;
      this.box(cx, .058, -.10, .38, .32 + tier * .06, .56, cream);
      this.gable(cx, .38 + tier * .06, -.10, .42, .64, .12, cols[i % 3]);
      // Open counter with colorful goods crates + glowing bulb!
      this.box(cx, .058, .22, .34, .12, .14, wood);
      this.box(cx - .08, .18, .22, .11, .06, .10, [ochre, crimson, emerald][i % 3]);
      this.box(cx + .08, .18, .22, .11, .06, .10, [gold, 0xeb6e44, lagoon][i % 3]);
      this.box(cx, .33 + tier * .05, .24, .045, .045, .045, 0xfff094, .98);
    }
    if (tier >= 1) this.awning(0, .31 + tier * .05, .30, count * .42, .20, tile, white, 6);
    if (tier >= 2) {
      // Market entrance arch sign!
      for (const sx of [-.48, .48]) this.box(sx, .058, .54, .05, .44, .05, slate);
      this.box(0, .46, .54, 1.02, .10, .06, gold, .92);
    }
    if (tier >= 3) {
      this.gerobak(-.48, .058, .38, crimson, true);
      this.box(0, .56, .54, .60, .05, .04, crimson, .9);
    }
    this.tree(.58, -.54, .66, 2);
    this.tierPlaza(tier);
  }

  // 10. Blok M / Blok M Plaza: stepped commercial hub with curved atrium canopy & neon marquee bands.
  blokM(tier: number) {
    this.lotPad(tier, 0xdbd4c2);
    const floors = 3 + tier;
    const h = .22 * floors + .16;
    // Stepped urban shopping complex.
    this.box(0, .058, -.08, 1.24, .42, .96, cream);
    this.box(0, .478, -.12, .98, h - .24, .76, 0x3b7b94);
    for (let i = 0; i < floors - 1; i++) {
      this.windows(.52 + i * .22, .98, .76, i, 0x204d66, 4);
    }
    // Sweeping illuminated curved-style atrium entrance pavilion at front.
    this.box(0, .062, .44, .64, .34, .24, 0x34a2b8, .75);
    this.box(0, .14, .565, .48, .20, .02, warm, .94);
    this.roof(0, .40, .44, .74, .30, .12, 0xe86343);
    // Colorful illuminated billboard marquee strips (clean geometric color bands!).
    this.box(-.44, .36, .41, .34, .11, .03, 0xff5a78, .95);
    this.box(.44, .36, .41, .34, .11, .03, cyanGlow, .95);
    const top = .478 + h - .24;
    this.box(0, top, -.12, 1.04, .05, .82, tier >= 2 ? gold : white, tier >= 2 ? .55 : 0);
    if (tier >= 1) {
      // Glowing vertical commercial sign pylon!
      this.box(.58, .058, .38, .12, top * .88, .12, navy);
      this.box(.58, .24, .445, .09, top * .62, .02, gold, .95);
    }
    if (tier >= 2) {
      // Rooftop glass sky-dome & garden deck!
      this.box(0, top + .05, -.12, .76, .04, .56, emerald);
      this.dome(0, top + .09, -.12, .26, .20, ice, 8, .72);
    }
    if (tier >= 3) {
      this.box(0, top + .29, -.12, .04, .22, .04, gold, .9);
      this.gerobak(-.48, .058, .58, ochre);
    }
    this.tree(-.58, -.54, .66, 1);
    this.tierPlaza(tier);
  }

  // 11. PIK (Commercial): Pantjoran waterfront red-and-gold curved pagoda arcade over turquoise canal!
  pikCommercial(tier: number) {
    this.lotPad(tier, lagoon);
    // Water ripples + wooden waterfront boardwalk & arched red footbridge.
    for (let i = 0; i < 3; i++) this.plane(-.42 + i * .42, .060, .54, .18, .018, ice, .15);
    this.box(0, .058, -.12, 1.24, .10, .96, 0xb87644);
    // Arched red canal bridge at front!
    this.box(0, .14, .46, .34, .06, .34, crimson);
    for (const sx of [-.16, .16]) this.box(sx, .20, .46, .028, .07, .34, gold, .5);
    // Main crimson-and-cream Pantjoran pavilion with sweeping curved pagoda roof!
    const h = .34 + tier * .08;
    this.box(0, .158, -.14, .88, h, .68, cream);
    this.box(0, .168, .205, .66, .20, .024, warm, .90);
    for (const sx of [-.40, -.14, .14, .40]) this.box(sx, .158, .21, .042, h, .042, crimson);
    // Tiered red pagoda roof with golden upturned corners!
    this.roof(0, .158 + h, -.14, 1.12, .88, .16, crimson);
    this.box(0, .158 + h, -.14, 1.14, .028, .90, gold, .55);
    // Glowing red lanterns hanging along the eaves.
    for (const sx of [-.38, 0, .38]) this.box(sx, .158 + h - .06, .28, .052, .068, .052, 0xff4c3b, .98);
    if (tier >= 1) {
      // Second pagoda roof tier!
      this.box(0, .158 + h + .14, -.14, .58, .18, .46, cream);
      this.box(0, .158 + h + .18, .095, .40, .08, .02, warm, .88);
      this.roof(0, .158 + h + .32, -.14, .76, .62, .16, crimson);
    }
    if (tier >= 2) {
      // Golden finial spire & waterfront lantern kiosks.
      this.round(0, .158 + h + .48, -.14, .04, .16, .01, gold, 6, .9);
      this.jukung(.44, .058, .50, .40, .15, gold, crimson, false);
    }
    if (tier >= 3) {
      // Iconic Pantjoran ceremonial entrance arch (Gapura) on the bridge!
      for (const sx of [-.22, .22]) this.box(sx, .16, .34, .045, .36, .045, crimson);
      this.roof(0, .52, .34, .60, .14, .10, gold);
    }
    this.palm(-.56, .15, -.50, .38);
    this.palm(.56, .15, -.50, .34);
  }

  // 12. SCBD / SCBD District: dramatic chamfered diagonal-crown crystalline skyscraper!
  scbdTower(tier: number) {
    this.lotPad(tier, 0xd8dce0);
    const floors = 7 + tier * 2;
    const h = floors * .22;
    // Grand stone podium + glowing cantilevered entrance canopy.
    this.box(0, .058, 0, 1.24, .26, 1.06, cream);
    this.box(0, .07, .54, .76, .18, .06, warm, .90);
    this.box(0, .25, .58, .86, .04, .16, slate);
    // Main sculpted sapphire-glass tower shaft.
    this.box(-.06, .318, -.04, .82, h, .74, 0x2b6e8c);
    // Stepped companion crystal wing for unmistakable asymmetric SCBD silhouette!
    this.box(.26, .318, .12, .46, h * .76, .48, 0x3f95ad);
    // Glowing horizontal sky-lobby bands & aligned window grids on main shaft (-.06, -.04).
    for (let i = 0; i < floors; i++) {
      const y = .38 + i * .22;
      if (i % 3 === 1) {
        this.box(-.06, y, -.04, .84, .042, .76, tier >= 2 ? gold : cyanGlow, .88);
      } else {
        for (let k = 0; k < 3; k++) {
          const lit = (k * 5 + i * 3 + this.lot) % 4 < 2;
          const col = lit ? warm : 0x1d4d66;
          const lgt = lit ? .88 : .18;
          this.box(-.30 + k * .24, y, .335, .14, .09, .012, col, lgt);
          this.box(-.30 + k * .24, y, -.415, .14, .09, .012, col, lgt);
          this.box(-.475, y, -.26 + k * .22, .012, .09, .14, col, lgt);
        }
        if (y < .318 + h * .72) {
          for (const k of [-.10, .10]) {
            const lit = (i + (k > 0 ? 1 : 0)) % 2 === 0;
            this.box(.26 + k, y, .365, .12, .09, .012, lit ? warm : 0x26627a, lit ? .88 : .2);
            this.box(.495, y, .12 + k, .012, .09, .12, lit ? warm : 0x26627a, lit ? .84 : .2);
          }
        }
      }
    }
    const top = .318 + h;
    // Iconic chamfered diagonal crystalline crown!
    this.polygon([
      [-.47, top, .33], [.35, top, .33], [.35, top + .34, -.41], [-.47, top + .34, -.41],
    ], 0x5cc4d6, 1.05, .65);
    this.polygon([[-.47, top, -.41], [.35, top, -.41], [.35, top + .34, -.41], [-.47, top + .34, -.41]], 0x245873, .8);
    this.polygon([[-.47, top, .33], [-.47, top, -.41], [-.47, top + .34, -.41]], 0x2c6c8a, .85);
    this.polygon([[.35, top, .33], [.35, top, -.41], [.35, top + .34, -.41]], 0x1f4f69, .72);
    if (tier >= 1) {
      // Twin crown communication masts & glowing red aviation beacon.
      this.round(-.18, top + .28, -.24, .022, .38, .008, white, 5);
      this.box(-.18, top + .66, -.24, .05, .05, .05, 0xff5a45, 1);
    }
    if (tier >= 2) {
      // Vertical gold architectural ribs on facade!
      for (const sx of [-.48, .36]) this.box(sx, .32, .33, .032, h, .032, gold, .75);
      // Rooftop sky-garden on the lower companion wing!
      this.box(.26, .318 + h * .76, .12, .42, .05, .44, emerald);
    }
    if (tier >= 3) {
      // Illuminated golden crown rim & helipad on companion wing.
      this.box(-.06, top + .34, -.41, .84, .045, .045, gold, .95);
      this.round(.26, .318 + h * .76 + .05, .12, .16, .02, .16, slate, 8);
      this.plane(.26, .318 + h * .76 + .074, .12, .14, .14, gold, .85);
    }
    this.tree(-.58, .54, .64, 0);
    this.tree(.58, -.54, .66, 1);
    this.tierPlaza(tier);
  }

  // 13. Superblok SCBD (C): twin stepped glass towers linked by a glowing elevated skybridge!
  superblokScbd(tier: number) {
    this.lotPad(tier, 0xd4dae0);
    const floors = 5 + tier * 2;
    const h1 = floors * .20, h2 = (floors - 1) * .20;
    // Lush retail & garden podium.
    this.box(0, .058, 0, 1.32, .26, 1.12, cream);
    this.box(0, .072, .565, 1.06, .18, .02, warm, .90);
    this.box(0, .318, 0, 1.24, .04, 1.02, emerald); // Podium terrace greenery!
    // Twin towers left & right.
    this.box(-.36, .358, -.06, .48, h1, .64, 0x2c6484);
    this.box(.36, .358, .06, .48, h2, .64, 0x3b849e);
    for (let i = 0; i < floors - 1; i++) {
      const y = .42 + i * .20;
      this.box(-.36, y, .265, .38, .08, .016, i % 2 ? warm : 0x5bc2d6, i % 2 ? .9 : .45);
      this.box(.36, y, .385, .38, .08, .016, (i + 1) % 2 ? warm : 0x5bc2d6, (i + 1) % 2 ? .9 : .45);
    }
    // Signature glowing elevated skybridge linking the two towers!
    const bridgeY = .358 + h2 * .58;
    this.box(0, bridgeY, 0, .52, .16, .24, 0x62d8ec, .88);
    this.box(0, bridgeY + .16, 0, .54, .03, .26, tier >= 2 ? gold : white, tier >= 2 ? .7 : .2);
    if (tier >= 1) {
      this.box(-.36, .358 + h1, -.06, .52, .05, .68, white);
      this.box(.36, .358 + h2, .06, .52, .05, .68, white);
    }
    if (tier >= 2) {
      // Second upper skybridge + rooftop crown gardens!
      this.box(0, .358 + h2 - .12, 0, .48, .12, .20, gold, .90);
      this.box(-.36, .358 + h1 + .05, -.06, .40, .04, .52, emerald);
      this.box(.36, .358 + h2 + .05, .06, .40, .04, .52, emerald);
    }
    if (tier >= 3) {
      // Twin golden illuminated spires!
      this.round(-.36, .358 + h1 + .09, -.06, .035, .34, .01, gold, 6, .95);
      this.round(.36, .358 + h2 + .09, .06, .03, .24, .01, gold, 6, .95);
    }
    this.tierPlaza(tier);
  }

  // =========================================================================
  // INDUSTRIAL & INNOVATION ASSETS
  // =========================================================================
  // 14. Kawasan Industri Kendal: twin white sawtooth halls with blue solar panels & container yard.
  kendal(tier: number) {
    this.lotPad(tier, 0xd4d6cc);
    const h = .32 + tier * .08;
    // Twin clean modern sawtooth factory halls with flush sloped solar panels.
    for (const sz of [-.30, .14]) {
      this.box(-.06, .058, sz, 1.06, h, .36, white);
      this.gable(-.06, .058 + h, sz, 1.08, .38, .14, steel);
      // Blue rooftop solar panels sitting flush on the front gable slope!
      this.polygon([
        [-.48, .058 + h + .12, sz + .03], [.36, .058 + h + .12, sz + .03],
        [.36, .058 + h + .03, sz + .16], [-.48, .058 + h + .03, sz + .16],
      ], 0x1b5c9e, 1.05, .38);
    }
    // Loading dock doors + stacked export containers.
    this.box(-.32, .062, .33, .22, .16, .02, slate);
    this.box(.04, .062, .33, .22, .16, .02, warm, .75);
    this.box(.48, .058, .44, .26, .12, .14, tile);
    this.box(.48, .178, .44, .26, .12, .14, 0x2088a6);
    if (tier >= 1) {
      // Security gatehouse & glowing industrial yard lamp.
      this.box(-.52, .058, .50, .24, .18, .18, 0x2c6882);
      this.box(-.52, .14, .595, .16, .07, .016, warm, .9);
    }
    if (tier >= 2) {
      // Elevated solar control office bridge!
      this.box(.44, .058, -.16, .34, h + .22, .52, 0x3b7b96);
      this.box(.44, .058 + h + .04, .11, .28, .10, .02, cyanGlow, .88);
    }
    if (tier >= 3) {
      this.box(.44, .058 + h + .22, -.16, .34, .04, .48, emerald);
      this.box(.44, .058 + h + .20, .105, .36, .03, .025, gold, .65);
      this.vehicle(-.12, .058, .54, ochre, true, false, 1);
    }
    this.tree(.60, -.58, .62, 3);
    this.tierPlaza(tier);
  }

  // 15. Pabrik Cikarang: curved-arch automotive assembly hall + delivery truck + roof vents.
  cikarang(tier: number) {
    this.lotPad(tier, 0xd1cfc2);
    const h = .34 + tier * .08;
    // Long automotive plant with curved-barrel industrial roof & arched truss ribs.
    this.box(0, .058, -.14, 1.22, h, .74, 0xc98258);
    this.box(0, .058 + h, -.14, 1.24, .10, .64, 0x62859c);
    this.box(0, .058 + h + .10, -.14, 1.22, .07, .42, 0x8db0c4);
    for (const rx of [-.42, 0, .42]) this.box(rx, .058 + h + .01, -.14, .045, .17, .66, white);
    // Bright factory clerestory skylight strip.
    this.box(0, .058 + h + .02, .19, .96, .065, .02, warm, .90);
    // Twin roof ventilation ducts.
    for (const vx of [-.34, .34]) this.round(vx, .058 + h + .17, -.14, .07, .14, .07, steel, 6);
    // Loading canopy & crisp delivery box truck!
    this.box(-.22, .22, .32, .56, .04, .22, 0x2a6185);
    this.box(-.22, .058, .44, .34, .16, .16, white); // Truck cargo box
    this.box(.02, .058, .44, .13, .13, .15, 0x1e8ec9); // Truck cab
    this.box(.09, .12, .44, .016, .05, .12, warm, .9);
    if (tier >= 1) {
      // Quality-control glass office annex on side.
      this.box(.42, .058, .36, .34, .28, .28, white);
      this.box(.42, .16, .505, .26, .10, .018, warm, .9);
    }
    if (tier >= 2) {
      // Twin cylindrical silver factory silos!
      for (const sx of [-.48, -.28]) this.round(sx, .058, -.54, .09, h + .34, .09, steel, 8);
    }
    if (tier >= 3) {
      this.box(0, .058 + h + .17, -.14, .54, .08, .08, gold, .85);
      this.box(.42, .34, .36, .38, .04, .32, gold, .7);
    }
    this.tree(-.58, .54, .62, 2);
    this.tierPlaza(tier);
  }

  // 16. Kawasan Karawang: twin teal sawtooth halls + overhead pipe bridge + tall silver silo.
  karawang(tier: number) {
    this.lotPad(tier, 0xd4d6c8);
    const h = .34 + tier * .08;
    this.box(-.18, .058, -.06, .84, h, .92, cream);
    for (let j = 0; j < 3; j++) {
      this.gable(-.18, .058 + h, -.36 + j * .30, .88, .28, .13, 0x268e96);
    }
    this.box(-.18, .18, .405, .68, .09, .02, warm, .88);
    // Tall silver manufacturing silo + overhead gantry pipe bridge!
    const sh = .68 + tier * .18;
    this.round(.44, .058, -.22, .17, sh, .17, steel, 10);
    this.round(.44, .058 + sh, -.22, .18, .08, .04, 0x268e96, 10);
    this.box(.12, .058 + h + .04, -.22, .56, .065, .10, ochre); // Overhead pipe bridge!
    if (tier >= 1) {
      this.round(.44, .058, .20, .14, sh * .78, .14, white, 8);
      this.box(.44, .058 + sh * .5, .20, .30, .06, .30, ochre);
    }
    if (tier >= 2) {
      // Overhead yellow gantry crane beam spanning front yard.
      for (const sx of [-.48, .20]) this.box(sx, .058, .50, .045, .36, .045, ochre);
      this.box(-.14, .40, .50, .74, .06, .08, gold, .6);
    }
    if (tier >= 3) {
      this.round(.44, .058 + sh + .08, -.22, .035, .16, .01, gold, 6, .95);
      this.box(-.18, .058 + h, -.06, .90, .03, .96, gold, .55);
    }
    this.tree(-.58, -.54, .64, 1);
    this.tierPlaza(tier);
  }

  // 17. Morowali / Smelter Sulawesi: nickel smelter with 3 red-white smokestacks, glowing molten furnace vents & ore conveyor!
  smelter(tier: number) {
    this.lotPad(tier, 0x8e867c);
    const h = .40 + tier * .10;
    // Dark steel blast furnace hall.
    this.box(-.08, .058, -.06, .98, h, .74, 0x454f5e);
    this.gable(-.08, .058 + h, -.06, 1.02, .78, .14, 0x6b7785);
    // Glowing molten-orange nickel furnace vents!
    for (let i = -1; i <= 1; i++) {
      this.box(-.08 + i * .26, .14, .315, .16, .14, .024, 0xff7b29, .98);
    }
    // 3 unmistakable red-and-white banded smelter smokestacks!
    const stacks = tier >= 2 ? 3 : 2;
    for (let i = 0; i < stacks; i++) {
      const sx = -.38 + i * .26, sh = .72 + i * .12 + tier * .16;
      this.round(sx, .058, -.50, .078, sh, .052, crimson, 8);
      this.round(sx, .058 + sh * .35, -.50, .072, sh * .20, .064, white, 8);
      this.round(sx, .058 + sh * .72, -.50, .062, sh * .15, .056, white, 8);
      this.round(sx, .058 + sh, -.50, .056, .035, .056, slate, 8);
    }
    // Diagonal ore conveyor climbing from ore mound to crusher!
    this.polygon([[.44, .10, .42], [.52, .10, .42], [.34, .058 + h, -.06], [.26, .058 + h, -.06]], ochre, .95);
    this.round(.48, .058, .44, .18, .16, .04, 0x6e4a35, 6); // Nickel ore pile!
    if (tier >= 1) this.box(.48, .058, -.20, .28, h * .85, .36, slate);
    if (tier >= 2) this.box(-.08, .058 + h + .14, -.06, .72, .06, .08, 0xff9238, .92);
    if (tier >= 3) {
      this.box(.48, .058 + h * .85, -.20, .30, .05, .38, gold, .85);
      this.lantern(.48, .058 + h * .85 + .05, -.20, .14, gold);
    }
    this.tierPlaza(tier, false, true);
  }

  // 18. Morowali Estate (C): integrated rotary-kiln estate + cooling tower + ore jetty!
  morowaliEstate(tier: number) {
    this.lotPad(tier, 0x99958b);
    // Twin horizontal rotary kiln cylinders with glowing orange firebox bands!
    for (const kz of [-.18, .16]) {
      this.box(-.10, .12, kz, .94, .18, .18, steel);
      this.box(.12, .11, kz, .24, .20, .20, 0xff6e24, .95); // Glowing kiln band!
      for (const px of [-.42, .26]) this.box(px, .058, kz, .08, .08, .22, slate);
    }
    // Hyperboloid industrial cooling tower!
    const ch = .52 + tier * .16;
    this.round(.44, .058, -.34, .22, ch * .6, .14, concrete, 10);
    this.round(.44, .058 + ch * .6, -.34, .14, ch * .4, .18, concrete, 10);
    this.round(.44, .058 + ch, -.34, .17, .03, .17, cyanGlow, 10, .55);
    // Processing hall & dispatch office.
    this.box(-.18, .058, -.48, .76, .30 + tier * .08, .26, 0x4b6275);
    this.box(-.18, .20, -.345, .58, .08, .016, warm, .88);
    if (tier >= 1) this.box(-.18, .058, .48, .92, .12, .18, ochre); // Ore conveyor trough
    if (tier >= 2) this.round(-.48, .058, -.48, .07, .64 + tier * .12, .05, tile, 6);
    if (tier >= 3) this.box(-.18, .36 + tier * .08, -.48, .80, .05, .28, gold, .85);
    this.tierPlaza(tier, false, true);
  }

  // 19. Gudang Dadap (C): logistics distribution warehouse with yellow dock bays & shipping containers!
  gudangDadap(tier: number) {
    this.lotPad(tier, 0xbabcb5);
    const h = .34 + tier * .08;
    // Wide corrugated warehouse hall.
    this.box(0, .058, -.22, 1.32, h, .74, 0xd9d4c4);
    this.gable(0, .058 + h, -.22, 1.36, .78, .16, 0x4c6b82);
    // 4 recessed truck-loading dock bays with bright yellow safety bollards!
    for (let i = 0; i < 4; i++) {
      const dx = -.45 + i * .30;
      this.box(dx, .062, .155, .18, .20, .024, i % 2 ? 0x264459 : warm, i % 2 ? .2 : .85);
      this.box(dx - .11, .058, .20, .024, .10, .024, gold, .5);
    }
    // Colorful stacked 40ft shipping containers in front yard.
    const stack = tier >= 2 ? 2 : 1;
    for (let s = 0; s < stack; s++) {
      this.box(-.38, .058 + s * .13, .48, .38, .125, .16, s ? 0x1e8ec9 : crimson);
      this.box(.10, .058 + s * .13, .48, .38, .125, .16, s ? gold : emerald);
    }
    // High-mast logistics floodlight tower.
    this.box(.58, .058, .48, .032, .56 + tier * .10, .032, steel);
    this.box(.58, .62 + tier * .10, .48, .14, .05, .08, 0xfff5be, 1);
    if (tier >= 1) this.box(0, .058 + h + .04, .16, .88, .06, .02, ochre, .85);
    if (tier >= 3) this.box(0, .058 + h + .16, -.22, .80, .05, .06, gold, .85);
    this.tierPlaza(tier, false, true);
  }

  // 20. Kilang Balikpapan (C): oil refinery with tall distillation column, storage tanks & glowing flare stack!
  kilangBalikpapan(tier: number) {
    this.lotPad(tier, 0x9c9990);
    // Tall silver fractionation distillation column with ring catwalks!
    const colH = .96 + tier * .22;
    this.round(-.22, .058, -.16, .13, colH, .11, steel, 10);
    for (let i = 1; i <= 3; i++) {
      this.round(-.22, .058 + colH * (i * .26), -.16, .17, .028, .17, ochre, 10, .3);
    }
    // Twin white-and-orange crude storage tanks!
    for (const tz of [-.24, .26]) {
      this.round(.34, .058, tz, .22, .38 + tier * .06, .22, white, 10);
      this.round(.34, .28 + tier * .04, tz, .23, .06, .23, 0xe86d2c, 10);
    }
    // Overhead steel pipe rack connecting tanks & column.
    this.box(.06, .34, -.16, .48, .05, .10, steel);
    this.box(.34, .34, .02, .08, .05, .44, steel);
    // Unmistakable tall refinery FLARE STACK with glowing amber flame tip!
    const fh = 1.05 + tier * .24;
    this.round(-.54, .058, -.46, .042, fh, .024, slate, 6);
    this.round(-.54, .058 + fh, -.46, .075, .16, .012, 0xff8a24, 6, 1);
    this.round(-.54, .058 + fh + .04, -.46, .045, .10, .008, 0xfff08a, 5, 1);
    // Control house at front left.
    this.box(-.28, .058, .38, .44, .24, .28, cream);
    this.box(-.28, .16, .525, .32, .08, .016, cyanGlow, .9);
    if (tier >= 2) {
      // Secondary catalytic cracking tower!
      this.round(.04, .058, -.44, .11, colH * .82, .09, white, 8);
      this.round(.04, .058 + colH * .5, -.44, .14, .04, .14, gold, 8, .7);
    }
    if (tier >= 3) {
      this.box(-.28, .30, .38, .48, .04, .32, gold, .8);
    }
    this.tierPlaza(tier, false, true);
  }

  // 21. Nusantara Megaproject (C): IKN Garuda-inspired sweeping winged timber-and-gold eco-capitol!
  nusantaraCapitol(tier: number) {
    this.lotPad(tier, 0x6ea85d);
    // Terraced rainforest ceremonial steps.
    this.box(0, .058, 0, 1.32, .12, 1.18, 0x4b8749);
    this.box(0, .178, -.04, 1.06, .12, .92, cream);
    this.box(0, .182, .44, .42, .12, .22, white); // Grand ceremonial staircase
    // Central glowing glass eco-atrium.
    const h = .56 + tier * .18;
    this.box(0, .298, -.08, .56, h, .52, 0x2c6e85, .65);
    this.box(0, .38, .185, .42, h * .72, .02, warm, .92);
    // Dramatic sweeping Garuda-inspired winged golden-bronze canopy ribs!
    for (const s of [-1, 1]) {
      const wingTop = .34 + h + .22;
      this.polygon([
        [0, .32 + h, -.08], [s * .68, wingTop + .18, -.28],
        [s * .68, wingTop - .06, .20], [0, .22 + h, .18],
      ], tier >= 2 ? gold : 0xd49b3b, s > 0 ? 1.05 : .88, tier >= 2 ? .55 : .2);
      // Secondary lower wing tier!
      this.polygon([
        [0, .32 + h * .55, -.08], [s * .58, .32 + h * .85, -.20],
        [s * .58, .32 + h * .65, .18], [0, .22 + h * .55, .16],
      ], 0x9c6533, s > 0 ? .95 : .78);
    }
    if (tier >= 1) {
      // Reflecting ceremonial pool in forecourt.
      this.plane(0, .062, .56, .62, .16, lagoon, .45);
    }
    if (tier >= 2) {
      // Golden ceremonial pinnacle spire!
      this.round(0, .32 + h, -.08, .05, .36, .01, gold, 6, .95);
    }
    if (tier >= 3) {
      // Twin glowing eco-pavilion beacons flanking the steps!
      for (const sx of [-.52, .52]) {
        this.box(sx, .18, .38, .16, .26, .16, white);
        this.dome(sx, .44, .38, .10, .10, gold, 6, .9);
      }
    }
    this.tree(-.58, -.54, .74, 0);
    this.tree(.58, -.54, .74, 2);
    this.tierPlaza(tier);
  }

  // 22. Batam Tech Hub (P): Nongsa Digital Park cantilevered tropical-modern campus + data dome!
  batamTech(tier: number) {
    this.lotPad(tier, 0x8cc26c);
    const h = .38 + tier * .12;
    // Sleek white cantilevered studio wings around a warm timber courtyard deck.
    this.box(0, .058, .04, 1.16, .06, .96, 0xc2864f);
    this.box(-.28, .118, -.16, .58, h, .68, white);
    this.box(.26, .118, .12, .62, h * .82, .52, 0x3b8ea8);
    // Glowing cyan/warm creative studio strip windows.
    this.box(-.28, .22, .185, .48, .12, .02, cyanGlow, .88);
    this.box(.26, .20, .385, .50, .12, .02, warm, .90);
    // Sweeping overhanging tropical sun-visor roof!
    this.box(-.28, .118 + h, -.16, .72, .055, .82, 0x267c7d);
    // Iconic white satellite / digital-hub dome on roof!
    this.dome(.34, .118 + h * .82, .12, .18, .16, white, 8, .35);
    if (tier >= 1) this.palm(-.56, .058, .50, .42);
    if (tier >= 2) {
      this.box(-.28, .118 + h + .055, -.16, .54, .04, .60, emerald); // Green roof
      this.box(.34, .118 + h * .82 + .16, .12, .03, .16, .03, cyanGlow, .95);
    }
    if (tier >= 3) {
      this.box(-.28, .118 + h + .01, .25, .72, .035, .03, gold, .9);
      this.palm(.56, .058, -.48, .44);
    }
    this.tierPlaza(tier);
  }

  // 23. Batam Freeport (C): bonded customs warehouses + gantry gate arch + coastal quay crane!
  batamFreeport(tier: number) {
    this.lotPad(tier, 0x9aa8ad);
    // Water strip along front edge.
    this.plane(0, .060, .48, 1.40, .34, ocean);
    const h = .32 + tier * .08;
    // Twin bonded-zone customs warehouses with teal & orange stripes.
    this.box(-.30, .058, -.22, .62, h, .62, white);
    this.box(-.30, .058 + h - .06, .095, .64, .06, .02, 0x1a9992, .85);
    this.box(.34, .058, -.22, .56, h * .88, .62, 0xdbe3e6);
    this.box(.34, .058 + h * .88 - .06, .095, .58, .06, .02, ochre, .85);
    // Customs gantry gate arch between warehouses!
    this.box(.02, .058, .14, .12, .30, .08, slate);
    this.box(.02, .32, .14, .34, .07, .10, gold, .9);
    // Coastal quay crane + export containers!
    this.box(-.48, .058, .28, .06, .58 + tier * .12, .06, ochre);
    this.box(-.30, .60 + tier * .12, .28, .44, .05, .08, gold);
    this.box(.24, .058, .26, .26, .12, .14, crimson);
    if (tier >= 1) this.box(.24, .178, .26, .26, .12, .14, 0x1e8ec9);
    if (tier >= 2) this.jukung(.32, .060, .54, .54, .18, tile, white, false);
    if (tier >= 3) this.box(-.30, .058 + h, -.22, .66, .05, .66, gold, .75);
    this.tierPlaza(tier, true);
  }

  // 24. Bandung Tech Hub (P): distinctive circular/hexagonal glass-ring innovation pavilion!
  bandungTech(tier: number) {
    this.lotPad(tier, 0x8cc16e);
    const h = .36 + tier * .14;
    // Iconic circular-hexagonal glass innovation ring!
    this.round(0, .058, 0, .58, h, .58, 0x3b869e, 8);
    this.round(0, .14, 0, .60, .12, .60, cyanGlow, 8, .78);
    if (tier >= 2) this.round(0, .34, 0, .60, .10, .60, warm, 8, .82);
    // Sweeping white cantilevered visor ring & sunken central green atrium!
    this.round(0, .058 + h, 0, .66, .06, .66, white, 8);
    this.round(0, .058 + h + .06, 0, .34, .03, .34, emerald, 8);
    if (tier >= 1) {
      // Rooftop upper glass lab pavilion!
      this.round(0, .058 + h + .09, 0, .28, .18, .24, 0x52c4d9, 8, .75);
      this.round(0, .058 + h + .27, 0, .32, .04, .32, tile, 8);
    }
    if (tier >= 2) {
      // Tech innovation antenna mast.
      this.round(0, .058 + h + .31, 0, .025, .24, .01, white, 5);
      this.box(0, .058 + h + .55, 0, .06, .06, .06, cyanGlow, 1);
    }
    if (tier >= 3) {
      this.round(0, .058 + h + .01, 0, .68, .035, .68, gold, 8, .75);
    }
    this.tree(-.58, -.54, .70, 0);
    this.tree(.58, .54, .66, 2);
    this.tierPlaza(tier);
  }

  // 25. BRIN Serpong (P): iconic white geodesic nuclear/science research reactor dome + lab wing!
  brinSerpong(tier: number) {
    this.lotPad(tier, 0x89be72);
    // Iconic white ribbed geodesic science reactor dome!
    const dh = .46 + tier * .10;
    this.round(-.22, .058, -.10, .38, .18, .38, white, 10);
    this.dome(-.22, .238, -.10, .38, dh, 0xf2f7f7, 10);
    this.round(-.22, .238, -.10, .395, .045, .395, cyanGlow, 10, .88); // Glowing reactor collar!
    // Sleek laboratory wing beside the dome.
    this.box(.34, .058, .08, .54, .32 + tier * .10, .74, 0xdfe7eb);
    this.box(.34, .18, .455, .44, .11, .018, 0x3ba6bd, .85);
    this.box(.34, .38 + tier * .10, .08, .58, .045, .78, 0x2a6985);
    // Tall white atmospheric/comms research mast.
    this.round(-.54, .058, -.50, .026, .68 + tier * .14, .012, white, 5);
    this.box(-.54, .74 + tier * .14, -.50, .06, .06, .06, crimson, 1);
    if (tier >= 1) this.box(.34, .425 + tier * .10, .08, .40, .04, .48, 0x1b5c9e, .35); // Solar array
    if (tier >= 2) this.dome(-.22, .238 + dh, -.10, .10, .10, gold, 6, .9);
    if (tier >= 3) {
      // Second glass observatory lab annex!
      this.box(-.22, .058, .46, .42, .22, .28, 0x52c4d9, .78);
      this.box(-.22, .28, .46, .46, .04, .32, gold, .75);
    }
    this.tree(.58, -.54, .68, 1);
    this.tierPlaza(tier);
  }

  // 26. PENS Surabaya (P): bold blue-and-yellow engineering campus with elevated skybridge & radar dish!
  pensSurabaya(tier: number) {
    this.lotPad(tier, 0x9ac478);
    const h = .44 + tier * .14;
    // Twin bold cobalt-blue & sunshine-yellow engineering blocks!
    this.box(-.36, .058, -.06, .46, h, .84, 0x245d96);
    this.box(.36, .058, -.06, .46, h * .88, .84, cream);
    // Bold yellow PENS fascia stripes.
    this.box(-.36, .058 + h - .08, .365, .48, .08, .02, gold, .88);
    this.box(.36, .058 + h * .88 - .08, .365, .48, .08, .02, 0x245d96, .55);
    // Elevated glass skybridge linking the two lab wings!
    this.box(0, .28 + tier * .06, -.06, .42, .16, .28, cyanGlow, .88);
    this.box(0, .44 + tier * .06, -.06, .44, .035, .30, gold, .5);
    // Glowing lab windows.
    this.box(-.36, .18, .365, .34, .12, .016, warm, .9);
    this.box(.36, .18, .365, .34, .12, .016, warm, .9);
    // Rooftop robotics radar / parabolic dish!
    this.round(-.36, .058 + h, -.18, .03, .14, .02, steel, 5);
    this.round(-.36, .058 + h + .14, -.18, .15, .06, .04, white, 8, .4);
    if (tier >= 1) this.box(0, .058, .36, .26, .06, .24, gold); // Robotics court pad
    if (tier >= 2) this.dome(.36, .058 + h * .88, -.06, .16, .14, 0x245d96, 8, .55);
    if (tier >= 3) this.box(-.36, .058 + h, -.06, .50, .04, .88, gold, .85);
    this.tree(.58, .56, .62, 0);
    this.tierPlaza(tier);
  }

  // 27. Universitas Airlangga (P): royal-blue & gold stepped Javanese-modern towered rectorate!
  unair(tier: number) {
    this.lotPad(tier, 0x8dc26e);
    const h = .42 + tier * .12;
    // Wide academic wings in cream & UNAIR royal blue.
    this.box(0, .058, -.12, 1.22, h * .75, .64, white);
    this.windows(.18, 1.22, .64, 0, 0x1e4c7a, 4);
    this.roof(0, .058 + h * .75, -.12, 1.28, .70, .14, 0x1d548f);
    // Grand central towered rectorate with pillared front portico & pyramidal blue roof!
    this.box(0, .058, -.02, .54, h + .24, .56, 0x1d548f);
    this.box(0, .058, .28, .44, .26, .16, white);
    for (const sx of [-.18, -.06, .06, .18]) this.box(sx, .058, .36, .035, .24, .035, cream);
    this.box(0, .28, .27, .34, .12, .02, warm, .90);
    // Tiered pyramidal blue-and-gold Javanese crown!
    this.roof(0, .058 + h + .24, -.02, .64, .64, .20, 0x1a487a);
    this.box(0, .058 + h + .22, -.02, .58, .045, .60, gold, .85);
    if (tier >= 1) this.round(0, .058 + h + .44, -.02, .035, .16, .01, gold, 6, .95);
    if (tier >= 2) {
      // Ceremonial fountain plaza in front!
      this.round(0, .058, .52, .18, .04, .18, white, 8);
      this.round(0, .098, .52, .13, .02, .13, lagoon, 8, .5);
    }
    if (tier >= 3) {
      this.box(0, .058 + h * .75 - .02, -.12, 1.26, .035, .68, gold, .75);
    }
    this.tree(-.58, .54, .68, 0);
    this.tree(.58, .54, .68, 1);
    this.tierPlaza(tier);
  }

  // 28. Universitas Hasanuddin (P): iconic white sculptural terraced-pyramid concrete rectorate!
  unhas(tier: number) {
    this.lotPad(tier, 0x8dc26e);
    // Dramatic stepped inverted-terrace / terraced-pyramid Unhas rectorate!
    const steps = 3 + tier;
    let curY = .058;
    for (let i = 0; i < steps; i++) {
      const shrink = i * .16;
      const w = Math.max(.36, 1.18 - shrink), d = Math.max(.34, .98 - shrink * .85);
      const sh = .16;
      this.box(0, curY, -.04, w, sh, d, i % 2 === 0 ? white : 0xece4d0);
      // Deep vertical sun-breaker colonnade band glowing warm underneath!
      this.box(0, curY + .03, -.04 + d / 2 + .005, w * .82, .09, .014, i % 2 ? warm : 0x2a5a70, i % 2 ? .88 : .35);
      this.box(0, curY + sh, -.04, w + .06, .032, d + .06, i === steps - 1 ? tile : cream);
      curY += sh + .032;
    }
    // Wide ceremonial staircase approaching front entrance.
    this.box(0, .058, .50, .44, .10, .18, cream);
    if (tier >= 1) this.roof(0, curY, -.04, .48, .44, .16, crimson);
    if (tier >= 2) this.round(0, curY + .16, -.04, .03, .18, .01, gold, 6, .95);
    if (tier >= 3) {
      this.box(0, curY - .03, -.04, .54, .04, .50, gold, .88);
      this.palm(-.58, .058, .50, .42);
      this.palm(.58, .058, .50, .42);
    }
    this.tree(-.58, -.54, .70, 2);
    this.tierPlaza(tier);
  }

  // 29. Universitas Indonesia (P): iconic bright yellow-gold Balairung/Rectorate beside Danau Kenanga lake!
  uiDepok(tier: number) {
    this.lotPad(tier, 0x82bb68);
    // Serene turquoise Danau Kenanga campus lake along front right + arched wooden bridge!
    this.plane(.18, .060, .40, 1.02, .48, lagoon, .18);
    this.box(-.06, .072, .40, .18, .045, .50, wood);
    // Iconic bright UI Yellow-Gold tiered Rectorate & Balairung tower!
    const h = .54 + tier * .16;
    this.box(-.16, .058, -.20, .86, .34, .64, cream);
    this.box(-.16, .398, -.20, .62, h, .52, 0xf2c63d); // Unmistakable UI Yellow!
    for (let i = 0; i < 2 + tier; i++) {
      this.box(-.16, .45 + i * .18, .065, .48, .08, .016, i % 2 ? warm : 0x26546c, i % 2 ? .92 : .35);
    }
    // Sweeping Javanese-modern tiered roof crown!
    const top = .398 + h;
    this.roof(-.16, top, -.20, .74, .64, .18, tile);
    this.box(-.16, top - .02, -.20, .68, .04, .58, gold, .8);
    if (tier >= 1) {
      // Lakeside amphitheater / Balairung wing!
      this.box(.42, .058, -.22, .38, .32, .50, 0xf2c63d);
      this.roof(.42, .378, -.22, .44, .56, .14, tile);
    }
    if (tier >= 2) {
      this.round(-.16, top + .18, -.20, .035, .18, .01, gold, 6, .95);
      this.lantern(-.06, .118, .58, .12, warm);
    }
    if (tier >= 3) {
      // Glowing lakeside pavilion on the water!
      this.box(.46, .062, .42, .26, .16, .26, white);
      this.roof(.46, .222, .42, .32, .32, .10, gold);
    }
    this.tree(-.58, .48, .76, 0);
    this.tree(-.58, -.54, .72, 1);
    this.tierPlaza(tier, true);
  }

  // 30. Universitas Gadjah Mada (P): grand symmetrical neoclassical-Javanese Balairung palace!
  ugmBalairung(tier: number) {
    this.lotPad(tier, 0x8bc06c);
    const h = .36 + tier * .10;
    // Symmetrical grand cream-stone Balairung colonnade palace!
    this.box(0, .058, -.10, 1.28, h, .68, cream);
    // Stately white colonnade columns along the entire front!
    for (let i = -3; i <= 3; i++) {
      this.box(i * .18, .058, .25, .042, h, .042, white);
    }
    this.box(0, .14, .235, 1.10, .14, .016, warm, .88); // Glowing shaded colonnade gallery!
    // Sweeping grand double-tiered Javanese joglo-limasan terracotta roof!
    this.roof(0, .058 + h, -.10, 1.36, .78, .20, tile);
    this.roof(0, .058 + h + .16, -.10, .74, .48, .22, 0xa83e2b);
    // Ceremonial front portico steps.
    this.box(0, .058, .36, .46, .09, .18, white);
    if (tier >= 1) {
      // Grand central pediment & golden Javanese crown ridge.
      this.gable(0, .058 + h, .24, .52, .22, .16, cream);
      this.box(0, .058 + h + .38, -.10, .28, .05, .05, gold, .85);
    }
    if (tier >= 2) {
      // Flanking curved ceremonial terrace wings.
      for (const sx of [-.52, .52]) {
        this.box(sx, .058, .32, .24, .22, .22, cream);
        this.roof(sx, .278, .32, .28, .26, .09, tile);
      }
    }
    if (tier >= 3) {
      this.box(0, .058 + h - .02, -.10, 1.30, .035, .72, gold, .75);
      this.round(0, .058, .54, .15, .04, .15, white, 8);
    }
    this.tree(-.58, -.54, .82, 0);
    this.tree(.58, -.54, .82, 2);
    this.tierPlaza(tier);
  }

  // 31. Institut Teknologi Bandung (P): Henri Maclaine Pont's iconic sweeping double-curved Aula Barat roofs!
  itbAula(tier: number) {
    this.lotPad(tier, 0x86be69);
    // Symmetrical stone-and-timber arched gallery base.
    const h = .30 + tier * .06;
    this.box(0, .058, -.08, 1.18, h, .74, 0xd8c8a8);
    // Warm glowing arched veranda bays underneath the deep overhanging eaves.
    for (let i = -2; i <= 2; i++) {
      this.box(i * .22, .10, .295, .14, .18, .02, warm, .90);
      this.box(i * .22 - .10, .058, .30, .04, h, .04, 0x6f4a32);
    }
    // Iconic Maclaine Pont soaring parabolic Indo-European shingled roofs (double-tiered curved hulls)!
    const drawCurvedRoof = (cx: number, y0: number, w: number, d: number, rise: number, col: number) => {
      const segs = 6;
      for (const s of [-1, 1]) {
        for (let j = 0; j < segs; j++) {
          const t0 = j / segs, t1 = (j + 1) / segs;
          const x0 = cx - w / 2 + t0 * w, x1 = cx - w / 2 + t1 * w;
          const arch = (t: number) => Math.sin(t * Math.PI);
          const r0 = y0 + rise * (.45 + .55 * arch(t0)), r1 = y0 + rise * (.45 + .55 * arch(t1));
          const e0 = y0 + rise * .12 * (1 - arch(t0)), e1 = y0 + rise * .12 * (1 - arch(t1));
          this.polygon([[x0, r0, -.08], [x1, r1, -.08], [x1, e1, -.08 + s * d / 2], [x0, e0, -.08 + s * d / 2]],
            col, s > 0 ? 1.05 : .74);
        }
      }
    };
    drawCurvedRoof(0, .058 + h, 1.32, .94, .34, 0x5c4234);
    drawCurvedRoof(0, .058 + h + .22, .94, .58, .32, 0x453126);
    if (tier >= 1) {
      // Iconic symmetrical front lawn pathway & royal palms!
      this.plane(0, .060, .48, .22, .42, cream);
      this.palm(-.42, .058, .50, .40);
      this.palm(.42, .058, .50, .40);
    }
    if (tier >= 2) {
      // Flanking Aula Timur curved pavilion wing!
      this.box(0, .058 + h + .52, -.08, .52, .04, .05, gold, .85);
      for (const sx of [-.50, .50]) this.lantern(sx, .058, .44, .20, warm);
    }
    if (tier >= 3) {
      // Glowing heritage arch cornice & twin golden finials!
      for (const sx of [-.24, .24]) this.round(sx, .058 + h + .54, -.08, .025, .14, .008, gold, 5, .95);
      this.box(0, .058 + h, -.08, 1.24, .03, .78, gold, .65);
    }
    this.tree(-.58, -.56, .68, 0);
    this.tree(.58, -.56, .68, 1);
    this.tierPlaza(tier);
  }

  // =========================================================================
  // RESIDENTIAL ASSETS
  // =========================================================================
  // 32. Kampung Code (P): Mangunwijaya's colorful stepped A-frame stilt houses on stone riverbank!
  kampungCode(tier: number) {
    this.lotPad(tier, 0x7eb869);
    // Turquoise Code river channel along front edge + stone stepped embankment!
    this.plane(0, .060, .50, 1.40, .36, lagoon, .18);
    this.box(0, .058, .12, 1.36, .14, .44, 0x9b968a); // Stone river embankment
    this.box(0, .058, -.32, 1.36, .26, .62, 0x7ca666); // Upper terrace
    // Footbridge across the river!
    this.box(.04, .11, .48, .20, .04, .42, ochre);
    // Mangunwijaya's iconic colorful stepped A-frame stilt houses!
    const houses: [number, number, number, number, number][] = [
      [-.44, .20, .14, 0xe89c48, tile],
      [.02, .20, .14, 0x4fb8b0, 0x265c73],
      [.44, .20, .14, 0xf2d096, crimson],
      [-.30, .32, -.30, 0xeb6e52, ochre],
      [.24, .32, -.30, 0xf7e3b5, emerald],
    ];
    const count = Math.min(houses.length, 3 + tier);
    for (let i = 0; i < count; i++) {
      const [hx, hy, hz, wall, rf] = houses[i];
      this.box(hx, hy, hz, .34, .24 + tier * .04, .28, wall);
      this.gable(hx, hy + .24 + tier * .04, hz, .40, .34, .20, rf);
      this.box(hx, hy + .09, hz + .145, .14, .09, .016, warm, .9);
    }
    if (tier >= 2) {
      // Iconic colorful community mural hall at upper crest!
      this.box(-.04, .32, -.48, .50, .28, .24, gold);
      this.gable(-.04, .60, -.48, .58, .30, .18, crimson);
    }
    if (tier >= 3) {
      for (const lx of [-.48, 0, .48]) this.lantern(lx, .20, .32, .14, gold);
    }
    this.tree(.58, -.54, .62, 1);
  }

  // 33. Kampung Pelangi Semarang (P): stepped hillside packed with vivid RAINBOW roofs & zig-zag stairs!
  kampungPelangi(tier: number) {
    this.lotPad(tier, 0x7cb565);
    // 3 green stepped hillside terraces climbing toward the back!
    this.box(0, .058, .08, 1.36, .12, .96, 0x75b05f);
    this.box(0, .178, -.16, 1.32, .16, .68, 0x67a354);
    this.box(0, .338, -.38, 1.24, .18, .40, 0x5c964b);
    // Iconic colorful rainbow staircase climbing the middle of the hill!
    const stairColors = [crimson, ochre, gold, emerald, 0x299ad6, 0x8b5cf6];
    for (let i = 0; i < 6; i++) {
      this.box(0, .06 + i * .078, .52 - i * .16, .18, .07, .16, stairColors[i], .25);
    }
    // Packed cluster of vivid rainbow miniature houses across the 3 hillside terraces!
    const cottages: [number, number, number, number, number][] = [
      [-.44, .178, .34, 0xffe49e, crimson],
      [.44, .178, .34, 0xa8f0e4, 0x8b5cf6],
      [-.42, .338, -.02, 0xffc2d1, 0x1e8ec9],
      [.42, .338, -.02, 0xc7f2a4, 0xf27d24],
      [-.36, .518, -.38, 0xf5d4ff, emerald],
      [.36, .518, -.38, 0xfff1a6, 0xe8437f],
      [-.02, .518, -.46, 0xb8ecff, gold],
      [.46, .178, .06, 0xffd59e, 0x20a896],
    ];
    const shown = tier === 0 ? 6 : tier === 1 ? 7 : 8;
    for (let i = 0; i < shown; i++) {
      const [cx, cy, cz, wall, rf] = cottages[i];
      const ch = .18 + (i % 2) * .04 + tier * .025;
      this.box(cx, cy, cz, .30, ch, .26, wall);
      this.gable(cx, cy + ch, cz, .35, .30, .14, rf);
      this.box(cx, cy + .06, cz + .135, .11, .07, .016, warm, .90);
    }
    if (tier >= 1) {
      // Rainbow entrance welcome arch at foot of stairs!
      for (const sx of [-.18, .18]) this.box(sx, .058, .62, .035, .26, .035, crimson);
      this.box(0, .30, .62, .44, .065, .04, gold, .92);
    }
    if (tier >= 2) {
      for (const lx of [-.48, .48]) this.lantern(lx, .18, .54, .16, warm);
    }
    if (tier >= 3) {
      // Festive illuminated summit pavilion at the hill crest!
      this.box(0, .518 + .24, -.46, .24, .04, .24, gold, .85);
      this.lantern(-.32, .52, -.24, .15, gold);
      this.lantern(.32, .52, -.24, .15, gold);
    }
  }

  // 34. Kampung Pesisir (C): turquoise sea with 3 stilt houses, plank boardwalks & fishing perahu!
  kampungPesisir(tier: number) {
    this.lotPad(tier, ocean);
    // Wooden boardwalks (titian) on stilts over the sea!
    this.box(0, .12, .06, 1.18, .035, .14, wood);
    this.box(-.22, .12, -.14, .14, .035, .74, wood);
    for (const px of [-.52, -.22, .22, .52]) this.box(px, .058, .06, .035, .08, .035, 0x5c3720);
    // 3 wooden stilt houses with steep pitched roofs & warm porch glow!
    const huts: [number, number, number, number][] = [
      [-.36, -.28, .40, tile],
      [.32, -.22, .38, 0x26828e],
      [-.36, .34, .34, ochre],
    ];
    for (let i = 0; i < huts.length; i++) {
      const [hx, hz, w, rf] = huts[i];
      for (const dx of [-w * .38, w * .38]) for (const dz of [-.14, .14]) {
        this.box(hx + dx, .058, hz + dz, .03, .12, .03, 0x5c3720);
      }
      this.box(hx, .16, hz, w, .24 + tier * .04, .34, 0xd4a472);
      this.gable(hx, .40 + tier * .04, hz, w + .08, .40, .16, rf);
      this.box(hx, .22, hz + .175, .14, .10, .018, warm, .94);
    }
    // Moored wooden fishing perahu!
    this.jukung(.34, .058, .38, .50, .17, lagoon, 0, false);
    if (tier >= 1) this.lantern(0, .155, .12, .16, warm);
    if (tier >= 2) {
      this.jukung(.34, .058, .56, .42, .15, ochre, crimson, false);
      this.palm(.56, .058, -.50, .38);
    }
    if (tier >= 3) {
      this.box(0, .16, -.44, .36, .26, .26, cream);
      this.roof(0, .42, -.44, .44, .34, .14, gold);
    }
  }

  // 35. Rusun Tanah Abang (P): walk-up public flats with open corridors, colorful HANGING LAUNDRY & ground stalls!
  rusunAbang(tier: number) {
    this.lotPad(tier, 0xd6d2c2);
    const floors = 4 + tier;
    const h = floors * .24 + .10;
    // Main cream & terracotta walk-up block.
    this.box(0, .058, -.08, 1.16, h, .72, cream);
    // Exterior concrete stairwell core on the left!
    this.box(-.56, .058, .08, .22, h + .10, .34, concrete);
    this.box(-.56, .22, .255, .10, h - .20, .018, warm, .75);
    // Open recessed corridors & colorful HANGING LAUNDRY along every floor!
    const cloth = [crimson, 0x2496d4, gold, 0xec6298, emerald];
    for (let f = 1; f < floors; f++) {
      const fy = .10 + f * .24;
      this.box(.06, fy, .285, .96, .065, .04, 0x45586b); // Recessed corridor shadow
      this.box(.06, fy - .02, .31, .98, .035, .02, tile); // Corridor concrete railing
      // Tiny colorful laundry hanging over the balcony railings!
      for (let k = 0; k < 4; k++) {
        this.box(-.28 + k * .24, fy + .015, .325, .08, .065, .014, cloth[(f + k) % 5]);
      }
      this.box(.06, fy + .04, .275, .76, .05, .012, warm, .82); // Warm lit corridor!
    }
    // Ground-floor lively warung stalls!
    this.awning(.06, .22, .34, .92, .18, emerald, white, 5);
    // Green corrugated roof + rooftop blue water tanks!
    this.gable(0, .058 + h, -.08, 1.24, .80, .14, 0x2a886b);
    this.round(.36, .058 + h + .10, -.08, .09, .14, .09, 0x1e88d4, 7);
    if (tier >= 1) this.round(.18, .058 + h + .10, -.08, .09, .14, .09, 0x1e88d4, 7);
    if (tier >= 2) {
      // Community rooftop garden terrace & warm corridor string lights.
      this.box(-.16, .058 + h + .12, -.08, .44, .05, .36, emerald);
      this.gerobak(.44, .058, .50, tile);
    }
    if (tier >= 3) {
      this.box(0, .058 + h - .02, -.08, 1.20, .035, .76, gold, .75);
    }
    this.tree(.58, -.52, .64, 1);
    this.tierPlaza(tier);
  }

  // 36. Rusun Pasar Rumput (P): modern TOD twin high-rise rusun towers on a 2-story bustling market podium!
  rusunRumput(tier: number) {
    this.lotPad(tier, 0xd8d5c8);
    // 2-story traditional market podium (Pasar Rumput!) with bright awnings.
    this.box(0, .058, 0, 1.26, .34, 1.04, cream);
    this.awning(0, .24, .56, 1.12, .16, ochre, white, 7);
    this.box(0, .10, .525, .96, .12, .018, warm, .88);
    // Twin clean modern high-rise residential towers with emerald/ochre accent balconies!
    const floors = 5 + tier * 2;
    const h = floors * .20;
    for (const sx of [-.34, .34]) {
      this.box(sx, .398, -.06, .48, h, .62, white);
      for (let f = 0; f < floors; f++) {
        const fy = .45 + f * .20;
        this.box(sx, fy, .255, .40, .065, .02, f % 2 ? warm : 0x2b6980, f % 2 ? .88 : .35);
        this.box(sx, fy - .03, .27, .44, .028, .02, sx < 0 ? emerald : ochre);
      }
      this.box(sx, .398 + h, -.06, .52, .05, .66, 0x2b7a78);
      this.round(sx, .398 + h + .05, -.16, .08, .12, .08, 0x1e88d4, 6);
    }
    if (tier >= 1) this.box(0, .398, .22, .38, .05, .36, emerald); // Podium playground
    if (tier >= 2) {
      // Sky-garden connector bridge between the twin rusun towers!
      this.box(0, .398 + h * .65, -.06, .32, .14, .34, emerald);
      this.box(0, .398 + h * .65 + .04, .115, .24, .07, .018, warm, .9);
    }
    if (tier >= 3) {
      for (const sx of [-.34, .34]) {
        this.box(sx, .398 + h + .05, -.06, .42, .035, .54, emerald);
        this.box(sx, .398 + h + .02, .27, .52, .03, .025, gold, .65);
      }
    }
    this.tierPlaza(tier);
  }

  // 37. Rusun Pinggir Rel (C): dense trackside tenement block hugging an active railway & striped crossing gate!
  rusunRel(tier: number) {
    this.lotPad(tier, 0xbbb9b0);
    // Active railway track bed & steel rails along the front edge!
    this.box(0, .058, .50, 1.40, .035, .26, 0x706256);
    for (const rz of [.44, .56]) this.box(0, .093, rz, 1.40, .016, .02, steel);
    // Iconic red-and-white striped Indonesian railway crossing barrier (palang pintu)!
    this.box(-.54, .058, .32, .045, .20, .045, slate);
    this.box(-.30, .18, .32, .48, .028, .028, crimson);
    this.box(-.30, .18, .338, .24, .028, .012, white);
    this.box(-.54, .27, .32, .06, .06, .06, 0xff4538, .98); // Glowing rail signal!
    // Dense stepped trackside walk-up tenement block behind the rails!
    const floors = 4 + tier;
    const h = floors * .22;
    this.box(-.10, .058, -.20, 1.06, h, .68, 0xb8b2a2);
    this.box(.36, .058, -.16, .34, h * .72, .56, 0xd4a47c);
    const cloth = [crimson, gold, 0x2496d4, white];
    for (let f = 0; f < floors; f++) {
      const fy = .14 + f * .22;
      this.box(-.10, fy, .145, .92, .075, .02, f % 2 ? warm : 0x24495e, f % 2 ? .9 : .3);
      if (f > 0) this.box(-.34 + (f % 3) * .28, fy - .02, .165, .10, .06, .016, cloth[f % 4]);
    }
    this.gable(-.10, .058 + h, -.20, 1.12, .74, .12, 0x8f4d3b);
    if (tier >= 1) this.round(.24, .058 + h + .08, -.24, .09, .04, .02, white, 6); // Satellite dish
    if (tier >= 2) {
      // Pedestrian footbridge overpass over the tracks!
      for (const sx of [-.48, .48]) this.box(sx, .058, .34, .04, .32, .04, slate);
      this.box(0, .36, .34, 1.02, .06, .12, ochre, .45);
    }
    if (tier >= 3) this.box(-.10, .058 + h - .02, -.20, 1.10, .035, .72, gold, .75);
  }

  // 38. Kontrakan Cipinang: tight row of 4 mint-cream boarding rooms (petak) + porch awning + laundry + scooter!
  kontrakan(tier: number) {
    this.lotPad(tier, 0xd8d2ba);
    const floors = tier >= 2 ? 2 : 1;
    const h = .28 * floors + .08;
    // Long petak boarding row in signature mint-green & cream!
    this.box(0, .058, -.16, 1.24, h, .62, 0xa8d9be);
    this.gable(0, .058 + h, -.16, 1.30, .70, .16, tile);
    // 4 distinct individual petak doors + warm porch bulbs!
    const doors = [0x24829c, ochre, 0x3b7b96, tile];
    for (let i = 0; i < 4; i++) {
      const dx = -.45 + i * .30;
      this.box(dx, .058, .155, .12, .18, .02, doors[i]);
      this.box(dx + .09, .14, .155, .07, .07, .018, warm, .88);
      if (floors > 1) this.box(dx, .38, .155, .16, .09, .018, warm, .88);
    }
    // Shared corrugated front porch awning + blue water drum!
    this.box(0, .28, .26, 1.26, .035, .24, 0x628091);
    this.round(-.56, .058, .32, .06, .11, .06, 0x1e88d4, 6);
    // Clothesline rack with hanging laundry out front!
    this.box(.26, .14, .48, .32, .02, .02, steel);
    for (let k = 0; k < 3; k++) this.box(.16 + k * .10, .09, .48, .065, .07, .016, [crimson, gold, white][k]);
    if (tier >= 1) {
      // Parked scooter + corner warung bench.
      this.box(-.22, .058, .48, .18, .09, .07, crimson);
      this.box(-.22, .14, .48, .06, .05, .06, slate);
    }
    if (tier >= 2) {
      // Exterior steel staircase up to 2nd floor!
      this.box(.58, .058, .24, .12, .32, .22, slate);
    }
    if (tier >= 3) {
      this.box(0, .058 + h - .02, -.16, 1.28, .032, .66, gold, .7);
    }
    this.tree(-.58, -.54, .66, 2);
    this.tierPlaza(tier);
  }

  // 39. Perumahan Bekasi: paired suburban Type-36 minimalist homes with carports, fences & mango tree!
  perumahanBekasi(tier: number) {
    this.lotPad(tier, 0x8cc26d);
    for (const sx of [-.34, .34]) {
      const twoStory = tier >= 2 && sx < 0 || tier >= 3;
      const h = twoStory ? .54 : .32;
      this.box(sx, .058, -.12, .56, h, .62, sx < 0 ? cream : 0xf5c894);
      this.roof(sx, .058 + h, -.12, .64, .70, .18, sx < 0 ? tile : 0xa84832);
      // Warm windows & front porch door.
      this.box(sx - .10, .14, .195, .16, .12, .018, warm, .88);
      if (twoStory) this.box(sx, .40, .195, .36, .11, .018, warm, .90);
      // Characteristic suburban carport canopy!
      this.box(sx + .10, .24, .34, .26, .032, .26, slate);
      this.box(sx + .22, .058, .45, .024, .19, .024, slate);
    }
    // Low brick-and-iron suburban perimeter fence along front!
    this.box(0, .058, .58, 1.28, .08, .04, 0xb87654);
    if (tier >= 1) this.vehicle(-.24, .058, .38, 0x24829c, false, false, 1);
    if (tier >= 2) this.box(.34, .058, .38, .28, .03, .28, 0xd8c49a); // Tiled patio
    if (tier >= 3) {
      for (const sx of [-.34, .34]) this.box(sx, .60, -.12, .60, .032, .66, gold, .75);
    }
    this.tree(-.58, -.54, .76, 3);
    this.tierPlaza(tier);
  }

  // 40. Komplek Cibubur: iconic arched gated cluster entrance (Gerbang Komplek) + paired modern gabled homes!
  komplekCibubur(tier: number) {
    this.lotPad(tier, 0x89c26b);
    // Paved estate driveway leading through the front gate.
    this.plane(0, .060, .18, .28, .92, 0xc7c2b0);
    // Iconic arched gated-cluster entrance gatehouse (Gerbang Komplek) with boom barrier!
    for (const sx of [-.24, .24]) this.box(sx, .058, .54, .12, .32 + tier * .04, .12, cream);
    this.box(0, .34 + tier * .04, .54, .68, .09, .14, tier >= 2 ? gold : 0x2a6978, tier >= 2 ? .7 : .3);
    this.box(0, .15, .54, .36, .024, .024, crimson); // Boom barrier!
    // Two crisp modern gabled cluster houses behind the gate!
    for (const sx of [-.38, .38]) {
      const h = .36 + tier * .10;
      this.box(sx, .058, -.16, .50, h, .62, white);
      this.gable(sx, .058 + h, -.16, .56, .68, .18, 0x455a6e);
      this.box(sx, .16, .155, .34, .12, .018, warm, .90);
      if (tier >= 1) this.box(sx, .34, .155, .32, .10, .018, 0x5bc2d6, .75);
    }
    if (tier >= 2) {
      // Clubhouse garden pergola in center back!
      this.box(0, .058, -.50, .30, .24, .22, wood);
      this.roof(0, .298, -.50, .36, .28, .10, tile);
    }
    if (tier >= 3) {
      this.box(0, .48, .54, .52, .06, .06, gold, .95);
    }
    this.tree(-.58, .50, .64, 0);
    this.tree(.58, .50, .64, 1);
    this.tierPlaza(tier);
  }

  // 41. Kemang Townhouse: sleek 3-story cantilevered modern tropical townhouses with warm teakwood slats!
  kemangTownhouse(tier: number) {
    this.lotPad(tier, 0x85bc6a);
    const floors = 2 + Math.min(2, tier);
    const h = floors * .24 + .12;
    // Sleek dark-charcoal & warm teak cantilevered townhouse volumes!
    this.box(-.22, .058, -.06, .66, h, .76, 0x454e59);
    this.box(.26, .058, -.02, .56, h * .86, .68, white);
    // Signature Kemang warm teakwood vertical louver screen!
    for (let i = 0; i < 4; i++) {
      this.box(-.42 + i * .12, .26, .335, .045, h - .22, .035, 0xa86434);
    }
    // Glowing floor-to-ceiling glass balconies!
    for (let f = 0; f < floors; f++) {
      const fy = .14 + f * .24;
      this.box(.26, fy, .33, .44, .14, .02, warm, .90);
      this.box(.26, fy - .02, .355, .48, .03, .05, 0x3b4856);
    }
    // Cantilevered flat overhanging modern roof slab!
    this.box(-.22, .058 + h, -.06, .78, .05, .88, 0x2f3945);
    if (tier >= 1) {
      // Glowing turquoise plunge pool in front courtyard!
      this.box(-.24, .058, .48, .48, .04, .22, white);
      this.plane(-.24, .102, .48, .40, .16, cyanGlow, .62);
    }
    if (tier >= 2) {
      // Rooftop sky-lounge garden & timber pergola!
      this.box(-.22, .058 + h + .05, -.06, .58, .04, .64, emerald);
      this.box(-.22, .058 + h + .22, -.06, .52, .03, .48, wood);
      for (const px of [-.44, 0]) this.box(px, .058 + h + .05, .14, .03, .17, .03, wood);
    }
    if (tier >= 3) {
      this.box(-.22, .058 + h + .01, .38, .78, .035, .03, gold, .9);
    }
    this.tree(.58, -.54, .70, 2);
    this.tierPlaza(tier);
  }

  // 42. Kota Baru Parahyangan (P): Sundanese-modern roundabout clock-arch monument + highland villas!
  parahyangan(tier: number) {
    this.lotPad(tier, 0x80bc6b);
    // Curved avenue & reflective highland pond!
    this.round(-.34, .058, .38, .28, .03, .28, 0xcfc9b4, 10);
    this.round(-.34, .088, .38, .20, .02, .20, lagoon, 10, .35);
    // Iconic Sundanese-modern sculpted clock/monument obelisk in roundabout!
    this.round(-.34, .108, .38, .075, .44 + tier * .12, .035, white, 6);
    this.box(-.34, .44 + tier * .10, .42, .07, .07, .02, gold, .95);
    // Pair of sunlit highland modern villas with wide overhanging dark-slate eaves!
    for (const [vx, vz, vw] of [[.26, -.20, .62], [-.32, -.30, .50]] as const) {
      const h = .32 + tier * .10;
      this.box(vx, .058, vz, vw, h, .52, cream);
      this.box(vx, .16, vz + .265, vw * .74, .12, .018, warm, .90);
      this.roof(vx, .058 + h, vz, vw + .16, .66, .16, 0x3b4d5e);
    }
    if (tier >= 1) this.tree(.58, .48, .76, 0);
    if (tier >= 2) this.box(.26, .058, .40, .34, .04, .28, 0xd8c9a8); // Lakeside terrace
    if (tier >= 3) {
      this.round(-.34, .55 + tier * .12, .38, .03, .14, .01, gold, 6, .95);
      this.box(.26, .058 + .32 + tier * .10, -.20, .68, .035, .56, gold, .75);
    }
    this.tree(-.58, -.56, .78, 1);
    this.tierPlaza(tier);
  }

  // 43. Pantai Indah Kapuk Residential: turquoise canal, private boat jetty, white speedboat & waterfront mansion!
  pikResidential(tier: number) {
    this.lotPad(tier, 0x8cc674);
    // Turquoise private residential canal along the front!
    this.plane(0, .060, .48, 1.40, .42, lagoon, .18);
    // Private wooden boat jetty + sleek white speedboat!
    this.box(-.38, .058, .42, .22, .08, .42, wood);
    this.box(.18, .062, .52, .44, .07, .16, white);
    this.box(.10, .132, .52, .20, .045, .13, 0x246b88, .5);
    // Grand white Mediterranean-modern waterfront mansion!
    const h = .38 + tier * .12;
    this.box(0, .058, -.20, 1.12, h, .68, white);
    this.box(0, .16, .145, .86, .14, .02, warm, .90);
    this.roof(0, .058 + h, -.20, 1.22, .78, .20, tile);
    // Glowing infinity pool on the waterfront terrace!
    this.box(.26, .058, .22, .48, .06, .18, cream);
    this.plane(.26, .122, .22, .40, .12, cyanGlow, .72);
    if (tier >= 1) {
      this.palm(-.56, .058, .12, .42);
      this.palm(.56, .058, .12, .38);
    }
    if (tier >= 2) {
      // Corner Mediterranean rotunda turret!
      this.round(-.46, .058, -.06, .20, h + .22, .20, white, 8);
      this.round(-.46, .058 + h + .22, -.06, .24, .18, .02, tile, 8);
    }
    if (tier >= 3) {
      this.box(0, .058 + h - .02, -.20, 1.16, .038, .72, gold, .82);
      this.lantern(-.38, .138, .60, .14, gold);
    }
  }

  // 44. Pondok Indah: grand Beverly-Hills-of-Jakarta neoclassical cream-and-gold mansion + fountain driveway!
  pondokIndah(tier: number) {
    this.lotPad(tier, 0x82be69);
    const h = .44 + tier * .12;
    // Grand symmetrical neoclassical mansion with twin protruding wings!
    this.box(0, .058, -.16, 1.18, h, .68, cream);
    for (const sx of [-.44, .44]) this.box(sx, .058, .02, .32, h * .92, .44, white);
    // Tall pillared grand portico entrance!
    for (const sx of [-.18, -.06, .06, .18]) this.box(sx, .058, .24, .038, h, .038, white);
    this.gable(0, .058 + h, .16, .48, .24, .16, white);
    // Chandelier-lit tall windows!
    this.box(0, .18, .185, .36, .18, .018, warm, .94);
    for (const sx of [-.44, .44]) this.box(sx, .18, .245, .20, .16, .018, warm, .92);
    this.roof(0, .058 + h, -.16, 1.26, .76, .20, 0x45586b);
    // Circular grand driveway with glowing marble fountain!
    this.round(0, .058, .48, .24, .035, .24, white, 10);
    this.round(0, .093, .48, .16, .022, .16, cyanGlow, 10, .65);
    if (tier >= 1) {
      // Manicured symmetrical cypress hedges!
      for (const sx of [-.52, .52]) this.round(sx, .058, .44, .09, .26, .04, 0x2d7d4d, 6);
    }
    if (tier >= 2) {
      // Grand central neoclassical cupola / belvedere dome!
      this.round(0, .058 + h + .14, -.16, .20, .14, .20, white, 8);
      this.dome(0, .058 + h + .28, -.16, .22, .18, gold, 8, .75);
    }
    if (tier >= 3) {
      // Gilded wrought-iron front estate pillars & cornice!
      this.box(0, .058 + h - .02, -.16, 1.22, .038, .72, gold, .85);
      for (const sx of [-.34, .34]) this.lantern(sx, .058, .62, .20, gold);
    }
    this.tierPlaza(tier);
  }

  // 45. Menteng: historic Dutch-Indies Indische heritage villa with steep limasan terracotta roof & shaded veranda!
  menteng(tier: number) {
    this.lotPad(tier, 0x7cb865);
    const h = .36 + tier * .10;
    // Deep shaded wrap-around veranda (beranda) with crisp white heritage columns!
    this.box(0, .058, -.06, 1.16, .08, .92, 0xd8c9a8);
    this.box(0, .138, -.10, .92, h, .72, white);
    for (const sx of [-.52, -.26, 0, .26, .52]) this.box(sx, .138, .36, .036, h, .036, white);
    // Iconic green louvered heritage shutters (krepyak) & warm glowing veranda doors!
    for (const sx of [-.30, .30]) {
      this.box(sx, .22, .265, .18, .16, .02, 0x226e4d);
      this.box(sx, .24, .278, .10, .11, .012, warm, .90);
    }
    this.box(0, .20, .265, .18, .20, .02, warm, .94);
    // Steep iconic Indische terracotta hipped/limasan roof with raised ridge vent!
    this.roof(0, .138 + h, -.06, 1.28, 1.04, .32, tile);
    this.roof(0, .138 + h + .22, -.06, .66, .48, .18, 0xa83e2b);
    if (tier >= 1) {
      // Classic Menteng heritage garden & tiled walkway.
      this.plane(0, .060, .52, .22, .30, 0xd8c9a8);
      this.tree(-.54, .48, .86, 0);
    }
    if (tier >= 2) {
      // Classic Indische side pavilion (paviliun) & wrought-iron front pillars!
      this.box(.46, .058, .44, .30, .22, .24, cream);
      this.roof(.46, .278, .44, .36, .30, .12, tile);
    }
    if (tier >= 3) {
      // Golden roof ridge & heritage globe lamps!
      this.box(0, .138 + h + .40, -.06, .34, .05, .05, gold, .88);
      for (const sx of [-.20, .20]) this.lantern(sx, .058, .62, .22, gold);
    }
    this.tree(.56, -.54, .92, 1);
    this.tierPlaza(tier);
  }

  // =========================================================================
  // INFRASTRUCTURE / UTILITY / TRANSPORT ASSETS
  // =========================================================================
  // 46. Sumur Kampung: stone well with pulley crossbar, bucket, gentong water jar & tiled shelter!
  sumurKampung(tier: number) {
    this.lotPad(tier, 0x8bc068);
    // Stone washing apron with spilled water puddle!
    this.round(0, .058, 0, .52, .025, .52, concrete, 10);
    // Circular stone well rim & turquoise water inside.
    this.round(0, .083, 0, .34, .30, .34, 0xd8d2c0, 10);
    this.round(0, .383, 0, .26, .026, .26, lagoon, 10, .35);
    // Wooden support posts, pulley crossbar & hanging bucket!
    for (const s of [-1, 1]) this.box(s * .29, .36, 0, .052, .44, .052, wood);
    this.box(0, .64, 0, .62, .035, .035, wood);
    this.box(0, .52, 0, .016, .12, .016, cream); // Rope
    this.round(0, .44, 0, .065, .08, .05, 0x3b7b96, 6); // Water bucket!
    // Steep village terracotta shelter roof + warm hanging lantern!
    this.roof(0, .79, 0, .92, .80, .28, tile);
    this.box(.18, .70, .14, .055, .07, .055, warm, .95);
    // Terracotta gentong water jar beside the well.
    this.round(.42, .083, .28, .09, .14, .06, 0xb85234, 7);
    if (tier >= 1) {
      // Elevated blue village clean-water reserve tank!
      this.box(-.46, .058, -.42, .22, .34, .22, slate);
      this.round(-.46, .40, -.42, .14, .18, .14, 0x1e88d4, 8);
    }
    if (tier >= 2) {
      // Tiled community pavilion bench & glowing garden lamps.
      this.box(.42, .083, -.32, .22, .09, .32, wood);
      this.person(.42, .17, -.32, ochre);
    }
    if (tier >= 3) {
      this.box(0, 1.07, 0, .34, .05, .05, gold, .88);
      this.box(0, .78, 0, .94, .03, .82, gold, .65);
    }
    this.tree(-.52, .48, .86, 1);
    this.tree(.52, -.46, 1.10, 3);
    this.tierPlaza(tier);
  }

  // 47. Gardu PLN: yellow-navy control house, heavy transformer banks with insulators & transmission pylon!
  garduPln(tier: number) {
    this.lotPad(tier, 0xb8bcb5);
    // Signature PLN yellow-and-navy substation control house!
    this.box(-.34, .058, -.26, .58, .36 + tier * .06, .52, 0x1e4c7a);
    this.box(-.34, .32 + tier * .06, .005, .58, .07, .02, gold, .92); // PLN yellow stripe!
    this.box(-.34, .16, .005, .36, .10, .016, cyanGlow, .88);
    // Heavy high-voltage transformer banks with cooling fins & white ceramic insulators!
    const banks = tier >= 1 ? 2 : 1;
    for (let i = 0; i < banks; i++) {
      const tx = .14 + i * .32;
      this.box(tx, .058, .22, .22, .24, .30, 0x586b7a);
      for (const iz of [.12, .22, .32]) this.round(tx, .30, iz, .024, .12, .014, white, 5, .4);
    }
    // Overhead busbar steel gantry frame!
    for (const gx of [-.02, .56]) this.box(gx, .058, .22, .035, .50, .035, steel);
    this.box(.27, .54, .22, .62, .04, .05, steel);
    // Tall lattice steel transmission pylon with angled cross-arms!
    const ph = 1.05 + tier * .22;
    this.round(.34, .058, -.32, .18, ph, .045, steel, 4);
    for (let i = 0; i < 2; i++) {
      const ay = .62 + i * .26 + tier * .10;
      this.box(.34, ay, -.32, .68 - i * .16, .045, .07, 0x627c91);
      for (const s of [-1, 1]) this.box(.34 + s * (.32 - i * .08), ay - .06, -.32, .024, .08, .024, cyanGlow, .85);
    }
    this.box(.34, .058 + ph, -.32, .06, .06, .06, 0xff5a45, 1);
    if (tier >= 2) {
      // Glowing cyan voltage indicator & second control bay.
      this.box(-.34, .058, .36, .34, .22, .26, slate);
      this.box(-.34, .18, .495, .24, .07, .016, gold, .95);
    }
    if (tier >= 3) {
      this.box(-.34, .42 + tier * .06, -.26, .62, .045, .56, gold, .85);
    }
    this.tierPlaza(tier, false, true);
  }

  // 48. Menara BTS: red-and-white banded steel tower, 3 diagonal GUY WIRES, white sector antennas & microwave dish!
  menaraBts(tier: number) {
    this.lotPad(tier, 0xa8be94);
    // Fenced concrete compound & green/grey equipment shelter cabin!
    this.box(-.36, .058, .34, .42, .24, .34, 0x5c7d72);
    this.box(-.36, .16, .515, .18, .08, .016, cyanGlow, .88);
    // Crisp RED-AND-WHITE alternating banded tapering steel lattice tower!
    const segs = 5 + tier;
    const segH = .24;
    let curY = .058;
    for (let i = 0; i < segs; i++) {
      const r0 = .18 - i * .018, r1 = Math.max(.032, r0 - .018);
      this.round(0, curY, -.06, r0, segH, r1, i % 2 === 0 ? crimson : white, 4);
      curY += segH;
    }
    // 3 taut diagonal GUY WIRES anchored to concrete blocks!
    const anchors: [number, number][] = [[-.58, -.54], [.58, -.54], [.44, .54]];
    const anchorY = curY * .72;
    for (const [ax, az] of anchors) {
      this.box(ax, .058, az, .12, .08, .12, concrete);
      this.polygon([
        [0, anchorY, -.06], [.02, anchorY, -.06],
        [ax + .02, .12, az], [ax, .12, az],
      ], slate, .9);
    }
    // White rectangular cellular sector antennas + mounted round microwave dish drum!
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3;
      this.box(Math.cos(a) * .12, curY - .22, -.06 + Math.sin(a) * .12, .05, .20, .035, white, .35);
    }
    this.box(.06, curY - .35, -.01, .12, .028, .028, slate); // Mount arm
    this.round(.10, curY - .38, .03, .095, .06, .095, white, 8, .3); // Microwave drum!
    // Bright flashing red aviation beacon at apex!
    this.round(0, curY, -.06, .025, .16, .01, white, 5);
    this.box(0, curY + .16, -.06, .068, .068, .068, 0xff4035, 1);
    if (tier >= 1) {
      // Second upper 5G antenna collar ring!
      this.round(0, curY - .10, -.06, .14, .035, .14, cyanGlow, 6, .9);
    }
    if (tier >= 2) {
      // Rooftop solar backup panels on shelter cabin!
      this.plane(-.36, .305, .34, .36, .26, 0x1b5c9e, .4);
    }
    if (tier >= 3) {
      this.round(0, curY - .30, -.06, .18, .035, .18, gold, 6, .88);
    }
    this.tierPlaza(tier, false, true);
  }

  // 49. Grid Nusantara (C): twin tall HVDC pylons with catenary cables + glowing cyan smart-grid dispatch dome!
  gridNusantara(tier: number) {
    this.lotPad(tier, 0x99a6ad);
    // Central futuristic cyan-glowing smart-grid dispatch dome!
    this.round(0, .058, 0, .36, .18, .36, navy, 10);
    this.dome(0, .238, 0, .34, .28 + tier * .06, 0x2e88a6, 10, .72);
    this.round(0, .238, 0, .37, .045, .37, cyanGlow, 10, .95);
    // Twin towering HVDC steel pylons on left & right!
    const ph = .96 + tier * .22;
    for (const sx of [-.52, .52]) {
      this.round(sx, .058, -.16, .14, ph, .035, steel, 4);
      this.box(sx, ph * .72, -.16, .34, .04, .06, 0x4b6a82);
      this.box(sx, .058 + ph, -.16, .055, .055, .055, cyanGlow, 1);
    }
    // Suspended catenary power lines bridging between the two pylons!
    const wy = ph * .72;
    this.polygon([[-.52, wy, -.16], [0, wy - .12, -.16], [0, wy - .10, -.16], [-.52, wy + .02, -.16]], cyanGlow, 1, .92);
    this.polygon([[.52, wy, -.16], [0, wy - .12, -.16], [0, wy - .10, -.16], [.52, wy + .02, -.16]], cyanGlow, 1, .92);
    // Gleaming battery-storage banks in front!
    for (const bx of [-.32, .32]) {
      this.box(bx, .058, .48, .40, .14, .20, white);
      this.box(bx, .13, .585, .30, .04, .016, cyanGlow, .92);
    }
    if (tier >= 2) this.round(0, .52 + tier * .06, 0, .04, .22, .01, gold, 6, .95);
    if (tier >= 3) this.round(0, .238, 0, .39, .035, .39, gold, 10, .9);
    this.tierPlaza(tier, false, true);
  }

  // 50. PDAM Cabang (C): iconic blue-and-white mushroom water tower + clean turquoise filtration basin!
  pdamCabang(tier: number) {
    this.lotPad(tier, 0x99bf88);
    // Elevated blue-and-white mushroom water tower on braced legs!
    const th = .62 + tier * .16;
    for (const [lx, lz] of [[-.14, -.14], [.14, -.14], [-.14, .14], [.14, .14]]) {
      this.box(-.30 + lx, .058, -.16 + lz, .04, th, .04, concrete);
    }
    this.round(-.30, .058 + th, -.16, .20, .16, .30, white, 10);
    this.round(-.30, .058 + th + .16, -.16, .30, .16, .30, 0x208dc4, 10);
    this.round(-.30, .058 + th + .32, -.16, .31, .10, .08, white, 10);
    // Rectangular turquoise clean-water settling filtration basin!
    this.box(.32, .058, .12, .56, .16, .84, concrete);
    this.plane(.32, .222, .12, .46, .74, 0x35c9d4, .45);
    // White pump house with blue pipe manifold.
    this.box(-.28, .058, .42, .48, .24, .30, white);
    this.box(-.28, .16, .575, .34, .08, .016, warm, .88);
    this.box(.04, .14, .34, .22, .05, .05, 0x208dc4);
    if (tier >= 1) this.roof(-.28, .298, .42, .54, .36, .10, 0x208dc4);
    if (tier >= 2) {
      // Second compact water tower!
      this.round(.32, .058, -.46, .16, .54 + tier * .10, .16, white, 8);
      this.round(.32, .36 + tier * .06, -.46, .17, .08, .17, lagoon, 8);
    }
    if (tier >= 3) this.round(-.30, .058 + th + .42, -.16, .04, .14, .01, gold, 6, .95);
    this.tree(-.58, -.54, .68, 0);
    this.tierPlaza(tier);
  }

  // 51. IPAL Kota: TWO circular open-top clarifier pools with rotating bridge arms + green digester dome!
  ipalKota(tier: number) {
    this.lotPad(tier, 0x8bb87a);
    // Two circular open-top clarifier basins with rotating scraper bridges!
    for (const [cx, cz] of [[-.32, .20], [.30, .24]] as const) {
      this.round(cx, .058, cz, .29, .14, .29, concrete, 12);
      this.round(cx, .20, cz, .24, .012, .24, 0x2ca89e, 12, .32);
      this.box(cx, .215, cz, .48, .028, .05, steel); // Rotating scraper bridge arm!
      this.round(cx, .215, cz, .05, .06, .05, ochre, 6);
    }
    // Cylindrical green-striped anaerobic biogas digester dome!
    const dh = .46 + tier * .14;
    this.round(-.26, .058, -.36, .24, dh, .24, white, 10);
    this.round(-.26, .058 + dh * .55, -.36, .25, .08, .25, emerald, 10);
    this.dome(-.26, .058 + dh, -.36, .25, .16, 0x278064, 10);
    // Compact lab & filtration control building.
    this.box(.34, .058, -.36, .44, .28 + tier * .08, .36, cream);
    this.box(.34, .18, -.175, .32, .09, .016, cyanGlow, .88);
    if (tier >= 1) this.roof(.34, .338 + tier * .08, -.36, .50, .42, .10, emerald);
    if (tier >= 2) this.round(-.26, .058 + dh + .16, -.36, .05, .14, .02, cyanGlow, 6, .92);
    if (tier >= 3) this.box(.34, .338 + tier * .08, -.36, .48, .04, .40, gold, .8);
    this.tree(-.60, -.56, .66, 0);
    this.tierPlaza(tier);
  }

  // 52. PDAM / Bendungan Jatiluhur: emerald reservoir + ICONIC circular "Morning Glory" funnel spillway tower!
  jatiluhur(tier: number) {
    this.lotPad(tier, 0x2689a3);
    // Upper emerald reservoir behind curved stone-and-earth dam crest!
    this.box(0, .058, -.34, 1.38, .24, .70, 0x219eb5);
    // Jatiluhur's unmistakable circular "Morning Glory" funnel spillway tower rising in the reservoir!
    this.round(.14, .298, -.36, .18, .22 + tier * .06, .24, concrete, 10);
    this.round(.14, .518 + tier * .06, -.36, .20, .02, .20, 0x104c66, 10);
    this.round(.14, .38 + tier * .04, -.36, .26, .035, .26, tier >= 2 ? gold : white, 10, tier >= 2 ? .7 : .2);
    // Earthfill dam crest wall & roadway!
    this.box(0, .058, .04, 1.38, .32, .24, 0xd8cdb4);
    this.plane(0, .382, .04, 1.36, .14, slate);
    // Foaming outflow channel below the dam.
    this.plane(0, .062, .42, .62, .52, 0x62dce8, .38);
    for (const wx of [-.18, .18]) this.box(wx, .058, .42, .08, .12, .52, concrete);
    // Water intake valve house on crest.
    this.box(-.44, .378, .04, .34, .18 + tier * .06, .22, white);
    this.roof(-.44, .558 + tier * .06, .04, .40, .28, .10, 0x1e88c4);
    if (tier >= 1) {
      for (const lx of [-.20, .24, .52]) this.lantern(lx, .378, .12, .12, warm);
    }
    if (tier >= 2) {
      // Lakeside observation pavilion!
      this.box(.46, .378, .04, .26, .16, .20, cream);
      this.roof(.46, .538, .04, .32, .26, .10, tile);
    }
    if (tier >= 3) {
      this.box(0, .38, .16, 1.36, .035, .025, gold, .85);
    }
    this.tree(-.56, .48, .72, 1);
  }

  // 53. PLTA Cirata: steep concrete spillway cascades + hydroelectric turbine powerhouse + twin penstock pipes + floating solar!
  pltaCirata(tier: number) {
    this.lotPad(tier, 0x2689a3);
    // Upper hydroelectric reservoir.
    this.box(0, .058, -.40, 1.38, .38, .58, 0x1c8aa8);
    // Massive dark-stone concrete hydroelectric dam wall so waterfalls pop!
    this.box(0, .058, -.08, 1.38, .48, .22, 0x8e938a);
    this.box(0, .538, -.08, 1.38, .03, .24, concrete);
    // 3 roaring stepped waterfall spillway chutes!
    for (let i = 0; i < 3; i++) {
      const sx = -.48 + i * .22;
      this.box(sx, .18, .06, .14, .30, .10, 0xb8f8fc, .65);
      this.plane(sx, .065, .34, .16, .44, 0x8ef0f5, .58);
    }
    // Twin inclined steel penstock pipes feeding into the turbine powerhouse!
    for (const px of [.18, .36]) {
      this.polygon([[px - .045, .50, -.04], [px + .045, .50, -.04], [px + .045, .18, .26], [px - .045, .18, .26]], navy, .95);
    }
    // Large hydroelectric turbine powerhouse at the foot of the dam!
    const ph = .26 + tier * .08;
    this.box(.32, .058, .38, .62, ph, .38, cream);
    this.box(.32, .16, .575, .48, .10, .016, warm, .94);
    this.gable(.32, .058 + ph, .38, .68, .44, .12, tile);
    if (tier >= 1) {
      // Real Cirata Floating Solar PV array on the reservoir!
      for (const fx of [-.34, .22]) this.plane(fx, .442, -.42, .44, .28, 0x1a5694, .45);
    }
    if (tier >= 2) {
      // Switchyard transmission mast on powerhouse roof!
      this.round(.48, .058 + ph + .12, .38, .04, .34, .015, steel, 4);
      this.box(.48, .058 + ph + .36, .38, .26, .035, .04, cyanGlow, .88);
    }
    if (tier >= 3) {
      this.box(.32, .058 + ph - .02, .38, .66, .035, .42, gold, .85);
    }
  }

  // 54. Pembangkit Gas (C): PLTG turbine hall, twin red-banded HRSG stacks & gleaming spherical LNG tank!
  pembangkitGas(tier: number) {
    this.lotPad(tier, 0xadb3b5);
    // Steel-blue & ochre gas turbine hall.
    const h = .34 + tier * .08;
    this.box(-.18, .058, .12, .84, h, .62, 0x3b6e8a);
    this.box(-.18, .18, .435, .64, .10, .016, warm, .90);
    this.box(-.18, .058 + h, .12, .88, .06, .66, ochre);
    // Twin tall silver HRSG exhaust stacks with red bands!
    const stacks = tier >= 2 ? 3 : 2;
    for (let i = 0; i < stacks; i++) {
      const sx = -.44 + i * .26, sh = .76 + tier * .16;
      this.round(sx, .058, -.42, .085, sh, .07, steel, 8);
      this.round(sx, .058 + sh * .72, -.42, .08, .10, .076, crimson, 8);
    }
    // Unmistakable gleaming white SPHERICAL LNG pressurized tank on legs!
    this.box(.42, .058, -.08, .14, .16, .14, slate);
    this.round(.42, .16, -.08, .24, .14, .26, white, 10);
    this.dome(.42, .30, -.08, .26, .22, white, 10);
    this.round(.42, .28, -.08, .27, .04, .27, gold, 10, .65); // Yellow safety pipe belt!
    if (tier >= 1) this.box(.18, .24, -.08, .24, .05, .05, gold); // Gas feed pipe
    if (tier >= 3) {
      // Second smaller LNG sphere & glowing switchyard!
      this.dome(.42, .058, .42, .18, .26, white, 8, .3);
      this.box(-.18, .058 + h + .06, .12, .88, .04, .68, gold, .82);
    }
    this.tierPlaza(tier, false, true);
  }

  // 55. Jaringan Serat Nusantara / Jaringan Serat: sleek fiber-optic data center with glowing cyan conduits & twin dishes!
  jaringanSerat(tier: number) {
    this.lotPad(tier, 0x7c8a96);
    const h = .44 + tier * .16;
    // Sleek dark-slate & silver server fortress!
    this.box(0, .058, -.06, 1.12, h, .84, 0x2a3b4e);
    this.box(0, .058 + h, -.06, 1.16, .06, .88, steel);
    // Glowing cyan vertical fiber-optic light conduits pulsing along the facade!
    for (let i = -2; i <= 2; i++) {
      this.box(i * .22, .10, .365, .045, h - .06, .02, cyanGlow, .98);
    }
    // Glowing cyan subterranean fiber trench emerging to the front street!
    this.plane(0, .062, .52, .14, .34, cyanGlow, .95);
    // Rooftop pair of white parabolic satellite uplink dishes!
    for (const dx of [-.28, .28]) {
      this.round(dx, .058 + h + .06, -.10, .04, .12, .03, steel, 6);
      this.round(dx, .058 + h + .18, -.10, .18, .08, .05, white, 8, .45);
      this.box(dx, .058 + h + .28, -.10, .03, .06, .03, cyanGlow, 1);
    }
    if (tier >= 1) {
      // Side cooling chiller units.
      for (const sz of [-.26, .12]) this.box(-.62, .058, sz, .14, .22, .24, steel);
    }
    if (tier >= 2) {
      // Glowing cyan holographic data-crown ring!
      this.box(0, .058 + h + .06, .34, .92, .05, .04, cyanGlow, .98);
    }
    if (tier >= 3) {
      this.box(0, .058 + h + .02, -.06, 1.18, .04, .90, gold, .85);
      this.round(0, .058 + h + .06, -.06, .04, .34, .01, cyanGlow, 6, 1);
    }
    this.tierPlaza(tier, false, true);
  }

  // 56. Angkot Terminal (C): sweeping sawtooth terminal canopy + 3 COLORFUL ANGKOT + intercity bus!
  angkotTerminal(tier: number) {
    this.lotPad(tier, 0x9aa2a8);
    // Asphalt terminal bays + concrete passenger island.
    this.plane(0, .060, .16, 1.38, .92, slate);
    this.box(0, .060, -.32, 1.32, .08, .44, cream);
    // Sweeping sawtooth cantilevered terminal canopy!
    for (const sx of [-.48, 0, .48]) this.box(sx, .14, -.28, .045, .36, .045, steel);
    for (let i = 0; i < 3; i++) {
      this.gable(-.44 + i * .44, .48, -.20, .46, .64, .14, i % 2 ? 0x1e8ec9 : 0x269c8e);
    }
    // Illuminated departure board & ticket booth!
    this.box(-.44, .14, -.36, .28, .22, .24, white);
    this.box(.12, .44, .12, .72, .08, .024, gold, .95);
    // 3 unmistakable COLORFUL INDONESIAN ANGKOT lined up in the pickup bays!
    const angkotCols = [0x38b6ff, crimson, 0x45c466];
    for (let i = 0; i < 3; i++) {
      this.vehicle(-.42 + i * .42, .062, .16, angkotCols[i], false, false, 1);
    }
    // Intercity bus pulling through the front lane!
    this.vehicle(.10, .062, .50, ochre, true, true, 1);
    if (tier >= 1) this.person(-.18, .14, -.24, crimson);
    if (tier >= 2) {
      this.person(.24, .14, -.24, gold);
      this.gerobak(.52, .14, -.36, tile, true);
    }
    if (tier >= 3) {
      this.box(0, .62, -.20, 1.34, .045, .06, gold, .92);
    }
  }

  // 57. MRT Jakarta: sculpted concrete T-piers, elevated viaduct, glass concourse & SILVER-BLUE RATANGGA TRAIN!
  mrtJakarta(tier: number) {
    this.lotPad(tier, 0x8cc072);
    // Ground boulevard road under the viaduct.
    this.plane(0, .060, 0, 1.40, .54, slate);
    // Sculpted concrete T-piers!
    for (const px of [-.48, .48]) {
      this.box(px, .058, 0, .14, .36, .24, concrete);
      this.box(px, .38, 0, .20, .06, .52, concrete);
    }
    // Elevated concrete viaduct deck + curved acoustic side barriers!
    this.box(0, .44, 0, 1.44, .075, .56, 0xd8d8cc);
    for (const sz of [-.27, .27]) this.box(0, .515, sz, 1.44, .08, .03, 0xe8e8dc);
    // Sleek SILVER-AND-BLUE RATANGGA MRT TRAIN gliding across the viaduct!
    this.box(-.04, .52, 0, 1.28, .20, .34, 0xeef4f7);
    this.box(-.04, .54, 0, 1.29, .055, .35, 0x1668b5); // Iconic MRT Jakarta blue livery stripe!
    this.box(-.04, .52, 0, 1.29, .025, .35, emerald); // MRT green accent band!
    for (let i = -2; i <= 2; i++) {
      this.box(-.04 + i * .23, .62, 0, .15, .075, .355, warm, .88);
    }
    this.box(.61, .58, 0, .02, .05, .22, 0xfff5ad, 1); // Glowing train headlights!
    // Sleek glass MRT station concourse canopy rising beside/over the viaduct!
    const ch = .92 + tier * .10;
    for (const sx of [-.44, .44]) for (const sz of [-.42, .42]) {
      this.box(sx, .058, sz, .04, ch - .058, .04, steel);
    }
    this.box(0, ch, 0, .96 + tier * .10, .055, .92, 0x2685b8, .45);
    this.box(0, ch + .055, 0, .92 + tier * .10, .035, .86, 0x7fd8eb, .55);
    if (tier >= 1) {
      // Escalator glass entrance pavilion on ground level!
      this.box(-.38, .058, .46, .42, .22, .24, 0x45b0c7, .78);
    }
    if (tier >= 2) {
      // Glowing MRT transit marquee & pedestrian skywalk!
      this.box(0, ch + .02, .47, .74, .06, .03, cyanGlow, .95);
      this.person(.26, .062, .48, crimson);
    }
    if (tier >= 3) {
      this.box(0, ch + .09, 0, .78 + tier * .06, .035, .64, emerald);
      this.box(0, ch + .02, .47, .96 + tier * .08, .03, .03, gold, .75);
    }
    this.tree(.56, -.54, .66, 0);
  }

  // 58. Whoosh / Whoosh Rail: iconic sculpted AERODYNAMIC BULLET-TRAIN NOSE + crimson swoosh + curved Halim vault!
  whooshRail(tier: number) {
    this.lotPad(tier, 0x90be78);
    // Twin-track high-speed concrete viaduct on sleek piers!
    for (const px of [-.48, .48]) this.box(px, .058, 0, .16, .34, .32, concrete);
    this.box(0, .398, 0, 1.44, .08, .64, 0xe2e4dc);
    for (const sz of [-.31, .31]) this.box(0, .478, sz, 1.44, .055, .028, steel);
    // UNMISTAKABLE KCIC WHOOSH HIGH-SPEED BULLET TRAIN!
    // Sleek white aerodynamic body + vivid CRIMSON-RED aerodynamic stripe!
    this.box(-.22, .482, 0, .96, .22, .34, white);
    this.box(-.22, .515, 0, .97, .055, .352, crimson);
    this.box(-.22, .595, 0, .86, .065, .352, 0x1b3f5e, .82); // Continuous dark panoramic window band!
    // Sculpted aerodynamic tapered BULLET NOSE CONE pointing right!
    const nx0 = .26, nx1 = .68, ny0 = .482, ny1 = .702;
    this.polygon([[nx0, ny0, .17], [nx1, ny0 + .035, .04], [nx1, ny0 + .085, .03], [nx0, ny1, .17]], white, .98);
    this.polygon([[nx0, ny0, -.17], [nx0, ny1, -.17], [nx1, ny0 + .085, -.03], [nx1, ny0 + .035, -.04]], white, .76);
    this.polygon([[nx0, ny1, -.17], [nx0, ny1, .17], [nx1, ny0 + .085, .03], [nx1, ny0 + .085, -.03]], white, 1.12);
    // Crimson swoosh nose stripe & dark cockpit visor + blazing headlights!
    this.polygon([[nx0, ny0 + .03, .175], [nx1 - .04, ny0 + .045, .05], [nx1 - .04, ny0 + .075, .045], [nx0, ny0 + .09, .175]], crimson, 1);
    this.polygon([[nx0 + .05, ny1 - .01, .13], [nx0 + .22, ny0 + .14, .09], [nx0 + .22, ny0 + .14, -.09], [nx0 + .05, ny1 - .01, -.13]], 0x152c40, 1, .7);
    this.box(nx1 - .02, ny0 + .055, 0, .03, .035, .08, 0xfff8b5, 1);
    // Futuristic cantilevered Halim High-Speed Station Canopy vault (rear-supported so bullet train reads cleanly!).
    const arches = tier >= 2 ? 4 : 3;
    for (let i = 0; i < arches; i++) {
      const ax = -.54 + i * .26;
      this.box(ax, .058, -.44, .048, .82, .048, white);
      this.box(ax, .84, -.06, .052, .052, .84, crimson, .5);
    }
    this.roof(-.26, .88, -.06, .86 + tier * .10, .88, .18, 0xdfe9ed);
    if (tier >= 1) {
      // Overhead high-speed catenary mast!
      this.box(.54, .48, -.28, .028, .44, .028, steel);
      this.box(.54, .88, -.10, .024, .024, .38, steel);
    }
    if (tier >= 2) this.box(-.26, .88, .39, .86, .04, .03, cyanGlow, .92);
    if (tier >= 3) this.box(-.26, 1.06, -.06, .58, .045, .05, gold, .85);
    this.tree(-.58, .54, .64, 1);
  }

  // 59. Bandara Soekarno-Hatta: iconic Javanese JOGLO-ROOFED terminal pavilions + ATC tower + runway + jet!
  soettaAirport(tier: number) {
    this.lotPad(tier, 0xb8c0b4);
    // Runway apron with crisp centerline & glowing edge lights at night!
    this.plane(0, .060, .44, 1.38, .36, slate);
    for (let i = -2; i <= 2; i++) this.plane(i * .26, .064, .44, .14, .028, white);
    for (const lx of [-.56, -.18, .18, .56]) this.box(lx, .062, .61, .032, .024, .032, 0xfff094, 1);
    // Soekarno-Hatta's UNMISTAKABLE Javanese Joglo-roofed terminal pavilions linked by glass concourses!
    this.box(0, .058, -.32, 1.24, .18, .26, 0x3b8ea8, .68); // Glass boarding concourse
    this.box(0, .12, -.185, 1.06, .065, .016, warm, .88); // Warm concourse terminal glow!
    for (const px of [-.40, 0, .40]) {
      this.box(px, .058, -.32, .32, .24 + tier * .04, .34, cream);
      this.box(px, .12, -.145, .18, .09, .016, warm, .85);
      this.roof(px, .298 + tier * .04, -.32, .38, .40, .14, tile);
      this.roof(px, .40 + tier * .04, -.32, .22, .24, .12, 0xa83e2b);
    }
    // Tall ATC radar control tower with glowing turquoise radar cab!
    const th = .56 + tier * .14;
    this.round(-.56, .058, .10, .06, th, .045, white, 8);
    this.round(-.56, .058 + th, .10, .08, .08, .13, slate, 8);
    this.round(-.56, .058 + th + .08, .10, .13, .10, .13, cyanGlow, 8, .92);
    this.round(-.56, .058 + th + .18, .10, .14, .04, .04, white, 8);
    // Parked commercial jetliner at gate!
    this.planeAtGate();
    if (tier >= 1) this.box(-.56, .058 + th + .22, .10, .03, .14, .03, crimson, 1);
    if (tier >= 2) {
      // Jet boarding bridge (garbarata) + second terminal wing glow!
      this.box(.08, .16, -.08, .08, .07, .24, white);
      this.box(0, .15, -.185, 1.06, .06, .016, warm, .92);
    }
    if (tier >= 3) {
      for (const px of [-.40, 0, .40]) this.box(px, .52 + tier * .04, -.32, .08, .05, .08, gold, .9);
    }
  }

  // 60. Pelabuhan Merak: double-deck white & blue Ro-Ro passenger FERRY + steel ramp pier + executive terminal!
  pelabuhanMerak(tier: number) {
    this.lotPad(tier, ocean);
    for (let i = 0; i < 3; i++) this.plane(-.40 + i * .36, .060, .48, .16, .018, ice, .15);
    // Concrete executive pier & steel Ro-Ro vehicle ramp!
    this.box(0, .058, -.38, 1.38, .14, .56, concrete);
    this.box(-.16, .062, -.02, .32, .10, .24, slate); // Steel bow ramp!
    // Unmistakable double-deck Ro-Ro Passenger Ferry (ASDP style white, navy & orange)!
    this.box(-.16, .062, .32, .44, .12, .68, navy);
    this.box(-.16, .182, .34, .42, .12, .56, white);
    this.box(-.16, .302, .36, .36, .10, .44, white);
    this.box(-.16, .22, .34, .43, .05, .48, 0x2682a6, .75); // Passenger deck windows
    this.box(-.16, .33, .36, .37, .05, .36, warm, .90); // Upper bridge deck lit!
    this.box(-.16, .402, .48, .12, .12, .10, ochre); // Ferry funnel!
    // Modern executive ferry terminal building on pier!
    this.box(.26, .198, -.42, .68, .26 + tier * .08, .38, white);
    this.box(.26, .28, -.225, .54, .10, .018, cyanGlow, .88);
    this.roof(.26, .458 + tier * .08, -.42, .76, .44, .12, 0x1e6eb5);
    // Queued cars waiting to board the ferry!
    this.vehicle(-.44, .198, -.34, crimson, false, false, 1);
    if (tier >= 1) this.vehicle(-.44, .198, -.54, gold, false, false, 1);
    if (tier >= 2) {
      // Harbour lighthouse beacon + elevated glass boarding gangway!
      this.box(.54, .058, .24, .14, .14, .14, concrete);
      this.round(.54, .198, .24, .06, .38, .04, white, 7);
      this.box(.54, .58, .24, .08, .08, .08, gold, 1);
    }
    if (tier >= 3) {
      this.box(.26, .458 + tier * .08, -.42, .74, .04, .42, gold, .85);
    }
  }

  // 61. Pelabuhan Tanjung Priok (C): huge container ship + TWO towering red-white STS gantry cranes + container stacks!
  pelabuhanPriok(tier: number) {
    this.lotPad(tier, ocean);
    // Container quay apron on back half.
    this.box(0, .058, -.36, 1.38, .14, .58, concrete);
    // Huge container ship moored along front quay!
    this.box(0, .062, .32, 1.24, .14, .42, 0x8a322b);
    this.box(0, .202, .32, 1.20, .03, .40, slate);
    this.box(-.46, .232, .32, .22, .26, .32, white); // Ship bridge superstructure
    this.box(-.46, .40, .32, .23, .06, .33, warm, .90);
    // Colorful stacked 40ft containers on ship deck!
    const cCols = [crimson, 0x1e8ec9, ochre, emerald, gold];
    for (let i = 0; i < 3; i++) for (let h = 0; h < (tier >= 1 ? 2 : 1); h++) {
      this.box(-.10 + i * .26, .232 + h * .10, .32, .22, .095, .28, cCols[(i + h) % 5]);
    }
    // TWO towering red-and-white Ship-to-Shore (STS) gantry cranes straddling ship & quay!
    const craneCount = tier >= 1 ? 2 : 1;
    const ch = .78 + tier * .12;
    for (let c = 0; c < craneCount; c++) {
      const cx = craneCount === 2 ? (c ? .34 : -.16) : .10;
      for (const lx of [-.08, .08]) for (const lz of [-.24, -.04]) {
        this.box(cx + lx, .198, lz, .035, ch, .035, crimson);
      }
      this.box(cx, .198 + ch, .06, .16, .065, .94, white); // Long crane boom reaching over ship!
      this.box(cx, .198 + ch + .065, -.14, .16, .06, .32, crimson);
      this.box(cx, .198 + ch - .08, .32, .12, .06, .14, gold, .75); // Trolley spreader!
    }
    // Yard container stacks.
    this.box(-.42, .198, -.46, .32, .12, .16, 0x1e8ec9);
    this.box(.08, .198, -.46, .32, .12, .16, ochre);
    if (tier >= 2) this.box(-.42, .318, -.46, .32, .12, .16, emerald);
    if (tier >= 3) this.box(.08, .318, -.46, .32, .12, .16, gold, .75);
  }

  // 62. Pelabuhan Batam (C): sleek twin-hull catamaran fast ferry + turquoise harbour terminal + red-white lighthouse!
  pelabuhanBatam(tier: number) {
    this.lotPad(tier, ocean);
    // Curved waterfront promenade & floating pontoon jetty.
    this.box(0, .058, -.40, 1.38, .14, .50, 0xe8d9b8);
    this.box(-.16, .058, .04, .16, .08, .56, wood);
    // Sleek twin-hull catamaran fast ferry!
    for (const hz of [.24, .44]) this.box(.24, .062, hz, .64, .07, .09, white);
    this.box(.24, .132, .34, .62, .09, .28, 0x1e8ec9);
    this.box(.24, .222, .34, .46, .08, .22, white);
    this.box(.24, .24, .34, .47, .04, .23, cyanGlow, .88);
    // Bright turquoise-roofed coastal customs terminal!
    this.box(.12, .198, -.44, .76, .24 + tier * .08, .34, white);
    this.box(.12, .28, -.265, .60, .09, .016, warm, .90);
    this.roof(.12, .438 + tier * .08, -.44, .84, .42, .14, lagoon);
    // Classic red-and-white striped harbour lighthouse!
    const lh = .62 + tier * .16;
    this.round(-.52, .198, -.38, .10, lh * .5, .08, crimson, 8);
    this.round(-.52, .198 + lh * .5, -.38, .08, lh * .5, .06, white, 8);
    this.round(-.52, .198 + lh, -.38, .075, .09, .075, 0xfff094, 8, 1);
    this.round(-.52, .198 + lh + .09, -.38, .085, .07, .01, crimson, 8);
    if (tier >= 1) this.palm(.56, .198, -.42, .36);
    if (tier >= 2) this.jukung(-.44, .062, .42, .38, .14, gold, lagoon, false);
    if (tier >= 3) this.box(.12, .438 + tier * .08, -.44, .80, .04, .38, gold, .85);
  }

  // 63. Jaringan Logistik Nusantara (C): multimodal freight hub (rail spur + yellow straddle carrier + cargo vessel)!
  logistikNusantara(tier: number) {
    this.lotPad(tier, 0x9aa4a8);
    // Water slip along right edge + cargo feeder vessel!
    this.plane(.44, .060, 0, .50, 1.38, ocean);
    this.box(.44, .062, .08, .28, .12, .86, 0x3b4d5e);
    this.box(.44, .182, -.16, .22, .12, .30, crimson);
    this.box(.44, .182, .22, .22, .12, .28, ochre);
    this.box(.44, .182, -.42, .22, .18, .14, white);
    // Freight rail spur along left edge!
    this.box(-.54, .058, 0, .20, .03, 1.38, 0x6b5c4d);
    this.box(-.54, .09, -.10, .14, .12, .56, 0x24829c); // Intermodal railcar!
    // Iconic YELLOW STRADDLE-CARRIER / RTG container gantry spanning the yard!
    const gh = .46 + tier * .10;
    for (const sx of [-.34, .06]) for (const sz of [-.24, .24]) {
      this.box(sx, .058, sz, .04, gh, .04, gold);
    }
    this.box(-.14, .058 + gh, 0, .48, .08, .56, ochre);
    this.box(-.14, .058, -.16, .22, .12, .26, emerald);
    this.box(-.14, .058, .18, .22, .12, .26, tile);
    // Dispatch control hub at back!
    this.box(-.14, .058, -.52, .56, .26 + tier * .08, .24, white);
    this.box(-.14, .20, -.395, .42, .08, .016, cyanGlow, .90);
    if (tier >= 1) this.box(-.14, .178, -.16, .22, .12, .26, 0x1e8ec9);
    if (tier >= 2) this.box(-.14, .058 + gh + .08, 0, .44, .04, .16, cyanGlow, .9);
    if (tier >= 3) this.box(-.14, .32 + tier * .08, -.52, .60, .04, .28, gold, .85);
  }

  // 64. Trans-Sumatra: wide expressway with iconic multi-lane illuminated TOLL GATE PLAZA (Gerbang Tol)!
  transSumatra(tier: number) {
    this.lotPad(tier, 0x7cb868);
    // Wide divided 4-lane asphalt highway!
    this.plane(0, .060, 0, 1.42, .74, slate);
    for (let i = -3; i <= 3; i++) this.plane(i * .20, .064, 0, .10, .024, gold);
    // Iconic multi-lane illuminated GERBANG TOL (Toll Gate Plaza) with Sumatran crimson-gold fascia!
    for (const sz of [-.34, 0, .34]) {
      this.box(0, .060, sz, .28, .22, .08, white); // Toll booths!
      this.box(0, .28, sz, .06, .16, .06, steel);
    }
    this.box(0, .42, 0, .42 + tier * .06, .09, 1.04, crimson);
    this.box(0, .46, 0, .44 + tier * .06, .04, 1.06, gold, .82);
    // Curved Sumatran-inspired roof crest over the toll plaza!
    this.roof(0, .50, 0, .46 + tier * .06, 1.08, .18 + tier * .04, 0x264b6e);
    // Glowing green lane-open lights on the toll canopy!
    for (const sz of [-.18, .18]) {
      this.box(.22 + tier * .03, .44, sz, .02, .05, .08, 0x45f57b, 1);
      this.box(-.22 - tier * .03, .44, sz, .02, .05, .08, 0x45f57b, 1);
    }
    // Vehicles passing through the toll lanes!
    this.vehicle(-.42, .062, .18, ochre, true, false, 1);
    this.vehicle(.44, .062, -.18, 0x1e8ec9, true, true, -1);
    if (tier >= 1) {
      this.palm(-.56, .058, -.54, .38);
      this.palm(.56, .058, .54, .38);
    }
    if (tier >= 2) {
      // Rest-area coffee kiosk beside the toll plaza!
      this.box(.44, .058, -.52, .38, .20, .24, cream);
      this.roof(.44, .258, -.52, .44, .30, .10, tile);
      this.box(.44, .14, -.395, .26, .07, .016, warm, .9);
    }
    if (tier >= 3) {
      this.box(0, .68 + tier * .04, 0, .18, .05, .72, gold, .95);
    }
  }

  // 65. Tol Cipularang (C): dramatic elevated MOUNTAIN VALLEY VIADUCT spanning a green Bandung ravine!
  tolCipularang(tier: number) {
    this.lotPad(tier, 0x62a356);
    // Stepped green mountain ravine slopes descending into a valley stream!
    this.plane(0, .060, 0, .34, 1.38, lagoon, .18); // Valley stream at ravine bottom
    for (const s of [-1, 1]) {
      this.box(s * .52, .058, 0, .38, .26, 1.38, 0x72b05c);
      this.box(s * .30, .058, 0, .18, .12, 1.38, 0x65a152);
    }
    // Tall slender tapered concrete mountain bridge piers!
    const bh = .56 + tier * .10;
    for (const px of [-.24, .24]) {
      this.round(px, .058, 0, .085, bh, .055, concrete, 6);
    }
    // High mountain viaduct highway deck + safety rails!
    this.box(0, .058 + bh, 0, 1.44, .075, .52, 0xdedad0);
    this.plane(0, .058 + bh + .078, 0, 1.42, .44, slate);
    for (let i = -3; i <= 3; i++) this.plane(i * .20, .058 + bh + .082, 0, .10, .02, white);
    // Traffic crossing high over the valley!
    this.vehicle(-.32, .058 + bh + .08, .12, crimson, true, false, 1);
    this.vehicle(.30, .058 + bh + .08, -.12, gold, true, false, -1);
    if (tier >= 1) {
      // Dramatic twin bridge arch pylons!
      for (const sz of [-.24, .24]) {
        this.box(0, .058 + bh + .07, sz, .08, .36, .05, white);
        this.box(0, .058 + bh + .43, sz, .10, .05, .06, gold, .9);
      }
      this.box(0, .058 + bh + .38, 0, .06, .05, .52, white);
    }
    if (tier >= 2) {
      // Cable stays fanning from the central bridge pylon!
      for (const s of [-1, 1]) for (const sz of [-.24, .24]) {
        this.polygon([[0, .058 + bh + .38, sz], [s * .52, .058 + bh + .08, sz], [s * .48, .058 + bh + .08, sz]], gold, 1, .75);
      }
    }
    if (tier >= 3) {
      for (const lx of [-.52, .52]) this.lantern(lx, .058 + bh + .07, .24, .12, warm);
    }
    // Mountain pines in the valley below!
    this.tree(-.54, .48, .72, 0);
    this.tree(.54, -.48, .80, 1);
  }

  // =========================================================================
  // ENHANCED PROP & LANDMARK ASSETS (keep iconic GLBs + add local detail & tiers!)
  // =========================================================================
  enhancedProp(key: string, tier: number): boolean {
    if (key === 'batavia') {
      this.lotPad(tier, 0xddd0b0);
      drawProp(this, 'colonial_corner_building', 0, .06, -.05, 1.24, .06, 1 + tier * .11, this.closeup);
      // Warm sidewalk cafe umbrellas (with grounded poles!) & heritage lighting!
      this.box(-.44, .06, .50, .18, .07, .18, wood);
      this.box(-.44, .12, .50, .022, .12, .022, slate);
      this.roof(-.44, .23, .50, .30, .30, .08, crimson);
      if (tier >= 1) this.box(.36, .06, .50, .18, .07, .18, wood);
      if (tier >= 2) {
        this.box(.36, .12, .50, .022, .12, .022, slate);
        this.roof(.36, .23, .50, .30, .30, .08, 0x1e8ec9);
        this.lantern(0, .06, .56, .22, warm);
      }
      if (tier >= 3) {
        // Golden heritage cupola bell accent!
        this.dome(0, .98 + tier * .10, -.05, .14, .14, gold, 8, .88);
      }
      this.tree(.56, -.54, .68, 1);
      this.tierPlaza(tier);
      return true;
    }
    if (key === 'malioboro') {
      this.lotPad(tier, 0xe8d5ab);
      // Iconic Yogyakarta Malioboro arcade + becak prop!
      drawProp(this, 'becak', -.16, .062, .44, .50, 1.94, 1, this.closeup);
      const h = .36 + tier * .10;
      this.box(0, .058, -.20, 1.24, h, .62, cream);
      for (let i = -2; i <= 2; i++) this.box(i * .26, .058, .14, .04, h, .04, 0x267554);
      this.box(0, .14, .115, 1.06, .14, .016, warm, .90);
      this.roof(0, .058 + h, -.20, 1.32, .72, .18, tile);
      // Hanging warm Malioboro batik street lanterns!
      for (const lx of [-.42, 0, .42]) this.box(lx, .32, .16, .055, .07, .055, gold, .98);
      if (tier >= 1) this.awning(0, .28, .22, 1.12, .16, 0x267554, gold, 6);
      if (tier >= 2) this.gerobak(.44, .058, .44, crimson, true);
      if (tier >= 3) this.box(0, .058 + h - .02, -.20, 1.28, .035, .66, gold, .82);
      this.tree(.56, -.56, .70, 0);
      this.tierPlaza(tier);
      return true;
    }
    if (key === 'braga') {
      this.lotPad(tier, 0xd8cbb2);
      drawProp(this, 'old_trading_house', 0, .06, -.08, 1.26, .04, 1 + tier * .12, this.closeup);
      // Braga Bandung Art-Deco ochre parapet & striped cafe awnings!
      this.awning(0, .28, .36, .96, .18, 0x1f6b4b, cream, 6);
      this.box(0, .12, .29, .78, .12, .02, warm, .88);
      if (tier >= 1) {
        this.box(-.38, .06, .52, .16, .06, .16, wood);
        this.person(-.38, .12, .52, crimson);
      }
      if (tier >= 2) {
        // Stepped Art-Deco illuminated crest!
        this.box(0, .58 + tier * .08, .24, .44, .14, .05, ochre, .75);
        this.box(0, .72 + tier * .08, .24, .22, .08, .05, gold, .92);
      }
      if (tier >= 3) this.gerobak(.46, .06, .50, ochre);
      this.tree(-.56, .52, .68, 2);
      this.tierPlaza(tier);
      return true;
    }
    if (key === 'cafe') {
      this.lotPad(tier, 0xe4d5b2);
      drawProp(this, 'coffee_shop_corner', -.04, .06, -.08, 1.10, .10, 1 + tier * .11, this.closeup);
      this.box(.42, .06, .42, .24, .06, .24, wood);
      this.lantern(.42, .12, .42, .16, warm);
      this.box(-.04, .14, .28, .44, .10, .02, warm, .88); // Warm bistro window glow
      if (tier >= 1) this.lantern(-.46, .06, .46, .18, warm);
      if (tier >= 2) {
        this.box(-.44, .06, .46, .28, .06, .20, wood);
        this.palm(.56, .06, -.48, .38);
      }
      if (tier >= 3) this.box(-.04, .54 + tier * .06, .24, .58, .06, .04, gold, .95);
      this.tree(-.56, -.52, .68, 1);
      this.tierPlaza(tier);
      return true;
    }
    if (key === 'senopati') {
      this.lotPad(tier, 0xddd4c0);
      drawProp(this, 'coffee_shop_glass', 0, .06, -.08, 1.18, .02, 1 + tier * .12, this.closeup);
      // Upscale Senopati dark-steel bistro pergola & golden warm lighting!
      this.box(-.38, .06, .46, .34, .04, .26, 0x454e59);
      this.box(-.38, .10, .46, .20, .08, .14, warm, .90);
      if (tier >= 1) this.box(.36, .06, .46, .24, .07, .18, wood);
      if (tier >= 2) {
        // Illuminated rooftop lounge bar terrace!
        this.box(0, .52 + tier * .07, -.08, .72, .05, .48, emerald);
        this.box(0, .57 + tier * .07, .12, .54, .08, .06, warm, .94);
      }
      if (tier >= 3) this.box(0, .50 + tier * .07, .24, .88, .04, .04, gold, .92);
      this.tree(.56, -.54, .68, 0);
      this.tierPlaza(tier);
      return true;
    }
    if (key === 'naga') {
      this.lotPad(tier, 0x82bb67);
      drawProp(this, 'joglo', -.04, .06, -.08, 1.12, .04, 1 + tier * .09, this.closeup);
      // Terraced stone village steps!
      for (let i = 0; i < 3; i++) this.box(.02, .058 + i * .024, .64 - i * .05, .48, .028, .07, slate);
      this.box(-.04, .14, .26, .34, .12, .02, warm, .90); // Warm veranda lantern glow!
      if (tier >= 1) {
        // Traditional Sundanese rice barn (Leuit) annex!
        this.box(.50, .058, -.42, .22, .20, .24, wood);
        this.gable(.50, .258, -.42, .28, .30, .18, 0x5c4234);
      }
      if (tier >= 2) this.lantern(-.42, .058, .50, .18, warm);
      if (tier >= 3) this.box(-.04, .78 + tier * .06, -.08, .28, .04, .04, gold, .88);
      this.tree(-.54, -.48, 1.10, 2);
      this.tierPlaza(tier);
      return true;
    }
    return false;
  }

  // =========================================================================
  // LANDMARK-BACKED ASSETS (Kuningan, Sudirman, Gambir, Juanda)
  // =========================================================================
  enhancedLandmark(key: string, area: Area, tier: number, rank: number): boolean {
    if (!area.model) return false;
    this.lotPad(tier, 0xe4dec6);
    if (area.kind === 'train') {
      for (const x of [-.24, -.13, .13, .24]) this.plane(x, .060, 0, .026, 1.44, slate);
    }
    const top = drawLandmark(this, area.model, .062, undefined, 1 + tier * .10, this.closeup);
    if (key === 'kuningan' || key === 'sudirman') {
      // Financial tower forecourt pool, illuminated podium & golden crown spire!
      if (tier >= 1) {
        this.plane(0, .060, .54, .68, .18, lagoon, .45);
        this.box(0, .062, .38, .82, .12, .12, warm, .82);
      }
      if (tier >= 2) {
        this.box(0, .062, -.44, .76, .26, .24, 0x2b6e8c);
        this.box(0, .18, -.315, .60, .08, .016, cyanGlow, .9);
      }
      if (tier >= 3) {
        this.round(0, top - .04, 0, .04, .28, .01, gold, 6, 1);
      }
    } else if (key === 'gambir' || key === 'juanda') {
      // Park a visible Indonesian train peeking out on the station tracks with warm platform lamps!
      const livery = key === 'juanda' ? crimson : 0x1e6eb5;
      this.box(-.18, .064, .54, .16, .12, .30, white);
      this.box(-.18, .095, .54, .17, .04, .31, livery);
      this.box(-.18, .135, .54, .172, .035, .24, warm, .90);
      this.box(-.18, .11, .695, .12, .04, .014, 0xfff094, 1);
      this.lantern(.42, .062, .56, .20, warm);
      if (tier >= 1) this.lantern(-.42, .062, .56, .20, warm);
      if (tier >= 2) this.box(0, .062, .58, .44, .06, .08, gold, .85);
      if (tier >= 3) this.gerobak(.48, .062, -.48, crimson, true);
    }
    for (const sign of [-1, 1]) this.tree(-sign * .58, sign * .54, .66, rank % 4);
    this.tierPlaza(tier);
    return true;
  }

  // =========================================================================
  // DISPATCHER FOR ALL 52 P + 50 C ASSETS
  // =========================================================================
  mapped(area: Area, tier: number, rank: number, key: string, cardName: string): boolean {
    // Differentiate keys shared between two distinct cards in P vs C!
    if (key === 'morowali') {
      if (/estate/i.test(cardName)) this.morowaliEstate(tier);
      else this.smelter(tier);
      return true;
    }
    if (key === 'nongsa') {
      if (/freeport/i.test(cardName)) this.batamFreeport(tier);
      else this.batamTech(tier);
      return true;
    }
    // Dedicated procedural assets (all unique silhouettes!)
    switch (key) {
      case 'tegal': this.warteg(tier); return true;
      case 'tenda': this.warungTenda(tier); return true;
      case 'baintan': this.floatingMarket(tier); return true;
      case 'beringharjo': this.beringharjo(tier); return true;
      case 'bukit': this.minang(tier); return true;
      case 'cibubur': this.rukoCibubur(tier); return true;
      case 'depok': this.rukoDepok(tier); return true;
      case 'bsd': this.rukoBsd(tier); return true;
      case 'kios': this.kiosPasar(tier); return true;
      case 'blokm': this.blokM(tier); return true;
      case 'pik': this.pikCommercial(tier); return true;
      case 'scbd': this.scbdTower(tier); return true;
      case 'scbdblock': this.superblokScbd(tier); return true;
      case 'kendal': this.kendal(tier); return true;
      case 'cikarang': this.cikarang(tier); return true;
      case 'karawang': this.karawang(tier); return true;
      case 'dadap': this.gudangDadap(tier); return true;
      case 'balikpapan': this.kilangBalikpapan(tier); return true;
      case 'nusantara': this.nusantaraCapitol(tier); return true;
      case 'btp': this.bandungTech(tier); return true;
      case 'serpong': this.brinSerpong(tier); return true;
      case 'pens': this.pensSurabaya(tier); return true;
      case 'unair': this.unair(tier); return true;
      case 'unhas': this.unhas(tier); return true;
      case 'ui': this.uiDepok(tier); return true;
      case 'ugm': this.ugmBalairung(tier); return true;
      case 'itb': this.itbAula(tier); return true;
      case 'code': this.kampungCode(tier); return true;
      case 'pelangi': this.kampungPelangi(tier); return true;
      case 'pesisir': this.kampungPesisir(tier); return true;
      case 'abang': this.rusunAbang(tier); return true;
      case 'rumput': this.rusunRumput(tier); return true;
      case 'rel': this.rusunRel(tier); return true;
      case 'cipinang': this.kontrakan(tier); return true;
      case 'bekasi': this.perumahanBekasi(tier); return true;
      case 'komplek': this.komplekCibubur(tier); return true;
      case 'kemang': this.kemangTownhouse(tier); return true;
      case 'parahyangan': this.parahyangan(tier); return true;
      case 'pantai': this.pikResidential(tier); return true;
      case 'pondok': this.pondokIndah(tier); return true;
      case 'menteng': this.menteng(tier); return true;
      case 'sumur': this.sumurKampung(tier); return true;
      case 'pln': this.garduPln(tier); return true;
      case 'bts': this.menaraBts(tier); return true;
      case 'grid': this.gridNusantara(tier); return true;
      case 'pdam': this.pdamCabang(tier); return true;
      case 'ipal': this.ipalKota(tier); return true;
      case 'jatiluhur': this.jatiluhur(tier); return true;
      case 'cirata': this.pltaCirata(tier); return true;
      case 'gas': this.pembangkitGas(tier); return true;
      case 'serat': this.jaringanSerat(tier); return true;
      case 'rambutan': this.angkotTerminal(tier); return true;
      case 'mrt': this.mrtJakarta(tier); return true;
      case 'halim': this.whooshRail(tier); return true;
      case 'soetta': this.soettaAirport(tier); return true;
      case 'merak': this.pelabuhanMerak(tier); return true;
      case 'priok': this.pelabuhanPriok(tier); return true;
      case 'batam': this.pelabuhanBatam(tier); return true;
      case 'logistik': this.logistikNusantara(tier); return true;
      case 'sumatra': this.transSumatra(tier); return true;
      case 'cipularang': this.tolCipularang(tier); return true;
    }
    if (this.enhancedProp(key, tier)) return true;
    if (this.enhancedLandmark(key, area, tier, rank)) return true;
    return false;
  }

  planeAtGate() {
    this.box(.086, .115, .17, .13, .103, .95, white);
    this.polygon([[-.52, .164, .37], [.082, .199, -.094], [.67, .164, .37], [.08, .181, .174]], 0xdbf2ed);
    this.box(.087, .201, -.191, .129, .044, .146, 0x45a4cb, .55);
    this.box(.085, .214, .549, .041, .182, .156, tile);
    this.box(.086, .233, .547, .436, .037, .107, white);
    for (const x of [-.168, .34]) this.box(x, .091, .121, .082, .092, .201, 0x236898);
  }

  flag(x: number, y: number, z: number, h: number) {
    this.round(x, y, z, .016, h, .006, slate, 7);
    this.round(x, y + h, z, .013, .017, .009, gold, 6, .48);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 6; i++) {
      const corner = (k: number, l: number): Point => [x + k * h * .079, y + h * (.946 - l * .14 - .034 * Math.sin(k * 1.33)), z + .025 * Math.sin(k)];
      this.polygon([corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)], j ? white : 0xe7322b, .96 + .1 * Math.sin(i * 1.3));
    }
  }

  centerpiece(landmark: CityIcon, detail = false) {
    const bridge = landmark.id === 'ampera_bridge';
    this.box(0, .012, 0, 1.512, .041, 1.512, bridge ? 0x319da9 : 0x85bd62);
    if (bridge) {
      for (const s of [-1, 1]) {
        this.box(0, .054, s * .618, 1.452, .069, .229, 0xe5c081);
        this.box(0, .117, s * .618, .177, .02, .274, slate);
        if (detail) drawProp(this, 'coconut_palm', s * .54, .122, s * .565, .245, s * .4);
        else this.tree(s * .475, s * .574, .72, 0);
        if (detail && s === 1) drawProp(this, 'motor_yacht', -.427, .057, -.28, .359, 0);
        else if (detail) {
          // A narrow ketek boat and striped awning on the Musi.
          const x = .421;
          this.polygon([[x - .204, .11, .147], [x - .13, .057, .221], [x + .138, .057, .221], [x + .211, .11, .147]], 0xa33e23);
          this.polygon([[x - .204, .11, .147], [x - .13, .057, .082], [x + .138, .057, .082], [x + .211, .11, .147]], ochre);
          this.box(x, .06, .15, .289, .05, .134, 0xb64f31);
          this.box(x, .107, .15, .242, .012, .107, 0xfbd68e);
          for (const dx of [-.093, .093]) for (const dz of [-.044, .044])
            this.box(x + dx, .111, .15 + dz, .011, .086, .011, slate);
          for (let j = -2; j <= 2; j++) this.box(x + j * .048, .197, .15, .048, .022, .14, j % 2 ? white : 0x169e91);
          for (const dz of [-.089, .089]) this.plane(x + .166, .059, .15 + dz, .133, .014, ice);
        } else this.box(-s * .429, .057, -s * .28, .141, .097, .306, s === 1 ? white : ochre);
      }
      for (let i = -4; i <= 4; i++) {
        this.plane(i * .15, .062, Math.sin(i * 6.4) * .36, .064, .014, ice);
        this.plane(i * .15, .066, Math.sin(i * 6.4) * .27 + .038, .099, .009, white);
      }
      drawProp(this, landmark.id, 0, .067, 0, 1.475, 0, 4.21, detail, 3.94);
      if (detail) for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = s * (.239 + i * .162), z = -s * .628;
          this.box(x, .123, z, .151, .102, .136, [white, 0xfea332, 0x23a783][i]);
          this.box(x, .154, z + s * .069, .083, .049, .012, slate, .42);
          this.roof(x, .225, z, .174, .161, .053, [tile, 0x23788b, tile][i]);
        }
        for (let n = 0; n < 4; n++) this.box(s * .112, .145, s * (.367 + n * .084), .011, .031, .011, gold, .95);
      }
    } else {
      const stadium = landmark.id === 'gbk_stadium', temple = landmark.id === 'borobudur';
      const garden = landmark.id === 'gedung_sate';
      if (stadium) {
        this.round(0, .054, 0, .737, .067, .722, 0xe27953, 36);
        this.round(0, .121, 0, .687, .05, .676, 0xffdb9e, 36);
      } else {
        this.box(0, .054, 0, 1.37, .078, 1.32, temple ? 0x588d47 : 0xeed8b5);
        this.box(0, .13, 0, 1.261, .041, 1.21, temple ? 0x98bc5c : garden ? 0x83ae5b : 0xdab891);
      }
      drawProp(this, landmark.id, 0, .171, garden ? -.092 : 0, temple ? 1.132 : 1.239, 0, stadium ? 2.23 : 1.57, detail);
      for (const x of [-.624, .624]) for (const z of [-.59, .59]) {
        if (detail && stadium) {
          this.round(x, .054, z, .024, .578, .013, slate, 7);
          this.box(x, .631, z, .176, .091, .028, slate);
          for (let j = -1; j <= 1; j++) for (const s of [-1, 1])
            this.box(x + j * .055, .642, z + s * .02, .046, .049, .016, 0xfff6c3, 1);
        } else if (detail && !temple) drawProp(this, 'coconut_palm', x, .131, z, .226, x * 2 + z);
        else this.tree(x, z, .676, 3);
      }
      if (detail) {
        if (garden) {
          this.plane(0, .173, .456, .943, .121, 0xffde94);
          this.plane(0, .174, .477, .129, .333, 0xffde94);
          for (const s of [-1, 1]) {
            this.box(s * .319, .172, .552, .383, .057, .077, 0x337751);
            this.box(s * .509, .172, .44, .052, .062, .289, 0x267652);
            this.round(s * .306, .173, .44, .089, .023, .089, 0xffe4b4, 14);
            this.round(s * .306, .196, .44, .07, .014, .07, 0x34b6d2, 14, .31);
          }
          this.flag(-.124, .18, .514, .296);
        } else if (temple) {
          for (const s of [-1, 1]) for (let n = 0; n < 5; n++) {
            const h = .024 + n * .022, d = s * (.718 - n * .034);
            this.box(0, .054, d, .127, h, .044, 0xb9a276);
            this.box(d, .054, 0, .044, h, .127, 0xb9a276);
          }
        } else if (!stadium) {
          // Semarang's railway heritage, a preserved steam engine on short rails.
          this.plane(-.291, .173, .417, .609, .184, 0xb2967a);
          for (let j = 0; j < 10; j++) this.box(-.551 + j * .056, .175, .416, .013, .012, .127, 0x754531);
          for (const z of [.379, .457]) this.box(-.291, .183, z, .599, .012, .01, slate);
          this.box(-.28, .217, .42, .343, .026, .12, tile);
          this.box(-.38, .242, .42, .104, .127, .119, 0x174344);
          this.box(-.38, .365, .42, .13, .018, .155, slate);
          this.box(-.38, .293, .42, .061, .054, .123, 0xffd077, .6);
          this.box(-.215, .243, .42, .189, .082, .101, 0x23414c);
          this.round(-.147, .322, .42, .018, .065, .028, slate, 8);
          for (let j = 0; j < 4; j++) this.box(-.392 + j * .074, .194, .42, .049, .052, .138, 0x283443);
          this.flag(.363, .17, .495, .297);
        }
      }
    }
  }

  windows(y: number, w: number, d: number, row: number, glass: number, perSide = 4) {
    for (const side of [-1, 1]) for (let i = 0; i < perSide; i++) {
      const k = (i + .5) / perSide - .5;
      const lit = (i * 7 + this.lot * 3 + row * 5 + side) % 5 < 2;
      const color = lit ? 0xffce70 : glass;
      const x = w * k, z = d * k;
      const dx = w / perSide * .30, dz = d / perSide * .30, tz = side * (d / 2 + .005), tx = side * (w / 2 + .005);
      this.polygon([[x - dx, y, tz], [x + dx, y, tz], [x + dx, y + .09, tz], [x - dx, y + .09, tz]], color, 1, lit ? .88 : .16);
      this.polygon([[tx, y, z - dz], [tx, y, z + dz], [tx, y + .09, z + dz], [tx, y + .09, z - dz]], color, .78, lit ? .84 : .18);
    }
  }

  // Fallback archetypes (only if an unmapped card ever appears).
  home(rank: number, tier: number) {
    this.lotPad(tier, 0x8cc26d);
    const paint = [0xf1b969, 0xfbe1a9, 0xffffff, 0x6fc5ba, 0xf89b75][rank % 5];
    const roof = [tile, 0x227881, 0xda734f, 0x884257][rank % 4];
    const floors = Math.min(6, Math.ceil(rank / 3) + tier);
    this.box(0, .058, 0, 1.10, floors * .22 + .12, .82, paint);
    for (let i = 0; i < floors; i++) {
      this.windows(.17 + i * .22, 1.10, .82, i, 0x35697b, 3);
      this.box(0, .09 + i * .22, 0, 1.16, .032, .90, white);
    }
    const h = floors * .22 + .178;
    this.roof(0, h, 0, 1.32, 1.02, .30, roof);
    this.tree(-.56, .54, .82, 2);
    this.tree(.56, -.54, 1.05, 1);
    this.tierPlaza(tier);
  }

  office(rank: number, tier: number) {
    this.lotPad(tier, 0xd8dce0);
    const floors = Math.min(12, 3 + Math.floor(rank * .5) + tier * 2);
    const skin = [0x3396a5, 0x6989a9, 0x306e8b, 0x227877][rank % 4];
    this.box(0, .058, 0, 1.24, .21, 1.04, white);
    for (let i = 0; i < floors; i++) {
      const y = .268 + i * .20;
      const w = i > floors - 3 ? .80 : .98, d = w * .81;
      this.box(0, y, 0, w, .19, d, skin);
      this.windows(y + .04, w, d, i, 0x275771, 3);
      this.box(0, y + .18, 0, w + .06, .032, d + .06, tier >= 2 && i % 3 === 0 ? gold : 0x91c4cc);
    }
    const top = .268 + floors * .20;
    this.box(0, top, 0, .54, .14, .46, slate);
    this.box(-.14, top + .14, 0, .035, .30, .035, white);
    this.box(-.14, top + .44, 0, .06, .06, .06, 0xff6751, 1);
    this.tierPlaza(tier);
  }

  property(card: CardTemplate, level: number, points = 0) {
    const tier = prosperityTier(level, points);
    const area = areaFor(card.name);
    const key = locations[card.name];
    if (area && key && this.mapped(area, tier, card.rank, key, card.name)) return;
    if (card.group === 'RESIDENTIAL') this.home(card.rank, tier);
    else this.office(card.rank, tier);
  }

  // =========================================================================
  // SEA VESSELS FOR ANIMATED CITY LIFE
  // =========================================================================
  seaBoat(x: number, z: number, kind: 'cargo' | 'yacht' | 'phinisi' | 'perahu', alongZ = true, dir = 1) {
    if (kind === 'cargo') {
      const w = alongZ ? .38 : .94, d = alongZ ? .94 : .38;
      this.box(x, -.55, z, w, .20, d, slate);
      this.box(x, -.35, z, w + .02, .04, d, white);
      const bx = alongZ ? x : x + dir * .28, bz = alongZ ? z + dir * .28 : z;
      this.box(bx, -.31, bz, alongZ ? .28 : .22, .22, alongZ ? .22 : .28, white);
      this.box(bx, -.21, bz, alongZ ? .29 : .23, .06, alongZ ? .23 : .29, warm, .88);
      const cx = alongZ ? x : x - dir * .16, cz = alongZ ? z - dir * .16 : z;
      this.box(cx, -.31, cz, alongZ ? .30 : .42, .12, alongZ ? .42 : .30, tile);
      this.box(cx, -.19, cz, alongZ ? .28 : .36, .10, alongZ ? .36 : .28, ochre);
      const wx = alongZ ? x : x - dir * .68, wz = alongZ ? z - dir * .68 : z;
      this.box(wx, -.52, wz, alongZ ? .18 : .38, .02, alongZ ? .38 : .18, 0xa7ece1, .28);
    } else if (kind === 'yacht') {
      const w = alongZ ? .24 : .66, d = alongZ ? .66 : .24;
      this.box(x, -.55, z, w, .12, d, white);
      this.box(x, -.43, z, w * .84, .10, d * .64, white);
      this.box(x, -.39, z, w * .86, .045, d * .50, cyanGlow, .82);
      const wx = alongZ ? x : x - dir * .48, wz = alongZ ? z - dir * .48 : z;
      this.box(wx, -.52, wz, alongZ ? .12 : .28, .02, alongZ ? .28 : .12, 0xa7ece1, .30);
    } else if (kind === 'phinisi') {
      // Traditional Indonesian Phinisi wooden schooner with crisp white twin triangular sails!
      const w = alongZ ? .24 : .74, d = alongZ ? .74 : .24;
      this.box(x, -.55, z, w, .14, d, wood);
      this.box(x, -.41, z, w * .85, .04, d * .85, ochre);
      // Twin tall masts + billowing white triangular sails!
      for (const off of [-.14, .16]) {
        const mx = alongZ ? x : x + off, mz = alongZ ? z + off : z;
        this.box(mx, -.37, mz, .024, .56, .024, 0x5c3720);
        if (alongZ) {
          this.polygon([[mx, .14, mz], [mx, -.30, mz + dir * .24], [mx + .04, -.24, mz]], white, 1.05);
        } else {
          this.polygon([[mx, .14, mz], [mx + dir * .24, -.30, mz], [mx, -.24, mz + .04]], white, 1.05);
        }
      }
      const wx = alongZ ? x : x - dir * .52, wz = alongZ ? z - dir * .52 : z;
      this.box(wx, -.52, wz, alongZ ? .12 : .26, .02, alongZ ? .26 : .12, 0xa7ece1, .28);
    } else {
      // Colorful fishing perahu with glowing cabin lantern.
      const w = alongZ ? .16 : .44, d = alongZ ? .44 : .16;
      this.box(x, -.55, z, w, .09, d, 0x1e8ec9);
      this.box(x, -.46, z, w * .8, .08, d * .4, white);
      this.box(x, -.38, z, .06, .05, .06, warm, .95);
    }
  }
}

function plinth(m: Model, colour = 0x1f7077) {
  m.box(0, -.138, 0, 1.632, .098, 1.632, colour);
  m.box(0, -.042, 0, 1.598, .052, 1.598, 0xf1ac45);
}

export function buildMiniature(plot: Plot): District {
  const m = new Model();
  m.closeup = true;
  plinth(m, Number.parseInt(GROUPS[plot.card.group].color.slice(1), 16));
  m.property(plot.card, Math.min(plot.builds, 5), plot.points);
  return { faces: m.faces, plots: [], side: 1.64, highest: m.top, center: [0, m.top * .46, 0], pedestal: true };
}

export function buildDistrict(lots: Lot[], fresh: Set<string>, icon: CityIcon = icons[0]): District {
  const rings = Math.max(1, Math.ceil((Math.sqrt(lots.length + 1) - 1) / 2));
  const positions = streets(rings);
  const side = rings * 4 + 2;
  const plots: Plot[] = [];
  const m = new Model();
  const half = side / 2;
  m.distant = rings === 4;
  // A stepped seawall, the strand, a perimeter road, and its lane paint.
  m.box(0, -.58, 0, side + .82, .24, side + .82, 0x238b94);
  m.box(0, -.36, 0, side + .65, .22, side + .65, 0xf4c981);
  m.box(0, -.14, 0, side + .39, .123, side + .39, 0xc2c2a2);
  m.box(0, -.017, 0, side + .34, .02, side + .34, 0x485567);
  for (let i = -half; i <= half; i += 2) for (let j = -half; j < half; j++) {
    m.plane(i, .006, j + .5, .023, .49, 0xd2d8d2);
    m.plane(j + .5, .006, i, .49, .023, 0xd2d8d2);
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    for (let n = -2; n <= 2; n++) {
      m.plane(x * .71, .008, z + n * .062, .099, .032, white);
      m.plane(x + n * .062, .008, z * .71, .032, .099, white);
    }
  }
  if (icon === icons[0]) m.landmark(lots.length);
  else m.centerpiece(icon);
  let delay = 0;
  let highest = m.top;
  const lively = lots.length >= 8;
  positions.forEach(([x, z], i) => {
    m.x = x * 2; m.z = z * 2; m.top = 0;
    m.lot = 0; m.start = -1;
    m.box(0, .004, 0, 1.67, .012, 1.67, 0x9da4a1);
    // Warm street lamp + soft warm pavement glow pool at night!
    m.box(.76, .01, .76, .027, .37, .027, slate);
    m.box(.76, .38, .76, .088, .072, .088, 0xffef92, 1);
    m.plane(.76, .018, .76, .26, .26, 0xe8d094, .66);
    const lot = lots[i];
    if (!lot) {
      if (m.distant) {
        m.box(0, .01, 0, 1.5, .04, 1.5, 0x8ebe6c);
        m.plane(-.32, .058, 0, .168, 1.5, 0xddcc9a);
        m.tree(.18, -.29, .91, i);
        m.tree(.36, .37, 1.19, i + 2);
        if (i % 7 === 0) m.gerobak(-.32, .058, .38, tile, true);
      } else m.park(i, lively);
      return;
    }
    // Street-corner city life scaled to city size (strictly outside 1.52 lot pad, on sidewalk corner).
    if (lots.length >= 10 && i % 5 === 1) {
      m.person(-.78, .017, .78, [crimson, ochre, lagoon, 0x7b68d6][i % 4]);
    }
    const card = CARD_TEMPLATES.find(t => t.id === lot.id)!;
    m.lot = i + 1;
    if (fresh.has(lot.id)) { m.start = delay; delay += .125; }
    m.property(card, Math.min(lot.builds, 5), lot.points);
    highest = Math.max(highest, m.top);
    plots.push({ ...lot, x: m.x, z: m.z, height: m.top, card });
  });
  m.x = m.z = m.lot = 0; m.start = -1;

  // =========================================================================
  // ANIMATED TRAFFIC & SEA FLEET SCALED TO CITY SIZE (single GPU draw call!)
  // =========================================================================
  const traffic = [
    // Always at least 2 perimeter vehicles (angkot + TransJakarta bus).
    { m: 1.08, x: 0, z: half + .04, col: 0x38b6ff, alongX: true, bus: false, dir: 1 },
    { m: -1.52, x: 0, z: -(half + .04), col: 0x1e6eb5, alongX: true, bus: true, dir: -1 },
    // Scales up with city size: N-S perimeter + more E-W traffic + interior avenues!
    ...(lots.length >= 5 ? [
      { m: 3.24, x: half + .04, z: 0, col: crimson, alongX: false, bus: false, dir: 1 },
      { m: -3.72, x: -(half + .04), z: 0, col: ochre, alongX: false, bus: false, dir: -1 },
    ] : []),
    ...(lots.length >= 12 ? [
      { m: 1.62, x: 0, z: half - .08, col: gold, alongX: true, bus: false, dir: 1 },
      { m: -1.16, x: 0, z: -(half - .08), col: emerald, alongX: true, bus: false, dir: -1 },
      { m: 1.38, x: 0, z: 1.06, col: 0x38b6ff, alongX: true, bus: false, dir: 1 },
      { m: -3.44, x: -1.06, z: 0, col: 0x1e6eb5, alongX: false, bus: true, dir: -1 },
    ] : []),
    ...(lots.length >= 26 ? [
      { m: -1.84, x: 0, z: -1.06, col: crimson, alongX: true, bus: false, dir: -1 },
      { m: 3.82, x: 1.06, z: 0, col: ochre, alongX: false, bus: false, dir: 1 },
      { m: 1.78, x: 0, z: 3.06, col: white, alongX: true, bus: false, dir: 1 },
      { m: -3.14, x: -3.06, z: 0, col: gold, alongX: false, bus: false, dir: -1 },
    ] : []),
  ];
  for (const v of traffic) {
    m.moving = v.m;
    m.vehicle(v.x, .005, v.z, v.col, v.alongX, v.bus, v.dir);
  }

  // Boats around the island scaled to city size (Phinisi schooner, motor yacht, cargo ship, perahu)!
  m.moving = 2.18;
  m.seaBoat(half + 1.25, 0, 'yacht', true, -1);
  m.moving = -2.64;
  m.seaBoat(-(half + 1.25), 0, 'cargo', true, 1);
  if (lots.length >= 8) {
    m.moving = 4.35;
    m.seaBoat(0, half + 1.30, 'phinisi', false, 1);
  }
  if (lots.length >= 20) {
    m.moving = -4.78;
    m.seaBoat(0, -(half + 1.30), 'perahu', false, -1);
    m.moving = 2.72;
    m.seaBoat(half + 2.15, 0, 'phinisi', true, -1);
  }
  m.moving = 0;

  // Water ripples across the surrounding sea.
  for (let i = 0; i < 96; i++) {
    const angle = i * 2.39996;
    const radius = (half + .58 + (i * 17 % 67) * .12) / Math.max(Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle)));
    m.plane(Math.sin(angle) * radius, -.56, Math.cos(angle) * radius, .12 + (i % 7) * .067, .045, i % 3 === 0 ? 0x8bded6 : 0x56b9c5, .04);
  }
  return { faces: m.faces, plots, side, highest };
}

// Local coordinates are measured in metres. Keep the original east/south
// axes here, including offsets between buildings, roads and railway tracks.
export function buildNeighborhood(area: Area): District {
  const m = new Model();
  const side = 7, scale = side / (2 * area.radius);
  m.box(0, -.47, 0, side + .14, .22, side + .14, 0x217e88);
  m.box(0, -.25, 0, side + .1, .14, side + .1, 0xefbc64);
  m.box(0, -.11, 0, side, .11, side, 0x8cc176);
  const road: Record<string, [number, number, number]> = {
    water: [.004, 22, 0x43adba], dam: [.026, 12, 0xf2e2c4], rail: [.025, 4, 0x604956],
    main: [.018, 13, 0x46566b], road: [.016, 7, 0x556779], lane: [.01, 4.4, 0x78868a],
  };
  for (const { kind, path } of area.streets) {
    const [y, meters, color] = road[kind];
    const width = Math.max(.037, meters * scale);
    for (let i = 2; i < path.length; i += 2) {
      const x = path[i - 2] * scale, z = path[i - 1] * scale;
      const dx = path[i] * scale - x, dz = path[i + 1] * scale - z;
      const length = Math.hypot(dx, dz);
      if (length < .001) continue;
      const ux = dx / length, uz = dz / length;
      const strip = (offset: number, w: number, h: number, tint: number, from = -w * .17, to = length + w * .17) => {
        const point = (along: number, across: number): Point => [x + along * ux + (across + offset) * uz, h, z + along * uz - (across + offset) * ux];
        m.polygon([point(from, -w / 2), point(from, w / 2), point(to, w / 2), point(to, -w / 2)], tint);
      };
      if (kind !== 'water') strip(0, width * 1.22, y - .004, 0xded5af);
      strip(0, width, y, color);
      if (kind === 'main') for (let j = 0; j < length; j += .204) strip(0, .012, y + .002, white, j, Math.min(j + .11, length));
      if (kind === 'rail') for (const s of [-1, 1]) strip(s * width * .25, .012, y + .004, white);
    }
  }
  const facades = [0xf5deac, 0xc2c7b5, 0xe1c497, 0xfcd6a6, 0xb3d4d3, 0xedc39f, 0xfde6c1];
  const roofs = [0xb85740, 0xcb7549, 0xbc6549, 0xf6ab6b, 0x677e8b, 0x4f9593, 0x917267];
  let focusHeight = 0;
  const main = area.buildings[0];
  const origin = main && metrics(main);
  area.buildings.forEach((building, i) => {
    const info = metrics(building);
    // Skip the outline and nested building parts replaced by an imported mesh.
    if (area.model && (building.way === area.feature ||
      (Math.abs(info.x) < info.width * .45 && Math.abs(info.z) < info.depth * .45))) return;
    const featured = i === 0 && !!area.feature;
    const type = building.way % 7;
    const height = Math.max(.052, scale * (measuredHeight(building) ?? (5 + type * .56)));
    const tower = height > .8;
    const paint = featured ? 0xffc651 : tower ? 0x5c97a8 : facades[type];
    const top = featured ? 0x137e83 : tower ? 0x608399 : roofs[(type + 3) % 7];
    const detail = featured ? 9 : tower ? 6 : i < 26 ? 2 : 0;
    drawFootprint(m, building, scale, height, paint, top, .031, detail, 0, 0, !tower && height < .38);
    if (featured) focusHeight = height;
  });
  if (area.model) focusHeight = drawLandmark(m, area.model, .032, scale);
  const center: Point = area.feature && !area.model && origin ?
    [origin.x * scale, focusHeight * .5, origin.z * scale] : [0, focusHeight * .5, 0];
  return { faces: m.faces, plots: [], side, highest: m.top, center };
}

// A small, rotatable plinth for each earned landmark.
export function buildIcon(icon: CityIcon): District {
  const m = new Model();
  plinth(m);
  if (icon === icons[0]) {
    m.box(0, .012, 0, 1.51, .054, 1.51, 0x81bb65);
    m.round(0, .067, 0, .74, .037, .74, white, 32);
    m.round(0, .104, 0, .697, .066, .697, 0x41bdd4, 32);
    m.round(0, .17, 0, .588, .047, .56, white, 32);
    drawLandmark(m, icon.id, .22, .0106);
    m.flag(-.29, .063, .656, .357);
    for (let j = 0; j < 24; j++) {
      const a = j * TAU / 24;
      m.round(.677 * Math.sin(a), .166, .677 * Math.cos(a), .016, .052, .008, ice, 6, .9);
    }
    for (const x of [-.58, .58]) for (const z of [-.58, .58]) drawProp(m, 'coconut_palm', x, .064, z, .213, x + z);
  } else m.centerpiece(icon, true);
  return { faces: m.faces, plots: [], side: 1.64, highest: m.top, center: [0, m.top * .46, 0], pedestal: true };
}

import { POWERUPS, type ModuleName, type PowerUpKind } from '../config';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export type StealthStatus = 'hidden' | 'suspected' | 'spotted';

export interface HudState {
  hp: number;
  maxHp: number;
  boostReady: number;
  score: number;
  kills: number;
  reload: number;
  effects: { kind: PowerUpKind; remaining: number; duration: number }[];
  firstPerson: boolean;
  weapon: 'torpedo' | 'mg';
  /** Swapping weapons (cannot fire yet). */
  switching: boolean;
  aiming: boolean;
  /** Machine-gun heat 0…1. */
  mgHeat: number;
  mgOverheated: boolean;
  torpedoes: number;
  maxTorpedoes: number;
  bullets: number;
  modules: Record<ModuleName, boolean>;
  /** Field-repair progress 0…1, or -1 when nothing needs repairing. */
  repair: number;
  stealth: StealthStatus;
  /** Highest enemy detection level 0…1. */
  detection: number;
  objectives: { name: string; done: boolean }[];
  extraction: boolean;
}

const STEALTH_LABEL: Record<StealthStatus, string> = {
  hidden: 'Hidden',
  suspected: 'Suspected',
  spotted: 'Spotted',
};

/** DOM heads-up display. Writes only when values change to keep layout work minimal. */
export class Hud {
  private root = $('hud');
  private hpFill = $('hp-fill');
  private boostFill = $('boost-fill');
  private heatFill = $('heat-fill');
  private heatBar = $('heat-bar');
  private repairBox = $('repair');
  private repairFill = $('repair-fill');
  private score = $('score');
  private kills = $('kills');
  private levelName = $('level-name');
  private objectives = $('objectives');
  private stealthBox = $('stealth');
  private stealthLabel = $('stealth-label');
  private detectFill = $('detect-fill');
  private torpedoes = $('torpedoes');
  private slotTorpedo = $('slot-torpedo');
  private slotMg = $('slot-mg');
  private bullets = $('bullets');
  private effects = $('effects');
  private reloadRing = $('reload-ring');
  private gunMarker = $('gun-marker');
  private hitMarker = $('hit-marker');
  private dmg = $('damage-indicators');
  private banner = $('banner');
  private bannerTitle = $('banner-title');
  private bannerSub = $('banner-sub');
  private fps = $('fps');
  private modules: Record<ModuleName, HTMLElement> = {
    tracks: $('mod-tracks'),
    turret: $('mod-turret'),
    engine: $('mod-engine'),
    ammo: $('mod-ammo'),
  };
  private bannerTimer = 0;
  private last: Record<string, string | number | boolean> = {};
  private fpsAcc = 0;
  private fpsFrames = 0;

  show(on: boolean): void {
    this.root.hidden = !on;
    if (!on) document.body.classList.remove('fp', 'hurt', 'weapon-mg', 'aiming', 'switching', 'overheated');
  }

  setLevel(index: number, name: string): void {
    this.levelName.textContent = `Mission ${index + 1} · ${name}`;
    this.last = {};
  }

  private changed(key: string, v: string | number | boolean): boolean {
    if (this.last[key] === v) return false;
    this.last[key] = v;
    return true;
  }

  update(s: HudState, dt: number): void {
    const hp = Math.max(0, s.hp / s.maxHp);
    if (this.changed('hp', hp)) {
      this.hpFill.style.width = `${hp * 100}%`;
      this.hpFill.style.background = hp > 0.5 ? 'var(--ok)' : hp > 0.25 ? 'var(--accent)' : 'var(--danger)';
      document.body.classList.toggle('hurt', hp > 0 && hp <= 0.25);
    }
    for (const m of Object.keys(this.modules) as ModuleName[])
      if (this.changed(`mod-${m}`, s.modules[m])) this.modules[m].classList.toggle('damaged', s.modules[m]);
    if (this.changed('repair-on', s.repair >= 0)) this.repairBox.hidden = s.repair < 0;
    if (s.repair >= 0 && this.changed('repair', Math.round(s.repair * 50)))
      this.repairFill.style.width = `${s.repair * 100}%`;
    if (this.changed('boost', Math.round(s.boostReady * 50)))
      this.boostFill.style.width = `${s.boostReady * 100}%`;
    if (this.changed('heat', Math.round(s.mgHeat * 60))) this.heatFill.style.width = `${s.mgHeat * 100}%`;
    if (this.changed('overheat', s.mgOverheated)) this.heatBar.classList.toggle('overheated', s.mgOverheated);
    if (this.changed('score', s.score)) this.score.textContent = s.score.toLocaleString();
    if (this.changed('kills', s.kills)) this.kills.textContent = `${s.kills} kills`;
    if (this.changed('torp', s.torpedoes)) {
      this.torpedoes.textContent = `${s.torpedoes}/${s.maxTorpedoes}`;
      this.torpedoes.classList.toggle('low', s.torpedoes <= 3);
    }
    if (this.changed('bullets', s.bullets)) {
      this.bullets.textContent = String(s.bullets);
      this.bullets.classList.toggle('low', s.bullets <= 50);
    }
    if (this.changed('stealth', s.stealth)) {
      this.stealthBox.className = s.stealth;
      this.stealthLabel.textContent = STEALTH_LABEL[s.stealth];
    }
    if (this.changed('detect', Math.round(s.detection * 40)))
      this.detectFill.style.width = `${s.detection * 100}%`;
    const obj = s.objectives.map((o) => `${o.name}:${o.done}`).join('|') + s.extraction;
    if (this.changed('objectives', obj))
      this.objectives.innerHTML =
        s.objectives.map((o) => `<span class="${o.done ? 'done' : ''}">${o.name}</span>`).join('') +
        (s.extraction ? '<span class="extract">Reach extraction</span>' : '');
    if (this.changed('weapon', s.weapon)) {
      this.slotTorpedo.classList.toggle('active', s.weapon === 'torpedo');
      this.slotMg.classList.toggle('active', s.weapon === 'mg');
      document.body.classList.toggle('weapon-mg', s.weapon === 'mg');
    }
    if (this.changed('switching', s.switching)) document.body.classList.toggle('switching', s.switching);
    if (this.changed('aiming', s.aiming)) document.body.classList.toggle('aiming', s.aiming);
    if (this.changed('overheated-body', s.mgOverheated))
      document.body.classList.toggle('overheated', s.mgOverheated);
    // The ring shows torpedo reload, or machine-gun heat.
    const ring = s.weapon === 'torpedo' ? s.reload : 1 - s.mgHeat;
    if (this.changed('ring', Math.round(ring * 40)))
      this.reloadRing.style.strokeDashoffset = `${125.7 * ring}`;
    if (this.changed('fp', s.firstPerson)) document.body.classList.toggle('fp', s.firstPerson);
    const fx = s.effects.map((e) => `${e.kind}:${Math.ceil(e.remaining * 4)}`).join(',');
    if (this.changed('fx', fx))
      this.effects.innerHTML = s.effects
        .map((e) => {
          const d = POWERUPS[e.kind];
          const c = `#${d.color.toString(16).padStart(6, '0')}`;
          return `<div class="effect"><b style="color:${c}">${d.icon}</b>${d.name}<div class="bar"><i style="width:${(e.remaining / e.duration) * 100}%;background:${c}"></i></div></div>`;
        })
        .join('');

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    }
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} fps`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  }

  /**
   * Aiming circle at the gun's projected impact point, sized by dispersion and coloured by the
   * penetration preview (green: penetrates, yellow: maybe, red: won't, white: not on a tank).
   */
  gun(
    x: number | null,
    y = 0,
    radius = 7,
    verdict: 'pen' | 'maybe' | 'noPen' | 'ricochet' | null = null,
  ): void {
    if (x === null) {
      this.gunMarker.style.display = 'none';
      return;
    }
    const r = Math.max(6, Math.min(220, radius));
    this.gunMarker.style.display = 'block';
    this.gunMarker.style.left = `${x}px`;
    this.gunMarker.style.top = `${y}px`;
    this.gunMarker.style.width = this.gunMarker.style.height = `${r * 2}px`;
    this.gunMarker.style.margin = `${-r}px 0 0 ${-r}px`;
    const v = verdict ?? 'none';
    if (this.changed('verdict', v)) this.gunMarker.className = `v-${v}`;
  }

  private feedEl = $('shot-feed');

  /** Short combat callout under the crosshair (penetrations, ricochets, crits). */
  feed(text: string, tone: 'good' | 'bad' | 'neutral'): void {
    const el = document.createElement('div');
    el.className = `feed ${tone}`;
    el.textContent = text;
    this.feedEl.prepend(el);
    while (this.feedEl.childElementCount > 4) this.feedEl.lastElementChild!.remove();
    setTimeout(() => el.remove(), 2600);
  }

  hit(): void {
    this.hitMarker.classList.remove('show');
    void this.hitMarker.offsetWidth;
    this.hitMarker.classList.add('show');
  }

  /** `angle` is the attacker direction relative to the camera (0 = ahead, positive = left). */
  damageFrom(angle: number): void {
    const el = document.createElement('div');
    el.className = 'dmg';
    el.style.transform = `rotate(${-angle}rad)`;
    this.dmg.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  message(title: string, sub = '', seconds = 2.5): void {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.banner.classList.add('show');
    this.bannerTimer = seconds;
  }
}

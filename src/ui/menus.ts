import type { Quality } from '../config';
import { LEVELS } from '../levels';
import { OBJECTIVES } from '../config';
import { OBJECTIVE_TILES, type LevelDef } from '../world/level';
import type { LevelBonus } from '../systems/scoring';
import { loadHighScores, type Settings } from '../core/storage';

export interface MenuActions {
  startLevel(index: number, fresh: boolean): void;
  resume(): void;
  quitToMenu(): void;
  settingsChanged(s: Settings): void;
  saveScore(initials: string): void;
  click(): void;
}

export interface LevelResult {
  levelIndex: number;
  kills: number;
  killPoints: number;
  objectivePoints: number;
  timesSpotted: number;
  bonus: LevelBonus;
  total: number;
  seconds: number;
}

const targetCount = (l: LevelDef): number =>
  l.map
    .join('')
    .split('')
    .filter((ch) => ch in OBJECTIVE_TILES).length;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** DOM menu screens. Each `show*` replaces the menu contents. */
export class Menus {
  private root = document.getElementById('menu')!;

  constructor(
    private readonly actions: MenuActions,
    private settings: Settings,
    private unlocked: () => number,
  ) {
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) this.actions.click();
    });
  }

  get visible(): boolean {
    return this.root.childElementCount > 0;
  }

  hide(): void {
    this.root.innerHTML = '';
  }

  private render(html: string, wire: Record<string, () => void>): void {
    this.root.innerHTML = html;
    for (const [id, fn] of Object.entries(wire))
      this.root.querySelector(`[data-act="${id}"]`)?.addEventListener('click', fn);
    (this.root.querySelector('.btn.primary, .btn:not(:disabled)') as HTMLElement | null)?.focus();
  }

  main(): void {
    const canContinue = this.unlocked() > 1;
    this.render(
      `<div class="screen">
        <h1 class="title">War<br><span>Tanks</span></h1>
        <p class="tag">One tank. Behind enemy lines. Strike and get out.</p>
        <div class="stack">
          <button class="btn primary" data-act="new">New Campaign</button>
          ${canContinue ? `<button class="btn" data-act="continue">Continue · Mission ${this.unlocked()}</button>` : ''}
          <button class="btn" data-act="levels">Level Select</button>
          <button class="btn" data-act="howto">How to Play</button>
          <button class="btn" data-act="settings">Settings</button>
          <button class="btn" data-act="scores">High Scores</button>
        </div>
      </div>`,
      {
        new: () => this.actions.startLevel(0, true),
        continue: () => this.actions.startLevel(this.unlocked() - 1, true),
        levels: () => this.levels(),
        howto: () => this.howTo(),
        settings: () => this.showSettings(() => this.main()),
        scores: () => this.scores(),
      },
    );
  }

  levels(): void {
    const unlocked = this.unlocked();
    const buttons = LEVELS.map(
      (l, i) =>
        `<button class="btn" data-act="l${i}" ${i >= unlocked ? 'disabled' : ''}>${i + 1}. ${esc(l.name)}<small>${i >= unlocked ? 'Locked' : `${targetCount(l)} targets · ${l.timeOfDay}`}</small></button>`,
    ).join('');
    const wire: Record<string, () => void> = { back: () => this.main() };
    LEVELS.forEach((_, i) => (wire[`l${i}`] = () => this.actions.startLevel(i, true)));
    this.render(
      `<div class="screen wide"><h2>Mission Select</h2><div class="levels">${buttons}</div>
        <button class="btn" data-act="back">Back</button></div>`,
      wire,
    );
  }

  howTo(back: () => void = () => this.main()): void {
    this.render(
      `<div class="screen wide"><h2>How to Play</h2>
        <p class="hint">You are a lone tank behind enemy lines. Each mission marks its <b>targets</b> on the minimap:
        fuel depots, artillery batteries and command posts. Destroy them all, then reach the green
        <b>extraction</b> beacon. You have one tank: if it's destroyed, the mission fails.</p>
        <div class="keys">
          <span><kbd>W</kbd> <kbd>S</kbd></span><span>Drive forward / reverse</span>
          <span><kbd>A</kbd> <kbd>D</kbd></span><span>Rotate hull</span>
          <span><kbd>1</kbd> / <kbd>2</kbd> / <kbd>Wheel</kbd></span><span>Select torpedo (explosive, splash) or machine gun (overheats)</span>
          <span><kbd>Left click</kbd></span><span>Fire the selected weapon (hold for the machine gun)</span>
          <span><kbd>Mouse</kbd></span><span>Look around: the gun turns and elevates to hit what's under the crosshair</span>
          <span><kbd>Right click</kbd></span><span>Sniper view (zoomed gunner sight)</span>
          <span><kbd>R</kbd> (hold, stopped)</span><span>Field-repair damaged tracks, turret or engine</span>
          <span><kbd>Z</kbd></span><span>Aim (keyboard alternative)</span>
          <span><kbd>V</kbd></span><span>Toggle third-person / gunner view</span>
          <span><kbd>Shift</kbd></span><span>Boost</span>
          <span><kbd>Tab</kbd></span><span>Expand minimap</span>
          <span><kbd>Esc</kbd></span><span>Pause</span>
        </div>
        <p class="hint"><b>Stealth:</b> enemies must spot you first. Moving, firing and open ground give you away;
        sitting still near trees, at night or out of their view cone keeps you hidden. Engines and gunfire are heard.
        Once a squad spots you it radios the others through the command post, and artillery shells
        your last known position (watch for red rings and keep moving).</p>
        <p class="hint"><b>Armor:</b> the aiming circle shows where the gun really points; it shrinks while you hold still. On an enemy it turns <b style="color:#5eff7a">green</b> (you'll penetrate), <b style="color:#ffd24a">yellow</b> (maybe) or <b style="color:#ff4d3d">red</b> (you won't). Aim for weak spots — lower front plate, commander cupola, sides, rear and engine deck — and angle your own front armor toward the enemy. Shallow hits ricochet.</p>
        <p class="hint"><b>Logistics:</b> torpedoes and MG rounds are limited. Supply crates refill ammo and patch the
        hull. The machine gun can't break walls or buildings, but sustained fire slowly wrecks a target.
        Glowing bonus carriers drop power-ups. Rear armour is weakest; depots explode violently.</p>
        <button class="btn" data-act="back">Back</button></div>`,
      { back },
    );
  }

  briefing(index: number, def: LevelDef, deploy: () => void): void {
    const targets = def.map
      .join('')
      .split('')
      .filter((ch) => ch in OBJECTIVE_TILES)
      .reduce<Record<string, number>>((acc, ch) => {
        const name = OBJECTIVES[OBJECTIVE_TILES[ch]].name;
        acc[name] = (acc[name] ?? 0) + 1;
        return acc;
      }, {});
    const list = Object.entries(targets)
      .map(([name, n]) => `<tr><td>${esc(name)}</td><td class="num">${n}</td></tr>`)
      .join('');
    this.render(
      `<div class="screen"><h2>Mission ${index + 1}: ${esc(def.name)}</h2>
        <p class="hint">${esc(def.briefing)}</p>
        <table><tr><th>Target</th><th class="num">Count</th></tr>${list}</table>
        <p class="hint">${esc(def.timeOfDay)} · ${def.reinforcements} reinforcement squads on call while a command post stands.</p>
        <div class="stack">
          <button class="btn primary" data-act="deploy">Deploy</button>
          <button class="btn" data-act="howto">How to Play</button>
          <button class="btn" data-act="menu">Main Menu</button>
        </div></div>`,
      {
        deploy,
        howto: () => this.howTo(() => this.briefing(index, def, deploy)),
        menu: () => this.actions.quitToMenu(),
      },
    );
  }

  showSettings(back: () => void): void {
    const s = this.settings;
    const q = (v: Quality): string => (s.quality === v ? 'selected' : '');
    this.render(
      `<div class="screen"><h2>Settings</h2>
        <div class="form">
          <label for="s-sens">Mouse sensitivity</label><input id="s-sens" type="range" min="0.2" max="3" step="0.1" value="${s.sensitivity}">
          <label for="s-inv">Invert Y</label><input id="s-inv" type="checkbox" ${s.invertY ? 'checked' : ''}>
          <label for="s-vol">Volume</label><input id="s-vol" type="range" min="0" max="1" step="0.05" value="${s.volume}">
          <label for="s-music">Music</label><input id="s-music" type="checkbox" ${s.music ? 'checked' : ''}>
          <label for="s-fov">Field of view</label><input id="s-fov" type="range" min="55" max="95" step="1" value="${s.fov}">
          <label for="s-q">Graphics quality</label>
          <select id="s-q"><option value="low" ${q('low')}>Low</option><option value="medium" ${q('medium')}>Medium</option><option value="high" ${q('high')}>High</option></select>
        </div>
        <button class="btn" data-act="back">Back</button></div>`,
      { back },
    );
    const val = (id: string): HTMLInputElement => this.root.querySelector(`#${id}`) as HTMLInputElement;
    const update = (): void => {
      this.settings = {
        sensitivity: Number(val('s-sens').value),
        invertY: val('s-inv').checked,
        volume: Number(val('s-vol').value),
        music: val('s-music').checked,
        fov: Number(val('s-fov').value),
        quality: (this.root.querySelector('#s-q') as HTMLSelectElement).value as Quality,
      };
      this.actions.settingsChanged(this.settings);
    };
    this.root.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', update));
  }

  scores(): void {
    const rows = loadHighScores()
      .map(
        (h, i) =>
          `<tr><td>${i + 1}</td><td>${esc(h.initials)}</td><td class="num">${h.level}</td><td class="num">${h.score.toLocaleString()}</td></tr>`,
      )
      .join('');
    this.render(
      `<div class="screen"><h2>High Scores</h2>
        ${rows ? `<table><tr><th>#</th><th>Name</th><th class="num">Level</th><th class="num">Score</th></tr>${rows}</table>` : '<p class="hint">No scores yet. Go make some.</p>'}
        <button class="btn" data-act="back">Back</button></div>`,
      { back: () => this.main() },
    );
  }

  pause(): void {
    this.render(
      `<div class="screen"><h2>Paused</h2><div class="stack">
        <button class="btn primary" data-act="resume">Resume</button>
        <button class="btn" data-act="settings">Settings</button>
        <button class="btn" data-act="howto">Controls</button>
        <button class="btn" data-act="quit">Quit to Menu</button></div></div>`,
      {
        resume: () => this.actions.resume(),
        settings: () => this.showSettings(() => this.pause()),
        howto: () => this.howTo(() => this.pause()),
        quit: () => this.actions.quitToMenu(),
      },
    );
  }

  /** Shown when pointer lock is lost without the pause menu (e.g. after alt-tab). */
  clickToResume(): void {
    this.root.innerHTML = '<div class="click-resume" data-act="resume">Click to resume</div>';
    this.root.firstElementChild!.addEventListener('click', () => this.actions.resume());
  }

  levelComplete(r: LevelResult, next: () => void): void {
    const last = r.levelIndex >= LEVELS.length - 1;
    const row = (k: string, v: number): string =>
      `<tr><td>${k}</td><td class="num">${v.toLocaleString()}</td></tr>`;
    this.render(
      `<div class="screen"><h2>${last ? 'Campaign Complete' : 'Mission Accomplished'}</h2>
        <p class="hint">${esc(LEVELS[r.levelIndex].name)}: extracted after ${Math.floor(r.seconds / 60)}:${String(Math.floor(r.seconds % 60)).padStart(2, '0')}.</p>
        <table>
          ${row('Targets destroyed', r.objectivePoints)}
          ${row(`Tanks destroyed (${r.kills}) and sabotage`, r.killPoints)}
          ${row('Hull integrity bonus', r.bonus.hull)}
          ${row(`Stealth bonus (spotted ${r.timesSpotted}×)`, r.bonus.stealth)}
          ${row('Time bonus', r.bonus.time)}
          <tr class="total"><td>Total score</td><td class="num">${r.total.toLocaleString()}</td></tr>
        </table>
        ${last ? this.scoreEntry(r.total) : ''}
        <div class="stack">${last ? '<button class="btn primary" data-act="menu">Main Menu</button>' : '<button class="btn primary" data-act="next">Next Mission</button><button class="btn" data-act="menu">Main Menu</button>'}</div></div>`,
      { next, menu: () => this.actions.quitToMenu(), save: () => this.saveScore() },
    );
  }

  gameOver(reason: string, score: number, levelIndex: number, qualifies: boolean): void {
    this.render(
      `<div class="screen"><h2>Game Over</h2>
        <p class="hint">${esc(reason)}</p>
        <table><tr class="total"><td>Final score</td><td class="num">${score.toLocaleString()}</td></tr></table>
        ${qualifies ? this.scoreEntry(score) : ''}
        <div class="stack">
          <button class="btn primary" data-act="retry">Retry Mission ${levelIndex + 1}</button>
          <button class="btn" data-act="menu">Main Menu</button></div></div>`,
      {
        retry: () => this.actions.startLevel(levelIndex, true),
        menu: () => this.actions.quitToMenu(),
        save: () => this.saveScore(),
      },
    );
  }

  private scoreEntry(score: number): string {
    if (score <= 0) return '';
    return `<div class="newscore"><label for="initials">New high score! Initials</label>
      <input id="initials" class="initials" maxlength="3" autocomplete="off">
      <button class="btn" data-act="save">Save</button></div>`;
  }

  private saveScore(): void {
    const input = this.root.querySelector('#initials') as HTMLInputElement | null;
    if (!input) return;
    const initials = (
      input.value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '') || 'AAA'
    ).slice(0, 3);
    this.actions.saveScore(initials);
    input.closest('.newscore')!.innerHTML = `<span class="hint">Saved as <b>${esc(initials)}</b>.</span>`;
  }
}

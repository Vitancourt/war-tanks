import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GradeShader, applyGrade } from './systems/grade';
import './style.css';
import { PERF } from './config';
import { GameLoop } from './core/loop';
import { Input } from './core/input';
import {
  addHighScore,
  loadHighScores,
  loadSettings,
  loadUnlocked,
  qualifiesForHighScore,
  saveSettings,
  saveUnlocked,
  type Settings,
} from './core/storage';
import { Sound } from './audio/sound';
import { Game, newSession, type GameResult, type Session } from './game';
import { LEVELS } from './levels';
import { terrainTestLevel } from './levels/terrainTest';
import { ScoreKeeper } from './systems/scoring';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { loadCityAssets, type CityAssets } from './world/assets';

type Mode = 'menu' | 'briefing' | 'playing' | 'paused' | 'ended';

const tmpSize = new THREE.Vector2();

class App {
  private canvas = document.getElementById('view') as HTMLCanvasElement;
  private renderer = new THREE.WebGLRenderer({
    canvas: this.canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  private camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 600);
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  /** Post-processing chain in use (Medium/High); Low renders directly. */
  private post = false;
  private input = new Input(this.canvas);
  private sound = new Sound();
  private hud = new Hud();
  private settings: Settings = loadSettings();
  private menus: Menus;
  private game: Game | null = null;
  private session: Session | null = null;
  private mode: Mode = 'menu';
  private lastResultScore = 0;
  private lastLevel = 0;
  private assets: CityAssets | null = null;

  constructor() {
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.composer = new EffectComposer(
      this.renderer,
      new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }),
    );
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.45, 0.9);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    this.menus = new Menus(
      {
        startLevel: (i, fresh) => this.startLevel(i, fresh),
        resume: () => this.resume(),
        quitToMenu: () => this.toMenu(),
        settingsChanged: (s) => this.applySettings(s),
        saveScore: (initials) =>
          addHighScore({ initials, score: this.lastResultScore, level: this.lastLevel + 1 }),
        click: () => {
          this.sound.unlock();
          this.sound.click();
        },
      },
      this.settings,
      loadUnlocked,
    );

    this.applySettings(this.settings);
    addEventListener('resize', () => this.resize());
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.locked && this.mode === 'playing') this.pause();
    });
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.mode === 'paused' && !this.menus.visible) this.menus.pause();
    });
    this.canvas.addEventListener('click', () => {
      if (this.mode === 'playing' && !this.input.locked) this.input.requestLock();
    });

    // Load the CC0 city models first (falls back to procedural props if they fail).
    document.getElementById('menu')!.innerHTML = '<div class="screen"><h2>Loading…</h2></div>';
    void loadCityAssets().then((assets) => {
      this.assets = assets;
      this.toMenu();
    });
    new GameLoop(
      (dt) => this.update(dt),
      (alpha, dt) => this.render(alpha, dt),
    ).start();
  }

  private applySettings(s: Settings): void {
    const qualityChanged = s.quality !== this.settings.quality;
    this.settings = s;
    saveSettings(s);
    const q = PERF[s.quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * q.renderScale);
    this.renderer.shadowMap.enabled = q.shadows;
    this.bloom.enabled = q.bloom;
    this.post = q.grade || q.bloom;
    this.sound.setVolume(s.volume);
    this.sound.setMusic(s.music);
    if (this.game) this.game.rig.baseFov = s.fov;
    this.resize();
    // Shadow maps and particle pools are allocated per level; rebuild the menu backdrop immediately.
    if (qualityChanged && this.mode === 'menu') this.loadDemo();
  }

  private resize(): void {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
  }

  private makeGame(index: number, session: Session, demo: boolean): Game {
    this.game?.dispose();
    const q = PERF[this.settings.quality];
    const game = new Game(
      index,
      new URLSearchParams(location.search).has('terrain') ? terrainTestLevel() : LEVELS[index],
      session,
      {
        camera: this.camera,
        input: this.input,
        sound: this.sound,
        hud: this.hud,
        settings: this.settings,
        shadows: q.shadows,
        shadowSize: q.shadowSize,
        particleCap: q.particles,
        pixelHeight: () => this.renderer.getDrawingBufferSize(tmpSize).y,
        renderer: this.renderer,
        assets: this.assets,
      },
      demo,
    );
    this.renderPass.scene = game.scene;
    applyGrade(this.grade.uniforms as typeof GradeShader.uniforms, game.def.timeOfDay);
    this.game = game;
    return game;
  }

  private loadDemo(): void {
    this.makeGame(0, newSession(new ScoreKeeper()), true);
  }

  private toMenu(): void {
    this.mode = 'menu';
    this.input.exitLock();
    this.hud.show(false);
    this.session = null;
    this.loadDemo();
    this.menus.main();
  }

  private startLevel(index: number, fresh: boolean): void {
    this.sound.unlock();
    if (fresh || !this.session) this.session = newSession(new ScoreKeeper());
    this.session.score.startLevel();
    const game = this.makeGame(index, this.session, false);
    game.onEnd = (r) => this.levelEnded(r);
    this.hud.show(false);
    this.mode = 'briefing';
    this.input.exitLock();
    this.menus.briefing(index, game.def, () => this.deploy());
  }

  /** Leaves the briefing screen and starts the mission (called from a click, so pointer lock is allowed). */
  private deploy(): void {
    const game = this.game;
    if (!game || this.mode !== 'briefing') return;
    this.menus.hide();
    this.hud.show(true);
    this.hud.setLevel(game.levelIndex, game.def.name);
    this.hud.message(`Mission ${game.levelIndex + 1}`, 'Destroy the targets, then reach extraction', 3.2);
    this.mode = 'playing';
    this.input.consumeMouse();
    this.input.requestLock();
  }

  private pause(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.sound.silenceEngine();
    this.menus.pause();
  }

  private resume(): void {
    if (this.mode !== 'paused') return;
    this.menus.hide();
    this.mode = 'playing';
    this.input.consumeMouse();
    this.input.requestLock();
    // If the browser refuses the lock (e.g. Esc cooldown), offer a click target.
    setTimeout(() => {
      if (this.mode === 'playing' && !this.input.locked) this.menus.clickToResume();
    }, 400);
  }

  private levelEnded(r: GameResult): void {
    const game = this.game!;
    const session = this.session!;
    this.mode = 'ended';
    this.hud.show(false);
    this.input.exitLock();
    this.sound.silenceEngine();
    this.lastLevel = game.levelIndex;
    if (r.won) {
      const objectivePoints = session.score.levelObjectivePoints;
      const killPoints = session.score.levelPoints - objectivePoints;
      const bonus = session.score.levelBonus(game.player.hp, game.timesSpotted, r.seconds);
      saveUnlocked(Math.min(LEVELS.length, game.levelIndex + 2));
      this.lastResultScore = session.score.total;
      this.menus.levelComplete(
        {
          levelIndex: game.levelIndex,
          kills: session.score.levelKills,
          killPoints,
          objectivePoints,
          timesSpotted: game.timesSpotted,
          bonus,
          total: session.score.total,
          seconds: r.seconds,
        },
        () => this.startLevel(game.levelIndex + 1, false),
      );
    } else {
      this.lastResultScore = session.score.total;
      this.menus.gameOver(
        r.reason,
        session.score.total,
        game.levelIndex,
        qualifiesForHighScore(loadHighScores(), session.score.total),
      );
    }
  }

  private update(dt: number): void {
    if (this.game && (this.mode === 'playing' || this.mode === 'menu' || this.mode === 'ended'))
      this.game.update(dt);
    this.input.endFrame();
  }

  private render(alpha: number, dt: number): void {
    if (this.game) this.game.render(this.mode === 'paused' ? 1 : alpha, this.mode === 'paused' ? 0 : dt);
    if (this.post) {
      this.grade.uniforms.uTime.value += dt;
      this.composer.render(dt);
    } else if (this.game) this.renderer.render(this.game.scene, this.camera);
  }
}

const app = new App();
// Debug handle for automated smoke tests (dev server only).
if (import.meta.env.DEV) (window as unknown as { __app: App }).__app = app;

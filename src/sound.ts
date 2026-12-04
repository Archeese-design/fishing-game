/**
 * Процедурный звук: никаких файлов, всё синтезируется в WebAudio.
 * Слой presentation - модель о звуке не знает, интерфейс подписывается на `GameEvent`.
 * Выключение запоминается в `fishing-sound-muted` и переживает перезагрузку.
 */
const MUTE_KEY = 'fishing-sound-muted';

/** Короткий звуковой сигнал: тон, форма волны, длительность. */
type Tone = { freq: number; to?: number; dur: number; type?: OscillatorType; gain?: number; delay?: number };

/** Наборы тонов на каждое событие боя. */
const CUES: Record<string, Tone[]> = {
  'cast-red': [{ freq: 190, to: 120, dur: 0.16, type: 'sine' }],
  'cast-yellow': [{ freq: 320, to: 420, dur: 0.16, type: 'triangle' }],
  'cast-green': [{ freq: 520, to: 780, dur: 0.22, type: 'triangle', gain: 0.16 }],
  bite: [
    { freq: 720, dur: 0.07, type: 'square', gain: 0.1 },
    { freq: 720, dur: 0.07, type: 'square', gain: 0.1, delay: 0.1 },
  ],
  landed: [
    { freq: 523, dur: 0.12, type: 'triangle' },
    { freq: 659, dur: 0.14, type: 'triangle', delay: 0.1 },
  ],
  escaped: [{ freq: 260, to: 150, dur: 0.24, type: 'sine' }],
  sold: [
    { freq: 660, dur: 0.1, type: 'square', gain: 0.09 },
    { freq: 880, dur: 0.14, type: 'square', gain: 0.09, delay: 0.09 },
  ],
  upgrade: [
    { freq: 392, dur: 0.1, type: 'triangle' },
    { freq: 523, dur: 0.1, type: 'triangle', delay: 0.09 },
    { freq: 784, dur: 0.16, type: 'triangle', delay: 0.18 },
  ],
  discard: [{ freq: 240, to: 180, dur: 0.12, type: 'sine' }],
  night: [{ freq: 300, to: 170, dur: 0.5, type: 'sine', gain: 0.12 }],
  lighthouse: [{ freq: 587, dur: 0.4, type: 'sine', gain: 0.13 }],
  lost: [{ freq: 300, to: 90, dur: 0.6, type: 'sawtooth', gain: 0.12 }],
};

/** Журнал без звука: приватный режим и старые браузеры не должны ломать игру. */
function safeStore(): Pick<Storage, 'getItem' | 'setItem'> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch { /* нет доступа */ }
  return {
    getItem: () => null,
    setItem: () => { /* играем без памяти выбора */ },
  };
}

export class Sound {
  private ctx: AudioContext | null = null;
  private muted: boolean;

  constructor() {
    const store = safeStore();
    this.muted = store.getItem(MUTE_KEY) === '1';
  }

  /** Выключен ли звук: интерфейс рисует по этому флагу подсветку кнопки. */
  get isMuted(): boolean {
    return this.muted;
  }

  /** Переключить звук; возвращает новое состояние. */
  toggle(): boolean {
    this.muted = !this.muted;
    safeStore().setItem(MUTE_KEY, this.muted ? '1' : '0');
    return this.muted;
  }

  /** Звук события. Неизвестное имя - тишина, неизвестное событие не должно ронять игру. */
  play(event: string): void {
    if (this.muted) return;
    const tones = CUES[event];
    if (!tones) return;
    const ctx = this.context();
    if (!ctx) return;
    // звук включается только после жеста человека: браузеры блокируют автозапуск
    if (ctx.state === 'suspended') void ctx.resume().catch(() => { /* нет разрешения */ });
    const now = ctx.currentTime;
    for (const tone of tones) {
      const at = now + (tone.delay ?? 0);
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.freq, at);
      if (tone.to !== undefined) {
        osc.frequency.linearRampToValueAtTime(tone.to, at + tone.dur);
      }
      // Короткая огибающая: без нечестного щелчка в начале и конце.
      const peak = tone.gain ?? 0.13;
      amp.gain.setValueAtTime(0.0001, at);
      amp.gain.linearRampToValueAtTime(peak, at + 0.012);
      amp.gain.exponentialRampToValueAtTime(0.0001, at + tone.dur);
      osc.connect(amp).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + tone.dur + 0.02);
    }
  }

  /** Ленивый контекст: до первого звука не занимаем ресурсы. */
  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }
}
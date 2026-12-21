import { clamp } from '../../../engine/mechanics/mechanics.js';
import { feedStep, minExtrusionTemp } from '../../../engine/processes/printing/filament.js';
import { clock, speeds } from '../../../engine/processes/printing/print-profile.js';
import { miniRocket, vaseName } from '../simulation/print-samples.js';

// Menu order and key functions follow Bambu Lab's P1 Series Printers
// Screen Operation Guide. This machine has the original, non-drying AMS.
const languages = [
  'English',
  'Deutsch',
  'Español',
  'Français',
  'Italiano',
  '日本語',
  'Nederlands',
  'Svenska',
  '中文',
];
const labels = [
  'Account|WLAN|SD Card|Device|Firmware|Accessories|Calibration|Auto-Sleep|Language|Factory Reset|Feeding|Fan|Light|Load|Unload|Retry|Print|Cancel|Ready to print|Printing|Paused|Print finish|Heating|Purging|Wiping|Calibrating',
  'Konto|WLAN|SD-Karte|Gerät|Firmware|Zubehör|Kalibrierung|Ruhemodus|Sprache|Zurücksetzen|Filament|Lüfter|Licht|Laden|Entladen|Erneut|Drucken|Abbruch|Druckbereit|Druckt|Pausiert|Druck fertig|Heizen|Spülen|Wischen|Kalibrieren',
  'Cuenta|WLAN|Tarjeta SD|Equipo|Firmware|Accesorios|Calibración|Reposo|Idioma|Restablecer|Filamento|Ventilador|Luz|Cargar|Descargar|Reintentar|Imprimir|Cancelar|Listo|Imprimiendo|Pausa|Finalizado|Calentando|Purgando|Limpiando|Calibrando',
  'Compte|WLAN|Carte SD|Appareil|Firmware|Accessoires|Étalonnage|Veille|Langue|Réinitialiser|Filament|Ventil.|Lumière|Charger|Décharger|Réessayer|Imprimer|Annuler|Prêt|Impression|Pause|Terminé|Chauffe|Purge|Essuyage|Étalonnage',
  'Account|WLAN|Scheda SD|Dispositivo|Firmware|Accessori|Calibrazione|Riposo|Lingua|Ripristina|Filamento|Ventola|Luce|Carica|Scarica|Riprova|Stampa|Annulla|Pronta|Stampa|In pausa|Fine stampa|Riscalda|Spurgo|Pulizia|Calibrazione',
  'アカウント|WLAN|SDカード|デバイス|ファームウェア|アクセサリー|校正|自動スリープ|言語|初期化|供給|ファン|ライト|ロード|アンロード|再試行|印刷|キャンセル|印刷準備完了|印刷中|一時停止|印刷完了|加熱中|排出中|清掃中|校正中',
  'Account|WLAN|SD-kaart|Apparaat|Firmware|Accessoires|Kalibratie|Slaapstand|Taal|Fabrieksreset|Filament|Ventilator|Licht|Laden|Lossen|Opnieuw|Printen|Annuleren|Gereed|Printen|Gepauzeerd|Voltooid|Opwarmen|Spoelen|Vegen|Kalibreren',
  'Konto|WLAN|SD-kort|Enhet|Firmware|Tillbehör|Kalibrering|Viloläge|Språk|Återställ|Matning|Fläkt|Ljus|Ladda|Mata ut|Försök|Skriv ut|Avbryt|Klar|Skriver ut|Pausad|Utskrift klar|Värmer|Rensar|Torkar|Kalibrerar',
  '账户|无线网络|存储卡|设备|固件|配件|校准|自动休眠|语言|恢复出厂设置|进退料|风扇|灯光|进料|退料|重试|打印|取消|准备打印|打印中|已暂停|打印完成|加热中|冲刷中|擦拭中|校准中',
].map(s => s.split('|'));
const defaults = { mode: 1, hotend: 0, heatbed: 0, fan: 0, lamp: false, loaded: true, nozzleSize: 0.4 };
const profile = { username: 'matvey', ssid: 'usefularts' };
const preferences = {
  sleep: 15,
  language: 0,
  nozzle: 1,
  inserted: true,
  cached: false,
  ...profile,
};
const sleepTimes = [5, 10, 15, 30, 60, 0];
const nozzles = [0.2, 0.4, 0.4, 0.6, 0.8];

export class PrinterPanel {
  constructor(printer) {
    this.p = printer;
    this.factory();
  }
  factory() {
    this.p.lastEdit = null;
    Object.assign(this.p, defaults);
    Object.assign(this, preferences);
    this.home();
  }
  home() {
    this.tab = 0;
    this.stack = [];
    this.row = -1;
    this.wake();
  }
  wake() {
    this.asleep = false;
    this.lastKey = Date.now();
  }
  snapshot() {
    const get = (obj, keys) => Object.fromEntries(Object.keys(keys).map(k => [k, obj[k]]));
    return { ...get(this, preferences), ...get(this.p, defaults), bed: this.p.bed, nozzleTemp: this.p.nozzle };
  }
  restore(saved) {
    for (const k of Object.keys(defaults)) this.p[k] = saved[k];
    for (const k of Object.keys(preferences)) this[k] = saved[k] ?? preferences[k];
    this.p.bed = saved.bed;
    this.p.nozzle = saved.nozzleTemp;
  }
  get page() {
    return this.stack.at(-1)?.page ?? ['home', 'controls', 'settings', 'files'][this.tab];
  }
  get state() {
    return this.stack.at(-1);
  }
  go(page, index = 0, data = {}) {
    this.stack.push({ page, previous: this.row, ...data });
    this.row = index;
  }
  back() {
    this.row = this.stack.pop()?.previous ?? -1;
  }
  notice(message) {
    this.go('notice', 0, { message });
  }
  confirm(message, action) {
    this.go('confirm', 0, { message, action });
  }
  translate(s) {
    const i = labels[0].indexOf(s);
    return i < 0 ? s : labels[this.language][i];
  }
  get content() {
    const p = this.p,
      { page, state } = this;
    const temp = (actual, target) => Math.round(actual) + '/' + target + '°C';
    const nozzle = temp(p.nozzle, p.hotend),
      bed = temp(p.bed, p.heatbed);
    const speed = speeds[p.mode] + '%';
    const off = this.sleep ? this.sleep + 'min' : 'Never';
    const lang = languages[this.language];
    const link = type => () => this.go('pair', 0, { type });
    const rows = [],
      ink = [];
    const text = (x, y, w, s, h = 15) => ink.push({ x, y, w, h, s: this.translate(s) });
    const add = (x, y, w, h, s, run, detail) => rows.push({ x, y, w, h, s: this.translate(s), run, detail });
    const button = (x, y, w, s, run) => add(x, y, w, 15, s, run);
    const open = (name, index) => () => this.go(name, index);
    const dismiss = () => this.back();
    const list = (items, w = 165) => {
      const offset = this.row >= items.length ? 0 : Math.max(0, this.row - 3);
      items.forEach(([name, run, value], i) => add(22, (i - offset) * 16, w, 15, name, run, value));
      if (items.length > 4) ink.push({ scroll: offset, total: items.length });
    };
    const lines = arr => arr.forEach((s, i) => text(24, i * 15, 164, s));
    const choices = (items, current, columns, run) =>
      items.forEach((s, i) => {
        const w = 165 / columns;
        button(
          22 + (i % columns) * w,
          Math.floor(i / columns) * 16,
          w - 1,
          (current === i ? '*' : '') + s,
          () => {
            run(i);
            dismiss();
          },
        );
      });
    const heater = (key, max) => () => this.go('adjust', 4, { key, max, value: p[key] });
    const jog = (id, dir) => () => {
      if (p.motionLocked) return this.notice('Motion locked');
      p.jog(id, dir);
    };
    const feed = direction => () => {
      if (p.feedError) return this.notice(p.feedError);
      p.jogExtruder(direction);
    };
    const feedStatus = p.feeding && (p.feeding.direction > 0 ? 'E +' : 'E −') +
      (feedStep-p.feeding.remaining).toFixed(1) + ' mm';
    const printFile = sample => {
      if (p.reading) return;
      if (p.started || p.calibration) return this.notice('Clear plate first');
      if (sample) return this.loadSample?.(sample);
      this.go('print');
    };
    const run = () => {
      if (p.done) return this.notice('Clear plate first');
      this.home();
      p.toggle();
    };
    if (page === 'home') {
      text(23, 0, 70, '♨ ' + nozzle);
      text(95, 0, 68, '▱ ' + bed);
      text(23, 16, 62, '➤ ' + speed);
      if (p.ams) text(158, 16, 31, 'AMS');
      text(23, 32, 107, p.status);
      if (p.started || p.calibration) text(134, 32, 52, clock(p.calibration || p.remaining));
      button(155, 48, 16, p.printing ? 'Ⅱ' : '▶', run);
      button(173, 48, 16, '■', () =>
        this.confirm(p.hasDeposit ? 'Stop and release?' : 'Stop printing?', () => {
          p.stop();
          if (p.canFlex) p.liftingPlate = true;
          else p.cancelJob();
        }),
      );
    } else if (page === 'controls') {
      list(
        [
          ['♨ ' + nozzle, heater('hotend', 300)],
          ['▱ ' + bed, heater('heatbed', 100)],
          ['➤ ' + speed, open('speed', 3 - p.mode)],
          ['Feeding', open('feed')],
          ['Fan', heater('fan', 100), p.fan + '%'],
          [
            'Light',
            () => {
              p.lamp = !p.lamp;
            },
            p.lamp ? 'ON' : 'OFF',
          ],
          ...(p.ams ? [['AMS', open('ams')]] : []),
        ],
        74,
      );
      const firstJog = rows.length;
      if (this.row < 4 || this.row >= firstJog) {
        button(100, 2, 21, '▲', feed(-1));
        button(100, 32, 21, '▼', feed(1));
        button(122, 2, 21, '▲', jog('Z', -1));
        button(122, 32, 21, '▼', jog('Z', 1));
        button(159, 2, 16, '▲', jog('Y', 1));
        button(159, 32, 16, '▼', jog('Y', -1));
        button(144, 17, 15, '◀', jog('X', -1));
        button(175, 17, 15, '▶', jog('X', 1));
        button(159, 17, 16, '⌂', () => {
          if (p.motionLocked) return this.notice('Motion locked');
          for (const id of ['X', 'Y', 'Z']) p.move(id, 0);
        });
        text(107, 17, 12, 'E');
        text(129, 17, 12, 'Z');
        const hint = this.row === firstJog ? 'Retract ' + feedStep + ' mm' :
          this.row === firstJog+1 ? 'Extrude ' + feedStep + ' mm' : 'E   Z   X/Y';
        text(103, 48, 83, feedStatus || hint);
      } else
        text(108, 23, 78, this.row === 6 ? 'Reset ID' : this.row === 5 ? (p.lamp ? 'ON' : 'OFF') : 'Part fan');
    } else if (page === 'adjust') {
      const { key, max, value } = state;
      text(23, 4, 76, { hotend: 'Nozzle', heatbed: 'Heatbed', fan: 'Fan' }[key]);
      text(23, 25, 66, value + (key === 'fan' ? '%' : '°C'));
      const step = n => () => {
        state.value = clamp(value + n, 0, max);
      };
      button(119, 0, 36, '+10', step(10));
      button(86, 21, 32, '−1', step(-1));
      button(156, 21, 32, '+1', step(1));
      button(119, 42, 36, '−10', step(-10));
      button(119, 21, 36, 'OK', () => {
        p[key] = value;
        if (key === 'hotend' && value < minExtrusionTemp) p.stop();
        dismiss();
      });
    } else if (page === 'speed') {
      choices(
        ['Ludicrous   166%', 'Sport       124%', 'Standard    100%', 'Silent       50%'],
        3 - p.mode,
        1,
        i => {
          p.mode = 3 - i;
        },
      );
    } else if (page === 'feed') {
      text(25, 2, 69, 'Feeding');
      text(25, 19, 68, p.loaded ? 'Loaded' : 'Empty');
      text(25, 35, 70, nozzle);
      if (feedStatus) text(25, 49, 70, feedStatus);
      const load = enabled => () => {
        if (p.hardwareError) return this.notice(p.hardwareError);
        if (p.printing) return this.notice('Pause before feeding');
        if (p.feeding || p.calibration) return this.notice('Printer busy');
        this.retry = enabled;
        if (p.nozzle < minExtrusionTemp) {
          p.hotend = p.profile.hotend;
          return this.notice('Heating · Retry at ' + minExtrusionTemp);
        }
        p.releaseStrand();
        p.lastEdit = null;
        p.loaded = enabled;
        p.extrude(enabled ? 40 : -40);
        this.notice(enabled ? 'Filament loaded' : 'Filament unloaded');
      };
      button(102, 0, 85, 'Load', load(true));
      button(102, 16, 85, 'Unload', load(false));
      button(102, 32, 85, 'Retry', load(this.retry ?? true));
      button(102, 48, 85, 'Extrude ' + feedStep + ' mm', feed(1));
    } else if (page === 'ams') {
      text(24, 5, 145, 'AMS 1 · Slot ' + (p.slot + 1));
      text(24, 18, 155, p.profile.lcd + ' · ' + p.filament.colours[0].toUpperCase());
      button(57, 30, 92, 'Reset ID', () => {
        dismiss();
        this.notice('AMS ID reset to 1');
      });
    } else if (page === 'settings') {
      const idle = fn => () => (p.printing || p.calibration || p.feeding ? this.notice('Printer busy') : fn());
      list([
        ['Account', link('username'), (this.username || 'Not logged in') + ' ›'],
        ['WLAN', link('ssid'), (this.ssid || 'Offline') + ' ›'],
        ['SD Card', open('card'), this.inserted ? '29.1 GB ›' : 'Ejected ›'],
        ['Device', open('device'), 'P1P ›'],
        ['Firmware', open('firmware'), 'SIM ›'],
        ['Accessories', open('accessories'), '›'],
        [
          'Calibration',
          idle(() =>
            p.hardwareError ? this.notice(p.hardwareError) : p.started || p.occupied
              ? this.notice('Clear plate first')
              : this.confirm('Calibrate? ~26 min', () => {
                  p.park();
                  p.calibration = 1560;
                  this.home();
                }),
          ),
          '›',
        ],
        ['Auto-Sleep', open('sleep', sleepTimes.indexOf(this.sleep)), off + ' ›'],
        ['Language', open('language', this.language), lang + ' ›'],
        [
          'Factory Reset',
          idle(() =>
            this.confirm('Reset settings?', () => {
              this.factory();
              p.reset();
            }),
          ),
          '›',
        ],
      ]);
    } else if (page === 'pair') {
      const account = state.type === 'username',
        name = this[state.type];
      lines([
        'Bambu Handy · simulator',
        name ? (account ? 'Account  ' : 'WLAN     ') + name : 'Pairing · offline demo',
        'No network access',
      ]);
      button(30, 48, 88, name ? (account ? 'Sign out' : 'Forget') : 'Simulate pair', () => {
        this[state.type] = name ? '' : profile[state.type];
        if (account && !name) this.ssid = profile.ssid;
        dismiss();
      });
      button(126, 48, 54, 'Back', dismiss);
    } else if (page === 'card') {
      text(22, 0, 150, 'SD Card');
      text(24, 18, 160, this.inserted ? (this.cached ? '8 MB' : '0 MB') + ' / 29.1 GB' : 'Ejected');
      if (this.inserted)
        button(25, 47, 72, 'Format', () =>
          this.confirm('Clear SD cache?', () => {
            this.cached = false;
          }),
        );
      button(105, 47, 76, this.inserted ? 'Eject' : 'Insert', () => {
        if (p.printing) return this.notice('Printer busy');
        this.inserted = !this.inserted;
        this.row = 0;
      });
    } else if (page === 'device' || page === 'firmware') {
      lines(
        page === 'device'
          ? [
              'Model     Bambu Lab P1P',
              'Printer     SIM-P1P-01',
              p.ams ? 'AMS1        SIM-AMS-01' : 'AMS1      Disconnected',
              'Printing time  ' + p.hours.toFixed(2) + 'h',
            ]
          : ['Firmware · simulation', 'Printer    01.06.00.00', p.ams ? 'AMS1       00.00.06.40' : ''],
      );
    } else if (page === 'accessories') {
      list([['Nozzle', open('nozzle', this.nozzle), p.nozzleSize + ' mm ›']]);
    } else if (page === 'nozzle') {
      list(
        nozzles.map((v, i) => [
          (this.nozzle === i ? '*' : ' ') + (i < 2 ? 'Stainless' : 'Hardened') + ' steel ' + v + 'mm',
          () => {
            if (p.feeding) return this.notice('Feeding in progress');
            if (p.started || p.calibration) return this.notice('Clear plate first');
            this.nozzle = i;
            p.nozzleSize = v;
            dismiss();
          },
        ]),
      );
    } else if (page === 'language') {
      choices(languages, this.language, 3, i => {
        this.language = i;
      });
      text(24, 48, 152, 'Version       00.00.00.03');
    } else if (page === 'sleep') {
      choices(
        sleepTimes.map(t => (t ? t + 'min' : 'Never')),
        sleepTimes.indexOf(this.sleep),
        3,
        i => {
          this.sleep = sleepTimes[i];
        },
      );
    } else if (page === 'files' || page === 'cache') {
      const file = ['G ' + p.fileName, printFile];
      if (!this.inserted) text(30, 16, 150, 'No SD card');
      else if (page === 'files') {
        const files = [['F cache', open('cache')], file];
        if (p.plan && p.plan.sample !== 'vase') files.push(['G ' + vaseName, () => printFile('vase')]);
        if (p.plan?.sample !== 'rocket') files.push(['G ' + miniRocket.name, () => printFile('rocket')]);
        list(files);
      }
      else if (this.cached) list([file]);
      else text(30, 16, 150, 'Empty folder');
    } else if (page === 'print' || page === 'confirm') {
      lines(
        page === 'print'
          ? [
              p.fileName,
              (p.filament.label || p.profile.lcd) + '   ' + (p.plan?.nozzle ?? p.nozzleSize) + 'mm   ' + clock(p.remaining),
              p.ams ? 'AMS 1 · Slot ' + (p.slot + 1) : 'External spool',
            ]
          : [state.message],
      );
      button(40, 48, 63, page === 'print' ? 'Print' : 'Yes', () => {
        dismiss();
        if (page === 'print') run();
        else state.action();
      });
      button(109, 48, 66, 'Cancel', dismiss);
    } else {
      text(25, 10, 161, state.message);
      button(78, 43, 55, 'OK', dismiss);
    }
    return { rows, ink, progress:page === 'home' ? p.progress : undefined };
  }
  tabAt(i) {
    this.stack = [];
    this.tab = i;
    this.row = -1;
  }
  press(key) {
    if (!this.p.powered) return;
    const asleep = this.asleep;
    this.wake();
    if (asleep) return;
    if (key === 'Pause') {
      if (this.p.calibration) {
        this.p.reset();
        return;
      }
      if (this.p.started) this.p.toggle();
      this.home();
      return;
    }
    if (key === 'Back') {
      this.back();
      return;
    }
    const { rows } = this.content;
    if (this.row < 0) {
      if (key === 'Up' || key === 'Down') this.tabAt((this.tab + (key === 'Up' ? 3 : 1)) % 4);
      else if ((key === 'Right' || key === 'OK') && rows.length) this.row = 0;
      return;
    }
    if (!rows.length) {
      this.back();
      return;
    }
    if (this.page === 'adjust') {
      const index = { Up: 0, Left: 1, Right: 2, Down: 3, OK: 4 }[key];
      this.row = index;
      rows[index].run();
      return;
    }
    if (key === 'OK') {
      rows[this.row]?.run();
      return;
    }
    const down = key === 'Down',
      right = key === 'Right';
    const vert = down || key === 'Up';
    const controlCount = this.p.ams ? 7 : 6;
    const inControlList = this.page === 'controls' && this.row < controlCount;
    if (inControlList && vert) {
      this.row = clamp(this.row + (down ? 1 : -1), 0, controlCount - 1);
      return;
    }
    if (inControlList && right && this.row >= 4) {
      rows[this.row].run();
      return;
    }
    // Directional navigation across the jog dials, choice grids and dialogs.
    const centre = r => [r.x + r.w / 2, r.y + r.h / 2];
    const [cx, cy] = centre(rows[this.row]);
    let best = Infinity,
      index;
    rows.forEach((r, i) => {
      if (this.page === 'controls' && i < controlCount && this.row >= controlCount && (vert || right)) return;
      const [x, y] = centre(r),
        u = vert ? y - cy : x - cx,
        v = vert ? x - cx : y - cy;
      if (u * (down || right ? 1 : -1) < 1) return;
      const score = Math.abs(u) + Math.abs(v) * 1.8;
      if (score < best) {
        index = i;
        best = score;
      }
    });
    if (index !== undefined) this.row = index;
    else if (key === 'Left') this.back();
    else if (right && rows[this.row].w > 110) rows[this.row].run();
  }
  tap(x, y) {
    if (!this.p.powered) return;
    const asleep = this.asleep;
    this.wake();
    if (asleep) return;
    if (x < 21) {
      this.tabAt(clamp(Math.floor(y / 16), 0, 3));
      return;
    }
    const { rows } = this.content;
    const index = rows.findIndex(r => x >= r.x && x < r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (index >= 0) {
      this.row = index;
      rows[index].run();
    }
  }
}

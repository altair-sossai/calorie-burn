import { test as base, expect, type Page } from '@playwright/test';
import { fmtClassTime, parseClassTime } from '../src/domain/classTime';

export type BleMode = 'device' | 'none' | 'error';

/**
 * Roda no navegador antes do app: relógio controlável (Date.now + __skew) e um Web Bluetooth falso que entrega
 * pacotes Keiser de verdade (17 bytes). O estado que precisa sobreviver a um refresh (skew e bike autorizada) fica
 * no sessionStorage.
 */
function installStubs(mode: BleMode) {
  const w = window as unknown as Record<string, unknown> & { __advert: (o: Record<string, unknown>) => void };
  const ss = window.sessionStorage;
  const realNow = Date.now.bind(Date);
  Date.now = () => realNow() + (Number(ss.getItem('__skew')) || 0);
  w.__watchCalls = 0;
  if (mode === 'none') {
    Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true });
    return;
  }
  const listeners = new Set<(ev: unknown) => void>();
  const device = {
    id: 'dev1',
    addEventListener: (_: string, fn: (ev: unknown) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (ev: unknown) => void) => listeners.delete(fn),
    watchAdvertisements: () => { (w.__watchCalls as number)++; return Promise.resolve(); },
    unwatchAdvertisements: () => {},
  };
  // relógio de batimentos: conexão GATT com o serviço padrão 0x180D; sobrevive a um refresh como aparelho autorizado
  const hrFns = new Set<() => void>();
  const offFns = new Set<() => void>();
  let connected = false;
  const char = {
    value: undefined as DataView | undefined,
    startNotifications: () => Promise.resolve(),
    addEventListener: (_: string, fn: () => void) => hrFns.add(fn),
    removeEventListener: (_: string, fn: () => void) => hrFns.delete(fn),
  };
  const drop = () => { if (connected) { connected = false; offFns.forEach((fn) => fn()); } };
  const gatt = {
    get connected() { return connected; },
    connect: () => {
      if (w.__watchFails) return Promise.reject(Object.assign(new Error('Relógio fora de alcance'), { name: 'NetworkError' }));
      connected = true;
      w.__watchConnects = ((w.__watchConnects as number) || 0) + 1;
      return Promise.resolve(gatt);
    },
    disconnect: drop,
    getPrimaryService: () => Promise.resolve({ getCharacteristic: () => Promise.resolve(char) }),
  };
  const band = {
    id: 'band1',
    name: 'Xiaomi Smart Band 10 7E84',
    gatt,
    addEventListener: (_: string, fn: () => void) => offFns.add(fn),
    removeEventListener: (_: string, fn: () => void) => offFns.delete(fn),
    watchAdvertisements: () => { throw new Error('o relógio não é bike'); },
  };
  w.__bandDrop = drop;
  w.__heart = (bpm: number) => {
    if (!connected) return;
    char.value = new DataView(new Uint8Array([0, bpm]).buffer);
    hrFns.forEach((fn) => fn());
  };
  const bt = {
    getDevices: () => Promise.resolve([...(ss.getItem('__authorized') ? [device] : []), ...(ss.getItem('__bandAuthorized') ? [band] : [])]),
    requestDevice: (opts: { optionalServices?: string[] }) => {
      w.__lastRequest = opts;
      if (mode !== 'error' && opts.optionalServices?.includes('0000180d-0000-1000-8000-00805f9b34fb')) {
        ss.setItem('__bandAuthorized', '1');
        return Promise.resolve(band);
      }
      if (mode === 'error') return Promise.reject(Object.assign(new Error('Falha simulada'), { name: 'NetworkError' }));
      ss.setItem('__authorized', '1');
      return Promise.resolve(device);
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  Object.defineProperty(navigator, 'bluetooth', { value: bt, configurable: true });
  w.__advert = (o) => {
    const dv = new DataView(new ArrayBuffer(17));
    dv.setUint8(2, o.realtime === false ? 1 : 0);
    dv.setUint8(3, (o.id as number) ?? 7);
    dv.setUint16(4, Math.round(((o.rpm as number) ?? 80) * 10), true);
    dv.setUint16(6, 1300, true);
    dv.setUint16(8, (o.watts as number) ?? 150, true);
    dv.setUint16(10, (o.kcal as number) ?? 30, true);
    dv.setUint16(14, 0x8000 | 100, true);
    dv.setUint8(16, 12);
    const ev = { manufacturerData: new Map([[0x0102, dv]]) };
    listeners.forEach((fn) => fn(ev));
  };
}

export class AppDriver {
  constructor(readonly page: Page) {}
  $ = (id: string) => this.page.locator('#' + id);

  async open() {
    await this.page.goto('/');
    await expect(this.page.getByTestId('phone')).toBeVisible();
  }
  async reload() {
    await this.page.reload();
    await expect(this.page.getByTestId('phone')).toBeVisible();
  }
  /** avança o relógio do app (Date.now) */
  async advance(ms: number) {
    await this.page.evaluate((ms) => sessionStorage.setItem('__skew', String((Number(sessionStorage.getItem('__skew')) || 0) + ms)), ms);
  }
  /** espera o relógio de 1 s do app redesenhar */
  async tick() {
    await this.page.waitForTimeout(1150);
  }
  async advert(o: { id?: number; rpm?: number; watts?: number; kcal?: number; realtime?: boolean } = {}) {
    await this.page.evaluate((o) => (window as unknown as { __advert: (o: unknown) => void }).__advert(o), o);
  }
  /** o relógio manda um batimento (só chega se estiver conectado) */
  async heart(bpm: number) {
    await this.page.evaluate((bpm) => (window as unknown as { __heart: (n: number) => void }).__heart(bpm), bpm);
  }
  /** pareia o relógio falso pela linha da tela Configurar e fecha a tela dele */
  async pairWatch() {
    await this.$('heartRow').click();
    await this.$('heartPair').click();
    await expect(this.$('heartName')).toHaveText('Xiaomi Smart Band 10 7E84');
    await this.$('heartClose').click();
  }
  /** abre o menu "Ajustes" do topo e toca numa opção (live, bikes, clock, ftp, plan, heart, profile, end) */
  async menu(item: 'live' | 'bikes' | 'clock' | 'ftp' | 'plan' | 'heart' | 'profile' | 'end') {
    await this.$('navMenu').click();
    await this.$(`menu-${item}`).click();
    await expect(this.$('menuModal')).toHaveCount(0);
  }
  async watchCalls(): Promise<number> {
    return this.page.evaluate(() => (window as unknown as { __watchCalls: number }).__watchCalls);
  }
  /** com o relógio aberto: toca no tempo, digita e confirma (Enter) */
  async typeRemaining(text: string) {
    await this.$('clockTime').click();
    await this.$('clockInput').fill(text);
    await this.$('clockInput').press('Enter');
  }
  /**
   * Acerta o relógio pelo tempo já passado da aula (qualquer formato do parseClassTime): abre o relógio pelo menu Ajustes, toca no
   * tempo e digita o que falta (aula de `total` min); depois OK, ou play se o relógio estava parado.
   */
  async setClock(elapsed: string, total = 45) {
    await this.menu('clock');
    await this.typeRemaining(fmtClassTime(total - parseClassTime(elapsed)!));
    await expect(this.$('clockInput')).toHaveCount(0);
    if (await this.$('clockPlay').count()) await this.$('clockPlay').click();
    else await this.$('clockOk').click();
    await expect(this.$('clockModal')).toHaveCount(0);
  }
  cards() {
    return this.page.locator('#intervals').getByTestId('interval');
  }
  card(num: number | string) {
    return this.cards().filter({ has: this.page.getByTestId('interval-num').filter({ hasText: new RegExp(`^${num}`) }) });
  }
  async states(): Promise<string> {
    return (await this.cards().evaluateAll((els) => els.map((e) => { const st = e.getAttribute('data-state'); return st === 'locked' ? '-' : st; }))).join(',');
  }
  async tickLeft(num: number): Promise<number | null> {
    const t = this.card(num).getByTestId('interval-tick');
    return (await t.count()) ? parseFloat((await t.getAttribute('style'))!.replace(/[^\d.]/g, '')) : null;
  }
  /** cadastra a Bike 7 pelo Bluetooth falso (na tela Configurar) e seleciona */
  async pairBike7() {
    await this.$('scan').click();
    await this.advert({ id: 7 });
    await this.page.locator('#detectedList [data-act="add"]').click();
    await this.page.locator('#bikeList').getByTestId('bike-select').filter({ hasText: 'Bike 7' }).click();
  }
  /** "Iniciar aula" e play no relógio (parado no tempo total) */
  async start() {
    await this.$('startBtn').click();
    await this.$('clockPlay').click();
    await expect(this.$('live')).toBeVisible();
  }
  async startWithSim() {
    await this.page.locator('#bikeList').getByTestId('bike-select').filter({ hasText: 'Bike simulada' }).click();
    await this.start();
  }
}

export const test = base.extend<{ ble: BleMode; app: AppDriver }>({
  ble: ['device', { option: true }],
  app: async ({ page, ble }, use) => {
    const errors: string[] = [];
    const dialogs: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // o app não usa prompt/alert/confirm (tudo é modal próprio): qualquer caixa nativa é bug
    page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); void d.dismiss(); });
    await page.addInitScript(installStubs, ble);
    await use(new AppDriver(page));
    expect(errors, 'erros de JavaScript na página').toEqual([]);
    expect(dialogs, 'caixas nativas (prompt/alert/confirm)').toEqual([]);
  },
});

export { expect };

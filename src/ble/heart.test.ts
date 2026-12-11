import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeClock } from '../testing/helpers';
import { HEART_CONNECT_MS, HEART_RETRY_MS, HEART_SILENT_MS, HR_SERVICE, HeartMonitor, parseHeartRate, type HeartBluetoothApi, type HeartDevice, type HeartPaired } from './heart';

const dv = (...bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);
const named = (name: string) => Object.assign(new Error(name), { name });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('parseHeartRate', () => {
  it('bpm em 8 bits', () => expect(parseHeartRate(dv(0x00, 142))).toBe(142));
  it('bpm em 16 bits (little-endian)', () => expect(parseHeartRate(dv(0x01, 0x2c, 0x01))).toBe(300));
  it('com contato e intervalos RR no fim', () => expect(parseHeartRate(dv(0x16, 98, 0x10, 0x03))).toBe(98));
  it('fora do pulso (contato suportado e ausente) = null', () => expect(parseHeartRate(dv(0x04, 98))).toBeNull());
  it('zero = null', () => expect(parseHeartRate(dv(0x00, 0))).toBeNull());
  it('pacote curto = null', () => {
    expect(parseHeartRate(dv(0x00))).toBeNull();
    expect(parseHeartRate(dv(0x01, 90))).toBeNull();
  });
});

function fakeBand(id = 'band1') {
  const hr = new Set<() => void>();
  const off = new Set<() => void>();
  const char = {
    value: undefined as unknown,
    startNotifications: vi.fn(async () => {}),
    addEventListener: (_t: string, fn: () => void) => void hr.add(fn),
    removeEventListener: (_t: string, fn: () => void) => void hr.delete(fn),
  };
  const gatt = {
    connected: false,
    connect: vi.fn(async () => { gatt.connected = true; return gatt; }),
    disconnect: vi.fn(() => { if (gatt.connected) { gatt.connected = false; off.forEach((fn) => fn()); } }),
    getPrimaryService: vi.fn(async (_id: string) => ({ getCharacteristic: async () => char })),
  };
  return {
    id, name: 'Xiaomi Smart Band 10 7E84', gatt, hr, off,
    addEventListener: (_t: string, fn: () => void) => void off.add(fn),
    removeEventListener: (_t: string, fn: () => void) => void off.delete(fn),
    forget: vi.fn(async () => {}),
    emit(...bytes: number[]) { char.value = dv(...bytes); hr.forEach((fn) => fn()); },
    drop() { gatt.disconnect(); },
  };
}

function setup(api: Partial<HeartBluetoothApi> | undefined, o: { paired?: HeartPaired; hidden?: boolean; filter?: string } = {}) {
  const clock = fakeClock();
  const state = { paired: o.paired ?? null as HeartPaired | null };
  const bpms: number[] = [];
  const choosing: boolean[] = [];
  const mon = new HeartMonitor({
    bluetooth: () => api && ({ requestDevice: vi.fn(), ...api } as HeartBluetoothApi),
    now: clock.now,
    isHidden: () => !!o.hidden,
    paired: () => state.paired,
    onPaired: (p) => { state.paired = p; },
    onReading: (b) => bpms.push(b),
    onChange: vi.fn(),
    filter: () => o.filter ?? '',
    onChoosing: (open) => choosing.push(open),
  });
  return { mon, clock, bpms, state, choosing };
}
const picks = (d: ReturnType<typeof fakeBand>) => vi.fn(async (_opts: unknown) => d as unknown as HeartDevice);
const remembers = (d: ReturnType<typeof fakeBand>) => vi.fn(async () => [d as unknown as HeartDevice]);
const PAIRED = { id: 'band1', name: 'Xiaomi Smart Band 10 7E84' };

describe('HeartMonitor.pair', () => {
  it('sem Web Bluetooth avisa que não é suportado', async () => {
    expect(await setup(undefined).mon.pair()).toEqual({ kind: 'unsupported' });
  });

  it('conecta, guarda o relógio e passa a receber os batimentos', async () => {
    const band = fakeBand();
    const requestDevice = picks(band);
    const { mon, bpms, state } = setup({ requestDevice });
    expect(await mon.pair()).toEqual({ kind: 'started' });
    expect(requestDevice.mock.calls[0][0]).toMatchObject({ filters: expect.arrayContaining([{ services: [HR_SERVICE] }, { namePrefix: 'Xiaomi' }]), optionalServices: [HR_SERVICE] });
    expect(mon.status).toBe('connected');
    expect(state.paired).toEqual(PAIRED);
    band.emit(0, 120);
    band.emit(0, 0); // sem leitura: ignora
    band.emit(0, 121);
    expect(bpms).toEqual([120, 121]);
  });

  it('"mostrar todos" não filtra', async () => {
    const requestDevice = picks(fakeBand());
    await setup({ requestDevice }).mon.pair(true);
    expect(requestDevice).toHaveBeenCalledWith({ acceptAllDevices: true, optionalServices: [HR_SERVICE] });
  });

  it('cancelar o seletor não é erro', async () => {
    const { mon } = setup({ requestDevice: vi.fn().mockRejectedValue(named('NotFoundError')) });
    expect(await mon.pair()).toEqual({ kind: 'cancelled' });
  });

  it('erro que é só um número (Bluefy) volta com a etapa em que falhou', async () => {
    const band = fakeBand();
    band.gatt.connect.mockRejectedValueOnce(2);
    expect(await setup({ requestDevice: picks(band) }).mon.pair()).toEqual({ kind: 'error', error: 2, step: 'conectar' });
    expect(await setup({ requestDevice: vi.fn().mockRejectedValue(2) }).mon.pair()).toEqual({ kind: 'error', error: 2, step: 'escolher o aparelho' });
  });

  it('aparelho sem o serviço de batimentos: erro explicando, e não fica pareado', async () => {
    const band = fakeBand();
    band.gatt.getPrimaryService.mockRejectedValue(named('NotFoundError'));
    const { mon, state } = setup({ requestDevice: picks(band) });
    const r = await mon.pair();
    expect(r).toMatchObject({ kind: 'error', error: { name: 'sem batimentos' }, step: 'achar os batimentos' });
    expect(state.paired).toBeNull();
    expect(mon.status).toBe('idle');
    expect(band.gatt.connected).toBe(false);
  });
});

describe('HeartMonitor.pair: filtro e seletor', () => {
  it('com filtro configurado, o seletor lista só quem começa com ele', async () => {
    const requestDevice = picks(fakeBand());
    await setup({ requestDevice }, { filter: ' Xiaomi Smart Band 10 7E84 ' }).mon.pair();
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(requestDevice.mock.calls[0][0]).toEqual({ filters: [{ namePrefix: 'Xiaomi Smart Band 10 7E84' }], optionalServices: [HR_SERVICE] });
  });

  it('filtro por nome não aceito pelo navegador: tenta com o geral', async () => {
    const band = fakeBand();
    const requestDevice = vi.fn().mockRejectedValueOnce(named('TypeError')).mockResolvedValueOnce(band);
    const { mon } = setup({ requestDevice }, { filter: 'Amazfit' });
    expect(await mon.pair()).toEqual({ kind: 'started' });
    expect(requestDevice.mock.calls[1][0]).toMatchObject({ filters: expect.arrayContaining([{ services: [HR_SERVICE] }]) });
  });

  it('"mostrar todos" ignora o filtro', async () => {
    const requestDevice = picks(fakeBand());
    await setup({ requestDevice }, { filter: 'Amazfit' }).mon.pair(true);
    expect(requestDevice).toHaveBeenCalledWith({ acceptAllDevices: true, optionalServices: [HR_SERVICE] });
  });

  it('avisa quando o seletor abre e fecha, inclusive ao cancelar', async () => {
    const band = fakeBand();
    const s1 = setup({ requestDevice: picks(band) });
    await s1.mon.pair();
    expect(s1.choosing).toEqual([true, false]);
    const s2 = setup({ requestDevice: vi.fn().mockRejectedValue(named('NotFoundError')) });
    await s2.mon.pair();
    expect(s2.choosing).toEqual([true, false]);
  });

  it('solta a conexão com o relógio antes de abrir o seletor (conectado, ele some da lista)', async () => {
    const band = fakeBand();
    let connectedWhenOpened: boolean | undefined;
    const requestDevice = vi.fn(async () => { connectedWhenOpened = band.gatt.connected; return band as unknown as HeartDevice; });
    const { mon } = setup({ requestDevice });
    await mon.pair();
    expect(connectedWhenOpened).toBe(false);
    expect(band.gatt.connected).toBe(true);
    await mon.pair();
    expect(connectedWhenOpened).toBe(false);
    expect(mon.status).toBe('connected');
  });

  it('com o seletor aberto não reconecta sozinho, e uma tentativa que termina nessa hora é desfeita', async () => {
    const band = fakeBand();
    let finish!: () => void;
    band.gatt.connect.mockImplementationOnce(() => new Promise((ok) => { finish = () => { band.gatt.connected = true; ok(band.gatt); }; }));
    let pick!: (d: HeartDevice) => void;
    const requestDevice = vi.fn(() => new Promise<HeartDevice>((ok) => { pick = ok; }));
    const { mon, clock } = setup({ requestDevice, getDevices: remembers(band) }, { paired: PAIRED });
    void mon.resume(true); // tentativa automática pendurada
    await new Promise((r) => setTimeout(r));
    const p = mon.pair();
    finish();
    await new Promise((r) => setTimeout(r));
    expect(band.gatt.connected).toBe(false);
    clock.advance(HEART_RETRY_MS);
    await mon.resume(true);
    expect(band.gatt.connect).toHaveBeenCalledTimes(1);
    pick(band as unknown as HeartDevice);
    expect(await p).toEqual({ kind: 'started' });
    expect(mon.status).toBe('connected');
  });
});

describe('HeartMonitor.resume', () => {
  it('sem relógio pareado não faz nada', async () => {
    const getDevices = vi.fn(async () => []);
    await setup({ getDevices }).mon.resume(true);
    expect(getDevices).not.toHaveBeenCalled();
  });

  it('com a página escondida não faz nada', async () => {
    const getDevices = vi.fn(async () => []);
    await setup({ getDevices }, { paired: PAIRED, hidden: true }).mon.resume(true);
    expect(getDevices).not.toHaveBeenCalled();
  });

  it('depois do refresh conecta no relógio que o navegador lembra', async () => {
    const band = fakeBand();
    const { mon, bpms } = setup({ getDevices: remembers(band) }, { paired: PAIRED });
    await mon.resume(true);
    expect(mon.status).toBe('connected');
    band.emit(0, 99);
    expect(bpms).toEqual([99]);
  });

  it('não conecta em outro aparelho autorizado', async () => {
    const other = fakeBand('outro');
    const { mon } = setup({ getDevices: remembers(other) }, { paired: PAIRED });
    await mon.resume(true);
    expect(other.gatt.connect).not.toHaveBeenCalled();
  });

  it('caiu: reconecta sozinho, sem duplicar leituras e respeitando o intervalo', async () => {
    const band = fakeBand();
    const { mon, clock, bpms } = setup({ requestDevice: picks(band) });
    await mon.pair();
    band.drop();
    expect(mon.status).toBe('idle');
    await mon.resume(false);
    expect(band.gatt.connect).toHaveBeenCalledTimes(1); // cedo demais
    clock.advance(HEART_RETRY_MS);
    await mon.resume(false);
    expect(mon.status).toBe('connected');
    band.emit(0, 110);
    expect(bpms).toEqual([110]);
  });

  it('conectado mas mudo: derruba e conecta de novo', async () => {
    const band = fakeBand();
    const { mon, clock } = setup({ requestDevice: picks(band) });
    await mon.pair();
    clock.advance(HEART_SILENT_MS - 1);
    await mon.resume(false);
    expect(band.gatt.connect).toHaveBeenCalledTimes(1);
    band.emit(4, 90); // fora do pulso, mas vivo
    clock.advance(HEART_SILENT_MS - 1);
    await mon.resume(false);
    expect(band.gatt.connect).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await mon.resume(false);
    expect(band.gatt.connect).toHaveBeenCalledTimes(2);
    expect(mon.status).toBe('connected');
  });

  it('tentativa pendurada é abandonada, e a resposta atrasada dela é ignorada', async () => {
    const band = fakeBand();
    let late!: () => void;
    band.gatt.connect.mockImplementationOnce(() => new Promise((ok) => { late = () => ok(band.gatt); }));
    const { mon, clock, bpms } = setup({ getDevices: remembers(band) }, { paired: PAIRED });
    void mon.resume(true);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(mon.status).toBe('connecting');
    clock.advance(HEART_CONNECT_MS);
    await mon.resume(false);
    expect(mon.status).toBe('connected');
    late();
    await new Promise((r) => setTimeout(r));
    expect(mon.status).toBe('connected');
    band.emit(0, 100);
    expect(bpms).toEqual([100]);
  });
});

describe('HeartMonitor: reconectar, remover e soltar', () => {
  it('reconnect usa o aparelho já autorizado, sem abrir o seletor', async () => {
    const band = fakeBand();
    const requestDevice = picks(band);
    const { mon } = setup({ requestDevice });
    await mon.pair();
    band.drop();
    expect(await mon.reconnect()).toEqual({ kind: 'started' });
    expect(requestDevice).toHaveBeenCalledTimes(1);
  });

  it('reconnect depois do refresh, se o navegador não lembra, abre o seletor', async () => {
    const requestDevice = picks(fakeBand());
    const { mon } = setup({ requestDevice }, { paired: PAIRED });
    await mon.reconnect();
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(mon.status).toBe('connected');
  });

  it('falha ao reconectar mantém o aparelho pra tentar de novo', async () => {
    const band = fakeBand();
    const { mon } = setup({ requestDevice: picks(band) });
    await mon.pair();
    band.drop();
    band.gatt.connect.mockRejectedValueOnce(named('NetworkError'));
    expect(await mon.reconnect()).toMatchObject({ kind: 'error', error: { name: 'NetworkError' } });
    expect(mon.status).toBe('idle');
    expect(await mon.reconnect()).toEqual({ kind: 'started' });
  });

  it('forget desconecta, devolve a permissão e para as leituras', async () => {
    const band = fakeBand();
    const { mon, bpms, state } = setup({ requestDevice: picks(band) });
    await mon.pair();
    state.paired = null;
    mon.forget();
    expect(band.gatt.connected).toBe(false);
    expect(band.forget).toHaveBeenCalled();
    band.emit(0, 100);
    expect(bpms).toEqual([]);
    expect(band.off.size).toBe(0);
  });

  it('remover enquanto conecta não deixa a conexão presa nem pareia de novo', async () => {
    const band = fakeBand();
    let finish!: () => void;
    band.gatt.connect.mockImplementationOnce(() => new Promise((ok) => { finish = () => { band.gatt.connected = true; ok(band.gatt); }; }));
    const { mon, state } = setup({ requestDevice: picks(band) });
    const p = mon.pair();
    await new Promise((r) => setTimeout(r));
    mon.forget();
    finish();
    await p;
    expect(band.gatt.connected).toBe(false);
    expect(state.paired).toBeNull();
    expect(mon.status).toBe('idle');
  });

  it('release solta o relógio', async () => {
    const band = fakeBand();
    const { mon } = setup({ requestDevice: picks(band) });
    await mon.pair();
    mon.release();
    expect(band.gatt.connected).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../testing/helpers';
import { KEYS, loadBikes, loadClass, loadConfig, loadHeart, loadHeartFilter, loadProfile, saveClass, saveConfig, saveHeart, saveHeartFilter, saveProfile } from './storage';

describe('relógio', () => {
  it('ida e volta, e remover', () => {
    const kv = memoryStorage();
    expect(loadHeart(kv)).toBeNull();
    saveHeart(kv, { id: 'a', name: 'Band' });
    expect(loadHeart(kv)).toEqual({ id: 'a', name: 'Band' });
    saveHeart(kv, null);
    expect(loadHeart(kv)).toBeNull();
  });

  it('filtro da busca: ida e volta, vazio por padrão e ignora lixo', () => {
    const kv = memoryStorage();
    expect(loadHeartFilter(kv)).toBe('');
    saveHeartFilter(kv, 'Xiaomi Smart Band 10 7E84');
    expect(loadHeartFilter(kv)).toBe('Xiaomi Smart Band 10 7E84');
    expect(loadHeartFilter(memoryStorage({ [KEYS.heartFilter]: 3 }))).toBe('');
  });

  it('ignora lixo', () => {
    expect(loadHeart(memoryStorage({ [KEYS.heart]: { id: 3 } }))).toBeNull();
    expect(loadHeart(memoryStorage({ [KEYS.heart]: { id: 'a' } }))).toEqual({ id: 'a', name: 'Relógio' });
  });
});

describe('config', () => {
  it('ida e volta', () => {
    const kv = memoryStorage();
    const cfg = { goal: 600, total: 50, interval: 10, startKcal: 20, ftp: 210, chosen: 7 };
    saveConfig(kv, cfg);
    expect(loadConfig(kv)).toEqual(cfg);
  });

  it('ignora lixo e campos inválidos', () => {
    expect(loadConfig(memoryStorage({ [KEYS.cfg]: { goal: 'x', ftp: 180, chosen: null } }))).toEqual({ ftp: 180 });
    const kv = memoryStorage();
    kv.setItem(KEYS.cfg, '{quebrado');
    expect(loadConfig(kv)).toEqual({});
  });
});

describe('bikes', () => {
  it('aceita o formato atual e o antigo [{bikeId,name}]', () => {
    expect(loadBikes(memoryStorage({ [KEYS.bikes]: [7, 12] }))).toEqual([7, 12]);
    expect(loadBikes(memoryStorage({ [KEYS.bikes]: [{ bikeId: 3, name: 'x' }, 5, 'y', null] }))).toEqual([3, 5]);
    expect(loadBikes(memoryStorage())).toEqual([]);
  });
});

describe('aula', () => {
  const iv = { start: 0, end: 8, baseline: 0, goal: 124 };
  const cls = { startedAt: 123, intervals: [iv], confirmedIdx: 1, history: [[iv]], clock: { at: 5, min: 8 }, kcal: 130 };

  it('ida e volta', () => {
    const kv = memoryStorage();
    saveClass(kv, cls);
    expect(loadClass(kv)).toEqual(cls);
  });

  it('lê o formato salvo pela versão de arquivo único', () => {
    // mesmo JSON que o index.html antigo gravava
    const kv = memoryStorage({ [KEYS.cls]: { startedAt: 123, intervals: [iv], confirmedIdx: 1, history: [[iv]], clock: null, kcal: 130 } });
    expect(loadClass(kv)).toMatchObject({ confirmedIdx: 1, clock: null, kcal: 130 });
  });

  it('rejeita aula quebrada e corrige índice fora do intervalo', () => {
    expect(loadClass(memoryStorage({ [KEYS.cls]: { startedAt: 1, intervals: [] } }))).toBeNull();
    expect(loadClass(memoryStorage({ [KEYS.cls]: { intervals: [iv] } }))).toBeNull();
    expect(loadClass(memoryStorage({ [KEYS.cls]: { startedAt: 1, intervals: [{ end: 'x' }] } }))).toBeNull();
    expect(loadClass(memoryStorage({ [KEYS.cls]: { ...cls, confirmedIdx: 9 } }))!.confirmedIdx).toBe(1);
  });
});

describe('perfil', () => {
  it('ida e volta', () => {
    const kv = memoryStorage();
    expect(loadProfile(kv)).toBeNull();
    const p = { sex: 'f' as const, age: 35, weight: 62, height: 165, hrMax: null };
    saveProfile(kv, p);
    expect(loadProfile(kv)).toEqual(p);
  });
  it('sem sexo ou idade não vale; o resto vira null', () => {
    expect(loadProfile(memoryStorage({ [KEYS.profile]: { sex: 'x', age: 30 } }))).toBeNull();
    expect(loadProfile(memoryStorage({ [KEYS.profile]: { sex: 'm' } }))).toBeNull();
    expect(loadProfile(memoryStorage({ [KEYS.profile]: { sex: 'm', age: 30, weight: 'a', hrMax: 0 } }))).toEqual({ sex: 'm', age: 30, weight: null, height: null, hrMax: null });
  });
});

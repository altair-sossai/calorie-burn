import { describe, expect, it } from 'vitest';
import { bmi, bpmAt, estimateHrMax, hrExact, hrAlert, hrBounds, hrLevel, hrMaxOf, hrPercent, hrTrend } from './heartRate';

const profile = { sex: 'm' as const, age: 40, weight: 80, height: 178, hrMax: null };

describe('FC máxima', () => {
  it('Tanaka pra homens, Gulati pra mulheres', () => {
    expect(estimateHrMax({ sex: 'm', age: 40 })).toBe(180); // 208 − 28
    expect(estimateHrMax({ sex: 'f', age: 40 })).toBe(171); // 206 − 35,2
    expect(estimateHrMax({ sex: 'm', age: 25 })).toBe(191); // 190,5
  });
  it('a medida vale no lugar da estimada', () => {
    expect(hrMaxOf(profile)).toBe(180);
    expect(hrMaxOf({ ...profile, hrMax: 192 })).toBe(192);
  });
  it('IMC só com peso e altura', () => {
    expect(bmi(profile)).toBeCloseTo(25.2, 1);
    expect(bmi({ weight: 80, height: null })).toBeNull();
  });
});

describe('faixas e aviso', () => {
  it('azul < 70%, amarelo < 80%, laranja < 90%, vermelho a partir de 90%', () => {
    expect([0, 69, 70, 79, 80, 89, 90, 120].map(hrLevel)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(hrPercent(171, 180)).toBe(95);
    expect(hrBounds(180).map((b) => b.from)).toEqual([0, 126, 144, 162]);
    // na fronteira exata a conta não escorrega pra faixa de baixo
    expect(hrLevel(hrExact(126, 180))).toBe(2);
    expect(hrLevel(hrExact(125, 180))).toBe(1);
    for (let max = 150; max <= 210; max++) for (const b of hrBounds(max)) expect(hrLevel(hrExact(b.from, max))).toBe(b.level);
  });
  it('o perfil de exemplo: homem de 34 anos = máx 184; os limites em bpm são o primeiro inteiro de cada faixa', () => {
    const max = estimateHrMax({ sex: 'm', age: 34 });
    expect(max).toBe(184);
    expect(hrBounds(max).map((b) => b.from)).toEqual([0, 129, 148, 166]);
    expect(bpmAt(max, 95)).toBe(175);
    expect(hrLevel(hrExact(128, max))).toBe(1); // 69,6%: ainda azul (a % arredondada daria 70)
    expect(hrLevel(hrExact(129, max))).toBe(2);
    expect(hrAlert(hrExact(174, max), false)).toBe(false);
    expect(hrAlert(hrExact(175, max), false)).toBe(true);
  });

  it('aviso liga em 95% e só desliga abaixo de 92%', () => {
    expect(hrAlert(94, false)).toBe(false);
    expect(hrAlert(95, false)).toBe(true);
    expect(hrAlert(93, true)).toBe(true);
    expect(hrAlert(91, true)).toBe(false);
  });
});

describe('tendência', () => {
  const now = 100_000;
  const series = (bpms: number[]) => bpms.map((bpm, i) => ({ at: now - (bpms.length - 1 - i) * 1000, bpm }));

  it('poucas leituras: sem seta', () => {
    expect(hrTrend(series([120, 121, 122, 123]), now)).toBeNull();
    expect(hrTrend([0, 1, 2, 3, 4].map((i) => ({ at: now - 4000 + i * 1000, bpm: 120 + i * 3 })), now)).toBeNull(); // 4 s
  });
  it('subindo, descendo e estável', () => {
    expect(hrTrend(series([120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130]), now)).toBe('up'); // +60/min
    expect(hrTrend(series([160, 158, 157, 155, 153, 152, 150, 148, 147, 145]), now)).toBe('down');
    expect(hrTrend(series([140, 141, 139, 140, 142, 140, 139, 141, 140, 140]), now)).toBe('flat'); // oscila à toa
  });
  it('só olha os últimos 20 s', () => {
    const old = [{ at: now - 60_000, bpm: 80 }, { at: now - 50_000, bpm: 90 }];
    expect(hrTrend([...old, ...series([140, 140, 140, 140, 140, 140, 140, 140, 140, 140])], now)).toBe('flat');
  });
});

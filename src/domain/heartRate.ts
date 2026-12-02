/** Perfil de quem pedala: base da frequência cardíaca máxima estimada. */
export interface Profile {
  sex: 'm' | 'f';
  /** anos */
  age: number;
  /** kg (opcional: não muda a FC máxima) */
  weight: number | null;
  /** cm (opcional: não muda a FC máxima) */
  height: number | null;
  /** FC máxima medida (teste de esforço, por exemplo): quando informada, vale no lugar da estimativa */
  hrMax: number | null;
}

/**
 * FC máxima estimada pela idade: Tanaka (2001), 208 − 0,7 × idade, pra homens; Gulati (2010), 206 − 0,88 × idade,
 * pra mulheres. São médias de estudos grandes: uma pessoa pode ficar 10 bpm ou mais acima ou abaixo. Peso e altura
 * não entram nessas fórmulas (não mostraram efeito relevante).
 */
export function estimateHrMax(p: Pick<Profile, 'sex' | 'age'>): number {
  return Math.round(p.sex === 'f' ? 206 - 0.88 * p.age : 208 - 0.7 * p.age);
}

/** A FC máxima que vale: a medida, se houver; senão a estimada. */
export function hrMaxOf(p: Profile): number {
  return p.hrMax ?? estimateHrMax(p);
}

/** Índice de massa corporal (só informativo), ou null sem peso e altura. */
export function bmi(p: Pick<Profile, 'weight' | 'height'>): number | null {
  return p.weight && p.height ? p.weight / (p.height / 100) ** 2 : null;
}

/** Faixas da FC, em % da máxima: 1 azul (tranquilo), 2 amarelo, 3 laranja, 4 vermelho. */
export type HrLevel = 1 | 2 | 3 | 4;
export const HR_LEVELS: { level: HrLevel; from: number; name: string }[] = [
  { level: 1, from: 0, name: 'tranquila' },
  { level: 2, from: 70, name: 'moderada' },
  { level: 3, from: 80, name: 'forte' },
  { level: 4, from: 90, name: 'muito forte' },
];
/** Aviso de atenção a partir disso (% da máxima)... */
export const HR_ALERT_ON = 95;
/** ...e só some abaixo disso: sem piscar quando a FC fica oscilando em volta do limite. */
export const HR_ALERT_OFF = 92;

/** % exata da FC máxima (bpm × 100 / máx: na fronteira dá o número redondo, sem sobra de ponto flutuante). Faixa e aviso usam esta. */
export function hrExact(bpm: number, max: number): number {
  return (bpm * 100) / max;
}

/** % da FC máxima arredondada, só pra mostrar. */
export function hrPercent(bpm: number, max: number): number {
  return Math.round(hrExact(bpm, max));
}

export function hrLevel(pct: number): HrLevel {
  let level: HrLevel = 1;
  for (const l of HR_LEVELS) if (pct >= l.from) level = l.level;
  return level;
}

/** Primeiro bpm inteiro que chega a `pct`% da máxima: o que a tela do perfil mostra é o que o painel aplica. */
export function bpmAt(max: number, pct: number): number {
  return Math.ceil((max * pct) / 100) || 0;
}

/** Bpm em que cada faixa começa, pra mostrar na tela do perfil. */
export function hrBounds(max: number): { level: HrLevel; name: string; from: number }[] {
  return HR_LEVELS.map((l) => ({ level: l.level, name: l.name, from: bpmAt(max, l.from) }));
}

/** Aviso ligado agora, dado se estava ligado antes (histerese entre HR_ALERT_OFF e HR_ALERT_ON). */
export function hrAlert(pct: number, wasOn: boolean): boolean {
  return pct >= HR_ALERT_ON || (wasOn && pct >= HR_ALERT_OFF);
}

export type HrTrend = 'up' | 'down' | 'flat';
/** Janela da tendência: as leituras dos últimos 20 s. */
export const TREND_WINDOW_MS = 20000;
/** Variação abaixo disso (bpm por minuto) conta como estável: o sensor oscila 1–2 bpm à toa. */
export const TREND_MIN_SLOPE = 6;

/**
 * Subindo, descendo ou estável: inclinação (mínimos quadrados) das leituras dos últimos 20 s, em bpm por minuto.
 * Precisa de pelo menos 5 leituras cobrindo 8 s; antes disso, null (sem seta).
 */
export function hrTrend(samples: { at: number; bpm: number }[], now: number): HrTrend | null {
  const w = samples.filter((p) => now - p.at <= TREND_WINDOW_MS);
  if (w.length < 5 || w[w.length - 1].at - w[0].at < 8000) return null;
  const mx = w.reduce((a, p) => a + p.at, 0) / w.length;
  const my = w.reduce((a, p) => a + p.bpm, 0) / w.length;
  let num = 0;
  let den = 0;
  for (const p of w) {
    num += (p.at - mx) * (p.bpm - my);
    den += (p.at - mx) ** 2;
  }
  const perMin = (num / den) * 60000;
  return perMin >= TREND_MIN_SLOPE ? 'up' : perMin <= -TREND_MIN_SLOPE ? 'down' : 'flat';
}

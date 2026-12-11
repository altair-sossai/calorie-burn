import { asDataView } from './keiser';

/**
 * Serviço e característica padrão do Bluetooth SIG (Heart Rate 0x180D / Heart Rate Measurement 0x2A37), com o UUID
 * por extenso: é a forma que todo navegador aceita, inclusive os que implementam a API por conta própria (Bluefy).
 */
export const HR_SERVICE = '0000180d-0000-1000-8000-00805f9b34fb';
export const HR_MEASUREMENT = '00002a37-0000-1000-8000-00805f9b34fb';

/* Tipos mínimos do Web Bluetooth/GATT (não fazem parte do lib DOM do TypeScript). */
export interface HeartCharacteristic {
  value?: unknown;
  startNotifications(): Promise<unknown>;
  addEventListener(type: 'characteristicvaluechanged', fn: () => void): void;
  removeEventListener(type: 'characteristicvaluechanged', fn: () => void): void;
}
export interface HeartServer {
  connected?: boolean;
  connect(): Promise<HeartServer>;
  disconnect(): void;
  getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<HeartCharacteristic> }>;
}
export interface HeartDevice {
  id: string;
  name?: string | null;
  gatt?: HeartServer;
  addEventListener(type: 'gattserverdisconnected', fn: () => void): void;
  removeEventListener(type: 'gattserverdisconnected', fn: () => void): void;
  forget?(): Promise<void>;
}
export interface HeartBluetoothApi {
  getDevices?(): Promise<HeartDevice[]>;
  requestDevice(opts: unknown): Promise<HeartDevice>;
}

/** O relógio pareado (salvo no navegador). */
export interface HeartPaired {
  id: string;
  name: string;
}

/** Batimentos (bpm) de um pacote Heart Rate Measurement. null = pacote inválido ou relógio sem leitura (0 / fora do pulso). */
export function parseHeartRate(dv: DataView): number | null {
  if (dv.byteLength < 2) return null;
  const flags = dv.getUint8(0);
  const wide = (flags & 0x01) !== 0; // bit 0: bpm em 16 bits
  if (wide && dv.byteLength < 3) return null;
  // bits 1–2: o sensor sabe dizer se está em contato com a pele (bit 2) e está (bit 1)
  if ((flags & 0x06) === 0x04) return null;
  const bpm = wide ? dv.getUint16(1, true) : dv.getUint8(1);
  return bpm > 0 ? bpm : null;
}

export type HeartStatus = 'idle' | 'connecting' | 'connected';
export type HeartResult = { kind: 'unsupported' } | { kind: 'cancelled' } | { kind: 'started' } | { kind: 'error'; error: unknown; step: HeartStep };
/** Em que etapa falhou (aparece no aviso: alguns navegadores devolvem só um número como erro). */
export type HeartStep = 'escolher o aparelho' | 'conectar' | 'achar os batimentos' | 'assinar os batimentos';

/** Intervalo mínimo entre tentativas automáticas de reconectar. */
export const HEART_RETRY_MS = 10000;
/** Uma tentativa de conexão sem resposta por esse tempo é abandonada (no iOS ela pode ficar pendurada pra sempre). */
export const HEART_CONNECT_MS = 20000;
/** Conectado mas sem mandar nada por esse tempo: derruba e conecta de novo. */
export const HEART_SILENT_MS = 20000;

export interface HeartDeps {
  bluetooth: () => HeartBluetoothApi | undefined;
  now: () => number;
  isHidden: () => boolean;
  /** relógio pareado, vindo do estado */
  paired: () => HeartPaired | null;
  onPaired: (p: HeartPaired) => void;
  onReading: (bpm: number) => void;
  onChange: () => void;
  /** filtro da busca, configurável na tela: o seletor só lista aparelhos cujo nome começa com ele ('' = sem filtro de nome) */
  filter?: () => string;
  /** o seletor de aparelhos abriu (true) ou fechou (false): o runtime pausa a escuta da bike enquanto isso */
  onChoosing?: (open: boolean) => void;
}

/** Nome guardado quando o aparelho não diz o próprio nome. */
export const NO_NAME = 'Relógio';

const nameOf = (e: unknown) => (e as { name?: string } | null)?.name;

/**
 * Batimentos pelo relógio. Diferente da Keiser (anúncios, sem conexão), o relógio é lido por conexão (GATT): conecta,
 * acha o serviço padrão de frequência cardíaca e assina as notificações (cerca de uma por segundo).
 * Vale pra qualquer relógio ou cinta com esse serviço. Se cair, reconecta sozinho em `resume`.
 */
export class HeartMonitor {
  status: HeartStatus = 'idle';
  private device: HeartDevice | null = null;
  private unlisten: (() => void) | null = null;
  /** muda a cada conexão/desconexão: o que voltar de uma tentativa antiga é ignorado */
  private attempt = 0;
  /** começo da tentativa atual, ou último pacote recebido */
  private since = 0;
  private lastResume = -Infinity;
  private looking = false;
  /** seletor aberto: nada de reconectar sozinho, que o relógio conectado para de se anunciar e some da lista */
  private choosing = false;
  private step: HeartStep = 'escolher o aparelho';

  constructor(private deps: HeartDeps) {}

  private onDisconnected = () => {
    // ao religar (hangUp + connect), o aviso da conexão antiga chega durante a tentativa nova: se ela caiu mesmo,
    // o próprio connect() dá erro
    if (this.status === 'connecting' || this.device?.gatt?.connected) return;
    this.attempt++;
    this.stopListening();
    this.setStatus('idle');
  };

  private setStatus(s: HeartStatus) {
    if (s === this.status) return;
    this.status = s;
    this.deps.onChange();
  }
  private stopListening() {
    this.unlisten?.();
    this.unlisten = null;
  }
  /** Desconecta, mas continua com o aparelho (pra reconectar). */
  private hangUp() {
    this.attempt++;
    this.stopListening();
    try { this.device?.gatt?.disconnect(); } catch { /* ignora */ }
  }
  /** Desconecta e solta o aparelho (trocar/remover). */
  private drop() {
    this.device?.removeEventListener('gattserverdisconnected', this.onDisconnected);
    this.hangUp();
    this.device = null;
    this.setStatus('idle');
  }

  private listen(char: HeartCharacteristic) {
    const onValue = () => {
      const dv = asDataView(char.value);
      if (!dv) return;
      this.since = this.deps.now(); // pacote sem batimento (fora do pulso) também é sinal de vida da conexão
      const bpm = parseHeartRate(dv);
      if (bpm != null) this.deps.onReading(bpm);
    };
    char.addEventListener('characteristicvaluechanged', onValue);
    this.unlisten = () => char.removeEventListener('characteristicvaluechanged', onValue);
  }

  /** true = conectou; false = outra tentativa (ou a remoção do relógio) passou na frente. */
  private async connect(device: HeartDevice): Promise<boolean> {
    this.step = 'conectar';
    if (!device.gatt) throw new Error('O navegador não oferece conexão com este aparelho.');
    if (this.device !== device) {
      this.drop();
      this.device = device;
      device.addEventListener('gattserverdisconnected', this.onDisconnected);
    } else this.hangUp();
    const mine = this.attempt;
    const stale = () => mine !== this.attempt;
    this.since = this.deps.now();
    this.setStatus('connecting');
    try {
      const server = await device.gatt.connect();
      if (stale()) {
        // removido/trocado enquanto conectava, ou o seletor abriu: não deixa a conexão presa no relógio
        if (this.device !== device || this.choosing) server.disconnect();
        return false;
      }
      this.step = 'achar os batimentos';
      const service = await server.getPrimaryService(HR_SERVICE);
      if (stale()) return false;
      const char = await service.getCharacteristic(HR_MEASUREMENT);
      if (stale()) return false;
      this.step = 'assinar os batimentos';
      this.listen(char);
      await char.startNotifications();
      if (stale()) return false;
      this.since = this.deps.now();
      this.setStatus('connected');
      return true;
    } catch (e) {
      if (stale()) return false;
      this.hangUp();
      this.setStatus('idle');
      throw e;
    }
  }

  /** Conecta a pedido do usuário: o erro volta pra tela mostrar. */
  private async connectNow(device: HeartDevice): Promise<HeartResult> {
    this.lastResume = this.deps.now();
    try {
      if (await this.connect(device)) this.deps.onPaired({ id: device.id, name: device.name || NO_NAME });
      return { kind: 'started' };
    } catch (e) {
      console.error('Batimentos:', e);
      if (this.deps.paired()?.id !== device.id) this.drop(); // só fica com o aparelho quem conectou alguma vez
      return { kind: 'error', error: nameOf(e) === 'NotFoundError' ? noService() : e, step: this.step };
    }
  }

  /**
   * Botão "Parear": abre o seletor e conecta no escolhido. Com filtro configurado, lista só os aparelhos cujo nome começa
   * com ele (o seu relógio, entre os da academia); sem filtro, quem anuncia batimentos ou se chama Xiaomi (nem todo
   * relógio põe o serviço no anúncio). Com `all`, lista todos os aparelhos por perto.
   * Antes de abrir, solta a conexão (ou tentativa) com o relógio, que conectado para de se anunciar e não aparece na
   * lista; e avisa `onChoosing`, pra escuta da bike ficar pausada enquanto o seletor está aberto.
   */
  async pair(all = false): Promise<HeartResult> {
    const bt = this.deps.bluetooth();
    if (!bt) return { kind: 'unsupported' };
    const optionalServices = [HR_SERVICE];
    const watches = { filters: [{ services: [HR_SERVICE] }, { namePrefix: 'Xiaomi' }, { namePrefix: 'xiaomi' }], optionalServices };
    const prefix = this.deps.filter?.().trim();
    // filtro por nome não aceito pelo navegador: tenta com o geral
    const attempts = all ? [{ acceptAllDevices: true, optionalServices }] : prefix ? [{ filters: [{ namePrefix: prefix }], optionalServices }, watches] : [watches];
    this.hangUp();
    this.setStatus('idle');
    this.choosing = true;
    this.deps.onChoosing?.(true);
    let device: HeartDevice | undefined;
    try {
      for (let i = 0; !device; i++) {
        try {
          device = await bt.requestDevice(attempts[i]);
        } catch (e) {
          // aqui NotFoundError é só o seletor fechado
          if (nameOf(e) === 'NotFoundError') return { kind: 'cancelled' };
          const unsupported = nameOf(e) === 'TypeError' || nameOf(e) === 'NotSupportedError';
          if (!unsupported || i === attempts.length - 1) {
            console.error('Batimentos:', e);
            return { kind: 'error', error: e, step: 'escolher o aparelho' };
          }
        }
      }
    } finally {
      this.choosing = false;
      this.deps.onChoosing?.(false);
    }
    return this.connectNow(device!);
  }

  /** Botão "Reconectar": direto no aparelho já autorizado; se o navegador não lembra dele (refresh), abre o seletor. */
  async reconnect(): Promise<HeartResult> {
    if (!this.deps.bluetooth()) return { kind: 'unsupported' };
    return this.device ? this.connectNow(this.device) : this.pair();
  }

  /**
   * Mantém o relógio pareado conectado, sem abrir o seletor. Chamado a cada segundo (respeitando HEART_RETRY_MS) e, com
   * `force`, ao abrir a página e ao voltar pra ela.
   */
  async resume(force: boolean): Promise<void> {
    const bt = this.deps.bluetooth();
    const paired = this.deps.paired();
    if (!bt || !paired || this.looking || this.choosing || this.deps.isHidden()) return;
    const now = this.deps.now();
    const quiet = now - this.since;
    if (this.status === 'connected' && quiet < (force ? HEART_RETRY_MS : HEART_SILENT_MS)) return;
    if (this.status === 'connecting' && quiet < HEART_CONNECT_MS) return;
    if (!force && now - this.lastResume < HEART_RETRY_MS) return;
    this.lastResume = now;
    const mine = this.attempt;
    let device = this.device?.id === paired.id ? this.device : null;
    if (!device && typeof bt.getDevices === 'function') {
      this.looking = true;
      try { device = ((await bt.getDevices()) || []).find((d) => d.id === paired.id) ?? null; }
      catch (e) { console.warn('Batimentos: getDevices falhou', e); }
      finally { this.looking = false; }
      // enquanto o navegador respondia, o relógio pode ter sido removido ou pareado de novo
      if (mine !== this.attempt || this.choosing || this.deps.paired()?.id !== paired.id) return;
    }
    if (!device) return;
    try { await this.connect(device); }
    catch (e) { console.warn('Batimentos: não foi possível reconectar', e); }
  }

  /** Remover o relógio: desconecta e devolve a permissão, onde o navegador suporta. */
  forget(): void {
    const d = this.device;
    this.drop();
    if (d && typeof d.forget === 'function') d.forget().catch(() => { /* ignora */ });
  }

  /** No refresh/fechamento, solta o relógio pra que a página nova consiga conectar na hora. */
  release(): void {
    this.hangUp();
    this.status = 'idle';
  }
}

function noService(): Error {
  return Object.assign(new Error('Este aparelho não está transmitindo batimentos. Ligue a transmissão de frequência cardíaca nele e tente de novo.'), {
    name: 'sem batimentos',
  });
}

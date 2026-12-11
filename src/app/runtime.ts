import { BluetoothController, type BluetoothApi } from '../ble/bluetooth';
import { HeartMonitor, type HeartBluetoothApi, type HeartResult } from '../ble/heart';
import { AppStore, bleErrorNotice, type Notice } from '../state/store';

export interface Runtime {
  store: AppStore;
  ble: BluetoothController;
  /** botão "Buscar bike" / "Reconectar bike" */
  scan(): Promise<void>;
  heart: HeartMonitor;
  /** "Parear" na tela do relógio (`all`: o seletor lista todos os aparelhos) */
  pairHeart(all?: boolean): Promise<void>;
  reconnectHeart(): Promise<void>;
  forgetHeart(): void;
  stop(): void;
}

/**
 * Liga o estado ao mundo: Bluetooth, relógio de 1 s, tela acesa e eventos da página
 * (voltar pra tela, refresh, fechar a aba).
 */
export function createRuntime(win: Window = window): Runtime {
  const nav = win.navigator as Navigator & { bluetooth?: BluetoothApi & HeartBluetoothApi; wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };
  const doc = win.document;
  const now = () => Date.now();

  let ble!: BluetoothController;
  const store = new AppStore({ storage: win.localStorage, now, isListening: () => ble.listening });
  ble = new BluetoothController({
    bluetooth: () => nav.bluetooth,
    now,
    isHidden: () => doc.visibilityState === 'hidden',
    ignore: (id) => id === store.heart?.id,
    onReading: (r) => store.ingest(r),
    onChange: () => store.emit(),
  });
  const heart = new HeartMonitor({
    bluetooth: () => nav.bluetooth,
    now,
    isHidden: () => doc.visibilityState === 'hidden',
    paired: () => store.heart,
    onPaired: (p) => store.setHeart(p),
    onReading: (bpm) => store.ingestHeart(bpm),
    onChange: () => store.emit(),
    filter: () => store.heartFilter,
    onChoosing: (open) => { if (open) ble.pause(); else void ble.unpause(); },
  });
  store.load();

  // mantém a tela acesa durante a aula e esperando o play (evita o bloqueio automático, que derruba o Bluetooth no iPhone)
  let wakeLock: WakeLockSentinelLike | null = null;
  let wakePending = false;
  async function keepAwake() {
    if (wakeLock || wakePending || !(store.classActive() || store.clockModal) || !nav.wakeLock || doc.visibilityState !== 'visible') return;
    wakePending = true;
    try {
      wakeLock = await nav.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* sem permissão: segue sem */ } finally {
      wakePending = false;
    }
  }

  async function scan() {
    store.clearNotice();
    const r = await ble.startScan();
    if (r.kind === 'unsupported') store.showNoBle();
    else if (r.kind === 'error') store.bleError(r.error, ble.supported);
  }

  async function heartAction(run: () => Promise<HeartResult>) {
    store.setHeartNotice(null);
    const r = await run();
    if (r.kind === 'unsupported') store.setHeartNotice({ kind: 'noBle' });
    else if (r.kind === 'error') store.setHeartNotice({ ...bleErrorNotice(r.error, ble.supported), step: r.step } as Notice);
  }

  // tocar em "Iniciar aula" (abre o relógio) e dar play já pedem a tela acesa
  // aviso de FC alta: vibra uma vez quando liga (onde o aparelho vibra; o iPhone não deixa)
  let alerting = false;
  const awakeKey = () => `${store.session?.startedAt}|${!!store.clockModal}`;
  let lastKey = awakeKey();
  const unsubscribe = store.subscribe(() => {
    const key = awakeKey();
    if (key !== lastKey) { lastKey = key; void keepAwake(); }
    const alert = store.hrAlertActive();
    if (alert && !alerting) try { (nav as Navigator).vibrate?.([250, 120, 250]); } catch { /* ignora */ }
    alerting = alert;
  });

  const resumeAll = () => { void ble.resume(true); void heart.resume(true); };
  const onVisibility = () => {
    if (doc.visibilityState === 'visible') { resumeAll(); void keepAwake(); }
    else store.saveClass();
  };
  const onPageShow = (ev: PageTransitionEvent) => { if (ev.persisted) { resumeAll(); void keepAwake(); } };
  const onPageHide = () => { store.saveClass(); ble.release(); heart.release(); };
  // alguns navegadores só concedem o wake lock depois de um toque
  const onClick = () => void keepAwake();
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pageshow', onPageShow);
  win.addEventListener('pagehide', onPageHide);
  doc.addEventListener('click', onClick);

  resumeAll();
  // laço de atualização: painel ao vivo, bike simulada, avanço dos marcos, reconexão automática e status de conexão
  const timer = win.setInterval(() => {
    store.tick();
    if (store.needsReconnect()) void ble.resume(false);
    void heart.resume(false);
  }, 1000);

  return {
    store,
    ble,
    scan,
    heart,
    pairHeart: (all) => heartAction(() => heart.pair(all)),
    reconnectHeart: () => heartAction(() => heart.reconnect()),
    forgetHeart() { store.removeHeart(); heart.forget(); },
    stop() {
      win.clearInterval(timer);
      unsubscribe();
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('pageshow', onPageShow);
      win.removeEventListener('pagehide', onPageHide);
      doc.removeEventListener('click', onClick);
    },
  };
}

interface WakeLockSentinelLike {
  addEventListener(type: 'release', fn: () => void): void;
}

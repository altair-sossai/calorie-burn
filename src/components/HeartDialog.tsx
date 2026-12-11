import { useRuntime } from '../app/context';
import { NO_BLE } from './BikesView';
import s from './HeartDialog.module.css';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { hrMaxOf, type HrTrend } from '../domain/heartRate';

/** subindo em laranja, descendo em verde (recuperando), estável em cinza */
const TREND: Record<HrTrend, { icon: string; label: string; color: string }> = {
  up: { icon: 'arrow_upward', label: 'subindo', color: 'var(--hr3)' },
  down: { icon: 'arrow_downward', label: 'descendo', color: 'var(--good)' },
  flat: { icon: 'drag_handle', label: 'estável', color: 'var(--muted)' },
};

/** Setinha da tendência dos batimentos: ↑ subindo, ↓ descendo, = estável (sem seta até ter leituras suficientes). */
export function TrendArrow({ trend, class: cls }: { trend: HrTrend | null; class?: string }) {
  if (!trend) return null;
  return <span class={`mi ${cls ?? ''}`} data-trend={trend} id="hrTrend" role="img" aria-label={TREND[trend].label} title={TREND[trend].label} style={{ color: TREND[trend].color }}>{TREND[trend].icon}</span>;
}

/** Situação do relógio numa palavra: bpm chegando, conectando, conectado sem leitura ou desconectado. */
export function useHeartStatus(): { on: boolean; text: string } {
  const { store, heart } = useRuntime();
  if (heart.status === 'connecting') return { on: false, text: 'conectando…' };
  if (heart.status === 'idle') return { on: false, text: 'desconectado' };
  const bpm = store.bpm();
  return bpm != null ? { on: true, text: `${bpm} bpm` } : { on: false, text: 'sem leitura' };
}

/** Linha do relógio na tela Configurar e na aba Bike: mostra a situação e abre a tela de pareamento. */
export function HeartRow() {
  const { store } = useRuntime();
  const st = useHeartStatus();
  return (
    <button class={s.row} id="heartRow" onClick={() => store.openHeart()}>
      <Icon name="watch" class={st.on ? 'a-pulse' : undefined} />
      <span class={s.name}>{store.heart ? store.heart.name : 'Parear relógio'}</span>
      {store.heart && <span class={st.on ? `${s.pill} ${s.on}` : s.pill} id="heartRowStatus">{st.text}</span>}
      <Icon name="chevron_right" />
    </button>
  );
}

/** Tela do relógio: parear, ver os batimentos chegando, reconectar e remover. Fechada, ele continua ouvindo. */
export function HeartDialog() {
  const { store, heart, pairHeart, reconnectHeart, forgetHeart } = useRuntime();
  const st = useHeartStatus();
  const busy = heart.status === 'connecting';
  const close = () => store.closeHeart();
  const hr = store.hrView();
  const bpm = hr?.bpm ?? null;
  const notice = store.heartNotice;

  return (
    <Modal id="heartModal" title="Batimentos" icon="ecg_heart" onClose={close}>
      {store.heart && (
        <div class={s.card}>
          <div class={s.hd}>
            <span class={s.name} id="heartName">{store.heart.name}</span>
            <span class={st.on ? `${s.pill} ${s.on}` : s.pill} id="heartStatus">{st.text}</span>
          </div>
          <div class={bpm == null ? `${s.bpm} ${s.off}` : s.bpm} data-hr={hr?.level ?? undefined}>
            <Icon name="favorite" class={bpm == null ? s.heart : `${s.heart} a-beat`} /><span id="heartBpm">{bpm ?? '–'}</span><TrendArrow trend={hr?.trend ?? null} class={s.trend} /><small>bpm</small>
          </div>
          <button type="button" class={s.max} id="heartProfile" onClick={() => store.openProfile()}>
            {store.profile ? <>FC máx. <b>{hrMaxOf(store.profile)}</b>{hr?.pct != null && <> · agora <b>{hr.pct}%</b></>} · ajustar perfil</> : <>Preencha o perfil pra colorir pela FC máxima</>}
          </button>
        </div>
      )}

      {bpm == null && (
        <ol class={s.steps} id="heartSteps">
          <li>No relógio, ligue <b>Configurações → Compartilhar FC</b> (transmissão de frequência cardíaca) e deixe-o no pulso.</li>
          <li>Se ele não conectar, desconecte-o do app da bike: ele pode aceitar só um aparelho por vez.</li>
          {!store.heart && <li>Toque em <b>Parear</b> e escolha o relógio na lista.</li>}
        </ol>
      )}

      {notice && (
        <div class={s.notice} id="heartNotice">
          {notice.kind === 'noBle' ? NO_BLE : <><b>Falhou ao {notice.step ?? 'conectar'} ({notice.name})</b><br />{notice.message}</>}
        </div>
      )}

      {heart.status !== 'connected' && (
        <label class={s.filter}>
          <span>Filtro da busca</span>
          {/* key: o filtro preenchido ao parear aparece aqui mesmo com a tela aberta */}
          <input
            key={store.heartFilter}
            id="heartFilter"
            type="text"
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            placeholder="ex.: Xiaomi Smart Band 10"
            defaultValue={store.heartFilter}
            onChange={(e) => store.setHeartFilter(e.currentTarget.value)}
          />
          <small>A busca só mostra aparelhos cujo nome começa com isso. Em branco, mostra todos os relógios com batimentos.</small>
        </label>
      )}

      {store.heart ? (
        <>
          {heart.status !== 'connected' && (
            <>
              <button class="btn" id="heartReconnect" disabled={busy} onClick={() => void reconnectHeart()}>
                <Icon name="bluetooth_searching" class={busy ? 'a-pulse' : undefined} /> {busy ? 'Conectando…' : 'Reconectar'}
              </button>
              <button class={s.link} id="heartPairAll" disabled={busy} onClick={() => void pairHeart(true)}>Não apareceu? Mostrar todos os aparelhos</button>
            </>
          )}
          <div class="modalActions">
            <button class="btn ghost" id="heartForget" onClick={forgetHeart}><Icon name="delete" /> Remover</button>
            <button class="btn ghost" id="heartClose" onClick={close}>Fechar</button>
          </div>
        </>
      ) : (
        <>
          <button class={s.link} id="heartPairAll" disabled={busy} onClick={() => void pairHeart(true)}>Não apareceu? Mostrar todos os aparelhos</button>
          <div class="modalActions">
            <button class="btn ghost" id="heartClose" onClick={close}>Fechar</button>
            <button class="btn" id="heartPair" disabled={busy} onClick={() => void pairHeart()}>
              <Icon name="bluetooth_searching" class={busy ? 'a-pulse' : undefined} /> {busy ? 'Conectando…' : 'Parear'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

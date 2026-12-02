import { useRuntime } from '../app/context';
import { SIM_ID } from '../ble/simulator';
import { bikeName, isSim, type Notice as NoticeData } from '../state/store';
import s from './BikesView.module.css';
import { HeartRow } from './HeartDialog';
import { ProfileRow } from './ProfileDialog';
import { Icon } from './Icon';

/** Aba Bike durante a aula: trocar de bike ou reconectar sem encerrar a aula. */
export function BikesView() {
  const { store } = useRuntime();
  return (
    <div class="view" id="bikes">
      <div class="col scroll">
        <BikePicker />
        <HeartRow />
        <ProfileRow />
      </div>
      <div class="actions">
        <button class="btn ghost" id="backLive" onClick={() => store.nav('live')}>
          <Icon name="monitoring" /> Voltar ao painel
        </button>
      </div>
    </div>
  );
}

/** Busca pelo Bluetooth, bikes detectadas, cadastro e escolha da bike (na tela Configurar e na aba Bike). */
export function BikePicker() {
  const { store, ble, scan } = useRuntime();
  const conn = store.connStatus();
  const detected = store.detectedNew();
  const mine = [...store.bikes].sort((a, b) => a - b);

  return (
    <>
      <div class={s.conn}>
        <div class={s.hd}>
          <span class={s.title}><Icon name="bluetooth" class="sm" /> Buscar</span>
          <span class={conn.on ? `${s.pill} ${s.on}` : s.pill} id="connPill">{conn.text}</span>
        </div>
        {ble.scanMode === 'all' ? (
          <button class="btn ghost" id="scan" disabled><Icon name="bluetooth_searching" class="a-pulse" /> Ouvindo…</button>
        ) : ble.scanMode === 'device' ? (
          <button class="btn ghost" id="scan" onClick={scan}><Icon name="add" /> Adicionar outra</button>
        ) : (
          <button class="btn ghost" id="scan" onClick={scan}><Icon name="bluetooth_searching" /> Buscar bike</button>
        )}
        {detected.length ? (
          <div class={s.list} id="detectedList">
            {detected.map((d) => (
              <div class={s.bike} key={d.id} data-testid="detected">
                <div class={s.left}>
                  <Icon name="directions_bike" />
                  <span class={s.name} data-testid="bike-name">Bike {d.id}<small>{Math.round(d.rpm)} rpm</small></span>
                </div>
                <button class={s.iconbtn} data-act="add" aria-label={`Adicionar Bike ${d.id}`} onClick={() => store.addBike(d.id)}>
                  <Icon name="add_circle" />
                </button>
              </div>
            ))}
          </div>
        ) : (!store.bikes.length || ble.scanMode !== 'idle') && (
          <div class={s.empty} id="scanHint">
            Busque, selecione M3 na janela Bluetooth e continue pedalando. As bikes detectadas aparecem aqui; toque em + pra adicionar.
          </div>
        )}
      </div>

      {store.notice && <Notice notice={store.notice} />}

      <div class={s.list} id="bikeList">
        {mine.map((id) => <BikeRow key={id} id={id} deletable />)}
        <BikeRow id={SIM_ID} />
      </div>
    </>
  );
}

function BikeRow({ id, deletable }: { id: number; deletable?: boolean }) {
  const { store } = useRuntime();
  const sel = store.cfg.chosen === id;
  return (
    <div class={sel ? `${s.bike} ${s.sel}` : s.bike} data-testid="bike" data-selected={sel ? 'true' : undefined}>
      <div class={s.left} data-testid="bike-select" onClick={() => store.selectBike(id)}>
        <Icon name={isSim(id) ? 'science' : 'directions_bike'} />
        <span class={s.name} data-testid="bike-name">{bikeName(id)}</span>
      </div>
      {deletable && (
        <button class={s.iconbtn} data-act="del" aria-label={`Excluir ${bikeName(id)}`} onClick={(e) => { e.stopPropagation(); store.deleteBike(id); }}>
          <Icon name="delete" class="sm" />
        </button>
      )}
      {sel && <Icon name="check_circle" class={s.selIcon} />}
    </div>
  );
}

export const NO_BLE = (
  <>
    Este navegador não tem <b>Web Bluetooth</b>. No <b>iPhone</b>, abra este app no navegador <b>Bluefy</b> (grátis na App Store) — Safari e
    Chrome do iOS não suportam. No <b>Android/PC</b>, use o <b>Chrome</b>. A página precisa estar em <b>HTTPS</b>.
  </>
);

function Notice({ notice }: { notice: NoticeData }) {
  if (notice.kind === 'noBle') return <div class={s.notice} id="notice">{NO_BLE}</div>;
  return (
    <div class={s.notice} id="notice">
      <b>Erro Bluetooth ({notice.name})</b>
      <br />
      {notice.message}
      <br />
      <br />
      {notice.hasBle ? (
        <>
          O Web Bluetooth está ativo, mas a busca falhou. No iPhone, confirme que a página foi aberta dentro do <b>Bluefy</b>, que o Bluetooth
          está ligado e que a bike está sendo pedalada.
        </>
      ) : (
        NO_BLE
      )}
    </div>
  );
}

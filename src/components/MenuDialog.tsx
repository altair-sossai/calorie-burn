import { useRuntime } from '../app/context';
import { fmtClassTime } from '../domain/classTime';
import { hrMaxOf } from '../domain/heartRate';
import type { MenuItem } from '../state/store';
import { useHeartStatus } from './HeartDialog';
import { Icon } from './Icon';
import s from './MenuDialog.module.css';
import { Modal } from './Modal';

type Option = { id: MenuItem; icon: string; label: string; sub: string };

/**
 * Menu "Ajustes" da aula: o botão único do topo abre esta lista. Cada opção diz o que faz e o valor de agora; o toque
 * fecha o menu e abre a tela daquela opção (`store.pickMenu`). Encerrar fica por último, em vermelho, com confirmação.
 */
export function MenuDialog() {
  const { store } = useRuntime();
  const heart = useHeartStatus();
  const { cfg, profile } = store;
  const left = store.remaining();
  const options: Option[] = [
    ...(store.view !== 'live' ? [{ id: 'live' as const, icon: 'monitoring', label: 'Voltar ao painel', sub: 'Calorias, marcos e previsão' }] : []),
    { id: 'plan', icon: 'flag', label: 'Meta, tempo e intervalo', sub: `${cfg.goal} kcal · ${cfg.total} min · marcos de ${cfg.interval} min` },
    { id: 'clock', icon: 'schedule', label: 'Relógio da aula', sub: left != null ? `Faltam ${fmtClassTime(left)} · ajustar o tempo` : 'Ajustar o tempo' },
    { id: 'ftp', icon: 'speed', label: 'Alterar FTP', sub: `${cfg.ftp} W` },
    { id: 'bikes', icon: 'directions_bike', label: 'Bike e Bluetooth', sub: `Trocar ou reconectar · ${store.connStatus().text}` },
    { id: 'heart', icon: 'watch', label: 'Relógio de batimentos', sub: store.heart ? `${store.heart.name} · ${heart.text}` : 'Parear o relógio' },
    {
      id: 'profile',
      icon: 'person',
      label: 'Perfil',
      sub: profile ? `${profile.sex === 'f' ? 'Mulher' : 'Homem'}, ${profile.age} anos · FC máx. ${hrMaxOf(profile)}` : 'Sexo e idade, pra colorir os batimentos',
    },
  ];
  const close = () => store.closeMenu();

  return (
    <Modal id="menuModal" title="Ajustes da aula" icon="tune" onClose={close}>
      <div class={s.list}>
        {options.map((o) => (
          <button type="button" class={s.item} id={`menu-${o.id}`} key={o.id} onClick={() => store.pickMenu(o.id)}>
            <span class={s.ico}><Icon name={o.icon} /></span>
            <span class={s.text}>
              <span class={s.label} data-testid="menu-label">{o.label}</span>
              <small>{o.sub}</small>
            </span>
            <Icon name="chevron_right" class={s.go} />
          </button>
        ))}
        <button type="button" class={`${s.item} ${s.end}`} id="menu-end" onClick={() => store.pickMenu('end')}>
          <span class={s.ico}><Icon name="stop_circle" /></span>
          <span class={s.text}>
            <span class={s.label} data-testid="menu-label">Encerrar a aula</span>
            <small>Pede confirmação antes</small>
          </span>
          <Icon name="chevron_right" class={s.go} />
        </button>
      </div>
      <div class="modalActions">
        <button type="button" class="btn ghost" id="menuClose" onClick={close}><Icon name="close" /> Fechar</button>
      </div>
    </Modal>
  );
}

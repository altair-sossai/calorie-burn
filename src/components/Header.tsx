import { useRuntime } from '../app/context';
import s from './Header.module.css';
import { Icon } from './Icon';

const TITLES = { setup: 'Configurar', live: 'Aula', bikes: 'Bike e Bluetooth' } as const;

/**
 * Antes da aula só existe a tela Configurar (sem menu). Durante a aula o topo tem um botão só, "Ajustes", que abre a
 * lista com tudo o que dá pra mudar sem recomeçar (`MenuDialog`): meta/tempo/intervalo, relógio, FTP, bike, relógio de
 * batimentos, perfil e encerrar.
 */
export function Header() {
  const { store } = useRuntime();
  const { view, session } = store;

  return (
    <header class={s.header}>
      <div class={s.brand}>
        <div class={s.flame}><Icon name="local_fire_department" class="a-flicker" /></div>
        <h1 id="title">{TITLES[view]}</h1>
      </div>
      <nav class={s.nav} data-testid="nav">
        {session && (
          <button class={s.menu} id="navMenu" aria-haspopup="dialog" onClick={() => store.openMenu()}>
            <Icon name="tune" /> Ajustes
          </button>
        )}
      </nav>
    </header>
  );
}

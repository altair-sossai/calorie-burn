import { useRuntime } from '../app/context';
import s from './HeartAlert.module.css';
import { Icon } from './Icon';

/**
 * Aviso de atenção: batimento perto da FC máxima. Fica enquanto durar (some abaixo de 92%); tocar esconde até a
 * próxima vez. Não bloqueia nada: o painel continua visível e os toques passam.
 */
export function HeartAlert() {
  const { store } = useRuntime();
  const a = store.heartAlert();
  if (!a) return null;
  return (
    <div class={s.layer}>
      <div class={s.card} id="hrAlert" role="alert" onClick={() => store.dismissHeartAlert()}>
        <Icon name="warning" class={`${s.icon} a-pulse`} />
        <div>
          <div class={s.title}>Atenção: {a.bpm} bpm</div>
          <div class={s.text}><b>{a.pct}%</b> da sua FC máxima ({a.max}). Diminua o ritmo e respire.</div>
        </div>
      </div>
    </div>
  );
}

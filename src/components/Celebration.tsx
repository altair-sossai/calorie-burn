import { useRuntime } from '../app/context';
import s from './Celebration.module.css';
import { Icon } from './Icon';

const COLORS = ['#ff4444', '#fbbf24', '#22c55e', '#38bdf8', '#ff5c8a', '#f4f4f5'];
/** Confetes fixos (espalhados pela razão áurea): o app redesenha a cada segundo e eles não podem mudar de lugar. */
const CONFETTI = Array.from({ length: 40 }, (_, i) => ({
  left: `${((i * 61.8) % 100).toFixed(1)}%`,
  background: COLORS[i % COLORS.length],
  animationDelay: `${((i * 0.37) % 1.6).toFixed(2)}s`,
  animationDuration: `${(2.2 + ((i * 0.53) % 1.4)).toFixed(2)}s`,
}));

/**
 * Parabéns ao bater a meta: confetes por cima de tudo e um cartão sobre os marcos. Não para nada (o painel continua
 * visível e contando, e os toques passam); some sozinho ou tocando no cartão.
 */
export function Celebration() {
  const { store } = useRuntime();
  const c = store.celebration;
  if (!c) return null;
  return (
    <div class={s.layer} id="celebration" role="status">
      <div class={s.confetti} aria-hidden="true">
        {CONFETTI.map((style, i) => <i key={i} style={style} />)}
      </div>
      {/* com o aviso de FC alta na tela, ele tem a vez */}
      {!store.heartAlert() && <div class={s.card} id="celebrationCard" onClick={() => store.closeCelebration()}>
        <Icon name="emoji_events" class={s.trophy} />
        <div>
          <div class={s.title}>Parabéns!</div>
          <div class={s.text}>Você bateu a meta de <b>{Math.round(c.goal)} kcal</b>. A contagem continua!</div>
        </div>
      </div>}
    </div>
  );
}

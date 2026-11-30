import { useState } from 'preact/hooks';
import { useRuntime } from '../app/context';
import { fmtClassTime } from '../domain/classTime';
import s from './EditClassDialog.module.css';
import { Icon } from './Icon';
import { HoldButton, Modal } from './Modal';

type PlanField = 'goal' | 'total' | 'interval';
const FIELDS: { id: PlanField; icon: string; label: string; step: number }[] = [
  { id: 'goal', icon: 'flag', label: 'Meta (kcal)', step: 10 },
  { id: 'total', icon: 'timer', label: 'Aula (min)', step: 1 },
  { id: 'interval', icon: 'view_week', label: 'Intervalo (min)', step: 1 },
];

/** Texto do campo -> inteiro ≥ 1, ou null se vazio/inválido. */
function parse(text: string): number | null {
  const n = Math.round(+text.replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n >= 1 ? n : null;
}

/**
 * "Editar aula": muda meta, tempo e intervalo sem encerrar. Os marcos feitos e o relógio continuam; só os próximos
 * marcos são refeitos (`store.updatePlan`). Encerrar fica aqui também, com confirmação.
 */
export function EditClassDialog() {
  const { store } = useRuntime();
  const [text, setText] = useState<Record<PlanField, string>>({
    goal: String(store.cfg.goal),
    total: String(store.cfg.total),
    interval: String(store.cfg.interval),
  });
  const goal = parse(text.goal);
  const total = parse(text.total);
  const interval = parse(text.interval);
  const valid = goal != null && total != null && interval != null;
  const set = (id: PlanField, v: string) => setText((t) => ({ ...t, [id]: v }));
  const bump = (id: PlanField, d: number) => () => setText((t) => ({ ...t, [id]: String(Math.max(1, (parse(t[id]) ?? store.cfg[id]) + d)) }));
  const close = () => store.closePlan();
  const save = (e: Event) => {
    e.preventDefault();
    if (goal != null && total != null && interval != null) store.updatePlan({ goal, total, interval });
  };

  return (
    <Modal id="planModal" title="Editar aula" icon="edit" onClose={close}>
      <form class={s.form} onSubmit={save}>
        {FIELDS.map((f) => (
          <div class={s.row} key={f.id}>
            <label for={`plan-${f.id}`}><Icon name={f.icon} class="sm" /> {f.label}</label>
            <div class={s.stepper}>
              <HoldButton class={s.bump} step={`${f.id}-`} icon="remove" label={`${f.label}: menos ${f.step}`} onStep={bump(f.id, -f.step)} />
              <input
                id={`plan-${f.id}`}
                type="number"
                inputMode="numeric"
                min={1}
                value={text[f.id]}
                onInput={(e) => set(f.id, (e.currentTarget as HTMLInputElement).value)}
                onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
              />
              <HoldButton class={s.bump} step={`${f.id}+`} icon="add" label={`${f.label}: mais ${f.step}`} onStep={bump(f.id, f.step)} />
            </div>
          </div>
        ))}
        <p class={s.info} id="planInfo">{hint(goal, total, interval, store.live.kcal, store.classMin())}</p>
        <button type="button" class={s.end} id="planEnd" onClick={() => store.askEndClass()}><Icon name="stop_circle" class="sm" /> Encerrar a aula</button>
        <div class="modalActions">
          <button type="button" class="btn ghost" id="planCancel" onClick={close}>Cancelar</button>
          <button type="submit" class="btn" id="planSave" disabled={!valid}><Icon name="check" /> Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

/** O que a mudança significa agora, antes de salvar. */
function hint(goal: number | null, total: number | null, interval: number | null, kcal: number, t: number | null): string {
  if (goal == null || total == null || interval == null) return 'Preencha os três campos com números a partir de 1.';
  if (t != null && t >= total) return `A aula já está em ${fmtClassTime(t)}: com esse tempo ela termina agora.`;
  if (kcal >= goal) return 'Você já passou dessa meta. A contagem continua.';
  const left = Math.round(goal - kcal);
  if (t == null) return `Faltam ${left} kcal. Os marcos feitos continuam; os próximos são refeitos.`;
  const min = total - t;
  return `Faltam ${left} kcal em ${fmtClassTime(min)} (${(left / min).toFixed(1).replace('.', ',')} kcal/min). Os marcos feitos continuam.`;
}

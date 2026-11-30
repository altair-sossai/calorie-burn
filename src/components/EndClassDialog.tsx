import { useRuntime } from '../app/context';
import { Icon } from './Icon';
import { Modal } from './Modal';
import s from './EndClassDialog.module.css';

/** "Encerrar a aula" (em Editar aula): confirma antes de descartar a aula. */
export function EndClassDialog() {
  const { store } = useRuntime();
  const cancel = () => store.cancelEndClass();
  return (
    <Modal id="endModal" title="Encerrar aula" icon="stop_circle" onClose={cancel}>
      <p class={s.text}>
        A aula atual é <b>encerrada</b> e você volta pra configuração. Os marcos e o relógio desta aula serão descartados.
      </p>
      <p class={s.note}>Meta, tempo, intervalo, FTP, bike e relógio dá pra mudar sem encerrar, pelos botões do topo.</p>
      <div class="modalActions">
        <button class="btn ghost" id="endCancel" onClick={cancel}>Continuar</button>
        <button class="btn" id="endConfirm" onClick={() => store.endClass()}><Icon name="stop" /> Encerrar</button>
      </div>
    </Modal>
  );
}

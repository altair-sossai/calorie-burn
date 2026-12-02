import { useState } from 'preact/hooks';
import { useRuntime } from '../app/context';
import { bmi, hrBounds, hrMaxOf, HR_ALERT_ON, type Profile } from '../domain/heartRate';
import { Icon } from './Icon';
import { Modal } from './Modal';
import s from './ProfileDialog.module.css';

type NumField = 'age' | 'weight' | 'height' | 'hrMax';
const LIMITS: Record<NumField, [number, number]> = { age: [10, 99], weight: [25, 300], height: [100, 250], hrMax: [100, 230] };

/** Texto -> inteiro dentro dos limites; '' = vazio (null); fora dos limites = inválido (undefined). */
function parse(field: NumField, text: string): number | null | undefined {
  if (text.trim() === '') return null;
  const n = Math.round(+text.replace(',', '.'));
  const [min, max] = LIMITS[field];
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

const fmt = (n: number | null | undefined) => (n == null ? '' : String(n));
const decimal = (n: number) => n.toFixed(1).replace('.', ',');

/** Linha do perfil na tela Configurar e na aba Bike. */
export function ProfileRow() {
  const { store } = useRuntime();
  const p = store.profile;
  return (
    <button class={s.row} id="profileRow" onClick={() => store.openProfile()}>
      <Icon name="person" />
      <span class={s.summary}>
        {p ? (
          <>
            <span class={s.name}>{p.sex === 'f' ? 'Mulher' : 'Homem'}, {p.age} anos</span>
            <small>{[p.weight && `${p.weight} kg`, p.height && `${p.height} cm`].filter(Boolean).join(' · ') || 'peso e altura em branco'}</small>
          </>
        ) : (
          <span class={s.name}>Preencher perfil</span>
        )}
      </span>
      {p && <span class={s.pill} id="profileRowMax">máx {hrMaxOf(p)}</span>}
      <Icon name="chevron_right" />
    </button>
  );
}

/**
 * Perfil: sexo e idade definem a FC máxima estimada (ou a medida, se informada), que pinta os batimentos no painel
 * e dispara o aviso de atenção. Peso e altura ficam guardados, só pra referência (IMC).
 */
export function ProfileDialog() {
  const { store } = useRuntime();
  const p = store.profile;
  const [sex, setSex] = useState<Profile['sex']>(p?.sex ?? 'm');
  const [text, setText] = useState<Record<NumField, string>>({ age: fmt(p?.age), weight: fmt(p?.weight), height: fmt(p?.height), hrMax: fmt(p?.hrMax) });
  const v = {
    age: parse('age', text.age),
    weight: parse('weight', text.weight),
    height: parse('height', text.height),
    hrMax: parse('hrMax', text.hrMax),
  };
  const invalid = (Object.keys(v) as NumField[]).filter((k) => v[k] === undefined);
  const ok = v.age != null && !invalid.length;
  const profile: Profile | null = ok ? { sex, age: v.age!, weight: v.weight ?? null, height: v.height ?? null, hrMax: v.hrMax ?? null } : null;
  const max = profile ? hrMaxOf(profile) : null;
  const close = () => store.closeProfile();
  const save = (e: Event) => {
    e.preventDefault();
    if (profile) store.setProfile(profile);
  };
  const field = (id: NumField, label: string, unit: string, placeholder?: string) => (
    <label class={invalid.includes(id) ? `${s.field} ${s.bad}` : s.field}>
      <span>{label}</span>
      <span class={s.input}>
        <input
          id={`profile-${id}`}
          type="number"
          inputMode="numeric"
          placeholder={placeholder}
          aria-invalid={invalid.includes(id)}
          value={text[id]}
          onInput={(e) => setText((t) => ({ ...t, [id]: (e.currentTarget as HTMLInputElement).value }))}
        />
        <small>{unit}</small>
      </span>
    </label>
  );

  return (
    <Modal id="profileModal" title="Perfil" icon="person" onClose={close}>
      <form class={s.form} onSubmit={save}>
        <div class={s.sex} role="radiogroup" aria-label="Sexo">
          {(['m', 'f'] as const).map((k) => (
            <button type="button" key={k} id={`profile-sex-${k}`} role="radio" aria-checked={sex === k} class={sex === k ? s.on : undefined} onClick={() => setSex(k)}>
              <Icon name={k === 'm' ? 'male' : 'female'} /> {k === 'm' ? 'Homem' : 'Mulher'}
            </button>
          ))}
        </div>
        <div class={s.grid}>
          {field('age', 'Idade', 'anos')}
          {field('weight', 'Peso', 'kg')}
          {field('height', 'Altura', 'cm')}
          {field('hrMax', 'FC máx. medida', 'bpm', 'opcional')}
        </div>

        <div class={s.result} id="profileResult">
          {max == null ? (
            <p class={s.muted}>{invalid.length ? 'Confira os campos em vermelho.' : 'Informe ao menos a idade.'}</p>
          ) : (
            <>
              <div class={s.max}>
                <Icon name="favorite" class={s.heart} />
                <span id="profileMax">{max}</span>
                <small>bpm máx.<br />{profile!.hrMax ? 'medida' : 'estimada'}</small>
              </div>
              <div class={s.levels} id="profileLevels">
                {hrBounds(max).map((b, i, all) => (
                  <span key={b.level} class={s[`l${b.level}`]}>
                    <b>{i === 0 ? `até ${all[1].from - 1}` : i === all.length - 1 ? `${b.from}+` : `${b.from}–${all[i + 1].from - 1}`}</b>
                    {b.name}
                  </span>
                ))}
              </div>
              <p class={s.muted}>
                Aviso de atenção a partir de <b>{Math.round((max * HR_ALERT_ON) / 100)} bpm</b> ({HR_ALERT_ON}%).
                {!profile!.hrMax && <> Estimativa pela idade ({sex === 'f' ? 'Gulati: 206 − 0,88 × idade' : 'Tanaka: 208 − 0,7 × idade'}); pode variar 10 bpm ou mais de pessoa pra pessoa.</>}
                {bmi(profile!) != null && <> IMC {decimal(bmi(profile!)!)}.</>}
              </p>
            </>
          )}
        </div>
        <p class={s.disclaimer}>
          É uma referência, não um exame. Se você tem alguma condição cardíaca ou usa remédio que mexe com a frequência, siga o limite que o médico
          passou (informe em "FC máx. medida").
        </p>

        <div class="modalActions">
          <button type="button" class="btn ghost" id="profileCancel" onClick={close}>Cancelar</button>
          <button type="submit" class="btn" id="profileSave" disabled={!profile}><Icon name="check" /> Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

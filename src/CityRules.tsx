import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Building2, Check, X } from 'lucide-react';
import { playSound, pulseHaptic } from './game/audio';
import { buildLots } from './game/city';
import { GROUPS } from './game/data';
import { DISTRICT_STEPS, districtLevels, projectById } from './game/projects';
import type { Card, CityProject, GameAction, GameState, GroupKey, ProjectId, ScoreBonus, ScoreBreakdown } from './game/types';
import { cityWorth, projectCopy } from './cityCopy';
import { projectArt } from './projectArt';
import { useDialog } from './motion';

type Locale = 'id' | 'en';
type Props = { state: GameState; locale: Locale };
type GroupName = (group: GroupKey) => string;
const say = (locale: Locale, en: string, id: string) => locale === 'id' ? id : en;
const groupKeys = Object.keys(GROUPS) as GroupKey[];

function ProjectCard({ project, locale, children }: { project: CityProject; locale: Locale; children?: React.ReactNode }) {
  const copy = projectCopy(project, locale);
  return <article className="project-card">
    <img src={projectArt(project.id)} alt="" />
    <h3>{copy.name}</h3>
    <p>{copy.description}</p>
    {children}
  </article>;
}

/** Shows each district's level, and what the selected cards would add to it. */
export function DistrictBar({ state, locale, selected, prediction, groupName }: Props & {
  selected: Card[]; prediction: ScoreBreakdown | null; groupName: GroupName;
}) {
  const [open, setOpen] = useState(false);
  const levels = useMemo(() => districtLevels(state.city), [state.city]);
  const planned = useMemo(() => prediction?.total
    ? districtLevels(buildLots(state.city, selected, state.modifier, prediction.total, !state.quick && state.projects?.includes('polder'))) : levels,
  [levels, prediction?.total, selected, state.city, state.modifier, state.projects, state.quick]);
  const owned = (state.projects ?? []).map(projectById).filter((p): p is CityProject => !!p);
  return <>
    <button type="button" className="district-bar" onClick={() => { playSound('select', state.muted); setOpen(true); }}
      aria-label={say(locale, 'Districts and city projects', 'Kawasan dan proyek kota')}>
      {groupKeys.map(group => {
        const now = levels[group], next = planned[group];
        const rising = next.level > now.level;
        return <span key={group} className={'district' + (now.level ? ' active' : '') + (rising ? ' rising' : '')}
          style={{ '--paint': GROUPS[group].color, '--ink': GROUPS[group].ink } as CSSProperties}>
          <b key={now.level}>{now.level}</b>
          <span><em>{groupName(group)}</em>
            <small>{rising ? <><ArrowUp aria-hidden />{say(locale, 'Level up', 'Naik level')}</>
              : now.level ? `+${now.chips} chip` : `${next.built}/${now.next}`}</small></span>
          <i style={{ '--fill': `${100 * Math.min(1, next.built / (now.next ?? Math.max(1, next.built)))}%` } as CSSProperties} />
        </span>;
      })}
      {owned.length > 0 && <span className="project-stamps">{owned.map(project =>
        <img key={project.id} src={projectArt(project.id)} alt={projectCopy(project, locale).name} />)}</span>}
    </button>
    {open && createPortal(<CityPlan state={state} locale={locale} groupName={groupName} owned={owned} onClose={() => setOpen(false)} />,
      document.querySelector('.game-screen')!)}
  </>;
}

function CityPlan({ state, locale, groupName, owned, onClose }: Props & { groupName: GroupName; owned: CityProject[]; onClose: () => void }) {
  const levels = districtLevels(state.city);
  const title = say(locale, 'Your city plan', 'Rencana kota');
  return <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
    <section ref={useDialog(onClose)} className="modal city-plan" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => e.stopPropagation()}>
      <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X aria-hidden /></button></header>
      <div className="modal-body">
        <p>{say(locale, 'Every new asset that scores raises its district. Higher districts add chips to each matching card you play.',
          'Aset baru yang menghasilkan poin ikut membesarkan kawasannya. Makin tinggi levelnya, makin besar bonus chip tiap kartu.')}</p>
        <div className="plan-districts">{groupKeys.map(group => {
          const { built, level, next, chips } = levels[group];
          return <div key={group} style={{ '--paint': GROUPS[group].color, '--ink': GROUPS[group].ink } as CSSProperties}>
            <b>{level}</b><span><strong>{groupName(group)}</strong>
              <small>{level ? say(locale, `+${chips} chips per card. `, `+${chips} chip per kartu. `) : ''}
                {next === null ? say(locale, 'Fully grown!', 'Sudah maksimal!')
                  : say(locale, `${next - built} more new assets to level ${level + 1}.`, `Kurang ${next - built} aset baru ke level ${level + 1}.`)}</small></span>
          </div>;
        })}</div>
        <small className="plan-steps">{say(locale, 'Levels at ', 'Naik di ')}{DISTRICT_STEPS.join(', ')}{say(locale, ' different assets.', ' aset berbeda.')}</small>
        <h3>{say(locale, 'City projects', 'Proyek kota')}</h3>
        {owned.length ? <div className="project-row">{owned.map(project => <ProjectCard key={project.id} project={project} locale={locale} />)}</div>
          : <p>{say(locale, 'Clear a market to pick your first one.', 'Lolos satu pasar dulu, baru pilih proyek pertamamu.')}</p>}
      </div>
    </section>
  </div>;
}

/** Offered after markets 1, 3 and 5. The choice is free and lasts the run. */
export function ProjectPicker({ state, locale, dispatch }: Props & { dispatch: (action: GameAction) => void }) {
  const [skipped, setSkipped] = useState(false);
  const [chosen, setChosen] = useState<ProjectId | null>(null);
  const offers = (state.projectOffer ?? []).map(projectById).filter((p): p is CityProject => !!p);
  if (!offers.length) return null;
  if (skipped) return <button type="button" className="project-return" onClick={() => setSkipped(false)}>
    <Building2 aria-hidden /> {say(locale, 'Pick a city project', 'Pilih proyek kota')}
  </button>;
  const choose = (project: CityProject) => {
    if (chosen) return;
    setChosen(project.id);
    playSound('purchase', state.muted);
    pulseHaptic([10, 20, 30]);
    window.setTimeout(() => dispatch({ type: 'CHOOSE_PROJECT', projectId: project.id }), 420);
  };
  return <PickerDialog locale={locale} worth={cityWorth(state.runScore, locale)} onClose={() => { if (!chosen) setSkipped(true); }}>
    <div className={'project-row picking' + (chosen ? ' done' : '')}>{offers.map(project =>
      <div key={project.id} className={chosen === project.id ? 'chosen' : ''}>
        <ProjectCard project={project} locale={locale}>
          <button type="button" className="primary" disabled={!!chosen} onClick={() => choose(project)}>
            {chosen === project.id ? <Check aria-hidden /> : say(locale, 'Build this', 'Bangun ini')}
          </button>
        </ProjectCard>
      </div>)}</div>
  </PickerDialog>;
}

function PickerDialog({ locale, worth, onClose, children }: { locale: Locale; worth: string; onClose: () => void; children: React.ReactNode }) {
  const title = say(locale, 'Pick one city project', 'Pilih satu proyek kota');
  return <div className="modal-backdrop project-backdrop" role="presentation">
    <section ref={useDialog(onClose)} className="project-picker" role="dialog" aria-modal="true" aria-label={title}>
      <header><small>{say(locale, 'Your city is worth ', 'Nilai kotamu ')}{worth}</small><h2>{title}</h2>
        <p>{say(locale, 'It’s free and stays until the run ends.', 'Gratis. Berlaku sampai permainan selesai.')}</p></header>
      {children}
      <button type="button" className="project-skip" onClick={onClose}>{say(locale, 'See the market first', 'Lihat pasar dulu')}</button>
    </section>
  </div>;
}

/** A short banner when a district levels up on the table. */
export function DistrictToast({ state, locale, groupName }: Props & { groupName: GroupName }) {
  const levels = useMemo(() => districtLevels(state.city), [state.city]);
  const previous = useRef(levels);
  const [raised, setRaised] = useState<{ group: GroupKey; level: number; chips: number } | null>(null);
  const muted = state.muted;
  useEffect(() => {
    const before = previous.current;
    previous.current = levels;
    const group = groupKeys.filter(key => levels[key].level > before[key].level)
      .sort((a, b) => levels[b].level - levels[a].level)[0];
    if (group) {
      setRaised({ group, level: levels[group].level, chips: levels[group].chips });
      playSound('purchase', muted);
      pulseHaptic([12, 24, 12]);
    }
  }, [levels, muted]);
  useEffect(() => {
    if (!raised) return;
    const timer = window.setTimeout(() => setRaised(null), 2200);
    return () => window.clearTimeout(timer);
  }, [raised]);
  if (!raised) return null;
  return <div className="district-toast" role="status" key={raised.group + raised.level}
    style={{ '--paint': GROUPS[raised.group].color, '--ink': GROUPS[raised.group].ink } as CSSProperties}>
    <b>{raised.level}</b><span><strong>{say(locale, `${groupName(raised.group)} levelled up!`, `${groupName(raised.group)} naik level!`)}</strong>
      <small>{say(locale, `+${raised.chips} chips per card`, `+${raised.chips} chip per kartu`)}</small></span>
  </div>;
}

export function BonusTicket({ bonus, locale, groupName }: { bonus: ScoreBonus; locale: Locale; groupName: GroupName }) {
  const project = bonus.source === 'project' ? projectById(bonus.id) : undefined;
  const name = project ? projectCopy(project, locale).name
    : bonus.source === 'district' && Object.hasOwn(GROUPS, bonus.id) ? say(locale, 'District ', 'Kawasan ') + groupName(bonus.id as GroupKey) : bonus.name;
  return <span className={'bonus-ticket from-' + bonus.source}>
    {name}
    {!!bonus.chips && <b className="chips">+{bonus.chips}</b>}
    {!!bonus.mult && <b className="mult">+{bonus.mult}</b>}
    {bonus.xmult !== undefined && bonus.xmult !== 1 && <b className="xmult">×{Number(bonus.xmult.toFixed(2))}</b>}
  </span>;
}

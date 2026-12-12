import { useMemo } from 'preact/hooks';
import type { CoversApi } from './covers';
import { projectStepsCount, totalJpHours, type UiApi } from './data';
import { createLazy } from './lazy';
import type { CaptureKind, SectionId, Ymd } from './model';
import type { MoneyLive } from './money';
import { hideBrokenImage } from './photos';
import { SECTION_META } from './sections';
import { ProgressRing } from './widgets';

const ArchiveScreen = createLazy(() =>
  import('./screens/ArchiveScreen').then((m) => m.ArchiveScreen),
);
const DotnetScreen = createLazy(() =>
  import('./screens/DotnetScreen').then((m) => m.DotnetScreen),
);
const FinanceScreen = createLazy(() =>
  import('./screens/FinanceScreen').then((m) => m.FinanceScreen),
);
const JapaneseScreen = createLazy(() =>
  import('./screens/JapaneseScreen').then((m) => m.JapaneseScreen),
);
const ProjectsScreen = createLazy(() =>
  import('./screens/ProjectsScreen').then((m) => m.ProjectsScreen),
);
const StudyScreen = createLazy(() =>
  import('./screens/StudyScreen').then((m) => m.StudyScreen),
);

export interface SectionScreenProps {
  readonly id: SectionId;
  readonly today: Ymd;
  readonly nowMs: number;
  readonly ui: UiApi;
  readonly money: MoneyLive;
  readonly covers: CoversApi;
  readonly onCapture: (kind: CaptureKind) => void;
  readonly onNotify: (message: string, action?: () => void, actionLabel?: string) => void;
  readonly onNavigate: (path: string) => void;
}

interface HeroMetric {
  readonly value: string;
  readonly label: string;
  readonly tone?: 'pos' | 'neg' | 'acc';
  readonly subtitle: string;
  readonly ring?: {
    readonly value: number;
    readonly max: number;
    readonly label?: string;
  };
}

export function SectionScreen({
  id,
  today,
  nowMs,
  ui,
  money,
  covers,
  onNotify,
  onNavigate,
}: SectionScreenProps) {
  const meta = SECTION_META[id];
  const { data } = ui;
  const { balance, lastShift } = money.view;

  const hero = useMemo<HeroMetric>(() => {
    switch (id) {
      case 'finance': {
        const shiftRub = Math.max(1000, Number(lastShift.amountText.replace(',', '.')) || 5000);
        const debtRub = Math.max(0, Math.round(balance.debtMinor / 100));
        const shiftsLeft = debtRub > 0 ? Math.ceil(debtRub / shiftRub) : 0;
        return {
          value: debtRub > 0 ? `${shiftsLeft} смен` : 'Долг закрыт ✓',
          label:
            debtRub > 0
              ? `до закрытия долга (${balance.debtLabel})`
              : `чистый баланс ${balance.netLabel}`,
          tone: debtRub > 0 ? 'acc' : 'pos',
          subtitle: 'Казна, лимит месяца, график Т-Банка и копилка CoE',
          ring: { value: balance.spentMinor, max: Math.max(1, balance.limitMinor), label: 'Расход месячного лимита' },
        };
      }
      case 'dotnet': {
        const netCards = data.cards.filter((c) => c.deck === 'net');
        const known = netCards.filter((c) => c.known).length;
        const pct = netCards.length > 0 ? Math.round((known / netCards.length) * 100) : 0;
        return {
          value: `${known} / ${netCards.length}`,
          label: `${pct}% карточек колоды .NET усвоено`,
          tone: pct >= 70 ? 'pos' : 'acc',
          subtitle: 'SRS-колода, Live Code Review, Штаб выхода и CRM',
          ring: { value: known, max: Math.max(1, netCards.length) },
        };
      }
      case 'japanese': {
        const hrs = totalJpHours(data);
        const pct = Math.min(100, Math.round((hrs / 950) * 100));
        return {
          value: `${hrs} / 950 ч`,
          label: `${pct}% маршрута до JLPT N3`,
          tone: 'acc',
          subtitle: 'Часы погружения, темп 14 дней, Anki и маршрут 0 → N3',
          ring: { value: hrs, max: 950 },
        };
      }
      case 'projects': {
        const active = data.projects.filter((p) => !p.archived);
        let done = 0;
        let total = 0;
        for (const p of active) {
          const cnt = projectStepsCount(p);
          done += cnt.done;
          total += cnt.total;
        }
        return {
          value: `${done} / ${total}`,
          label: `шагов плана закрыто · вехи ${data.milestones.filter((m) => m.done).length}/${data.milestones.length}`,
          tone: done > 0 && done >= total ? 'pos' : 'acc',
          subtitle: 'Мастер-план JP28, проекты, контрольные окна и протоколы',
          ring: { value: done, max: Math.max(1, total) },
        };
      }
      case 'study': {
        const total = data.study.length;
        const done = data.study.filter((t) => t.done).length;
        const open = total - done;
        return {
          value: open === 0 && total > 0 ? 'Всё сдано ✓' : `${done} / ${total} сдано`,
          label: `${data.studySubjects.length} дисциплин · ${open} активных сдач`,
          tone: open === 0 && total > 0 ? 'pos' : 'acc',
          subtitle: 'Дисциплины СПО 09.02.07, дедлайны и отсрочка 2028',
          ring: { value: done, max: Math.max(1, total) },
        };
      }
      case 'archive': {
        const listsCount = data.lists.filter((l) => !l.archived).length;
        const notesCount = data.notes.filter((n) => !n.archived).length;
        return {
          value: `${listsCount} сп. · ${notesCount} зам.`,
          label: 'активные коллекции и Markdown-конспекты',
          tone: 'acc',
          subtitle: 'Коллекции, заметки из блокнота, архив и Diff за 7 дней',
          ring: { value: listsCount + notesCount, max: Math.max(1, data.lists.length + data.notes.length), label: 'Активные коллекции и заметки' },
        };
      }
    }
  }, [id, data, balance.debtLabel, balance.debtMinor, balance.netLabel, balance.spentMinor, balance.limitMinor, lastShift.amountText]);

  const toneClass =
    hero.tone === 'pos' ? 'is-pos' : hero.tone === 'neg' ? 'is-neg' : 'is-acc';

  return (
    <div class="ds-wrap d-screen">
      <header class="d-sec-hero">
        <img
          class="d-sec-hero__img"
          src={covers.urlFor(id)}
          alt=""
          onError={hideBrokenImage}
        />
        <div class="d-sec-hero__content">
          <div class="d-sec-hero__left">
            <div>
              <button
                type="button"
                class="d-btn d-btn--sm d-only-mobile d-mb-8"
                onClick={() => onNavigate('')}
              >
                ‹ Главная
              </button>
            </div>
            <h1 class="d-sec-hero__title">
              <span class="d-sec-hero__seal" lang="ja">
                {meta.mark}
              </span>
              <span>{meta.title}</span>
            </h1>
            <p class="d-sec-hero__sub">{hero.subtitle}</p>
          </div>

          <div class="d-sec-hero__right">
            <div class="d-sec-hero__metric">
              <span class={`d-sec-hero__metric-val ${toneClass}`}>{hero.value}</span>
              <span class="d-sec-hero__metric-lbl">{hero.label}</span>
            </div>
            {hero.ring ? (
              <ProgressRing
                value={hero.ring.value}
                max={hero.ring.max}
                size={50}
                strokeWidth={4}
                tone={hero.tone === 'pos' ? 'pos' : 'acc'}
                label={hero.ring.label ?? meta.title}
              />
            ) : null}
          </div>
        </div>
      </header>

      {id === 'finance' ? (
        <FinanceScreen today={today} nowMs={nowMs} money={money} ui={ui} onNotify={onNotify} />
      ) : null}
      {id === 'dotnet' ? <DotnetScreen today={today} ui={ui} onNotify={onNotify} /> : null}
      {id === 'japanese' ? (
        <JapaneseScreen
          today={today}
          ui={ui}
          onNotify={onNotify}
          onGoHomeTimer={() => onNavigate('')}
        />
      ) : null}
      {id === 'projects' ? (
        <ProjectsScreen
          today={today}
          ui={ui}
          liveDebtMinor={money.connected ? balance.debtMinor : undefined}
          onNotify={onNotify}
        />
      ) : null}
      {id === 'study' ? <StudyScreen today={today} ui={ui} onNotify={onNotify} /> : null}
      {id === 'archive' ? (
        <ArchiveScreen today={today} ui={ui} money={money} onNotify={onNotify} />
      ) : null}
    </div>
  );
}

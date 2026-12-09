import { useEffect, useMemo, useState } from 'preact/hooks';
import { computeJpPaceStatus } from '../../../domain/forecast';
import { Badge, Card, ProgressBar } from '../../system';
import { CardTitle } from '../CardTitle';
import { JapaneseImmersionChart } from '../charts';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { DateField } from '../DateField';
import { pickCard, totalJpHours, type JpSessionType, type UiApi } from '../data';
import { addDays, formatShort } from '../dates';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import { IconEdit, IconLock, IconSpeaker } from '../icons';
import { computeJpStageLocks } from '../locks';
import type { Ymd } from '../model';
import { ActivityHeatmap, CategorySplitBar, type HeatmapEntry, type SplitSegment } from '../widgets';
import {
  addCard,
  addJpMinutes,
  addJpStep,
  gradeCardSrs,
  importJpCards,
  patchJpVocab,
  patchNow,
  removeCard,
  setJpSessionType,
  speakJapanese,
  toggleJpStep,
  toggleKnown,
  toggleStageOverride,
} from '../ops';

const SESSION_TYPES: ReadonlyArray<{ readonly id: JpSessionType; readonly label: string }> = [
  { id: 'anki', label: 'Anki' },
  { id: 'grammar', label: 'Грамматика' },
  { id: 'reading', label: 'Чтение' },
  { id: 'listening', label: 'Аудирование' },
];

const SESSION_TYPE_NAMES: Readonly<Record<JpSessionType, string>> = {
  anki: 'Anki',
  grammar: 'Грамматика',
  reading: 'Чтение',
  listening: 'Аудирование',
};

export interface JapaneseScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly onGoHomeTimer: () => void;
}

export function JapaneseScreen({ today, ui, onNotify, onGoHomeTimer }: JapaneseScreenProps) {
  const { data, set } = ui;
  const [logDay, setLogDay] = useState<Ymd>(today);
  const [activeStageId, setActiveStageId] = useState<string>(
    data.jpStages[0]?.id ?? 'jpst_01',
  );
  const [openGuideId, setOpenGuideId] = useState<string | null>('jp1_1');

  // Редактирование Anki / базовых часов
  const [editVocab, setEditVocab] = useState(false);
  const [wordsIn, setWordsIn] = useState(String(data.jpVocab.words));
  const [kanjiIn, setKanjiIn] = useState(String(data.jpVocab.kanji));
  const [baseHrsIn, setBaseHrsIn] = useState(
    String(Math.round((data.jpVocab.baseMinutes / 60) * 10) / 10),
  );

  // Добавление шага в этап
  const [showAddStep, setShowAddStep] = useState(false);
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepTag, setNewStepTag] = useState('ПРАКТИКА');
  const [newStepGuide, setNewStepGuide] = useState('');

  // Мини-колода японского и быстрый ручной ввод минут
  const [customMinsText, setCustomMinsText] = useState('');
  const [flipped, setFlipped] = useState(false);
  const [showAllDeck, setShowAllDeck] = useState(false);
  const [deckFilter, setDeckFilter] = useState('');
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'japanese') return;
      if (t.kind === 'jp_card') {
        setShowAllDeck(true);
        setDeckFilter(t.queryText ?? '');
      }
    };
    applyTarget(consumePendingSearchTarget('japanese'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'japanese') {
        consumePendingSearchTarget('japanese');
        applyTarget(t);
      }
    });
  }, []);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const activeType: JpSessionType = data.jpTypeLog[logDay] ?? 'anki';

  const totalHrs = useMemo(() => totalJpHours(data), [data]);

  // Темп за 14 дней
  const pace14 = useMemo(() => {
    const days: Array<{
      readonly day: Ymd;
      readonly mins: number;
      readonly type?: JpSessionType;
    }> = [];
    let activeDays = 0;
    let sumMins = 0;
    for (let i = 13; i >= 0; i--) {
      const d = addDays(today, -i);
      const mins = data.jpLog[d] ?? 0;
      const tp = data.jpTypeLog[d];
      days.push(tp !== undefined ? { day: d, mins, type: tp } : { day: d, mins });
      if (mins > 0) activeDays++;
      sumMins += mins;
    }
    return {
      days,
      activeDays,
      hours14: Math.round((sumMins / 60) * 10) / 10,
      avgMinsPerDay: Math.round(sumMins / 14),
    };
  }, [data.jpLog, data.jpTypeLog, today]);

  // Разбивка минут японского по типам (Anki / Грамматика / Чтение / Аудирование) и 12-недельная тепловая карта
  const jpAnalytics = useMemo(() => {
    const byType: Record<JpSessionType, number> = {
      anki: 0,
      grammar: 0,
      reading: 0,
      listening: 0,
    };
    const heatEntries: Record<string, HeatmapEntry> = {};

    for (const [day, mins] of Object.entries(data.jpLog)) {
      if (mins <= 0) continue;
      const tp: JpSessionType = data.jpTypeLog[day] ?? 'anki';
      byType[tp] += mins;
      heatEntries[day] = {
        value: mins,
        detail: SESSION_TYPE_NAMES[tp],
      };
    }

    const fmtMin = (m: number): string =>
      m >= 60 ? `${Math.round((m / 60) * 10) / 10} ч` : `${m} мин`;

    const splitSegments: readonly SplitSegment[] = [
      { id: 'anki', label: 'Anki', value: byType.anki, valueLabel: fmtMin(byType.anki), color: 'var(--accent)' },
      { id: 'grammar', label: 'Грамматика', value: byType.grammar, valueLabel: fmtMin(byType.grammar), color: 'var(--positive)' },
      { id: 'reading', label: 'Чтение', value: byType.reading, valueLabel: fmtMin(byType.reading), color: 'var(--warning)' },
      { id: 'listening', label: 'Аудирование', value: byType.listening, valueLabel: fmtMin(byType.listening), color: 'var(--info)' },
    ];

    return { heatEntries, splitSegments };
  }, [data.jpLog, data.jpTypeLog]);

  const logMinutes = (mins: number, label: string): void => {
    addJpMinutes(set, logDay, mins, activeType, data.habitItems);
    onNotify(
      `Японский ${label} (${SESSION_TYPE_NAMES[activeType]}) на ${
        logDay === today ? 'сегодня' : formatShort(logDay)
      }`,
    );
  };

  const startJpTimer = (mins: number): void => {
    const totalMs = mins * 60_000;
    patchNow(set, { timer: { endsAt: Date.now() + totalMs, totalMs, mode: 'jp' } });
    onNotify(`Таймер Японского на ${mins} мин запущен`);
    onGoHomeTimer();
  };

  const saveVocab = (e: Event): void => {
    e.preventDefault();
    patchJpVocab(set, {
      words: Math.max(0, Math.round(Number(wordsIn) || 0)),
      kanji: Math.max(0, Math.round(Number(kanjiIn) || 0)),
      baseMinutes: Math.max(0, Math.round((Number(baseHrsIn.replace(',', '.')) || 0) * 60)),
    });
    setEditVocab(false);
    onNotify('Счётчики Anki и часов обновлены');
  };

  const currentStage =
    data.jpStages.find((s) => s.id === activeStageId) ?? data.jpStages[0] ?? null;

  const jpLocks = useMemo(
    () => computeJpStageLocks(data.jpStages, data),
    [data.jpStages, data.unlockedStages, data.milestones],
  );
  const currentJpLock = currentStage ? jpLocks[currentStage.id] : undefined;
  const isCurrentJpLocked = Boolean(currentJpLock?.locked);

  const jpCards = useMemo(() => data.cards.filter((c) => c.deck === 'jp'), [data.cards]);
  const jpKnown = jpCards.filter((c) => c.known).length;
  const activeCard = useMemo(() => pickCard(jpCards, today), [jpCards, today]);

  const submitCard = (e: Event): void => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    addCard(set, 'jp', front, back);
    setFront('');
    setBack('');
    onNotify('Карточка добавлена в мини-колоду 日本語');
  };

  const submitBulkImport = (e: Event): void => {
    e.preventDefault();
    const added = importJpCards(set, bulkText);
    if (added > 0) {
      setBulkText('');
      setShowBulkImport(false);
      onNotify(`Импортировано карточек: ${added}`);
    } else {
      onNotify('Поддерживается экспорт Anki (.tsv / .txt через Tab) и строки: слово | чтение · перевод');
    }
  };

  const handleJpAnkiFile = async (file: File): Promise<void> => {
    try {
      const raw = await file.text();
      const added = importJpCards(set, raw);
      if (added > 0) {
        setShowBulkImport(false);
        onNotify(`Из файла Anki (${file.name}) добавлено карточек: ${added}`);
      } else {
        onNotify('В файле не найдено новых карточек (проверьте разделитель Tab или |)');
      }
    } catch (err: unknown) {
      onNotify(`Не удалось прочитать файл: ${String(err)}`);
    }
  };

  const submitStep = (e: Event): void => {
    e.preventDefault();
    if (!currentStage || !newStepTitle.trim()) return;
    addJpStep(set, currentStage.id, newStepTitle, newStepTag, 30, newStepGuide);
    setNewStepTitle('');
    setNewStepGuide('');
    setShowAddStep(false);
    onNotify('Шаг добавлен в маршрут японского');
  };

  const n5Pct = Math.min(100, Math.round((totalHrs / 325) * 100));
  const n4Pct = Math.min(100, Math.round((totalHrs / 600) * 100));
  const n3Pct = Math.min(100, Math.round((totalHrs / 950) * 100));
  const stageDoneCount = currentStage ? currentStage.steps.filter((s) => s.done).length : 0;
  const stagePct =
    currentStage && currentStage.steps.length > 0
      ? Math.round((stageDoneCount / currentStage.steps.length) * 100)
      : 0;

  const jpPace = useMemo(
    () =>
      computeJpPaceStatus({
        today,
        totalHours: totalHrs,
        targetHours: 950,
        avgMinsPerDay14: pace14.avgMinsPerDay,
      }),
    [today, totalHrs, pace14.avgMinsPerDay],
  );

  useEffect(() => {
    setFlipped(false);
  }, [activeCard?.id]);

  // Клавиатурные хоткеи мини-колоды: Space — переворот, 1–4 — оценка SRS
  useEffect(() => {
    if (!activeCard) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        setFlipped((v) => !v);
        return;
      }
      if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '4') {
        event.preventDefault();
        const gradeMap = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        } as const;
        gradeCardSrs(set, activeCard.id, gradeMap[event.key], today, data.habitItems);
        setFlipped(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, set, today, data.habitItems]);

  const submitCustomMinutes = (e: Event): void => {
    e.preventDefault();
    const mins = Math.round(Number(customMinsText.trim().replace(',', '.')));
    if (!Number.isFinite(mins) || mins <= 0 || mins > 720) {
      onNotify('Введите длительность от 1 до 720 минут');
      return;
    }
    logMinutes(mins, `+${mins} мин`);
    setCustomMinsText('');
  };

  return (
    <div class="d-stack">
      {/* Верхняя полоса KPI японского */}
      <div class="d-kpi-grid">
        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Накоплено часов</span>
            <span class="d-kpi__tag d-num">{n3Pct}% к N3</span>
          </div>
          <div class="d-kpi__val d-num is-acc">{totalHrs} ч</div>
          <div class="d-kpi__sub d-num">Цель до вылета: 950 ч</div>
          <div class="d-thin-bar" aria-hidden="true">
            <span class="d-thin-bar__fill" style={{ width: `${n3Pct}%` }} />
          </div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Темп за 14 дней</span>
            <span class="d-kpi__tag d-num">{pace14.activeDays}/14 дн.</span>
          </div>
          <div class="d-kpi__val d-num is-pos">{pace14.hours14} ч</div>
          <div class="d-kpi__sub d-num">~{pace14.avgMinsPerDay} мин/день в среднем</div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Слова Anki (Kaishi)</span>
            <button
              type="button"
              class="d-link-btn d-num"
              onClick={() => patchJpVocab(set, { words: data.jpVocab.words + 10 })}
            >
              +10 слов
            </button>
          </div>
          <div class="d-kpi__val d-num">{data.jpVocab.words}</div>
          <div class="d-kpi__sub d-num">Ориентир N4: 1 500 · N3: 3 500</div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Кандзи 漢字</span>
            <button
              type="button"
              class="d-link-btn d-num"
              onClick={() => patchJpVocab(set, { kanji: data.jpVocab.kanji + 5 })}
            >
              +5 кандзи
            </button>
          </div>
          <div class="d-kpi__val d-num">{data.jpVocab.kanji}</div>
          <div class="d-kpi__sub d-num">N5: 110 · N4: 320 · N3: 650</div>
        </section>
      </div>

      {/* Трекер темпа до 950 ч (отстаю / в графике / с опережением) */}
      <Card as="section" padding="md" aria-label="Трекер темпа 0 → JLPT N3 (950 ч)">
        <div class="d-row-between d-mb-8" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <CardTitle mark="歩" text="Трекер темпа · 0 → JLPT N3 (950 ч)" extra="d-mb-0" />
          <Badge
            size="md"
            dot
            tone={
              jpPace.verdict === 'ahead'
                ? 'positive'
                : jpPace.verdict === 'on-track'
                  ? 'accent'
                  : 'warning'
            }
          >
            {jpPace.verdictLabel}
          </Badge>
        </div>

        <ProgressBar
          value={totalHrs}
          max={950}
          size="md"
          tone={
            jpPace.verdict === 'ahead'
              ? 'positive'
              : jpPace.verdict === 'on-track'
                ? 'accent'
                : 'warning'
          }
          label={`План на сегодня: ${jpPace.expectedHoursNow} ч (${jpPace.deltaHours >= 0 ? `+${jpPace.deltaHours}` : jpPace.deltaHours} ч)`}
          valueLabel={`${totalHrs} / 950 ч (${n3Pct}%)`}
        />

        <div class="d-row-between d-mt-8" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <span class="d-muted-sm d-num">
            Нужный темп: <strong>{jpPace.requiredMinsPerDay} мин/день</strong> · факт 14 дн.:{' '}
            <strong>{jpPace.avgMinsPerDay14} мин/день</strong>
          </span>
          <span class="d-muted-sm d-num">{jpPace.projectedFinishLabel}</span>
        </div>
      </Card>

      {/* Полноширинная кривая погружения Факт vs План до 950 ч (JLPT N3) */}
      <JapaneseImmersionChart
        today={today}
        jpLog={data.jpLog}
        baseMinutes={data.jpVocab.baseMinutes}
        avgMinsPerDay14={pace14.avgMinsPerDay}
      />

      <div class="d-screen__grid">
        {/* Левая колонка: счётчик часов + шкалы N5/N4/N3 + Anki + мини-колода */}
        <div class="d-stack">
          <section class="d-card">
            <CardTitle
              mark="時"
              text="Записать занятие и таймер"
              aside={`на дату: ${(data.jpLog[logDay] ?? 0)} мин`}
            />
            <div class="d-field">
              <span class="d-field__label">Дата занятия</span>
              <DateField
                value={logDay}
                today={today}
                max={today}
                quickYesterday
                onChange={(v) => {
                  if (v !== '') setLogDay(v);
                }}
              />
            </div>

            <div class="d-field">
              <span class="d-field__label">Тип сессии</span>
              <div class="d-strip">
                {SESSION_TYPES.map((tp) => (
                  <button
                    type="button"
                    key={tp.id}
                    class={activeType === tp.id ? 'd-cat is-on' : 'd-cat'}
                    aria-pressed={activeType === tp.id}
                    onClick={() => setJpSessionType(set, logDay, tp.id)}
                  >
                    {tp.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="d-cats">
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus d-num"
                onClick={() => logMinutes(15, '+15 мин')}
              >
                +15м
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus d-num"
                onClick={() => logMinutes(30, '+30 мин')}
              >
                +30м
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus d-num"
                onClick={() => logMinutes(45, '+45 мин')}
              >
                +45м
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus d-num"
                onClick={() => logMinutes(60, '+1 ч')}
              >
                +1ч
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus d-num"
                onClick={() => logMinutes(90, '+1.5 ч')}
              >
                +1.5ч
              </button>
            </div>

            <form class="d-form d-mt-10" onSubmit={submitCustomMinutes}>
              <input
                class="d-input d-input--compact d-num"
                type="number"
                min={1}
                max={720}
                placeholder="Свои минуты (напр. 25)…"
                value={customMinsText}
                onInput={(e) => setCustomMinsText(e.currentTarget.value)}
              />
              <button
                type="submit"
                class="d-btn d-btn--sm d-btn--primary"
                disabled={customMinsText.trim() === ''}
              >
                + Записать
              </button>
            </form>

            <div class="d-row-between d-mt-12">
              <span class="d-muted-sm">Запустить живой таймер на главной:</span>
              <div class="d-row-end">
                {(data.jpLog[logDay] ?? 0) > 0 ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => logMinutes(-15, '−15 мин')}
                  >
                    −15м
                  </button>
                ) : null}
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => startJpTimer(25)}
                >
                  ▶ 25м
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--primary"
                  onClick={() => startJpTimer(45)}
                >
                  ▶ 45м JP
                </button>
              </div>
            </div>

            {/* Полоска 14 дней с 4 уровнями интенсивности */}
            <div class="d-pace-strip d-mt-12" aria-label="Активность за 14 дней">
              {pace14.days.map((d) => {
                const lvlClass =
                  d.mins > 60
                    ? 'd-pace-cell is-lv3'
                    : d.mins >= 30
                      ? 'd-pace-cell is-lv2'
                      : d.mins > 0
                        ? 'd-pace-cell is-lv1'
                        : 'd-pace-cell';
                const tpText = d.type ? ` · ${SESSION_TYPE_NAMES[d.type]}` : '';
                return (
                  <div
                    key={d.day}
                    class={lvlClass}
                    title={`${formatShort(d.day)}: ${d.mins} мин${tpText}`}
                  >
                    <span class="d-num">{Number(d.day.slice(8))}</span>
                  </div>
                );
              })}
            </div>
            <div class="d-pace-legend d-num">
              <span>0м</span>
              <span>&lt;30м</span>
              <span>30–60м</span>
              <span>&gt;60м</span>
            </div>

            {/* 12-недельная тепловая карта активности японского (в стиле GitHub) */}
            <div class="d-mt-12">
              <ActivityHeatmap
                today={today}
                entries={jpAnalytics.heatEntries}
                weeks={12}
                unit="мин"
                thresholds={[15, 45, 75]}
                caption="Погружение за 12 недель"
              />
            </div>

            {/* Сегментированная разбивка минут по 4 типам занятий */}
            <div class="d-mt-12">
              <div class="d-muted-sm d-mb-6">Разбивка времени по типам практики</div>
              <CategorySplitBar
                segments={jpAnalytics.splitSegments}
                emptyText="Отметьте первую сессию (+30м / +45м), чтобы увидеть баланс Anki · Грамматики · Чтения · Аудирования"
              />
            </div>
          </section>

          <section class="d-card">
            <CardTitle mark="級" text="Шкалы JLPT N5 / N4 / N3 и Anki" />
            <div class="d-stack-sm">
              <ProgressBar
                value={totalHrs}
                max={325}
                size="sm"
                tone={n5Pct >= 100 ? 'positive' : 'accent'}
                label="JLPT N5 (04.07.2027 · ДВФУ)"
                valueLabel={`${totalHrs} / 325 ч (${n5Pct}%)`}
              />
              <ProgressBar
                value={totalHrs}
                max={600}
                size="sm"
                tone={n4Pct >= 100 ? 'positive' : 'accent'}
                label="JLPT N4 (05.12.2027 · ключ к CoE)"
                valueLabel={`${totalHrs} / 600 ч (${n4Pct}%)`}
              />
              <ProgressBar
                value={totalHrs}
                max={950}
                size="sm"
                tone={n3Pct >= 100 ? 'positive' : 'accent'}
                label="JLPT N3 (02.07.2028 · цель до вылета)"
                valueLabel={`${totalHrs} / 950 ч (${n3Pct}%)`}
              />
            </div>

            <div class="d-row-between d-mt-12">
              <div class="d-cats">
                <button
                  type="button"
                  class="d-btn d-btn--sm d-num"
                  onClick={() => patchJpVocab(set, { words: data.jpVocab.words + 10 })}
                >
                  +10 слов
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-num"
                  onClick={() => patchJpVocab(set, { kanji: data.jpVocab.kanji + 5 })}
                >
                  +5 кандзи
                </button>
              </div>
              <button
                type="button"
                class="d-link-btn d-link-btn--ico"
                onClick={() => {
                  setWordsIn(String(data.jpVocab.words));
                  setKanjiIn(String(data.jpVocab.kanji));
                  setBaseHrsIn(String(Math.round((data.jpVocab.baseMinutes / 60) * 10) / 10));
                  setEditVocab((v) => !v);
                }}
              >
                <span>Точная сверка</span>
                <IconEdit size={12} />
              </button>
            </div>

            {editVocab ? (
              <form class="d-form d-form--col d-mt-12" onSubmit={saveVocab}>
                <div class="d-grid-3">
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Слова Anki</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="number"
                      min={0}
                      value={wordsIn}
                      onInput={(e) => setWordsIn(e.currentTarget.value)}
                    />
                  </label>
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Кандзи</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="number"
                      min={0}
                      value={kanjiIn}
                      onInput={(e) => setKanjiIn(e.currentTarget.value)}
                    />
                  </label>
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">База ч (до лога)</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="text"
                      value={baseHrsIn}
                      onInput={(e) => setBaseHrsIn(e.currentTarget.value)}
                    />
                  </label>
                </div>
                <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                  Сохранить счётчики
                </button>
              </form>
            ) : null}
          </section>

          <section class="d-card">
            <div class="d-row-between d-mb-12">
              <CardTitle
                mark="詞"
                text="Мини-колода 日本語"
                aside={`${jpKnown}/${jpCards.length} выучено`}
                extra="d-mb-0"
              />
              {activeCard ? (
                <button
                  type="button"
                  class="d-icon-btn"
                  aria-label="Озвучить по-японски"
                  title="Озвучить слово (ja-JP)"
                  onClick={() => {
                    if (!speakJapanese(activeCard.front)) {
                      onNotify('Синтез речи ja-JP недоступен в этом браузере');
                    }
                  }}
                >
                  <IconSpeaker size={15} />
                </button>
              ) : null}
            </div>
            {activeCard ? (
              <>
                <div class="d-flip-scene d-trainer-scene">
                  <button
                    type="button"
                    class={flipped ? 'd-flip-card is-flipped' : 'd-flip-card'}
                    onClick={() => setFlipped((v) => !v)}
                  >
                    <span class="d-flip-face d-flip-face--front">
                      <span class="d-trainer-card__side">
                        ЗНАК / СЛОВО
                        {(activeCard.nextReviewAt ?? activeCard.due) ? (
                          <span class="d-num">
                            {' '}· след. {formatShort((activeCard.nextReviewAt ?? activeCard.due)!)}
                          </span>
                        ) : null}
                      </span>
                      <span
                        class={
                          activeCard.front.length <= 4
                            ? 'd-trainer-card__kanji'
                            : 'd-trainer-card__body'
                        }
                      >
                        {activeCard.front}
                      </span>
                    </span>
                    <span class="d-flip-face d-flip-face--back">
                      <span class="d-trainer-card__side">ЧТЕНИЕ И ПЕРЕВОД</span>
                      <span class="d-trainer-card__body">{activeCard.back}</span>
                    </span>
                  </button>
                </div>
                <div class="d-srs-row d-srs-row--4">
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      gradeCardSrs(set, activeCard.id, 'again', today, data.habitItems);
                      setFlipped(false);
                    }}
                  >
                    Снова
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      gradeCardSrs(set, activeCard.id, 'hard', today, data.habitItems);
                      setFlipped(false);
                    }}
                  >
                    Трудно · +1д
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--plus"
                    onClick={() => {
                      gradeCardSrs(set, activeCard.id, 'good', today, data.habitItems);
                      setFlipped(false);
                    }}
                  >
                    Хорошо · +3д
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--primary"
                    onClick={() => {
                      gradeCardSrs(set, activeCard.id, 'easy', today, data.habitItems);
                      setFlipped(false);
                    }}
                  >
                    Легко · +7д
                  </button>
                </div>
              </>
            ) : null}

            <form class="d-form d-mt-12" onSubmit={submitCard}>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Слово: 電車"
                value={front}
                onInput={(e) => setFront(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Чтение: でんしゃ · поезд"
                value={back}
                onInput={(e) => setBack(e.currentTarget.value)}
              />
              <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                +
              </button>
            </form>

            <div class="d-row-between d-mt-10">
              <button
                type="button"
                class="d-link-btn"
                aria-expanded={showAllDeck}
                onClick={() => setShowAllDeck((v) => !v)}
              >
                {showAllDeck ? 'Скрыть всю колоду ▲' : `Показать всю колоду (${jpCards.length}) ▼`}
              </button>
              <button
                type="button"
                class="d-link-btn"
                aria-expanded={showBulkImport}
                onClick={() => setShowBulkImport((v) => !v)}
              >
                {showBulkImport ? 'Закрыть импорт' : 'Импорт Anki (.tsv / .txt) ＋'}
              </button>
            </div>

            {showBulkImport ? (
              <form class="d-form d-form--col d-mt-10" onSubmit={submitBulkImport}>
                <p class="d-muted-sm">
                  Загрузите текстовый экспорт из Anki (`.txt` / `.tsv`, разделитель `Tab` или `|`, комментарии `#separator:tab` и HTML очищаются автоматически) или вставьте строки вручную.
                </p>
                <textarea
                  class="d-textarea"
                  rows={4}
                  placeholder={`Формат Anki (Tab) или через | :\n電車\tでんしゃ · поезд\n静か | しずか · тихий`}
                  value={bulkText}
                  onInput={(e) => setBulkText(e.currentTarget.value)}
                />
                <div class="d-row-between">
                  <label class="d-btn d-btn--sm">
                    Файл Anki (.tsv / .txt)
                    <input
                      type="file"
                      accept=".tsv,.txt,text/tab-separated-values,text/plain"
                      hidden
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const file = input.files?.[0];
                        input.value = '';
                        if (file !== undefined) void handleJpAnkiFile(file);
                      }}
                    />
                  </label>
                  <div class="d-row-gap-6">
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setShowBulkImport(false)}
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      class="d-btn d-btn--sm d-btn--primary"
                      disabled={bulkText.trim() === ''}
                    >
                      Импортировать
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            {showAllDeck ? (
              <div class="d-mt-8">
                <input
                  class="d-input d-input--compact d-mb-8"
                  type="search"
                  placeholder="Фильтр по колоде 日本語…"
                  value={deckFilter}
                  onInput={(e) => setDeckFilter(e.currentTarget.value)}
                />
                <ul class="d-list d-scroll-list">
                  {jpCards
                    .filter((c) => {
                      const q = deckFilter.trim().toLowerCase();
                      return (
                        q === '' ||
                        c.front.toLowerCase().includes(q) ||
                        c.back.toLowerCase().includes(q)
                      );
                    })
                    .map((c) => (
                  <li key={c.id} class="d-list__row d-list__row--top">
                    <label class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={c.known}
                        onChange={() => toggleKnown(set, c.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">{c.front}</span>
                        <span class="d-task__due">
                          {c.back}
                          {(c.nextReviewAt ?? c.due)
                            ? ` · повтор ${formatShort((c.nextReviewAt ?? c.due)!)}`
                            : ''}
                        </span>
                      </span>
                    </label>
                    <div class="d-row-gap-6">
                      <button
                        type="button"
                        class="d-icon-btn"
                        aria-label={`Озвучить ${c.front}`}
                        onClick={() => speakJapanese(c.front)}
                      >
                        <IconSpeaker size={14} />
                      </button>
                      <ConfirmDeleteBtn
                        iconOnly
                        ariaLabel="Удалить карточку"
                        onConfirm={() => removeCard(set, c.id)}
                      />
                    </div>
                  </li>
                ))}
                </ul>
              </div>
            ) : null}
          </section>
        </div>

        {/* Правая колонка: 4-этапный маршрут 0 → N5 → N4 → N3 (28 шагов с гайдами и ссылками) */}
        <div class="d-stack">
          <section class="d-card">
            <CardTitle
              mark="道"
              text="Маршрут 0 → N5 → N4 → N3 (4 этапа, 28 шагов)"
            />
            <div class="d-strip d-strip--wrap-desktop d-mb-12" role="tablist">
              {data.jpStages.map((st, idx) => {
                const doneCnt = st.steps.filter((s) => s.done).length;
                const lockInfo = jpLocks[st.id];
                const locked = Boolean(lockInfo?.locked);
                const isActive = st.id === currentStage?.id;
                const cls = [
                  'd-cat',
                  'd-cat--sm',
                  isActive ? 'is-on' : '',
                  locked ? 'is-locked' : idx > 0 ? 'is-unlocked' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    type="button"
                    key={st.id}
                    class={cls}
                    onClick={() => setActiveStageId(st.id)}
                  >
                    {locked ? <IconLock size={12} className="d-ico-inline" /> : null}
                    <span>
                      {st.code} · {st.short} ({doneCnt}/{st.steps.length})
                    </span>
                  </button>
                );
              })}
            </div>

            {currentStage ? (
              <div>
                <div
                  class={
                    isCurrentJpLocked
                      ? 'd-stage-head d-stage-head--locked'
                      : currentStage.code !== '01'
                        ? 'd-stage-head d-stage-head--open'
                        : 'd-stage-head'
                  }
                >
                  <div class="d-row-between">
                    <strong class="d-serif-sub d-inline-ico-head">
                      {isCurrentJpLocked ? <IconLock size={14} className="d-ico-inline" /> : null}
                      <span>
                        Этап {currentStage.code} · {currentStage.title}
                      </span>
                    </strong>
                    <div class="d-row-gap-6">
                      {!isCurrentJpLocked && currentStage.code !== '01' ? (
                        <span class="d-stage-open-pill">
                          {currentJpLock?.manualOverride ? 'Открыто досрочно' : 'Открыто'}
                        </span>
                      ) : null}
                      {!isCurrentJpLocked && currentJpLock?.manualOverride ? (
                        <button
                          type="button"
                          class="d-link-btn"
                          onClick={() => {
                            toggleStageOverride(set, currentJpLock.key);
                            onNotify(`Этап ${currentStage.short} возвращён под авто-условие`);
                          }}
                        >
                          Вернуть замок
                        </button>
                      ) : null}
                      <span class="d-muted-sm d-num">
                        {currentStage.date} · цель {currentStage.targetHours} ч
                      </span>
                    </div>
                  </div>
                  <p class="d-empty d-mt-6">{currentStage.summary}</p>
                  <div class="d-thin-bar" aria-hidden="true">
                    <span
                      class={stagePct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
                      style={{ width: `${stagePct}%` }}
                    />
                  </div>
                </div>

                {isCurrentJpLocked && currentJpLock ? (
                  <div class="d-stage-lock-box d-mt-10">
                    <div class="d-stage-lock-box__head">
                      <span class="d-stage-lock-box__icon" aria-hidden="true">
                        <IconLock size={16} />
                      </span>
                      <div class="d-stage-lock-box__copy">
                        <strong class="d-stage-lock-box__title">
                          Рубеж «{currentStage.short}» закрыт до закрепления базы
                        </strong>
                        <p class="d-stage-lock-box__desc">{currentJpLock.conditionTitle}</p>
                      </div>
                    </div>

                    <div class="d-stage-lock-box__meter">
                      <div class="d-limit__head">
                        <span>{currentJpLock.conditionProgressLabel}</span>
                        <span class="d-num is-acc">{currentJpLock.progressPct}%</span>
                      </div>
                      <div class="d-limit__bar">
                        <span
                          class="d-limit__fill"
                          style={{ width: `${currentJpLock.progressPct}%` }}
                        />
                      </div>
                    </div>

                    <div class="d-stage-lock-preview" aria-hidden="true">
                      {currentStage.steps.slice(0, 3).map((step) => (
                        <div key={step.id} class="d-stage-lock-preview__row">
                          <span class="d-tag">{step.tag}</span>
                          <span>{step.title}</span>
                        </div>
                      ))}
                    </div>

                    <div class="d-row-between d-mt-12">
                      <span class="d-muted-sm">
                        В этапе {currentStage.steps.length} шагов · не перескакивай уровни без фундамента
                      </span>
                      <button
                        type="button"
                        class="d-btn d-btn--sm"
                        onClick={() => {
                          toggleStageOverride(set, currentJpLock.key);
                          onNotify(`Этап ${currentStage.short} открыт досрочно`);
                        }}
                      >
                        Открыть досрочно
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <ul class="d-list d-mt-10">
                      {currentStage.steps.map((step) => {
                        const expanded = openGuideId === step.id;
                        return (
                          <li key={step.id} class="d-step-block">
                            <div class={step.done ? 'd-task is-done' : 'd-task'}>
                              <label class="d-task__main">
                                <input
                                  type="checkbox"
                                  class="d-checkbox"
                                  checked={step.done}
                                  onChange={() => toggleJpStep(set, currentStage.id, step.id)}
                                />
                                <span class="d-task__text">
                                  <span class="d-task__label">
                                    <span class="d-tag d-mr-6">{step.tag}</span>
                                    {step.title}
                                  </span>
                                  <span class="d-task__due d-num">
                                    ~{step.mins} мин{step.mobile ? ' · можно с телефона' : ''}
                                  </span>
                                </span>
                              </label>
                              {step.guide || (step.links && step.links.length > 0) ? (
                                <button
                                  type="button"
                                  class="d-btn d-btn--sm"
                                  onClick={() => setOpenGuideId(expanded ? null : step.id)}
                                >
                                  {expanded ? 'Скрыть' : 'Гайд'}
                                </button>
                              ) : null}
                            </div>

                            {expanded ? (
                              <div class="d-guide-wrap">
                                {step.links && step.links.length > 0 ? (
                                  <div class="d-cats d-mb-8">
                                    {step.links.map((lnk) => (
                                      <a
                                        key={lnk.url}
                                        href={lnk.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="d-btn d-btn--sm d-btn--plus"
                                      >
                                        {lnk.label}
                                      </a>
                                    ))}
                                  </div>
                                ) : null}
                                {step.guide ? <pre class="d-guide-box">{step.guide}</pre> : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>

                    {showAddStep ? (
                      <form class="d-form d-form--col d-mt-12" onSubmit={submitStep}>
                        <div class="d-grid-2">
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            placeholder="Название шага"
                            value={newStepTitle}
                            onInput={(e) => setNewStepTitle(e.currentTarget.value)}
                          />
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            placeholder="Тег (ANKI / N4 / ЧТЕНИЕ)"
                            value={newStepTag}
                            onInput={(e) => setNewStepTag(e.currentTarget.value)}
                          />
                        </div>
                        <textarea
                          class="d-textarea"
                          placeholder="Краткий гайд или ссылка (необязательно)"
                          value={newStepGuide}
                          onInput={(e) => setNewStepGuide(e.currentTarget.value)}
                        />
                        <div class="d-row-end">
                          <button
                            type="button"
                            class="d-btn d-btn--sm"
                            onClick={() => setShowAddStep(false)}
                          >
                            Отмена
                          </button>
                          <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                            Добавить шаг
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button type="button" class="d-add" onClick={() => setShowAddStep(true)}>
                        + Добавить свой шаг в этап {currentStage.code}
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

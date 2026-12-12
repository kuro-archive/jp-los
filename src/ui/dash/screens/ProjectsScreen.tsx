import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  DOC_GROUPS,
  DOC_STATUS_LABELS,
  type DocGroupId,
  type DocStatus,
} from '../../../data/documents';
import { emergencyProtocols, shortWindows } from '../../../data/plan';
import { CardTitle } from '../CardTitle';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { projectStepsCount, type Project, type UiApi } from '../data';
import { daysBetween, formatShort } from '../dates';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import { IconEdit, IconLock } from '../icons';
import { buildIcsCalendar, downloadIcsFile, type IcsEventInput } from '../icsExport';
import { computePlanStageLocks } from '../locks';
import type { Ymd } from '../model';
import { formatNbspMoney } from '../widgets';
import {
  addDocItem,
  addProject,
  addProjectStage,
  addStep,
  removeDocItem,
  removeProject,
  removeStep,
  setDocStatus,
  toggleArchiveProject,
  toggleMilestone,
  toggleStageOverride,
  toggleStep,
  updateDocNote,
  updateStepGuide,
} from '../ops';

type PlanTab = 'projects' | 'milestones' | 'docs' | 'emergency';

const DOC_STATUS_ORDER: readonly DocStatus[] = ['todo', 'in_progress', 'ready', 'submitted'];

export interface ProjectsScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly liveDebtMinor?: number;
  readonly onNotify: (msg: string) => void;
}

export function ProjectsScreen({ today, ui, liveDebtMinor, onNotify }: ProjectsScreenProps) {
  const { data, set } = ui;
  const [tab, setTab] = useState<PlanTab>('projects');
  const [showArchived, setShowArchived] = useState(false);

  // Документы CoE: добавление и редактирование заметки
  const [docGroupFilter, setDocGroupFilter] = useState<DocGroupId | 'all'>('all');
  const [editDocNoteId, setEditDocNoteId] = useState<string | null>(null);
  const [editDocNoteText, setEditDocNoteText] = useState('');
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [newDocGroup, setNewDocGroup] = useState<DocGroupId>('coe');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocWindow, setNewDocWindow] = useState('');
  const [newDocValidity, setNewDocValidity] = useState('');
  const [newDocWorldB, setNewDocWorldB] = useState(false);

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'projects') return;
      if (t.subtab === 'docs' || t.kind === 'doc') {
        setTab('docs');
      } else if (t.subtab === 'milestones' || t.kind === 'milestone') {
        setTab('milestones');
      } else if (t.subtab === 'emergency') {
        setTab('emergency');
      }
    };
    applyTarget(consumePendingSearchTarget('projects'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'projects') {
        consumePendingSearchTarget('projects');
        applyTarget(t);
      }
    });
  }, []);

  const visibleProjects = useMemo(
    () =>
      data.projects.filter((p) => (showArchived ? Boolean(p.archived) : !p.archived)),
    [data.projects, showArchived],
  );

  const [selectedProjId, setSelectedProjId] = useState<string>(
    visibleProjects[0]?.id ?? 'proj_jp28_master',
  );
  const [activeStageId, setActiveStageId] = useState<string>('pst_01');
  const [openGuideId, setOpenGuideId] = useState<string | null>(null);
  const [editGuideId, setEditGuideId] = useState<string | null>(null);
  const [editGuideText, setEditGuideText] = useState('');

  // Создание проекта
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjWithStages, setNewProjWithStages] = useState(true);

  // Добавление этапа / шага
  const [showAddStage, setShowAddStage] = useState(false);
  const [stageTitle, setStageTitle] = useState('');
  const [stageDate, setStageDate] = useState('');
  const [stageSummary, setStageSummary] = useState('');

  const [stepText, setStepText] = useState('');
  const [stepTag, setStepTag] = useState('');
  const [stepGuide, setStepGuide] = useState('');
  const [showStepGuideIn, setShowStepGuideIn] = useState(false);

  const currentProject: Project | null =
    visibleProjects.find((p) => p.id === selectedProjId) ?? visibleProjects[0] ?? null;

  const currentStage =
    currentProject?.stages?.find((st) => st.id === activeStageId) ??
    currentProject?.stages?.[0] ??
    null;

  const planLocks = useMemo(
    () =>
      currentProject?.stages
        ? computePlanStageLocks(currentProject.id, currentProject.stages, data, liveDebtMinor)
        : {},
    [currentProject, data.debts, data.unlockedStages, data.milestones, liveDebtMinor],
  );
  const currentStageLock = currentStage ? planLocks[currentStage.id] : undefined;
  const isCurrentStageLocked = Boolean(currentStageLock?.locked);

  const submitNewProj = (e: Event): void => {
    e.preventDefault();
    if (!newProjTitle.trim()) return;
    const id = addProject(set, newProjTitle, newProjWithStages);
    if (id) setSelectedProjId(id);
    setNewProjTitle('');
    onNotify('Проект создан');
  };

  const submitNewStage = (e: Event): void => {
    e.preventDefault();
    if (!currentProject || !stageTitle.trim()) return;
    addProjectStage(set, currentProject.id, stageTitle, stageDate, stageSummary);
    setStageTitle('');
    setStageDate('');
    setStageSummary('');
    setShowAddStage(false);
    onNotify('Этап добавлен в проект');
  };

  const submitNewStep = (e: Event): void => {
    e.preventDefault();
    if (!currentProject || !stepText.trim()) return;
    addStep(set, currentProject.id, stepText, {
      stageId: currentStage?.id,
      tag: stepTag,
      guide: stepGuide,
    });
    setStepText('');
    setStepTag('');
    setStepGuide('');
    setShowStepGuideIn(false);
    onNotify('Шаг добавлен');
  };

  const milestonesDone = data.milestones.filter((m) => m.done).length;
  const docsReadyCount = useMemo(
    () => data.docChecklist.filter((d) => d.status === 'ready' || d.status === 'submitted').length,
    [data.docChecklist],
  );
  const docsPct =
    data.docChecklist.length > 0
      ? Math.round((docsReadyCount / data.docChecklist.length) * 100)
      : 0;
  const currentMilestoneId = useMemo(
    () => data.milestones.find((m) => !m.done)?.id ?? null,
    [data.milestones],
  );

  const exportWindowsIcs = (): void => {
    const events: IcsEventInput[] = shortWindows.map((sw) => ({
      uid: `jp28-win-${sw.id}`,
      title: `JP28 · ${sw.title}`,
      startDate: sw.start,
      description: sw.desc,
      alarmDaysBefore: [14, 7, 2],
    }));
    const ics = buildIcsCalendar(events, 'JP28 · Критические окна');
    downloadIcsFile('jp28-critical-windows.ics', ics);
    onNotify(`Экспортировано критических окон в .ics: ${events.length}`);
  };

  const exportSingleWindowIcs = (sw: (typeof shortWindows)[number]): void => {
    const ics = buildIcsCalendar(
      [
        {
          uid: `jp28-win-${sw.id}`,
          title: `JP28 · ${sw.title}`,
          startDate: sw.start,
          description: sw.desc,
          alarmDaysBefore: [14, 7, 2],
        },
      ],
      `JP28 · ${sw.title}`,
    );
    downloadIcsFile(`jp28-${sw.id}.ics`, ics);
    onNotify(`Окно «${sw.title}» сохранено в .ics`);
  };

  const exportFullJp28Ics = (): void => {
    const events: IcsEventInput[] = [];
    for (const sw of shortWindows) {
      events.push({
        uid: `jp28-win-${sw.id}`,
        title: `[Окно JP28] ${sw.title}`,
        startDate: sw.start,
        description: sw.desc,
        alarmDaysBefore: [14, 7, 2],
      });
    }
    for (const d of data.debts) {
      if (d.paid) continue;
      events.push({
        uid: `jp28-debt-${d.id}`,
        title: `[Долг] ${d.title} (${Math.round(d.amtMinor / 100).toLocaleString('ru-RU')} ₽)`,
        startDate: d.due,
        description: `Срок: ${d.deadlineLabel}`,
        alarmDaysBefore: [7, 2, 0],
      });
    }
    for (const st of data.study) {
      if (st.done || !st.due) continue;
      events.push({
        uid: `jp28-study-${st.id}`,
        title: `[СПО] ${st.text}`,
        startDate: st.due,
        alarmDaysBefore: [7, 2],
      });
    }
    const ics = buildIcsCalendar(events, 'JP28 · Полный календарь');
    downloadIcsFile('jp28-master-calendar.ics', ics);
    onNotify(`Полный календарь JP28 сохранён (.ics · ${events.length} событий)`);
  };

  const submitNewDoc = (e: Event): void => {
    e.preventDefault();
    if (!newDocTitle.trim()) return;
    addDocItem(set, {
      group: newDocGroup,
      title: newDocTitle,
      windowHint: newDocWindow,
      validityHint: newDocValidity,
      worldRule: newDocWorldB ? 'world_b' : 'both',
    });
    setNewDocTitle('');
    setNewDocWindow('');
    setNewDocValidity('');
    setNewDocWorldB(false);
    setShowAddDoc(false);
    onNotify('Документ добавлен в пакет CoE');
  };

  const protocolTone = (tag: string): 'warn' | 'pos' | 'acc' | 'neg' => {
    if (tag.includes('АНТИСРЫВ') || tag.includes('ПРИЗЫВ')) return 'neg';
    if (tag.includes('ЯПОНСКИЙ')) return 'pos';
    if (tag.includes('КАРЬЕРА')) return 'acc';
    return 'warn';
  };

  const parseProtocolSteps = (raw: string): readonly string[] =>
    raw
      .split('\n')
      .map((line) =>
        line
          .trim()
          .replace(/^\d+\)\s*/, '')
          .replace(/[`']/g, ''),
      )
      .filter((s) => s !== '');

  return (
    <div class="d-stack">
      <div class="d-subtabs" role="tablist" aria-label="Разделы плана и проектов">
        <button
          type="button"
          class={tab === 'projects' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('projects')}
        >
          Проекты и Мастер-план JP28 ({data.projects.filter((p) => !p.archived).length})
        </button>
        <button
          type="button"
          class={tab === 'milestones' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('milestones')}
        >
          Вехи и Окна ({milestonesDone}/{data.milestones.length})
        </button>
        <button
          type="button"
          class={tab === 'docs' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('docs')}
        >
          Документы CoE ({docsReadyCount}/{data.docChecklist.length})
        </button>
        <button
          type="button"
          class={tab === 'emergency' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('emergency')}
        >
          Аварийные протоколы ({emergencyProtocols.length})
        </button>
      </div>

      <div key={tab} class="d-view-enter">
        {tab === 'projects' ? (
        <div class="d-master-detail">
          {/* Левая колонка: список проектов и создание */}
          <div class="d-stack">
            <section class="d-card">
              <div class="d-row-between d-mb-12">
                <CardTitle mark="道" text="Проекты" extra="d-mb-0" />
                <button
                  type="button"
                  class="d-link-btn"
                  onClick={() => setShowArchived((v) => !v)}
                >
                  {showArchived ? 'Показать активные' : 'Архив проектов'}
                </button>
              </div>

              {visibleProjects.length === 0 ? (
                <p class="d-empty">
                  {showArchived ? 'В архиве пусто.' : 'Активных проектов нет.'}
                </p>
              ) : (
                <ul class="d-list">
                  {visibleProjects.map((p) => {
                    const cnt = projectStepsCount(p);
                    const pct = cnt.total > 0 ? Math.round((cnt.done / cnt.total) * 100) : 0;
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          class={p.id === currentProject?.id ? 'd-note-item is-on' : 'd-note-item'}
                          onClick={() => {
                            setSelectedProjId(p.id);
                            if (p.stages?.[0]) setActiveStageId(p.stages[0].id);
                          }}
                        >
                          <span class="d-note-item__title">{p.title}</span>
                          <span class="d-note-item__sub d-num">
                            {p.stages ? `${p.stages.length} эт. · ` : ''}
                            шаги {cnt.done}/{cnt.total} ({pct}%)
                          </span>
                          <span class="d-thin-bar" aria-hidden="true">
                            <span
                              class={
                                pct >= 100 && cnt.total > 0
                                  ? 'd-thin-bar__fill is-done'
                                  : 'd-thin-bar__fill'
                              }
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section class="d-card">
              <CardTitle mark="新" text="Новый проект" />
              <form class="d-form d-form--col" onSubmit={submitNewProj}>
                <input
                  class="d-input d-input--compact"
                  type="text"
                  placeholder="Название проекта"
                  value={newProjTitle}
                  maxLength={100}
                  onInput={(e) => setNewProjTitle(e.currentTarget.value)}
                />
                <label class="d-habit">
                  <input
                    type="checkbox"
                    class="d-checkbox"
                    checked={newProjWithStages}
                    onChange={() => setNewProjWithStages((v) => !v)}
                  />
                  <span>Разбить на этапы (stages)</span>
                </label>
                <button type="submit" class="d-btn d-btn--plus">
                  + Создать проект
                </button>
              </form>
            </section>
          </div>

          {/* Правая колонка: этапы, шаги и полные гайды выбранного проекта */}
          {currentProject ? (
            <section class="d-card">
              <div class="d-row-between d-mb-12">
                <CardTitle mark="章" text={currentProject.title} extra="d-mb-0" />
                <div class="d-row-end">
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      toggleArchiveProject(set, currentProject.id);
                      onNotify(
                        currentProject.archived
                          ? 'Проект возвращён из архива'
                          : 'Проект отправлен в архив',
                      );
                    }}
                  >
                    {currentProject.archived ? 'Вернуть из архива' : 'В архив'}
                  </button>
                  {currentProject.id !== 'proj_jp28_master' ? (
                    <ConfirmDeleteBtn
                      label="Удалить"
                      onConfirm={() => removeProject(set, currentProject.id)}
                    />
                  ) : null}
                </div>
              </div>

              {/* Если у проекта есть этапы (например Мастер-план JP28 — 10 этапов) */}
              {currentProject.stages && currentProject.stages.length > 0 ? (
                <>
                  <div class="d-strip d-strip--wrap-desktop d-mb-12" role="tablist">
                    {currentProject.stages.map((st, idx) => {
                      const d = st.steps.filter((s) => s.done).length;
                      const stPct =
                        st.steps.length > 0 ? Math.round((d / st.steps.length) * 100) : 0;
                      const lockInfo = planLocks[st.id];
                      const locked = Boolean(lockInfo?.locked);
                      const isActive = st.id === currentStage?.id;
                      const cls = [
                        'd-cat',
                        'd-cat--stage',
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
                          title={lockInfo?.conditionTitle}
                          onClick={() => setActiveStageId(st.id)}
                        >
                          <span class="d-inline-ico-head">
                            {locked ? <IconLock size={12} className="d-ico-inline" /> : null}
                            <span>
                              {st.code} · {st.date} ({d}/{st.steps.length})
                            </span>
                            {locked && lockInfo ? (
                              <span class="d-stage-chip-pct d-num">{lockInfo.progressPct}%</span>
                            ) : null}
                          </span>
                          <span class="d-stage-chip-bar" aria-hidden="true">
                            <span
                              class={stPct >= 100 && st.steps.length > 0 ? 'is-done' : ''}
                              style={{ width: `${stPct}%` }}
                            />
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      class="d-cat d-cat--sm"
                      onClick={() => setShowAddStage((v) => !v)}
                    >
                      + Этап
                    </button>
                  </div>

                  {showAddStage ? (
                    <form class="d-card d-mb-12 d-form d-form--col" onSubmit={submitNewStage}>
                      <div class="d-grid-2">
                        <input
                          class="d-input d-input--compact"
                          type="text"
                          placeholder="Название этапа"
                          value={stageTitle}
                          onInput={(e) => setStageTitle(e.currentTarget.value)}
                        />
                        <input
                          class="d-input d-input--compact"
                          type="text"
                          placeholder="Период (напр. Окт–Дек 27)"
                          value={stageDate}
                          onInput={(e) => setStageDate(e.currentTarget.value)}
                        />
                      </div>
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        placeholder="Краткое резюме этапа"
                        value={stageSummary}
                        onInput={(e) => setStageSummary(e.currentTarget.value)}
                      />
                      <div class="d-row-end">
                        <button type="button" class="d-btn d-btn--sm" onClick={() => setShowAddStage(false)}>
                          Отмена
                        </button>
                        <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                          Добавить этап
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {currentStage ? (
                    <div
                      class={
                        isCurrentStageLocked
                          ? 'd-stage-head d-stage-head--locked d-mb-12'
                          : currentStage.code !== '01'
                            ? 'd-stage-head d-stage-head--open d-mb-12'
                            : 'd-stage-head d-mb-12'
                      }
                    >
                      <div class="d-row-between">
                        <strong class="d-serif-sub d-inline-ico-head">
                          {isCurrentStageLocked ? (
                            <IconLock size={14} className="d-ico-inline" />
                          ) : null}
                          <span>
                            Этап {currentStage.code} · {formatNbspMoney(currentStage.title)}
                          </span>
                        </strong>
                        <div class="d-row-gap-6">
                          {!isCurrentStageLocked && currentStage.code !== '01' ? (
                            <span class="d-stage-open-pill">
                              {currentStageLock?.manualOverride ? 'Открыто досрочно' : 'Открыто'}
                            </span>
                          ) : null}
                          {!isCurrentStageLocked && currentStageLock?.manualOverride ? (
                            <button
                              type="button"
                              class="d-link-btn"
                              onClick={() => {
                                toggleStageOverride(set, currentStageLock.key);
                                onNotify(`Этап ${currentStage.code} возвращён под авто-условие`);
                              }}
                            >
                              Вернуть замок
                            </button>
                          ) : null}
                          <span class="d-muted-sm">{currentStage.date}</span>
                        </div>
                      </div>
                      {currentStage.summary ? (
                        <p class="d-empty d-mt-6">{formatNbspMoney(currentStage.summary)}</p>
                      ) : null}
                      {currentStage.unlockRule ? (
                        <p class="d-muted-sm d-mt-6">
                          Условие: {formatNbspMoney(currentStage.unlockRule)}
                        </p>
                      ) : null}
                      {(() => {
                        const stDone = currentStage.steps.filter((s) => s.done).length;
                        const stPct =
                          currentStage.steps.length > 0
                            ? Math.round((stDone / currentStage.steps.length) * 100)
                            : 0;
                        return (
                          <div class="d-thin-bar" aria-hidden="true">
                            <span
                              class={
                                stPct >= 100 && currentStage.steps.length > 0
                                  ? 'd-thin-bar__fill is-done'
                                  : 'd-thin-bar__fill'
                              }
                              style={{ width: `${stPct}%` }}
                            />
                          </div>
                        );
                      })()}
                    </div>
                  ) : null}
                </>
              ) : null}

              {/* Заблокированная карточка или список шагов активного этапа */}
              {isCurrentStageLocked && currentStage && currentStageLock ? (
                <div class="d-stage-lock-box">
                  <div class="d-stage-lock-box__head">
                    <span class="d-stage-lock-box__icon" aria-hidden="true">
                      <IconLock size={16} />
                    </span>
                    <div class="d-stage-lock-box__copy">
                      <strong class="d-stage-lock-box__title">
                        Этап {currentStage.code} пока закрыт — фокус на текущем рубеже
                      </strong>
                      <p class="d-stage-lock-box__desc">
                        {formatNbspMoney(currentStageLock.conditionTitle)}
                      </p>
                    </div>
                  </div>

                  <div class="d-stage-lock-box__meter">
                    <div class="d-limit__head">
                      <span>{formatNbspMoney(currentStageLock.conditionProgressLabel)}</span>
                      <span class="d-num is-acc">{currentStageLock.progressPct}%</span>
                    </div>
                    <div class="d-limit__bar">
                      <span
                        class="d-limit__fill"
                        style={{ width: `${currentStageLock.progressPct}%` }}
                      />
                    </div>
                  </div>

                  {currentStageLock.requirements && currentStageLock.requirements.length > 0 ? (
                    <ul class="d-lock-reqs" aria-label="Условия разблокировки этапа">
                      {currentStageLock.requirements.map((req) => (
                        <li
                          key={req.label}
                          class={req.met ? 'd-lock-req d-lock-req--met' : 'd-lock-req'}
                        >
                          <span class="d-lock-req__mark" aria-hidden="true">
                            {req.met ? '✓' : '○'}
                          </span>
                          <span class="d-lock-req__label">{formatNbspMoney(req.label)}</span>
                          <span class="d-lock-req__detail d-num">{formatNbspMoney(req.detail)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div class="d-stage-lock-preview" aria-hidden="true">
                    {currentStage.steps.slice(0, 3).map((step) => (
                      <div key={step.id} class="d-stage-lock-preview__row">
                        {step.tag ? <span class="d-tag">{step.tag}</span> : null}
                        <span>{formatNbspMoney(step.text)}</span>
                      </div>
                    ))}
                  </div>

                  <div class="d-row-between d-mt-12">
                    <span class="d-muted-sm">
                      В этапе {currentStage.steps.length} шагов · разблокируется автоматически при выполнении условия
                    </span>
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => {
                        toggleStageOverride(set, currentStageLock.key);
                        onNotify(`Этап ${currentStage.code} открыт досрочно`);
                      }}
                    >
                      Открыть досрочно
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <ul class="d-list">
                    {(currentStage ? currentStage.steps : currentProject.steps).map((step) => {
                      const expanded = openGuideId === step.id;
                      const editing = editGuideId === step.id;
                      return (
                        <li key={step.id} class="d-step-block">
                          <div class={step.done ? 'd-task is-done' : 'd-task'}>
                            <label class="d-task__main">
                              <input
                                type="checkbox"
                                class="d-checkbox"
                                checked={step.done}
                                onChange={() =>
                                  toggleStep(set, currentProject.id, step.id, currentStage?.id, today)
                                }
                              />
                              <span class="d-task__text">
                                <span class="d-task__label">
                                  {step.tag ? <span class="d-tag d-mr-6">{step.tag}</span> : null}
                                  {formatNbspMoney(step.text)}
                                </span>
                              </span>
                            </label>
                            <button
                              type="button"
                              class="d-btn d-btn--sm"
                              onClick={() => setOpenGuideId(expanded ? null : step.id)}
                            >
                              {expanded ? 'Скрыть' : step.guide ? 'Гайд' : '+ Гайд'}
                            </button>
                            <ConfirmDeleteBtn
                              iconOnly
                              ariaLabel="Удалить шаг"
                              onConfirm={() =>
                                removeStep(set, currentProject.id, step.id, currentStage?.id)
                              }
                            />
                          </div>

                          {expanded ? (
                            <div class="d-guide-wrap">
                              {editing ? (
                                <div class="d-form d-form--col">
                                  <textarea
                                    class="d-textarea"
                                    value={editGuideText}
                                    onInput={(e) => setEditGuideText(e.currentTarget.value)}
                                  />
                                  <div class="d-row-end">
                                    <button
                                      type="button"
                                      class="d-btn d-btn--sm"
                                      onClick={() => setEditGuideId(null)}
                                    >
                                      Отмена
                                    </button>
                                    <button
                                      type="button"
                                      class="d-btn d-btn--sm d-btn--plus"
                                      onClick={() => {
                                        updateStepGuide(
                                          set,
                                          currentProject.id,
                                          step.id,
                                          editGuideText,
                                          currentStage?.id,
                                        );
                                        setEditGuideId(null);
                                      }}
                                    >
                                      Сохранить гайд
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  {step.guide ? (
                                    <pre class="d-guide-box">{formatNbspMoney(step.guide)}</pre>
                                  ) : (
                                    <p class="d-empty">Подробного гайда пока нет.</p>
                                  )}
                                  <button
                                    type="button"
                                    class="d-link-btn d-link-btn--ico d-mt-6"
                                    onClick={() => {
                                      setEditGuideId(step.id);
                                      setEditGuideText(step.guide ?? '');
                                    }}
                                  >
                                    <span>Редактировать гайд</span>
                                    <IconEdit size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>

                  {/* Форма добавления нового шага */}
                  <form class="d-form d-form--col d-mt-12" onSubmit={submitNewStep}>
                    <div class="d-grid-step">
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        placeholder="Тег (ОПЦ.)"
                        value={stepTag}
                        maxLength={24}
                        onInput={(e) => setStepTag(e.currentTarget.value)}
                      />
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        placeholder="+ Добавить шаг в этот этап"
                        value={stepText}
                        maxLength={180}
                        onInput={(e) => setStepText(e.currentTarget.value)}
                      />
                      <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                        Добавить
                      </button>
                    </div>
                    {showStepGuideIn ? (
                      <textarea
                        class="d-textarea"
                        placeholder="Пошаговая инструкция / критерии выполнения"
                        value={stepGuide}
                        onInput={(e) => setStepGuide(e.currentTarget.value)}
                      />
                    ) : (
                      <button
                        type="button"
                        class="d-link-btn"
                        onClick={() => setShowStepGuideIn(true)}
                      >
                        + Прикрепить инструкцию к шагу
                      </button>
                    )}
                  </form>
                </>
              )}
            </section>
          ) : (
            <section class="d-card">
              <p class="d-empty">Выберите проект слева или создайте новый.</p>
            </section>
          )}
        </div>
      ) : null}

      {tab === 'milestones' ? (
        <div class="d-screen__grid">
          <section class="d-card">
            <CardTitle
              mark="標"
              text={`Ключевые вехи маршрута (${data.milestones.length})`}
              aside={`${milestonesDone}/${data.milestones.length}`}
            />
            <ul class="d-timeline">
              {data.milestones.map((m) => {
                const isCurrent = m.id === currentMilestoneId;
                const itemCls = m.done
                  ? 'd-tl-item is-done'
                  : isCurrent
                    ? 'd-tl-item is-current'
                    : 'd-tl-item';
                return (
                  <li key={m.id} class={itemCls}>
                    <button
                      type="button"
                      class="d-tl-node d-num"
                      aria-pressed={m.done}
                      title={m.done ? 'Снять отметку с вехи' : 'Отметить веху выполненной'}
                      onClick={() => toggleMilestone(set, m.id, today)}
                    >
                      {m.done ? '✓' : m.code}
                    </button>
                    <label class="d-tl-body">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={m.done}
                        onChange={() => toggleMilestone(set, m.id, today)}
                      />
                      <span class="d-tl-content">
                        <span class="d-tl-title">{formatNbspMoney(m.title)}</span>
                        {m.done && m.date ? (
                          <span class="d-tl-meta d-num is-pos">закрыто {formatShort(m.date)}</span>
                        ) : isCurrent ? (
                          <span class="d-tl-meta is-acc">следующая ключевая веха</span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>

          <section class="d-card">
            <div class="d-row-between d-mb-8">
              <CardTitle mark="窓" text="Короткие критические окна (7)" extra="d-mb-0" />
              <div class="d-row-gap-6 d-wrap">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={exportWindowsIcs}
                >
                  7 окон (.ics)
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--accent"
                  onClick={exportFullJp28Ics}
                >
                  Полный календарь JP28 (.ics)
                </button>
              </div>
            </div>
            <p class="d-empty">
              Узкие окна регистрации JLPT, ITPEC FE, грейса и последипломных каникул, которые нельзя пропустить. Экспорт .ics добавляет напоминания за 14, 7 и 2 дня.
            </p>
            <ul class="d-win-list">
              {shortWindows.map((sw) => {
                const left = daysBetween(today, sw.start);
                const badgeCls =
                  left < -5
                    ? 'd-win-badge is-past d-num'
                    : left <= 14
                      ? 'd-win-badge is-urgent d-num'
                      : left <= 60
                        ? 'd-win-badge is-soon d-num'
                        : 'd-win-badge is-calm d-num';
                const badgeText =
                  left < -5
                    ? 'прошло'
                    : left <= 0
                      ? 'окно открыто'
                      : `через\u00A0${left}\u00A0дн.`;
                return (
                  <li key={sw.id} class="d-win-item">
                    <div class="d-win-head">
                      <strong class="d-win-title">{formatNbspMoney(sw.title)}</strong>
                      <div class="d-row-gap-6">
                        <span class={badgeCls}>{badgeText}</span>
                        <button
                          type="button"
                          class="d-btn d-btn--xs"
                          title={`Скачать событие «${sw.title}» в календарь (.ics)`}
                          onClick={() => exportSingleWindowIcs(sw)}
                        >
                          .ics
                        </button>
                      </div>
                    </div>
                    <p class="d-win-desc">{formatNbspMoney(sw.desc)}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : null}

      {tab === 'docs' ? (
        <div class="d-stack">
          <section class="d-card d-doc-head">
            <div class="d-row-between d-mb-8">
              <CardTitle
                mark="証"
                text="Пакет документов CoE, визы и юр. щита"
                aside={`${docsReadyCount}/${data.docChecklist.length} (${docsPct}%)`}
                extra="d-mb-0"
              />
              <div class="d-row-gap-6">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={exportFullJp28Ics}
                >
                  Сроки в .ics
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--plus"
                  onClick={() => setShowAddDoc((v) => !v)}
                >
                  {showAddDoc ? 'Скрыть форму' : '+ Документ'}
                </button>
              </div>
            </div>

            <div class="d-thin-bar d-mb-10" aria-hidden="true">
              <span
                class={docsPct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
                style={{ width: `${docsPct}%` }}
              />
            </div>

            <div class="d-strip d-strip--wrap-desktop" role="group" aria-label="Группы документов CoE">
              <button
                type="button"
                class={docGroupFilter === 'all' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                onClick={() => setDocGroupFilter('all')}
              >
                Все ({docsReadyCount}/{data.docChecklist.length})
              </button>
              {DOC_GROUPS.map((grp) => {
                const items = data.docChecklist.filter((d) => d.group === grp.id);
                const ready = items.filter((d) => d.status === 'ready' || d.status === 'submitted').length;
                return (
                  <button
                    type="button"
                    key={grp.id}
                    class={docGroupFilter === grp.id ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                    onClick={() => setDocGroupFilter(grp.id)}
                  >
                    {grp.title} ({ready}/{items.length})
                  </button>
                );
              })}
            </div>

            {showAddDoc ? (
              <form class="d-form d-form--col d-mt-12" onSubmit={submitNewDoc}>
                <div class="d-grid-2">
                  <select
                    class="d-input d-input--compact"
                    value={newDocGroup}
                    onChange={(e) => setNewDocGroup(e.currentTarget.value as DocGroupId)}
                  >
                    {DOC_GROUPS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                  <input
                    class="d-input d-input--compact"
                    type="text"
                    placeholder="Название документа *"
                    value={newDocTitle}
                    onInput={(e) => setNewDocTitle(e.currentTarget.value)}
                  />
                </div>
                <div class="d-grid-2">
                  <input
                    class="d-input d-input--compact"
                    type="text"
                    placeholder="Окно получения (напр. Апр 2028)"
                    value={newDocWindow}
                    onInput={(e) => setNewDocWindow(e.currentTarget.value)}
                  />
                  <input
                    class="d-input d-input--compact"
                    type="text"
                    placeholder="Срок годности (напр. 90 дней)"
                    value={newDocValidity}
                    onInput={(e) => setNewDocValidity(e.currentTarget.value)}
                  />
                </div>
                <div class="d-row-between">
                  <label class="d-habit">
                    <input
                      type="checkbox"
                      class="d-checkbox"
                      checked={newDocWorldB}
                      onChange={() => setNewDocWorldB((v) => !v)}
                    />
                    <span>Специфично для «Мира Б» (санкции / без вуза)</span>
                  </label>
                  <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                    Сохранить документ
                  </button>
                </div>
              </form>
            ) : null}
          </section>

          {DOC_GROUPS.filter((g) => docGroupFilter === 'all' || g.id === docGroupFilter).map((grp) => {
            const items = data.docChecklist.filter((d) => d.group === grp.id);
            const ready = items.filter((d) => d.status === 'ready' || d.status === 'submitted').length;
            return (
              <section key={grp.id} class="d-card d-doc-group">
                <CardTitle
                  mark="書"
                  text={grp.title}
                  aside={`${ready}/${items.length} готово · ${grp.subtitle}`}
                />
                {items.length === 0 ? (
                  <p class="d-empty">В этой группе пока нет документов.</p>
                ) : (
                  <ul class="d-doc-list">
                    {items.map((doc) => {
                      const isDone = doc.status === 'ready' || doc.status === 'submitted';
                      const isEditingNote = editDocNoteId === doc.id;
                      return (
                        <li
                          key={doc.id}
                          class={`d-doc-item is-${doc.status}${isDone ? ' is-complete' : ''}`}
                        >
                          <div class="d-doc-item__top">
                            <div class="d-doc-item__head">
                              <strong class="d-doc-item__title">{formatNbspMoney(doc.title)}</strong>
                              <div class="d-doc-item__meta">
                                <span class="d-num">{doc.windowHint}</span>
                                <span>·</span>
                                <span>{doc.validityHint}</span>
                                {doc.worldRule === 'world_b' ? (
                                  <span class="d-doc-worldb">Мир Б</span>
                                ) : null}
                              </div>
                            </div>
                            <div class="d-doc-item__acts">
                              <select
                                class={`d-input d-input--compact d-doc-status is-${doc.status}`}
                                aria-label={`Статус документа: ${doc.title}`}
                                value={doc.status}
                                onChange={(e) => {
                                  const next = e.currentTarget.value as DocStatus;
                                  setDocStatus(set, doc.id, next);
                                }}
                              >
                                {DOC_STATUS_ORDER.map((st) => (
                                  <option key={st} value={st}>
                                    {DOC_STATUS_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                class="d-icon-btn"
                                aria-label="Редактировать заметку к документу"
                                onClick={() => {
                                  if (isEditingNote) {
                                    setEditDocNoteId(null);
                                  } else {
                                    setEditDocNoteId(doc.id);
                                    setEditDocNoteText(doc.note);
                                  }
                                }}
                              >
                                <IconEdit size={13} />
                              </button>
                              <ConfirmDeleteBtn
                                iconOnly
                                ariaLabel="Удалить документ из чек-листа"
                                onConfirm={() => removeDocItem(set, doc.id)}
                              />
                            </div>
                          </div>

                          {isEditingNote ? (
                            <form
                              class="d-form d-form--col d-mt-8"
                              onSubmit={(e) => {
                                e.preventDefault();
                                updateDocNote(set, doc.id, editDocNoteText.trim());
                                setEditDocNoteId(null);
                                onNotify('Заметка к документу сохранена');
                              }}
                            >
                              <textarea
                                class="d-textarea"
                                rows={2}
                                value={editDocNoteText}
                                placeholder="Где лежит скан, требования школы, номер справки…"
                                onInput={(e) => setEditDocNoteText(e.currentTarget.value)}
                              />
                              <div class="d-row-end">
                                <button
                                  type="button"
                                  class="d-btn d-btn--sm"
                                  onClick={() => setEditDocNoteId(null)}
                                >
                                  Отмена
                                </button>
                                <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                                  Сохранить
                                </button>
                              </div>
                            </form>
                          ) : doc.note ? (
                            <p class="d-doc-item__note">{formatNbspMoney(doc.note)}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      {tab === 'emergency' ? (
        <div class="d-screen__grid">
          {emergencyProtocols.map((em) => {
            const tone = protocolTone(em.tag);
            const steps = parseProtocolSteps(em.steps);
            return (
              <section key={em.id} class={`d-card d-proto d-proto--${tone}`}>
                <CardTitle mark="盾" text={em.title} aside={em.tag} />
                <ol class="d-proto__steps">
                  {steps.map((line, idx) => (
                    <li key={idx} class="d-proto__step">
                      <span class="d-proto__num d-num">{idx + 1}</span>
                      <span class="d-proto__txt">{formatNbspMoney(line)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : null}
      </div>
    </div>
  );
}

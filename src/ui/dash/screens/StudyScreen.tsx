import { useEffect, useMemo, useState } from 'preact/hooks';
import { ITPEC_DOMAINS } from '../../../data/itpec-course';
import { CardTitle } from '../CardTitle';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { DateField } from '../DateField';
import { ItpecFeView, SpoPracticeHub } from '../ItpecStudyHub';
import type { UiApi } from '../data';
import { formatShort } from '../dates';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import { IconEdit } from '../icons';
import type { Ymd } from '../model';
import {
  addSubject,
  addTask,
  removeSubject,
  removeTask,
  toggleTask,
  updateSubject,
  updateTask,
} from '../ops';

type StudyTab = 'tasks' | 'itpec' | 'practice';

export interface StudyScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}

export function StudyScreen({ today, ui, onNotify }: StudyScreenProps) {
  const { data, set } = ui;
  const [studyTab, setStudyTab] = useState<StudyTab>('tasks');
  const [selectedSubj, setSelectedSubj] = useState<string>('all');
  const [showNewSubj, setShowNewSubj] = useState(false);
  const [subjTitle, setSubjTitle] = useState('');
  const [subjTag, setSubjTag] = useState('СПО 09.02.07');
  const [subjNote, setSubjNote] = useState('');

  // Редактирование предмета
  const [editSubjId, setEditSubjId] = useState<string | null>(null);
  const [editSubjTitle, setEditSubjTitle] = useState('');
  const [editSubjTag, setEditSubjTag] = useState('');
  const [editSubjNote, setEditSubjNote] = useState('');

  // Новая задача учёбы
  const [taskText, setTaskText] = useState('');
  const [taskDue, setTaskDue] = useState<string>('');
  const [taskSubjId, setTaskSubjId] = useState<string>(
    data.studySubjects[0]?.id ?? '',
  );

  // Редактирование задачи
  const [editTaskId, setEditTaskId] = useState<string | null>(null);
  const [editTaskText, setEditTaskText] = useState('');
  const [editTaskDue, setEditTaskDue] = useState<string>('');

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'study') return;
      if (t.subtab === 'itpec' || t.subtab === 'practice' || t.subtab === 'tasks') {
        setStudyTab(t.subtab);
      }
      const found = data.study.find((item) => item.id === t.id);
      if (found?.subjectId) setSelectedSubj(found.subjectId);
      else setSelectedSubj('all');
    };
    applyTarget(consumePendingSearchTarget('study'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'study') {
        consumePendingSearchTarget('study');
        applyTarget(t);
      }
    });
  }, [data.study]);

  const createSubject = (e: Event): void => {
    e.preventDefault();
    if (!subjTitle.trim()) return;
    const id = addSubject(set, subjTitle, subjTag, subjNote);
    if (id) {
      setSelectedSubj(id);
      setTaskSubjId(id);
    }
    setSubjTitle('');
    setSubjNote('');
    setShowNewSubj(false);
    onNotify('Предмет / курс добавлен');
  };

  const saveEditSubj = (e: Event): void => {
    e.preventDefault();
    if (!editSubjId || !editSubjTitle.trim()) return;
    updateSubject(set, editSubjId, {
      title: editSubjTitle.trim(),
      tag: editSubjTag.trim() || 'КУРС',
      note: editSubjNote.trim(),
    });
    setEditSubjId(null);
    onNotify('Курс обновлён');
  };

  const createTask = (e: Event): void => {
    e.preventDefault();
    if (!taskText.trim()) return;
    const targetSubj =
      selectedSubj !== 'all' ? selectedSubj : taskSubjId || undefined;
    addTask(set, 'study', taskText, taskDue === '' ? null : taskDue, targetSubj);
    setTaskText('');
    setTaskDue('');
    onNotify('Учебная задача добавлена (видна в календаре и дедлайнах)');
  };

  const saveEditTask = (e: Event): void => {
    e.preventDefault();
    if (!editTaskId || !editTaskText.trim()) return;
    updateTask(set, 'study', editTaskId, {
      text: editTaskText.trim(),
      due: editTaskDue === '' ? null : editTaskDue,
    });
    setEditTaskId(null);
    onNotify('Задача обновлена');
  };

  const filteredTasks = useMemo(() => {
    const base =
      selectedSubj === 'all'
        ? data.study
        : data.study.filter((t) => t.subjectId === selectedSubj);
    return [...base].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99');
    });
  }, [data.study, selectedSubj]);

  const subjectById = useMemo(
    () => new Map(data.studySubjects.map((s) => [s.id, s])),
    [data.studySubjects],
  );

  const openTotal = data.study.filter((t) => !t.done).length;
  const doneTotal = data.study.length - openTotal;
  const itpecDone = ITPEC_DOMAINS.filter((d) => Boolean(data.lessonProgress[d.id])).length;

  return (
    <div class="d-stack">
      <div class="d-subtabs" role="tablist" aria-label="Разделы Учёбы и ITPEC">
        <button
          type="button"
          class={studyTab === 'tasks' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setStudyTab('tasks')}
        >
          Задачи СПО ({openTotal} в работе)
        </button>
        <button
          type="button"
          class={studyTab === 'itpec' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setStudyTab('itpec')}
        >
          ITPEC FE 証 ({itpecDone}/{ITPEC_DOMAINS.length})
        </button>
        <button
          type="button"
          class={studyTab === 'practice' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setStudyTab('practice')}
        >
          Практикум CRUD / Школа 21
        </button>
      </div>

      {studyTab === 'itpec' ? (
        <ItpecFeView today={today} ui={ui} onNotify={onNotify} />
      ) : null}

      {studyTab === 'practice' ? (
        <SpoPracticeHub today={today} ui={ui} onNotify={onNotify} />
      ) : null}

      {studyTab === 'tasks' ? (
    <div class="d-master-detail">
      {/* Левая колонка: Предметы / курсы колледжа и практики */}
      <div class="d-stack">
        <section class="d-card">
          <CardTitle
            mark="科"
            text="Предметы и практика"
            aside={`${data.studySubjects.length}`}
          />
          <ul class="d-list">
            <li>
              <button
                type="button"
                class={selectedSubj === 'all' ? 'd-note-item is-on' : 'd-note-item'}
                onClick={() => setSelectedSubj('all')}
              >
                <span class="d-note-item__title">Все учебные задачи</span>
                <span class="d-note-item__sub d-num">
                  {openTotal} в работе · {doneTotal} закрыто
                </span>
              </button>
            </li>

            {data.studySubjects.map((s) => {
              const sTasks = data.study.filter((t) => t.subjectId === s.id);
              const sDone = sTasks.filter((t) => t.done).length;
              const sPct = sTasks.length > 0 ? Math.round((sDone / sTasks.length) * 100) : 0;
              if (editSubjId === s.id) {
                return (
                  <li key={s.id} class="d-p-8">
                    <form class="d-form d-form--col" onSubmit={saveEditSubj}>
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        value={editSubjTitle}
                        onInput={(e) => setEditSubjTitle(e.currentTarget.value)}
                      />
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        value={editSubjTag}
                        placeholder="Тег"
                        onInput={(e) => setEditSubjTag(e.currentTarget.value)}
                      />
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        value={editSubjNote}
                        placeholder="Заметка"
                        onInput={(e) => setEditSubjNote(e.currentTarget.value)}
                      />
                      <div class="d-row-end">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => setEditSubjId(null)}
                        >
                          Отмена
                        </button>
                        <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                          Сохранить
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }
              return (
                <li key={s.id} class="d-subj-item">
                  <button
                    type="button"
                    class={selectedSubj === s.id ? 'd-note-item is-on' : 'd-note-item'}
                    onClick={() => {
                      setSelectedSubj(s.id);
                      setTaskSubjId(s.id);
                    }}
                  >
                    <span class="d-note-item__title">
                      <span class="d-tag d-mr-6">{s.tag}</span>
                      {s.title}
                    </span>
                    <span class="d-note-item__sub">
                      <span class="d-num">{sDone}/{sTasks.length} сдано</span>
                      {s.note ? ` · ${s.note}` : ''}
                    </span>
                    <span class="d-thin-bar" aria-hidden="true">
                      <span
                        class={
                          sPct >= 100 && sTasks.length > 0
                            ? 'd-thin-bar__fill is-done'
                            : 'd-thin-bar__fill'
                        }
                        style={{ width: `${sPct}%` }}
                      />
                    </span>
                  </button>
                  <div class="d-subj-item__btns">
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label="Редактировать курс"
                      onClick={() => {
                        setEditSubjId(s.id);
                        setEditSubjTitle(s.title);
                        setEditSubjTag(s.tag);
                        setEditSubjNote(s.note);
                      }}
                    >
                      <IconEdit size={14} />
                    </button>
                    <ConfirmDeleteBtn
                      iconOnly
                      ariaLabel="Удалить курс"
                      onConfirm={() => {
                        removeSubject(set, s.id);
                        if (selectedSubj === s.id) setSelectedSubj('all');
                        // Не оставляем выбранным удалённый курс в форме новой задачи.
                        if (taskSubjId === s.id) setTaskSubjId(data.studySubjects.find((x) => x.id !== s.id)?.id ?? '');
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          {showNewSubj ? (
            <form class="d-form d-form--col d-mt-12" onSubmit={createSubject}>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Название предмета / курса"
                value={subjTitle}
                onInput={(e) => setSubjTitle(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Тег (СПО / ДИПЛОМ / ПРАКТИКА)"
                value={subjTag}
                onInput={(e) => setSubjTag(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Короткая заметка / преподаватель / формат"
                value={subjNote}
                onInput={(e) => setSubjNote(e.currentTarget.value)}
              />
              <div class="d-row-end">
                <button type="button" class="d-btn d-btn--sm" onClick={() => setShowNewSubj(false)}>
                  Отмена
                </button>
                <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                  Создать
                </button>
              </div>
            </form>
          ) : (
            <button type="button" class="d-add" onClick={() => setShowNewSubj(true)}>
              + Добавить предмет / курс
            </button>
          )}
        </section>

        <section class="d-card">
          <CardTitle mark="護" text="Памятка по колледжу и отсрочке (2028)" />
          <p class="d-empty">
            • <strong>[Мир Б · реальный график]</strong> ИУП со свободным посещением (СПО 09.02.07) оформляется через куратора по справке с работы в <strong>Этапе 03 (апр–июл 2027)</strong>, чтобы закрывать семестр точечными сдачами CRUD без ежедневных пар (в резюме РФ «Мира А» он легендируется как оформленный после 1-го семестра).
            <br />• До <strong>15.05.2028</strong> подать письменное заявление директору колледжа в 2 экз. о предоставлении последипломных каникул до 31.08.2028 (ч.17 ст.59 ФЗ-273).
            <br />• До <strong>30.06.2028</strong> приобщить справку с датой отчисления 31.08 к личному делу.
          </p>
        </section>
      </div>

      {/* Правая колонка: CRUD учебных задач и дедлайнов */}
      <section class="d-card">
        <CardTitle
          mark="学"
          text={
            selectedSubj === 'all'
              ? 'Все задачи и сдачи'
              : (subjectById.get(selectedSubj)?.title ?? 'Задачи курса')
          }
          aside={`${filteredTasks.filter((t) => !t.done).length} активных`}
        />

        <form
          class={
            selectedSubj === 'all' && data.studySubjects.length > 0
              ? 'd-grid-study-add--subj d-mb-12'
              : 'd-grid-study-add d-mb-12'
          }
          onSubmit={createTask}
        >
          <input
            class="d-input d-input--compact"
            type="text"
            placeholder="+ Новая лабораторная / CRUD / зачёт"
            value={taskText}
            onInput={(e) => setTaskText(e.currentTarget.value)}
          />
          {selectedSubj === 'all' && data.studySubjects.length > 0 ? (
            <select
              class="d-input d-input--compact"
              value={taskSubjId}
              aria-label="Предмет"
              onChange={(e) => setTaskSubjId(e.currentTarget.value)}
            >
              {data.studySubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          ) : null}
          <DateField
            value={taskDue}
            today={today}
            allowEmpty
            placeholder="Срок сдачи"
            onChange={(v) => setTaskDue(v)}
          />
          <button type="submit" class="d-btn d-btn--sm d-btn--plus">
            + Добавить
          </button>
        </form>

        {filteredTasks.length === 0 ? (
          <p class="d-empty">В этом фильтре пока нет задач.</p>
        ) : (
          <ul class="d-list">
            {filteredTasks.map((t) => {
              const subj = t.subjectId ? subjectById.get(t.subjectId) : undefined;
              if (editTaskId === t.id) {
                return (
                  <li key={t.id} class="d-log-item">
                    <form class="d-log-edit" onSubmit={saveEditTask}>
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        value={editTaskText}
                        onInput={(e) => setEditTaskText(e.currentTarget.value)}
                      />
                      <DateField
                        value={editTaskDue}
                        today={today}
                        allowEmpty
                        placeholder="Без срока"
                        onChange={(v) => setEditTaskDue(v)}
                      />
                      <div class="d-row-end">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => setEditTaskId(null)}
                        >
                          Отмена
                        </button>
                        <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                          Сохранить
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }
              return (
                <li key={t.id} class={t.done ? 'd-task is-done' : 'd-task'}>
                  <label class="d-task__main">
                    <input
                      type="checkbox"
                      class="d-checkbox"
                      checked={t.done}
                      onChange={() => toggleTask(set, 'study', t.id)}
                    />
                    <span class="d-task__text">
                      <span class="d-task__label">
                        {subj && selectedSubj === 'all' ? (
                          <span class="d-tag d-mr-6">{subj.tag}</span>
                        ) : null}
                        {t.text}
                      </span>
                      {t.due !== null ? (
                        <span
                          class={
                            t.due < today && !t.done
                              ? 'd-task__due is-late d-num'
                              : 'd-task__due d-num'
                          }
                        >
                          срок до {formatShort(t.due)}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  <button
                    type="button"
                    class="d-icon-btn"
                    aria-label="Редактировать"
                    onClick={() => {
                      setEditTaskId(t.id);
                      setEditTaskText(t.text);
                      setEditTaskDue(t.due ?? '');
                    }}
                  >
                    <IconEdit size={14} />
                  </button>
                  <ConfirmDeleteBtn iconOnly ariaLabel="Удалить задачу" onConfirm={() => removeTask(set, 'study', t.id)} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
      ) : null}
    </div>
  );
}

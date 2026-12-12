import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatMoney } from '../../domain/money';
import { requestWeeklyCoach, type WeeklyCoachResponse } from './aiClient';
import type { UiApi } from './data';
import { formatHeaderDate } from './dates';
import type { MoneyPort, Ymd } from './model';
import { addNote, addTaskReturningId } from './ops';
import { computeWeeklyAuditMetrics, type RiskAlert } from './riskRadar';

export interface WeeklyReviewProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly risks: readonly RiskAlert[];
  readonly onClose: () => void;
  readonly onNotify: (message: string) => void;
}

export function WeeklyReview({
  today,
  ui,
  money,
  risks,
  onClose,
  onNotify,
}: WeeklyReviewProps) {
  const { data, set } = ui;
  const metrics = useMemo(
    () =>
      computeWeeklyAuditMetrics({
        today,
        data,
        money,
        activeRisksCount: risks.length,
      }),
    [today, data, money, risks.length],
  );

  const [priorities, setPriorities] = useState<[string, string, string]>(['', '', '']);
  const [reflection, setReflection] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<WeeklyCoachResponse | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setPriorityAt = (idx: 0 | 1 | 2, val: string): void => {
    setPriorities((prev) => {
      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
      next[idx] = val;
      return next;
    });
  };

  const askAiAudit = async (): Promise<void> => {
    setAiBusy(true);
    setAiError(null);
    const res = await requestWeeklyCoach({
      daysToFlight: metrics.daysToFlight,
      coePct: metrics.coePct,
      debtPaidPct: metrics.debtPaidPct,
      jpWeekHours: metrics.jpWeekHours,
      jpTargetWeekHours: metrics.jpTargetWeekHours,
      jpTotalHours: metrics.jpTotalHours,
      dotnetReviewed7d: metrics.flashReviewed7d,
      openTechGaps: metrics.openTechGaps,
      crmActive: metrics.crmActive,
      crmStale: metrics.crmStale,
      habitAvgPct7d: metrics.habitAvgPct7d,
      focusMinutes7d: metrics.focusMinutes7d,
      docsReadyPct: metrics.docsReadyPct,
      activeRisksCount: metrics.activeRisksCount,
    });
    setAiBusy(false);
    if (!res.ok) {
      setAiError(res.error);
      return;
    }
    setAiResult(res.data);
  };

  const applyAiActions = (): void => {
    if (!aiResult) return;
    setPriorities([
      aiResult.nextWeekActions[0] ?? '',
      aiResult.nextWeekActions[1] ?? '',
      aiResult.nextWeekActions[2] ?? '',
    ]);
    onNotify('3 шага от AI подставлены в приоритеты недели');
  };

  const saveAudit = (): void => {
    const cleanPrios = priorities.map((p) => p.trim()).filter(Boolean);
    for (const p of cleanPrios) {
      addTaskReturningId(set, 'tasks', p, null);
    }

    const lines: string[] = [
      `# Недельный аудит JP28 · ${today}`,
      '',
      `- До вылета (01.10.2028): **${metrics.daysToFlight} дн.**`,
      `- Копилка CoE: **¥${metrics.coeJpy.toLocaleString('ru-RU')}** (${metrics.coePct}% от ¥2M) · Долг закрыт на **${metrics.debtPaidPct}%** (остаток ${formatMoney(metrics.debtMinor, 'RUB')})`,
      `- Японский за 7д: **${metrics.jpWeekHours} ч** (цель ~${metrics.jpTargetWeekHours} ч/нед, всего ${metrics.jpTotalHours}/950 ч, активных дней: ${metrics.jpDaysActive7d}/7)`,
      `- .NET и FSRS за 7д: **${metrics.flashReviewed7d} повторов**, хрупких карт: ${metrics.leechCardsCount}, техпробелов: ${metrics.openTechGaps}, CRM активных: ${metrics.crmActive} (зависших: ${metrics.crmStale})`,
      `- Ритм и фокус за 7д: **${metrics.habitAvgPct7d}% привычек**, **${metrics.focusMinutes7d} мин фокуса**`,
      `- Документы CoE: **${metrics.docsReady}/${metrics.docsTotal}** (${metrics.docsReadyPct}%)`,
    ];

    if (aiResult) {
      lines.push('', '## AI-разбор траектории', aiResult.diagnosis, '', `> ${aiResult.protocolHint}`);
    }
    if (reflection.trim() !== '') {
      lines.push('', '## Личный вывод недели', reflection.trim());
    }
    if (cleanPrios.length > 0) {
      lines.push('', '## 3 приоритета на следующую неделю', ...cleanPrios.map((p, i) => `${i + 1}. ${p}`));
    }

    addNote(set, {
      title: `Аудит недели · ${today}`,
      collection: 'Недельный аудит',
      body: lines.join('\n'),
    });

    onNotify(
      cleanPrios.length > 0
        ? `Аудит сохранён в Архив и создано задач: ${cleanPrios.length}`
        : 'Недельный аудит сохранён в Архив',
    );
    onClose();
  };

  return (
    <div
      class="d-modal-bg"
      role="dialog"
      aria-modal="true"
      aria-label="Недельный аудит JP28"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="d-modal d-wk">
        <div class="d-modal__head">
          <div>
            <h2 class="d-modal__title">Недельный аудит JP28</h2>
            <p class="d-muted d-wk__sub">
              {formatHeaderDate(today)} · до вылета {metrics.daysToFlight} дн.
            </p>
          </div>
          <button type="button" class="d-sheet__x" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        <div class="d-wk__grid">
          <div class="d-wk__cell">
            <span class="d-wk__lbl">Финансы · CoE / Долг</span>
            <strong class="d-num">
              {metrics.coePct}% CoE · {metrics.debtPaidPct}% долга
            </strong>
            <span class="d-wk__hint">
              ¥{metrics.coeJpy.toLocaleString('ru-RU')} · остаток {formatMoney(metrics.debtMinor, 'RUB')}
            </span>
          </div>

          <div class="d-wk__cell">
            <span class="d-wk__lbl">Японский за 7 дней</span>
            <strong class={`d-num ${metrics.jpWeekHours >= metrics.jpTargetWeekHours ? 'is-pos' : 'is-acc'}`}>
              {metrics.jpWeekHours} / {metrics.jpTargetWeekHours} ч
            </strong>
            <span class="d-wk__hint">
              {metrics.jpDaysActive7d}/7 дней · всего {metrics.jpTotalHours}/950 ч
            </span>
          </div>

          <div class="d-wk__cell">
            <span class="d-wk__lbl">.NET · FSRS · CRM</span>
            <strong class="d-num">{metrics.flashReviewed7d} повторов</strong>
            <span class="d-wk__hint">
              пробелов {metrics.openTechGaps} · хрупких {metrics.leechCardsCount} · CRM {metrics.crmActive}
            </span>
          </div>

          <div class="d-wk__cell">
            <span class="d-wk__lbl">Ритм · Фокус · Документы</span>
            <strong class="d-num">
              {metrics.habitAvgPct7d}% · {metrics.focusMinutes7d} мин
            </strong>
            <span class="d-wk__hint">
              документы CoE {metrics.docsReady}/{metrics.docsTotal} · рисков {metrics.activeRisksCount}
            </span>
          </div>
        </div>

        <div class="d-wk__ai">
          <div class="d-wk__ai-bar">
            <span class="d-muted">Опциональный AI-трекер (отправляются только обезличенные цифры)</span>
            <button
              type="button"
              class="d-btn d-btn--sm"
              disabled={aiBusy}
              onClick={() => void askAiAudit()}
            >
              {aiBusy ? 'Анализирую…' : 'Сверить траекторию с AI'}
            </button>
          </div>
          {aiError ? <p class="d-wk__err">{aiError}</p> : null}
          {aiResult ? (
            <div class="d-wk__ai-box">
              <div class="d-wk__ai-top">
                <strong class={`is-${aiResult.riskLevel === 'high' ? 'neg' : aiResult.riskLevel === 'medium' ? 'acc' : 'pos'}`}>
                  Уровень риска: {aiResult.riskLevel === 'high' ? 'высокий' : aiResult.riskLevel === 'medium' ? 'средний' : 'низкий'}
                </strong>
                <button type="button" class="d-btn d-btn--sm" onClick={applyAiActions}>
                  Подставить 3 шага ↓
                </button>
              </div>
              <p class="d-wk__ai-text">{aiResult.diagnosis}</p>
              <p class="d-wk__ai-hint">{aiResult.protocolHint}</p>
            </div>
          ) : null}
        </div>

        <div class="d-wk__form">
          <label class="d-wk__field-lbl">3 главных приоритета на следующую неделю (уйдут в Задачи)</label>
          <input
            type="text"
            class="d-in"
            placeholder="1. Например: закрыть платёж Т-Банка и 2 кейса Live Code Review"
            value={priorities[0]}
            onInput={(e) => setPriorityAt(0, e.currentTarget.value)}
          />
          <input
            type="text"
            class="d-in"
            placeholder="2. Например: 7 часов японского (7/7 дней без пропуска)"
            value={priorities[1]}
            onInput={(e) => setPriorityAt(1, e.currentTarget.value)}
          />
          <input
            type="text"
            class="d-in"
            placeholder="3. Например: отправить 10 точечных откликов Middle .NET"
            value={priorities[2]}
            onInput={(e) => setPriorityAt(2, e.currentTarget.value)}
          />

          <label class="d-wk__field-lbl">Короткий вывод недели (сохранится в Архив → «Недельный аудит»)</label>
          <textarea
            class="d-ta"
            rows={2}
            placeholder="Что сработало лучше всего, а где просел темп?"
            value={reflection}
            onInput={(e) => setReflection(e.currentTarget.value)}
          />
        </div>

        <div class="d-modal__foot">
          <button type="button" class="d-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" class="d-btn d-btn--acc" onClick={saveAudit}>
            Сохранить аудит и создать задачи
          </button>
        </div>
      </div>
    </div>
  );
}

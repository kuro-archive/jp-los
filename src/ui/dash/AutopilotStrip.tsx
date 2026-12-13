import { useState } from 'preact/hooks';
import { dispatchSearchTarget, type SearchDeepTarget } from './globalSearch';
import type { NextBestAction, RiskAlert } from './riskRadar';

export interface AutopilotStripProps {
  readonly action: NextBestAction;
  readonly risks: readonly RiskAlert[];
  readonly onStartFocus: (action: NextBestAction) => void;
  readonly onJump: (target: SearchDeepTarget) => void;
  readonly onOpenWeekly: () => void;
  readonly onOpenMentor: () => void;
}

const SEVERITY_LABEL: Record<RiskAlert['severity'], string> = {
  critical: 'КРИТИЧНО',
  warn: 'РИСК',
  info: 'ФОКУС',
};

export function AutopilotStrip({
  action,
  risks,
  onStartFocus,
  onJump,
  onOpenWeekly,
  onOpenMentor,
}: AutopilotStripProps) {
  const [risksExpanded, setRisksExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 768 : true,
  );
  const [showAllRisks, setShowAllRisks] = useState(false);

  const visibleRisks = showAllRisks ? risks : risks.slice(0, 2);
  const hiddenCount = Math.max(0, risks.length - visibleRisks.length);
  const criticalCount = risks.filter((r) => r.severity === 'critical').length;

  const jump = (target: SearchDeepTarget): void => {
    dispatchSearchTarget(target);
    onJump(target);
  };

  return (
    <section class="d-auto" aria-label="Автопилот дня и радар рисков">
      <div class="d-auto__main">
        <div class="d-auto__copy">
          <div class="d-auto__eyebrow">
            <span class="d-auto__mark" lang="ja">
              導
            </span>
            <span>Автопилот · следующий шаг</span>
            <span class="d-auto__sep">·</span>
            <span class="d-num">{action.durationMin} мин</span>
          </div>
          <p class="d-auto__title">{action.title}</p>
          <p class="d-auto__reason">{action.reason}</p>
        </div>

        <div class="d-auto__actions">
          <button
            type="button"
            class="d-btn d-btn--acc d-btn--sm"
            onClick={() => onStartFocus(action)}
          >
            В фокус ({action.durationMin}м)
          </button>
          {action.target.section !== '' ? (
            <button
              type="button"
              class="d-btn d-btn--sm"
              onClick={() => jump(action.target)}
            >
              {action.ctaLabel} ↗
            </button>
          ) : null}
          <button
            type="button"
            class="d-btn d-btn--sm"
            onClick={onOpenMentor}
            title="Открыть персонального наставника JP28 с полным контекстом"
          >
            Наставник
          </button>
          <button
            type="button"
            class="d-btn d-btn--sm"
            onClick={onOpenWeekly}
            title="Открыть еженедельный аудит JP28"
          >
            Аудит 7д
          </button>
        </div>
      </div>

      {risks.length > 0 ? (
        <div class="d-auto__risks" aria-label="Радар рисков">
          <div class="d-auto__risks-bar">
            <button
              type="button"
              class="d-auto__risks-toggle"
              aria-expanded={risksExpanded}
              onClick={() => setRisksExpanded((v) => !v)}
            >
              <span>
                Радар рисков: <strong class="d-num">{risks.length}</strong>
                {criticalCount > 0 ? (
                  <span class="is-neg"> · критичных {criticalCount}</span>
                ) : null}
              </span>
              <span>{risksExpanded ? 'Свернуть ▴' : 'Показать ▾'}</span>
            </button>
          </div>

          {risksExpanded ? (
            <>
              {visibleRisks.map((risk) => (
                <div key={risk.id} class={`d-auto__risk is-${risk.severity}`}>
                  <span class={`d-auto__sev is-${risk.severity}`}>{SEVERITY_LABEL[risk.severity]}</span>
                  <span class="d-auto__area">{risk.area}</span>
                  <span class="d-auto__risk-text">
                    <strong>{risk.title}</strong>
                    <span class="d-auto__risk-detail"> — {risk.detail}</span>
                  </span>
                  <button
                    type="button"
                    class="d-auto__jump"
                    onClick={() => jump(risk.target)}
                  >
                    {risk.actionLabel} ↗
                  </button>
                </div>
              ))}

              {hiddenCount > 0 || showAllRisks ? (
                <div class="d-auto__more">
                  <button
                    type="button"
                    class="d-auto__jump"
                    onClick={() => setShowAllRisks((v) => !v)}
                  >
                    {showAllRisks ? 'Свернуть лишние' : `Показать ещё ${hiddenCount}`}
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

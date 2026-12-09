import { CardTitle } from './CardTitle';
import type { BalanceModel, CaptureKind } from './model';

const LIMIT_WARN_RATIO = 0.8;

export interface BalanceProps {
  readonly balance: BalanceModel;
  readonly onCapture: (kind: CaptureKind) => void;
}

export function Balance({ balance, onCapture }: BalanceProps) {
  const percent = Math.max(0, Math.min(100, balance.limitRatio * 100));
  const warn = balance.limitRatio >= LIMIT_WARN_RATIO;

  return (
    <section class="d-card d-balance d-tier-analytical" id="d-balance" aria-label="Баланс">
      <CardTitle mark="金" text="Баланс" />

      <div class="d-balance__label">Общий счёт</div>
      <div class="d-balance__main d-num">{balance.cardLabel}</div>

      <dl class="d-rows">
        <div class="d-row">
          <dt>Копилка</dt>
          <dd class="d-num is-pos">{balance.savingsLabel}</dd>
        </div>
        <div class="d-row">
          <dt>
            Остаток долга
            {balance.debtHint !== '' ? <span class="d-row__hint">{balance.debtHint}</span> : null}
          </dt>
          <dd class={balance.debtMinor > 0 ? 'd-num is-neg' : 'd-num is-pos'}>
            {balance.debtLabel}
          </dd>
        </div>
      </dl>

      <div class="d-limit">
        <div class="d-limit__head">
          <span>лимит месяца</span>
          <span class="d-num">
            {balance.limitSpentLabel} / {balance.limitTotalLabel}
          </span>
        </div>
        <div
          class="d-limit__bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          <span
            class={warn ? 'd-limit__fill is-warn' : 'd-limit__fill'}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      <div class="d-actions">
        <button type="button" class="d-btn d-btn--plus" onClick={() => onCapture('shift')}>
          + смена
        </button>
        <button type="button" class="d-btn" onClick={() => onCapture('expense')}>
          − расход
        </button>
        <button type="button" class="d-btn d-only-mobile" onClick={() => onCapture('todo')}>
          + дело
        </button>
      </div>
    </section>
  );
}
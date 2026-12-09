import { ProgressBar } from '../system';
import { CardTitle } from './CardTitle';
import type { BalanceModel, CaptureKind } from './model';

export interface BalanceProps {
  readonly balance: BalanceModel;
  readonly onCapture: (kind: CaptureKind) => void;
}

export function Balance({ balance, onCapture }: BalanceProps) {
  const rateRub =
    balance.jpyRateMicro > 0
      ? (balance.jpyRateMicro / 1_000_000).toFixed(2).replace('.', ',')
      : '—';

  return (
    <section class="d-card d-balance" id="d-balance" aria-label="Казна">
      <CardTitle mark="金" text="Казна" aside={`Курс ${rateRub} ₽/¥`} />

      <div class="d-balance__label">Операционный счёт (RUB)</div>
      <div class="d-balance__main d-num">{balance.cardLabel}</div>

      <dl class="d-rows">
        <div class="d-row">
          <dt>
            Копилка CoE
            {balance.savingsRubLabel !== '—' ? (
              <span class="d-row__hint d-num">≈ {balance.savingsRubLabel}</span>
            ) : null}
          </dt>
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
        <div class="d-row">
          <dt>Чистый капитал</dt>
          <dd class={balance.netMinor >= 0 ? 'd-num is-pos' : 'd-num is-neg'}>
            {balance.netLabel}
          </dd>
        </div>
      </dl>

      <div class="d-limit">
        <ProgressBar
          value={balance.spentMinor}
          max={Math.max(1, balance.limitMinor)}
          tone="auto"
          autoMode="budget"
          size="sm"
          label="Лимит месяца"
          valueLabel={`${balance.limitSpentLabel} / ${balance.limitTotalLabel}`}
        />
      </div>

      <div class="d-actions">
        <button type="button" class="d-btn d-btn--plus" onClick={() => onCapture('shift')}>
          + Смена
        </button>
        <button type="button" class="d-btn" onClick={() => onCapture('expense')}>
          − Расход
        </button>
        <button type="button" class="d-btn" onClick={() => onCapture('transfer')}>
          → В копилку ¥
        </button>
      </div>
    </section>
  );
}

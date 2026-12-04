import { codeReviewCases } from '../../data/dotnet';
import { CardTitle } from './CardTitle';
import { totalJpHours, type UiData } from './data';
import type { MoneyPort, SectionId } from './model';

const ratio = (a: number, b: number): number => b > 0 ? Math.max(0, Math.min(1, a / b)) : 0;
export function Pulse({ data, money, onNavigate }: { readonly data: UiData; readonly money: MoneyPort; readonly onNavigate: (id: SectionId) => void }) {
  const balance = money.view.balance;
  const scheduleTotal = data.debts.reduce((sum, item) => sum + Math.max(0, item.amtMinor), 0);
  const remaining = Math.max(0, balance.debtMinor);
  const debtProgress = scheduleTotal > 0 ? ratio(scheduleTotal - remaining, scheduleTotal) : null;
  const shift = money.view.lastShift.avgShiftMinor ?? Number(money.view.lastShift.amountText.replace(',', '.')) * 100;
  const shifts = shift > 0 ? Math.ceil(remaining / shift) : null;
  const cards = data.cards.filter((card) => card.deck === 'net');
  const known = cards.filter((card) => card.known).length;
  const reviewDone = codeReviewCases.filter((item) => data.codeReviewDone.includes(item.id)).length;
  const jpHours = totalJpHours(data);
  const jpSteps = data.jpStages.flatMap((stage) => stage.steps);
  const jpDone = jpSteps.filter((step) => step.done).length;
  const rows: readonly { id: SectionId; title: string; detail: string; progress: number | null }[] = [
    { id: 'finance', title: 'Долг Т-Банк → 0 ₽', detail: money.connected ? `${balance.debtLabel} · ${shifts === null ? 'смены —' : `≈ ${shifts} смен`} · ${debtProgress === null ? 'нет базы для %' : `${Math.round(debtProgress * 100)}% по графику`}` : 'Данные загружаются…', progress: money.connected ? debtProgress : null },
    { id: 'finance', title: 'Копилка CoE → ¥2 000 000', detail: money.connected ? `¥${balance.savingsJpy.toLocaleString('ru-RU')} · ${Math.round(ratio(balance.savingsJpy, 2_000_000) * 100)}%` : 'Данные загружаются…', progress: money.connected ? ratio(balance.savingsJpy, 2_000_000) : null },
    { id: 'dotnet', title: 'Middle .NET', detail: `${known}/${cards.length} карт · ${reviewDone}/${codeReviewCases.length} CR`, progress: (ratio(known, cards.length) + ratio(reviewDone, codeReviewCases.length)) / 2 },
    { id: 'japanese', title: '日本語 · N3', detail: `${jpHours} / 950 ч · шаги ${jpDone}/${jpSteps.length}`, progress: ratio(jpHours, 950) },
  ];
  return <section class="d-card pulse" aria-label="Пульс JP28"><CardTitle mark="脈" text="Пульс JP28" />
    {rows.map((row) => <button type="button" class="pulse__row" key={row.title} onClick={() => onNavigate(row.id)}>
      <span class="pulse__top"><strong>{row.title}</strong><span aria-hidden="true">↗</span></span><span class="pulse__detail">{row.detail}</span>
      <span class="pulse__track" aria-hidden="true"><span style={{ transform: `scaleX(${row.progress ?? 0})` }} /></span>
    </button>)}
  </section>;
}

export type Ymd = string;

export type SectionId = 'finance' | 'dotnet' | 'japanese' | 'projects' | 'study' | 'archive';
export type FolderCoverId = 'home' | SectionId | 'settings';
export type PosterSlot = `folder_${FolderCoverId}`;
export type SectionCoverSlot = 'banner' | SectionId | 'settings';
export type CoverSlot = SectionCoverSlot | PosterSlot;

export interface BalanceModel {
  /** Уже отформатированные строки: форматирование остаётся за money.ts домена. */
  readonly cardLabel: string;
  readonly cardMinor: number;
  readonly savingsLabel: string;
  readonly savingsRubLabel: string;
  readonly savingsJpy: number;
  readonly savingsRubMinor: number;
  readonly jpyRateMicro: number;
  readonly debtLabel: string;
  readonly debtMinor: number;
  readonly debtHint: string;
  readonly netLabel: string;
  readonly netMinor: number;
  readonly limitSpentLabel: string;
  readonly limitTotalLabel: string;
  readonly limitMinor: number;
  readonly spentMinor: number;
  /** Доля потраченного лимита: 0..1, может быть больше 1. */
  readonly limitRatio: number;
}

export type CalendarEventKind = 'shift' | 'income' | 'transfer' | 'expense' | 'deadline' | 'task';

export interface CalendarEvent {
  readonly id: string;
  readonly day: Ymd;
  readonly kind: CalendarEventKind;
  readonly label: string;
}

export interface LastShift {
  readonly amountText: string;
  readonly hoursText: string;
  /** Средняя сумма смены в минорных единицах (копейках). */
  readonly avgShiftMinor?: number;
  /** Реальная средняя часовая ставка в минорных единицах (копейках/час). */
  readonly avgHourlyMinor?: number;
  /** Число записанных смен в базе. */
  readonly recordedCount?: number;
}

export interface RecentRow {
  readonly id: string;
  readonly day: Ymd;
  readonly label: string;
  readonly amountLabel: string;
}

export interface DeadlineRow {
  readonly id: string;
  readonly day: Ymd;
  readonly label: string;
}

export interface MoneyView {
  readonly balance: BalanceModel;
  readonly lastShift: LastShift;
  readonly events: readonly CalendarEvent[];
  readonly recent: readonly RecentRow[];
  readonly deadlines: readonly DeadlineRow[];
}

export type CaptureCategory = 'groceries' | 'food-out' | 'transport' | 'health' | 'other';

export interface ShiftDraft {
  readonly kind: 'shift';
  readonly day: Ymd;
  readonly amountText: string;
  readonly hoursText: string;
  readonly note?: string;
}

export interface IncomeDraft {
  readonly kind: 'income';
  readonly day: Ymd;
  readonly amountText: string;
  readonly note: string;
}

export interface ExpenseDraft {
  readonly kind: 'expense';
  readonly day: Ymd;
  readonly amountText: string;
  readonly category: CaptureCategory;
  readonly note: string;
}

export interface RepaymentDraft {
  readonly kind: 'repayment';
  readonly day: Ymd;
  readonly amountText: string;
  readonly note?: string;
}

export interface SavingsTransferDraft {
  readonly kind: 'transfer';
  readonly day: Ymd;
  readonly amountText: string;
  readonly toJpyText?: string;
  readonly note?: string;
}

export interface TodoDraft {
  readonly kind: 'todo';
  readonly text: string;
  readonly due: Ymd | null;
}

export interface WishDraft {
  readonly kind: 'wish';
  readonly text: string;
  readonly priceText: string;
}

export type MoneyDraft =
  | ShiftDraft
  | IncomeDraft
  | ExpenseDraft
  | RepaymentDraft
  | SavingsTransferDraft;

export type CaptureDraft = MoneyDraft | TodoDraft | WishDraft;
export type CaptureKind = CaptureDraft['kind'];

export type CaptureResult =
  | { readonly ok: true; readonly message: string; readonly movementId?: string }
  | { readonly ok: false; readonly message: string };

export interface MoneyPort {
  readonly connected: boolean;
  readonly view: MoneyView;
  readonly capture: (draft: MoneyDraft) => Promise<CaptureResult>;
  readonly deleteMovement?: (id: string) => Promise<void>;
}

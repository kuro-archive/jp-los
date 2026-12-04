/* Автоизвлечено из _legacy/index.html (JP28). Реальные платежи Т-Банка и замки безопасности. */

import type { DayKey } from '../domain/types';

export interface DebtScheduleItem {
  readonly id: string;
  readonly title: string;
  readonly deadlineLabel: string;
  readonly due: DayKey;
  /** Сумма в копейках (RUB minor). */
  readonly amtMinor: number;
  readonly paid: boolean;
}

export interface BnplLockItem {
  readonly id: string;
  readonly title: string;
  readonly desc: string;
}

export const defaultDebts: readonly DebtScheduleItem[] = [
  {
    "id": "d1",
    "title": "Nintendo Switch — платёж №1",
    "deadlineLabel": "до 13.12.2026",
    "due": "2026-12-13",
    "amtMinor": 430000,
    "paid": false
  },
  {
    "id": "d2",
    "title": "New 3DS LL — платёж №1",
    "deadlineLabel": "до 06.01.2027",
    "due": "2027-01-06",
    "amtMinor": 414000,
    "paid": false
  },
  {
    "id": "d3",
    "title": "Кредитка Т-Банк — грейс обязательный",
    "deadlineLabel": "до 09.01.2027",
    "due": "2027-01-09",
    "amtMinor": 1974400,
    "paid": false
  },
  {
    "id": "d4",
    "title": "Nintendo Switch — финал",
    "deadlineLabel": "до 13.01.2027",
    "due": "2027-01-13",
    "amtMinor": 420200,
    "paid": false
  },
  {
    "id": "d5",
    "title": "Кредитка Т-Банк — полное закрытие",
    "deadlineLabel": "до 15.01.2027",
    "due": "2027-01-15",
    "amtMinor": 2157400,
    "paid": false
  },
  {
    "id": "d6",
    "title": "New 3DS LL — №2 (досрочно в янв.)",
    "deadlineLabel": "до 06.02.2027",
    "due": "2027-02-06",
    "amtMinor": 414000,
    "paid": false
  },
  {
    "id": "d7",
    "title": "New 3DS LL — №3 (досрочно в янв.)",
    "deadlineLabel": "до 06.03.2027",
    "due": "2027-03-06",
    "amtMinor": 414000,
    "paid": false
  },
  {
    "id": "d8",
    "title": "New 3DS LL — №4 (досрочно в янв.)",
    "deadlineLabel": "до 06.04.2027",
    "due": "2027-04-06",
    "amtMinor": 414000,
    "paid": false
  },
  {
    "id": "d9",
    "title": "New 3DS LL — №5 (досрочно в янв.)",
    "deadlineLabel": "до 06.05.2027",
    "due": "2027-05-06",
    "amtMinor": 414000,
    "paid": false
  },
  {
    "id": "d10",
    "title": "New 3DS LL — №6 финал (досрочно в янв.)",
    "deadlineLabel": "до 06.06.2027",
    "due": "2027-06-06",
    "amtMinor": 404400,
    "paid": false
  }
];

export const bnplItems: readonly BnplLockItem[] = [
  {
    "id": "b1",
    "title": "Полный самозапрет на Госуслугах",
    "desc": "Поиск «Установление запрета на получение кредита» → Полный → простая ЭП (перекрывает новые кредиты и кредитки по всей РФ)"
  },
  {
    "id": "b2",
    "title": "Отключить «Долями» и «Долями Плюс» (Т-Банк)",
    "desc": "Снять BNPL-лазейку Т-Банка до 50 000 ₽ вне БКИ (283-ФЗ) в приложении или через чат поддержки"
  },
  {
    "id": "b3",
    "title": "Чат Т-Банка: отключить предодобренные рассрочки",
    "desc": "Попросить поддержку убрать автопредложения рассрочек и «оплату частями в 1 клик» в приложении"
  },
  {
    "id": "b4",
    "title": "Закрыть кредитку Т-Банка (или лимит в минимум)",
    "desc": "Сразу после закрытия долга (до 09.02.2027) закрыть кредитный счёт, чтобы не откатиться назад"
  },
  {
    "id": "b5",
    "title": "Отдельный накопительный счёт + отвязать карты",
    "desc": "Переводить кэш со смен на отдельный счёт и отвязать карты Т-Банка от маркетплейсов"
  }
];

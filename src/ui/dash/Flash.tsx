import { useEffect, useState } from 'preact/hooks';
import { CardTitle } from './CardTitle';
import { pickCard, type Card, type DeckId } from './data';
import { IconSpeaker } from './icons';
import type { Ymd } from './model';
import { speakJapanese } from './ops';

interface DeckDef {
  readonly id: DeckId;
  readonly label: string;
}

const DECKS: readonly DeckDef[] = [
  { id: 'jp', label: '日本語' },
  { id: 'net', label: '.NET' },
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export interface FlashProps {
  readonly today?: Ymd;
  readonly doneToday?: number;
  readonly dailyGoal?: number;
  readonly cards: readonly Card[];
  readonly onAnswer: (id: string, known: boolean) => void;
  readonly onOpenDeck: (deck: DeckId) => void;
}

export function Flash({
  today,
  doneToday = 0,
  dailyGoal = 10,
  cards,
  onAnswer,
  onOpenDeck,
}: FlashProps) {
  const [deck, setDeck] = useState<DeckId>('jp');
  const [flipped, setFlipped] = useState(false);

  const deckCards = cards.filter((c) => c.deck === deck);
  const card = pickCard(deckCards, today);
  const known = deckCards.filter((c) => c.known).length;

  // Карточка сменилась не из-за ответа (синк/удаление) — открываем её лицом, а не ответом.
  useEffect(() => { setFlipped(false); }, [card?.id]);

  const answer = (isKnown: boolean): void => {
    if (card === null) return;
    onAnswer(card.id, isKnown);
    setFlipped(false);
  };

  // Горячие клавиши на десктопе: Space — перевернуть, 1 — повтор, 2 — знаю
  useEffect(() => {
    if (card === null) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      // Пробел на любом сфокусированном контроле (кнопка, ссылка, summary…) работает штатно:
      // переворачиваем карточку, только если фокус на странице в целом.
      if (e.code === 'Space') {
        const target = e.target;
        const onPage = target === null || target === document.body || target === document.documentElement;
        if (!onPage) return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (flipped && e.key === '1') {
        e.preventDefault();
        answer(false);
      } else if (flipped && e.key === '2') {
        e.preventDefault();
        answer(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, flipped]);

  return (
    <section class="d-card d-flash d-tier-list" aria-label="30 секунд">
      <CardTitle
        mark="学"
        text="30 секунд"
        aside={`${doneToday}/${dailyGoal} сегодня`}
      />

      <div class="d-flash__bar">
        <div class="d-seg d-seg--sm" role="group" aria-label="Колода">
          {DECKS.map((d) => (
            <button
              type="button"
              key={d.id}
              class={deck === d.id ? 'is-on' : ''}
              aria-pressed={deck === d.id}
              onClick={() => {
                setDeck(d.id);
                setFlipped(false);
              }}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div class="d-row-gap-6">
          {deck === 'jp' && card !== null ? (
            <button
              type="button"
              class="d-icon-btn"
              aria-label="Озвучить по-японски"
              title="Озвучить (ja-JP)"
              onClick={() => speakJapanese(card.front)}
            >
              <IconSpeaker size={15} />
            </button>
          ) : null}
          <button
            type="button"
            class="d-flash__link d-num"
            onClick={() => onOpenDeck(deck)}
            title="Открыть полную колоду"
          >
            {known}/{deckCards.length} ›
          </button>
        </div>
      </div>

      {card === null ? (
        <button type="button" class="d-flash__face" onClick={() => onOpenDeck(deck)}>
          Колода пуста. Добавить карточки →
        </button>
      ) : (
        <>
          <div class="d-flip-scene d-flash__scene">
            <button
              type="button"
              class={flipped ? 'd-flip-card is-flipped' : 'd-flip-card'}
              aria-live="polite"
              onClick={() => setFlipped((v) => !v)}
            >
              <span
                class={
                  deck === 'jp' && card.front.length <= 3
                    ? 'd-flip-face d-flip-face--front d-flash__face--glyph'
                    : 'd-flip-face d-flip-face--front'
                }
              >
                {card.front}
              </span>
              <span class="d-flip-face d-flip-face--back">{card.back}</span>
            </button>
          </div>
          {flipped ? (
            <div class="d-flash__answers">
              <button type="button" class="d-btn" onClick={() => answer(false)} title="Клавиша 1">
                Повтор <kbd class="d-kbd-inline">1</kbd>
              </button>
              <button
                type="button"
                class="d-btn d-btn--plus"
                onClick={() => answer(true)}
                title="Клавиша 2"
              >
                Знаю <kbd class="d-kbd-inline">2</kbd>
              </button>
            </div>
          ) : (
            <p class="d-flash__tip">Нажмите или Space · ответ</p>
          )}
        </>
      )}
    </section>
  );
}

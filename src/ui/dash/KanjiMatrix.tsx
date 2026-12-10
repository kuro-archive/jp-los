import { useMemo, useState } from 'preact/hooks';
import {
  KANJI_SEED,
  type KanjiEntry,
  type KanjiLevel,
  type KanjiMark,
} from '../../data/kanji';
import { CardTitle } from './CardTitle';
import { IconSpeaker } from './icons';
import { speakJapanese } from './ops';

export interface KanjiMatrixProps {
  readonly statusMap: Readonly<Record<string, KanjiMark>>;
  readonly onSetStatus: (char: string, next: KanjiMark | null) => void;
  readonly onAddToDeck: (entry: KanjiEntry) => void;
  readonly onNotify: (msg: string) => void;
}

type LevelFilter = 'ALL' | KanjiLevel;
type StatusFilter = 'all' | 'new' | 'learning' | 'known';

export function KanjiMatrix({
  statusMap,
  onSetStatus,
  onAddToDeck,
  onNotify,
}: KanjiMatrixProps) {
  const [level, setLevel] = useState<LevelFilter>('N5');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedChar, setSelectedChar] = useState<string>(KANJI_SEED[0]?.char ?? '日');

  const counts = useMemo(() => {
    let known = 0;
    let learning = 0;
    for (const k of KANJI_SEED) {
      const st = statusMap[k.char];
      if (st === 'known') known++;
      else if (st === 'learning') learning++;
    }
    return { known, learning, total: KANJI_SEED.length };
  }, [statusMap]);

  const visible = useMemo(
    () =>
      KANJI_SEED.filter((k) => {
        if (level !== 'ALL' && k.level !== level) return false;
        const st = statusMap[k.char];
        if (statusFilter === 'known') return st === 'known';
        if (statusFilter === 'learning') return st === 'learning';
        if (statusFilter === 'new') return st === undefined;
        return true;
      }),
    [level, statusFilter, statusMap],
  );

  const selected =
    visible.find((k) => k.char === selectedChar) ??
    KANJI_SEED.find((k) => k.char === selectedChar) ??
    visible[0] ??
    null;
  const selectedStatus = selected ? (statusMap[selected.char] ?? null) : null;

  return (
    <section class="d-card" aria-label="Матрица кандзи N5–N3">
      <CardTitle
        mark="漢"
        text="Матрица кандзи · N5 → N4 → N3"
        aside={`знаю ${counts.known} · учу ${counts.learning} / ${counts.total}`}
      />

      <div class="d-kanji-toolbar">
        <div class="d-subtabs" role="tablist" aria-label="Уровень JLPT">
          {(['ALL', 'N5', 'N4', 'N3'] as const).map((lv) => {
            const totalInLv =
              lv === 'ALL'
                ? KANJI_SEED.length
                : KANJI_SEED.filter((k) => k.level === lv).length;
            const knownInLv =
              lv === 'ALL'
                ? counts.known
                : KANJI_SEED.filter((k) => k.level === lv && statusMap[k.char] === 'known').length;
            return (
              <button
                type="button"
                key={lv}
                class={level === lv ? 'd-subtab is-on' : 'd-subtab'}
                onClick={() => setLevel(lv)}
              >
                {lv === 'ALL' ? 'Все' : lv}{' '}
                <span class="d-num d-muted-sm">
                  {knownInLv}/{totalInLv}
                </span>
              </button>
            );
          })}
        </div>

        <div class="d-kanji-filters" role="group" aria-label="Фильтр по статусу">
          {([
            ['all', 'Все'],
            ['new', 'Новые'],
            ['learning', 'Учу'],
            ['known', 'Знаю'],
          ] as const).map(([id, label]) => (
            <button
              type="button"
              key={id}
              class={statusFilter === id ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
              onClick={() => setStatusFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {selected ? (
        <div class="d-kanji-detail">
          <div class="d-kanji-detail__glyph" aria-hidden="true">
            {selected.char}
          </div>
          <div class="d-kanji-detail__info">
            <div class="d-kanji-detail__head">
              <span class="d-tag">{selected.level}</span>
              <strong>{selected.meaning}</strong>
              <button
                type="button"
                class="d-icon-btn"
                aria-label={`Озвучить ${selected.char}`}
                onClick={() => {
                  const word = selected.example.split(' ')[0] ?? selected.char;
                  if (!speakJapanese(word)) {
                    onNotify('Синтез речи ja-JP недоступен в этом браузере');
                  }
                }}
              >
                <IconSpeaker size={14} />
              </button>
            </div>
            <div class="d-kanji-detail__readings">
              <span>Он: <b>{selected.on}</b></span>
              <span>Кун: <b>{selected.kun}</b></span>
            </div>
            <div class="d-kanji-detail__ex">{selected.example}</div>
          </div>
          <div class="d-kanji-detail__actions">
            <button
              type="button"
              class={selectedStatus === null ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'}
              onClick={() => onSetStatus(selected.char, null)}
            >
              Новый
            </button>
            <button
              type="button"
              class={selectedStatus === 'learning' ? 'd-btn d-btn--sm d-btn--accent' : 'd-btn d-btn--sm'}
              onClick={() => onSetStatus(selected.char, 'learning')}
            >
              Учу
            </button>
            <button
              type="button"
              class={selectedStatus === 'known' ? 'd-btn d-btn--sm d-btn--plus' : 'd-btn d-btn--sm'}
              onClick={() => onSetStatus(selected.char, 'known')}
            >
              Знаю ✓
            </button>
            <button
              type="button"
              class="d-link-btn"
              onClick={() => onAddToDeck(selected)}
              title="Добавить в мини-колоду 日本語"
            >
              + В колоду
            </button>
          </div>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <p class="d-empty d-mt-10">По этому фильтру кандзи нет.</p>
      ) : (
        <div class="d-kanji-grid" role="grid" aria-label="Сетка кандзи">
          {visible.map((k) => {
            const st = statusMap[k.char];
            const isSel = selected?.char === k.char;
            const cls = [
              'd-kanji-cell',
              st === 'known' ? 'is-known' : st === 'learning' ? 'is-learning' : '',
              isSel ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                type="button"
                key={k.char}
                class={cls}
                title={`${k.char} (${k.level}) — ${k.meaning}`}
                aria-pressed={isSel}
                onClick={() => setSelectedChar(k.char)}
              >
                <span>{k.char}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

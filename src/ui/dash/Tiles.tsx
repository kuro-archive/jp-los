import type { CoversApi } from './covers';
import type { SectionId } from './model';
import { hideBrokenImage } from './photos';
import { SECTIONS } from './sections';

export interface TilesProps {
  readonly counters: Readonly<Record<SectionId, string>>;
  readonly covers: CoversApi;
  readonly onOpen: (id: SectionId) => void;
}

export function Tiles({ counters, covers, onOpen }: TilesProps) {
  return (
    <section class="d-tiles" aria-label="Разделы">
      {SECTIONS.map((tile) => (
        <button type="button" key={tile.id} class="d-tile" onClick={() => onOpen(tile.id)}>
          <span class="d-tile__ph">
            <img
              class="d-tile__img"
              src={covers.urlFor(tile.id)}
              alt=""
              loading="lazy"
              onError={hideBrokenImage}
            />
          </span>
          <span class="d-tile__cap">
            <span class="d-tile__name">
              <span class="d-mark" lang="ja">
                {tile.mark}
              </span>
              <span class="d-sep">·</span>
              <span>{tile.title}</span>
            </span>
            <span class="d-tile__count">{counters[tile.id]}</span>
          </span>
        </button>
      ))}
    </section>
  );
}
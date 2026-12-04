export interface CardTitleProps {
  readonly mark: string;
  readonly text: string;
  readonly extra?: string;
  readonly aside?: string;
}

export function CardTitle({ mark, text, extra, aside }: CardTitleProps) {
  return (
    <h2 class={extra !== undefined ? `d-card__title ${extra}` : 'd-card__title'}>
      <span class="d-mark" lang="ja">
        {mark}
      </span>
      <span class="d-sep">·</span>
      <span class="d-card__text">{text}</span>
      {aside !== undefined ? <span class="d-card__aside">{aside}</span> : null}
    </h2>
  );
}
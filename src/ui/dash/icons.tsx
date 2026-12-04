import type { VNode } from 'preact';

export interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

/** Минималистичная монохромная снежинка (currentColor) в стиле ночного Токио */
export function IconSnowflake({ size = 15, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.35"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M8 1.5v13M2.37 4.75l11.26 6.5M13.63 4.75l-11.26 6.5" />
      <path d="M6.4 2.9 8 4.3l1.6-1.4M6.4 13.1 8 11.7l1.6 1.4" />
      <path d="M3.1 6.75 4.9 6.2l-.45-1.85M12.9 9.25 11.1 9.8l.45 1.85" />
      <path d="M11.55 4.35 11.1 6.2l1.8.55M4.45 11.65 4.9 9.8l-1.8-.55" />
    </svg>
  );
}

/** Тонкий динамик озвучивания (ja-JP) вместо цветного системного эмодзи */
export function IconSpeaker({ size = 15, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 6.2h2.3L8.2 3.4v9.2L4.8 9.8H2.5a.7.7 0 0 1-.7-.7V6.9c0-.39.31-.7.7-.7Z" />
      <path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8" />
      <path d="M12.6 3.8a6 6 0 0 1 0 8.4" />
    </svg>
  );
}

/** Тонкий японский замок для закрытых рубежей маршрута */
export function IconLock({ size = 13, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.8" />
      <path d="M5.3 7.2V5.1a2.7 2.7 0 0 1 5.4 0v2.1" />
      <circle cx="8" cy="10.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Лаконичный карандаш редактирования / сверки */
export function IconEdit({ size = 14, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M11.3 2.4a1.4 1.4 0 0 1 2 2L5.6 12.1l-2.8.7.7-2.8 7.8-7.6Z" />
    </svg>
  );
}

/** Строгий импульс / блиц для режима экзамена */
export function IconBolt({ size = 13, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.45"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M8.8 1.8 3.6 8.7h4.1l-.5 5.5 5.2-6.9H8.3l.5-5.5Z" />
    </svg>
  );
}

/** Тонкий секундомер для блиц-режима */
export function IconTimer({ size = 13, className }: IconProps): VNode {
  return (
    <svg
      class={className ? `d-ico ${className}` : 'd-ico'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.35"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="9" r="5.2" />
      <path d="M6.4 1.8h3.2M8 6.3V9l1.8 1.2" />
    </svg>
  );
}

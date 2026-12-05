import block1 from './block1';
import block2 from './block2';
import block3 from './block3';
import block4 from './block4';
import block5 from './block5';
import block6 from './block6';
import type { DotnetBlockGuide } from './types';

export const dotnetBlockGuides: Readonly<Record<string, DotnetBlockGuide>> = Object.fromEntries(
  [block1, block2, block3, block4, block5, block6].map((block) => [block.blockId, block]),
);

export type { DotnetBlockGuide, GuideLab, GuideSection, GuideTrap } from './types';

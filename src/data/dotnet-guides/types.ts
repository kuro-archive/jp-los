export interface GuideSection {
  id: string;
  title: string;
  summary: string;
  body: string[];
  code?: { lang: 'csharp' | 'sql' | 'dockerfile' | 'bash' | 'json'; caption?: string; snippet: string };
  keyTakeaways?: string[];
}

export interface GuideTrap {
  question: string;
  badAnswer: string;
  strongAnswer: string;
}

export interface GuideLab {
  id: string;
  title: string;
  goal: string;
  steps: string[];
  verify: string;
}

export interface DotnetBlockGuide {
  blockId: string;
  title: string;
  ready: boolean;
  sections: GuideSection[];
  traps: GuideTrap[];
  labs: GuideLab[];
}

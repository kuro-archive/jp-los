import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CAREER_CHECKLIST_ITEMS,
  CAREER_SCRIPTS,
  CAREER_TEMPLATES,
  DOTNET_BLOCK_MODULES,
  PORTFOLIO_PROJECTS,
} from '../../src/data/dotnet-academy';
import {
  COLLEGE_S21_GUIDES,
  ITPEC_DOMAINS,
  ITPEC_EXAM_QUESTIONS,
  SPO_CRUD_PROJECTS,
} from '../../src/data/itpec-course';
import { JLPT_MOCK_EXAMS } from '../../src/data/jlpt-exams';
import { JP_LESSONS, JP_TIERS } from '../../src/data/jp-curriculum';
import { validateAiApiBase } from '../../src/ui/dash/aiClient';
import {
  analyzeWeeklyOffline,
  evaluateDotnetOffline,
  replyJapaneseOffline,
} from '../../src/ui/dash/offlineCoach';

describe('Offline AI Coach & Remote AI Proxy URL Validation', () => {
  it('validates remote AI proxy URLs safely (HTTPS or localhost only, no creds)', () => {
    expect(validateAiApiBase('')).toEqual({ ok: true, normalized: '' });
    expect(validateAiApiBase('https://coach.example.com/')).toEqual({
      ok: true,
      normalized: 'https://coach.example.com',
    });
    expect(validateAiApiBase('http://localhost:3000/')).toEqual({
      ok: true,
      normalized: 'http://localhost:3000',
    });
    expect(validateAiApiBase('http://example.com').ok).toBe(false);
    expect(validateAiApiBase('javascript:alert(1)').ok).toBe(false);
    expect(validateAiApiBase('https://user:pass@example.com').ok).toBe(false);
  });

  it('produces actionable deterministic weekly trajectory review offline', () => {
    const res = analyzeWeeklyOffline({
      daysToFlight: 640,
      coePct: 18,
      debtPaidPct: 55,
      jpWeekHours: 4.5,
      jpTargetWeekHours: 10.0,
      jpTotalHours: 120,
      dotnetReviewed7d: 10,
      openTechGaps: 3,
      crmActive: 2,
      crmStale: 1,
      habitAvgPct7d: 62,
      focusMinutes7d: 180,
      docsReadyPct: 22,
      activeRisksCount: 2,
    });
    expect(['low', 'medium', 'high']).toContain(res.riskLevel);
    expect(res.diagnosis.length).toBeGreaterThan(20);
    expect(res.nextWeekActions).toHaveLength(3);
    expect(res.protocolHint.length).toBeGreaterThan(10);
  });

  it('evaluates .NET interview answers offline by keyword rubric', () => {
    const res = evaluateDotnetOffline({
      mode: 'card',
      prompt: 'Как избежать дедлока и ThreadPool Starvation в ASP.NET Core?',
      userAnswer:
        'Нельзя вызывать .Result и .Wait(), нужно использовать async/await на всём стеке и прокидывать CancellationToken.',
      reference: 'Avoid .Result, .Wait(), use async await and CancellationToken to prevent ThreadPool starvation.',
    });
    expect(res.score).toBeGreaterThanOrEqual(5);
    expect(res.verdict.length).toBeGreaterThan(10);
    expect(res.followUpQuestion.length).toBeGreaterThan(5);
  });

  it('replies to Japanese roleplay offline with politeness and reading', () => {
    const res = replyJapaneseOffline({
      mode: 'roleplay',
      level: 'N4',
      scenario: 'interview',
      userMessage: 'こんにちは、C#のエンジニアです。よろしくおねがいします。',
    });
    expect(res.replyJa.length).toBeGreaterThan(5);
    expect(res.translationRu.length).toBeGreaterThan(5);
    expect(res.vocabToSave.length).toBeGreaterThan(0);
  });
});

describe('Full Offline Academy Curriculum (JP + .NET + Career + ITPEC)', () => {
  it('provides 24 complete Japanese lessons across 4 tiers with valid quizzes and vocab', () => {
    expect(JP_TIERS).toHaveLength(4);
    expect(JP_LESSONS).toHaveLength(24);
    const ids = new Set(JP_LESSONS.map((l) => l.id));
    expect(ids.size).toBe(24);
    for (const lesson of JP_LESSONS) {
      expect(lesson.grammar.length).toBeGreaterThanOrEqual(2);
      expect(lesson.examples.length).toBeGreaterThanOrEqual(3);
      expect(lesson.quiz.length).toBeGreaterThanOrEqual(3);
      expect(lesson.vocab.length).toBeGreaterThanOrEqual(3);
      for (const q of lesson.quiz) {
        expect(q.options).toHaveLength(4);
        expect(q.answerIndex).toBeGreaterThanOrEqual(0);
        expect(q.answerIndex).toBeLessThanOrEqual(3);
      }
    }
  });

  it('provides N5, N4, and N3 JLPT mock exams with vocab, grammar, and reading sections', () => {
    expect(JLPT_MOCK_EXAMS.map((e) => e.level)).toEqual(['n5', 'n4', 'n3']);
    for (const exam of JLPT_MOCK_EXAMS) {
      expect(exam.questions).toHaveLength(12);
      const sections = new Set(exam.questions.map((q) => q.section));
      expect(sections.has('vocab')).toBe(true);
      expect(sections.has('grammar')).toBe(true);
      expect(sections.has('reading')).toBe(true);
    }
  });

  it('provides all 9 .NET blocks (including 7-9 System Design/Distributed/Highload) and RF->JP Career Playbook', () => {
    expect(DOTNET_BLOCK_MODULES.map((m) => m.blockId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const mod of DOTNET_BLOCK_MODULES) {
      expect(mod.guides.length).toBeGreaterThanOrEqual(2);
      expect(mod.labChecklist.length).toBeGreaterThanOrEqual(3);
      expect(mod.quiz.length).toBe(3);
    }
    expect(CAREER_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(CAREER_SCRIPTS.length).toBeGreaterThanOrEqual(4);
    expect(PORTFOLIO_PROJECTS).toHaveLength(3);
    expect(CAREER_CHECKLIST_ITEMS.length).toBeGreaterThanOrEqual(10);
  });

  it('provides 7 ITPEC FE domains, 21 exam questions, 5 CRUD manuals, and S21/diploma guides', () => {
    expect(ITPEC_DOMAINS).toHaveLength(7);
    expect(ITPEC_EXAM_QUESTIONS).toHaveLength(21);
    expect(SPO_CRUD_PROJECTS).toHaveLength(5);
    expect(COLLEGE_S21_GUIDES.length).toBeGreaterThanOrEqual(6);
  });
});

describe('Mobile UX & Modal Portal Structural Invariants', () => {
  it('ensures .d-view-enter uses animation backwards (no trapped fixed modals) and Air is order 1 on mobile', () => {
    const shellCss = readFileSync(resolve(process.cwd(), 'src/ui/dash/shell.css'), 'utf8');
    const homeCss = readFileSync(resolve(process.cwd(), 'src/ui/dash/dashboard-home.css'), 'utf8');
    const weeklyTsx = readFileSync(resolve(process.cwd(), 'src/ui/dash/WeeklyReview.tsx'), 'utf8');
    const eveningTsx = readFileSync(resolve(process.cwd(), 'src/ui/dash/EveningReview.tsx'), 'utf8');

    expect(shellCss).toContain('animation: viewIn 400ms cubic-bezier(0.22, 1, 0.36, 1) backwards;');
    expect(homeCss).toContain('.d-main .air { order: 1; width: 100%; }');
    expect(homeCss).toContain('.d-main .desk-orbit {');
    expect(homeCss).toContain('order: 2;');
    expect(homeCss).toContain('.d-home-tabs');
    expect(homeCss).toContain('z-index: 120;');
    expect(weeklyTsx).toContain('ModalPortal');
    expect(eveningTsx).toContain('ModalPortal');
  });
});

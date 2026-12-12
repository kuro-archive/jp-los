// ══════════════════════════════════════════════════════════════════════════════
// ВСТРОЕННЫЙ ОФЛАЙН-ТРЕНЕР (ZERO-NETWORK FALLBACK ДЛЯ GITHUB PAGES И МЕТРО)
// Работает 100% локально без сервера и API-ключей:
// 1. Детерминированный разбор Недельного аудита JP28 + генерация 3 приоритетов.
// 2. Рубрикатор самопроверки .NET ответов и Code Review по ключевым концептам.
// 3. Офлайн-тренажёр ролевых диалогов японского (N5–N3) с проверкой вежливости.
// ══════════════════════════════════════════════════════════════════════════════

import type {
  DotnetCoachRequest,
  DotnetCoachResponse,
  JapaneseCoachRequest,
  JapaneseCoachResponse,
  WeeklyCoachRequest,
  WeeklyCoachResponse,
} from './aiClient';

/* ── 1. Офлайн-анализ Недельного аудита JP28 ────────────────────────────────── */

export function analyzeWeeklyOffline(req: WeeklyCoachRequest): WeeklyCoachResponse {
  const jpRatio = req.jpTargetWeekHours > 0 ? req.jpWeekHours / req.jpTargetWeekHours : 1;
  const issues: string[] = [];
  const actions: string[] = [];

  if (req.debtPaidPct < 100 && req.activeRisksCount > 0) {
    issues.push(`долг закрыт на ${req.debtPaidPct}% при ${req.activeRisksCount} активных рисках`);
    actions.push('Сверить кассовый радар 30д и закрыть ближайший обязательный платёж без просрочки');
  }

  if (jpRatio < 0.7) {
    const gapH = Math.max(0.5, Number((req.jpTargetWeekHours - req.jpWeekHours).toFixed(1)));
    issues.push(`японский отстаёт на ~${gapH} ч (${req.jpWeekHours} из ${req.jpTargetWeekHours} ч/нед)`);
    actions.push(`Вернуть ежедневный минимум японского: 1 урок курса N5–N3 + 15 мин FSRS (цель ${req.jpTargetWeekHours} ч/нед)`);
  }

  if (req.crmStale > 0) {
    issues.push(`в CRM зависли ${req.crmStale} отклик(а) без фоллоу-апа`);
    actions.push(`Написать короткий фоллоу-ап по ${req.crmStale} зависшим вакансиям и добавить 5 новых откликов`);
  }

  if (req.openTechGaps > 0 && req.dotnetReviewed7d < 15) {
    issues.push(`накопилось ${req.openTechGaps} техпробелов при ${req.dotnetReviewed7d} повторениях FSRS за неделю`);
    actions.push('Закрыть 1 техпробел через квиз блока .NET + 2 сессии FSRS (по 10 карт)');
  }

  if (req.docsReadyPct < 50 && req.daysToFlight < 760) {
    issues.push(`пакет документов CoE готов на ${req.docsReadyPct}%`);
    actions.push('Закрыть 1–2 позиции из чеклиста документов CoE (раздел План JP28 → Документы)');
  }

  if (req.habitAvgPct7d < 55) {
    issues.push(`ритм привычек просел до ${req.habitAvgPct7d}%`);
  }

  // Добиваем ровно до 3 конкретных измеримых шагов
  const fallbacks = [
    'Пройти 2 урока встроенного курса японского N5–N3 и закрепить словарь в FSRS',
    'Пройти 1 блок-квиз или кейс Live Code Review в .NET и обновить резюме',
    'Решить 10 экзаменационных задач ITPEC FE с разбором ошибок',
  ];
  for (const fb of fallbacks) {
    if (actions.length >= 3) break;
    actions.push(fb);
  }

  const riskLevel: WeeklyCoachResponse['riskLevel'] =
    req.activeRisksCount >= 3 || jpRatio < 0.35 || req.habitAvgPct7d < 40
      ? 'high'
      : issues.length >= 2 || jpRatio < 0.75 || req.habitAvgPct7d < 65
        ? 'medium'
        : 'low';

  const diagnosis =
    issues.length === 0
      ? `Неделя идёт ровно: японский ${req.jpWeekHours}/${req.jpTargetWeekHours} ч, ритм ${req.habitAvgPct7d}%, повторений FSRS ${req.dotnetReviewed7d}, копилка CoE ${req.coePct}%. Критических просадок нет — держите текущий темп и постепенно закрывайте модули курса.`
      : `Главные узкие места за 7 дней: ${issues.slice(0, 3).join('; ')}. Сейчас до вылета ${req.daysToFlight} дн., копилка CoE — ${req.coePct}%, документов готово ${req.docsReadyPct}%. Сфокусируйтесь на 2–3 приоритетах ниже без распыления.`;

  const protocolHint =
    riskLevel === 'high'
      ? 'Рекомендуется мягкий антикризисный режим на 3 дня: сократите новые темы, держите только 15 мин японского, платежи и 1 ключевую задачу в день.'
      : riskLevel === 'medium'
        ? 'Держите режим «Смена / Мало сил» в тяжёлые дни, чтобы не обнулять серию, и добирайте объём уроков в выходные.'
        : 'Отличный темп — можно добавить 1 пробник JLPT или блок ITPEC FE в выходной день.';

  return {
    riskLevel,
    diagnosis,
    nextWeekActions: actions.slice(0, 3),
    protocolHint,
  };
}

/* ── 2. Офлайн-рубрикатор .NET ответов и Code Review ────────────────────────── */

const DOTNET_SIGNALS: ReadonlyArray<{ readonly token: string; readonly label: string }> = [
  { token: 'async', label: 'асинхронность (async/await)' },
  { token: 'await', label: 'корректный await без блокировки потока' },
  { token: 'cancellationtoken', label: 'проброс CancellationToken' },
  { token: 'asnotracking', label: 'AsNoTracking для read-only запросов EF Core' },
  { token: 'iqueryable', label: 'разница IQueryable vs IEnumerable (фильтрация в БД)' },
  { token: 'n+1', label: 'проблема N+1 запросов (Include / проекция)' },
  { token: 'scoped', label: 'жизненный цикл DI (Scoped / Singleton / Transient)' },
  { token: 'singleton', label: 'Captive Dependency (Scoped внутри Singleton)' },
  { token: 'dispose', label: 'освобождение ресурсов (IDisposable / using)' },
  { token: 'httpclient', label: 'IHttpClientFactory / исчерпание сокетов' },
  { token: 'transaction', label: 'транзакции и уровни изоляции' },
  { token: 'isolation', label: 'уровни изоляции (Read Committed / Repeatable Read / Serializable)' },
  { token: 'index', label: 'индексы БД (B-Tree / составной / EXPLAIN ANALYZE)' },
  { token: 'deadlock', label: 'предотвращение deadlock (порядок блокировок / async)' },
  { token: 'lock', label: 'синхронизация потоков (lock / SemaphoreSlim)' },
  { token: 'span', label: 'Span<T> / Memory<T> без лишних аллокаций' },
  { token: 'gc', label: 'GC поколения (Gen0/1/2, LOH) и аллокации' },
  { token: 'outbox', label: 'Transactional Outbox / идемпотентность' },
  { token: 'idempoten', label: 'идемпотентность при ретраях' },
  { token: 'retry', label: 'ретраи с backoff / Polly / Circuit Breaker' },
  { token: 'sql', label: 'параметризация SQL / защита от инъекций' },
  { token: 'stream', label: 'потоковая обработка (IAsyncEnumerable / буферизация)' },
  { token: 'cache', label: 'кэширование и инвалидация / stampede' },
  { token: 'thread', label: 'ThreadPool starvation (.Result / .Wait())' },
];

export function evaluateDotnetOffline(req: DotnetCoachRequest): DotnetCoachResponse {
  const refLower = `${req.prompt}\n${req.reference ?? ''}\n${req.topic ?? ''}`.toLowerCase();
  const ansLower = req.userAnswer.toLowerCase();
  const ansWords = ansLower.split(/[\s,.;:!?()[\]{}"'`]+/).filter((w) => w.length >= 3);

  const relevantSignals = DOTNET_SIGNALS.filter((s) => refLower.includes(s.token));
  const matched: string[] = [];
  const missed: string[] = [];

  for (const sig of relevantSignals) {
    if (ansLower.includes(sig.token)) {
      matched.push(`Упомянуто: ${sig.label}`);
    } else {
      missed.push(`Проверьте, раскрыли ли вы: ${sig.label}`);
    }
  }

  // Fallback-сравнение по ключевым словам эталона, если специфических токенов мало
  if (relevantSignals.length < 2 && req.reference) {
    const refTerms = Array.from(
      new Set(
        req.reference
          .toLowerCase()
          .split(/[\s,.;:!?()[\]{}"'`/]+/)
          .filter((w) => w.length >= 6 && !/^(который|должен|только|можно|нужно|будет|через|после|между|когда)$/.test(w)),
      ),
    ).slice(0, 6);
    for (const term of refTerms) {
      if (ansLower.includes(term.slice(0, 5))) {
        matched.push(`Попадание по термину «${term}»`);
      } else {
        missed.push(`В эталоне отдельно разбирается аспект «${term}»`);
      }
    }
  }

  const totalCriteria = matched.length + missed.length;
  const depthBonus = ansWords.length >= 25 ? 2 : ansWords.length >= 12 ? 1 : 0;
  const ratio = totalCriteria > 0 ? matched.length / totalCriteria : ansWords.length >= 15 ? 0.7 : 0.4;
  const score = Math.min(10, Math.max(2, Math.round(ratio * 8) + depthBonus));

  const verdict =
    score >= 8
      ? 'Сильный структурированный разбор (офлайн-проверка): ключевые риски и механизмы затронуты.'
      : score >= 5
        ? 'База на месте (офлайн-проверка), но часть важных инженерных деталей из эталона стоит докрутить.'
        : 'Ответ пока слишком краткий (офлайн-проверка) — сверьтесь с эталонным конспектом и назовите конкретные механизмы CLR / БД.';

  const followUpQuestion =
    req.mode === 'cr'
      ? 'Какой минимальный патч вы бы внесли в прод-код и какую метрику/нагрузочный тест запустили бы, чтобы убедиться, что баг ушёл?'
      : req.mode === 'why'
        ? 'Что сломается под нагрузкой 500 RPS, если оставить наивную реализацию, и какой компромисс у вашего решения?'
        : 'Приведите 1 реальный прод-кейс, где эта особенность C#/.NET может привести к утечке памяти или деградации latency.';

  const suggestedGaps =
    score < 7 && req.topic
      ? [`Доучить и проговорить вслух: ${req.topic.slice(0, 62)}`]
      : [];

  return {
    score,
    verdict,
    strengths:
      matched.length > 0
        ? matched.slice(0, 3)
        : ['Есть попытка структурировать ответ — сверьте формулировки с эталоном ниже.'],
    missed:
      missed.length > 0
        ? missed.slice(0, 4)
        : ['Для идеального ответа добавьте конкретный пример кода или оценку сложности/памяти.'],
    followUpQuestion,
    suggestedGaps,
  };
}

/* ── 3. Офлайн-тренажёр японского диалога (N5–N3) ───────────────────────────── */

interface OfflineDialogueStep {
  readonly replyJa: string;
  readonly furigana: string;
  readonly translationRu: string;
  readonly explanationRu: string;
  readonly vocab: ReadonlyArray<{ readonly front: string; readonly back: string }>;
}

const SCENARIO_SCRIPTS: Readonly<Record<JapaneseCoachRequest['scenario'], readonly OfflineDialogueStep[]>> = {
  konbini: [
    {
      replyJa: 'いらっしゃいませ！お弁当は温めますか？レジ袋はご利用ですか？',
      furigana: 'いらっしゃいませ！お弁(べん)当(とう)は温(あたた)めますか？レジ袋(ぶくろ)はご利(り)用(よう)ですか？',
      translationRu: 'Добро пожаловать! Подогреть бэнто? Пакет нужен?',
      explanationRu: 'Стандартные два вопроса на кассе в Японии. Отвечайте: はい、お願いします (да, пожалуйста) или いいえ、大丈夫です (нет, всё хорошо).',
      vocab: [
        { front: '温める (あたためる)', back: 'подогревать (еду)' },
        { front: 'レジ袋 (れじぶくろ)', back: 'пакет на кассе' },
      ],
    },
    {
      replyJa: 'かしこまりました。お箸はお付けしますか？お会計は680円になります。',
      furigana: 'かしこまりました。お箸(はし)はお付(つ)けしますか？お会(かい)計(けい)は680円(えん)になります。',
      translationRu: 'Понял(а). Палочки положить? К оплате 680 иен.',
      explanationRu: 'Можно ответить про способ оплаты: カードでお願いします (картой) или Suicaでお願いします (транспортной картой).',
      vocab: [
        { front: 'お会計 (おかいけい)', back: 'счёт / сумма к оплате' },
        { front: 'お箸 (おはし)', back: 'палочки для еды' },
      ],
    },
    {
      replyJa: 'ありがとうございます！レシートはお渡ししてよろしいですか？またお越しくださいませ。',
      furigana: 'ありがとうございます！レシートはお渡(わた)ししてよろしいですか？またお越(こ)しくださいませ。',
      translationRu: 'Спасибо! Чек отдать? Приходите ещё.',
      explanationRu: 'Если чек не нужен: レシートは大丈夫です. Вы отлично прошли сценарий кассы!',
      vocab: [
        { front: 'レシート', back: 'чек' },
        { front: '大丈夫です (だいじょうぶです)', back: 'всё хорошо / не нужно (вежливый отказ)' },
      ],
    },
  ],
  kuyakusho: [
    {
      replyJa: 'こんにちは。住民登録ですね。在留カードとパスポートを見せていただけますか？',
      furigana: 'こんにちは。住(じゅう)民(みん)登(とう)録(ろく)ですね。在(ざい)留(りゅう)カードとパスポートを見(み)せていただけますか？',
      translationRu: 'Здравствуйте. Регистрация адреса, верно? Покажите, пожалуйста, карту резидента и паспорт.',
      explanationRu: 'В мэрии в течение 14 дней после приезда оформляют 転入届 (регистрацию въезда) и медстраховку. Ответьте: はい、こちらです (да, вот они).',
      vocab: [
        { front: '在留カード (ざいりゅうカード)', back: 'карта резидента (выдают в аэропорту)' },
        { front: '転入届 (てんにゅうとどけ)', back: 'уведомление о заселении / регистрация адреса' },
      ],
    },
    {
      replyJa: 'ありがとうございます。こちらの転入届に住所とお名前を書いて、3番窓口にお出しください。',
      furigana: 'ありがとうございます。こちらの転(てん)入(にゅう)届(とどけ)に住(じゅう)所(しょ)とお名(な)前(まえ)を書(か)いて、3番(ばん)窓(まど)口(ぐち)にお出(だ)しください。',
      translationRu: 'Спасибо. Напишите адрес и имя в этом бланке и подайте в окно №3.',
      explanationRu: 'Полезно уточнить про страховку: 国民健康保険の手続きもしたいです (хочу также оформить медстраховку).',
      vocab: [
        { front: '窓口 (まどぐち)', back: 'окно приёма в учреждении' },
        { front: '国民健康保険 (こくみんけんこうほけん)', back: 'национальная медицинская страховка' },
      ],
    },
  ],
  school: [
    {
      replyJa: 'いい質問ですね！明日までにワークブックの12ページをやってきてください。分からないところはありますか？',
      furigana: 'いい質(しつ)問(もん)ですね！明(あし)日(た)までにワークブックの12ページをやってきてください。分(わ)からないところはありますか？',
      translationRu: 'Хороший вопрос! До завтра выполните 12-ю страницу рабочей тетради. Есть непонятные места?',
      explanationRu: 'Конструкция 〜までに означает крайний срок «до (такого-то момента)». Для вопроса скажите: この文法の意味を教えていただけますか。',
      vocab: [
        { front: '宿題 (しゅくだい)', back: 'домашнее задание' },
        { front: '〜までに', back: 'до (крайний срок, дедлайн)' },
      ],
    },
    {
      replyJa: 'なるほど、よく分かりました。放課後に10分だけ一緒に復習しましょうか？',
      furigana: 'なるほど、よく分(わ)かりました。放(ほう)課(か)後(ご)に10分(ぷん)だけ一(いっ)緒(しょ)に復(ふく)習(しゅう)しましょうか？',
      translationRu: 'Понятно! Давайте после уроков повторим вместе 10 минут?',
      explanationRu: 'Учите слова 予習 (подготовка до урока) и 復習 (повторение после урока) — они звучат каждый день в языковой школе.',
      vocab: [
        { front: '復習 (ふくしゅう)', back: 'повторение пройденного' },
        { front: '放課後 (ほうかご)', back: 'после уроков' },
      ],
    },
  ],
  interview: [
    {
      replyJa: 'ご応募ありがとうございます。これまでの.NET開発のご経験と、日本で働きたい理由を教えていただけますか？',
      furigana: 'ご応(おう)募(ぼ)ありがとうございます。これまでの.NET開(かい)発(はつ)のご経(けい)験(けん)と、日(に)本(ほん)で働(はたら)きたい理(り)由(ゆう)を教(おし)えていただけますか？',
      translationRu: 'Спасибо за отклик. Расскажите о вашем опыте разработки на .NET и почему вы хотите работать в Японии?',
      explanationRu: 'На японском собеседовании держите структуру: опыт (C# / ASP.NET Core / PostgreSQL) → достижение → цель в компании (貢献したいです).',
      vocab: [
        { front: '開発経験 (かいはつけいけん)', back: 'опыт разработки' },
        { front: '貢献したい (こうけんしたい)', back: 'хочу внести вклад' },
      ],
    },
    {
      replyJa: '素晴らしいですね。チーム開発でコードレビューや設計の議論をする時、どんなことを意識していますか？',
      furigana: '素(す)晴(ば)らしいですね。チーム開(かい)発(はつ)でコードレビューや設(せっ)計(けい)の議(ぎ)論(ろん)をする時(とき)、どんなことを意(い)識(しき)していますか？',
      translationRu: 'Отлично. На что вы обращаете внимание при командной разработке, код-ревью и обсуждении архитектуры?',
      explanationRu: 'Хорошие ключевые слова для ответа: 保守性 (поддерживаемость), パフォーマンス (производительность), テスト (тесты).',
      vocab: [
        { front: '設計 (せっけい)', back: 'проектирование / архитектура' },
        { front: '保守性 (ほしゅせい)', back: 'поддерживаемость кода' },
      ],
    },
  ],
  free: [
    {
      replyJa: 'いいですね！日本に来たら、最初に行ってみたい場所や食べてみたいものは何ですか？',
      furigana: 'いいですね！日(に)本(ほん)に来(き)たら、最(さい)初(しょ)に行(い)ってみたい場(ば)所(しょ)や食(た)べてみたいものは何(なん)ですか？',
      translationRu: 'Здорово! Когда приедете в Японию, куда хотите сходить и что попробовать в первую очередь?',
      explanationRu: 'Используйте конструкцию 〜てみたいです («хочу попробовать сделать...»), например: ラーメンを食べてみたいです.',
      vocab: [
        { front: '〜てみたい', back: 'хочу попробовать (сделать)' },
        { front: '最初に (さいしょに)', back: 'сначала / в первую очередь' },
      ],
    },
    {
      replyJa: 'とても楽しそうですね！毎日少しずつ日本語を話せば、きっとすぐに慣れますよ。',
      furigana: 'とても楽(たの)しそうですね！毎(まい)日(にち)少(すこ)しずつ日(に)本(ほん)語(ご)を話(はな)せば、きっとすぐに慣(な)れますよ。',
      translationRu: 'Звучит очень здорово! Если говорить по-японски понемногу каждый день, вы точно быстро привыкнете.',
      explanationRu: 'Обратите внимание на условную форму 話せば («если говорить») — ключевая грамматика уровня N4.',
      vocab: [
        { front: '少しずつ (すこしずつ)', back: 'понемногу, шаг за шагом' },
        { front: '慣れる (なれる)', back: 'привыкать' },
      ],
    },
  ],
};

export function replyJapaneseOffline(req: JapaneseCoachRequest): JapaneseCoachResponse {
  const msg = req.userMessage.trim();
  const hasKanaOrKanji = /[\u3040-\u30ff\u4e00-\u9faf]/.test(msg);
  const hasPolite = /(です|ます|ました|ません|ください|お願いします|よろしく|ございます)[。！？!?]?$/.test(msg);
  const hasParticle = /[はがをにでへとのも]/.test(msg);

  const corrections: string[] = [];
  if (!hasKanaOrKanji) {
    corrections.push('Попробуйте написать фразу хираганой/катаканой вместо кириллицы или ромадзи — так мозг быстрее закрепляет чтение.');
  } else {
    if (!hasPolite && (req.scenario === 'kuyakusho' || req.scenario === 'interview' || req.scenario === 'school')) {
      corrections.push('Для официальной ситуации лучше заканчивать фразу вежливо: 〜です / 〜ます / 〜お願いします.');
    }
    if (!hasParticle && msg.length > 6) {
      corrections.push('Проверьте связующие частицы (は тема, を объект действия, に направление/время, で место действия).');
    }
    if (corrections.length === 0) {
      corrections.push(`Фраза выглядит аккуратно и соответствует вежливому стилю (${req.level}).`);
    }
  }

  const turns = SCENARIO_SCRIPTS[req.scenario] ?? SCENARIO_SCRIPTS.free;
  const idx = Math.floor((req.history?.length ?? 0) / 2) % turns.length;
  const step = turns[idx] ?? turns[0]!;

  return {
    replyJa: step.replyJa,
    furigana: step.furigana,
    translationRu: step.translationRu,
    corrections,
    explanationRu: `${step.explanationRu} (Офлайн-режим: для свободного диалога с Gemini можно указать URL AI-прокси в Настройках.)`,
    vocabToSave: step.vocab,
  };
}

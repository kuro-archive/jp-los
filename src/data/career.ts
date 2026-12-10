/* Автоизвлечено из _legacy/index.html (JP28). Штаб карьеры: план запуска, 23 канала, шаблоны, HR/СБ, ловушки, Три почему, Паспорт легенды. */

export interface CareerLaunchStep {
  readonly id: string;
  readonly week: string;
  readonly tag: string;
  readonly mins: number;
  readonly mobile: boolean;
  readonly priority: number;
  readonly title: string;
  readonly guide: string;
}

export interface CareerChannelItem {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly meta: string;
  readonly note: string;
}

export interface CareerChannelGroup {
  readonly group: string;
  readonly items: readonly CareerChannelItem[];
}

export type CareerTrack = 'ru-middle' | 'jp-senior';

export interface CareerTemplate {
  readonly id: string;
  readonly track: CareerTrack;
  readonly code: string;
  readonly title: string;
  readonly when: string;
  readonly text: string;
}

export interface CareerHrScript {
  readonly id: string;
  readonly track: CareerTrack;
  readonly tag: string;
  readonly warn?: string;
  readonly q: string;
  readonly a: string;
}

export interface CareerTrap {
  readonly id: string;
  readonly cat: string;
  readonly text: string;
}

export interface CareerWhyItem {
  readonly id: string;
  readonly tag: string;
  readonly q: string;
  readonly a: string;
}

export interface LegendPassport {
  readonly arch: string;
  readonly inc: string;
  readonly cicd: string;
  readonly load: string;
  readonly trick: string;
}

export interface TechGapSeed {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
}

export const CAREER_LAUNCH_STEPS: readonly CareerLaunchStep[] = [
  {
    "id": "cl_1",
    "week": "НЕД 1 · АУДИТ",
    "tag": "РЕЗЮМЕ",
    "mins": 45,
    "mobile": false,
    "priority": 790,
    "title": "Выложить новое 1-колоночное резюме (1 команда · рост с мая 2024) на hh.ru, Хабр и GetMatch",
    "guide": "1) Убери старое резюме с LogiCore / Astar IT и загрузи новое: рост внутри одной распределённой команды (1 NDA) — май 2024 – янв 2025 (part-time Junior на B2B CRM, без RabbitMQ/MassTransit) → фев 2025 – н.в. (фултайм Middle на WMS, 3 склада, ~165 ТСД, ~70 ГБ БД, p95 4,2 с → 320 мс).\n2) На hh.ru оставь поле желаемой ЗП пустым (чтобы не ловить автоотсев), вбей ровно 30 навыков из вкладки «03 ШАБЛОНЫ» (без Kafka и пустых ИИ-тегов).\n3) Проверь свой ИНН на npd.nalog.ru/check-status/, чтобы точно знать дату открытия НПД.\n4) Перед январской рассылкой обнови срок в PDF на «2 года 9 месяцев» (фев: «2 года 10 месяцев»)."
  },
  {
    "id": "cl_2",
    "week": "НЕД 1 · АУДИТ",
    "tag": "OSINT",
    "mins": 30,
    "mobile": true,
    "priority": 785,
    "title": "Чистка цифрового следа: Google/Яндекс инкогнито, Telegram, VK и старые резюме",
    "guide": "1) Прогнать ФИО, хэндлы и телефон в поиске инкогнито: скрыть/удалить старые джунские резюме с другими датами.\n2) В рабочем Telegram: деловое фото, скрыть номер, выйти из всех чатов «накрутки опыта» / «обхода собесов» (при засвете — чистый рабочий аккаунт на 2-ю SIM).\n3) Закрыть VK. Синхронизировать даты до месяца на hh.ru, Хабр Карьере, GetMatch и Сетке."
  },
  {
    "id": "cl_3",
    "week": "НЕД 1 · АУДИТ",
    "tag": "ГИГИЕНА",
    "mins": 20,
    "mobile": true,
    "priority": 775,
    "title": "Зачистить GitHub (без пет-проектов): перевести учебные лабы в Private и убрать лишний след",
    "guide": "1) Пет-проекты для вида НЕ пишем и время на них не сливаем — упор на реальные 362 карточки, Live Code Review и защиту «Три почему».\n2) Все учебные лабы 1–2 курса и сырые репозитории на GitHub переведи в Private, чтобы при пробивке по нику/почте не было противоречий с легендой.\n3) Ссылку на GitHub в резюме и откликах не даём — рабочий код в закрытых репо команды под NDA, уровень подтверждается вживую на код-ревью."
  },
  {
    "id": "cl_4",
    "week": "НЕД 2 · БАЗА",
    "tag": "СОРСИНГ",
    "mins": 45,
    "mobile": false,
    "priority": 740,
    "title": "Скачать дамп Реестра Минцифры (6 499 компаний 20–249 чел.) и собрать шорт-лист 50 фирм",
    "guide": "1) Взять актуальный JSON-дамп github.com/DverkaSK/gosuslugi-itorgs (2026-11-03-active-enriched.json).\n2) Отфильтровать численность 20–249 чел.\n3) Волна 1: Новосибирск (МСК+4), Екатеринбург (МСК+2), Татарстан + B2B SaaS, WMS/логистика, частные .NET-студии (Nord Clan, SoftMediaLab и др.).\n4) Исключить банки, страховые, госов, 1С-франчайзи и топ-интеграторов. Найти ЛПР (Team Lead / CTO) через Хабр Карьеру (вкладка «Сотрудники») и Сетку."
  },
  {
    "id": "cl_5",
    "week": "НЕД 2 · БАЗА",
    "tag": "КАНАЛЫ",
    "mins": 20,
    "mobile": true,
    "priority": 738,
    "title": "Подключить алерты: @g_jobbot, @habrcareer_bot, Hirify, HireHi + папку из 6 живых TG-каналов",
    "guide": "Создать отдельную папку «.NET Вакансии» в Telegram:\n@rabotacschap (ER 24.4%), @DotNetRuJobsFeed (21.4%), @DotNetRuJobs, @csharpdevjob (20%), @forcsharp, @back_rabota.\nНастроить фильтры в @g_jobbot, @habrcareer_bot, Hirify и на HireHi («прямой контакт»). Откликаться в первые 2–3 часа после поста!"
  },
  {
    "id": "cl_6",
    "week": "НЕД 2 · ПИЛОТ",
    "tag": "СОБЕС",
    "mins": 30,
    "mobile": true,
    "priority": 720,
    "title": "Декабрьский пилот: 15–20 адресных касаний до заморозки рынка + 2–4 тестовых HR-скрининга",
    "guide": "С середины декабря до 15 января найм падает на ~40%, поэтому не сжигай всю базу. Сделай 15–20 точечных касаний по живым декабрьским доборам, чтобы обкатать самопрезентацию, скрипты по МСК+7 и вопрос-детектор СБ."
  },
  {
    "id": "cl_7",
    "week": "НЕД 3–4 · ПАУЗА",
    "tag": "МОКИ",
    "mins": 60,
    "mobile": false,
    "priority": 715,
    "title": "Зимний техобжиг (до 10 янв): 4–6 мок-собесов + прогон «три почему» по своим метрикам",
    "guide": "Пока рынок на праздниках — не сливай компании. Пройди 4–6 моков: Live Code Review 100 строк, разбор EXPLAIN (ANALYZE, BUFFERS), System Design 30 мин (URL Shortener / Rate Limiter / Баланс) и защиту каждой цифры из резюме (почему Dapper, как чистили Redis, как защищались от stampede)."
  },
  {
    "id": "cl_8",
    "week": "НЕД 3–4 · ПАУЗА",
    "tag": "СКРИПТЫ",
    "mins": 30,
    "mobile": true,
    "priority": 712,
    "title": "Отрепетировать вслух 2-мин «О себе» и 5 ответов HR (без пауз >3 сек) + 5 ответов на Хабр Q&A",
    "guide": "По статистике 9 247 собесов, «Расскажите про себя» задают в 68% случаев — запиши себя на диктофон, чтобы звучать живо, а не как заученный скрипт.\nПараллельно оставь 5–10 предметных ответов на Хабр Q&A и в чатах @DotNetRuJobs / @EkbDotNetCommunity — сильный органический траст при пробивке тимлидом."
  },
  {
    "id": "cl_9",
    "week": "НЕД 5–6 · ПИК",
    "tag": "ВОРОНКА",
    "mins": 45,
    "mobile": true,
    "priority": 705,
    "title": "Январский отскок (+82% вакансий): 25–35 касаний/нед (15–20 адресных + 10–15 прямых ЛПР)",
    "guide": "После 11–15 января рынок резко оживает. Еженедельный норматив: 15–20 быстрых откликов в живых TG-каналах и бордах + 10–15 персонализированных писем тимлидам/CTO из базы Минцифры. Все контакты сразу в CRM с датой."
  },
  {
    "id": "cl_10",
    "week": "НЕД 5–6 · ПИК",
    "tag": "ДОЖИМ",
    "mins": 20,
    "mobile": true,
    "priority": 700,
    "title": "Правило 1 follow-up (через 3–4 раб. дня) + фильтр СБ вопросом-детектором на каждом HR",
    "guide": "На каждое молчание отправляй ровно 1 короткий дожим (шаблон d). На каждом первом созвоне с HR задавай вопрос-детектор про этапы после теха и СБ/выписки — если всплывают СТД-СФР или жёсткая СБ, сразу вежливо выходи шаблоном e."
  },
  {
    "id": "cl_11",
    "week": "НЕД 7 · АУДИТ",
    "tag": "CRM",
    "mins": 30,
    "mobile": true,
    "priority": 690,
    "title": "Аудит воронки по правилу 20 касаний + 2-я волна 30 компаний (Data Insight #30–100, Startpack, студии)",
    "guide": "• < 10% из отклика в HR (0–1 ответ из 20) → правь заголовок, PDF или текст питча.\n• Сходы на HR → корректируй подачу графика 05:00–13:00 МСК или вилку.\n• Сходы на техе → не трогай резюме, заноси проваленные темы в «Техпробелы 48ч» → в колоду карточек."
  },
  {
    "id": "cl_12",
    "week": "НЕД 8 · ОФФЕР",
    "tag": "ОФФЕР",
    "mins": 30,
    "mobile": true,
    "priority": 685,
    "title": "Сверка оффера по 4 фильтрам (ТК РФ / Gross 15% / 12–20 ВЛД / без пост-ЭТК) + торг",
    "guide": "Проверь перед подписью:\n1) Белый ТК РФ (или НПД-мост на 3–6 мес с датой перевода в штат и учётом лимита 2,4 млн).\n2) Корректный Gross с учётом перехода на 15% НДФЛ во 2-м полугодии.\n3) Письменно согласовано окно 12:00–20:00 ВЛД (05:00–13:00 МСК).\n4) Нет скрытой пост-офферной сверки ЭТК. При 2 офферах — торг +15–30к ₽."
  }
];

export const CAREER_CHANNELS: readonly CareerChannelGroup[] = [
  {
    "group": "ТОП TG-КАНАЛЫ C# / .NET (ER 20–24% · ПРОВЕРЯТЬ ЕЖЕДНЕВНО)",
    "items": [
      {
        "id": "ch_rabota",
        "name": "@rabotacschap",
        "url": "https://t.me/rabotacschap",
        "meta": "ER 24.4% · №8 в IT",
        "note": "Чистый C#, без спама — отклик в первые 2–3 часа"
      },
      {
        "id": "ch_dnfeed",
        "name": "@DotNetRuJobsFeed",
        "url": "https://t.me/DotNetRuJobsFeed",
        "meta": "ER 21.4% · №11",
        "note": "Главный фид #remote #middle сообщества DotNetRu"
      },
      {
        "id": "ch_dnchat",
        "name": "@DotNetRuJobs",
        "url": "https://t.me/DotNetRuJobs",
        "meta": "Чат · прямые лиды",
        "note": "Писать автору вакансии в ЛС + публикация CV по правилам"
      },
      {
        "id": "ch_csdev",
        "name": "@csharpdevjob",
        "url": "https://t.me/csharpdevjob",
        "meta": "ER 20.0% · .NET 10",
        "note": "Отсеивать Unity, оперативно забирать бэкенд"
      },
      {
        "id": "ch_forcs",
        "name": "@forcsharp",
        "url": "https://t.me/forcsharp",
        "meta": "NewHR / GeekJob",
        "note": "Свежие C#/.NET посты в паре с сайтом GeekJob"
      },
      {
        "id": "ch_jobdn",
        "name": "@job_dotnet",
        "url": "https://t.me/job_dotnet",
        "meta": "Узкий · ~1.6к",
        "note": "Низкая конкуренция на отклик"
      },
      {
        "id": "ch_backr",
        "name": "@back_rabota",
        "url": "https://t.me/back_rabota",
        "meta": "Backend Remote",
        "note": "Искать по каналу .NET / C# (Middle+ удалённо)"
      },
      {
        "id": "ch_bfj",
        "name": "@backend_frontend_jobs",
        "url": "https://t.me/backend_frontend_jobs",
        "meta": "Продукты",
        "note": "Много продуктовых команд (смотреть по тегу C#)"
      },
      {
        "id": "ch_itfeed",
        "name": "@ITjobsFeed",
        "url": "https://t.me/ITjobsFeed",
        "meta": "Агрегатор РФ/РБ",
        "note": "Теги #DotNet/#CSharp; строго фильтровать «МСК ±2ч»"
      },
      {
        "id": "ch_sng",
        "name": "@ditkz / @refer_me_it",
        "url": "https://t.me/refer_me_it",
        "meta": "СНГ + Рефералы",
        "note": "Рефералки в IT + КЗ/РБ (сверять белое оформление)"
      }
    ]
  },
  {
    "group": "БОТЫ И ПЛОЩАДКИ ПОМИМО HH.RU (+50% К ВИЛКАМ)",
    "items": [
      {
        "id": "ch_gbot",
        "name": "@g_jobbot (GetMatch)",
        "url": "https://t.me/g_jobbot",
        "meta": "Открытые вилки",
        "note": "Включить алерты C#/.NET + Middle + Remote"
      },
      {
        "id": "ch_hbot",
        "name": "@habrcareer_bot",
        "url": "https://t.me/habrcareer_bot",
        "meta": "Хабр Карьера",
        "note": "Теги C#, .NET, ASP.NET Core + справочник сотрудников"
      },
      {
        "id": "ch_hirehi",
        "name": "HireHi (.NET Middle)",
        "url": "https://hirehi.ru/middle-dotnet-jobs",
        "meta": "166 Middle .NET",
        "note": "Фильтр «с прямым контактом» (TG/email) — топ-конверсия"
      },
      {
        "id": "ch_hirify",
        "name": "Hirify.me",
        "url": "https://hirify.me/",
        "meta": "~1 500 TG-каналов",
        "note": "Обновление раз в 2ч, алерты в TG, много стартапов"
      },
      {
        "id": "ch_hseek",
        "name": "HireSeeker.ru",
        "url": "https://hireseeker.ru/",
        "meta": "Склейка дублей",
        "note": "Пробивать вакансии с hh.ru: часто находит дубль с вилкой и TG"
      },
      {
        "id": "ch_gjob",
        "name": "GeekJob.ru",
        "url": "https://geekjob.ru/",
        "meta": "Средние продукты",
        "note": "Короткий найм без банковской СБ"
      },
      {
        "id": "ch_setka",
        "name": "Сетка (setka.ru)",
        "url": "https://setka.ru/",
        "meta": "Аутрич ЛПР",
        "note": "Поиск тимлидов/рекрутеров по компании со статусом «нанимаю»"
      },
      {
        "id": "ch_zarp",
        "name": "Zarplata.ru",
        "url": "https://www.zarplata.ru/",
        "meta": "Сибирь и ДВ",
        "note": "Компании поясов МСК+4…+7 (ритейл, логистика)"
      }
    ]
  },
  {
    "group": "ПРЯМОЙ СОРСИНГ БАЗЫ КОМПАНИЙ И СООБЩЕСТВА УРАЛ / СИБИРЬ",
    "items": [
      {
        "id": "ch_minc",
        "name": "Дамп Реестра Минцифры (GitHub)",
        "url": "https://github.com/DverkaSK/gosuslugi-itorgs",
        "meta": "6 499 фирм 20–249",
        "note": "Файл 2026-11-03-active-enriched.json → НСК, ЕКБ, РТ, СПб, МСК"
      },
      {
        "id": "ch_soware",
        "name": "Startpack / Soware (B2B SaaS)",
        "url": "https://startpack.ru/",
        "meta": "CRM/WMS/ЭДО",
        "note": "Тир-1 домен под .NET с асинхронной культурой"
      },
      {
        "id": "ch_di100",
        "name": "Data Insight Топ-100 E-com",
        "url": "https://top100.datainsight.ru/",
        "meta": "Эшелон #30–100",
        "note": "Свой бэкенд, логистика/WMS, без тяжёлой банковской СБ"
      },
      {
        "id": "ch_rrun",
        "name": "Рейтинг Рунета · Outstaff 2026",
        "url": "https://ratingruneta.ru/outstaffing/",
        "meta": "Студии C#/.NET",
        "note": "Фильтр по стеку (Nord Clan, SoftMediaLab ЕКБ и др., мимо банков)"
      },
      {
        "id": "ch_ekb",
        "name": "@EkbDotNetCommunity / @OmsDotNetChat",
        "url": "https://t.me/EkbDotNetCommunity",
        "meta": "МСК+2 / МСК+3",
        "note": "2–3 толковых техответа в чате → потом в ЛС лидам (теневой рынок)"
      }
    ]
  }
];

export const CAREER_HH_SKILLS_30 = "C#, .NET, .NET 8, .NET 10, ASP.NET Core, REST API, PostgreSQL, SQL, Entity Framework Core, Dapper, LINQ, Redis, RabbitMQ, MassTransit, Transactional Outbox, Polly, JWT, RBAC, Docker, Docker Compose, xUnit, Testcontainers, Serilog, OpenTelemetry, GitHub Actions, CI/CD, Git, Swagger / OpenAPI, SOLID, Linux";

export const CAREER_TEMPLATES: readonly CareerTemplate[] = [
  {
    "id": "tpl_a",
    "track": "ru-middle",
    "code": "A",
    "title": "Холодный аутрич тимлиду / Tech Lead / CTO в Telegram",
    "when": "Прямой выход по базе Минцифры / Хабр Карьере / Сетке (~470 зн.)",
    "text": "Добрый день, [Имя]! Видел ваш продукт [Название] — интересна задача по [интеграциям / API / WMS]. Я Middle .NET Backend (2,5+ года в проде, с мая 2024): C# 12–14, .NET 8 → 10 LTS, ASP.NET Core, PostgreSQL (EF Core + Dapper, EXPLAIN ANALYZE), Redis (Cache-Aside + TTL jitter), RabbitMQ/MassTransit 8, Docker, xUnit/Testcontainers. Срезал p95 тяжёлых отчётов с ~4,2 с до ~320 мс и разгружал чтение БД кэшем на ~30–35%. Владивосток (окно 05:00–13:00 МСК, асинхрон). Актуально ли усиление по .NET? Готов скинуть CV и пройти Live Code Review."
  },
  {
    "id": "tpl_b",
    "track": "ru-middle",
    "code": "B",
    "title": "Сопроводительное письмо на Хабр Карьере / GetMatch",
    "when": "Отклик на продуктовую удалённую вакансию (~510 зн.)",
    "text": "Занимаюсь тем же классом задач, что в вашей вакансии: REST API на ASP.NET Core (.NET 8 → миграция на .NET 10 LTS в 2026), разбор медленных планов PostgreSQL (EXPLAIN ANALYZE) и отказоустойчивый обмен через RabbitMQ/MassTransit (Transactional Outbox + Polly v8). На текущем WMS-проекте перевёл сводные отчёты (~40 млн строк) на Dapper + покрывающий индекс (p95 с ~4,2 с до ~320 мс) и снял ~30–35% чтения БД через Redis. Покрываю логику Testcontainers, миграции делаю через Expand & Contract. Окно: 05:00–13:00 МСК / асинхрон. Готов к Live Code Review."
  },
  {
    "id": "tpl_c",
    "track": "ru-middle",
    "code": "C",
    "title": "Отклик на вакансию в Telegram-канале рекрутеру",
    "when": "В первые 2–3 часа после выхода поста в @rabotacschap / @DotNetRuJobsFeed",
    "text": "Привет, [Имя]! По вакансии [Название роли] в [Компания].\n— Опыт: 2,5+ года коммерческого бэкенда с мая 2024 (C# 12–14, .NET 8/10 LTS, ASP.NET Core).\n— Стек: PostgreSQL (EF Core, Dapper, EXPLAIN ANALYZE), Redis, RabbitMQ/MassTransit 8, Polly v8, Docker, xUnit + Testcontainers, GitHub Actions.\n— График: полная удалёнка, ВЛД (пересечение с МСК 05:00–13:00, асинхронный ритм).\n— Оформление и вилка: ТК РФ, 190–230к net (обсуждаемо).\nCV в PDF прикрепил, готов к короткому техскринингу / Live Code Review. Подойдёт ли команде такой график?"
  },
  {
    "id": "tpl_d",
    "track": "ru-middle",
    "code": "D",
    "title": "Дожим (Follow-up) через 3–4 рабочих дня после молчания",
    "when": "Отправляется ровно 1 раз, затем компания уходит в резерв на 2–3 мес.",
    "text": "[Имя], добрый день! Поднимаю свой отклик от [день недели] на Middle .NET Backend, чтобы не затерялся в потоке. Если роль ещё актуальна — буду рад короткому созвону на 15 минут или сразу техническому скринингу. Если позиция на паузе или уже закрыта — маякните, пожалуйста, одним словом, не буду больше отвлекать. Хорошего дня!"
  },
  {
    "id": "tpl_e",
    "track": "ru-middle",
    "code": "E",
    "title": "Вежливый выход при всплывшей жёсткой СБ / СТД-СФР",
    "when": "Если на HR запросили выписку ЭТК, прозвон или анкету СБ на 2 недели",
    "text": "[Имя], спасибо большое за открытость и детали по процессу! Поскольку мои прошлые проекты шли в распределённой проектной команде под NDA без записей в российской ЭТК, а мне важно выйти на новую работу в ближайшие недели без длительных корпоративных проверок, сейчас сфокусируюсь на компаниях с более коротким циклом оформления. Был рад знакомству, желаю быстро найти сильного инженера — остаёмся на связи!"
  },
  {
    "id": "tpl_f",
    "track": "jp-senior",
    "code": "F",
    "title": "Отклик рекрутеру в Японии (EN)",
    "when": "LinkedIn / TokyoDev / Japan Dev — первое сообщение по вакансии",
    "text": "Hi [Name], I am a .NET backend engineer ([N] years: ASP.NET Core, PostgreSQL, messaging, Docker/Kubernetes) relocating to Japan and studying Japanese (JLPT [level]). The [Position] role at [Company] matches my experience with [one concrete overlap]. I would be glad to share my CV and discuss how I can contribute. Best regards, [Name]"
  },
  {
    "id": "tpl_g",
    "track": "jp-senior",
    "code": "G",
    "title": "Follow-up после собеседования",
    "when": "В течение 24 часов после техсобеса",
    "text": "Hi [Name], thank you for the conversation today. I especially enjoyed discussing [concrete topic]. As a follow-up to the question about [X], my answer in short: [2–3 sentences]. Looking forward to the next steps. Best regards, [Name]"
  }
];

export const CAREER_HR_SCRIPTS: readonly CareerHrScript[] = [
  {
    "id": "hr_q1",
    "track": "ru-middle",
    "tag": "ЭТК / НПД",
    "warn": "НЕ говорить «обычный РФ ГПХ» (ЕФС-1 в СФР на след. день) и НЕ ссылаться на НПД за даты, когда он не был открыт (обязательно проверь дату на npd.nalog.ru/check-status/)!",
    "q": "1. «Почему нет записей в ЭТК / СТД-СФР?»",
    "a": "«Вся работа шла внутри одной распределённой проектной команды без российского юрлица, без оформления по ТК РФ и российскому ГПХ (если НПД уже открыт после 18-летия — называй ТОЧНУЮ дату с npd.nalog.ru/check-status/: «С [месяц год] работаю как самозанятый на НПД»; стартовый налоговый бонус 10 000 ₽ по НПД применим только если НПД открыт недавно и бонус ещё не израсходован). Сейчас целенаправленно выхожу в продуктовую компанию на белое оформление по ТК РФ с 2-НДФЛ. Уровень готов полностью подтвердить на лайвкодинге и код-ревью»."
  },
  {
    "id": "hr_q2",
    "track": "ru-middle",
    "tag": "18 ЛЕТ / МИР А",
    "q": "2. «Тебе 18 лет — как ты стартовал в мае 2024 и как совмещаешь с очным колледжем?»",
    "a": "[Легенда «Мира А» для РФ-найма] «Начал писать на C# ещё в школе; в мае 2024 перед поступлением в IT-колледж через знакомых разработчиков попал на part-time в проектную команду (B2B CRM) — первые месяцы закрывал баги, тесты и простые ручки по 20–25 часов в неделю. После первого семестра оформил в колледже (СПО 09.02.07, выпуск 2028) официальный индивидуальный учебный план со свободным посещением, и внутри той же команды меня с февраля 2025 перевели на фултайм 40 ч/нед на основной WMS-проект. На пары ходить не нужно — появляюсь только на зачётах/сессии, на спринты это не влияет».\n\n(Примечание [Мир Б]: в реальном треке ИУП со свободным посещением оформляется по справке с работы в Этапе 03, апр–июл 2027, и до 30.06.2027 не используется в документах CoE.)"
  },
  {
    "id": "hr_q3",
    "track": "ru-middle",
    "tag": "ВЛД · МСК+7",
    "q": "3. «У тебя Владивосток (+7 ч) — как будешь работать с московской командой?»",
    "a": "«Мой рабочий ритм — 12:00–20:00 по Владивостоку, это 05:00–13:00 по Москве (на важные релизы или планирования готов оставаться до 14:00 МСК). Для бэкенда это часто плюс: пока Москва спит, я без отвлечений делаю тяжёлые задачи, прогоняю тесты, разбираю ночные логи и открываю PR, чтобы утром коллеги сразу видели готовый код. А с 10:00 до 13:00–14:00 МСК у нас 3–4 часа живого пересечения для дейли. Единственное ограничение — мне не подойдут регулярные синки на 17:00–18:00 МСК (у меня это полночь)»."
  },
  {
    "id": "hr_q4",
    "track": "ru-middle",
    "tag": "NDA / БЕЗ GITHUB",
    "q": "4. «Почему нет ссылок на прод / публичных пет-проектов и почему уходишь?»",
    "a": "«Оба проекта внутри команды — закрытые внутренние B2B и складские системы под NDA, репозитории приватные; после 40-часовой недели и учёбы публичные пет-проекты не веду, зато готов подробно разобрать архитектуру, SQL-планы и продовые инциденты или пройти Live Code Review. Ухожу, потому что ключевые задачи по WMS (перевод на .NET 10 LTS, отчёты на Dapper, кэш в Redis, Outbox) мы довели до прода и проект перешёл в спокойную поддержку, плюс нужен переход на белое штатное оформление по ТК РФ в долгую»."
  },
  {
    "id": "hr_q5",
    "track": "ru-middle",
    "tag": "ВИЛКА / НДФЛ",
    "q": "5. «Какие ожидания по зарплате?» (на hh.ru поле ЗП лучше оставлять пустым!)",
    "a": "«Ориентируюсь на 190–230 тыс. ₽ на руки (net) в среднем за год — по ТК РФ с учётом прогрессивного НДФЛ 13%/15% это примерно 220–266 тыс. ₽ gross — с ростом к верхней границе вилки (250к net) после испытательного срока. На старт от 180–190 тыс. net готов смотреть при сильной команде, свежем стеке и комфортном графике без ночных созвонов. Какая вилка заложена у вас на эту позицию?»"
  },
  {
    "id": "hr_q6",
    "track": "jp-senior",
    "tag": "SENIOR",
    "q": "6. «Почему вы считаете себя Senior?» (вопрос на грейд)",
    "a": "«Я отвечаю не только за свои задачи, а за результат компонента: проектирую решение с trade-off-ами и фиксирую его в ADR, довожу до продакшена, слежу за метриками и инцидентами, ревьюю и помогаю коллегам расти. Пример: [история STAR с цифрой результата — латентность, инциденты, сэкономленные часы].»"
  },
  {
    "id": "hr_q7",
    "track": "jp-senior",
    "tag": "STAR",
    "q": "7. «Расскажите о конфликте в команде / о своей ошибке»",
    "a": "Формат STAR, 2 минуты: Situation — коротко контекст; Task — твоя зона ответственности; Action — что сделал именно ты (разговор 1:1, данные вместо мнений, компромисс); Result — измеримый итог и что поменял в процессе. Не обвинять людей, показать выводы."
  },
  {
    "id": "hr_q8",
    "track": "jp-senior",
    "tag": "ЯПОНИЯ",
    "q": "8. «Почему Япония и почему наша компания?» (志望動機)",
    "a": "«Я целенаправленно готовлюсь к работе в Японии: учу японский (уровень JLPT [N], занимаюсь ежедневно) и строю долгосрочные планы здесь. В вашей компании меня привлекает [продукт / стек .NET / инженерная культура — конкретный факт из их блога или вакансии], и я могу быстро принести пользу в [конкретная область].» Ответ готовят и на японском."
  },
  {
    "id": "hr_q9",
    "track": "jp-senior",
    "tag": "ВИЛКА",
    "q": "9. Переговоры о зарплате в Японии (年収)",
    "a": "Заранее узнай рыночную вилку для .NET Senior в Токио по нескольким источникам и называй годовой доход (年収) диапазоном. Уточни состав: базовый оклад, бонусы (賞与), сверхурочные (みなし残業 включены или нет), транспорт и жильё. Не принимай оффер устно — проси письменные условия (労働条件通知書)."
  }
];

export const CAREER_TRAPS_20: readonly CareerTrap[] = [
  {
    "id": "tr_01",
    "cat": "ТЕХ",
    "text": "DI и IMiddleware: IMiddleware резолвится из DI на запрос (AddScoped), а convention-based — Singleton (Scoped DbContext только параметром InvokeAsync; в BackgroundService — через IServiceScopeFactory)."
  },
  {
    "id": "tr_02",
    "cat": "ТЕХ",
    "text": "EF Core IQueryable: Func<T,bool> вместо Expression<Func<T,bool>> выгружает таблицу в RAM; несколько Include по коллекциям → декартово произведение (Select / AsSplitQuery); read-only → AsNoTracking()."
  },
  {
    "id": "tr_03",
    "cat": "ТЕХ",
    "text": "Индексы PostgreSQL: B-Tree (A, B) не работает для одного B; LOWER(col) ломает обычный индекс; малая таблица/низкая селективность → планировщик выберет Seq Scan (проверяем EXPLAIN (ANALYZE, BUFFERS))."
  },
  {
    "id": "tr_04",
    "cat": "ТЕХ",
    "text": "Lost Update в Postgres: дефолтный Read Committed не спасает от гонки баланса → SELECT FOR UPDATE, атомарный UPDATE ... WHERE qty >= @n, оптимистично xmin или Repeatable Read + ретрай 40001."
  },
  {
    "id": "tr_05",
    "cat": "ТЕХ",
    "text": "async void и ThreadPool Starvation: необработанное исключение в async void роняет процесс; .Result/.Wait() поверх I/O забивает пул потоков → каскадный рост задержек при низком CPU."
  },
  {
    "id": "tr_06",
    "cat": "ТЕХ",
    "text": "GetHashCode() => 0 на Live Code Review: превращает Dictionary из O(1) в O(n); мутация поля ключа после вставки делает элемент ненайденным."
  },
  {
    "id": "tr_07",
    "cat": "ТЕХ",
    "text": "HttpClient и Polly: using new HttpClient() на запрос → TIME_WAIT / Socket Exhaustion (нужен IHttpClientFactory / PooledConnectionLifetime); ретраи Polly на POST без Idempotency-Key плодят дубли."
  },
  {
    "id": "tr_08",
    "cat": "ТЕХ",
    "text": "Redis и HybridCache Stampede: HybridCache (.NET 9/10) защищает от stampede только внутри L1 одного инстанса! На нескольких репликах нужны TTL jittering или распределённый lock (SET NX PX)."
  },
  {
    "id": "tr_09",
    "cat": "ТЕХ",
    "text": "Outbox, RabbitMQ vs Kafka: брокер = at-least-once → обязателен идемпотентный консьюмер (Inbox / UNIQUE MessageId в одной транзакции). RabbitMQ = умный роутинг и удаление после ACK; Kafka = лог с партициями, оффсетами и реплеем."
  },
  {
    "id": "tr_10",
    "cat": "ТЕХ",
    "text": "CancellationToken: непроброшенный HttpContext.RequestAborted до EF Core / Dapper / HttpClient оставляет тяжёлый SQL висеть в БД после закрытия вкладки клиентом."
  },
  {
    "id": "tr_11",
    "cat": "ТЕХ",
    "text": "Деньги, время и edge cases (ИИ-баги): деньги строго decimal (не double), проверка <= 0 / null / пустого массива, время через DateTimeOffset.UtcNow / TimeProvider."
  },
  {
    "id": "tr_12",
    "cat": "ТЕХ",
    "text": "Zero-Downtime Migrations: прямой DROP/RENAME COLUMN ломает старые поды при rolling update → паттерн Expand & Contract (добавить → двойная запись → переключить чтение → удалить в следующем релизе)."
  },
  {
    "id": "tr_13",
    "cat": "CR",
    "text": "Live Code Review — сначала контекст: прежде чем искать баги, спроси «Какая бизнес-критичность, ожидаемый RPS и допустимы ли дубли?» — отличает практика от ИИ-читера."
  },
  {
    "id": "tr_14",
    "cat": "CR",
    "text": "Live Code Review — пирамида критичности: (1) потеря данных, деньги, безопасность → (2) гонки, утечки, N+1, блокировки → (3) отказоустойчивость/логи → (4) нейминг в самом конце."
  },
  {
    "id": "tr_15",
    "cat": "ПОВЕД",
    "text": "Думать вслух с первой секунды: молчаливые 20-сек паузы со взглядом вбок, после которых появляется готовый код, мгновенно считываются как Cluely / Interview Coder."
  },
  {
    "id": "tr_16",
    "cat": "ПОВЕД",
    "text": "Уточнять регламент по ИИ заранее: спокойно спроси перед практикой, разрешены ли Microsoft Learn, локальный запуск или ИИ — правила у компаний в 2026 противоположны."
  },
  {
    "id": "tr_17",
    "cat": "SD",
    "text": "System Design — не начинать с Kafka и Redis: первые 5 минут фиксируй DAU/RPS, чтение/запись, p99, объём данных и допустимость потери событий."
  },
  {
    "id": "tr_18",
    "cat": "CODE",
    "text": "Live Coding — запуск ≠ финиш: после рабочего кода сам назови O(t)/O(m) и предложи 2–3 ломающих тест-кейса (пустой вход, переполнение, гонка, дубли)."
  },
  {
    "id": "tr_19",
    "cat": "АФРОД",
    "text": "Не выдумывать при незнании (защита от фейк-технологии): «В продакшене с этим не сталкивался; если рассуждать от базовых принципов, я бы проверил…»."
  },
  {
    "id": "tr_20",
    "cat": "ФИНАЛ",
    "text": "Всегда задавать 2–3 инженерных вопроса в конце: цикл релизов и миграций БД, главный техдолг на полгода и как устроено асинхронное код-ревью."
  }
];

export const CAREER_WHY_10: readonly CareerWhyItem[] = [
  {
    "id": "why_01",
    "tag": ".NET 10",
    "q": "01. Вы перевели сервисы с .NET 8 на .NET 10 во 2–3 кв. 2026. Зачем торопились и с какими breaking changes столкнулись?",
    "a": "Поддержка .NET 8 и .NET 9 заканчивалась 10.11.2026 — уходить в зиму без патчей безопасности не хотели. Реальные грабли при переходе:\n1) Ушли со Swashbuckle на Microsoft.AspNetCore.OpenApi — в .NET 10 он по умолчанию генерит OpenAPI 3.1, проверили кодогенераторы клиентов и временно закрепили 3.0.\n2) В EF Core 10 изменилась трансляция параметризованных коллекций (Contains) на множество скалярных параметров — гоняли нагрузку на стейджинге (лимит 65 535 параметров и пересборка планов Postgres) + обновили пару динамических вызовов ExecuteUpdateAsync (переход от expression tree к обычной лямбде).\n3) dotnet restore стал аудитить транзитивные пакеты, а рантайм убрал дефолтный обработчик SIGTERM — перепроверили graceful shutdown в Docker."
  },
  {
    "id": "why_02",
    "tag": "ОЧЕРЕДИ",
    "q": "02. Почему зафиксировали MassTransit 8.5 вместо v9? И почему RabbitMQ, а не Kafka?",
    "a": "В Q1 2026 MassTransit v9 перешёл на платную коммерческую лицензию Massient, а ветка 8.5 осталась под Apache 2.0 с патчами безопасности и нормально работает на .NET 10 — закрепили 8.5.x в централизованном управлении пакетами.\nRabbitMQ взяли, потому что на 30–120 msg/s нам нужны рабочие очереди с маршрутизацией через exchange, ACK отдельных сообщений и отложенные ретраи, а не распределённый лог с реплеем и партициями как в Kafka. Содержать кластер Kafka под такую нагрузку — лишний инфраструктурный оверхед."
  },
  {
    "id": "why_03",
    "tag": "DAPPER / SQL",
    "q": "03. Отчёт ускорился с 4,2 с до 320 мс. Что показал EXPLAIN ANALYZE и почему Dapper вместо оптимизации EF Core?",
    "a": "Увидели по трейсам OpenTelemetry в утреннюю волну. EXPLAIN (ANALYZE, BUFFERS) показал: (1) N+1 в цикле по партиям в EF Core; (2) Seq Scan по stock_movements (~40 млн строк) + тяжёлый Sort на диске из-за неверного порядка колонок индекса.\nВ отчёте были оконные функции, условная агрегация и многоступенчатый CTE — ORM-SQL плохо читался и ломался. Вынесли read-запрос в параметризованный Dapper + добавили покрывающий индекс (warehouse_id, created_at DESC) INCLUDE (sku_id, qty_delta, movement_type) через CONCURRENTLY. Компромисс (ручной SQL при смене схемы) прикрыли интеграционным тестом на Testcontainers."
  },
  {
    "id": "why_04",
    "tag": "REDIS",
    "q": "04. Кэшируете остатки в Redis по Cache-Aside с TTL jitter. Как не продать несуществующий товар и почему одного jitter мало от stampede?",
    "a": "Строго разделили чтение и запись: Redis отдаёт каталог SKU и обзорные остатки для поиска и маркетплейсов (лаг 1–2 с допустим), а любое фактическое списание/резерв всегда проверяется транзакционно в PostgreSQL по cell_balances с оптимистичной блокировкой по xmin/версии. При StockMoved ключ удаляется (delete-on-write).\nПо stampede: TTL jitter разносит протухание разных ключей, но не спасает, если один горячий ключ уже истёк и в него одновременно прилетело 50 запросов. Поверх добавили внутрипроцессный singleflight (ConcurrentDictionary<string, Lazy<Task>> с очисткой в finally), а на .NET 10 наметили переезд на HybridCache."
  },
  {
    "id": "why_05",
    "tag": "OUTBOX",
    "q": "05. Чем Bus Outbox отличается от Consumer Outbox в MassTransit + Postgres и какие проблемы с таблицей OutboxMessage в проде?",
    "a": "Без Outbox ловится dual write (БД закоммитилась, сеть до RabbitMQ моргнула — событие пропало).\n• В HTTP-хендлерах: UseBusOutbox() пишет в OutboxMessage в одной транзакции с SaveChangesAsync(), фоновый сервис доставки отправляет в брокер через OutboxState.\n• В консьюмерах: Consumer Outbox (InboxState + OutboxMessage) гасит неизбежные дубли at-least-once по MessageId (DuplicateDetectionWindow), а в ERP дополнительно шлём бизнес-ключ идемпотентности.\nВ Postgres частые INSERT+DELETE в OutboxMessage быстро плодят dead tuples — следили за агрессивным autovacuum на таблице и не ставили QueryDelay < 1–2 с."
  },
  {
    "id": "why_06",
    "tag": "POLLY v8",
    "q": "06. В каком порядке собирали Timeout, Retry и Circuit Breaker в Polly v8 и как избегали дублей в ERP?",
    "a": "Снаружи внутрь (как в Microsoft.Extensions.Http.Resilience): TotalRequestTimeout → Retry (exponential backoff + jitter, строго на транзиентные 5xx / 408 / 429 / сеть, никогда на 400/401/403/404) → CircuitBreaker → AttemptTimeout на попытку. Так размыкатель видит каждый фейл попытки и быстро рубит запросы при падении ERP.\nОт дублей при обрыве ответа после обработки: на входящих POST с ТСД фиксируем Idempotency-Key с уникальным индексом, а в ERP передаём стабильный movement_id для дедупликации проводки."
  },
  {
    "id": "why_07",
    "tag": "МИГРАЦИИ",
    "q": "07. Что сломается в проде Postgres от обычного ALTER TABLE ADD CONSTRAINT или RENAME COLUMN вместо Expand & Contract?",
    "a": "Две аварии:\n1) Блокировки: ADD CONSTRAINT без NOT VALID берёт ACCESS EXCLUSIVE на время полного скана ~40 млн строк. Даже быстрый DDL, встав за одним долгим отчётом (ACCESS SHARE), ставит в очередь все SELECT/INSERT позади себя. Лечение: SET lock_timeout = '3s', ADD CONSTRAINT ... NOT VALID (мгновенно) → отдельно VALIDATE CONSTRAINT (SHARE UPDATE EXCLUSIVE, не мешает чтению/записи).\n2) Совместимость: при rolling update старые поды упадут с column does not exist. Поэтому: Expand (новая колонка + двойная запись + батч-бэкфилл) → Migrate (переключить чтение) → Contract (удалить старую в след. релизе)."
  },
  {
    "id": "why_08",
    "tag": "ТЕСТЫ",
    "q": "08. Зачем Testcontainers с PostgreSQL в GitHub Actions вместо InMemory/SQLite и как удержать быстрый CI?",
    "a": "InMemory и SQLite не проверяют реальную семантику Postgres: сырой SQL в Dapper, составные уникальные индексы, блокировки, xmin и таблицы MassTransit Outbox. После бага с SQL, который прошёл моки и всплыл на стейджинге, критичные сценарии перевели на Testcontainers.PostgreSql.\nЧтобы CI не полз 20 минут: один контейнер на коллекцию через ICollectionFixture + IAsyncLifetime, миграции накатываются 1 раз при старте, а очистка между тестами — библиотекой Respawn за миллисекунды (весь прогон ~2,5–3 мин) + параллельные джобы unit/integration."
  },
  {
    "id": "why_09",
    "tag": "JWT / AUTH",
    "q": "09. Как при stateless JWT + RBAC отзывали доступ уволенного кладовщика до истечения access-токена?",
    "a": "Access-токен жил 10–15 мин, refresh хранился в БД с ротацией. Чтобы не ждать 15 мин при блокировке сотрудника или смене склада, поставили после UseAuthentication() кастомный IMiddleware (со Scoped-зависимостями): он читал sid/jti и warehouse_id, проверял короткий blacklist отозванных сессий в Redis (с TTL = остаток жизни access-токена) и сверял право работы с конкретным складом. Компромисс — 1 быстрый запрос к Redis (<1 мс), на 120–145 RPS незаметно."
  },
  {
    "id": "why_10",
    "tag": "EF CORE",
    "q": "10. В первом проекте (CRM) ускорили поиск заявок с 1,6 с до 380 мс: как поймали лишнюю материализацию LINQ и выбрали порядок колонок индекса?",
    "a": "Включили log_min_duration_statement в Postgres и сверили сгенерированный SQL с репозиторием: базовый метод дергал .ToListAsync() ДО фильтров по дате и ответственному (в память тянулись десятки тысяч сущностей + ChangeTracker), а Count() гонял отдельный тяжёлый запрос.\nПеревели строго на IQueryable + AsNoTracking() + Select в плоский DTO на уровне SQL. Составной B-Tree индекс сделали под паттерн операторов: точные равенства первыми (branch_id, status), а последней колонкой created_at DESC под ORDER BY ... LIMIT 50 — Postgres отдал первую страницу через Index Scan без сортировки в памяти."
  }
];

export const defaultLegendPassport: LegendPassport = {
  "arch": "Одна распределённая команда разработки (B2B / e-commerce, NDA), внутренний рост с мая 2024:\n• Этап 2 — Middle (WMS e-commerce, фев 2025 – н.в.): 3 сервиса на .NET 10 LTS (перевод с .NET 8 во 2–3 кв. 2026) за reverse proxy — Inventory Service (SKU ~120к, ячейки ~40к, остатки, отчёты), Receiving & Picking (приёмка/сборка/волны с Idempotency-Key), ERP Sync Worker (Polly v8). PostgreSQL 16→17 (схемы inventory/operations/integration: cell_balances с xmin, stock_movements ~40 млн, OutboxMessage/InboxState; запись EF Core, отчёты Dapper). Redis (Cache-Aside + TTL jitter + blacklist sid). RabbitMQ + MassTransit 8.5 (Apache 2.0, Bus/Consumer Outbox). Serilog + OpenTelemetry.\n• Этап 1 — Junior part-time (B2B CRM, май 2024 – янв 2025): модульный монолит .NET 8 + PostgreSQL 16 (clients, tickets, ticket_history, operators), фоновая отправка уведомлений и вебхуков через BackgroundService (PeriodicTimer) + IHttpClientFactory с базовыми ретраями (БЕЗ брокера и Outbox).",
  "inc": "Пн ~08:15, утренняя волна отгрузок (WMS): p95 чтения остатков/SKU подскочил со 120 мс до 8,5 с, посыпались 500/503, ТСД на 2 складах отвалились, в Serilog — Npgsql «The connection pool has been exhausted» (все 100 коннектов забиты однотипными SELECT). В Redis INFO stats cache hit ratio рухнул с ~91% до 14%.\nПричина: вечерний импорт ~45к SKU залил ключи с жёстким одинаковым TTL 10 мин → синхронный cache stampede + retry storm от ТСД/воркера.\nБыстрый фикс (~6 мин): пауза выгрузки стоков (−40% read) + прогрев горячих SKU.\nСистемно: TTL jitter (+0..90с), singleflight (ConcurrentDictionary<string, Lazy<Task>>), Polly v8 backoff+jitter+CB, алерты Redis <70% и Npgsql >80%.",
  "cicd": "GitHub Flow: защищённый main + ветки feat/fix на 1–3 дня. Мерж по PR после CI и ≥1 аппрува (2 аппрува + техлид на миграции БД и контракты).\nGitHub Actions: dotnet build --warnaserror, unit xUnit + интеграционные Testcontainers.PostgreSql (1 контейнер на коллекцию через ICollectionFixture + IAsyncLifetime, сброс через Respawn, ~2,5–3 мин). Multi-stage Docker (.NET 10 Linux) → auto-staging → prod 2–3 раза/нед после smoke QA.\nМиграции: отдельной джобой до деплоя (НЕ в Program.cs), SET lock_timeout = '3s', Expand & Contract (NOT VALID + VALIDATE CONSTRAINT, CREATE INDEX CONCURRENTLY).",
  "load": "• Этап 2 (WMS, фев 2025 – н.в.): 3 фулфилмент-центра, ~165 ТСД в смену + ~40 веб-операторов; 35–45 RPS ср / 120–145 RPS пик; PostgreSQL ~65–75 ГБ (stock_movements ~40 млн строк ~19–20 ГБ, skus ~120к, storage_cells ~40к); Redis ~200–350 МБ; RabbitMQ 25–35 / до 120 msg/s. Команда: 4 BE (.NET), 1 FE, 2 QA, 1 SA/PM, DevOps (shared).\n• Этап 1 (B2B CRM, май 2024 – янв 2025): ~120 операторов, 10–15 / пик 35 RPS; PostgreSQL ~28 ГБ (tickets ~1,4 млн, ticket_history ~5 млн); без брокера (HTTP-вебхуки из BackgroundService). Команда: техлид, 2 BE (я part-time), 1 FE, 1 QA.",
  "trick": "• ЭТК пустая: НИКОГДА не говорить «обычный РФ ГПХ» (ЕФС-1 идёт в СФР на след. день) и не ссылаться на НПД за даты без статуса на npd.nalog.ru/check-status/. Ответ: одна распределённая проектная команда под NDA без РФ-юрлица; если НПД открыт, называть только реальную дату с npd.nalog.ru/check-status/ (бонус 10 000 ₽ по НПД применим лишь пока он не израсходован). Цель — белый штат ТК РФ.\n• [Легенда «Мира А» для РФ-найма] Возраст 18 лет / старт май 2024: писал на C# со школы, перед колледжем через знакомых зашёл на part-time 20–25ч/нед (B2B CRM: баги/тесты/ручки), после 1-го семестра оформил свободное посещение СПО (09.02.07, 2024–2028), и внутри той же команды с фев 2025 перевели на фултайм 40ч/нед на основной WMS-проект (12–20 ВЛД / 05–13 МСК). ([Мир Б]: в реальном треке ИУП оформляется по справке с работы в Этапе 03, апр–июл 2027.)\n• Нет ссылок на прод и пет-проектов: закрытые внутренние B2B/WMS системы под NDA, публичные петы при 40ч + учёбе не веду — уровень подтверждаю на Live Code Review."
};

export const defaultTechGaps: readonly TechGapSeed[] = [
  { id: 'g1', text: 'IMiddleware vs convention-based middleware (Scoped vs Singleton)', done: false },
  { id: 'g2', text: 'PostgreSQL EXPLAIN (ANALYZE, BUFFERS) и составные индексы', done: false },
  { id: 'g3', text: 'Transactional Outbox (MassTransit + RabbitMQ) и идемпотентность', done: false }
];

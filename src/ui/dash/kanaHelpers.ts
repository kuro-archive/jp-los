import {
  HIRAGANA_SEED,
  KATAKANA_SEED,
  type KanaEntry,
  type KanaScript,
} from '../../data/kana';
import type { PracticeCharStat } from './practiceEval';

export type KanaQuizMode = 'char-to-sound' | 'sound-to-char';

export interface KanaRowGroup {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly variant: 'basic' | 'dakuten';
  /** 5 слотов по колонкам годзюона: a, i, u, e, o (null для пустых позиций в рядах や и わ). */
  readonly cells: readonly (KanaEntry | null)[];
  readonly entries: readonly KanaEntry[];
}

export interface KanaMasterySummary {
  readonly hiragana: number;
  readonly hiraganaTotal: number;
  readonly katakana: number;
  readonly katakanaTotal: number;
  readonly total: number;
  readonly totalBasic: number;
}

export interface KanaQuizOption {
  readonly id: string;
  readonly char: string;
  readonly romaji: string;
  readonly ru: string;
  readonly isCorrect: boolean;
}

export interface KanaQuizQuestion {
  readonly target: KanaEntry;
  readonly ru: string;
  readonly options: readonly KanaQuizOption[];
}

export interface KanaLookalikeGroup {
  readonly script: KanaScript;
  readonly title: string;
  readonly tip: string;
  readonly chars: readonly string[];
}

export interface KanaAssociation {
  readonly keyword: string;
  readonly visual: string;
  readonly exampleJa: string;
  readonly exampleReading: string;
  readonly exampleRu: string;
}

/** Практическое русское чтение (система Поливанова с подсказками) для каждого ромадзи каны. */
export const KANA_RU_MAP: Readonly<Record<string, string>> = {
  a: 'а',
  i: 'и',
  u: 'у',
  e: 'э',
  o: 'о',
  ka: 'ка',
  ki: 'ки',
  ku: 'ку',
  ke: 'кэ',
  ko: 'ко',
  sa: 'са',
  shi: 'си',
  su: 'су',
  se: 'сэ',
  so: 'со',
  ta: 'та',
  chi: 'ти',
  tsu: 'цу',
  te: 'тэ',
  to: 'то',
  na: 'на',
  ni: 'ни',
  nu: 'ну',
  ne: 'нэ',
  no: 'но',
  ha: 'ха',
  hi: 'хи',
  fu: 'фу',
  he: 'хэ',
  ho: 'хо',
  ma: 'ма',
  mi: 'ми',
  mu: 'му',
  me: 'мэ',
  mo: 'мо',
  ya: 'я',
  yu: 'ю',
  yo: 'ё',
  ra: 'ра',
  ri: 'ри',
  ru: 'ру',
  re: 'рэ',
  ro: 'ро',
  wa: 'ва',
  wo: 'о (частица)',
  n: 'н',
  ga: 'га',
  gi: 'ги',
  gu: 'гу',
  ge: 'гэ',
  go: 'го',
  za: 'дза',
  ji: 'дзи',
  zu: 'дзу',
  ze: 'дзэ',
  zo: 'дзо',
  da: 'да',
  de: 'дэ',
  do: 'до',
  ba: 'ба',
  bi: 'би',
  bu: 'бу',
  be: 'бэ',
  bo: 'бо',
  pa: 'па',
  pi: 'пи',
  pu: 'пу',
  pe: 'пэ',
  po: 'по',
};

type RawAssociation = readonly [string, string, string, string, string];

/** Полный словарь визуально-фонетических ассоциаций для всех 46 базовых знаков Хираганы и 46 знаков Катаканы. */
const RAW_ASSOCIATIONS: Readonly<Record<string, RawAssociation>> = {
  // ── ХИРАГАНА (46) ──
  あ: ['А-нтенна с буквой «А»', 'Внутри петли внизу спрятана буква «А», а сверху крест-антенна — «А».', 'あめ', 'амэ', 'дождь'],
  い: ['Две палочки «И»', 'Две вертикальные дуги рядом, как два столбика русской буквы «И» (левый длиннее).', 'いぬ', 'ину', 'собака'],
  う: ['У-хо', 'Выглядит точь-в-точь как ухо в профиль с точкой сверху — «У-хо».', 'うみ', 'уми', 'море'],
  え: ['Э-нергичный бегун', 'Фигурка человека в движении с причёской сверху — кричит «Э-эй!».', 'えき', 'эки', 'станция'],
  お: ['О-бруч и точка', 'Снизу круглый обруч «О», сверху черта и отдельная точка справа — «О!».', 'おちゃ', 'отя', 'чай'],

  か: ['КА-тана рубит палку', 'Изогнутый клинок режет вертикальную палку, справа отлетает щепка — «КА!».', 'かさ', 'каса', 'зонт'],
  き: ['КИ-сть / старинный ключ', 'Похож на резной ключ (англ. key — «ки») с двумя зубцами сверху и ручкой внизу.', 'きた', 'кита', 'север'],
  く: ['КУ-кушкин клюв', 'Острый клюв птицы, открытый влево, будто она кричит «КУ-ку».', 'くも', 'кумо', 'облако'],
  け: ['КЭ-г (бочка)', 'Вертикальная стенка слева и буква «Т» справа — контур деревянной бочки «КЭ-г».', 'けさ', 'кэса', 'сегодня утром'],
  こ: ['КО-лыбель / две рыбки', 'Две короткие дуги друг под другом, как две рыбки кои — «КО».', 'こえ', 'коэ', 'голос'],

  さ: ['СА-мурай с одной перекладиной', 'Похож на き (ключ), но сверху только одна перекладина, как гарда меча — «СА».', 'さかな', 'сакана', 'рыба'],
  し: ['СИ-льный рыболовный крючок', 'Длинный гладкий крючок, загнутый вправо — «СИ».', 'しろ', 'сиро', 'белый / замок'],
  す: ['СУ-пер-спираль', 'Сверху перекладина, а вниз спускается нитка со спиральной петлёй — «СУ».', 'すし', 'суси', 'суши'],
  せ: ['СЭ-нсей говорит', 'Похож на открытый рот в профиль с зубом внутри — произносит «СЭ».', 'せかい', 'сэкай', 'мир'],
  そ: ['СО-строченный зигзаг', 'Зигзаг строчки на швейной машинке сверху вниз — «СО».', 'そら', 'сора', 'небо'],

  た: ['ТА-бличка «ta»', 'Слева латинская «t», справа маленькое «ко» — вместе складывается слог «ТА».', 'たべる', 'табэру', 'есть'],
  ち: ['ТИ-гр в цифре 5', 'Выглядит почти как цифра 5 (или чирлидер с помпоном) — «ТИ / чи».', 'ちず', 'тидзу', 'карта'],
  つ: ['ЦУ-нами', 'Большая загнутая волна цунами, накрывающая берег — «ЦУ».', 'つき', 'цуки', 'луна'],
  て: ['ТЭ-хнический крюк / хвост', 'Горизонталь и плавный изгиб вниз, как хвост собаки — «ТЭ».', 'てがみ', 'тэгами', 'письмо'],
  と: ['ТО-рчащая заноза', 'Вертикальный палец (или носок) с воткнутой в бок занозой — «ТО».', 'とり', 'тори', 'птица'],

  な: ['НА-божный узел', 'Слева крестик «t», справа точка и маленький узелок внизу — «НА».', 'なつ', 'нацу', 'лето'],
  に: ['НИ-ть в колене', 'Слева вертикаль (колено), справа две короткие дуги (как こ) — «НИ».', 'にほん', 'нихон', 'Япония'],
  ぬ: ['НУ-длз (лапша с петлёй)', 'Как め, но на кончике хвоста есть маленькая петелька из лапши — «НУ».', 'ぬの', 'нуно', 'ткань'],
  ね: ['НЭ-ко (кошка с хвостом)', 'Вертикальный столб, за который прячется кошка с закрученным хвостом — «НЭ».', 'ねこ', 'нэко', 'кошка'],
  の: ['НО-та / знак «NO»', 'Один плавный круглый завиток, как перечёркнутый знак запрета «NO» — «НО».', 'のむ', 'ному', 'пить'],

  は: ['ХА-та (как буква h)', 'Вертикаль слева, перекладина и петля внизу справа — напоминает «h» → «ХА».', 'はな', 'хана', 'цветок'],
  ひ: ['ХИ-трая улыбка', 'Широкая подковообразная ухмылка от уха до уха — «ХИ-хи».', 'ひと', 'хито', 'человек'],
  ふ: ['ФУ-дзияма', 'Силуэт горы Фудзи с тремя облачками вокруг вершины — «ФУ».', 'ふゆ', 'фую', 'зима'],
  へ: ['ХЭ-лм (острая вершина)', 'Простой горный склон, одинаковый и в хирагане, и в катакане — «ХЭ».', 'へや', 'хэя', 'комната'],
  ほ: ['ХО-ровод с шапочкой', 'Как は, но две перекладины и «шляпка» сверху (не вылезает выше) — «ХО».', 'ほし', 'хоси', 'звезда'],

  ま: ['МА-чта с двумя реями', 'Две горизонтальные реи на вертикальной мачте с петлёй внизу — «МА».', 'まち', 'мати', 'город'],
  み: ['МИ-нута 21', 'Похож на написанные слитно цифры «2» и «1» — «МИ».', 'みず', 'мидзу', 'вода'],
  む: ['МУ-у (морда коровы)', 'Вытянутая морда коровы с закрученным рогом и точкой справа — «МУ».', 'むし', 'муси', 'насекомое'],
  め: ['МЭ-рцающий глаз', 'Пересечение двух дуг, похожее на миндалевидный глаз (без петельки, в отличие от ぬ) — «МЭ».', 'めがね', 'мэганэ', 'очки'],
  も: ['МО-щный крюк с червяками', 'Крючок し, на который насадили сразу два червяка (больше — more!) — «МО».', 'もり', 'мори', 'лес'],

  や: ['Я-к с рогами', 'Голова яка с торчащим рогом и длинной мордой вниз — «Я».', 'やま', 'яма', 'гора'],
  ゆ: ['Ю-ркая рыбка', 'Силуэт круглой рыбки с плавником, плывущей влево — «Ю».', 'ゆき', 'юки', 'снег'],
  よ: ['Ё-жик / танцор на шпагате', 'Перекладина-рука, вертикаль и петля внизу — «Ё».', 'よる', 'ёру', 'ночь'],

  ら: ['РА-достная пятёрка с крышкой', 'Верхняя черта как кепка, а снизу округлая «5» — «РА».', 'らいねん', 'райнэн', 'следующий год'],
  り: ['РИ-тм (два стебля)', 'Два тонких стебля тростника рядом, правый спускается ниже — «РИ».', 'りんご', 'ринго', 'яблоко'],
  る: ['РУ-бин в петле', 'Как цифра «3», но внизу закручивает петлю, пряча внутри рубин — «РУ».', 'るす', 'русу', 'отсутствие дома'],
  れ: ['РЭ-зкий хвост наружу', 'Как ね (кошка), но хвост не сворачивается в петлю, а резко уходит вправо — «РЭ».', 'れきし', 'рэкиси', 'история'],
  ろ: ['РО-вная тройка', 'Как る, но без петли внизу — просто открытая цифра «3» → «РО».', 'ろく', 'року', 'шесть'],

  わ: ['ВА-за с округлым боком', 'Как れ и ね, но справа мягкая круглая дуга без петель и изломов — «ВА».', 'わたし', 'ватаси', 'я'],
  を: ['О-собенная частица', 'Человечек перепрыгивает через кружок «о». В словах почти не бывает — только частица «О».', 'みずをのむ', 'мидзу о ному', 'пить воду'],
  ん: ['Н-осовой звук «n»', 'Выглядит почти как рукописная латинская «n» — всегда носовое «Н».', 'にほん', 'нихон', 'Япония'],

  // ── КАТАКАНА (46) ──
  ア: ['А-кулий топор', 'Угловатый топор (англ. axe) с острым лезвием сверху и рукоятью вниз — «А».', 'アニメ', 'анимэ', 'аниме'],
  イ: ['И-гл / мольберт', 'Две резкие черты, как стоящий боком мольберт (easel) — «И».', 'インターネット', 'инта:нэтто', 'интернет'],
  ウ: ['У-гловатое ухо', 'Прямая геометрическая версия хираганы う — «У».', 'ウイルス', 'уирусу', 'вирус'],
  エ: ['Э-стакада / балка', 'Инженерная двутавровая балка (две горизонтали и стойка посередине) — «Э».', 'エンジニア', 'эндзиниа', 'инженер'],
  オ: ['О-перный певец', 'Фигурка со звездой-руками, будто певец в прыжке на сцене — «О!».', 'オフィス', 'офису', 'офис'],

  カ: ['КА-тана без щепки', 'Точно такой же, как хирагана か, только острый и без правой точки — «КА».', 'カメラ', 'камэра', 'камера'],
  キ: ['КИ-рка / ключ', 'Та же верхняя часть ключа き (две перекладины на стержне), без нижней петли — «КИ».', 'キーボード', 'ки:бо:до', 'клавиатура'],
  ク: ['КУ-сок / клюв сверху', 'Загнутый клин, как остриё крыла или угол кувшина — «КУ».', 'クラウド', 'кураудо', 'облако (cloud)'],
  ケ: ['КЭ-ш (буква K)', 'Повёрнутая и раскрытая латинская буква «K» — «КЭ».', 'ケーキ', 'кэ:ки', 'торт'],
  コ: ['КО-робка (угол)', 'Три стороны квадратной коробки, открытой слева — «КО».', 'コーヒー', 'ко:хи:', 'кофе'],

  サ: ['СА-рай / ограда', 'Горизонтальная балка и два столба, правый чуть длиннее и гнётся — «СА».', 'サーバー', 'са:ба:', 'сервер'],
  シ: ['СИ-яющая улыбка ВВЕРХ', 'Две точки стоят друг над другом, а длинная черта идёт СНИЗУ ВВЕРХ — «СИ».', 'システム', 'сисутэму', 'система'],
  ス: ['СУ-пер-лыжник', 'Склон трамплина и отталкивающаяся нога лыжника — «СУ».', 'スマホ', 'сумахо', 'смартфон'],
  セ: ['СЭ-дло (угловатое せ)', 'Резкая версия хираганы せ: одна горизонталь и угловатая чаша — «СЭ».', 'セキュリティ', 'сэкюрити', 'безопасность'],
  ソ: ['СО-сулька СВЕРХУ ВНИЗ', 'Одна капля сверху и длинная черта СВЕРХУ ВНИЗ (в отличие от ン) — «СО».', 'ソフト', 'софуто', 'софт'],

  タ: ['ТА-бличка с чертой', 'Как ク (клюв), но внутри есть поперечная черта, как бирка — «ТА».', 'タスク', 'тасуку', 'задача'],
  チ: ['ТИ-р / чирлидер', 'Стойка и горизонталь, напоминает перевёрнутую «5» или хирагану ち — «ТИ».', 'チーム', 'ти:му', 'команда'],
  ツ: ['ЦУ-нами СВЕРХУ ВНИЗ', 'Две капли рядом горизонтально и черта СВЕРХУ ВНИЗ (как дождь, в отличие от シ) — «ЦУ».', 'ツール', 'цу:ру', 'инструмент'],
  テ: ['ТЭ-лефонный столб', 'Две перекладины сверху и стойка вниз — классическая опора ЛЭП — «ТЭ».', 'テスト', 'тэсуто', 'тест'],
  ト: ['ТО-темный столб', 'Прямой столб с одной веткой вправо — как тотем — «ТО».', 'トイレ', 'тойрэ', 'туалет'],

  ナ: ['НА-рвал / крестик', 'Простой крест с мягко загнутой вниз ножкой — «НА».', 'ナイフ', 'найфу', 'нож'],
  ニ: ['НИ-тки (две полосы)', 'Две параллельные горизонтали — и число 2 (ни), и слог «НИ».', 'ニュース', 'ню:су', 'новости'],
  ヌ: ['НУ-длз на палочках', 'Угловатый сгиб ス, перечёркнутый палочкой для еды — «НУ».', 'ヌードル', 'ну:дору', 'лапша'],
  ネ: ['НЭ-боскрёб / вешалка', 'Шпиль сверху, козырёк и тренога вниз — устойчивая вешалка — «НЭ».', 'ネットワーク', 'нэттова:ку', 'сеть'],
  ノ: ['НО-ж (один взмах)', 'Одна косая черта справа-сверху вниз — быстрый взмах ножа — «НО».', 'ノート', 'но:то', 'тетрадь / ноутбук'],

  ハ: ['ХА-лат / два ската', 'Две расходящиеся черты, как крыша дома или распахнутый халат — «ХА».', 'ハード', 'ха:до', 'железо (hardware)'],
  ヒ: ['ХИ-трый сапожок', 'Латинская «L» с косой пряжкой — как сапожок с каблуком — «ХИ».', 'ヒント', 'хинто', 'подсказка'],
  フ: ['ФУ-ражка (козырёк)', 'Один острый угол — козырёк фуражки в профиль — «ФУ».', 'ファイル', 'файру', 'файл'],
  ヘ: ['ХЭ-лм (вершина горы)', 'Полный близнец хираганы へ — острый треугольный склон — «ХЭ».', 'ヘルプ', 'хэрупу', 'помощь'],
  ホ: ['ХО-лм с ёлкой', 'Крест с двумя «ветками» по бокам — ёлочка на холме — «ХО».', 'ホテル', 'хотэру', 'отель'],

  マ: ['МА-нта (скат)', 'Острый козырёк и короткий штрих снизу — силуэт ската манты — «МА».', 'マウス', 'маусу', 'мышь'],
  ミ: ['МИ-шень (три полосы)', 'Три наклонные параллельные полосы, как три царапины — «МИ».', 'ミス', 'мису', 'ошибка'],
  ム: ['МУ-равейник / нос коровы', 'Треугольник без левой стенки с подпоркой — нос коровы «МУ».', 'ムード', 'му:до', 'настроение'],
  メ: ['МЭ-ч крест-накрест', 'Длинный взмах ノ, перечёркнутый коротким штрихом, как скрещённый меч — «МЭ».', 'メール', 'мэ:ру', 'почта'],
  モ: ['МО-ст в два этажа', 'Угловатая версия хираганы も: две перекладины и крюк вправо — «МО».', 'モニター', 'монита:', 'монитор'],

  ヤ: ['Я-корь (угловатый や)', 'Точный острый двойник хираганы や, только без точки справа — «Я».', 'ヤフー', 'яху:', 'Yahoo'],
  ユ: ['Ю-ниорский перископ', 'Угловой крюк на плоском основании, как перископ подлодки (U-boat) — «Ю».', 'ユーザー', 'ю:дза:', 'пользователь'],
  ヨ: ['Ё-жик / расчёска «Е»', 'Перевёрнутая влево буква «Е» с тремя зубцами — «Ё».', 'ヨーロッパ', 'ё:роппа', 'Европа'],

  ラ: ['РА-кета под козырьком', 'Короткая крыша сверху и угол フ снизу — как ракета на старте — «РА».', 'ラーメン', 'ра:мэн', 'рамэн'],
  リ: ['РИ-тм (как хирагана り)', 'Две вертикальные палочки, правая длиннее и уходит влево — «РИ».', 'リスト', 'рисуто', 'список'],
  ル: ['РУ-ка и нога (корни)', 'Две опоры, расходящиеся в стороны, как корни дерева (roots) — «РУ».', 'ルール', 'ру:ру', 'правило'],
  レ: ['РЭ-льса / галочка', 'Одна резкая черта вниз и вверх вправо, как след от острого лезвия — «РЭ».', 'レベル', 'рэбэру', 'уровень'],
  ロ: ['РО-т (квадрат)', 'Ровный квадрат, как широко открытый рот (и кандзи 口 «рот») — «РО».', 'ログイン', 'рогуин', 'логин'],

  ワ: ['ВА-за / бокал без дна', 'Короткая стенка слева + угол フ — профиль широкой вазы — «ВА».', 'ワイン', 'ваин', 'вино'],
  ヲ: ['О-кно с перекладиной', 'Как フ, но внутри две горизонтальные перекладины — редкая частица «О».', 'ヲタク', 'отаку', 'отаку (стиль)'],
  ン: ['Н-аклонная улыбка ВВЕРХ', 'Одна точка слева и черта СНИЗУ ВВЕРХ (похожа на латинскую «n») — «Н».', 'コンビニ', 'комбини', 'круглосуточный'],
};

const DAKUTEN_BASE_MAP: Readonly<Record<string, { readonly base: string; readonly kind: 'dakuten' | 'handakuten'; readonly example: readonly [string, string, string] }>> = {
  が: { base: 'か', kind: 'dakuten', example: ['がっこう', 'гакко:', 'школа'] },
  ぎ: { base: 'き', kind: 'dakuten', example: ['ぎんこう', 'гинко:', 'банк'] },
  ぐ: { base: 'く', kind: 'dakuten', example: ['ぐあい', 'гуай', 'самочувствие'] },
  げ: { base: 'け', kind: 'dakuten', example: ['げんき', 'гэнки', 'бодрый'] },
  ご: { base: 'こ', kind: 'dakuten', example: ['ごはん', 'гохан', 'рис / еда'] },
  ざ: { base: 'さ', kind: 'dakuten', example: ['ざっし', 'дзасси', 'журнал'] },
  じ: { base: 'し', kind: 'dakuten', example: ['じかん', 'дзикан', 'время'] },
  ず: { base: 'す', kind: 'dakuten', example: ['みず', 'мидзу', 'вода'] },
  ぜ: { base: 'せ', kind: 'dakuten', example: ['ぜんぶ', 'дзэмбу', 'всё'] },
  ぞ: { base: 'そ', kind: 'dakuten', example: ['かぞく', 'кадзоку', 'семья'] },
  だ: { base: 'た', kind: 'dakuten', example: ['だいがく', 'дайгаку', 'университет'] },
  ぢ: { base: 'ち', kind: 'dakuten', example: ['はなぢ', 'ханадзи', 'редкое «дзи»'] },
  づ: { base: 'つ', kind: 'dakuten', example: ['つづく', 'цудзуку', 'продолжаться'] },
  で: { base: 'て', kind: 'dakuten', example: ['でんしゃ', 'дэнся', 'электричка'] },
  ど: { base: 'と', kind: 'dakuten', example: ['どこ', 'доко', 'где'] },
  ば: { base: 'は', kind: 'dakuten', example: ['ばしょ', 'басё', 'место'] },
  び: { base: 'ひ', kind: 'dakuten', example: ['びょういん', 'бё:ин', 'больница'] },
  ぶ: { base: 'ふ', kind: 'dakuten', example: ['ぶんか', 'бунка', 'культура'] },
  べ: { base: 'へ', kind: 'dakuten', example: ['べんきょう', 'бэнкё:', 'учёба'] },
  ぼ: { base: 'ほ', kind: 'dakuten', example: ['ぼく', 'боку', 'я (муж.)'] },
  ぱ: { base: 'は', kind: 'handakuten', example: ['ぱん', 'пан', 'хлеб'] },
  ぴ: { base: 'ひ', kind: 'handakuten', example: ['えんぴつ', 'эмпицу', 'карандаш'] },
  ぷ: { base: 'ふ', kind: 'handakuten', example: ['きっぷ', 'киппу', 'билет'] },
  ぺ: { base: 'へ', kind: 'handakuten', example: ['ぺん', 'пэн', 'ручка'] },
  ぽ: { base: 'ほ', kind: 'handakuten', example: ['さんぽ', 'сампо', 'прогулка'] },
  ガ: { base: 'カ', kind: 'dakuten', example: ['ガイド', 'гайдо', 'гайд'] },
  ギ: { base: 'キ', kind: 'dakuten', example: ['ギター', 'гита:', 'гитара'] },
  グ: { base: 'ク', kind: 'dakuten', example: ['グループ', 'гуру:пу', 'группа'] },
  ゲ: { base: 'ケ', kind: 'dakuten', example: ['ゲーム', 'гэ:му', 'игра'] },
  ゴ: { base: 'コ', kind: 'dakuten', example: ['ゴール', 'го:ру', 'цель'] },
  ザ: { base: 'サ', kind: 'dakuten', example: ['デザイン', 'дэдзайн', 'дизайн'] },
  ジ: { base: 'シ', kind: 'dakuten', example: ['ジュース', 'дзю:су', 'сок'] },
  ズ: { base: 'ス', kind: 'dakuten', example: ['サイズ', 'сайдзу', 'размер'] },
  ゼ: { base: 'セ', kind: 'dakuten', example: ['ゼロ', 'дзэро', 'ноль'] },
  ゾ: { base: 'ソ', kind: 'dakuten', example: ['ゾーン', 'дзо:н', 'зона'] },
  ダ: { base: 'タ', kind: 'dakuten', example: ['ダウンロード', 'даунро:до', 'скачать'] },
  ヂ: { base: 'チ', kind: 'dakuten', example: ['ヂ', 'дзи', 'редкое «дзи»'] },
  ヅ: { base: 'ツ', kind: 'dakuten', example: ['ヅ', 'дзу', 'редкое «дзу»'] },
  デ: { base: 'テ', kind: 'dakuten', example: ['データベース', 'дэ:табэ:су', 'база данных'] },
  ド: { base: 'ト', kind: 'dakuten', example: ['ドメイン', 'домэйн', 'домен'] },
  バ: { base: 'ハ', kind: 'dakuten', example: ['バグ', 'багу', 'баг'] },
  ビ: { base: 'ヒ', kind: 'dakuten', example: ['ビル', 'биру', 'здание'] },
  ブ: { base: 'フ', kind: 'dakuten', example: ['ブラウザ', 'бураудза', 'браузер'] },
  ベ: { base: 'ヘ', kind: 'dakuten', example: ['ベクトル', 'бэкутору', 'вектор'] },
  ボ: { base: 'ホ', kind: 'dakuten', example: ['ボタン', 'ботан', 'кнопка'] },
  パ: { base: 'ハ', kind: 'handakuten', example: ['パスワード', 'пасува:до', 'пароль'] },
  ピ: { base: 'ヒ', kind: 'handakuten', example: ['ピン', 'пин', 'пин'] },
  プ: { base: 'フ', kind: 'handakuten', example: ['プロジェクト', 'пуродзэкуто', 'проект'] },
  ペ: { base: 'ヘ', kind: 'handakuten', example: ['ページ', 'пэ:дзи', 'страница'] },
  ポ: { base: 'ホ', kind: 'handakuten', example: ['ポート', 'по:то', 'порт'] },
};

export const KANA_LOOKALIKE_GROUPS: readonly KanaLookalikeGroup[] = [
  {
    script: 'hiragana',
    title: 'Похожие знаки хираганы',
    tip: 'Смотри на хвостик справа: у ね и ぬ есть петля, у れ и め её нет, а у わ дуга мягкая.',
    chars: ['わ', 'れ', 'ね', 'ぬ', 'め', 'る', 'ろ'],
  },
  {
    script: 'katakana',
    title: 'Главные двойники катаканы',
    tip: 'シ/ン пишутся снизу вверх (улыбка смотрит вверх), а ツ/ソ — сверху вниз (как дождь).',
    chars: ['シ', 'ツ', 'ソ', 'ン'],
  },
];

const VOWEL_COLUMNS: readonly string[] = ['a', 'i', 'u', 'e', 'o'];

function resolveVowelSlot(entry: KanaEntry): number {
  if (entry.romaji === 'n') return 4;
  if (entry.romaji === 'wo') return 3;
  const last = entry.romaji.slice(-1);
  const idx = VOWEL_COLUMNS.indexOf(last);
  return idx >= 0 ? idx : 0;
}

export function getKanaRuReading(romaji: string): string {
  return KANA_RU_MAP[romaji] ?? romaji;
}

export function getKanaAssociation(entry: KanaEntry): KanaAssociation {
  const direct = RAW_ASSOCIATIONS[entry.char];
  if (direct && direct[0]) {
    return {
      keyword: direct[0],
      visual: direct[1],
      exampleJa: direct[2],
      exampleReading: direct[3],
      exampleRu: direct[4],
    };
  }

  const dak = DAKUTEN_BASE_MAP[entry.char];
  if (dak) {
    const baseAssoc = RAW_ASSOCIATIONS[dak.base];
    const ru = getKanaRuReading(entry.romaji);
    const markNote =
      dak.kind === 'handakuten'
        ? `Кружок ゜ (хандакутэн) превращает базовый знак ${dak.base} в глухой «${ru}».`
        : `Две чёрточки ゛ (дакутэн) озвончают базовый знак ${dak.base} в «${ru}».`;
    return {
      keyword: `${baseAssoc ? baseAssoc[0] : dak.base} + ${dak.kind === 'handakuten' ? 'кружок ゜' : 'кавычки ゛'} → «${ru}»`,
      visual: baseAssoc ? `${markNote} Образ основы: ${baseAssoc[1]}` : markNote,
      exampleJa: dak.example[0],
      exampleReading: dak.example[1],
      exampleRu: dak.example[2],
    };
  }

  const ru = getKanaRuReading(entry.romaji);
  const peer = findPeerKana(entry);
  return {
    keyword: `Слог «${ru}» (${entry.romaji})`,
    visual: peer
      ? `Пара в другой азбуке: ${peer.char} (${entry.romaji}).`
      : `Слог «${ru}» (${entry.romaji}).`,
    exampleJa: entry.char,
    exampleReading: ru,
    exampleRu: entry.romaji,
  };
}

export function getKanaMnemonic(entry: KanaEntry): string {
  const assoc = getKanaAssociation(entry);
  return `${assoc.keyword} — ${assoc.visual}`;
}

export function findPeerKana(entry: KanaEntry): KanaEntry | undefined {
  const targetList = entry.script === 'hiragana' ? KATAKANA_SEED : HIRAGANA_SEED;
  const idx = (entry.script === 'hiragana' ? HIRAGANA_SEED : KATAKANA_SEED).findIndex(
    (k) => k.char === entry.char,
  );
  if (idx >= 0 && targetList[idx]?.romaji === entry.romaji) {
    return targetList[idx];
  }
  return targetList.find((k) => k.romaji === entry.romaji);
}

export function getKanaRows(
  script: KanaScript,
  includeDakuten: boolean,
): readonly KanaRowGroup[] {
  const seed = script === 'hiragana' ? HIRAGANA_SEED : KATAKANA_SEED;
  const filtered = includeDakuten ? seed : seed.filter((k) => k.variant !== 'dakuten');

  const rowOrder: string[] = [];
  const byRow = new Map<string, KanaEntry[]>();
  for (const entry of filtered) {
    const bucket = byRow.get(entry.row);
    if (bucket) {
      bucket.push(entry);
    } else {
      rowOrder.push(entry.row);
      byRow.set(entry.row, [entry]);
    }
  }

  return rowOrder.map((rowId) => {
    const entries = byRow.get(rowId) ?? [];
    const cells: (KanaEntry | null)[] = [null, null, null, null, null];
    for (const item of entries) {
      const slot = resolveVowelSlot(item);
      if (cells[slot] === null) {
        cells[slot] = item;
      } else {
        const freeIdx = cells.findIndex((c) => c === null);
        if (freeIdx >= 0) cells[freeIdx] = item;
      }
    }
    const first = entries[0];
    const last = entries[entries.length - 1];
    const shortLabel =
      first && last && first.char !== last.char ? `${first.char}–${last.char}` : rowId;
    return {
      id: rowId,
      label: rowId,
      shortLabel,
      variant: first?.variant === 'dakuten' ? 'dakuten' : 'basic',
      cells,
      entries,
    };
  });
}

export function isKanaMastered(stat?: PracticeCharStat): boolean {
  return Boolean(stat && stat.attempts > 0 && stat.lastScore >= 65 && !stat.hard);
}

export function countKanaMastered(
  practiceStats: Readonly<Record<string, PracticeCharStat>>,
): KanaMasterySummary {
  const hBasic = HIRAGANA_SEED.filter((k) => k.variant !== 'dakuten');
  const kBasic = KATAKANA_SEED.filter((k) => k.variant !== 'dakuten');
  const hiragana = hBasic.filter((k) => isKanaMastered(practiceStats[k.char])).length;
  const katakana = kBasic.filter((k) => isKanaMastered(practiceStats[k.char])).length;
  return {
    hiragana,
    hiraganaTotal: hBasic.length,
    katakana,
    katakanaTotal: kBasic.length,
    total: hiragana + katakana,
    totalBasic: hBasic.length + kBasic.length,
  };
}

/**
 * Генерирует 1 вопрос квиза из выбранных рядов каны.
 * Приоритетно подбирает ещё не освоенные знаки и гарантирует 4 разных чтения в вариантах.
 */
export function buildKanaQuizQuestion(
  pool: readonly KanaEntry[],
  practiceStats: Readonly<Record<string, PracticeCharStat>>,
  lastChar: string | null,
  rand: () => number = Math.random,
): KanaQuizQuestion | null {
  if (pool.length === 0) return null;

  const nonRepeating = pool.length > 1 ? pool.filter((k) => k.char !== lastChar) : pool;
  const unmastered = nonRepeating.filter((k) => !isKanaMastered(practiceStats[k.char]));
  const targetSource = unmastered.length > 0 ? unmastered : nonRepeating;
  const targetIdx = Math.min(
    targetSource.length - 1,
    Math.max(0, Math.floor(rand() * targetSource.length)),
  );
  const target = targetSource[targetIdx]!;

  // Подбираем 3 дистрактора сначала из выбранного пула, затем из всей азбуки того же скрипта
  const fullScriptSeed = target.script === 'hiragana' ? HIRAGANA_SEED : KATAKANA_SEED;
  const usedRomaji = new Set<string>([target.romaji]);
  const distractors: KanaEntry[] = [];

  const addFrom = (source: readonly KanaEntry[]): void => {
    const candidates = source.filter((c) => !usedRomaji.has(c.romaji));
    const shuffled = [...candidates];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }
    for (const item of shuffled) {
      if (distractors.length >= 3) break;
      if (usedRomaji.has(item.romaji)) continue;
      usedRomaji.add(item.romaji);
      distractors.push(item);
    }
  };

  addFrom(pool);
  if (distractors.length < 3) {
    addFrom(fullScriptSeed.filter((k) => k.variant === target.variant));
  }
  if (distractors.length < 3) {
    addFrom(fullScriptSeed);
  }

  const rawOptions: KanaQuizOption[] = [target, ...distractors].map((item) => ({
    id: `${item.script}_${item.char}`,
    char: item.char,
    romaji: item.romaji,
    ru: getKanaRuReading(item.romaji),
    isCorrect: item.char === target.char,
  }));

  for (let i = rawOptions.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = rawOptions[i]!;
    rawOptions[i] = rawOptions[j]!;
    rawOptions[j] = tmp;
  }

  return {
    target,
    ru: getKanaRuReading(target.romaji),
    options: rawOptions,
  };
}

const ACCEPTED_ALIASES: Readonly<Record<string, readonly string[]>> = {
  shi: ['shi', 'si', 'си', 'ши'],
  chi: ['chi', 'ti', 'ти', 'чи'],
  tsu: ['tsu', 'tu', 'цу'],
  fu: ['fu', 'hu', 'фу'],
  ji: ['ji', 'zi', 'di', 'дзи', 'джи', 'зи'],
  zu: ['zu', 'du', 'дзу', 'зу'],
  wo: ['wo', 'o', 'о', 'во'],
  yo: ['yo', 'ё', 'йо', 'е'],
  e: ['e', 'э', 'е'],
  ke: ['ke', 'кэ', 'ке'],
  se: ['se', 'сэ', 'се'],
  te: ['te', 'тэ', 'те'],
  ne: ['ne', 'нэ', 'не'],
  he: ['he', 'хэ', 'хе'],
  me: ['me', 'мэ', 'ме'],
  re: ['re', 'рэ', 'ре'],
  ge: ['ge', 'гэ', 'ге'],
  ze: ['ze', 'дзэ', 'зе'],
  de: ['de', 'дэ', 'де'],
  be: ['be', 'бэ', 'бе'],
  pe: ['pe', 'пэ', 'пе'],
};

export function checkKanaTextAnswer(input: string, entry: KanaEntry): boolean {
  const clean = input.trim().toLowerCase();
  if (!clean) return false;
  if (clean === entry.romaji.toLowerCase()) return true;
  const ru = getKanaRuReading(entry.romaji).toLowerCase();
  if (clean === ru) return true;
  const aliases = ACCEPTED_ALIASES[entry.romaji];
  return Boolean(aliases && aliases.includes(clean));
}

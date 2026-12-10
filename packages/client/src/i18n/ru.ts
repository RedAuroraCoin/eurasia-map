import type { Dict } from './en';

/**
 * Russian translation, kept because it is the game's original voice — and
 * because it proves the design: one file per language, type-checked against the
 * English dictionary, no code changes needed to switch.
 */
/** Sea levels run to four digits, so they get a thousands separator. */
const formatMetres = (value: number): string =>
  new Intl.NumberFormat('ru-RU').format(Math.round(value));

export const ru: Dict = {
  app: {
    title: 'Карта Евразии',
    tagline: 'клеточная карта, которая вырастает в стратегию',
  },
  panel: {
    coins: 'Монеты',
    income: 'Доход',
    perDay: (n: number) => `+${n} в день`,
    cells: 'Клетки',
    sea: 'Море',
    seaLevel: (metres: number) => `${formatMetres(metres)} м`,
    perTurn: (coins: number) => `+${coins} / ход`,
    progress: (claimed: number, total: number) => `${claimed} / ${total}`,
    build: 'Постройки',
    settings: 'Настройки',
    newGame: 'Новая партия',
    open: 'Настройки',
    close: 'Свернуть',
  },
  chess: {
    build: (cost: number) => `Башня · ${cost}`,
    buildTitle: (cost: number) => `Потратить ход и ${cost} монет на башню рядом с королём`,
    recruit: (cost: number) => `Пешка · ${cost}`,
    recruitTitle: (cost: number) => `Потратить ход и ${cost} монет на пешку в своей башне`,
    building: 'Выберите клетку рядом с королём',
    recruiting: 'Выберите свою башню',
    recruited: 'Пешка поставлена',
    rocket: (cost: number) => `Ракета · ${cost}`,
    rocketTitle: (cost: number) =>
      `Потратить ход и ${cost} монет на ракетную установку рядом с королём`,
    fire: (cost: number) => `Огонь · ${cost}`,
    fireTitle: (cost: number) =>
      `Потратить ход и ${cost} монет на выстрел по квадрату 3×3 в пределах семи клеток`,
    firing: (cost: number) => `Выберите цель: ${cost} монет, 50% в центре, 20% по остальным`,
    confirmFire: (cost: number) =>
      `Зона показана — коснитесь этой же клетки ещё раз, чтобы выстрелить (${cost} монет)`,
    rocketBuilt: 'Ракетная установка построена',
    rocketHits: (total: number) => `Попадание — уничтожено фигур: ${total}`,
    rocketHitsOwn: (total: number, own: number) =>
      `Уничтожено ${total}, из них своих ${own} — огонь по своим`,
    rocketMiss: 'Промах — ракеты ушли мимо',
    noRocket: 'Стрелять не из чего: нет ракетной установки',
    outOfRange: 'Вне досягаемости: установка бьёт на семь клеток',
    noTarget: 'В этой зоне нечего поражать',
    buildUniversity: (cost: number) => `Университет · ${cost}`,
    universityTitle: (cost: number) =>
      `Потратить ход и ${cost} монет на университет рядом с королём: он открывает обучение пешек`,
    universityBuilding: 'Выберите клетку рядом с королём для университета',
    universityBuilt: 'Университет построен',
    universityTaken: 'Университет захвачен',
    upgradePawns: (cost: number) => `Обучение · ${cost}`,
    upgradeTitle: (cost: number) =>
      `Заплатить ${cost} монет один раз: все ваши пешки ходят на три клетки вместо двух`,
    upgraded: 'Пешки обучены: три клетки за ход',
    noUniversity: 'Для обучения нужен университет рядом с королём',
    alreadyUpgraded: 'Ваши пешки уже обучены',
    buildDock: (cost: number) => `Док · ${cost}`,
    dockTitle: (cost: number) =>
      `Потратить ход и ${cost} монет на док: только прибрежная суша, и прилив его заберёт`,
    dockBuilding: 'Выберите прибрежную клетку — сушу рядом с морем',
    dockBuilt: 'Док построен',
    dockTaken: 'Док захвачен',
    noDockSpot: 'Док ставится на берегу рядом с королём',
    buildShip: (cost: number) => `Корабль · ${cost}`,
    shipTitle: (cost: number) =>
      `Спустить корабль из дока за ${cost} монет: пять клеток за ход, пушки бьют на две`,
    shipBuilding: 'Выберите воду рядом со своим доком',
    noDockToLaunch: 'Кораблю нужен док: сначала постройте его на берегу',
    launchInWater: 'Спускайте корабль на воду рядом с доком',
    shipBuilt: 'Корабль спущен на воду',
    sailed: 'Корабль перешёл',
    sunk: (cells: number, lost: number) =>
      `Извержение забрало землю: ${cells} клеток стали морем${lost > 0 ? `, потеряно ${lost}` : ''}`,
    cannonMiss: 'В пределах досягаемости пусто',
    cannonHit: (what: string) => `Ядро забрало ${what}`,
    cannonTarget: 'цель',
    king: 'короля',
    turn: (side: string) => `Ходят ${side}`,
    white: 'белые',
    black: 'чёрные',
    won: (side: string, how: 'king' | 'drowned' | 'rocket' | 'volcano' | 'cannon') =>
      how === 'king'
        ? `${side} забирают короля и побеждают`
        : how === 'rocket'
          ? `${side} побеждают — чужая ракета накрыла короля`
          : how === 'volcano'
            ? `${side} побеждают — вулкан забрал чужого короля`
            : how === 'cannon'
              ? `${side} побеждают — пушечное ядро забрало чужого короля`
              : `${side} побеждают — чужой король утонул`,
    lavaFlows: (cells: number) =>
      cells === 1
        ? 'Полилась лава: 1 клетка горит и непроходима'
        : `Полилась лава: ${cells} клеток горят и непроходимы`,
    lavaBurned: (pieces: number, structures: number) => {
      const parts: string[] = [];
      if (pieces > 0) parts.push(pieces === 1 ? '1 фигуру' : `${pieces} фигур`);
      if (structures > 0) parts.push(structures === 1 ? '1 постройку' : `${structures} построек`);
      return `Лава сожгла ${parts.join(' и ')}`;
    },
    lavaOut: 'Лава остыла. Земля снова проходима.',
    volcanoYellow: 'Появился вулкан. Он не будет молчать.',
    volcanoOrange: 'Вулкан светится оранжевым. Остался один раунд.',
    volcanoRed: 'Вулкан вот-вот взорвётся — освободите клетку!',
    erupted: (pieces: number, structures: number) => {
      const parts: string[] = [];
      if (pieces > 0) parts.push(pieces === 1 ? '1 фигура' : `${pieces} фигур`);
      if (structures > 0) parts.push(structures === 1 ? '1 постройка' : `${structures} построек`);
      return parts.length > 0
        ? `Вулкан взорвался: ${parts.join(' и ')} уничтожено`
        : 'Вулкан взорвался впустую';
    },
    drowned: (n: number) => `Утонуло фигур: ${n}`,
    built: 'Башня построена',
    noCoins: (cost: number) => `Это стоит ${cost} монет`,
    noTower: 'Пешку ставят только в свою башню',
    illegal: 'Эта фигура так не ходит',
    notYours: 'Сейчас ходит другая сторона',
    newGame: 'Начать заново',
    resumed: (round: number) => `Партия продолжена — раунд ${round}`,
    saveCorrupt: 'Сохранённая партия не читается — начинается новая',
    inspectedBombardment: (side: string, range: number) =>
      `Ракетная база (${side}): достаёт на ${range} клеток. Наведите на клетку, чтобы увидеть зону взрыва.`,
    saveStale: 'Доска выросла: старая партия отложена, начата новая.',
    saveNewer: 'Сохранённая партия из более новой версии — начинается новая',
  },
  settings: {
    map: 'Карта',
    size: 'Размер',
    region: 'Карта',
    regionEurasia: 'Евразия',
    regionEurope: 'Европа',
    quality: 'Качество',
    qualityAuto: 'Авто',
    qualityHigh: 'Высокое',
    qualityLow: 'Низкое',
    theme: 'Тема',
    themeAuto: 'Авто',
    themeLight: 'Светлая',
    themeDark: 'Тёмная',
    demoOn: 'Демо-город',
    demoOff: 'Выйти из демо',
    reset: 'Начать заново',
  },
  confirm: {
    reset: 'Удалить прогресс и начать заново? Это нельзя отменить.',
    resetYes: 'Удалить',
    resetNo: 'Отмена',
  },
  hud: {
    hint: 'Клик по клетке рядом с королём — построить; клик по своей — перейти',
    hintTouch: 'Коснитесь клетки рядом с королём, чтобы построить',
    keyboardHint: 'Стрелки — выбор, Enter — построить, Shift+Enter — снести',
    cell: (row: number, col: number) => `Строка ${row + 1}, столбец ${col + 1}`,
    land: 'Суша',
    sea: 'Море',
    metres: (m: number) => `${m.toLocaleString('ru-RU')} м`,
    crash: (where: string, detail: string) =>
      `Картинка остановилась (${where}): ${detail}. Перезагрузите страницу; если повторится — пришлите эту строку.`,
  },
  messages: {
    claimed: (n: number) => `Клетка занята — −${n} монет`,
    unclaimed: (n: number) => `Клетка освобождена — +${n} монет`,
    noCoins: (need: number, have: number) => `Не хватает монет: нужно ${need}, у тебя ${have}`,
    taken: 'Эта клетка уже занята',
    sea: 'В море строить нельзя',
    flooded: 'Эта клетка уже под водой',
    failed: 'Не получилось — попробуй ещё раз',
    income: (amount: number, days: number) =>
      days === 1 ? `Начислено ${amount} монет за день` : `Начислено ${amount} монет за ${days} дн.`,
    reset: 'Прогресс удалён — новый город',
    drownedWorld: 'Море забрало всю землю — начинается новый мир',
    demo: 'Демо: город вырос сам, монеты не начисляются',
    demoOff: 'Демо выключено, прогресс на месте',
    noWebgl: 'WebGL недоступен — включён плоский режим',
    notAdjacent: 'Король ходит на одну клетку',
    needKing: 'Поставьте короля на карту, чтобы основать столицу',
    kingCell: 'Здесь стоит король — сначала уведите его',
    moved: 'Король сделал шаг',
    storm: (hits: number, destroyed: number) =>
      destroyed > 0
        ? `Ураган: повреждено ${hits}, разрушено ${destroyed}`
        : `Ураган: повреждено ${hits}`,
    roomSizeLocked: 'В комнате карта и правила зафиксированы',
    roomsUnavailable: 'Комнатам нужен игровой сервер — в статической сборке его нет',
    flood: (level: number, destroyed: number) =>
      destroyed > 0
        ? `Затопление: уровень моря ${level} м, ${destroyed} клеток ушло под воду`
        : `Затопление: уровень моря ${level} м`,
    waitingOpponent: 'Ожидание соперника…',
    opponentConnected: 'Соперник подключился',
    opponentDisconnected: 'Соперник отключился',
    connectionLost: 'Соединение потеряно — переподключение…',
    connectionFailed: 'Не удалось подключиться',
    roomFull: 'Комната заполнена',
    roomGone: 'Комната больше не существует',
    badSecret: 'Неверная сессия — перезагрузите страницу',
    needRefresh: 'Версия игры устарела — обновите страницу',
    you: 'Вы',
    opponent: 'Соперник',
    yourTurn: 'Ваш ход',
    theirTurn: 'Ход соперника',
    loaded: (claimed: number) => `Прогресс загружен: ${claimed} клеток`,
  },
  errors: {
    saveCorrupt: 'Сохранение повреждено — начат новый город',
    saveNewer: 'Сохранение от более новой версии игры — начни заново',
  },
  room: {
    label: 'Комната',
    invite: 'Игра вдвоём',
    inviteTitle: 'Создать комнату и скопировать ссылку',
    copy: 'Скопировать ссылку-приглашение',
    copied: 'Ссылка-приглашение скопирована',
  },
  legend: {
    elevation: 'Высота',
    range: '0 — 5 200 м',
  },
  source: {
    label: 'Данные',
    text: 'Natural Earth 1:50m · ETOPO 2022, NOAA/NCEI',
  },
};

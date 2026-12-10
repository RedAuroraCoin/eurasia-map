/**
 * English is the shipped locale. This file is the source of truth for the
 * dictionary *shape*: `Dict` is inferred from it, so any other language file is
 * type-checked against these exact keys and signatures and cannot silently drift.
 */
/** Sea levels run to four digits, so they get a thousands separator. */
const formatMetres = (value: number): string =>
  new Intl.NumberFormat('en-US').format(Math.round(value));

export const en = {
  app: {
    title: 'Eurasia Map',
    tagline: 'a grid map that grows into a strategy game',
  },
  panel: {
    coins: 'Coins',
    income: 'Income',
    perDay: (n: number) => `+${n} / day`,
    cells: 'Cells',
    sea: 'Sea',
    seaLevel: (metres: number) => `${formatMetres(metres)} m`,
    perTurn: (coins: number) => `+${coins} / turn`,
    progress: (claimed: number, total: number) => `${claimed} / ${total}`,
    build: 'Build',
    settings: 'Settings',
    newGame: 'New game',
    open: 'Settings',
    close: 'Collapse',
  },
  chess: {
    build: (cost: number) => `Tower · ${cost}`,
    buildTitle: (cost: number) => `Spend the turn and ${cost} coins on a tower next to the king`,
    recruit: (cost: number) => `Pawn · ${cost}`,
    recruitTitle: (cost: number) =>
      `Spend the turn and ${cost} coins on a pawn in one of your towers`,
    building: 'Pick a cell next to the king',
    recruiting: 'Pick one of your towers',
    recruited: 'Pawn recruited',
    rocket: (cost: number) => `Rocket · ${cost}`,
    rocketTitle: (cost: number) =>
      `Spend the turn and ${cost} coins on a rocket base next to the king`,
    fire: (cost: number) => `Fire · ${cost}`,
    fireTitle: (cost: number) =>
      `Spend the turn and ${cost} coins shooting a 3x3 zone within seven cells`,
    firing: (cost: number) => `Pick a target: ${cost} coins, 50% dead centre, 20% around it`,
    confirmFire: (cost: number) => `Zone shown — tap the same cell again to fire (${cost} coins)`,
    rocketBuilt: 'Rocket base built',
    rocketHits: (total: number) =>
      total === 1 ? 'Hit — 1 piece gone' : `Hit — ${total} pieces gone`,
    rocketHitsOwn: (total: number, own: number) =>
      `${total} gone, ${own} of them yours — friendly fire`,
    rocketMiss: 'Miss — the rockets fell wide',
    noRocket: 'No rocket base to fire from',
    outOfRange: 'Out of range: a base reaches seven cells',
    noTarget: 'Nothing to hit in that zone',
    buildUniversity: (cost: number) => `University · ${cost}`,
    universityTitle: (cost: number) =>
      `Spend the turn and ${cost} coins on a university next to the king: it unlocks the pawn drill`,
    universityBuilding: 'Pick a cell next to the king for the university',
    universityBuilt: 'University built',
    universityTaken: 'The university was taken',
    upgradePawns: (cost: number) => `Drill · ${cost}`,
    upgradeTitle: (cost: number) =>
      `Pay ${cost} coins once: every pawn of yours marches three cells instead of two`,
    upgraded: 'The pawns are drilled: three cells a march',
    noUniversity: 'A drill needs a university beside the king',
    alreadyUpgraded: 'Your pawns are already drilled',
    buildDock: (cost: number) => `Dock · ${cost}`,
    dockTitle: (cost: number) =>
      `Spend the turn and ${cost} coins on a harbour: coastal land only, and the tide takes it`,
    dockBuilding: 'Pick a coastal cell — dry land with the sea beside it',
    dockBuilt: 'Dock built',
    dockTaken: 'The dock was taken',
    noDockSpot: 'A dock goes on the coast beside the king',
    buildShip: (cost: number) => `Ship · ${cost}`,
    shipTitle: (cost: number) =>
      `Launch a ship from a dock for ${cost} coins: five cells a turn, guns reach two`,
    shipBuilding: 'Pick water beside one of your docks',
    noDockToLaunch: 'A ship needs a dock: build one on the coast first',
    launchInWater: 'Launch a ship into the water beside your dock',
    shipBuilt: 'Ship launched',
    sailed: 'The ship has moved',
    sunk: (cells: number, lost: number) =>
      `The eruption took the ground: ${cells} cells are open sea${lost > 0 ? `, ${lost} lost` : ''}`,
    cannonMiss: 'Nothing in range',
    cannonHit: (what: string) => `The cannon took ${what}`,
    cannonTarget: 'a target',
    king: 'the king',
    turn: (side: string) => `${side} to move`,
    white: 'White',
    black: 'Black',
    won: (side: string, how: 'king' | 'drowned' | 'rocket' | 'volcano' | 'cannon') =>
      how === 'king'
        ? `${side} takes the king and wins`
        : how === 'rocket'
          ? `${side} wins — a rocket hit the other king`
          : how === 'volcano'
            ? `${side} wins — a volcano took the other king`
            : how === 'cannon'
              ? `${side} wins — a cannon ball took the other king`
              : `${side} wins — the other king drowned`,
    lavaFlows: (cells: number) =>
      cells === 1
        ? 'Lava pours out: 1 cell is on fire and impassable'
        : `Lava pours out: ${cells} cells are on fire and impassable`,
    lavaBurned: (pieces: number, structures: number) => {
      const parts: string[] = [];
      if (pieces > 0) parts.push(pieces === 1 ? '1 piece' : `${pieces} pieces`);
      if (structures > 0) parts.push(structures === 1 ? '1 structure' : `${structures} structures`);
      return `The lava burned ${parts.join(' and ')}`;
    },
    lavaOut: 'The lava has cooled. The ground is passable again.',
    volcanoYellow: 'A volcano has appeared. It will not stay quiet.',
    volcanoOrange: 'The volcano is glowing orange. One more round.',
    volcanoRed: 'The volcano is about to blow — clear the cell!',
    erupted: (pieces: number, structures: number) => {
      const parts: string[] = [];
      if (pieces > 0) parts.push(pieces === 1 ? '1 piece' : `${pieces} pieces`);
      if (structures > 0) parts.push(structures === 1 ? '1 structure' : `${structures} structures`);
      return parts.length > 0
        ? `The volcano erupted: ${parts.join(' and ')} gone`
        : 'The volcano erupted into empty ground';
    },
    drowned: (n: number) => (n === 1 ? '1 piece drowned' : `${n} pieces drowned`),
    built: 'Tower built',
    noCoins: (cost: number) => `That costs ${cost} coins`,
    noTower: 'A pawn is recruited into your own tower',
    illegal: 'That piece cannot go there',
    notYours: 'That is not the piece to move',
    newGame: 'Restart the game',
    resumed: (round: number) => `Game resumed — round ${round}`,
    saveCorrupt: 'The saved game could not be read — a new one starts',
    inspectedBombardment: (side: string, range: number) =>
      `${side}'s rocket base: reaches ${range} cells. Hover a cell to see its blast.`,
    saveStale: 'The board grew: the old game was set aside and a new one started.',
    saveNewer: 'The saved game is from a newer version — a new one starts',
  },
  settings: {
    map: 'Map',
    size: 'Size',
    region: 'Map',
    regionEurasia: 'Eurasia',
    regionEurope: 'Europe',
    quality: 'Quality',
    qualityAuto: 'Auto',
    qualityHigh: 'High',
    qualityLow: 'Low',
    theme: 'Theme',
    themeAuto: 'Auto',
    themeLight: 'Light',
    themeDark: 'Dark',
    demoOn: 'Demo city',
    demoOff: 'Exit demo',
    reset: 'Start over',
  },
  confirm: {
    reset: 'Delete the progress and start over? This cannot be undone.',
    resetYes: 'Delete',
    resetNo: 'Cancel',
  },
  hud: {
    hint: 'Click a cell next to your king to build; click your own land to step',
    hintTouch: 'Tap a cell next to your king to build',
    keyboardHint: 'Arrow keys to select, Enter to build, Shift+Enter to demolish',
    cell: (row: number, col: number) => `Row ${row + 1}, column ${col + 1}`,
    land: 'Land',
    sea: 'Sea',
    metres: (m: number) => `${m.toLocaleString('en-US')} m`,
    crash: (where: string, detail: string) =>
      `The picture stopped (${where}): ${detail}. Reload the page; if it repeats, send this line.`,
  },
  messages: {
    claimed: (n: number) => `Cell claimed — −${n} coins`,
    unclaimed: (n: number) => `Cell released — +${n} coins`,
    noCoins: (need: number, have: number) => `Not enough coins: ${need} needed, ${have} in hand`,
    taken: 'That cell is already taken',
    sea: 'You cannot build on water',
    flooded: 'That cell is under the sea now',
    failed: 'That did not work — try again',
    income: (amount: number, days: number) =>
      days === 1
        ? `Collected ${amount} coins for one day`
        : `Collected ${amount} coins for ${days} days`,
    reset: 'Progress deleted — a new city',
    drownedWorld: 'The sea had taken every cell — a new world starts',
    demo: 'Demo: the city grew on its own, no coins are earned',
    demoOff: 'Demo off, your city is intact',
    noWebgl: 'WebGL is unavailable — the flat view is on',
    notAdjacent: 'The king moves one cell at a time',
    needKing: 'Place your king on the map to found the capital',
    kingCell: 'The king is standing here — move it first',
    moved: 'The king stepped over',
    storm: (hits: number, destroyed: number) =>
      destroyed > 0
        ? `Hurricane: ${hits} towers damaged, ${destroyed} destroyed`
        : `Hurricane: ${hits} towers damaged`,
    roomSizeLocked: 'The room fixes the map and the rules',
    roomsUnavailable: 'Rooms need the game server, which this static build does not have',
    flood: (level: number, destroyed: number) =>
      destroyed > 0
        ? `Flood: the sea is at ${level} m, ${destroyed} cells drowned`
        : `Flood: the sea is at ${level} m`,
    waitingOpponent: 'Waiting for opponent…',
    opponentConnected: 'Opponent connected',
    opponentDisconnected: 'Opponent disconnected',
    connectionLost: 'Connection lost — reconnecting…',
    connectionFailed: 'Connection failed',
    roomFull: 'Room is full',
    roomGone: 'Room no longer exists',
    badSecret: 'Invalid session — please reload',
    needRefresh: 'Game version mismatch — please refresh',
    you: 'You',
    opponent: 'Opponent',
    yourTurn: 'Your turn',
    theirTurn: "Opponent's turn",
    loaded: (claimed: number) =>
      claimed === 1 ? 'Loaded 1 claimed cell' : `Loaded ${claimed} claimed cells`,
  },
  errors: {
    saveCorrupt: 'The save was corrupted — a new city was started',
    saveNewer: 'This save comes from a newer version of the game — start over',
  },
  room: {
    label: 'Room',
    invite: 'Play with a friend',
    inviteTitle: 'Create a room and copy the link',
    copy: 'Copy the invite link',
    copied: 'Invite link copied',
  },
  legend: {
    elevation: 'Elevation',
    range: '0 — 5 200 m',
  },
  source: {
    label: 'Data',
    text: 'Natural Earth 1:50m · ETOPO 2022, NOAA/NCEI',
  },
};

export type Dict = typeof en;

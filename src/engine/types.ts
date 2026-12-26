// Core types shared by the game engine, the network layer, the server and the UI.
// The engine is pure TypeScript with no DOM or Node dependencies, so the exact same rules
// run on a host phone (serverless relay mode), on the Node server, and in tests.

export type Team = 'tagger' | 'runner';
export type Pref = Team | 'random';
export type Mode = 'classic' | 'infection' | 'surge' | 'undercover';
export type Phase = 'lobby' | 'headstart' | 'hunt' | 'huddle' | 'over';
export type PlayerStatus = 'free' | 'caught' | 'ghost' | 'left';
export type ZoneBehaviour = 'fixed' | 'shrink';
export type EndSpot = 'centre' | 'random' | 'placed';
export type TagRule = 'confirm' | 'code' | 'both';
export type VoiceRule = 'off' | 'taggers' | 'all';
export type PowerId = 'ghost' | 'decoy' | 'radar' | 'scan' | 'sonar' | 'freeze';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Fix extends LatLng {
  /** Accuracy radius in metres (GPS). */
  acc: number;
  /** Wall-clock time of the fix (ms since epoch, sender clock corrected to referee clock where possible). */
  t: number;
  /** Speed in m/s if known. */
  spd?: number;
  /** Heading in degrees if known. */
  hdg?: number;
}

export type ZoneShape =
  | { kind: 'circle'; c: LatLng; r: number }
  | { kind: 'poly'; pts: LatLng[] }
  | { kind: 'none' };

export interface ShrinkRule {
  /** Minutes after the head start ends when the first shrink happens. */
  startMin: number;
  /** Minutes between shrinks. */
  everyMin: number;
  /** Final size as a percentage of the starting size (by radius / linear scale). */
  finalPct: number;
  endSpot: EndSpot;
  placed?: LatLng;
}

export interface SurgeRule {
  /** Minutes between surges (zone jumps). */
  everyMin: number;
  /** Each surge keeps this share of the radius (0.4–0.85). */
  keepPct: number;
}

export interface UndercoverRule {
  /** Number of undercover agents, 0 = auto (1 per 5 players, min 1). */
  agents: number;
  /** Quest spots the crew must complete together. */
  quests: number;
  /** Emergency huddles each player may call. */
  huddles: number;
  /** Seconds an agent must wait between tags. */
  tagCooldownSec: number;
  /** Max distance in metres for an agent's tag to count. */
  tagRangeM: number;
  /** Seconds players get to vote in a huddle. */
  voteSec: number;
}

export interface Settings {
  mode: Mode;
  /** Chase length in minutes (after the head start). */
  roundMin: number;
  /** Minutes between pings, 0 = pings off. */
  pingMin: number;
  /** Head start in minutes. */
  headStartMin: number;
  zone: ZoneShape;
  zoneBehaviour: ZoneBehaviour;
  shrink: ShrinkRule;
  surge: SurgeRule;
  /** Number of taggers when they are picked at random, 0 = auto. */
  taggers: number;
  /** The host picks the taggers in the lobby (players marked `forced: 'tagger'`); off = random. */
  pickTaggers: boolean;
  tagRule: TagRule;
  /** Seconds outside the zone before a runner becomes visible to taggers. 0 = never. */
  outExposeSec: number;
  /** Seconds outside the zone before a runner counts as caught. 0 = never. */
  outCatchSec: number;
  /** Pings come every minute in the last five minutes. */
  endgameRush: boolean;
  /** Quest drops (power-ups) spawn in the zone. */
  drops: boolean;
  /** Unused since team voice chat replaced voice clips (kept so old saved games still load). */
  voice: VoiceRule;
  /** Whether the host takes part (false = host referees and spectates). */
  hostPlays: boolean;
  undercover: UndercoverRule;
  /** Units for display. */
  units: 'metric' | 'imperial';
  /** No-go areas the host marked (roads, car parks, private land): phones buzz when a player walks into one. */
  nogo: ZoneShape[];
  /** Safe zones the host placed before the round (e.g. at the start spot): runners inside can't be tagged, for a while. */
  safe: ZoneShape[];
}

/** A short-lived safe spot the host drops during the chase. */
export interface SafeDrop {
  id: string;
  at: LatLng;
  r: number;
  /** Game ms when it disappears. */
  endsG: number;
}

export interface Profile {
  name: string;
  emoji: string;
  color: string;
}

export interface Drop {
  id: string;
  at: LatLng;
  /** Which team can claim it. */
  for: Team | 'any';
  power: PowerId;
  spawnedAt: number; // game ms
  expiresAt: number; // game ms
  /** Player currently claiming and since when (game ms). */
  claimBy?: string;
  claimSince?: number;
}

export interface QuestSpot {
  id: string;
  name: string;
  at: LatLng;
  done: boolean;
  doneBy?: string;
  /** Player currently working on it and since when (game ms). */
  workBy?: string;
  workSince?: number;
}

export interface PingMark {
  pid: string;
  at: LatLng;
  acc: number;
  /** Wall-clock time the location was recorded. */
  fixT: number;
  /** Game ms the ping happened. */
  pingG: number;
  /** Ping number in the round. */
  n: number;
  decoy?: boolean;
}

export interface FeedItem {
  id: number;
  /** Wall-clock time. */
  t: number;
  /** Game clock (ms) for the "41:12" style log stamp, -1 in lobby. */
  g: number;
  kind:
    | 'chat'
    | 'system'
    | 'ping'
    | 'tag'
    | 'zone'
    | 'phase'
    | 'help'
    | 'drop'
    | 'power'
    | 'huddle'
    | 'quest'
    | 'warn';
  /** Audience: 'all', 'team:runner', 'team:tagger', 'spec', 'agents', or a player id list. */
  to: string;
  /** Players left out of the audience (they get a message of their own instead). */
  skip?: string[];
  from?: string;
  text: string;
  /** Show as a pop-up / vibration alert. */
  alert?: boolean;
  /** Alert flavour, for sound and colour. */
  tone?: 'good' | 'bad' | 'info' | 'urgent';
}

export interface HuddleState {
  calledBy: string;
  reason: 'emergency' | 'report';
  /** Wall-clock times: the round clock is frozen during a huddle. */
  startedAt: number;
  endsAt: number;
  votes: Record<string, string>; // voter -> target pid | 'skip'
  result?: { ejected: string | null; wasAgent?: boolean; tally: Record<string, number>; final?: boolean };
  /** Wall-clock time when the result screen ends and play resumes. */
  resumeAt?: number;
}

export interface RoundResult {
  winner: Team | 'crew' | 'agents' | 'none';
  reason: 'time' | 'sweep' | 'host' | 'quests' | 'votes' | 'agents' | 'empty';
  endedG: number;
  endedAt: number;
  standings: Standing[];
  counted: boolean;
}

export interface Standing {
  pid: string;
  name: string;
  emoji: string;
  color: string;
  team: Team;
  /** Team at the start of the round. */
  startTeam: Team;
  status: PlayerStatus;
  tags: number;
  /** Ms survived as a runner during the chase. */
  survivedMs: number;
  distanceM: number;
  topSpeed: number;
  points: number;
  caughtBy?: string;
  caughtHow?: CaughtHow;
  undercover?: boolean;
  questsDone?: number;
}

/** One player's running score across every round of this game, plus when they last tagged (for the rotation). */
export interface NightScore {
  pid: string;
  name: string;
  emoji: string;
  color: string;
  points: number;
  /** Rounds played, won, and started as a tagger. */
  rounds: number;
  wins: number;
  taggerRounds: number;
  /** The last round this player started as a tagger (0 = not yet). */
  lastTaggerRound: number;
}

export type CaughtHow = 'confirm' | 'code' | 'scan' | 'zone' | 'host' | 'agent' | 'vote';

export interface PlayerState extends Profile {
  id: string;
  joinedAt: number;
  pref: Pref;
  /** Host-forced team in the lobby (null = follow preference). */
  forced: Team | null;
  team: Team | null;
  startTeam: Team | null;
  status: PlayerStatus;
  connected: boolean;
  lastSeen: number;
  fix?: Fix;
  /** Trail points for stats and the round card (thinned). */
  trail: Fix[];
  outSinceG?: number;
  exposed: boolean;
  caughtG?: number;
  caughtBy?: string;
  caughtHow?: CaughtHow;
  tags: number;
  tagCode: string;
  distanceM: number;
  topSpeed: number;
  /** Ms spent free as a runner during the chase (only grows during the hunt). */
  survivedMs: number;
  powers: PowerId[];
  effects: { ghostNext?: boolean; decoyNext?: boolean; radarUntilG?: number; sonarUntilG?: number; frozenUntilG?: number };
  dropsClaimed: number;
  help: boolean;
  /** Undercover mode. */
  agent: boolean;
  questsDone: number;
  huddlesLeft: number;
  lastTagG?: number;
  /** Season points the player brought to the lobby (for the played-with board). */
  seasonPts?: number;
  /** Wrong tag-code attempts (game ms) for rate limiting. */
  codeMisses?: number[];
  /** Left mid-round, then came back to watch until the next round. */
  watching?: boolean;
  /** Only watching: never gets a team, follows every round live. */
  spectator?: boolean;
  /** The player's friend key, so others in the game can add them as a friend. */
  fpub?: string;
  /** Battery level (0–100) the phone last reported, and whether it was charging. */
  battery?: number;
  charging?: boolean;
  /** Lowest battery warning already sent to the host (15 or 5). */
  batteryWarned?: number;
  /** How well the phone can see its location, as it last said in the lobby (no coordinates leave the phone there). */
  gps?: GpsQuality;
  /** Where and when (wall clock) the player was caught, for the replay. */
  caughtAt?: { lat: number; lng: number; t: number };
  /** Safe zones: 'in' = protected since safeSinceG, 'over' = stayed too long (exposed, taggable), 'cool' = came back too soon. */
  safeState?: 'in' | 'over' | 'cool';
  safeSinceG?: number;
  /** Game ms when the safe area they're standing in runs out. */
  safeEndsG?: number;
  /** Game ms until safe zones protect this runner again. */
  safeCoolG?: number;
}

export interface PausedState {
  reason: 'host' | 'help' | 'huddle';
  by: string;
  sinceWall: number;
}


/** A new phone asking to join after somebody was removed. */
export interface Knock {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** Joining only to watch. */
  watch?: boolean;
  /** Wall time it last asked: one that stops asking drops off the list. */
  seen: number;
}

export interface RoomState {
  v: 1;
  code: string;
  /** The player with the host's controls. Their phone doesn't have to be the one refereeing (see net/host.ts). */
  hostId: string;
  /** While someone stands in for a host who dropped out: the real host, who gets the controls back on return. */
  homeHost?: string;
  /** The real host was only refereeing (not playing) when someone stood in for them. */
  homeRef?: boolean;
  createdAt: number;
  phase: Phase;
  settings: Settings;
  players: Record<string, PlayerState>;
  order: string[];
  banned: string[];
  /** Friend keys of removed players: a phone that brings one back under a new id is refused too. */
  bannedFpubs?: string[];
  /** Phones the host turned away at the door (they are in `banned` too). */
  denied?: string[];
  /** New phones waiting for the host's OK. Once somebody has been removed, nobody new gets in without it. */
  knocks?: Knock[];
  /** New phones the host let in after a removal. */
  admitted?: string[];
  /** Wall-clock when the round started (head start begins). */
  startedAt?: number;
  /** Total paused wall ms so far. */
  pausedMs: number;
  paused?: PausedState;
  round: number;
  /** Players in the current round when it started (small groups get tuned rules, see tuneForPlayers). */
  roundPlayers?: number;
  zoneStages: ZoneStageState[];
  pings: PingMark[];
  pingCount: number;
  lastPingG?: number;
  /** Wall time of the last clock tick (to notice when the referee's phone was asleep). */
  lastTickAt?: number;
  nextPingG?: number;
  drops: Drop[];
  nextDropG?: number;
  quests: QuestSpot[];
  /** Safe spots the host dropped this round (live ones), and how many were dropped. */
  safeDrops?: SafeDrop[];
  safeDropsUsed?: number;
  /** The lobby-placed safe zones ran out this round (announced). */
  safeGone?: boolean;
  huddle?: HuddleState;
  feed: FeedItem[];
  feedSeq: number;
  result?: RoundResult;
  /** Running scores by player id. Kept when a player leaves, so coming back carries on. */
  night?: Record<string, NightScore>;
  /** Rounds in the running score (a round ended before the chase doesn't count). */
  nightRounds?: number;
  rng: number;
  idSeq: number;
  /** Bumped on every change, used to decide when to resend views. */
  rev: number;
}

export interface ZoneStageState {
  /** Game ms when this stage becomes active. */
  at: number;
  /** Game ms when players are warned about this stage (preview shown). */
  warnAt: number;
  shape: ZoneShape;
  kind: 'start' | 'shrink' | 'surge';
  warned?: boolean;
  applied?: boolean;
}

// ---------- Views (what each phone is allowed to see) ----------

export interface PublicPlayer {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** Team as known to the viewer ('hidden' in undercover for agents not known to you). */
  team: Team | null;
  pref: Pref;
  forced: Team | null;
  status: PlayerStatus;
  isHost: boolean;
  connected: boolean;
  tags: number;
  help: boolean;
  /** True when the viewer knows this player is an undercover agent. */
  agent?: boolean;
  /** Infection: started as a runner and was turned into a tagger. */
  infected?: boolean;
  seasonPts?: number;
  /** Only watching (no team). */
  spectator?: boolean;
  /** Friend key (for "Add friend"). */
  fpub?: string;
  /** Battery level, shown to the host only, when the phone reports it. */
  battery?: number;
  /** Lobby GPS readiness, shown to the host only. */
  gps?: GpsQuality;
}

export type GpsQuality = 'ok' | 'weak' | 'none';

export interface LivePos {
  pid: string;
  lat: number;
  lng: number;
  acc: number;
  t: number;
  hdg?: number;
  /** Why the viewer can see this position. */
  why: 'team' | 'spectator' | 'exposed' | 'radar' | 'help' | 'self' | 'everyone';
}

export interface YouView {
  id: string;
  team: Team | null;
  status: PlayerStatus;
  pref: Pref;
  tagCode?: string;
  outOfZone?: { sinceG: number; exposeG?: number; catchG?: number };
  exposed: boolean;
  /** How you were caught (while out or a ghost). */
  caughtHow?: CaughtHow;
  powers: PowerId[];
  effects: PlayerState['effects'];
  agent: boolean;
  questsDone: number;
  huddlesLeft: number;
  canTagG?: number;
  lastPing?: PingMark;
  help: boolean;
  survivedMs: number;
  distanceM: number;
  tags: number;
  /** Sonar power: distance (m) to the nearest free runner while active. */
  sonarM?: number;
  /** Code attempts are locked until this game time after repeated misses. */
  codeLockG?: number;
  /** Safe zone: protected until untilG, stayed too long (over), or no cover until coolG. */
  safe?: { untilG?: number; over?: boolean; coolG?: number };
}

export interface ZoneView {
  cur: ZoneShape;
  /** The next zone, shown from its warning (up to a minute before it lands). */
  next?: { shape: ZoneShape; atG: number; kind: 'shrink' | 'surge' };
  /** When the next zone change lands, known from the start (its shape stays hidden until the warning). */
  upcoming?: { atG: number; kind: 'shrink' | 'surge' };
  stage: number;
  stages: number;
}

export interface HuddleView {
  calledBy: string;
  reason: 'emergency' | 'report';
  endsAt: number;
  voted: string[];
  myVote?: string;
  result?: { ejected: string | null; wasAgent?: boolean; tally: Record<string, number>; final?: boolean };
  resumeAt?: number;
}

export interface PlayerView {
  v: 1;
  code: string;
  me: string;
  hostId: string;
  phase: Phase;
  round: number;
  /** Referee wall clock when this view was made. */
  now: number;
  /** Game clock (ms since round start minus pauses) at `now`. -1 in lobby. */
  game: number;
  paused?: PausedState;
  settings: Settings;
  players: PublicPlayer[];
  you: YouView;
  timers: { headEndG?: number; roundEndG?: number; nextPingG?: number; lastPingG?: number; pingN: number };
  zone: ZoneView;
  live: LivePos[];
  pings: PingMark[];
  feed: FeedItem[];
  drops: Drop[];
  quests: QuestSpot[];
  /** Game ms when the lobby-placed safe zones (settings.safe) turn back into normal ground. */
  safeEndG?: number;
  /** Safe spots the host dropped (live ones). The host's own placed ones are in settings.safe. */
  safeDrops: SafeDrop[];
  /** Host only: safe spots left to drop this round. */
  safeDropsLeft?: number;
  /** Host only: new phones waiting to be let in. */
  knocks?: Omit<Knock, 'seen'>[];
  huddle?: HuddleView;
  result?: RoundResult;
  /** The running score, best first (lobby and results only). */
  night?: { rounds: number; scores: NightScore[] };
  counts: { runnersFree: number; runnersTotal: number; taggers: number; players: number; questsDone: number; questsTotal: number };
  rev: number;
  /** The phone running the game right now, and the one that takes over if it drops out (added by the network layer). */
  ref?: string;
  backup?: string;
}

// ---------- Commands sent by players to the referee ----------

export type Command =
  | { t: 'profile'; name: string; emoji: string; color: string }
  | { t: 'pref'; pref: Pref }
  | { t: 'settings'; patch: Partial<Settings> }
  | { t: 'assign'; pid: string; team: Team | null }
  | { t: 'kick'; pid: string }
  /** Host: let a waiting phone in, or keep it out. */
  | { t: 'admit'; pid: string; ok: boolean }
  | { t: 'start' }
  | { t: 'end' }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'lobby' }
  | { t: 'tagged' }
  | { t: 'tagCode'; code: string }
  /** A runner confirms a tag by scanning the tagger's QR code (qr) or typing the 3-digit PIN under it. */
  | { t: 'scanTag'; code: string; qr?: boolean }
  | { t: 'utag'; target: string }
  | { t: 'undoTag'; pid: string }
  | { t: 'hostTag'; pid: string }
  | { t: 'radio'; text: string; ch?: 'all' | 'team' }
  | { t: 'help'; on: boolean }
  | { t: 'huddle' }
  | { t: 'vote'; target: string }
  | { t: 'power'; power: PowerId }
  | { t: 'leave' }
  /** Host only: end the game for everyone (handled by the phone that referees). */
  | { t: 'close' }
  | { t: 'here' }
  | { t: 'seasonPts'; pts: number }
  | { t: 'watch'; on: boolean }
  | { t: 'battery'; pct: number; charging?: boolean }
  | { t: 'gps'; q: GpsQuality }
  | { t: 'rematch' }
  | { t: 'safeDrop'; at: LatLng };

/** Everything needed to play a finished round back on the map (sent once, after the round). */
export interface Replay {
  round: number;
  mode: Mode;
  /** Wall clock when the round started and ended. Every time below is seconds after `start`. */
  start: number;
  end: number;
  headSec: number;
  players: { pid: string; name: string; emoji: string; color: string; team: Team; agent?: boolean; pts: [number, number, number][] }[];
  tags: { t: number; pid: string; by?: string; how?: CaughtHow; lat: number; lng: number }[];
  zones: { t: number; shape: ZoneShape }[];
  /** No-go areas as they were in the round. */
  nogo?: ZoneShape[];
}

export interface CommandResult {
  ok: boolean;
  error?: string;
  /** Optional user-facing message for the sender. */
  msg?: string;
}

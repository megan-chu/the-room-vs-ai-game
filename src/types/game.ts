/** Boss-matchup elements. Water is the always-available starter weapon. */
export type Element = "fire" | "ice" | "lightning";
export type ElementOrNone = Element | "none";
export type Weapon = "water" | Element;
export type Tool = "double" | "shield" | "rapid";
export type Target = "boss" | "minion";
export type Zone = "left" | "center" | "right";
export type ZoneOrNone = Zone | "none";
export type BossForm = "kraken" | "megalodon" | "kong" | "hydra";
export type GameStatus = "waiting" | "active" | "victory";

export interface GameState {
  id: 1;
  status: GameStatus;
  hp: number;
  max_hp: number;
  boss_form: BossForm;
  boss_title: string;
  immune_element: ElementOrNone;
  weak_element: ElementOrNone;
  target_zone: ZoneOrNone;
  last_taunt: string;
  starts_at: string | null;
  updated_at: string;
  last_adapted_at: string | null;
}

export interface Player {
  id: string;
  zone: Zone;
  unlocked: Weapon[];
  minion_kills: number;
  ult_charge: number;
  tools: Tool[];
  double_until: string | null;
  rapid_until: string | null;
  shield_until: string | null;
}

export interface Minion {
  id: string;
  kind: "slime" | "bat" | "crab";
  hp: number;
  max_hp: number;
  drop_tool: Tool;
  lane: number;
  alive: boolean;
  spawned_at: string;
}

export interface MinionHitResult {
  hit: boolean;
  reason?: string;
  damage?: number;
  minion_id?: string;
  minion_hp?: number;
  killed?: boolean;
  drop?: Tool | null;
  player?: Player;
}

export interface AttackRow {
  id: string;
  element: Weapon;
  target: "boss" | "minion" | "ultimate";
  zone: Zone;
  damage: number;
  player_id: string | null;
  created_at: string;
}

export interface AttackResult {
  damage: number;
  new_hp?: number;
  status?: GameStatus;
  reason?: string;
}

/** Slim state the stage rebroadcasts to phones over Realtime Broadcast. */
export type BroadcastState = Pick<
  GameState,
  "status" | "hp" | "max_hp" | "boss_form" | "boss_title" | "immune_element" | "weak_element" | "target_zone" | "starts_at"
> & { players: number; minions: number; sent_at?: number };

export interface BossAdaptation {
  boss_form: BossForm;
  boss_title: string;
  immune_element: Element;
  weak_element: Element;
  target_zone: ZoneOrNone;
  taunt: string;
}

export interface AdaptResponse {
  skipped?: boolean;
  reason?: string;
  adaptation?: BossAdaptation;
  audioBase64?: string | null;
}

export const ELEMENTS: readonly Element[] = ["fire", "ice", "lightning"] as const;
export const WEAPONS: readonly Weapon[] = ["water", "fire", "ice", "lightning"] as const;
export const ZONES: readonly Zone[] = ["left", "center", "right"] as const;

export const BOSS_TITLES: Record<BossForm, string> = {
  kraken: "THE DEEP-SEA KRAKEN",
  megalodon: "MEGALODON APEX",
  kong: "THE ATOMIC TITAN APE",
  hydra: "THE THREE-HEADED HYDRA",
};

export const ELEMENT_META: Record<Weapon, { label: string; emoji: string; color: string }> = {
  water: { label: "WATER", emoji: "💧", color: "#3b82f6" },
  fire: { label: "FIRE", emoji: "🔥", color: "#ff5a1f" },
  ice: { label: "ICE", emoji: "❄️", color: "#5ecbff" },
  lightning: { label: "LIGHTNING", emoji: "⚡", color: "#ffe14d" },
};

export const ZONE_META: Record<Zone, { label: string }> = {
  left: { label: "Left Wing" },
  center: { label: "Center" },
  right: { label: "Right Wing" },
};

export const HP_PRESETS = [
  { label: "Small", hp: 5_000 },
  { label: "Medium", hp: 25_000 },
  { label: "Large", hp: 60_000 },
  { label: "Huge", hp: 150_000 },
] as const;

export const DAMAGE = { water: 5, immune: 0, weak: 25, normal: 10 } as const;

/** Minion kill credits needed to unlock each element (mirrors unlocks_for_kills in SQL). */
export const UNLOCK_AT: Record<Weapon, number> = { water: 0, fire: 2, ice: 4, lightning: 6 };

export const TOOL_META: Record<Tool, { label: string; emoji: string; seconds: number; help: string }> = {
  double: { label: "Double Damage", emoji: "💥", seconds: 10, help: "2× damage for 10s" },
  shield: { label: "Shield", emoji: "🛡️", seconds: 15, help: "Ignore the boss attack on your wing for 15s" },
  rapid: { label: "Rapid Fire", emoji: "🌀", seconds: 10, help: "Tap faster for 10s" },
};

/** Lobby countdown so players have time to scan the QR. The host can still press "Start now" early. */
export const LOBBY_COUNTDOWN_SECONDS = 45;
export const RAPID_TAPS_PER_SECOND = 14;
export const ADAPT_INTERVAL_MS = 15_000;
export const MAX_TAPS_PER_SECOND = 12;

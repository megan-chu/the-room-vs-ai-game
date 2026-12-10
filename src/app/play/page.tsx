"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BossCreature, MinionCreature } from "@/components/creatures";
import {
  computeDamage,
  ensureAnonSession,
  fetchGameState,
  fetchMyPlayer,
  fireUltimate,
  getSupabase,
  hitMinion,
  joinGame,
  registerAttack,
  INPUT_CHANNEL,
  ROOM_CHANNEL,
  useTool as activateTool,
} from "@/lib/supabase";
import {
  playAttackSound,
  playCriticalSound,
  playImmuneSound,
  playMinionPop,
  playUnlockSound,
  primeAudio,
} from "@/lib/sound";
import {
  ELEMENT_META,
  MAX_TAPS_PER_SECOND,
  RAPID_TAPS_PER_SECOND,
  TOOL_META,
  UNLOCK_AT,
  WEAPONS,
  ZONES,
  ZONE_META,
  type BroadcastState,
  type Player,
  type Target,
  type Tool,
  type Weapon,
  type Zone,
} from "@/types/game";

const ZONE_KEY = "room-vs-ai:zone";
const POPUP_POOL = 12;

type Phase = "auth" | "pick-zone" | "joining" | "ready" | "error";

function formatCountdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function PlayPage() {
  const [phase, setPhase] = useState<Phase>("auth");
  const [errorMsg, setErrorMsg] = useState("");
  const [zone, setZone] = useState<Zone | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [game, setGame] = useState<BroadcastState | null>(null);
  const [selectedWeapon, setSelectedWeapon] = useState<Weapon>("water");
  const [aimY, setAimY] = useState(0.45);
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [rtt, setRtt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const uidRef = useRef<string | null>(null);
  const playerRef = useRef<Player | null>(null);
  const gameRef = useRef<BroadcastState | null>(null);
  const tapTimes = useRef<number[]>([]);
  const popupLayer = useRef<HTMLDivElement>(null);
  const popupIdx = useRef(0);
  const lastBroadcast = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const roomChannel = useRef<ReturnType<ReturnType<typeof getSupabase>["channel"]> | null>(null);
  const aimBase = useRef<number | null>(null);
  const aimRef = useRef(0.45);
  const lastRttReport = useRef(0);

  playerRef.current = player;
  gameRef.current = game;

  const enableMotionAim = async () => {
    const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<PermissionState>;
    };
    if (orientation.requestPermission) {
      const permission = await orientation.requestPermission();
      if (permission !== "granted") return showToast("Allow motion access to aim with your phone");
    }
    setMotionEnabled(true);
  };

  useEffect(() => {
    if (!motionEnabled) return;
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta == null) return;
      if (aimBase.current == null) aimBase.current = event.beta;
      const next = Math.max(0.2, Math.min(0.9, 0.45 - (event.beta - aimBase.current) / 75));
      aimRef.current = next;
      setAimY(next);
    };
    window.addEventListener("deviceorientation", onOrientation);
    return () => window.removeEventListener("deviceorientation", onOrientation);
  }, [motionEnabled]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  /** Merge a fresh player row and celebrate anything newly unlocked. */
  const applyPlayer = useCallback(
    (next: Player) => {
      const prev = playerRef.current;
      if (prev) {
        const newWeapons = next.unlocked.filter((w) => !prev.unlocked.includes(w));
        if (newWeapons.length) {
          playUnlockSound();
          navigator.vibrate?.([40, 40, 80]);
          showToast(`${ELEMENT_META[newWeapons[0]].emoji} ${ELEMENT_META[newWeapons[0]].label} UNLOCKED!`);
        } else if (next.ult_charge >= 100 && prev.ult_charge < 100) {
          playUnlockSound();
          showToast("⚡ MEGA BLAST READY!");
        }
      }
      setPlayer(next);
    },
    [showToast],
  );

  // 1) Silent anonymous sign-in, then auto-join with the saved zone.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const uid = await ensureAnonSession();
      if (cancelled) return;
      if (!uid) {
        setErrorMsg("Couldn't connect. Check your Wi-Fi and reload.");
        setPhase("error");
        return;
      }
      uidRef.current = uid;
      // No wings: everyone joins the same side of the room automatically.
      setZone("center");
      setPhase("joining");
      const row = await joinGame("center");
      if (cancelled) return;
      if (row) {
        setPlayer(row);
        setPhase("ready");
      } else {
        setErrorMsg("Couldn't join the battle. Is the game set up? Reload to retry.");
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 2) Game state: stage broadcast (cheap fan-out) with a polling fallback.
  useEffect(() => {
    if (phase !== "ready") return;
    const sb = getSupabase();
    const channel = sb
      .channel(ROOM_CHANNEL, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "state" }, ({ payload }) => {
        lastBroadcast.current = Date.now();
        setGame(payload as BroadcastState);
      })
      .subscribe();
    // Shots go to a stage-only channel over HTTP: this phone never joins it,
    // so it never receives other players' shots (keeps Realtime traffic linear, not N²).
    roomChannel.current = sb.channel(INPUT_CHANNEL);

    const poll = async () => {
      if (Date.now() - lastBroadcast.current < 3000) return;
      const s = await fetchGameState();
      if (s) {
        setGame((g) => ({
          status: s.status,
          hp: s.hp,
          max_hp: s.max_hp,
          boss_form: s.boss_form,
          boss_title: s.boss_title,
          immune_element: s.immune_element,
          weak_element: s.weak_element,
          target_zone: s.target_zone,
          starts_at: s.starts_at,
          players: g?.players ?? 0,
          minions: g?.minions ?? 0,
        }));
      }
    };
    void poll();
    const id = window.setInterval(poll, 3000);
    return () => {
      roomChannel.current = null;
      window.clearInterval(id);
      void sb.removeChannel(channel);
    };
  }, [phase]);

  // 3) My player row: unlocks and charge earned from assists arrive via Realtime.
  useEffect(() => {
    const uid = uidRef.current;
    if (phase !== "ready" || !uid) return;
    const sb = getSupabase();
    const channel = sb
      .channel(`player-${uid}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "players", filter: `id=eq.${uid}` },
        ({ new: row }) => applyPlayer(row as Player),
      )
      .subscribe();
    const refresh = window.setInterval(async () => {
      const row = await fetchMyPlayer(uid);
      if (row) applyPlayer(row);
    }, 10000);
    return () => {
      window.clearInterval(refresh);
      void sb.removeChannel(channel);
    };
  }, [phase, applyPlayer]);

  // 1 Hz clock for countdowns and tool timers.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const pickZone = async (z: Zone) => {
    primeAudio();
    sessionStorage.setItem(ZONE_KEY, z);
    setZone(z);
    setPhase("joining");
    const row = await joinGame(z);
    if (row) {
      setPlayer(row);
      setPhase("ready");
    } else {
      setErrorMsg("Couldn't join the battle. Is the game set up? Reload to retry.");
      setPhase("error");
    }
  };

  /** Pooled floating damage text, animated on the compositor. */
  const popup = (text: string, color: string, x: number, y: number) => {
    const layer = popupLayer.current;
    if (!layer) return;
    const el = layer.children[popupIdx.current % POPUP_POOL] as HTMLElement;
    popupIdx.current++;
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.animate(
      [
        { transform: "translate3d(-50%, 0, 0) scale(0.8)", opacity: 1 },
        { transform: "translate3d(-50%, -90px, 0) scale(1.15)", opacity: 0 },
      ],
      { duration: 700, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  };

  /** RTT = time for this phone's own attack call; shown on the phone, shared with the stage every ~10 s. */
  const reportRtt = (ms: number) => {
    const rounded = Math.round(ms);
    setRtt(rounded);
    const nowMs = Date.now();
    if (nowMs - lastRttReport.current < 10_000) return;
    lastRttReport.current = nowMs;
    void roomChannel.current?.httpSend("rtt", { rtt: rounded }).catch(() => undefined);
  };

  const allowTap = () => {
    const p = playerRef.current;
    const rapid = p?.rapid_until && Date.parse(p.rapid_until) > Date.now();
    const limit = rapid ? RAPID_TAPS_PER_SECOND : MAX_TAPS_PER_SECOND;
    const t = performance.now();
    const recent = tapTimes.current.filter((x) => t - x < 1000);
    tapTimes.current = recent;
    if (recent.length >= limit) return false;
    recent.push(t);
    return true;
  };

  /** pointerdown: local feedback first (<5 ms), network second (fire-and-forget). */
  /** Quick local hit flash on the tapped monster (compositor-only animation). */
  const flash = (el: HTMLElement) => {
    el.animate(
      [
        { transform: "scale(1)", filter: "brightness(1)" },
        { transform: "scale(.92) translateX(-4px)", filter: "brightness(2.2)" },
        { transform: "scale(1)", filter: "brightness(1)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  };

  const shoot = (weapon: Weapon, e: React.PointerEvent<HTMLButtonElement>, forced?: Target) => {
    const p = playerRef.current;
    const g = gameRef.current;
    if (!p || !g || g.status !== "active") return;
    if (!p.unlocked.includes(weapon)) {
      showToast(`🔒 Kill ${UNLOCK_AT[weapon]} minions to unlock ${ELEMENT_META[weapon].label}`);
      return;
    }
    if (!allowTap()) return;

    // The stage boss is high on screen; minions are near the bottom.
    // Tilt above/below this line to choose which server action receives the shot.
    // No minions left? Don't waste the shot: it goes to the boss instead.
    const shotTarget: Target = forced === "boss" ? "boss" : (forced === "minion" || aimRef.current >= 0.62) && g.minions > 0 ? "minion" : "boss";
    if (forced) aimRef.current = shotTarget === "minion" ? 0.8 : 0.35; // stage draws the shot toward what was tapped
    const sentAt = performance.now();

    const x = e.clientX;
    const y = e.clientY - 40;
    navigator.vibrate?.(30);
    playAttackSound(weapon);

    const shotPayload = {
      shotId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      weapon,
      target: shotTarget,
      zone: p.zone,
      aimY: aimRef.current,
      at: Date.now(),
    };
    void (async () => {
      const channel = roomChannel.current;
      if (!channel) {
        showToast("Stage connection is not ready. Rejoin the room.");
        return;
      }
      const fallback = async () => {
        const response = await channel.send({ type: "broadcast", event: "shot", payload: shotPayload });
        if (response !== "ok") showToast("Shot couldn't sync to the stage. Check the connection.");
      };
      try {
        const response = await channel.httpSend("shot", shotPayload);
        if (!response.success) await fallback();
      } catch {
        // The legacy batch endpoint supports older Realtime servers. The stage
        // deduplicates by shotId if the HTTP request reached it before failing.
        try {
          await fallback();
        } catch {
          showToast("Shot couldn't sync to the stage. Check the connection.");
        }
      }
    })();

    if (shotTarget === "minion") {
      popup(`👾 -${weapon === "water" ? 5 : 10}`, ELEMENT_META[weapon].color, x, y);
      void hitMinion(weapon).then((res) => {
        reportRtt(performance.now() - sentAt);
        if (!res) {
          showToast("Minion shot didn't register. Check your connection.");
          return;
        }
        if (res.reason === "no_minions") {
          showToast("No minions right now. Aim up at the boss!");
          return;
        }
        if (res.killed) {
          playMinionPop();
          if (res.drop) showToast(`${TOOL_META[res.drop].emoji} You got ${TOOL_META[res.drop].label}!`);
        }
        if (res.player) applyPlayer(res.player);
      });
      return;
    }

    const dmg = computeDamage(weapon, g, p);
    if (dmg === 0) {
      playImmuneSound();
      popup("IMMUNE! 0", "#9ca3af", x, y);
    } else if (weapon !== "water" && weapon === g.weak_element) {
      playCriticalSound();
      popup(`CRITICAL! -${dmg}`, "#fde047", x, y);
    } else {
      popup(`HIT -${dmg}`, ELEMENT_META[weapon].color, x, y);
    }
    void registerAttack(weapon).then((result) => {
      reportRtt(performance.now() - sentAt);
      if (!result) {
        showToast("Boss shot didn't register. Check your connection.");
      } else if (result.reason === "rate_limited") {
        showToast("Too fast—let the shots land!");
      } else if (result.reason === "not_active") {
        showToast("The battle isn't active yet.");
      }
    });
  };

  const onUseTool = async (tool: Tool) => {
    navigator.vibrate?.(50);
    const row = await activateTool(tool);
    if (row) {
      setPlayer(row);
      showToast(`${TOOL_META[tool].emoji} ${TOOL_META[tool].label} active!`);
    }
  };

  const onUltimate = async (e: React.PointerEvent<HTMLButtonElement>) => {
    navigator.vibrate?.([80, 40, 160]);
    playCriticalSound();
    popup("MEGA BLAST!", "#fde047", e.clientX, e.clientY - 40);
    const res = await fireUltimate();
    if (res && res.damage > 0) showToast(`💥 MEGA BLAST -${res.damage}!`);
    const uid = uidRef.current;
    if (uid) {
      const row = await fetchMyPlayer(uid);
      if (row) setPlayer(row);
    }
  };

  // ---------------------------------------------------------------- render

  const danger = game?.status === "active" && player && game.target_zone === player.zone;
  const shieldLeft = player?.shield_until ? Date.parse(player.shield_until) - now : 0;
  const doubleLeft = player?.double_until ? Date.parse(player.double_until) - now : 0;
  const rapidLeft = player?.rapid_until ? Date.parse(player.rapid_until) - now : 0;

  return (
    <main
      className={`relative flex h-dvh touch-manipulation select-none flex-col overflow-hidden p-4 ${
        danger && shieldLeft <= 0 ? "animate-[danger_0.6s_ease-in-out_infinite]" : ""
      }`}
      onPointerDownCapture={() => primeAudio()}
    >
      <header className="flex items-center justify-between text-xs text-white/50">
        <span className="font-bold tracking-widest">THE ROOM vs THE AI</span>
        <span>
          {phase === "ready" ? "● connected" : phase === "error" ? "✕ offline" : "○ joining…"}
        </span>
      </header>

      {phase === "ready" && (
        <div className="absolute right-4 top-10 z-10 rounded-full bg-white/10 px-2 py-1 font-mono text-[10px] text-white/60">
          RTT {rtt == null ? "--" : `${rtt}ms`}
        </div>
      )}

      {phase === "error" && (
        <section className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <p className="text-lg">{errorMsg}</p>
          <button className="rounded-xl bg-white/10 px-6 py-3" onPointerDown={() => window.location.reload()}>
            Reload
          </button>
        </section>
      )}

      {(phase === "auth" || phase === "joining") && (
        <section className="flex flex-1 items-center justify-center text-white/60">Joining the battle…</section>
      )}

      {phase === "pick-zone" && (
        <section className="flex flex-1 flex-col justify-center gap-4">
          <h1 className="text-center text-3xl font-black">Where are you sitting?</h1>
          <p className="text-center text-sm text-white/60">Your side of the room fights together.</p>
          {ZONES.map((z) => (
            <button
              key={z}
              onPointerDown={() => void pickZone(z)}
              className="rounded-2xl border border-white/15 bg-white/5 py-8 text-2xl font-bold active:scale-95"
            >
              {ZONE_META[z].label}
            </button>
          ))}
        </section>
      )}

      {phase === "ready" && player && (!game || game.status === "waiting") && (
        <section className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
          <div className="text-6xl">💧</div>
          <h1 className="text-3xl font-black">You&apos;re in!</h1>
          {game && (
            <p className="text-white/70">
              {game.players} player{game.players === 1 ? "" : "s"} joined
            </p>
          )}
          <div className="rounded-2xl bg-white/5 px-8 py-5">
            {game?.starts_at ? (
              <>
                <p className="text-xs tracking-widest text-white/50">BATTLE STARTS IN</p>
                <p className="font-mono text-5xl font-black">
                  {formatCountdown(Date.parse(game.starts_at) - now)}
                </p>
              </>
            ) : (
              <p className="animate-pulse text-xl font-black">Waiting for the host to start…</p>
            )}
          </div>
          <ul className="max-w-xs space-y-1 text-left text-sm text-white/60">
            <li>💧 You start with Water.</li>
            <li>👾 Shoot minions to unlock 🔥 ❄️ ⚡ and win tools.</li>
            <li>🐙 Hit the boss with its weakness for critical damage.</li>
          </ul>
        </section>
      )}

      {phase === "ready" && player && game?.status === "victory" && (
        <section className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <div className="text-7xl">🏆</div>
          <h1 className="text-4xl font-black">VICTORY!</h1>
          <p className="text-white/70">Marina Bay is saved. Look at the big screen for the top players!</p>
          <p className="text-sm text-white/50">Minions defeated with your help: {player.minion_kills}</p>
        </section>
      )}

      {phase === "ready" && player && game?.status === "active" && (
        <section className="mt-2 flex flex-1 flex-col gap-3">
          {/* Boss summary */}
          <div>
            <div className="flex items-baseline justify-between">
              <h2 className="truncate text-lg font-black">{game.boss_title}</h2>
              {game.immune_element !== "none" && (
                <span className="rounded bg-white/10 px-2 py-0.5 text-xs">
                  IMMUNE {ELEMENT_META[game.immune_element].emoji}
                </span>
              )}
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-fire to-lightning transition-[width] duration-300"
                style={{ width: `${(game.hp / game.max_hp) * 100}%` }}
              />
            </div>
          </div>

          {/* Mini arena: the same boss and crabs as the big screen. Tap a monster to shoot it. */}
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#0b2236] to-[#04101b]">
            <button
              aria-label={`Shoot ${game.boss_title}`}
              onPointerDown={(e) => {
                flash(e.currentTarget);
                shoot(selectedWeapon, e, "boss");
              }}
              className="mx-auto block w-[78%] touch-manipulation pt-2"
            >
              <BossCreature form={game.boss_form} />
            </button>
            <div className="flex min-h-14 flex-wrap items-end justify-center gap-1 px-2 pb-2">
              {game.minions > 0 ? (
                Array.from({ length: Math.min(game.minions, 8) }, (_, i) => (
                  <button
                    key={i}
                    aria-label="Shoot a crab"
                    onPointerDown={(e) => {
                      flash(e.currentTarget);
                      shoot(selectedWeapon, e, "minion");
                    }}
                    className="touch-manipulation"
                  >
                    <MinionCreature kind="crab" />
                  </button>
                ))
              ) : (
                <p className="py-4 text-xs text-white/50">No crabs right now. Hit the boss!</p>
              )}
              {game.minions > 8 && <span className="self-center text-xs font-bold text-white/60">+{game.minions - 8}</span>}
            </div>
            <p className="pointer-events-none absolute left-3 top-2 text-[10px] font-black tracking-widest text-white/50">
              TAP A MONSTER TO SHOOT
            </p>
          </div>

          {danger && (
            <div className="rounded-xl bg-red-600 px-3 py-2 text-center text-sm font-black">
              {shieldLeft > 0
                ? `🛡️ SHIELDED (${Math.ceil(shieldLeft / 1000)}s)`
                : `⚠️ ${game.boss_title} IS ATTACKING THE ROOM! Half damage, use a 🛡️ Shield!`}
            </div>
          )}

          <div className="rounded-xl bg-white/5 px-4 py-2 text-center text-sm font-bold text-white/75">
            Aiming at {aimY >= 0.62 ? `👾 MINIONS · ${game.minions} left` : "🐙 THE BOSS"}
          </div>

          {/* Choose a weapon, then fire with the large shoot button. */}
          <div className="grid flex-1 grid-cols-2 gap-3">
            {WEAPONS.map((w) => {
              const locked = !player.unlocked.includes(w);
              return (
                <button
                  key={w}
                  onPointerDown={() => !locked && setSelectedWeapon(w)}
                  style={{ backgroundColor: locked ? undefined : ELEMENT_META[w].color }}
                  className={`flex flex-col items-center justify-center rounded-3xl text-2xl font-black transition-transform duration-75 active:scale-90 ${
                    locked ? "bg-white/5 text-white/30" : `text-black ${selectedWeapon === w ? "ring-4 ring-white" : "opacity-70"}`
                  } ${w === "water" ? "text-white" : ""}`}
                >
                  <span className="text-4xl">{locked ? "🔒" : ELEMENT_META[w].emoji}</span>
                  <span>{ELEMENT_META[w].label}</span>
                  {locked && (
                    <span className="text-xs font-normal">
                      {player.minion_kills}/{UNLOCK_AT[w]} minions
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            onPointerDown={(e) => shoot(selectedWeapon, e)}
            className="h-20 rounded-3xl bg-fire text-3xl font-black text-black shadow-[0_0_30px_rgba(255,90,31,.35)] active:scale-95"
          >
            SHOOT {ELEMENT_META[selectedWeapon].emoji}
            <span className="mt-1 block text-xs font-bold tracking-widest text-black/65">
              {aimY >= 0.62
                ? `${selectedWeapon === "water" ? 5 : 10} DAMAGE / HIT`
                : `${computeDamage(selectedWeapon, game, player)} DAMAGE / HIT`}
            </span>
          </button>

          {/* Tools + ultimate */}
          <div className="flex items-center gap-2">
            {(["double", "shield", "rapid"] as const).map((tool) => {
              const count = player.tools.filter((t) => t === tool).length;
              const left = tool === "double" ? doubleLeft : tool === "shield" ? shieldLeft : rapidLeft;
              return (
                <button
                  key={tool}
                  disabled={count === 0 && left <= 0}
                  onPointerDown={() => count > 0 && left <= 0 && void onUseTool(tool)}
                  className={`relative flex-1 rounded-xl py-3 text-xl ${
                    left > 0 ? "bg-emerald-500 text-black" : count > 0 ? "bg-white/15" : "bg-white/5 opacity-40"
                  }`}
                  title={TOOL_META[tool].help}
                >
                  {TOOL_META[tool].emoji}
                  <span className="ml-1 text-xs">{left > 0 ? `${Math.ceil(left / 1000)}s` : `×${count}`}</span>
                </button>
              );
            })}
          </div>
          <button
            disabled={player.ult_charge < 100}
            onPointerDown={(e) => player.ult_charge >= 100 && void onUltimate(e)}
            className="relative h-14 overflow-hidden rounded-2xl bg-white/5 font-black"
          >
            <span
              className="absolute inset-y-0 left-0 bg-gradient-to-r from-purple-600 to-fuchsia-400 transition-[width] duration-300"
              style={{ width: `${player.ult_charge}%` }}
            />
            <span className="relative">
              {player.ult_charge >= 100 ? "💥 MEGA BLAST, TAP NOW!" : `MEGA BLAST ${player.ult_charge}%`}
            </span>
          </button>
        </section>
      )}

      {toast && (
        <div className="pointer-events-none absolute inset-x-4 top-16 z-30 rounded-2xl bg-black/85 px-4 py-3 text-center text-lg font-black">
          {toast}
        </div>
      )}

      <div ref={popupLayer} className="pointer-events-none fixed inset-0 z-40" aria-hidden>
        {Array.from({ length: POPUP_POOL }, (_, i) => (
          <span
            key={i}
            className="absolute whitespace-nowrap text-2xl font-black opacity-0 [text-shadow:0_2px_8px_rgba(0,0,0,.8)]"
          />
        ))}
      </div>
    </main>
  );
}

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Crosshair, ScanLine, Smartphone, Zap } from "lucide-react";
import { MinionCreature } from "@/components/creatures";
import thumbnail from "../../docs/thumbnail.jpg";

const tech = ["Supabase Realtime", "Anonymous Auth", "Edge Functions", "gpt-6-luna"];
const crabWave = [
  { x: 3, y: 13, size: 0.44 }, { x: 13, y: 6, size: 0.62 },
  { x: 23, y: 17, size: 0.48 }, { x: 34, y: 7, size: 0.78 },
  { x: 45, y: 14, size: 0.56 }, { x: 56, y: 5, size: 0.86 },
  { x: 68, y: 16, size: 0.5 }, { x: 79, y: 7, size: 0.72 },
  { x: 91, y: 13, size: 0.55 }, { x: 99, y: 4, size: 0.82 },
];

function CrabWave({ compact = false }: { compact?: boolean }) {
  const crabs = compact
    ? crabWave.slice(0, 6).map((crab, index) => ({ ...crab, x: [5, 23, 41, 59, 77, 95][index] }))
    : crabWave;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {crabs.map((crab, index) => (
        <span
          key={index}
          className="absolute"
          style={{ left: `${crab.x}%`, bottom: `${crab.y}%` }}
        >
          <span className="block -translate-x-1/2" style={{ transform: `translateX(-50%) scale(${crab.size})` }}>
            <span
              className="block origin-bottom"
              style={{ animation: `landing-crab-run .42s ease-in-out ${index * -0.07}s infinite` }}
            >
              <MinionCreature kind="crab" />
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <main className="min-h-dvh overflow-hidden bg-[#07152f] text-white">
      <section className="mx-auto max-w-[1536px]">
        {/* The README thumbnail is the desktop hero artwork, so the site and project overview stay visually consistent. */}
        <div className="relative hidden sm:block">
          <Image
            src={thumbnail}
            alt="The Room vs The AI: a kraken above the Marina Bay skyline as crabs march toward the audience"
            priority
            sizes="100vw"
            className="h-auto w-full"
          />
          <CrabWave />
          <p className="sr-only">
            Live at Marina Bay. The Room vs The AI. Scan. Tap. Survive. The whole room fights one AI kaiju that learns from every attack and mutates every 15 seconds.
          </p>
        </div>

        {/* On phones, crop the same artwork to the monster side and render the README copy as readable HTML. */}
        <div className="sm:hidden">
          <div className="relative h-[300px] overflow-hidden">
            <Image
              src={thumbnail}
              alt=""
              aria-hidden
              priority
              fill
              sizes="100vw"
              className="object-cover object-left"
            />
            <CrabWave compact />
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#07152f] to-transparent" />
          </div>
          <div className="px-5 pb-5">
            <p className="text-[10px] font-black tracking-[.32em] text-cyan-200/70">LIVE · MARINA BAY</p>
            <h1 className="mt-2 text-4xl font-black leading-[.92] tracking-tight">
              The Room <span className="text-fire">vs</span><br />The AI
            </h1>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/70">
              Scan. Tap. Survive. The whole room fights one AI kaiju that learns from every attack and mutates every 15 seconds.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {tech.map((name) => (
                <span key={name} className="rounded-full border border-white/15 bg-white/[.07] px-2.5 py-1 text-[10px] font-bold text-white/75">
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-stretch justify-center gap-3 px-5 pb-10 sm:flex-row sm:px-8 sm:pb-12">
          <Link
            href="/play"
            className="inline-flex min-h-14 items-center justify-center gap-3 rounded-xl bg-fire px-6 font-black text-[#1a0b05] shadow-[0_8px_32px_rgba(255,90,31,.22)] transition hover:-translate-y-0.5 hover:brightness-110"
          >
            <Smartphone size={18} /> Join the fight <ArrowRight size={17} />
          </Link>
          <Link
            href="/stage"
            className="inline-flex min-h-14 items-center justify-center gap-3 rounded-xl border border-white/15 bg-white/[.04] px-6 font-bold text-white/85 transition hover:bg-white/[.08]"
          >
            <ScanLine size={18} /> Open projector stage
          </Link>
        </div>
      </section>

      <section id="how-to-play" className="border-t border-white/[.08] bg-[#050d1c] px-5 py-16 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <p className="text-xs font-black tracking-[.28em] text-cyan-200/65">HOW TO PLAY</p>
            <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-5xl">One room. One boss. Everyone fights.</h2>
            <p className="mt-4 leading-relaxed text-white/55 sm:text-lg">
              The projector is the battlefield. Your phone is the controller. Every shot hits the same monster on the big screen.
            </p>
          </div>

          <div className="mt-9 grid gap-4 md:grid-cols-3">
            {[
              { icon: ScanLine, title: "Join the room", copy: "Scan the QR code on the stage, choose a wing, and join without signing up." },
              { icon: Crosshair, title: "Aim and shoot", copy: "Use your phone to aim at the boss or tap a crab before it reaches the screen." },
              { icon: Zap, title: "Adapt together", copy: "The AI learns from the room's attacks, changes its defenses, and mutates every 15 seconds." },
            ].map(({ icon: Icon, title, copy }, index) => (
              <article key={title} className="rounded-2xl border border-white/[.09] bg-white/[.035] p-6 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black tracking-[.2em] text-fire">0{index + 1}</span>
                  <Icon size={19} className="text-cyan-100/70" />
                </div>
                <h3 className="mt-6 text-xl font-black">{title}</h3>
                <p className="mt-2 leading-relaxed text-white/55">{copy}</p>
              </article>
            ))}
          </div>

          <footer className="mt-12 flex flex-col justify-between gap-3 border-t border-white/[.08] pt-6 text-xs font-semibold text-white/40 sm:flex-row">
            <span>THE ROOM VS THE AI · BUILT IN SINGAPORE</span>
            <Link href="/stage" className="transition hover:text-white">Open the projector stage <ArrowRight className="ml-1 inline" size={13} /></Link>
          </footer>
        </div>
      </section>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { img } from "@/lib/tmdb-constants";
import type { MediaItem } from "@/lib/tmdb";
import { PlayerModal } from "@/components/streaming/PlayerModal";
import { useTVNav } from "./use-tv-nav";

/**
 * TV mode — a remote-first, 10-foot interface shared by every television
 * platform. tvOS and Android TV wrappers load exactly this route in a
 * WebView; TV browsers land here through middleware UA redirect. Navigation
 * is arrow-key/Enter/Back only (see use-tv-nav); everything focusable
 * carries `data-tv`.
 */

type Ch = { id: string; name: string; logo: string; group: string; src: string };

type Screen =
  | { kind: "home" }
  | { kind: "live" }
  | { kind: "grid"; title: string; path: string; media: "movie" | "tv" }
  | { kind: "search" }
  | { kind: "seasons"; item: MediaItem }
  | { kind: "episodes"; item: MediaItem; season: number };

const TABS = [
  { kind: "home", label: "Home" },
  { kind: "live", label: "Live TV" },
  { kind: "movies", label: "Movies" },
  { kind: "tvshows", label: "TV Shows" },
  { kind: "search", label: "Search" },
] as const;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

/** Keep the raw TMDB shape — PlayerModal and the search proxy both speak it —
 *  only tagging media_type so movies and shows route correctly. */
function toMedia(r: Record<string, unknown>, fallback: "movie" | "tv"): MediaItem | null {
  const item = r as unknown as MediaItem;
  const title = item.title ?? item.name;
  if (!title || !(item.poster_path ?? item.backdrop_path)) return null;
  if (!item.media_type) item.media_type = fallback;
  return item;
}

const IMG_FALLBACK =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="100%" height="100%" fill="#1c1c26"/><text x="50%" y="50%" fill="#666" font-family="sans-serif" font-size="24" text-anchor="middle">No poster</text></svg>',
  );

function Card({
  item,
  onOpen,
}: {
  item: MediaItem;
  onOpen: (i: MediaItem) => void;
}) {
  const name = item.title ?? item.name ?? "";
  const year = (item.release_date ?? item.first_air_date ?? "").slice(0, 4);
  const rating = item.vote_average ?? 0;
  return (
    <button
      data-tv
      onClick={() => onOpen(item)}
      className="group relative shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10 transition-transform duration-150 w-[190px] h-[285px]"
      aria-label={`${name}${year ? ` (${year})` : ""}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={item.poster_path ? img(item.poster_path, "w342") : IMG_FALLBACK}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover"
      />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-3 pb-2 pt-8">
        <p className="truncate text-base font-bold text-white">{name}</p>
        <p className="text-sm text-zinc-400">
          {year} {rating >= 7 ? `· ★ ${rating.toFixed(1)}` : ""}
        </p>
      </div>
    </button>
  );
}

function Row({ title, items, onOpen }: { title: string; items: MediaItem[]; onOpen: (i: MediaItem) => void }) {
  if (!items.length) return null;
  return (
    <section className="mb-8">
      <h2 className="mb-3 px-2 text-2xl font-extrabold text-white">{title}</h2>
      <div className="flex gap-4 overflow-x-auto px-2 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((i) => (
          <Card key={`${i.media_type}-${i.id}`} item={i} onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

function TopBar({ current, go }: { current: string; go: (k: string) => void }) {
  return (
    <nav className="flex items-center gap-3 px-2 pb-6 pt-2">
      <span className="mr-4 text-2xl font-black tracking-tight text-red-500">POPCORN<span className="text-white">TV</span></span>
      {TABS.map((t) => (
        <button
          key={t.kind}
          data-tv
          onClick={() => go(t.kind)}
          className={`rounded-lg px-5 py-2.5 text-xl font-bold transition ${
            current === t.kind ? "bg-red-600 text-white" : "bg-white/5 text-zinc-300 ring-1 ring-white/10"
          }`}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}

/** fullscreen HLS live channel with a minimal overlay (channel + back hint) */
function LivePlayer({ ch, onClose }: { ch: Ch; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    setErr(null);
    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(ch.src);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (d.fatal) setErr("This channel is not reachable right now — pick another one.");
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = ch.src;
    } else {
      setErr("No HLS support in this browser.");
    }
    video.play().catch(() => {});
    return () => hls?.destroy();
  }, [ch.src]);
  return (
    <div className="fixed inset-0 z-[100] bg-black" data-tv-scope>
      <video ref={videoRef} className="h-full w-full object-contain" playsInline autoPlay controls />
      {err && (
        <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-black/85 px-8 py-5">
          <p className="text-2xl font-bold text-white">
            {ch.name} <span className="ml-3 text-lg font-normal text-red-400">{err}</span>
          </p>
          <button data-tv onClick={onClose} className="rounded-lg bg-red-600 px-6 py-3 text-xl font-bold text-white">
            Back
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-8 py-4">
        <p className="text-2xl font-bold text-white drop-shadow">{ch.name}</p>
        <p className="text-lg text-zinc-300">Press Back to return</p>
      </div>
      <button data-tv onClick={onClose} className="absolute bottom-6 right-8 rounded-lg bg-black/70 px-6 py-3 text-xl font-bold text-white ring-1 ring-white/20">
        Back
      </button>
    </div>
  );
}

export function TVHome() {
  const [stack, setStack] = useState<Screen[]>([{ kind: "home" }]);
  const [player, setPlayer] = useState<{ item: MediaItem; season?: number; episode?: number } | null>(null);
  const [playing, setPlaying] = useState<Ch | null>(null);
  const top = stack[stack.length - 1];

  const push = useCallback((s: Screen) => setStack((st) => [...st, s]), []);
  const pop = useCallback(() => {
    // overlays first: Back inside a player closes the player but keeps the
    // underlying screen (season/episode picker) exactly where it was
    if (player || playing) {
      setPlayer(null);
      setPlaying(null);
      return;
    }
    setStack((st) => (st.length > 1 ? st.slice(0, -1) : st));
  }, [player, playing]);
  const goRoot = useCallback((k: string) => {
    setPlayer(null);
    setPlaying(null);
    const kind = k === "movies" ? { kind: "grid", title: "Movies", path: "movie/popular", media: "movie" } as Screen
      : k === "tvshows" ? { kind: "grid", title: "TV Shows", path: "tv/popular", media: "tv" } as Screen
      : ({ kind: k } as Screen);
    setStack([{ kind: "home" }, ...(kind.kind === "home" ? [] : [kind])]);
  }, []);

  const openItem = useCallback(
    (item: MediaItem) => {
      if ((item.media_type ?? "movie") === "movie") setPlayer({ item });
      else push({ kind: "seasons", item });
    },
    [push],
  );

  const resetKey = `${stack.length}-${top.kind}-${player ? "p" : ""}-${playing ? "l" : ""}`;
  useTVNav(pop, true, resetKey);

  return (
    <div className="min-h-screen bg-[#0b0b11] text-white">
      <style dangerouslySetInnerHTML={{ __html: TV_CSS }} />
      {!playing && (
        <TopBar
          current={top.kind === "grid" ? (top.media === "movie" ? "movies" : "tvshows") : top.kind}
          go={goRoot}
        />
      )}

      <div className={playing ? "" : "px-4 pb-16"}>
        {top.kind === "home" && <HomeScreen onOpen={openItem} playCh={setPlaying} />}
        {top.kind === "live" && <LiveScreen playCh={setPlaying} />}
        {top.kind === "grid" && <GridScreen s={top} onOpen={openItem} />}
        {top.kind === "search" && <SearchScreen onOpen={openItem} />}
        {top.kind === "seasons" && <SeasonScreen item={top.item} onPick={(n) => push({ kind: "episodes", item: top.item, season: n })} />}
        {top.kind === "episodes" && <EpisodeScreen item={top.item} season={top.season} onPlay={(e) => setPlayer({ item: top.item, season: top.season, episode: e })} />}
      </div>

      {playing && <LivePlayer ch={playing} onClose={pop} />}

      {player && (
        <div data-tv-scope>
          <PlayerModal
            key={`tv-${player.item.id}-${player.season ?? ""}-${player.episode ?? ""}`}
            target={player}
            actions={{ openDetail: () => {}, openPlayer: (i, s, e) => setPlayer({ item: i, season: s, episode: e }) }}
            onClose={pop}
          />
        </div>
      )}
    </div>
  );
}

/* ---------------- screens ---------------- */

function HomeScreen({ onOpen, playCh }: { onOpen: (i: MediaItem) => void; playCh: (c: Ch) => void }) {
  const [rows, setRows] = useState<{ title: string; items: MediaItem[] }[]>([]);
  const [channels, setChannels] = useState<Ch[]>([]);
  const [err, setErr] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        const defs: [string, string][] = [
          ["Trending Movies", "trending/movie/week"],
          ["Trending TV Shows", "trending/tv/week"],
          ["Popular Movies", "movie/popular"],
          ["Popular TV Shows", "tv/popular"],
          ["Top Rated Movies", "movie/top_rated"],
        ];
        const out: { title: string; items: MediaItem[] }[] = [];
        for (const [title, path] of defs) {
          const d = await api<{ results: Record<string, unknown>[] }>(`/api/tmdb/${path}`, { signal: ac.signal });
          out.push({ title, items: d.results.map((r) => toMedia(r, path.includes("/movie") || path.startsWith("movie") ? "movie" : "tv")).filter(Boolean) as MediaItem[] });
        }
        setRows(out);
        const c = await api<{ channels: Ch[] }>("/api/indiatv/channels", { signal: ac.signal });
        setChannels(c.channels);
      } catch {
        if (!ac.signal.aborted) setErr(true);
      }
    })();
    return () => ac.abort();
  }, []);

  return (
    <div>
      {err && <p className="px-4 text-xl text-red-400">Could not load the catalog — check the connection and press Back.</p>}
      <Row title="Trending Movies" items={rows[0]?.items ?? []} onOpen={onOpen} />
      <Row title="Trending TV Shows" items={rows[1]?.items ?? []} onOpen={onOpen} />
      <Row title="Popular Movies" items={rows[2]?.items ?? []} onOpen={onOpen} />
      <Row title="Popular TV Shows" items={rows[3]?.items ?? []} onOpen={onOpen} />
      <Row title="Top Rated Movies" items={rows[4]?.items ?? []} onOpen={onOpen} />
      {channels.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 px-2 text-2xl font-extrabold text-white">Live TV — India</h2>
          <div className="flex gap-4 overflow-x-auto px-2 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {channels.slice(0, 30).map((c) => (
              <button
                key={c.id}
                data-tv
                onClick={() => playCh(c)}
                className="relative h-[120px] w-[210px] shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10 p-3"
              >
                {c.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.logo} alt={c.name} className="mx-auto h-[70px] w-auto object-contain" loading="lazy" />
                ) : (
                  <span className="block pt-6 text-center text-lg font-bold">{c.name}</span>
                )}
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-1 text-center text-sm font-semibold text-zinc-200">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function GridScreen({ s, onOpen }: { s: Extract<Screen, { kind: "grid" }>; onOpen: (i: MediaItem) => void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [done, setDone] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setItems([]);
    setPage(1);
    setDone(false);
  }, [s.path]);

  useEffect(() => {
    if (done) return;
    const ac = new AbortController();
    api<{ results: Record<string, unknown>[] }>(`/api/tmdb/${s.path}?page=${page}`, { signal: ac.signal })
      .then((d) => {
        const mapped = d.results.map((r) => toMedia(r, s.media)).filter(Boolean) as MediaItem[];
        setItems((prev) => [...prev, ...mapped]);
        if (!d.results.length) setDone(true);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [s.path, s.media, page, done]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (es[0].isIntersecting) setPage((p) => p + 1);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [done]);

  return (
    <div>
      <h1 className="px-2 pb-5 pt-2 text-3xl font-black">{s.title}</h1>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4 px-2">
        {items.map((i) => <Card key={`${i.media_type}-${i.id}-${i.poster_path}`} item={i} onOpen={onOpen} />)}
      </div>
      <div ref={sentinel} className="h-10" />
      {!items.length && <p className="px-2 text-xl text-zinc-400">Loading…</p>}
    </div>
  );
}

function LiveScreen({ playCh }: { playCh: (c: Ch) => void }) {
  const [channels, setChannels] = useState<Ch[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [group, setGroup] = useState("All");

  useEffect(() => {
    api<{ channels: Ch[] }>("/api/indiatv/channels")
      .then((d) => {
        setChannels(d.channels);
        const counts = new Map<string, number>();
        for (const c of d.channels) counts.set(c.group, (counts.get(c.group) ?? 0) + 1);
        setGroups(["All", ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)]);
      })
      .catch(() => {});
  }, []);

  const shown = useMemo(() => (group === "All" ? channels : channels.filter((c) => c.group === group)), [channels, group]);

  return (
    <div>
      <h1 className="px-2 pb-4 pt-2 text-3xl font-black">Live TV</h1>
      <div className="flex gap-3 overflow-x-auto px-2 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {groups.map((g) => (
          <button
            key={g}
            data-tv
            onClick={() => setGroup(g)}
            className={`shrink-0 rounded-lg px-5 py-2.5 text-lg font-bold ${group === g ? "bg-red-600 text-white" : "bg-white/5 text-zinc-300 ring-1 ring-white/10"}`}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4 px-2">
        {shown.map((c) => (
          <button
            key={c.id}
            data-tv
            onClick={() => playCh(c)}
            className="relative h-[130px] overflow-hidden rounded-lg bg-zinc-900 p-3 ring-1 ring-white/10"
          >
            {c.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.logo} alt={c.name} className="mx-auto h-[80px] w-auto object-contain" loading="lazy" />
            ) : (
              <span className="block pt-8 text-center text-lg font-bold">{c.name}</span>
            )}
            <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-1 text-center text-sm font-semibold text-zinc-200">
              {c.name}
            </span>
          </button>
        ))}
      </div>
      {!channels.length && <p className="px-2 text-xl text-zinc-400">Loading channels…</p>}
    </div>
  );
}

function SearchScreen({ onOpen }: { onOpen: (i: MediaItem) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<MediaItem[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setItems([]);
      return;
    }
    const ac = new AbortController();
    const t = setTimeout(() => {
      api<{ results: Record<string, unknown>[] }>(`/api/tmdb/search/multi?query=${encodeURIComponent(q.trim())}`, { signal: ac.signal })
        .then((d) => setItems((d.results.map((r) => toMedia(r, "movie")).filter(Boolean) as MediaItem[]).slice(0, 60)))
        .catch(() => {});
    }, 400);
    return () => {
      ac.abort();
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div>
      <h1 className="px-2 pb-4 pt-2 text-3xl font-black">Search</h1>
      <input
        data-tv
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Type a movie or show…"
        className="mx-2 mb-6 w-[600px] rounded-xl bg-zinc-900 px-6 py-4 text-2xl text-white ring-1 ring-white/15"
      />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4 px-2">
        {items.map((i) => <Card key={`${i.media_type}-${i.id}`} item={i} onOpen={onOpen} />)}
      </div>
      {q.trim().length >= 2 && !items.length && <p className="px-2 text-xl text-zinc-400">Nothing found — try another spelling.</p>}
    </div>
  );
}

function SeasonScreen({ item, onPick }: { item: MediaItem; onPick: (n: number) => void }) {
  const [seasons, setSeasons] = useState<{ n: number; ep: number; name: string }[]>([]);
  useEffect(() => {
    api<{ seasons: { season_number: number; episode_count: number; name: string }[] }>(`/api/tmdb/tv/${item.id}`)
      .then((d) => setSeasons(d.seasons.filter((s) => s.season_number > 0).map((s) => ({ n: s.season_number, ep: s.episode_count, name: s.name }))))
      .catch(() => {});
  }, [item.id]);
  return (
    <div>
      <h1 className="px-2 pb-5 pt-2 text-3xl font-black">{item.name ?? item.title} — Seasons</h1>
      <div className="flex flex-wrap gap-4 px-2">
        {seasons.map((s) => (
          <button key={s.n} data-tv onClick={() => onPick(s.n)} className="rounded-xl bg-zinc-900 px-8 py-6 text-left ring-1 ring-white/10">
            <p className="text-2xl font-bold">{s.name}</p>
            <p className="text-lg text-zinc-400">{s.ep} episodes</p>
          </button>
        ))}
        {!seasons.length && <p className="text-xl text-zinc-400">Loading seasons…</p>}
      </div>
    </div>
  );
}

function EpisodeScreen({ item, season, onPlay }: { item: MediaItem; season: number; onPlay: (e: number) => void }) {
  const [eps, setEps] = useState<{ e: number; name: string; air: string; still: string }[]>([]);
  useEffect(() => {
    api<{ episodes: { episode_number: number; name: string; air_date: string; still_path: string | null }[] }>(
      `/api/tmdb/tv/${item.id}/season/${season}`,
    )
      .then((d) => setEps(d.episodes.map((x) => ({ e: x.episode_number, name: x.name, air: x.air_date, still: img(x.still_path, "w300") }))))
      .catch(() => {});
  }, [item.id, season]);
  return (
    <div>
      <h1 className="px-2 pb-5 pt-2 text-3xl font-black">{item.name ?? item.title} — S{season}</h1>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4 px-2">
        {eps.map((x) => (
          <button key={x.e} data-tv onClick={() => onPlay(x.e)} className="flex overflow-hidden rounded-lg bg-zinc-900 text-left ring-1 ring-white/10">
            {x.still && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={x.still} alt="" className="h-[110px] w-[196px] shrink-0 object-cover" loading="lazy" />
            )}
            <span className="p-3">
              <span className="block text-xl font-bold">E{x.e} {x.name}</span>
              <span className="block text-sm text-zinc-400">{x.air}</span>
            </span>
          </button>
        ))}
        {!eps.length && <p className="text-xl text-zinc-400">Loading episodes…</p>}
      </div>
    </div>
  );
}

const TV_CSS = `
[data-tv]:focus, [data-tv-scope] button:focus, [data-tv-scope] input:focus {
  outline: none;
  transform: scale(1.07);
  box-shadow: 0 0 0 4px #ef4444, 0 18px 44px rgba(0,0,0,.65);
  z-index: 5;
  position: relative;
  transition: transform .12s ease, box-shadow .12s ease;
}
`;

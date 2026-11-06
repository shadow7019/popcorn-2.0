"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { X, Tv, Search, Loader2, Radio, CircleAlert } from "lucide-react";

/**
 * Live TV (India) — verified live channels through our signed HLS proxy, plus
 * official Indian-show episodes from YouTube (Colors TV uploads full Bigg
 * Boss episodes; the embed plays on every platform we ship, DRM-free).
 */

interface ChannelRow {
  id: string;
  name: string;
  logo: string;
  group: string;
  src: string;
}

interface YtRow {
  videoId: string;
  title: string;
  channel: string;
  thumb: string;
  length: string;
  live: boolean;
}

const SHOW_PRESETS = [
  "Bigg Boss 20 full episode Colors TV",
  "Bigg Boss 19 full episode Colors TV",
  "Taarak Mehta Ka Ooltah Chashmah full episode",
  "Anupamaa full episode Star Plus",
  "Yeh Rishta Kya Kehlata Hai full episode",
  "Kumkum Bhagya full episode",
  "Shark Tank India full episode",
  "MTV Roadies episode",
];

type Health = Map<string, boolean>;

export function LiveTVView({
  onOverlay,
}: {
  onOverlay?: (open: boolean, close?: () => void) => void;
}) {
  const [tab, setTab] = useState<"live" | "shows">("live");
  const [channels, setChannels] = useState<ChannelRow[] | null>(null);
  const [group, setGroup] = useState("All");
  const [health, setHealth] = useState<Health>(new Map());
  const [playing, setPlaying] = useState<ChannelRow | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [showQuery, setShowQuery] = useState(SHOW_PRESETS[0]);
  const [showInput, setShowInput] = useState("");
  const [ytRows, setYtRows] = useState<YtRow[] | null>(null);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytVideo, setYtVideo] = useState<YtRow | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const healthAbort = useRef<AbortController | null>(null);

  const overlayOpen = !!playing || !!ytVideo;
  const closeOverlay = useCallback(() => {
    setPlaying(null);
    setYtVideo(null);
    setStreamError(null);
  }, []);
  useEffect(() => {
    onOverlay?.(overlayOpen, closeOverlay);
  }, [overlayOpen, closeOverlay, onOverlay]);

  // load the verified catalog once
  useEffect(() => {
    let gone = false;
    fetch("/api/indiatv/channels")
      .then((r) => r.json())
      .then((j: { channels?: ChannelRow[] }) => {
        if (!gone) setChannels(j.channels ?? []);
      })
      .catch(() => !gone && setChannels([]));
    return () => {
      gone = true;
    };
  }, []);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of channels ?? []) counts.set(c.group, (counts.get(c.group) ?? 0) + 1);
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return [["All", channels?.length ?? 0] as [string, number], ...sorted];
  }, [channels]);

  const visible = useMemo(
    () => (channels ?? []).filter((c) => group === "All" || c.group === group),
    [channels, group]
  );

  // liveness from our own server, in small batches, only for the visible slice
  useEffect(() => {
    healthAbort.current?.abort();
    const ac = new AbortController();
    healthAbort.current = ac;
    const targets = visible.slice(0, 90).filter((c) => !health.has(c.id));
    if (!targets.length) return;
    let stop = false;
    (async () => {
      const batches: ChannelRow[][] = [];
      for (let i = 0; i < targets.length; i += 6) batches.push(targets.slice(i, i + 6));
      for (const batch of batches) {
        if (stop || ac.signal.aborted) return;
        const settled = await Promise.all(
          batch.map(async (c) => {
            try {
              const r = await fetch(`/api/indiatv/health?id=${c.id}`, { signal: ac.signal });
              const j = (await r.json()) as { ok?: boolean };
              return [c.id, !!j.ok] as const;
            } catch {
              return [c.id, false] as const;
            }
          })
        );
        if (stop || ac.signal.aborted) return;
        setHealth((prev) => {
          const next = new Map(prev);
          for (const [id, ok] of settled) next.set(id, ok);
          return next;
        });
      }
    })();
    return () => {
      stop = true;
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels, group]);

  // attach hls.js to the selected channel
  useEffect(() => {
    if (!playing) return;
    const video = videoRef.current;
    if (!video) return;
    setStreamError(null);
    let hls: Hls | null = null;
    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, backBufferLength: 30 });
      hls.loadSource(playing.src);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls?.startLoad();
        } else {
          setStreamError("This channel is not available right now — try another one.");
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = playing.src;
    } else {
      setStreamError("Live playback is not supported in this browser.");
    }
    return () => {
      hls?.destroy();
    };
  }, [playing]);

  const loadShows = useCallback((q: string) => {
    const query = q.trim();
    if (!query) return;
    setShowQuery(query);
    setYtLoading(true);
    setYtRows(null);
    fetch(`/api/yt/search?q=${encodeURIComponent(query)}`)
      .then((r) => r.json())
      .then((j: { results?: YtRow[] }) => setYtRows(j.results ?? []))
      .catch(() => setYtRows([]))
      .finally(() => setYtLoading(false));
  }, []);

  // first load of the Shows tab
  useEffect(() => {
    if (tab === "shows" && ytRows === null && !ytLoading) loadShows(SHOW_PRESETS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-24 md:px-8 md:pt-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white">
            <span className="text-red-500">Live TV</span> — India
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            {channels === null
              ? "Loading verified channels…"
              : `${channels.length} verified channels — Colors, Sony, Zee and more, playing through our own ad-free proxy.`}
          </p>
        </div>
        <div className="flex rounded-lg bg-white/5 p-1 text-sm font-semibold">
          {(
            [
              ["live", "Live Channels", Tv],
              ["shows", "Shows & Episodes", Radio],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === id ? "bg-red-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "live" && (
        <>
          <div className="mt-5 flex flex-wrap gap-2">
            {groups.map(([g, n]) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroup(g)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  group === g
                    ? "bg-red-600 text-white"
                    : "bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white"
                }`}
              >
                {g} <span className="opacity-60">{n}</span>
              </button>
            ))}
          </div>
          {channels === null ? (
            <div className="flex justify-center py-24">
              <Loader2 className="h-8 w-8 animate-spin text-red-500" />
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {visible.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPlaying(c)}
                  className="group relative overflow-hidden rounded-xl bg-white/5 ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-red-500/50 focus-visible:outline-none focus-visible:ring-red-500"
                >
                  <div className="flex aspect-video items-center justify-center bg-black/40 p-3">
                    {c.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.logo}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : (
                      <Tv className="h-8 w-8 text-zinc-600" />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-2 text-left">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        health.get(c.id) === true
                          ? "bg-emerald-400"
                          : health.get(c.id) === false
                            ? "bg-zinc-600"
                            : "bg-amber-400/70"
                      }`}
                      aria-label={health.get(c.id) === true ? "verified live" : "unverified"}
                    />
                    <span className="truncate text-xs font-semibold text-zinc-200 group-hover:text-white">
                      {c.name}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "shows" && (
        <div className="mt-5">
          <div className="flex flex-wrap gap-2">
            {SHOW_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => loadShows(p)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  showQuery === p
                    ? "bg-red-600 text-white"
                    : "bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white"
                }`}
              >
                {p.replace(/ full episode( [A-Za-z]+ TV)?$/, "")}
              </button>
            ))}
          </div>
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              loadShows(showInput);
            }}
          >
            <input
              value={showInput}
              onChange={(e) => setShowInput(e.target.value)}
              placeholder="Search any Indian show or episode…"
              className="min-w-0 flex-1 rounded-lg bg-white/5 px-4 py-2.5 text-sm text-white ring-1 ring-white/10 outline-none placeholder:text-zinc-500 focus:ring-red-500"
            />
            <button
              type="submit"
              className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-500"
            >
              <Search className="h-4 w-4" />
              Search
            </button>
          </form>
          <p className="mt-3 text-xs leading-relaxed text-zinc-500">
            Full episodes stream from the channels&apos; official YouTube uploads (Colors TV, Star
            Plus and more) — ad-supported like on YouTube, but in our own player with no pop-ups or
            redirects.
          </p>
          {ytLoading ? (
            <div className="flex justify-center py-24">
              <Loader2 className="h-8 w-8 animate-spin text-red-500" />
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(ytRows ?? []).map((v) => (
                <button
                  key={v.videoId}
                  type="button"
                  onClick={() => setYtVideo(v)}
                  className="group overflow-hidden rounded-xl bg-white/5 text-left ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-red-500/50 focus-visible:outline-none focus-visible:ring-red-500"
                >
                  <div className="relative aspect-video bg-black/50">
                    {v.thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={v.thumb}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.opacity = "0";
                        }}
                      />
                    )}
                    {v.length && (
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {v.length}
                      </span>
                    )}
                    {v.live && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        LIVE
                      </span>
                    )}
                  </div>
                  <div className="px-3 py-2.5">
                    <p className="line-clamp-2 text-sm font-semibold text-zinc-100 group-hover:text-white">
                      {v.title}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">{v.channel}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Live channel player */}
      {playing && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={playing.name}
          onClick={closeOverlay}
        >
          <div
            className="w-full max-w-5xl overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-[#12121a] px-4 py-2.5">
              <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-white">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" />
                <span className="truncate">{playing.name}</span>
                <span className="hidden shrink-0 text-xs font-normal text-zinc-500 sm:inline">
                  · {playing.group} · Live
                </span>
              </p>
              <button
                type="button"
                onClick={closeOverlay}
                aria-label="Close player"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-red-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                controls
                className="h-full w-full"
                onError={() =>
                  setStreamError("This channel is not available right now — try another one.")
                }
              />
            </div>
            {streamError && (
              <div className="flex items-center gap-2 bg-red-950/60 px-4 py-3 text-sm text-red-200">
                <CircleAlert className="h-4 w-4 shrink-0" />
                {streamError}
              </div>
            )}
          </div>
        </div>
      )}

      {/* YouTube show player */}
      {ytVideo && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={ytVideo.title}
          onClick={closeOverlay}
        >
          <div
            className="w-full max-w-4xl overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-[#12121a] px-4 py-2.5">
              <p className="truncate text-sm font-bold text-white">{ytVideo.title}</p>
              <button
                type="button"
                onClick={closeOverlay}
                aria-label="Close player"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-red-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytVideo.videoId}?autoplay=1&rel=0`}
                title={ytVideo.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

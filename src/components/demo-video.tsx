"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import type { Dictionary, Locale } from "@/lib/i18n/dictionaries";

/** Start time (seconds) of each chapter in the recording. */
export const DEMO_CHAPTERS = [0, 3, 7, 12, 17, 21, 26, 31, 35] as const;

/** Switch on once the recording is in public/demo (see docs/demo/SCENARIO.md). */
export const DEMO_READY = true;

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

type Props = {
  chapters: readonly string[];
  label: string;
  locale: Locale;
  controls: Dictionary["landing"]["demoControls"];
};

export function DemoVideo({ chapters, label, locale, controls }: Props) {
  const film = locale === "fr" ? "/demo/herbarium-demo" : "/demo/herbarium-demo-en";
  const videoRef = useRef<HTMLVideoElement>(null);
  const manualPause = useRef(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const current = DEMO_CHAPTERS.reduce<number>((index, start, i) => (time >= start ? i : index), 0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Cached metadata can arrive before React attaches onLoadedMetadata.
    if (Number.isFinite(video.duration)) setDuration(video.duration);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Never start sound on scroll. Stop both music and picture off screen.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) video.pause();
        else if (entry.intersectionRatio >= 0.35 && video.muted && !manualPause.current && !motion.matches) {
          void video.play().catch(() => {});
        }
      },
      { threshold: [0, 0.35] },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    manualPause.current = !video.paused;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  }

  function toggleSound() {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    if (!video.muted && video.paused) togglePlay();
  }

  function seek(i: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = DEMO_CHAPTERS[i];
    manualPause.current = false;
    void video.play().catch(() => {});
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start">
      <div
        className="border border-rule-strong bg-sheet-raised p-2.5 shadow-sheet sm:p-3.5"
        style={{ borderRadius: 2 }}
      >
        <video
          ref={videoRef}
          className="block aspect-[16/10] w-full bg-folder object-cover"
          src={`${film}.mp4`}
          poster={`${film}-poster.webp`}
          muted={muted}
          loop
          playsInline
          preload="metadata"
          aria-label={label}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        />
        <div className="mt-2.5 flex items-center gap-2 text-sm sm:gap-4">
          <button
            type="button"
            className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-md text-action hover:bg-folder"
            aria-label={playing ? controls.pause : controls.play}
            onClick={togglePlay}
          >
            {playing ? <Pause size={19} aria-hidden /> : <Play size={19} aria-hidden />}
          </button>
          <input
            type="range"
            min="0"
            max={duration}
            step="0.1"
            value={time}
            aria-label={controls.seek}
            aria-valuetext={clock(time)}
            onChange={(event) => {
              const next = event.currentTarget.valueAsNumber;
              if (videoRef.current) videoRef.current.currentTime = next;
              setTime(next);
            }}
            className="h-10 min-w-0 flex-1 cursor-pointer accent-action"
          />
          <span className="tnum text-ink-2">
            {clock(time)}
            <span className="hidden sm:inline"> / {clock(duration)}</span>
          </span>
          <button
            type="button"
            onClick={toggleSound}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md bg-action px-3 font-medium text-fern-ink hover:bg-action-hover"
          >
            {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
            {muted ? controls.soundOn : controls.soundOff}
          </button>
        </div>
      </div>
      <ol className="grid gap-0 border-t border-rule sm:grid-cols-2 lg:grid-cols-1">
        {chapters.map((title, i) => (
          <li key={title} className="border-b border-rule">
            <button
              type="button"
              onClick={() => seek(i)}
              aria-current={current === i ? "step" : undefined}
              className={`flex w-full cursor-pointer items-baseline gap-3 py-2.5 text-left text-[0.9375rem] transition-colors duration-200 ${
                current === i ? "text-ink" : "text-ink-3 hover:text-ink-2"
              }`}
            >
              <span className={`tnum font-serif text-sm ${current === i ? "text-action" : ""}`}>
                {clock(DEMO_CHAPTERS[i])}
              </span>
              <span className={current === i ? "font-semibold" : ""}>{title}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

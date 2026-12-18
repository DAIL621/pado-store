"use client";

import { useEffect, useRef } from "react";
import type { ProductDetailVideo } from "@/lib/products/detail";

export default function ProductVideo({ video, label }: { video: ProductDetailVideo; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = ref.current;
    if (!player || !video.autoplay || !window.IntersectionObserver) return;
    let visible = false;
    let manuallyPaused = false;
    let programmaticPause = false;
    const pause = () => {
      if (!player.paused) { programmaticPause = true; player.pause(); }
    };
    const sync = () => {
      if (!visible || document.hidden) pause();
      else if (!manuallyPaused && !player.ended) void player.play().catch(() => {});
    };
    const onPause = () => {
      if (programmaticPause) programmaticPause = false;
      else if (!player.ended) manuallyPaused = true;
    };
    const onPlay = () => { manuallyPaused = false; };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.3;
      sync();
    }, { threshold: [0, 0.3] });
    observer.observe(player);
    player.addEventListener("pause", onPause);
    player.addEventListener("play", onPlay);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      player.removeEventListener("pause", onPause);
      player.removeEventListener("play", onPlay);
      document.removeEventListener("visibilitychange", sync);
      player.pause();
    };
  }, [video.autoplay, video.url]);
  return <video ref={ref} controls={video.controls !== false || video.autoplay === true}
    preload="metadata" playsInline muted={video.autoplay === true || video.muted !== false}
    loop={video.loop === true} poster={video.thumbnail || undefined} aria-label={label}>
    <source src={video.url} type={video.url.endsWith(".webm") ? "video/webm" : "video/mp4"} />
  </video>;
}

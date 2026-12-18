"use client";

import { useEffect, useRef, useState } from "react";
import { ProductImage } from "./ProductImage";

export function ProductCardGallery({ images, name, productKey }: { images: string[]; name: string; productKey: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update(); media.addEventListener("change", update);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 });
    if (ref.current) observer.observe(ref.current);
    return () => { observer.disconnect(); media.removeEventListener("change", update); };
  }, []);
  useEffect(() => {
    if (!visible || paused || reduced || images.length < 2) return;
    const offset = [...productKey].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 1000;
    const timer = window.setInterval(() => { if (!document.hidden) setActive(i => (i + 1) % images.length); }, 5000 + offset);
    return () => window.clearInterval(timer);
  }, [visible, paused, reduced, images.length, productKey]);
  return <span ref={ref} className="product-card-gallery" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
    {images.map((src, index) => <span key={src} className={`product-card-slide${index === active ? " is-active" : ""}`} aria-hidden={index !== active}>
      <ProductImage productKey={productKey} src={src} alt={index === active ? name : ""} fill sizes="(max-width: 700px) 50vw, 25vw" className="product-image" />
    </span>)}
    {images.length > 1 && <span className="product-card-gallery-dots" aria-hidden="true">{images.map((src, index) => <i key={src} className={index === active ? "is-active" : ""} />)}</span>}
  </span>;
}

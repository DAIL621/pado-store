import Link from "next/link";
import { formatPrice, Product } from "@/data/products";
import { ProductCardGallery } from "./ProductCardGallery";

function getBadgeClass(label?: string) {
  if (!label) return "";
  if (label === "BEST") return "best-badge";
  if (label.includes("인기")) return "hot-badge";
  if (label.includes("제철") || label.includes("신선")) return "season-badge";
  if (label.includes("추천") || label.includes("산지")) return "recommend-badge";
  return "recommend-badge";
}

export function ProductCard({ product, compact = false }: { product: Product; compact?: boolean }) {
  const images = [...new Set([product.image, ...(product.detail?.heroImages ?? []).map(image => image.url)].filter(Boolean))].slice(0, 3);
  const totalStock = product.options.reduce((sum, option) => sum + Number(option.stock ?? 0), 0);
  const isSoldOut = totalStock <= 0;
  const lowestPriceOption = product.options.find((option) => option.price === product.price);
  const coupangPrice = lowestPriceOption?.coupangPrice ?? 0;
  const comparesCoupang = coupangPrice > product.price;
  const compareAtPrice = comparesCoupang ? coupangPrice : product.normalPrice;
  const discountRate = comparesCoupang
    ? Math.round(((coupangPrice - product.price) / coupangPrice) * 1000) / 10
    : product.discountRate;
  const highlights: Record<string, { label: string; tone: string }> = {
    gwamegi: { label: "술안주 추천", tone: "terracotta" },
    "triploid-oyster": { label: "구이로 즐겨요", tone: "ocean" },
    pomfret: { label: "손질 걱정 끝", tone: "plum" },
    croaker: { label: "밥도둑 추천", tone: "amber" },
    hairtail: { label: "손질 먹갈치", tone: "forest" },
    mackerel: { label: "간편한 한 끼", tone: "indigo" },
  };
  const highlight = highlights[product.slug];
  const badgeLabel = highlight?.label ?? product.badge;

  return (
    <article className={`product-card fade-up ${compact ? "compact" : ""}`}>
      <Link href={`/products/${product.slug}`} className="product-image-wrap" aria-label={`${product.name} 상품 상세 보기`}>
        <ProductCardGallery key={images.join("|")} productKey={product.slug} images={images} name={product.name} />
        {(isSoldOut || badgeLabel) && <span className={`badge ${isSoldOut ? "soldout-badge" : highlight ? `product-highlight-${highlight.tone}` : getBadgeClass(badgeLabel)}`}>{isSoldOut ? "품절" : badgeLabel}</span>}
      </Link>
      <div className="product-copy">
        <Link href={`/products/${product.slug}`}><h3>{product.name}</h3></Link>
        <span className="origin">{product.origin}</span>
        {!compact && <p>{product.subtitle}</p>}
        <div className="card-trust-row" aria-label="배송 안내">
          <span>산지직송</span>
          <span>보냉배송</span>
        </div>
        <div className="price-stack">
          {compareAtPrice > product.price && discountRate > 0 && (
            <div className="price-meta">
              {comparesCoupang && <small>쿠팡</small>}
              <del>{formatPrice(compareAtPrice)}</del>
              <em>{discountRate}%</em>
            </div>
          )}
          <strong>{formatPrice(product.price)}~</strong>
        </div>
        <div className="product-bottom">
          <Link href={`/products/${product.slug}`} className="small-button">{isSoldOut ? "입고 알림" : "상품 보기"}</Link>
        </div>
      </div>
    </article>
  );
}

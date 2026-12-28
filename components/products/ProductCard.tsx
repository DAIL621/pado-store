import Link from "next/link";
import { formatPrice, Product } from "@/data/products";
import { ProductCardGallery } from "./ProductCardGallery";

// Coupang reference prices verified on 2026-12-28 for these exact options.
const coupangRegularPrices: Partial<Record<string, { option: string; price: number }>> = {
  croaker: { option: "1kg · 25미 내외(손질후)", price: 42_500 },
  pomfret: { option: "500g × 1세트 (총 500g)", price: 22_800 },
  "tongyeong-fresh-oyster": { option: "깐굴 1kg × 1팩", price: 22_000 },
  "triploid-oyster": { option: "2kg · 6미 내외 × 1세트", price: 21_800 },
};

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
  const verifiedRegularPrice = coupangRegularPrices[product.slug];
  const coupangRegularPrice = verifiedRegularPrice && verifiedRegularPrice.option === lowestPriceOption?.label
    ? verifiedRegularPrice.price
    : 0;
  const coupangSalePrice = lowestPriceOption?.coupangPrice ?? 0;
  const compareRegularPrice = coupangRegularPrice > product.price;
  const compareSalePrice = !compareRegularPrice && coupangSalePrice > product.price;
  const compareAtPrice = compareRegularPrice ? coupangRegularPrice : compareSalePrice ? coupangSalePrice : product.normalPrice;
  const discountRate = compareRegularPrice || compareSalePrice
    ? Math.round(((compareAtPrice - product.price) / compareAtPrice) * 1000) / 10
    : product.discountRate;
  const comparisonLabel = compareRegularPrice ? "쿠팡 정상가" : compareSalePrice ? "쿠팡 판매가" : null;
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
            <div>
              {comparisonLabel && <small>{comparisonLabel}</small>}
              <div className="price-meta">
                <del>{formatPrice(compareAtPrice)}</del>
                <em>{discountRate}%</em>
              </div>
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

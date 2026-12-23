import type { NextConfig } from "next";

const isHttpPreview = process.env.NEXT_PUBLIC_SITE_URL?.startsWith("http://") ?? false;
const isLocalTest = process.env.PADO_LOCAL_TEST_MODE === "true";
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https://wvbdtiewkmwbdelajohy.supabase.co/storage/v1/object/public/product-images/",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.tosspayments.com https://developers.kakao.com https://t1.kakaocdn.net",
  [
    "connect-src 'self'",
    ...(isLocalTest ? ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"] : []),
    "https://*.supabase.co",
    "wss://*.supabase.co",
    "https://api.tosspayments.com",
    "https://apigw.tosspayments.com",
    "https://event.tosspayments.com",
    "https://apigw-sandbox.tosspayments.com",
    "https://kauth.kakao.com",
    "https://kapi.kakao.com"
  ].join(" "),
  "frame-src https://*.tosspayments.com https://js.tosspayments.com https://kauth.kakao.com https://postcode.map.kakao.com",
  ...(isHttpPreview ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy }
];

const nextConfig: NextConfig = {
  ...(isLocalTest ? { distDir: ".next-localtest" } : {}),
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "wvbdtiewkmwbdelajohy.supabase.co",
        pathname: "/storage/v1/object/public/product-images/**",
      },
    ],
  },
  experimental: {
    serverActions: { bodySizeLimit: "82mb" },
    proxyClientMaxBodySize: "82mb"
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  }
};

export default nextConfig;

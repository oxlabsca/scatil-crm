import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // The app is never meant to be embedded; this closes clickjacking outright.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Loaded from node_modules at runtime instead of being bundled: `ws` has
  // optional native add-ons, the Neon driver must share one module instance
  // with it, and @react-pdf/renderer ships font and layout binaries that the
  // bundler cannot trace.
  serverExternalPackages: ["@neondatabase/serverless", "ws", "@react-pdf/renderer"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Client proposal links carry a bearer token in the path. It must not
        // leak through the Referer header, be cached by an intermediary, or
        // be indexed if a link is ever pasted somewhere public.
        source: "/p/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;

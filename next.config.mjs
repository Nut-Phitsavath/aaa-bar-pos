/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Type errors fail the build. They were ignored while prisma.config.ts (a
  // Prisma 6 file this Prisma 5 project never read) broke the check.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'source.unsplash.com',
      },
    ],
  },
  // next dev only: lets the second-device tests open it under a name of their own.
  allowedDevOrigins: ['till2.lan'],
  serverExternalPackages: ["@libsql/client", "libsql"],
  experimental: {
    // next dev only (tills run next build). The on-disk dev cache in .next/dev
    // went stale after branch switches and builds, and the dev server then
    // reloaded pages nonstop ("HMR hash mismatch", vercel/next.js#100267) -
    // the situation suite's sign-in loop. Each dev start compiles fresh instead.
    turbopackFileSystemCacheForDev: false,
  },
}

export default nextConfig

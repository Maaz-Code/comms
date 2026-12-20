/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Bundle Firebase Auth's CommonJS-to-ESM dependency chain for Vercel Functions.
  transpilePackages: ["firebase-admin"],
}

module.exports = nextConfig

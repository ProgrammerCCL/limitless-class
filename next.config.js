/** @type {import('next').NextConfig} */
const isWindows = process.platform === 'win32';

const nextConfig = {
  // On Windows, building with `output: "standalone"` may fail due to symlink permissions (EPERM).
  // We keep standalone for Linux/Docker, but disable it on Windows to make local builds work.
  ...(isWindows ? {} : { output: 'standalone' }),
  images: {
    domains: ['dl.airtable.com'],
  },
};

module.exports = nextConfig;


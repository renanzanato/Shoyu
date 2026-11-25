/** @type {import("next").NextConfig} */
const config = {};

if (process.env.NEXT_DIST_DIR) {
  config.distDir = process.env.NEXT_DIST_DIR;
}

module.exports = config;

/** @type {import("next").NextConfig} */
const config = {
  // Descoberta do OAuth do MCP (ChatGPT): os endereços .well-known
  // apontam para as rotas de metadados em pages/api/v1/oauth/.
  async rewrites() {
    return [
      {
        source: "/.well-known/oauth-authorization-server",
        destination: "/api/v1/oauth/metadados-servidor",
      },
      {
        source: "/.well-known/oauth-protected-resource",
        destination: "/api/v1/oauth/metadados-recurso",
      },
      {
        source: "/.well-known/oauth-protected-resource/api/v1/mcp",
        destination: "/api/v1/oauth/metadados-recurso",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
};
if (process.env.NEXT_DIST_DIR) config.distDir = process.env.NEXT_DIST_DIR;
module.exports = config;

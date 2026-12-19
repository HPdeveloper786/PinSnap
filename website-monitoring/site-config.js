/**
 * DetectBug by BuildMesh — Domain & Hosting Runtime Configuration
 * Edit ONLY when deploying to custom hosting or adding public Google OAuth Client ID.
 */
window.MONITORING_CONFIG = {
  brandName: 'DetectBug',
  companyName: 'BuildMesh',
  officialDomain: 'https://detectbug.dev',

  // 'auto'   = uses Local Preview on static GitHub Pages, and automatically enables
  //            full DetectBug backend monitoring when /api/health responds 200 OK.
  // 'remote' = force Remote REST API mode immediately.
  // 'local'  = force browser-only demo mode.
  apiMode: 'auto',

  // Backend REST API base URL (Node server.js or php-backend/ at /api)
  apiBaseUrl: '/api',

  // Optional external suite base URL for sibling PinSnap / AuditSnap pages
  mainSiteBase: '',

  // Optional Google OAuth 2.0 Client ID
  googleClientId: ''
};

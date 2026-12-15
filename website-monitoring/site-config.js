/**
 * Custom Domain & Hosting Runtime Configuration
 * Edit this file ONLY when deploying to your own custom domain / PHP hosting.
 */
window.MONITORING_CONFIG = {
  // 'auto'   = uses Local Mode on GitHub Pages / 127.0.0.1:4173, and automatically switches
  //            to your hosted PHP backend when /api/health responds 200 OK on custom hosting.
  // 'remote' = force Remote PHP REST API mode for all visitors immediately.
  // 'local'  = force browser-only demo mode.
  apiMode: 'auto',

  // Your PHP backend API URL:
  // - If uploaded to https://yourdomain.com/api  -> keep '/api'
  // - If hosted on a separate API subdomain      -> 'https://api.yourdomain.com/api'
  apiBaseUrl: '/api',

  // Optional parent suite website base URL (e.g. 'https://pinsnap.yourdomain.com').
  // Leave '' for smart auto-detection.
  mainSiteBase: '',

  // Optional Google OAuth 2.0 Client ID for static / client-side Google Account Chooser
  // (Not needed if Google Client ID/Secret are already configured in php-backend/config.php)
  googleClientId: ''
};

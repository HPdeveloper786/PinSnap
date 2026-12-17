/**
 * Single source of truth for PinSnap, AuditSnap, Extensions Bundle, and Website Monitoring
 * pricing and Lemon Squeezy checkout configuration across all static pages and the SPA.
 *
 * Configure real Store ID, Product IDs, Variant IDs, and Checkout URLs below before launch.
 */
(function (root) {
  'use strict';

  function isConfiguredUrl(url) {
    var clean = String(url || '').trim();
    if (!clean) return false;
    if (/YOUR_/i.test(clean)) return false;
    if (/^https?:\/\/app\.lemonsqueezy\.com\/?$/i.test(clean)) return false;
    return /^https?:\/\/.+lemonsqueezy\.com\/checkout\/buy\/.+/i.test(clean) || /^https?:\/\/.+/i.test(clean);
  }

  function isConfiguredId(val) {
    var clean = String(val || '').trim();
    return Boolean(clean && !/^YOUR_/i.test(clean));
  }

  var PRICING_CONFIG = {
    pinsnap: {
      name: 'PinSnap',
      starter: { price: 0, quotaLabel: '5 pins/day' },
      pro: {
        monthly: 15,
        lifetime: 49,
        storeId: '',
        productId: 'YOUR_PINSNAP_PRODUCT_ID',
        variantId: 'YOUR_PINSNAP_VARIANT_ID',
        checkoutUrl: ''
      }
    },
    auditsnap: {
      name: 'AuditSnap',
      starter: { price: 0, quotaLabel: '1 audit/day' },
      pro: {
        monthly: 19,
        lifetime: 59,
        storeId: '',
        productId: 'YOUR_AUDITSNAP_PRODUCT_ID',
        variantId: 'YOUR_AUDITSNAP_VARIANT_ID',
        checkoutUrl: ''
      }
    },
    extensionsBundle: {
      name: 'Extensions Agency Bundle',
      subtitle: 'PinSnap Pro + AuditSnap Pro Chrome Extensions',
      monthly: 29,
      lifetime: 89,
      savingsLabel: 'Save $19 vs separate lifetime keys ($49 + $59)',
      storeId: '',
      productId: 'YOUR_BUNDLE_PRODUCT_ID',
      variantId: 'YOUR_BUNDLE_VARIANT_ID',
      checkoutUrl: ''
    },
    monitoring: {
      name: 'Website Monitoring',
      starter: {
        label: 'Starter (Free)',
        monthly: 0,
        annual: 0,
        annualTotal: 0,
        maxSites: 3,
        freePagesPerScan: 10,
        summary: 'Up to 3 websites (10 pages/scan) · Manual & Daily checks · Slack, Discord & Webhook (Free)'
      },
      pro: {
        label: 'Pro Plan',
        monthly: 29,
        annual: 23,
        annualTotal: 276,
        maxSites: 25,
        storeId: '',
        productId: 'YOUR_MONITORING_PRO_PRODUCT_ID',
        variantId: 'YOUR_MONITORING_PRO_VARIANT_ID',
        checkoutUrl: '',
        summary: 'Up to 25 websites · Hourly & 15-min Auto-Scan + Auto-Solve · GitHub, Linear, Notion, Trello'
      },
      agency: {
        label: 'Agency Plan',
        monthly: 79,
        annual: 63,
        annualTotal: 756,
        maxSites: Infinity,
        storeId: '',
        productId: 'YOUR_MONITORING_AGENCY_PRODUCT_ID',
        variantId: 'YOUR_MONITORING_AGENCY_VARIANT_ID',
        checkoutUrl: '',
        summary: 'Unlimited websites · Jira, ClickUp, Asana + All Pro & Free · White-label scheduled reports'
      }
    },
    competitors: {
      seatRangeLabel: '$59 – $199+/mo recurring seats',
      seoBloatLabel: '$99/mo'
    },
    isCheckoutConfigured: function (key) {
      var entry = this.getCheckoutEntry(key);
      if (!entry) return false;
      return isConfiguredId(entry.storeId) && isConfiguredId(entry.productId) && isConfiguredId(entry.variantId) && isConfiguredUrl(entry.checkoutUrl);
    },
    getCheckoutEntry: function (key) {
      if (key === 'pinsnap') return this.pinsnap.pro;
      if (key === 'auditsnap') return this.auditsnap.pro;
      if (key === 'extensionsBundle') return this.extensionsBundle;
      if (key === 'monitoringPro') return this.monitoring.pro;
      if (key === 'monitoringAgency') return this.monitoring.agency;
      return null;
    },
    getMissingCheckoutFields: function (key) {
      var entry = this.getCheckoutEntry(key);
      if (!entry) return ['Checkout configuration entry'];
      var missing = [];
      if (!isConfiguredId(entry.storeId)) missing.push('Store ID');
      if (!isConfiguredId(entry.productId)) missing.push('Product ID');
      if (!isConfiguredId(entry.variantId)) missing.push('Variant ID');
      if (!isConfiguredUrl(entry.checkoutUrl)) missing.push('Checkout URL');
      return missing;
    }
  };

  root.PINSNAP_SUITE_CONFIG = PRICING_CONFIG;

  function initCheckoutButtons() {
    if (typeof document === 'undefined') return;
    var buttons = document.querySelectorAll('[data-ls-checkout]');
    buttons.forEach(function (btn) {
      if (btn.dataset.lsBound === 'true') return;
      btn.dataset.lsBound = 'true';

      var key = btn.getAttribute('data-ls-checkout');
      var configured = PRICING_CONFIG.isCheckoutConfigured(key);
      var entry = PRICING_CONFIG.getCheckoutEntry(key);

      if (configured && entry && entry.checkoutUrl) {
        btn.setAttribute('href', entry.checkoutUrl);
        btn.setAttribute('target', '_blank');
        btn.setAttribute('rel', 'noreferrer');
        btn.removeAttribute('aria-disabled');
        return;
      }

      btn.removeAttribute('href');
      btn.setAttribute('role', 'button');
      btn.setAttribute('aria-disabled', 'true');
      btn.dataset.lsUnconfigured = 'true';
      btn.title = 'Lemon Squeezy checkout is not configured yet';

      if (!btn.dataset.originalLabel) {
        btn.dataset.originalLabel = btn.textContent.trim();
      }
      if (!btn.textContent.includes('(Setup Required)')) {
        btn.textContent = btn.dataset.originalLabel + ' (Setup Required)';
      }

      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        var missing = PRICING_CONFIG.getMissingCheckoutFields(key).join(', ');
        var targetId = 'ls-status-' + key;
        var existing = document.getElementById(targetId);
        if (!existing) {
          existing = document.createElement('div');
          existing.id = targetId;
          existing.setAttribute('role', 'status');
          existing.style.cssText = 'margin-top:10px;padding:10px 12px;border-radius:10px;background:#fef3c7;border:1px solid #f59e0b;color:#78350f;font-size:12.5px;line-height:1.45;text-align:left;';
          btn.insertAdjacentElement('afterend', existing);
        }
        existing.innerHTML = '<strong>Lemon Squeezy checkout not configured yet.</strong> Missing: ' + missing + '. Update <code>pricing-config.js</code> before launch.';
      });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initCheckoutButtons);
    } else {
      initCheckoutButtons();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);

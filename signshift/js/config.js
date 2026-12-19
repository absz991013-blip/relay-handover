// config.js — deploy-time settings for the SignShift demo.
//
// apiKey: leave empty for sample mode. For the public demo, set the capped *publishable* key
// (s8k_pk_...) that Sign-Speak's docs say belongs in a browser. Never put a secret key
// (s8k_sk_...) in this file — it is served to every visitor.
window.SIGNSHIFT_CONFIG = {
  apiKey: 's8k_pk_21ac49359b23fbe3ff8fa1c6b877280a58328d3682d43c60a4d37ce9648fa78d',

  // Where the sample clips live (GitHub Pages / raw.githubusercontent.com / any static host).
  assetBase: 'https://raw.githubusercontent.com/absz991013-blip/relay-handover/main/signshift/',

  // Sign-Speak API defaults
  apiBase: 'https://api.sign-speak.com/v1',
  slgModel: 'slg.3.md',
  batchModel: 'iris.5.glance',
};

/**
 * Server-side bot and automated crawler detector.
 * Excludes search engines, link preview bots, headless monitors, and scrapers
 * from inflating referral clicks, visitors, and conversion metrics.
 */

const BOT_UA_REGEX = new RegExp(
  [
    'bot\\b',
    'crawler',
    'spider',
    'slurp',
    'googlebot',
    'bingbot',
    'yandexbot',
    'baiduspider',
    'duckduckbot',
    'applebot',
    'facebookexternalhit',
    'facebot',
    'twitterbot',
    'linkedinbot',
    'whatsapp',
    'slackbot',
    'discordbot',
    'telegrambot',
    'pinterest',
    'semrushbot',
    'ahrefsbot',
    'mj12bot',
    'dotbot',
    'petalbot',
    'bytespider',
    'gptbot',
    'claudebot',
    'perplexitybot',
    'ccbot',
    'amazonbot',
    'oai-searchbot',
    'google-extended',
    'headlesschrome',
    'phantomjs',
    'selenium',
    'puppeteer',
    'playwright',
    'curl/',
    'wget/',
    'python-requests',
    'python-urllib',
    'httpx',
    'aiohttp',
    'go-http-client',
    'java/',
    'node-fetch',
    'undici',
    'axios/',
    'postmanruntime',
    'insomnia/',
    'uptimerobot',
    'pingdom',
    'statuscake',
    'lighthouse',
    'pagespeed',
    'gtmetrix'
  ].join('|'),
  'i'
);

export function detectBot(headers = {}, overrideUserAgent = '') {
  const ua = String(overrideUserAgent || headers['user-agent'] || '').trim();
  if (!ua || ua.length < 12) {
    return { isBot: true, reason: 'missing_or_short_user_agent' };
  }

  // Respect explicit prefetch / purpose headers (Link preview or speculative prerender)
  const purpose = String(headers['purpose'] || headers['sec-purpose'] || headers['x-purpose'] || '').toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('preview')) {
    return { isBot: true, reason: `prefetch_header:${purpose}` };
  }

  if (BOT_UA_REGEX.test(ua)) {
    const match = ua.match(BOT_UA_REGEX);
    return { isBot: true, reason: `ua_match:${match ? match[0] : 'bot'}` };
  }

  return { isBot: false, reason: '' };
}


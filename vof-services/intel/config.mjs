// MarkZ Intel for VOF: settings. Sources, keywords, categories and shows are
// carried over unchanged from the Telegram @MarkzIntelBot (/opt/markz-bot/config.py,
// stream_checker.py, bot.py as of 2026-04-03). Only the posting targets changed:
// Telegram topic ids became VOF channel names.

const env = process.env;
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
const int = (v, d) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));

export function loadSettings(e = env) {
  return {
    dataDir: e.DATA_DIR || '/data',
    dryRun: false,

    // Where each feed posts (VOF channel names or ids).
    channels: {
      intel: e.INTEL_CHANNEL || 'MarkZ Intel Feed',
      guru: e.GURU_CHANNEL || 'Dinar Guru Roundup',
      metals: e.METALS_CHANNEL || 'Precious Metals',
      coffee: e.COFFEE_CHANNEL || 'Coffee with MarkZ',
      evening: e.EVENING_NEWS_CHANNEL || 'Evening News with MarkZ',
      whiskey: e.WHISKEY_WISDOM_CHANNEL || 'Whiskey and Wisdom',
      announcements: e.ANNOUNCEMENTS_CHANNEL || 'Announcements',
      alerts: e.ALERT_CHANNEL || '', // optional staff channel for "something broke" notes
    },

    news: {
      enabled: bool(e.NEWS_ENABLED, true),
      intervalMinutes: int(e.FETCH_INTERVAL_MINUTES, 15),
      maxPerRun: int(e.MAX_ARTICLES_PER_BATCH, 8),
      breaking: bool(e.BREAKING_NEWS_ENABLED, true),
      newsapiKey: e.NEWSAPI_KEY || '',
      gnewsKey: e.GNEWS_KEY || '',
      maxPendingHours: int(e.MAX_PENDING_HOURS, 48),
    },
    guru: {
      enabled: bool(e.GURU_ENABLED, true),
      intervalMinutes: int(e.GURU_INTERVAL_MINUTES, 45),
      maxPerRun: int(e.GURU_MAX_PER_RUN, 8),
    },
    metals: {
      enabled: bool(e.METALS_ENABLED, true),
      apiKey: e.METALS_API_KEY || '',
      postAt: e.METALS_POST_TIME || '09:00', // America/New_York
      cacheMinutes: int(e.METALS_CACHE_MINUTES, 60), // metals.dev free plan is ~100 calls/month
    },
    streams: {
      enabled: bool(e.STREAM_CHECK_ENABLED, true),
      intervalSeconds: int(e.STREAM_CHECK_INTERVAL, 120),
      ytChannelUrl: e.YT_CHANNEL_URL || 'https://www.youtube.com/@theoriginalmarkz/streams',
      ytScrape: bool(e.YT_SCRAPE_ENABLED, true),
      ytApi: bool(e.YT_API_ENABLED, false),
      youtubeApiKey: e.YOUTUBE_API_KEY || '',
      ytChannelId: e.YT_CHANNEL_ID || 'UCxsNlGBU5SGtk7gjzC5rpXw',
      rumbleChannelUrl: e.RUMBLE_CHANNEL_URL || 'https://rumble.com/c/theoriginalmarkz/livestreams',
      rumbleScrape: bool(e.RUMBLE_SCRAPE_ENABLED, true),
      mentionEveryone: bool(e.STREAM_MENTION_EVERYONE, false),
    },
    commands: {
      enabled: bool(e.COMMANDS_ENABLED, true),
      wsUrl: e.VOF_WS_URL || (e.VOF_API_URL || 'https://chat.joinvof.com/api').replace(/^http/, 'ws').replace(/\/api\/?$/, '/ws'),
    },
    promos: {
      enabled: bool(e.PROMOS_ENABLED, true),
      newsEvery: int(e.PROMO_EVERY_NEWS, 5),
      guruEvery: int(e.PROMO_EVERY_GURU, 8),
    },
  };
}

// ── Relevance keywords (an article must contain one) ───────────────────────
export const RELEVANCE_KEYWORDS = [
  'iraqi dinar', 'iqd', 'vietnamese dong', 'vnd', 'zimbabwe', 'zim dollar',
  'global currency reset', 'gcr', 'rv', 'revaluation', 'reval',
  'currency reset', 'new financial system', 'qfs', 'quantum financial',
  'iraq', 'iraqi', 'central bank of iraq', 'cbi', 'baghdad',
  'iraqi economy', 'iraqi budget', 'iraqi parliament',
  'brics', 'de-dollarization', 'dedollarization', 'petrodollar',
  'gold-backed', 'gold backed currency', 'basel iii', 'basel 3',
  'imf', 'world bank', 'swift', 'cbdc', 'digital currency',
  'federal reserve', 'fed rate', 'interest rate', 'inflation',
  'us dollar', 'dollar index', 'dxy', 'treasury',
  'forex', 'exchange rate', 'currency', 'monetary policy',
  'sanctions', 'oil price', 'opec',
];

export const BREAKING_TRIGGERS = ['breaking', 'urgent', 'flash', 'alert', 'just in', 'breaking news', 'developing'];

export const CATEGORIES = {
  central_banks: {
    emoji: '🏦', label: 'Central Banks',
    keywords: ['central bank', 'federal reserve', 'fed ', 'ecb', 'imf', 'world bank', 'cbi', 'bank of iraq',
      'interest rate', 'monetary policy', 'rate hike', 'rate cut', 'cbdc', 'digital currency', 'basel', 'qfs'],
  },
  forex_currency: {
    emoji: '💱', label: 'Forex / Currency',
    keywords: ['forex', 'exchange rate', 'iqd', 'vnd', 'zim', 'gcr', 'revaluation', 'dinar', 'dong',
      'de-dollarization', 'petrodollar', 'brics', 'gold-backed', 'currency reset', 'us dollar', 'dxy'],
  },
  geopolitics: {
    emoji: '🌍', label: 'Geopolitics',
    keywords: ['iraq', 'baghdad', 'iran', 'saudi arabia', 'opec', 'middle east', 'russia', 'china', 'brics',
      'sanctions', 'nato', 'un ', 'united nations', 'treaty', 'agreement', 'summit'],
  },
  us_politics: {
    emoji: '🇺🇸', label: 'US Politics',
    keywords: ['congress', 'senate', 'house of representatives', 'white house', 'president', 'treasury secretary',
      'federal budget', 'debt ceiling', 'executive order', 'administration', 'democrat', 'republican'],
  },
  general: { emoji: '📰', label: 'General News', keywords: [] },
};
export const CATEGORY_ORDER = ['central_banks', 'forex_currency', 'geopolitics', 'us_politics', 'general'];

export const RSS_FEEDS = [
  { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', name: 'BBC Business' },
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', name: 'BBC World' },
  { url: 'https://abcnews.go.com/abcnews/internationalheadlines', name: 'ABC International' },
  { url: 'https://feeds.npr.org/1001/rss.xml', name: 'NPR News' },
  { url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', name: 'CNBC' },
  { url: 'https://feeds.marketwatch.com/marketwatch/topstories/', name: 'MarketWatch' },
  { url: 'https://www.rudaw.net/rss', name: 'Rudaw (Iraq)' },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', name: 'Al Jazeera' },
  { url: 'https://www.forexlive.com/feed/', name: 'ForexLive' },
  { url: 'https://www.dailyfx.com/feeds/all', name: 'DailyFX' },
  { url: 'https://www.mining.com/feed/', name: 'Mining.com' },
];

export const SCRAPE_TARGETS = [
  { url: 'https://cbi.iq/news/view/section/1', name: 'CBI Iraq', baseUrl: 'https://cbi.iq', hrefMatch: /\/news\// },
];

export const NEWSAPI_QUERIES = [
  'iraqi dinar OR currency reset OR GCR',
  'BRICS OR de-dollarization OR gold standard',
  'Iraq central bank OR CBI',
  'global economy OR financial system',
];
export const GNEWS_QUERIES = ['iraqi dinar revaluation', 'BRICS currency', 'Iraq economy'];

export const GURU_RSS_FEEDS = [
  { url: 'https://dinardetectives.com/news/feed', name: 'Dinar Detectives' },
  { url: 'https://dinarrecaps.com/our-blog?format=rss', name: 'Dinar Recaps' },
];
export const GURU_EXCLUDE_NAMES = ['markz', 'mark z', 'mark zepezauer'];
export const GURU_DISCLAIMER = '⚠️ Views expressed are those of the individual guru and do not represent MarkZ or this community.';

// ── Shows: where a live stream alert goes (times are US Eastern) ───────────
export const SHOWS = [
  {
    name: 'Coffee with MarkZ', channel: 'coffee', emoji: '☕', keywords: ['coffee'],
    windows: [{ days: [0, 1, 2, 3, 4], start: [9, 0], end: [11, 30] }],
  },
  {
    name: 'Evening News', channel: 'evening', emoji: '📰', keywords: ['evening', 'news'],
    windows: [{ days: [2], start: [18, 0], end: [19, 45] }],
    keywordDays: [2], // title match only counts on Wednesday
  },
  {
    name: 'Whiskey and Wisdom', channel: 'whiskey', emoji: '🥃', keywords: ['whiskey', 'wisdom'],
    windows: [{ days: [2], start: [19, 45], end: [21, 30] }],
  },
];

// ── Store promos (Telegram had a button on every 5th post; VOF gets a link line) ─
export const BRANDS = [
  {
    url: 'https://freedomforged.coffee',
    promos: [
      '☕ Fresh-roasted patriot coffee, shipped to your door',
      '☕ Try our Special Reserve — bold, smooth, American-roasted',
      "🍄 Lion's Mane mushroom tinctures for focus & clarity",
      '🍄 Freedom Enhancers Myco Series — mushroom power for mind & body',
      '☕ Fuel your morning briefing with Freedom Forged Coffee',
      '☕ Earn loyalty points on every coffee order',
    ],
  },
  {
    url: 'https://mrheals.com',
    promos: [
      "🧪 Methylene Blue — cellular support everyone's talking about",
      '💧 CBD Sleep Tincture — 6000mg CBD + melatonin & chamomile',
      '🛡️ Reflux Shield — sodium alginate formula, cheesecake flavor',
      '💧 CBD Calm Tincture — 6000mg CBD + bergamot & lavender',
      '🧪 Clean ingredients, rogue intent — shop MrHeals wellness',
      '🌿 Modern wellness meets old-school remedies — MrHeals',
    ],
  },
];

export const METALS_PARTNER = [
  '🏛 **Ready to stack?**',
  'Contact our official partner **Miles Franklin Precious Metals**:',
  '📧 info@milesfranklin.com',
  '📞 1-952-929-7006',
  "*Tell them you're with the MarkZ community!*",
];

export const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

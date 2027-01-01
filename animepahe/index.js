// @ts-check
/// <reference path="../extension-api.d.ts" />

const BASE_URL = 'https://animepahe.pw';
const KWIK_HOST = 'kwik.cx';
const MEGABYTE = 1024 * 1024;
const SESSION_SEARCH_PAGES = 5;
const SEASONS = new Set(['winter', 'spring', 'summer', 'fall']);
const KWIK_LINK = /https?:\/\/kwik\.cx\/f\/[^"'\s<>]+/;
const KWIK_PARAMS = /\("(\w+)",\d+,"(\w+)",(\d+),(\d+),(\d+)\)/;
// The Kwik form redirects to the file host: never Kwik itself, and either a
// `file` query or a video extension.
const KWIK_DESTINATION =
  '^https://(?!kwik\\.cx(?:[/:?#]|$))[^/?#]+/' +
  '(?:[^?#]*\\.(?:mp4|mkv|webm|MP4|MKV|WEBM)(?:[?#]|$)|[^?#]*\\?(?:[^#]*&)?file=[^&#]+)';

/** Anime ids are AnimePahe's numeric ids; sessions rotate. @type {Map<string, string>} */
const sessions = new Map();

/** @param {string} path @param {Record<string, string | number>} query @param {Context} ctx */
async function api(path, query, ctx, cache = /** @type {CachePolicy} */ ('none')) {
  const response = await ctx.http.get(`${BASE_URL}/api`, {
    query: { m: path, ...query },
    responseType: 'json',
    cache,
  });
  return response.body;
}

function coverUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return BASE_URL + (raw.startsWith('/') ? raw : '/' + raw);
}

/** @param {any} result @returns {Anime} */
function toAnime(result) {
  /** @type {Anime} */
  const anime = { id: String(result.id), title: result.title, data: { session: result.session } };
  const poster = coverUrl(result.poster || result.snapshot);
  if (poster) anime.poster = poster;
  if (result.banner) anime.banner = coverUrl(result.banner);
  if (result.type) anime.type = String(result.type);
  if (result.status) anime.status = String(result.status);
  if (Number.isFinite(Number(result.episodes))) anime.episodes = Number(result.episodes);
  if (Number.isFinite(Number(result.score))) anime.score = Number(result.score);
  if (Number.isInteger(result.year)) anime.year = result.year;
  const season = String(result.season ?? '').toLowerCase();
  if (SEASONS.has(season)) anime.season = /** @type {Anime['season']} */ (season);
  sessions.set(anime.id, result.session);
  return anime;
}

/** @param {any} result @returns {Anime | null} */
function toAiringAnime(result) {
  const session = result.anime_session || result.session || '';
  if (!session) return null;
  return toAnime({
    id: result.anime_id ?? session,
    title: result.anime_title || result.title || 'Unknown',
    session,
    poster: result.snapshot || result.poster,
    banner: result.banner,
    type: result.type,
    status: result.status,
    episodes: result.episodes,
    score: result.score,
    year: result.year,
    season: result.season,
  });
}

/**
 * @param {string} query @param {number} page @param {Context} ctx
 * @returns {Promise<{ results: Anime[], lastPage: number }>}
 */
async function searchPage(query, page, ctx) {
  const body = await api('search', { q: query, page }, ctx, 'liveSearch');
  return { results: (body?.data ?? []).map(toAnime), lastPage: body?.last_page ?? 1 };
}

/**
 * A saved download only keeps the numeric id, so its current session is
 * found by searching the title again. Never another anime's session.
 * @param {Anime} anime @param {Context} ctx
 */
async function animeSession(anime, ctx) {
  const known = /** @type {any} */ (anime.data)?.session ?? sessions.get(anime.id);
  if (known) return known;
  for (let page = 1; page <= SESSION_SEARCH_PAGES; page++) {
    const { results, lastPage } = await searchPage(anime.title, page, ctx);
    if (results.some((result) => result.id === anime.id)) return sessions.get(anime.id);
    if (page >= lastPage) break;
  }
  throw new SourceError('Could not find the anime on AnimePahe again', { id: anime.id });
}

/** Parses `content` as digits in base `base`. @param {string} content @param {number} base */
function charCode(content, base) {
  let value = 0;
  [...content].reverse().forEach((digit, index) => {
    value += (Number.parseInt(digit, 10) || 0) * base ** index;
  });
  return value;
}

/** Kwik hides its download form in a packed script. @param {string} page */
function decodeKwikForm(page) {
  const match = KWIK_PARAMS.exec(page);
  if (!match) throw new SourceError('No match found for kwik param');
  const [, packed, key, offsetText, baseText] = match;
  const offset = Number(offsetText);
  const base = Number(baseText);
  const separator = key[base];
  let decoded = '';
  for (let index = 0; index < packed.length; index++) {
    let chunk = '';
    while (index < packed.length && packed[index] !== separator) chunk += packed[index++];
    for (let digit = 0; digit < key.length; digit++) chunk = chunk.replaceAll(key[digit], String(digit));
    decoded += String.fromCharCode(charCode(chunk, base) - offset);
  }
  return decoded;
}

/** @param {string} href @param {string} base */
function absolute(href, base) {
  if (/^https?:\/\//.test(href)) return href;
  const origin = /^https?:\/\/[^/]+/.exec(base)?.[0] ?? base;
  return href.startsWith('/') ? `${origin}${href}` : `${origin}/${href}`;
}

function gateReady() {
  return /kwik\.cx\/f\//.test(location.href) || !!document.querySelector('a[href*="kwik."]');
}

async function kwikPage(link, ctx) {
  const { url, referer } = /** @type {any} */ (link.data);
  const bridge = await ctx.browser.wait({
    url,
    ready: gateReady.toString(),
    headers: { Referer: referer },
  });
  let kwikUrl = /^https:\/\/kwik\.cx\/f\//.test(bridge.url) ? bridge.url : '';
  if (!kwikUrl) {
    kwikUrl = KWIK_LINK.exec(bridge.body)?.[0] ?? '';
  }
  if (!kwikUrl) throw new SourceError('No match found for kwik page link', { url });
  return { kwikUrl, bridgeUrl: bridge.url };
}

/** @type {Source} */
const animepahe = {
  async search(query, ctx) {
    return (await searchPage(query, 1, ctx)).results;
  },

  async feed(feedId, options, ctx) {
    if (feedId !== 'latest') throw new SourceError('Unknown AnimePahe feed', { feedId });
    const page = Math.max(1, Number(options?.page) || 1);
    const body = await api('airing', { page }, ctx);
    const rows = body?.data ?? [];
    const seen = new Set();
    /** @type {Anime[]} */
    const items = [];
    for (const row of rows) {
      const session = String(row?.anime_session || row?.session || '');
      if (!session || seen.has(session)) continue;
      seen.add(session);
      const anime = toAiringAnime(row);
      if (anime) items.push(anime);
    }
    const current = Number(body?.current_page ?? body?.currentPage ?? page) || page;
    const last = Number(body?.last_page ?? body?.lastPage ?? 0) || 0;
    return { items, page: current, hasMore: last > current };
  },

  // Sequels may continue the previous season's numbering (season 2 starting
  // at 14), so numbers are made relative to the first listed episode.
  async episodes(anime, range, ctx) {
    const session = await animeSession(anime, ctx);
    const first = await api('release', { id: session, sort: 'episode_asc', page: 1 }, ctx);
    const rows = first?.data ?? [];
    if (rows.length === 0) return [];
    const perPage = first.per_page;
    const lastPage = first.last_page ?? 1;
    const offset = rows[0].episode - 1;
    // Pages hold episodes by position; recaps shift it, so read one page
    // either side of the estimate.
    const fromPage = Math.max(1, Math.ceil(range.from / perPage) - 1);
    const toPage = Math.min(lastPage, Math.ceil(range.to / perPage) + 1);
    const pages = [];
    for (let page = Math.max(2, fromPage); page <= toPage; page++) pages.push(page);
    const rest = await Promise.all(
      pages.map((page) => api('release', { id: session, sort: 'episode_asc', page }, ctx)),
    );
    const all = [...(fromPage === 1 ? rows : []), ...rest.flatMap((body) => body?.data ?? [])];
    return all.map((row) => ({
      number: row.episode - offset,
      id: row.session,
      data: { anime: session },
    }));
  },

  // Each variant goes through pahe.win and a Kwik form, so only the chosen
  // one is resolved.
  async links(anime, episode, ctx) {
    const session = /** @type {any} */ (episode.data)?.anime ?? (await animeSession(anime, ctx));
    const pageUrl = `${BASE_URL}/play/${session}/${episode.id}`;
    const document = await ctx.html.parse((await ctx.http.get(pageUrl)).body);
    const containerRows = await document.select('#pickDownload a');
    let rows = containerRows.length > 0 ? containerRows : await document.select('a[href*="pahe.win"], a[href*="kwik."]');
    rows = rows.filter((row) => row.attrs.href);
    /** @type {Link[]} */
    const links = [];
    for (const row of rows) {
      const text = row.text || '';
      const qm = text.match(/(\d{3,4})p/);
      const sm = text.match(/\(([\d.]+\s*[MG]B)\)/);
      let sizeBytes = 0;
      if (sm) {
        const val = parseFloat(sm[1]);
        if (sm[1].includes('G')) sizeBytes = val * 1024 * 1024 * 1024;
        else if (sm[1].includes('M')) sizeBytes = val * 1024 * 1024;
        else sizeBytes = val;
      }
      links.push({
        id: row.attrs.href,
        resolution: qm ? Number(qm[1]) : null,
        quality: qm ? `${qm[1]}p` : '?',
        audio: /\beng\b/i.test(text) ? 'Dub' : 'Sub',
        sizeBytes,
        data: { url: row.attrs.href, referer: pageUrl },
      });
    }
    return links.sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
  },

  async resolveDirect(link, ctx) {
    const { kwikUrl, bridgeUrl } = await kwikPage(link, ctx);

    const kwik = await ctx.http.get(kwikUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: bridgeUrl,
      },
      browserMode: 'navigate',
    });
    const form = await ctx.html.parse(decodeKwikForm(kwik.body));
    const action = (await form.selectFirst('form'))?.attrs.action;
    const token = (await form.selectFirst('input'))?.attrs.value;
    if (!action || !token) throw new SourceError('Could not read the Kwik download form');

    const submitted = await ctx.http.post(absolute(action, kwikUrl), {
      form: { _token: token },
      browserMode: 'submitForm',
      captureNavigation: KWIK_DESTINATION,
      headers: { Origin: `https://${KWIK_HOST}`, Referer: kwikUrl },
    });
    const location = submitted.headers.location;
    if (!location) throw new SourceError('No Location header found in post response');
    return { url: location, headers: { Referer: kwikUrl } };
  },
};

registerExtension({ sources: { animepahe } });

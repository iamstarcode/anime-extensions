// @ts-check
/// <reference path="../extension-api.d.ts" />

const API = 'https://anipm.pk';
const EMBED = 'https://embed.settlar.io';
const QUALITIES = [1080, 720, 480, 360];

function absoluteUrl(value) {
  if (!value) return '';
  if (value.startsWith('http://') || value.startsWith('https://')) return value;
  if (value.startsWith('//')) return 'https:' + value;
  if (value.startsWith('/')) return API + value;
  return value;
}

function stableHandle(item) {
  const anilistId = Number(item.anilistId);
  if (item.source === 'anilist' && Number.isFinite(anilistId) && anilistId > 0 && anilistId < 800000000) {
    return 'ani-' + anilistId;
  }
  const id = Number(item.id);
  if (Number.isFinite(id) && id > 0 && id < 800000000) return 'set-' + id;
  return String(item.routeId || item.id || '');
}

function asInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function queryParam(url, name) {
  const match = new RegExp('[?&]' + name + '=([^&#]+)').exec(String(url || ''));
  return match ? decodeURIComponent(match[1]) : '';
}

async function getJSON(ctx, url, options = {}) {
  const response = await ctx.http.get(url, {
    ...options,
    responseType: 'json',
    headers: {
      Accept: 'application/json, text/plain, */*',
      Referer: API + '/',
      ...(options.headers || {}),
    },
  });
  return response.body;
}

function mapAnime(item) {
  const handle = stableHandle(item);
  const title = item.title || item.native;
  if (!handle || !title) return null;
  const poster = absoluteUrl(item.poster);
  const banner = absoluteUrl(item.banner);
  /** @type {Anime} */
  const anime = {
    id: handle,
    title,
    data: {
      handle,
      routeId: item.routeId || '',
      source: item.source || '',
      anilistId: item.anilistId || null,
      poster,
      banner,
      type: item.type || '',
      status: item.status || '',
      episodes: item.episodeCount || 0,
    },
  };
  if (poster) anime.poster = poster;
  if (banner) anime.banner = banner;
  if (item.type) anime.type = item.type;
  if (item.status) anime.status = item.status;
  if (Number.isFinite(Number(item.episodeCount))) anime.episodes = Number(item.episodeCount);
  if (Number.isFinite(Number(item.score))) anime.score = Number(item.score);
  if (Number.isInteger(item.year)) anime.year = item.year;
  return anime;
}

function seriesUrlFor(anime) {
  const data = /** @type {any} */ (anime.data) || {};
  const handle = data.handle || anime.id;
  if (!handle) throw new SourceError('Anime handle is missing');
  if (String(handle).startsWith('ani-')) {
    return API + '/api/anime/ani/' + encodeURIComponent(String(handle).slice(4)) + '?routes=e4';
  }
  const key = data.routeId || String(handle).replace(/^set-/, '');
  return API + '/api/anime/series/' + encodeURIComponent(key) + '?routes=e4';
}

async function searchCatalog(ctx, query) {
  const url = query
    ? API + '/api/anime/search?q=' + encodeURIComponent(query)
    : API + '/api/anime/catalog?page=1&limit=30&beta=1&sfw=1&sort=newest';
  const data = await getJSON(ctx, url);
  return (data.items || []).map(mapAnime).filter(Boolean);
}

async function resolveSelection(ctx, handle, animeRouteId, anilistId, number, channel) {
  const aid = Number(anilistId);
  let provider = 'settlar';
  let bootstrapHandle = animeRouteId || String(handle).replace(/^set-/, '');
  if (Number.isFinite(aid) && aid > 0 && aid < 800000000) {
    provider = 'anilist';
    bootstrapHandle = 'ani-' + aid;
  } else if (String(handle).startsWith('ani-')) {
    provider = 'anilist';
    bootstrapHandle = String(handle);
  }

  const fetchBootstrap = async (p, h) => {
    const url = API + '/api/anime/playback-bootstrap/' + p + '/' +
      encodeURIComponent(String(h)) +
      '?ep=' + encodeURIComponent(number) +
      '&lang=' + channel + '&backup=1';
    return getJSON(ctx, url);
  };

  let bootstrap;
  try {
    bootstrap = await fetchBootstrap(provider, bootstrapHandle);
  } catch (error) {
    if (provider !== 'anilist') throw error;
    provider = 'settlar';
    bootstrapHandle = animeRouteId || String(handle).replace(/^ani-|^set-/, '');
    bootstrap = await fetchBootstrap(provider, bootstrapHandle);
  }
  const selection = bootstrap.settlarSelection;
  if (!selection) throw new SourceError('AniPM did not return a settlar selection', { handle, number, channel });

  const sessionUrl = API + '/api/anime/settlar/session?selection=' +
    encodeURIComponent(selection) +
    '&provider=anipm&ep=' + encodeURIComponent(number) +
    '&channel=' + channel + '&telemetry=0';
  const session = await getJSON(ctx, sessionUrl);
  const embedUrl = session.embedUrl;
  if (!embedUrl) throw new SourceError('AniPM did not return an embed URL', { handle, number, channel });
  return embedUrl;
}

async function resolveBetaStream(ctx, anilistId, number, channel) {
  const copyUrl = API + '/api/anime/beta-server/' + encodeURIComponent(String(anilistId)) +
    '/copy?ep=' + encodeURIComponent(number) + '&lang=' + encodeURIComponent(channel);
  const copy = await getJSON(ctx, copyUrl);
  const player = copy?.player;
  if (!player) throw new SourceError('AniPM beta server did not return a player URL', { anilistId, number, channel });
  const token = queryParam(player, 't');
  if (!token) throw new SourceError('AniPM beta player URL has no session token');

  const embedSessionUrl = EMBED + '/api/embed/session?t=' + encodeURIComponent(token);
  const embedSession = await ctx.http.get(embedSessionUrl, {
    responseType: 'json',
    headers: {
      Accept: 'application/json, text/plain, */*',
      Referer: player,
      Origin: EMBED,
    },
  });
  const body = /** @type {any} */ (embedSession.body) || {};
  let manifest = body.source;
  if (!manifest) throw new SourceError('AniPM beta embed session has no stream URL', { anilistId, number, channel });
  if (manifest.startsWith('/')) manifest = EMBED + manifest;
  return {
    m3u8Url: manifest,
    headers: {
      Origin: EMBED,
      Referer: player,
    },
  };
}

/** @type {EpisodeSource} */
const anipm = {
  async search(query, ctx) {
    return searchCatalog(ctx, query);
  },

  async feed(feedId, options, ctx) {
    const page = Math.max(1, Number(options?.page) || 1);
    if (feedId === 'top-weekly-anime' || feedId === 'top-weekly-movies') {
      const format = feedId === 'top-weekly-movies' ? '&format=MOVIE' : '';
      const data = await getJSON(ctx, API + '/api/anime/top-watched?range=week' + format);
      return {
        items: (data.items || []).map(mapAnime).filter(Boolean),
        page: 1,
        hasMore: false,
      };
    }
    if (feedId === 'trending' || feedId === 'popular' || feedId === 'latest') {
      const sort = feedId === 'latest' ? 'newest' : feedId;
      const data = await getJSON(
        ctx,
        API + '/api/anime/catalog?page=' + page + '&limit=30&beta=1&sfw=1&sort=' + sort,
      );
      return {
        items: (data.items || []).map(mapAnime).filter(Boolean),
        page: Number(data.page) || page,
        hasMore: Boolean(data.hasNextPage),
      };
    }
    throw new SourceError('Unknown AniPM feed', { feedId });
  },

  async episodes(anime, _range, ctx) {
    const series = await getJSON(ctx, seriesUrlFor(anime));
    const data = /** @type {any} */ (anime.data) || {};
    const handle = data.handle || anime.id;
    const animeRouteId = data.routeId || series.routeId || '';
    const anilistId = data.anilistId || series.anilistId || '';
    const betaOnly = Boolean(series.betaOnly);
    return (series.episodes || []).map((episode) => {
      const number = asInt(episode.number);
      const title = episode.title ? 'Episode ' + number + ' - ' + episode.title : 'Episode ' + number;
      return {
        number,
        id: String(number),
        data: {
          handle,
          number,
          routeId: episode.routeId || '',
          animeRouteId,
          anilistId,
          betaOnly,
          sub: Boolean(episode.sub),
          dub: Boolean(episode.dub),
        },
      };
    }).filter((episode) => episode.number > 0);
  },

  async links(anime, episode, ctx) {
    const episodeData = /** @type {any} */ (episode.data) || {};
    const handle = episodeData.handle || /** @type {any} */ (anime.data)?.handle || anime.id;
    const number = asInt(episodeData.number || episode.number);
    /** @type {Link[]} */
    const links = [];
    for (const channel of ['sub', 'dub']) {
      const enabled = channel === 'sub' ? episodeData.sub !== false : Boolean(episodeData.dub);
      if (!enabled) continue;
      for (const resolution of QUALITIES) {
        links.push({
          id: channel + '-' + resolution,
          resolution,
          audio: channel === 'sub' ? 'ja' : 'en',
          data: {
            channel,
            quality: resolution + 'p',
            handle,
            number,
            routeId: episodeData.routeId || '',
            animeRouteId: episodeData.animeRouteId || '',
            anilistId: episodeData.anilistId || '',
            betaOnly: Boolean(episodeData.betaOnly),
          },
        });
      }
    }
    return links;
  },

  async resolveStream(link, ctx) {
    const data = /** @type {any} */ (link.data) || {};
    const handle = data.handle || '';
    const number = asInt(data.number);
    const channel = data.channel === 'dub' ? 'dub' : 'sub';
    if (!handle || !number) {
      throw new SourceError('AniPM episode handle or number is missing', { link: link.id });
    }
    const aid = Number(data.anilistId);
    const hasBetaId = Number.isFinite(aid) && aid > 0 && aid < 800000000;
    if (data.betaOnly && hasBetaId) {
      return await resolveBetaStream(ctx, aid, number, channel);
    }
    try {
      const embedUrl = await resolveSelection(
        ctx,
        handle,
        data.animeRouteId || '',
        data.anilistId || '',
        number,
        channel,
      );
      const token = queryParam(embedUrl, 't');
      if (!token) throw new SourceError('AniPM embed URL has no session token');

      const embedSessionUrl = EMBED + '/api/embed/session?t=' + encodeURIComponent(token);
      const embedSession = await ctx.http.get(embedSessionUrl, {
        responseType: 'json',
        headers: {
          Accept: 'application/json, text/plain, */*',
          Referer: embedUrl,
          Origin: EMBED,
        },
      });
      const body = /** @type {any} */ (embedSession.body) || {};
      let manifest = body.source;
      if (!manifest) throw new SourceError('AniPM embed session has no stream URL', { handle, number, channel });
      if (manifest.startsWith('/')) manifest = EMBED + manifest;

      return {
        m3u8Url: manifest,
        headers: {
          Origin: EMBED,
          Referer: embedUrl,
        },
      };
    } catch (error) {
      if (hasBetaId) return await resolveBetaStream(ctx, aid, number, channel);
      throw error;
    }
  },
};

registerExtension({ sources: { anipm } });

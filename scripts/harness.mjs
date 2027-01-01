import fs from 'node:fs';
import path from 'node:path';

export class SourceError extends Error {
  constructor(message, metadata = {}) {
    super(message);
    this.name = 'SourceError';
    this.metadata = metadata;
  }
}

export class UserError extends Error {
  constructor(title, description = '') {
    super(title);
    this.name = 'UserError';
    this.title = title;
    this.description = description;
  }
}

export class CancelledError extends Error {
  constructor(message = 'Cancelled') {
    super(message);
    this.name = 'CancelledError';
  }
}

export class HostError extends Error {
  constructor(message, hostRef) {
    super(message);
    this.name = 'HostError';
    this.hostRef = hostRef;
  }
}

export function loadExtension(packageDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, 'manifest.json'), 'utf8'));
  const scriptPath = path.join(packageDir, 'index.js');
  const code = fs.readFileSync(scriptPath, 'utf8');
  let registered = null;
  const registerExtension = (definition) => {
    if (registered) throw new Error('registerExtension was already called');
    if (!definition || typeof definition !== 'object' || !definition.sources || typeof definition.sources !== 'object') {
      throw new TypeError('registerExtension expects { sources: { id: source } }');
    }
    registered = definition;
  };
  const fn = new Function(
    'registerExtension',
    'SourceError',
    'UserError',
    'CancelledError',
    'HostError',
    code + `\n//# sourceURL=${scriptPath}`,
  );
  fn(registerExtension, SourceError, UserError, CancelledError, HostError);
  if (!registered) throw new Error(`${manifest.id}: index.js did not call registerExtension`);
  return { manifest, definition: registered, sources: registered.sources, packageDir };
}

function hasCapability(source, capability) {
  const caps = Array.isArray(source.capabilities) ? source.capabilities : [];
  return caps.some((cap) => String(cap).toLowerCase() === capability);
}

export function validateDefinition(manifest, definition) {
  const errors = [];
  const declared = new Map((manifest.sources || []).map((source) => [source.id, source]));
  const registered = definition.sources || {};
  for (const sourceId of Object.keys(registered)) {
    if (!declared.has(sourceId)) errors.push(`registered undeclared source ${JSON.stringify(sourceId)}`);
  }
  for (const [sourceId, source] of declared) {
    const impl = registered[sourceId];
    if (!impl || typeof impl !== 'object') {
      errors.push(`source ${JSON.stringify(sourceId)} was not registered`);
      continue;
    }
    const required = ['search', 'episodes', 'links'];
    const feeds = Array.isArray(source.feeds) ? source.feeds : [];
    if (feeds.length) required.push('feed');
    const caps = Array.isArray(source.capabilities) ? source.capabilities : [];
    const stream = caps.some((cap) => String(cap).toLowerCase() === 'stream');
    const direct = caps.some((cap) => String(cap).toLowerCase() === 'direct') || !stream;
    if (direct) required.push('resolveDirect');
    if (stream) required.push('resolveStream');
    for (const method of required) {
      if (typeof impl[method] !== 'function') {
        errors.push(`source ${JSON.stringify(sourceId)} is missing method ${method}()`);
      }
    }
  }
  return errors;
}

export function validateExtensionDir(packageDir) {
  const loaded = loadExtension(packageDir);
  const errors = validateDefinition(loaded.manifest, loaded.definition);
  if (errors.length) throw new Error(errors.join('; '));
  return loaded;
}

const notImplemented = (name) => async () => {
  throw new Error(`mock context does not implement ${name}`);
};

export function mockContext(handlers = {}) {
  const request = async (options) => {
    if (typeof handlers.http !== 'function') return notImplemented('ctx.http')(options);
    const result = (await handlers.http(options)) || {};
    const response = {
      status: result.status ?? 200,
      ok: result.ok ?? ((result.status ?? 200) >= 200 && (result.status ?? 200) < 300),
      url: result.url ?? options.url,
      headers: result.headers ?? {},
      body: result.body ?? '',
    };
    if (options.responseType === 'json' && typeof response.body === 'string') {
      response.body = JSON.parse(response.body);
    }
    return response;
  };
  const http = {
    request,
    get: (url, options = {}) => request({ ...options, url, method: 'GET' }),
    post: (url, options = {}) => request({ ...options, url, method: 'POST' }),
  };
  const html = handlers.html ?? {
    parse: notImplemented('ctx.html.parse'),
  };
  const browser = handlers.browser ?? {
    click: notImplemented('ctx.browser.click'),
    wait: notImplemented('ctx.browser.wait'),
  };
  const crypto = handlers.crypto ?? {
    digest: notImplemented('ctx.crypto.digest'),
    aesDecrypt: notImplemented('ctx.crypto.aesDecrypt'),
  };
  const media = handlers.media ?? {
    parseFileNames: notImplemented('ctx.media.parseFileNames'),
  };
  const log = { fine: () => {}, info: () => {}, warning: () => {} };
  return {
    settings: handlers.settings ?? {},
    http,
    browser,
    html,
    crypto,
    media,
    sleep: handlers.sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    cancelled: false,
    log,
  };
}

export { hasCapability };

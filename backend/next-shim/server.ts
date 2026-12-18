export interface CookieSerializeOptions {
  domain?: string;
  expires?: Date;
  httpOnly?: boolean;
  maxAge?: number;
  partitioned?: boolean;
  path?: string;
  sameSite?: boolean | 'lax' | 'strict' | 'none';
  secure?: boolean;
}

export interface RequestCookieEntry {
  name: string;
  value: string;
}

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const rawName = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!rawName) continue;
    try {
      map.set(rawName, decodeURIComponent(rawVal));
    } catch {
      map.set(rawName, rawVal);
    }
  }
  return map;
}

function serializeSetCookieHeader(
  name: string,
  value: string,
  options: CookieSerializeOptions = {}
): string {
  const segments = [`${name}=${encodeURIComponent(value)}`];
  if (options.maxAge !== undefined && Number.isFinite(options.maxAge)) {
    segments.push(`Max-Age=${Math.floor(options.maxAge)}`);
  }
  if (options.expires instanceof Date && !Number.isNaN(options.expires.getTime())) {
    segments.push(`Expires=${options.expires.toUTCString()}`);
  }
  if (options.domain) {
    segments.push(`Domain=${options.domain}`);
  }
  segments.push(`Path=${options.path || '/'}`);

  if (options.sameSite === true) {
    segments.push('SameSite=Strict');
  } else if (typeof options.sameSite === 'string') {
    const normalized = options.sameSite.trim().toLowerCase();
    if (normalized === 'strict') segments.push('SameSite=Strict');
    else if (normalized === 'lax') segments.push('SameSite=Lax');
    else if (normalized === 'none') segments.push('SameSite=None');
  }

  if (options.httpOnly) segments.push('HttpOnly');
  if (options.secure) segments.push('Secure');
  if (options.partitioned) segments.push('Partitioned');

  return segments.join('; ');
}

export class NextRequest extends Request {
  public readonly nextUrl: URL;
  public readonly cookies: {
    get: (name: string) => RequestCookieEntry | undefined;
    getAll: () => RequestCookieEntry[];
    has: (name: string) => boolean;
  };

  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init);
    this.nextUrl = new URL(this.url);
    const parsedCookies = parseCookieHeader(this.headers.get('cookie'));
    this.cookies = {
      get: (name: string) => {
        const value = parsedCookies.get(name);
        return value !== undefined ? { name, value } : undefined;
      },
      getAll: () =>
        Array.from(parsedCookies.entries()).map(([name, value]) => ({
          name,
          value,
        })),
      has: (name: string) => parsedCookies.has(name),
    };
  }
}

export class NextResponse extends Response {
  public readonly cookies: {
    set: (name: string, value: string, options?: CookieSerializeOptions) => void;
    delete: (name: string) => void;
  };

  constructor(body?: BodyInit | Buffer | Uint8Array | null, init?: ResponseInit) {
    const normalizedBody =
      body !== null &&
      body !== undefined &&
      typeof Buffer !== 'undefined' &&
      Buffer.isBuffer(body)
        ? new Uint8Array(body)
        : (body as BodyInit | null | undefined);
    super(normalizedBody, init);

    this.cookies = {
      set: (name: string, value: string, options?: CookieSerializeOptions) => {
        this.headers.append(
          'Set-Cookie',
          serializeSetCookieHeader(name, value, options)
        );
      },
      delete: (name: string) => {
        this.headers.append(
          'Set-Cookie',
          serializeSetCookieHeader(name, '', { maxAge: 0, path: '/' })
        );
      },
    };
  }

  static json<T = unknown>(data: T, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/json; charset=utf-8');
    }
    return new NextResponse(JSON.stringify(data), {
      ...init,
      headers,
    });
  }

  static redirect(url: string | URL, init?: number | ResponseInit): NextResponse {
    const status =
      typeof init === 'number' ? init : (init?.status ?? 307);
    const headers = new Headers(typeof init === 'object' ? init?.headers : undefined);
    headers.set('Location', typeof url === 'string' ? url : url.toString());
    return new NextResponse(null, {
      ...(typeof init === 'object' ? init : {}),
      status,
      headers,
    });
  }

  static next(init?: ResponseInit): NextResponse {
    return new NextResponse(null, init);
  }
}

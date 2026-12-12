import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: [
          '*',
          'Googlebot',
          'Googlebot-Image',
          'Bingbot',
          'DuckDuckBot',
          'Baiduspider',
          'Yandex',
          'Slurp',
          'AhrefsBot',
          'SemrushBot',
          'MJ12bot',
          'DotBot',
          'GPTBot',
          'ChatGPT-User',
          'CCBot',
          'ClaudeBot',
          'Bytespider',
          'PerplexityBot',
          'Applebot-Extended',
        ],
        disallow: '/',
      },
    ],
  };
}

import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const REPO = 'AMMIROSOH/Kdenlive-mcp';

interface ReleaseAsset {
  name: string;
  size: number;
  url: string;
}

interface ReleaseData {
  tag: string;
  name: string;
  url: string;
  publishedAt: string;
  assets: ReleaseAsset[];
  source?: 'api' | 'snapshot';
}

async function loadRelease(): Promise<ReleaseData> {
  const fallback = JSON.parse(
    readFileSync(
      new URL('./src/release-fallback.json', import.meta.url),
      'utf8',
    ),
  ) as ReleaseData;
  if (process.env.SITE_RELEASE_OVERRIDE) {
    const override = JSON.parse(
      readFileSync(process.env.SITE_RELEASE_OVERRIDE, 'utf8'),
    ) as ReleaseData;
    return { ...override, source: 'snapshot' };
  }
  if (process.env.SITE_OFFLINE) {
    console.warn('[release] SITE_OFFLINE set; using bundled snapshot.');
    return { ...fallback, source: 'snapshot' };
  }
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'kdenlive-mcp-site',
    };
    if (process.env.GITHUB_TOKEN)
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const response = await fetch(
      `https://api.github.com/repos/${REPO}/releases/latest`,
      {
        headers,
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as {
      tag_name: string;
      name: string;
      html_url: string;
      published_at: string;
      assets?: Array<{
        name: string;
        size: number;
        browser_download_url: string;
      }>;
    };
    return {
      tag: data.tag_name,
      name: data.name,
      url: data.html_url,
      publishedAt: data.published_at,
      assets: (data.assets ?? []).map((a) => ({
        name: a.name,
        size: a.size,
        url: a.browser_download_url,
      })),
      source: 'api',
    };
  } catch (error) {
    console.warn(
      `[release] GitHub API unavailable (${(error as Error).message}); using bundled snapshot.`,
    );
    return { ...fallback, source: 'snapshot' };
  }
}

export default defineConfig(async () => {
  const release = await loadRelease();
  return {
    base: './',
    define: {
      __RELEASE__: JSON.stringify(release),
    },
    build: {
      target: 'es2022',
      assetsInlineLimit: 4096,
    },
  };
});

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

declare const __RELEASE__: ReleaseData;

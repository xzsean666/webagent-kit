import type { RustXngReleaseManifest } from "../types/index.js";

export const PINNED_RUSTXNG_VERSION = "v1.5.0";

export const DEFAULT_RUSTXNG_DOWNLOAD_BASE_URL = `https://github.com/RustXNG/RustXNG/releases/download/${PINNED_RUSTXNG_VERSION}`;

/**
 * Exact release asset filenames and SHA256 digests copied verbatim from
 * RustXNG/RustXNG release v1.5.0 release-manifest.json
 * (commit ba38a5f9f645a1153323abafe31ba86ccf69ddb9).
 */
export const RUSTXNG_RELEASE_MANIFEST: RustXngReleaseManifest = {
  version: PINNED_RUSTXNG_VERSION,
  assets: {
    "x86_64-unknown-linux-gnu": {
      target: "x86_64-unknown-linux-gnu",
      filename: "rustxng-v1.5.0-x86_64-unknown-linux-gnu",
      sha256: "1a4a97fe7474c39a3ec64855e2892ff933e73a1eb324e7e77d71bfd1e1300036",
    },
    "aarch64-unknown-linux-gnu": {
      target: "aarch64-unknown-linux-gnu",
      filename: "rustxng-v1.5.0-aarch64-unknown-linux-gnu",
      sha256: "81dd2504d4ed579d9264fb7bb1e66ece364385631c34787856e507d6d543933a",
    },
    "x86_64-unknown-linux-musl": {
      target: "x86_64-unknown-linux-musl",
      filename: "rustxng-v1.5.0-x86_64-unknown-linux-musl",
      sha256: "0f01f720a2e5abe4ab3b2441d6d9d7a432e5cde8134c0d8bf239a66ee34fcbc3",
    },
    "aarch64-apple-darwin": {
      target: "aarch64-apple-darwin",
      filename: "rustxng-v1.5.0-aarch64-apple-darwin",
      sha256: "d64fdac33052f46430b6622bf07ab7e163b562a63c715811d025e8b45fac8873",
    },
    "x86_64-apple-darwin": {
      target: "x86_64-apple-darwin",
      filename: "rustxng-v1.5.0-x86_64-apple-darwin",
      sha256: "8d338410c0f40287cd36fae2318c06fa2b2ddf68197c4617fae8a1735f0575c5",
    },
    "x86_64-pc-windows-msvc": {
      target: "x86_64-pc-windows-msvc",
      filename: "rustxng-v1.5.0-x86_64-pc-windows-msvc.exe",
      sha256: "dc7e0bed6814b358511eab65e883cd8f51a058cc52eaf2e3d697c1832d19c27a",
    },
  },
};

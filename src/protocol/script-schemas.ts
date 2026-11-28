// SPDX-License-Identifier: Apache-2.0
// Schema pieces for what a page says about the scripts it runs: bounded text, no type imports,
// so that scripts/gen-validators.ts can load it with Node's type stripping.

/** The origin of a script: scheme and a plain lower-case host, no path, no control characters. */
export const SCRIPT_ORIGIN = {
  type: 'string',
  pattern: '^https?://[a-z0-9_.:\\[\\]-]{1,253}$',
  maxLength: 270,
  nullable: true,
} as const;

export const HOST = {
  type: 'string',
  maxLength: 270,
  pattern:
    '^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*|\\[[0-9a-f:.]{2,45}\\])(?::\\d{1,5})?$',
} as const;

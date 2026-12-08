// SourceGlyph.jsx — the picture shown when a row or card has no artwork of
// its own: the app's registered icon, else an icon for the content's source.
// Used as ShimmerAvatar's fallback children in place of a first letter.
import React from 'react';
import {
  IconApps, IconFolder, IconList, IconPhoto, IconSearch, IconPlayerPlay,
} from '@tabler/icons-react';
import { getApp, resolveAppDisplay } from '../../../../frontend/src/lib/appRegistry.js';

const SOURCE_ICONS = {
  app: IconApps,
  list: IconList,
  menu: IconList,
  watchlist: IconList,
  program: IconPlayerPlay,
  query: IconSearch,
  files: IconFolder,
  media: IconFolder,
};

function sourceOf(input, source) {
  if (source) return String(source).toLowerCase();
  const match = typeof input === 'string' ? input.match(/^([a-z][\w-]*):/i) : null;
  return match ? match[1].toLowerCase() : null;
}

function appIconFor(input) {
  if (typeof input !== 'string' || !input.startsWith('app:')) return null;
  const display = resolveAppDisplay(input);
  return display ? getApp(display.appId)?.icon || null : null;
}

/**
 * @param {object} props
 * @param {string} [props.input] - the content id ("app:<id>", "<source>:<id>")
 * @param {string} [props.source] - the resolved source, when known
 * @param {number} [props.size]
 */
export default function SourceGlyph({ input, source, size = 16 }) {
  const appIcon = appIconFor(input);
  if (appIcon) {
    return <img src={appIcon} alt="" width={size} height={size} style={{ objectFit: 'contain' }} />;
  }
  const Icon = SOURCE_ICONS[sourceOf(input, source)] || IconPhoto;
  return <Icon size={size} aria-hidden="true" />;
}

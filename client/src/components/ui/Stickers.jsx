import clsx from 'clsx';
import { useTheme } from '../../context/ThemeContext';

/** Cute sticker artwork (SVG image files in /public/stickers) — shown only with the Anjali Pink theme. */
export const STICKERS = ['bow', 'heart', 'sparkle', 'bunny', 'cloud', 'flower', 'butterfly', 'strawberry', 'crown'];
export const useStickers = () => useTheme().colorTheme === 'anjali';

export function Sticker({ name, size = 40, rotate = 0, motion, className, style }) {
  return (
    <img src={`/stickers/${name}.svg`} alt="" aria-hidden="true" draggable="false" width={size} height={size}
      className={clsx('sticker', motion === 'float' && 'sticker-float', motion === 'wiggle' && 'sticker-wiggle', className)}
      style={{ width: size, height: 'auto', '--r': `${rotate}deg`, transform: motion ? undefined : `rotate(${rotate}deg)`, ...style }} />
  );
}

/** Pick a stable sticker for a string (page title etc.), so each page has its own little friend. */
export function stickerFor(text, offset = 0) {
  let h = 0;
  for (const ch of String(text || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STICKERS[(h + offset) % STICKERS.length];
}

/** Renders children only when the Anjali Pink theme is on. */
export function OnlyAnjali({ children }) {
  return useStickers() ? children : null;
}

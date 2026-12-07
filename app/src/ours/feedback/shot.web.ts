import { toJpeg } from 'html-to-image';
import { colors } from '../../theme';

/**
 * The page as it looks now, as a JPEG data: URL, without the report button itself. Pictures
 * from other sites (avatars) may come out blank; that's fine for a bug report. Null if it fails
 * or takes too long.
 */
export async function captureScreen(): Promise<string | null> {
  const el = document.getElementById('root') ?? document.body;
  const shot = toJpeg(el, {
    quality: 0.7,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    backgroundColor: colors.bg,
    filter: (n) => !(n instanceof HTMLElement && n.id === 'feedback-button'),
    imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
  }).catch(() => null);
  const late = new Promise<null>((done) => setTimeout(() => done(null), 5000));
  return Promise.race([shot, late]);
}

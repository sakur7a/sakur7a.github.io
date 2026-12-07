export const POSTS_DIRECTORY = '_posts';
export const PAGES_DIRECTORY = 'content/pages';

export function coverImage({ cover, cover_position, header_image, header_position }) {
  const source = cover || header_image || '';
  const position = cover ? cover_position : header_position;
  return { source, position: /^\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%$/.test(position) ? position : '50% 50%' };
}

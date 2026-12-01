/**
 * 歌单收藏身份的纯函数。
 *
 * 单独放在 utils 里，方便测试；同时避免把「怎么判断收藏」散落在页面组件中。
 * 匹配条件必须与内核 `userActions.unfavoritePlaylist` 保持一致：
 * 取消收藏时内核也是用数字 listid / 原歌单 gid / 原歌单 listid 三种身份去
 * `userPlaylists` 里找那条收藏副本。
 */
import type { PlaylistMeta } from '@/models/playlist';

const hasValue = (value: unknown): boolean =>
  value !== undefined && value !== null && String(value) !== '';

/** 列表项的身份键：同一个歌单在公开列表与用户歌单里可能用不同字段表示 */
export const playlistFavoriteKey = (meta: PlaylistMeta): string =>
  String(
    meta.globalCollectionId ||
      meta.listCreateGid ||
      meta.listCreateListid ||
      meta.listid ||
      meta.id ||
      meta.name ||
      '',
  );

/**
 * 判断 `favorite`（用户歌单里的一条）是否是 `target`（列表里的歌单）的收藏副本。
 *
 * · 排除专辑收藏（source === 2）；
 * · 排除当前用户自己创建的歌单（自己的歌单不需要「喜欢」）；
 * · 用本地 listid、原歌单 gid、原歌单 listid 任一匹配。
 */
export const isCollectedPlaylistCopy = (
  favorite: PlaylistMeta,
  target: PlaylistMeta,
  currentUserId?: number,
): boolean => {
  if (favorite.source === 2) return false;
  if (currentUserId && favorite.listCreateUserid === currentUserId) return false;

  const targetIds = [
    target.id,
    target.listid,
    target.listCreateListid,
    target.listCreateGid,
    target.globalCollectionId,
  ]
    .filter(hasValue)
    .map(String);
  if (targetIds.length === 0) return false;

  const localId = String(favorite.listid ?? favorite.id ?? '');
  const originalGid = String(favorite.listCreateGid ?? favorite.globalCollectionId ?? '');
  const originalListId = String(favorite.listCreateListid ?? '');

  return (
    (localId !== '' && targetIds.includes(localId)) ||
    (originalGid !== '' && targetIds.includes(originalGid)) ||
    (originalListId !== '' && targetIds.includes(originalListId))
  );
};
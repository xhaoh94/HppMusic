/**
 * 歌单列表项的红心收藏。
 *
 * 「是否已喜欢」不能看列表接口的字段：首页推荐、分类、搜索返回的都是公开歌单，
 * 并不携带当前用户的收藏状态。唯一可靠的数据源是 `playlistStore.userPlaylists`
 * ——收藏歌单在服务端会多出一条用户歌单记录。
 *
 * 匹配规则必须与内核 `unfavoritePlaylist` 保持一致（数字 listid / 原歌单 gid /
 * 原歌单 listid 三种身份任一命中），否则会出现「红心亮着却取消不掉」。
 * 这里没有改内核文件：`src/renderer/**` 由 `sync-upstream` 全量覆盖，
 * 移动端差异一律留在 `src/mobile/**`。
 */
import { computed, ref, watch } from 'vue';
import type { PlaylistMeta } from '@/models/playlist';
import { usePlaylistStore } from '@/stores/playlist';
import { useUserStore } from '@/stores/user';
import { useToastStore } from '@/stores/toast';
import { isCollectedPlaylistCopy, playlistFavoriteKey } from '@mobile/utils/playlistFavorite';
import logger from '@/utils/logger';

/**
 * 用户歌单只拉一次。
 *
 * 首页、探索、搜索都会用到收藏状态；每次进页面都重新拉 30 条一页的用户歌单
 * 既慢又没必要。按「用户 + 歌单代际」缓存，账号切换 / 退出登录时
 * `resetUserCollections()` 会递增 `userCollectionsGeneration`，缓存自动失效；
 * 用户 id 变化也会换签名，避免把上一个账号的收藏当成当前账号的。
 */
let loadedSignature = '';
let loading: { signature: string; promise: Promise<void> } | null = null;

export function usePlaylistFavorite() {
  const playlist = usePlaylistStore();
  const user = useUserStore();
  const toast = useToastStore();

  /** 每个卡片独立的请求状态，防止连点造成重复收藏/取消 */
  const pendingKeys = ref<Set<string>>(new Set());
  /**
   * 乐观覆盖层：点下红心后立刻改状态，不等 `fetchUserPlaylists()` 跑完。
   * 该动作内部会重新拉用户歌单（还会顺带刷新「我喜欢」歌曲），可能要一两秒；
   * 如果红心等接口回来才变色，手感会很卡。请求成功后用返回的 store 状态校准并清除覆盖。
   */
  const optimistic = ref<Map<string, boolean>>(new Map());

  const currentUserId = computed<number | undefined>(() => {
    const value = Number(user.info?.userid);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  });

  /** 自己的歌单不能收藏自己，也不该显示红心 */
  const isOwned = (meta: PlaylistMeta): boolean =>
    Boolean(currentUserId.value && meta.listCreateUserid === currentUserId.value);

  /** 歌单（排除专辑收藏）且不是自己创建的，才显示红心按钮 */
  const isLikeable = (meta: PlaylistMeta): boolean =>
    meta.source !== 2 && !isOwned(meta);

  /** 只认服务端状态，不读乐观覆盖层 */
  const storeIsFavorite = (meta: PlaylistMeta): boolean => {
    const userId = currentUserId.value;
    if (!userId) return false;
    return (playlist.userPlaylists ?? []).some((item) =>
      isCollectedPlaylistCopy(item, meta, userId),
    );
  };

  const isFavorite = (meta: PlaylistMeta): boolean => {
    const key = playlistFavoriteKey(meta);
    const override = optimistic.value.get(key);
    if (override !== undefined) return override;
    return storeIsFavorite(meta);
  };

  const isPending = (meta: PlaylistMeta): boolean =>
    pendingKeys.value.has(playlistFavoriteKey(meta));

  /** 列表项是否要显示红心：只有「已喜欢」的歌单才显示（未喜欢的卡片保持干净） */
  const showsHeart = (meta: PlaylistMeta): boolean =>
    isLikeable(meta) && isFavorite(meta);

  const markPending = (key: string, pending: boolean) => {
    const next = new Set(pendingKeys.value);
    if (pending) next.add(key);
    else next.delete(key);
    pendingKeys.value = next;
  };

  const setOptimistic = (key: string, liked: boolean) => {
    const next = new Map(optimistic.value);
    next.set(key, liked);
    optimistic.value = next;
  };

  const clearOptimistic = (key: string) => {
    if (!optimistic.value.has(key)) return;
    const next = new Map(optimistic.value);
    next.delete(key);
    optimistic.value = next;
  };

  const ensureLoaded = async (): Promise<void> => {
    const userId = currentUserId.value;
    if (!userId) return;
    const signature = `${userId}:${playlist.userCollectionsGeneration}`;
    if (loadedSignature === signature) return;
    if (!loading || loading.signature !== signature) {
      const promise = playlist
        .fetchUserPlaylists()
        .then(() => {
          loadedSignature = signature;
        })
        .catch((error) => {
          logger.warn('PlaylistFavorite', 'Load user playlists failed', error);
        })
        .finally(() => {
          if (loading?.promise === promise) loading = null;
        });
      loading = { signature, promise };
    }
    await loading.promise;
  };

  // 账号切换 / 退出后重新登录：缓存页面（HomePage / ExplorePage 走 KeepAlive）
  // 不会重新挂载，必须在这里主动换掉上一个账号的红心状态并重拉。
  watch([currentUserId, () => playlist.userCollectionsGeneration], () => {
    // 强制换签名，确保切回旧账号时也重新拉，而不是命中上一个账号的缓存
    loadedSignature = '';
    optimistic.value = new Map();
    pendingKeys.value = new Set();
    if (currentUserId.value) void ensureLoaded();
  });

  const toggleFavorite = async (meta: PlaylistMeta): Promise<boolean> => {
    const userId = currentUserId.value;
    if (!userId) {
      toast.loginRequired('喜欢歌单');
      return false;
    }
    if (!isLikeable(meta)) return false;

    const key = playlistFavoriteKey(meta);
    if (pendingKeys.value.has(key)) return false;
    // 以点击时**看到的状态**决定用户想切到哪一边。红心只在已喜欢时显示，
    // 所以这里通常是“取消”；用户歌单加载完后若发现已经是目标状态，只同步不请求。
    const desired = !isFavorite(meta);
    markPending(key, true);
    // 先按当前已知状态翻转，红心立即响应
    setOptimistic(key, desired);

    try {
      // 首次进入列表时用户歌单可能还在路上，先等它落地再判方向，
      // 否则会把「已收藏」误判成「未收藏」而重复收藏。
      await ensureLoaded();
      if (storeIsFavorite(meta) === desired) {
        clearOptimistic(key);
        toast.success(desired ? '已喜欢' : '已取消喜欢');
        return true;
      }
      const ok = desired
        ? await playlist.favoritePlaylist(meta, userId)
        : await playlist.unfavoritePlaylist(meta, userId);
      if (!ok) throw new Error(desired ? '喜欢失败' : '取消喜欢失败');
      toast.success(desired ? '已喜欢' : '已取消喜欢');
      // store 已刷新到目标状态就撤掉覆盖层；匹配不上时保留，避免红心“跳回去”
      if (storeIsFavorite(meta) === desired) clearOptimistic(key);
      return true;
    } catch (error) {
      clearOptimistic(key);
      logger.warn('PlaylistFavorite', 'Toggle favorite playlist failed', error);
      toast.danger(error instanceof Error ? error.message : '操作失败，请稍后重试');
      return false;
    } finally {
      markPending(key, false);
    }
  };

  return {
    currentUserId,
    isOwned,
    isLikeable,
    isFavorite,
    showsHeart,
    isPending,
    ensureLoaded,
    toggleFavorite,
  };
}
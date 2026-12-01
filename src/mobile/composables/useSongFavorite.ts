/**
 * 歌曲行红心：判断「当前歌曲是否已在『我喜欢』」并执行取消喜欢。
 *
 * 内核把收藏状态放在 `playlistStore.favorites`（服务端「我喜欢」歌单的完整快照），
 * `isFavoriteSong()` 已经处理了 mixSongId / hash 等身份回退。这里只负责：
 * · 确保收藏列表加载完成（否则所有红心都会误判成未收藏）；
 * · 每个 SongRow 共享一次加载，不按行重复请求；
 * · 取消喜欢时统一走内核 `removeFavoriteSong()`，由它做乐观更新与失败回滚。
 *
 * 仍然不改 `src/renderer/**`：内核文件会被 `sync-upstream` 全量覆盖。
 */
import { computed, ref } from 'vue';
import type { Song } from '@/models/song';
import { usePlaylistStore } from '@/stores/playlist';
import { useUserStore } from '@/stores/user';
import { useToastStore } from '@/stores/toast';
import { songKeyOf } from '@mobile/utils/songKey';
import logger from '@/utils/logger';

let loadedSignature = '';
let loading: { signature: string; promise: Promise<void> } | null = null;

export function useSongFavorite() {
  const playlist = usePlaylistStore();
  const user = useUserStore();
  const toast = useToastStore();

  /** 每首歌独立的请求状态，避免连点重复提交 */
  const pendingKeys = ref<Set<string>>(new Set());

  const currentUserId = computed<number | undefined>(() => {
    const value = Number(user.info?.userid);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  });

  const isFavorite = (song: Song): boolean => playlist.isFavoriteSong(song);

  const isPending = (song: Song): boolean => pendingKeys.value.has(songKeyOf(song));

  const markPending = (key: string, pending: boolean) => {
    const next = new Set(pendingKeys.value);
    if (pending) next.add(key);
    else next.delete(key);
    pendingKeys.value = next;
  };

  /**
   * 确保「我喜欢」歌曲已经加载。
   *
   * 账号 / 歌单代际变化时换签名重拉。多个 SongRow 同时调用只会共享同一个 Promise。
   */
  const ensureLoaded = async (): Promise<void> => {
    const userId = currentUserId.value;
    if (!userId) return;
    const signature = `${userId}:${playlist.userCollectionsGeneration}`;
    if (loadedSignature === signature && playlist.favoritesLoaded) return;
    if (!loading || loading.signature !== signature) {
      const promise = (async () => {
        await playlist.ensureLikedPlaylistReady();
        // ensureLikedPlaylistReady 在用户歌单为空时会走 fetchUserPlaylists，
        // 那里已经顺带拉过收藏歌曲；不要重复请求同一份数据。
        if (!playlist.favoritesLoaded) await playlist.fetchLikedPlaylistSongs();
        loadedSignature = signature;
      })()
        .catch((error) => {
          logger.warn('SongFavorite', 'Load favorite songs failed', error);
        })
        .finally(() => {
          if (loading?.promise === promise) loading = null;
        });
      loading = { signature, promise };
    }
    await loading.promise;
  };

  const removeFavorite = async (song: Song): Promise<boolean> => {
    if (!currentUserId.value) {
      toast.loginRequired('取消喜欢');
      return false;
    }
    const key = songKeyOf(song);
    if (!key || pendingKeys.value.has(key)) return false;
    markPending(key, true);

    try {
      await ensureLoaded();
      // 加载期间可能已经在别处取消过了
      if (!playlist.isFavoriteSong(song)) return true;
      // 内核会先乐观地把歌曲从 favorites 里移除，失败再回滚
      const ok = await playlist.removeFavoriteSong(song);
      if (!ok) throw new Error('取消喜欢失败');
      toast.success('已取消喜欢');
      return true;
    } catch (error) {
      logger.warn('SongFavorite', 'Remove favorite song failed', error);
      toast.danger(error instanceof Error ? error.message : '操作失败，请稍后重试');
      return false;
    } finally {
      markPending(key, false);
    }
  };

  return {
    currentUserId,
    isFavorite,
    isPending,
    ensureLoaded,
    removeFavorite,
  };
}
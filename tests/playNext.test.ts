import { describe, expect, it } from 'vitest';
import type { Song } from '../src/renderer/models/song';
import { addSongToPlayLast, addSongToPlayNext } from '../src/renderer/utils/playback';

const song = (id: string): Song =>
  ({ id, title: id, name: id, artist: '', hash: `hash-${id}` }) as unknown as Song;

/**
 * 最小假 store：只实现 `addSongToPlayQueueNext` 用到的成员。
 * 队列 = 当前播放列表，queued = 「下一首播放组」的顺序。
 */
const createStore = (songs: Song[], currentId: string) => {
  let queue = songs.slice();
  const queued: string[] = [];

  const playlist = {
    setPlaybackQueueWithOptions: (next: Song[]) => {
      queue = next.slice();
    },
    getPlaybackQueueSongs: () => queue.slice(),
    getQueueById: () => ({ queuedNextTrackIds: queued }),
    getPreferredManualQueueOptions: (options: Record<string, unknown> = {}) => ({
      ...options,
      queueId: 'test-queue',
    }),
    enqueuePlayNext: (id: string) => {
      const index = queued.indexOf(id);
      if (index >= 0) queued.splice(index, 1);
      queued.unshift(id);
    },
    enqueuePlayNextSequential: (id: string) => {
      const index = queued.indexOf(id);
      if (index >= 0) queued.splice(index, 1);
      queued.push(id);
    },
    syncQueuedNextTrackIds: () => undefined,
  };
  const player = { currentTrackId: currentId };

  return {
    playlist,
    player,
    queueIds: () => queue.map((item) => String(item.id)),
    queuedIds: () => queued.slice(),
  };
};

describe('下一首播放的两种排法', () => {
  it('直接下一首：后选的排在更前（降序）', () => {
    const store = createStore([song('a'), song('b'), song('c')], 'a');

    addSongToPlayNext(store.playlist as never, store.player as never, song('x'));
    addSongToPlayNext(store.playlist as never, store.player as never, song('y'));

    expect(store.queueIds()).toEqual(['a', 'y', 'x', 'b', 'c']);
    expect(store.queuedIds()).toEqual(['y', 'x']);
  });

  it('加入下一首播放队列：先选的排在更前（升序）', () => {
    const store = createStore([song('a'), song('b'), song('c')], 'a');

    addSongToPlayLast(store.playlist as never, store.player as never, song('x'));
    addSongToPlayLast(store.playlist as never, store.player as never, song('y'));

    expect(store.queueIds()).toEqual(['a', 'x', 'y', 'b', 'c']);
    expect(store.queuedIds()).toEqual(['x', 'y']);
  });

  it('已在队列里的歌会被挪位而不是重复插入', () => {
    const store = createStore([song('a'), song('b'), song('c')], 'a');

    addSongToPlayNext(store.playlist as never, store.player as never, song('c'));

    expect(store.queueIds()).toEqual(['a', 'c', 'b']);
  });
});

import { describe, expect, it } from 'vitest';
import type { PlaylistMeta } from '../src/renderer/models/playlist';
import {
  isCollectedPlaylistCopy,
  playlistFavoriteKey,
} from '../src/mobile/utils/playlistFavorite';

const playlist = (patch: Partial<PlaylistMeta>): PlaylistMeta => ({
  id: 0,
  name: '',
  pic: '',
  intro: '',
  nickname: '',
  userPic: '',
  tags: '',
  playCount: 0,
  count: 0,
  isPrivate: false,
  source: 1,
  ...patch,
});

describe('歌单收藏身份匹配', () => {
  it('通过 global_collection_id 识别收藏副本', () => {
    const target = playlist({
      id: 100,
      globalCollectionId: 'collection_3_1_2_0',
      listCreateGid: 'collection_3_1_2_0',
      listCreateUserid: 42,
    });
    const favorite = playlist({
      id: 900,
      listid: 900,
      listCreateGid: 'collection_3_1_2_0',
      listCreateUserid: 42,
    });
    expect(isCollectedPlaylistCopy(favorite, target, 7)).toBe(true);
  });

  it('通过原歌单 listid 识别收藏副本', () => {
    const target = playlist({ id: 88, listid: 88, listCreateUserid: 42 });
    const favorite = playlist({
      id: 901,
      listid: 901,
      listCreateListid: 88,
      listCreateUserid: 42,
    });
    expect(isCollectedPlaylistCopy(favorite, target, 7)).toBe(true);
  });

  it('「我的歌单」里收藏项自身也能匹配', () => {
    const item = playlist({
      id: 901,
      listid: 901,
      listCreateListid: 88,
      listCreateUserid: 42,
    });
    expect(isCollectedPlaylistCopy(item, item, 7)).toBe(true);
  });

  it('自己创建的歌单不算「喜欢」', () => {
    const target = playlist({ id: 88, listid: 88, listCreateUserid: 7 });
    const own = playlist({ id: 901, listid: 901, listCreateListid: 88, listCreateUserid: 7 });
    expect(isCollectedPlaylistCopy(own, target, 7)).toBe(false);
  });

  it('专辑收藏不参与歌单红心匹配', () => {
    const target = playlist({ id: 88, listCreateUserid: 42 });
    const album = playlist({
      id: 901,
      listid: 901,
      listCreateListid: 88,
      listCreateUserid: 42,
      source: 2,
    });
    expect(isCollectedPlaylistCopy(album, target, 7)).toBe(false);
  });

  it('身份完全不同的歌单不会误判', () => {
    const target = playlist({
      id: 88,
      listCreateGid: 'collection_3_111_222_0',
      listCreateUserid: 42,
    });
    const other = playlist({
      id: 901,
      listid: 901,
      listCreateGid: 'collection_3_333_444_0',
      listCreateListid: 99,
      listCreateUserid: 43,
    });
    expect(isCollectedPlaylistCopy(other, target, 7)).toBe(false);
  });
});

describe('歌单收藏身份键', () => {
  it('优先使用 gid，其次回退到数字 id', () => {
    expect(
      playlistFavoriteKey(
        playlist({ id: 1, listid: 2, globalCollectionId: 'collection_3_1_2_0' }),
      ),
    ).toBe('collection_3_1_2_0');
    expect(playlistFavoriteKey(playlist({ id: 1, listid: 2 }))).toBe('2');
  });
});
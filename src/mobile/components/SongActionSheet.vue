<script setup lang="ts">
/**
 * 歌曲长按菜单。
 *
 * ## 为什么是两个「下一首播放」
 *
 * 用户连续给多首歌排队时，两种期望同时存在：
 * · 「下一首播放」→ 最近点的那首先播（插到当前曲目紧后面，后点的往前挤）
 * · 「加入下一首播放队列」→ 按点的顺序播（追加到已排队的下一首播放组末尾）
 *
 * 顺序差异全部由内核 `addSongToPlayNext` / `addSongToPlayLast` 维护
 * （含 `queuedNextTrackIds` 的排队组标记），本组件只负责选动作和给反馈。
 *
 * ## 页面特有动作走 `extraActions`
 *
 * 「取消收藏」「从历史移除」这类只有某个列表才知道怎么做，通过 `extraActions`
 * 追加到底部，点击后以 `action(song, key)` 抛给页面。组件不猜业务含义。
 */
import { computed } from 'vue';
import ActionSheet from '@mobile/components/ActionSheet.vue';
import { playNextSong } from '@mobile/adapters/player';
import type { Song } from '@/models/song';

export interface SongActionItem {
  key: string;
  label: string;
  /** 副标题（解释动作后果） */
  description?: string;
  /** 危险动作（删除/移除） */
  danger?: boolean;
  disabled?: boolean;
}

const props = defineProps<{
  modelValue: boolean;
  song: Song | null;
  /** 页面特有动作，排在「下一首播放」两项之后 */
  extraActions?: readonly SongActionItem[];
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  /** 页面特有动作被点击（内置的两项在这里不会抛出） */
  action: [song: Song, key: string];
}>();

const items = computed<SongActionItem[]>(() => [
  { key: 'play-next', label: '下一首播放', description: '插到当前歌曲之后，后选的先播' },
  {
    key: 'queue-next',
    label: '加入下一首播放队列',
    description: '排在已排队的歌曲之后，按选择顺序播放',
  },
  ...(props.extraActions ?? []),
]);

const onSelect = (key: string) => {
  const song = props.song;
  if (!song) return;
  if (key === 'play-next' || key === 'queue-next') {
    playNextSong(song, key === 'play-next' ? 'front' : 'back');
    return;
  }
  emit('action', song, key);
};
</script>

<template>
  <ActionSheet
    :model-value="props.modelValue"
    :subject="props.song?.title || props.song?.name"
    :items="items"
    @update:model-value="emit('update:modelValue', $event)"
    @select="onSelect"
  />
</template>

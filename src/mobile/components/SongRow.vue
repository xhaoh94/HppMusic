<script setup lang="ts">
/**
 * 歌曲行。
 *
 * 触屏版与桌面行的区别不是"样式差一点"，是交互模型不同：
 * · 没有 hover —— 序号/播放图标常驻显示，不做「悬停才出现」
 * · 没有右键 —— 次级操作靠长按：默认弹出内置歌曲菜单（下一首播放等）
 * · 最小高度 56px 起步，整行可点，不做只有文字可点的小热区
 */
import { computed, ref } from 'vue';
import { Icon } from '@iconify/vue';
import { iconFavoriteFilled, iconMusic, iconPause, iconPlay } from '@mobile/icons';
import { songKeyOf } from '@mobile/utils/songKey';
import { useSongFavorite } from '@mobile/composables/useSongFavorite';
import SongActionSheet, { type SongActionItem } from '@mobile/components/SongActionSheet.vue';
import { usePlayerStore } from '@/stores/player';
import { getSongDerivedState } from '@/utils/song';
import type { Song } from '@/models/song';

const props = withDefaults(
  defineProps<{
    song: Song;
    index?: number;
    /** 是否显示序号（榜单/歌单列表用） */
    showIndex?: boolean;
    /**
     * 当前播放中的曲目。
     *
     * 不传时由 SongRow 自己按 `songKeyOf` 比对当前曲目 —— 这样所有歌曲列表
     * （歌单、专辑、歌手、搜索、榜单、随便听、我喜欢……）共用一套判断，
     * 不会再出现「这个列表高亮了、那个列表没高亮」。
     */
    active?: boolean;
    /**
     * 长按是否弹出内置歌曲菜单（默认开）。
     *
     * 开：所有列表自动获得「下一首播放 / 加入下一首播放队列」，页面不用各写一套。
     * 关：长按事件原样抛给页面（`longpress`），用于自己接管菜单的场景。
     *
     * 特别注意：SongRow 位于另一个 Sheet（如播放页队列）里时传 false ——
     * ActionSheet 都是 body 级 Teleport，两层遮罩会叠在一起。
     */
    menu?: boolean;
    /** 页面额外动作（取消收藏、从历史移除…），排在「下一首播放」两项之后 */
    extraActions?: readonly SongActionItem[];
  }>(),
  { index: -1, showIndex: false, active: undefined, menu: true, extraActions: () => [] },
);

/**
 * 定位键：写在 DOM 的 `data-song-key` 上，供「定位到当前播放」查找本行。
 * 取值规则见 @mobile/utils/songKey。
 */
const songKey = computed(() => songKeyOf(props.song));

/**
 * 播放器状态统一在这里读：列表页不再各自传 `playing` / 监听 `toggle-play`。
 * 这样「封面上那个播放/暂停按钮」只需在 SongRow 改一次，所有列表同时生效。
 */
const player = usePlayerStore();
const currentSongKey = computed(() => songKeyOf(player.currentTrackSnapshot as Song | null));
const isActive = computed(() => Boolean(props.active) || songKey.value === currentSongKey.value);
const isPlaying = computed(() => player.isPlaying);
const togglePlayback = () => player.togglePlay();

/**
 * 歌曲红心：所有 SongRow 列表共用同一份「我喜欢」状态。
 * 只有已喜欢的歌才显示红心，点击直接取消喜欢（不触发整行的播放）。
 */
const songFavorite = useSongFavorite();
const isFavorite = computed(() => songFavorite.isFavorite(props.song));
const favoritePending = computed(() => songFavorite.isPending(props.song));
const removeFavorite = () => void songFavorite.removeFavorite(props.song);
// 列表一出现就把「我喜欢」加载好；多行会共享同一个请求
void songFavorite.ensureLoaded();

const emit = defineEmits<{
  select: [song: Song];
  longpress: [song: Song];
  /** 内置菜单里的页面额外动作（下一首播放两项不会走这里） */
  action: [song: Song, key: string];
}>();

/** 内置菜单：每行各自持有，`v-if` 保证只有打开的那一行渲染 Sheet */
const menuOpen = ref(false);
const menuSong = ref<Song | null>(null);

const cover = computed(() => props.song.coverUrl || props.song.cover || '');
const artist = computed(() => props.song.artist || props.song.albumName || '未知歌手');

/**
 * 音质 / 特权标签。
 *
 * 不在这里自己判 `payType`、`privilege`、`relateGoods`：内核的 `getSongDerivedState`
 * 已经把这套规则收好了 —— `qualityTag` 按 relateGoods 里有没有 flac/320/high 得出
 * SQ / HQ / Hi-Res，`privilegeTags` 按 privilege + payType 得出 付费 / VIP / 版权 / 音源。
 * 这里只负责渲染，规则漂移（上游改字段含义）只需要改内核那一份。
 */
const derived = computed(() => getSongDerivedState(props.song));
const qualityTag = computed(() => derived.value.qualityTag);
const privilegeTags = computed(() => derived.value.privilegeTags);
const durationText = computed(() => {
  /**
   * ⚠️ `song.duration` 的单位是**秒**（上游 `formatDuration(seconds)` 为此）。
   * 按毫秒算的话每首歌都会显示 0:00，而且不会报错。
   */
  const total = Number(props.song.duration || 0);
  if (!Number.isFinite(total) || total <= 0) return '';
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
});

/**
 * 长按识别。
 *
 * 用 500ms 阈值 + 指针移动超过 10px 取消：手指滑动列表时必然会有轻微位移，
 * 不判位移会导致「每次滚动都弹出菜单」。同时必须屏蔽长按后紧跟的那次 click，
 * 否则菜单会刚弹出就被点击事件关掉。
 */
let pressTimer: number | null = null;
let pressed = false;

const clearPress = () => {
  if (pressTimer !== null) window.clearTimeout(pressTimer);
  pressTimer = null;
};

const onPointerDown = () => {
  pressed = false;
  clearPress();
  pressTimer = window.setTimeout(() => {
    pressed = true;
    if (props.menu) {
      menuSong.value = props.song;
      menuOpen.value = true;
      return;
    }
    emit('longpress', props.song);
  }, 500);
};

const onPointerMove = () => clearPress();

const onClick = () => {
  if (pressed) {
    // 长按已经消费了这次交互
    pressed = false;
    return;
  }
  emit('select', props.song);
};
</script>

<template>
  <div
    class="song-row"
    :class="{ 'is-active': isActive }"
    :data-song-key="songKey"
    role="button"
    tabindex="0"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="clearPress"
    @pointercancel="clearPress"
    @pointerleave="clearPress"
    @click="onClick"
    @keyup.enter="emit('select', song)"
  >
    <span v-if="showIndex && index >= 0" class="song-leading">
      <button
        v-if="isFavorite"
        type="button"
        class="song-index-heart"
        :disabled="favoritePending"
        aria-label="取消喜欢"
        aria-pressed="true"
        @click.stop="removeFavorite"
        @pointerdown.stop
        @pointerup.stop
      >
        <Icon :icon="iconFavoriteFilled" width="16" height="16" />
      </button>
      <span v-else class="song-index">{{ index + 1 }}</span>
    </span>

    <div class="song-cover" :class="{ 'has-toggle': isActive }">
      <img v-if="cover" :src="cover" alt="" loading="lazy" />
      <Icon v-else :icon="iconMusic" width="18" height="18" class="cover-fallback" />
      <!--
        当前曲目的封面播放/暂停按钮：播放中显示暂停，暂停显示播放。
        点在按钮上只切播放状态，不会再走整行的 select（否则等于又点了一遍这首歌）。
        所有 SongRow 列表共用这一套，页面不需要再传 showPlayToggle / playing。
      -->
      <button
        v-if="isActive"
        type="button"
        class="cover-toggle"
        :aria-label="isPlaying ? '暂停' : '继续播放'"
        @click.stop="togglePlayback"
        @pointerdown.stop
        @pointerup.stop
      >
        <Icon :icon="isPlaying ? iconPause : iconPlay" width="16" height="16" />
      </button>
    </div>

    <div class="song-meta" :class="{ 'has-leading-heart': !showIndex }">
      <!--
        没有编号的列表（搜索、历史、已购、识别结果等）没有可替换的序号，
        把红心放在歌名左侧的固定留白里：标题和歌手仍然对齐，封面也不会位移。
      -->
      <button
        v-if="!showIndex && isFavorite"
        type="button"
        class="song-meta-heart"
        :disabled="favoritePending"
        aria-label="取消喜欢"
        aria-pressed="true"
        @click.stop="removeFavorite"
        @pointerdown.stop
        @pointerup.stop
      >
        <Icon :icon="iconFavoriteFilled" width="14" height="14" />
      </button>
      <div class="song-title-row">
        <!-- 正在播放：三条跳动的音量柱，比单纯变色好认（列表里一眼能找到） -->
        <span v-if="isActive" class="playing-bars" aria-label="正在播放"><i /><i /><i /></span>
        <p class="song-title ellipsis">{{ song.title || song.name || '未知歌曲' }}</p>
        <span
          v-for="tag in privilegeTags"
          :key="tag.label"
          class="song-tag"
          :style="{ '--tag-color': tag.color }"
          >{{ tag.label }}</span
        >
        <span v-if="qualityTag" class="song-tag is-quality">{{ qualityTag }}</span>
      </div>
      <p class="song-artist ellipsis">{{ artist }}</p>
    </div>

    <span v-if="durationText" class="song-duration">{{ durationText }}</span>
  </div>

  <!--
    内置长按菜单：所有列表共享「下一首播放 / 加入下一首播放队列」。
    v-if="menu" 让不想提供菜单的页面（如 FM 流、队列 Sheet 内）完全不渲染。
  -->
  <SongActionSheet
    v-if="menu"
    v-model="menuOpen"
    :song="menuSong"
    :extra-actions="extraActions"
    @action="(song, key) => emit('action', song, key)"
  />
</template>

<style scoped>
.song-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  min-height: 56px;
  padding: var(--sp-2) var(--sp-4);
  /* 长按选中文字会让整页看起来像网页，必须禁掉 */
  user-select: none;
  -webkit-user-select: none;
}

.song-row:active {
  background: var(--fill-subtle);
}

.song-leading {
  flex: 0 0 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: var(--font-sm);
  font-variant-numeric: tabular-nums;
}

/* 已喜欢的歌曲：序号位替换成红心。触摸热区通过 ::after 扩到 34×44 */
.song-index-heart {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 32px;
  border-radius: 50%;
  color: var(--like);
  transition: transform var(--duration-fast) var(--ease-standard);
}

.song-index-heart::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 50%;
}

.song-index-heart:active {
  transform: scale(0.84);
}

.song-index-heart:disabled {
  opacity: 0.5;
}

.song-index-heart:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.song-cover {
  position: relative;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--fill-muted);
}

.song-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-fallback {
  color: var(--text-tertiary);
}

/* 封面上覆盖的播放/暂停按钮：半透明黑底 + 白色图标，任何封面上都看得清 */
.cover-toggle {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #fff;
  background: rgb(0 0 0 / 42%);
}

.cover-toggle:active {
  background: rgb(0 0 0 / 55%);
}

.song-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* 没有序号列的列表：给歌名/歌手留一条 20px 的红心槽，避免收藏状态改变布局 */
.song-meta.has-leading-heart {
  position: relative;
  padding-left: 20px;
}

.song-meta-heart {
  position: absolute;
  left: 0;
  top: 1px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--like);
  transition: transform var(--duration-fast) var(--ease-standard);
}

.song-meta-heart::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 50%;
}

.song-meta-heart:active {
  transform: scale(0.84);
}

.song-meta-heart:disabled {
  opacity: 0.5;
}

.song-meta-heart:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.song-title-row {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  /* 不写 min-width: 0 的话标题的 ellipsis 不生效，长标题会把标签顶出屏幕 */
  min-width: 0;
}

.song-title {
  /*
   * 不 grow：标签要**紧跟歌名文字**，而不是被推到行尾。
   * `flex: 1` 时短歌名右边会空一大片、标签跑到行尾，长歌名才勉强贴上。
   * shrink 保留 + min-width:0：名字过长时让它收让出空间（ellipsis 生效），标签不换行。
   */
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--font-md);
  color: var(--text-primary);
}

/* 正在播放的音量柱：纯 CSS 三条，不同高度 + 错开延迟，看起来在跳 */
.playing-bars {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 12px;
}

.playing-bars i {
  width: 2px;
  border-radius: 1px;
  background: var(--accent);
  transform-origin: bottom;
  animation: playing-bars 0.9s ease-in-out infinite;
}

.playing-bars i:nth-child(1) {
  height: 5px;
  animation-delay: -0.4s;
}

.playing-bars i:nth-child(2) {
  height: 9px;
  animation-delay: -0.2s;
}

.playing-bars i:nth-child(3) {
  height: 6px;
  animation-delay: -0.6s;
}

@keyframes playing-bars {
  0%,
  100% {
    transform: scaleY(0.35);
  }
  50% {
    transform: scaleY(1);
  }
}

/*
 * 标签只用「描边 + 同色文字」，不填色：
 * 一屏里可能有十几个标签，实心色块会把歌名压下去。
 * 颜色用 CSS 变量从标签数据里带进来（--tag-color: XX）。
 */
.song-tag {
  flex: 0 0 auto;
  padding: 0 3px;
  border: 1px solid currentColor;
  border-radius: 3px;
  font-size: 9px;
  line-height: 12px;
  font-weight: var(--weight-semibold);
  color: var(--tag-color, var(--text-tertiary));
  letter-spacing: 0.02em;
}

/* 音质标签固定青色，与特权标签（各自带色）区分开 */
.song-tag.is-quality {
  --tag-color: #06b6d4;
}

/* 正在播放：整行淡绿底 + 歌名变色 + 音量柱，三管齐下（用户要求"一眼看出"） */
.song-row.is-active {
  background: var(--accent-soft);
}

.song-row.is-active .song-title {
  color: var(--accent);
}

.song-row.is-active:active {
  background: var(--accent-soft);
}

.song-artist {
  margin: 0;
  font-size: var(--font-sm);
  color: var(--text-secondary);
}

.song-duration {
  flex: 0 0 auto;
  font-size: var(--font-xs);
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
</style>

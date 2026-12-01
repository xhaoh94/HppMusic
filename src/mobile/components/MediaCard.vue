<script setup lang="ts">
/**
 * 通用封面卡片：歌单 / 专辑 / 歌手 / 榜单 / 推荐位都复用它。
 *
 * 触屏与桌面的差别都在这里收口：
 * · 没有 hover 放大 —— 用 `:active` 的瞬时缩放给反馈
 * · 整卡可点；唯一的小热区是右上角红心（歌单已喜欢时才出现）
 * · 标题两行截断、副标题一行截断：窄屏下标题长度差异极大，
 *   不截断会让栅格高度参差不齐（看起来像布局坏了）
 */
import { computed, ref, watch } from 'vue';
import { Icon } from '@iconify/vue';
import { iconFavorite, iconFavoriteFilled, iconMusic } from '@mobile/icons';

const props = withDefaults(
  defineProps<{
    cover?: string;
    title: string;
    subtitle?: string;
    /** 歌手头像那种圆形封面 */
    round?: boolean;
    /** 封面右下角的角标（如歌单曲目数、专辑年份） */
    badge?: string;
    /** 是否显示封面右上角的红心按钮（歌单类卡片才需要） */
    likeable?: boolean;
    /** 已喜欢：实心红心；未喜欢：描边红心 */
    liked?: boolean;
    /** 收藏请求进行中：按钮暂时禁用，避免连点 */
    likePending?: boolean;
  }>(),
  {
    cover: '',
    subtitle: '',
    round: false,
    badge: '',
    likeable: false,
    liked: false,
    likePending: false,
  },
);

const emit = defineEmits<{ select: []; toggleLike: [] }>();

const failed = ref(false);
const showCover = computed(() => Boolean(props.cover) && !failed.value);

// 卡片被复用时（同一个 v-for 里换了数据）要重置失败标记，
// 否则新条目会沿用上一个条目的"封面加载失败"状态而一直显示占位图
watch(
  () => props.cover,
  () => {
    failed.value = false;
  },
);
</script>

<template>
  <div class="media-card">
    <!--
      主点击区是独立按钮，红心是它的**兄弟**而不是子元素。
      button 里不能再嵌 button（HTML 非法，浏览器会拆结构），
      拆开之后红心的点击也天然不会冒泡到「打开详情」。
    -->
    <button type="button" class="card-main" @click="emit('select')">
      <span class="card-cover" :class="{ 'is-round': round }">
        <img
          v-if="showCover"
          :src="cover"
          alt=""
          loading="lazy"
          @error="failed = true"
        />
        <Icon v-else :icon="iconMusic" width="22" height="22" class="cover-fallback" />
        <span v-if="badge" class="card-badge">{{ badge }}</span>
      </span>
      <span class="card-title clamp-2">{{ title }}</span>
      <span v-if="subtitle" class="card-subtitle ellipsis">{{ subtitle }}</span>
    </button>

    <button
      v-if="likeable"
      type="button"
      class="card-like"
      :class="{ 'is-liked': liked }"
      :disabled="likePending"
      :aria-label="liked ? '取消喜欢' : '喜欢这个歌单'"
      :aria-pressed="liked"
      @click.stop="emit('toggleLike')"
    >
      <Icon
        :icon="liked ? iconFavoriteFilled : iconFavorite"
        width="17"
        height="17"
      />
    </button>
  </div>
</template>

<style scoped>
.media-card {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  /*
   * ⚠️ 必须显式归零，不能靠默认的 `auto`。
   *
   * grid 的 `1fr` 展开是 `minmax(auto, 1fr)`，而 `auto` 作为**最小值**等于内容的最小宽度；
   * 图片的 `min-width: auto` 又等于它自己的**固有宽度**。于是当某张封面图比列宽还宽时，
   * 列会被图片撑开 —— 实测排行榜页面（封面是 544px 的大图）grid 列变成
   * `544px 88px`，总宽 632px 超出容器 408px，整页看起来是一列全宽卡片。
   *
   * 宽度该由容器决定（`width: 100%` + `aspect-ratio`），不应该被图片的原始尺寸绑架。
   */
  min-width: 0;
}

.card-main {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  width: 100%;
  min-width: 0;
  padding: 0;
  background: transparent;
  text-align: left;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.card-main:active {
  transform: scale(0.97);
}

.card-main:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

/*
 * 红心按钮：封面右上角的小圆钮。
 * · 深色半透明底 + 白色描边心，任何封面上都能看清；
 * · 已喜欢换成实心红心（--like），与播放页的红心语义一致；
 * · 32px 触摸目标，比封面上的角标大一圈，竖屏下不容易误点。
 */
.card-like {
  position: absolute;
  top: var(--sp-1);
  right: var(--sp-1);
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: #fff;
  background: rgba(17, 17, 21, 0.46);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
  transition:
    transform var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    background var(--duration-fast) var(--ease-standard);
}

.card-like.is-liked {
  color: var(--like);
  background: rgba(17, 17, 21, 0.58);
}

.card-like:active {
  transform: scale(0.88);
}

.card-like:disabled {
  opacity: 0.55;
}

.card-like:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.card-cover {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--fill-muted);
  color: var(--text-tertiary);
}

.card-cover.is-round {
  border-radius: 50%;
}

.card-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.card-badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.6);
  font-size: 10px;
  line-height: 16px;
  color: #fff;
  font-variant-numeric: tabular-nums;
}

.card-title {
  font-size: var(--font-md);
  line-height: 1.35;
  color: var(--text-primary);
}

.card-subtitle {
  font-size: var(--font-xs);
  color: var(--text-secondary);
}

/*
 * ⚠️ flex column 的**交叉轴**（宽度）也会被 `min-width: auto` 撑开。
 *
 * 光靠 `.ellipsis` 的 `overflow: hidden` 不够 —— 按规范它应当让自动最小尺寸算成 0，
 * 但实测没有：排行榜里某张卡的副标题是 53 字的描述，宽 544px，而卡片只有 198px，
 * 文字直接伸出屏幕。这里把上限显式钉住（标题同样需要，它靠 `-webkit-line-clamp`
 * 做两行截断，同样不能先被撑开）。
 */
.card-title,
.card-subtitle {
  min-width: 0;
  max-width: 100%;
}
</style>

<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  VPageHeader,
  VSpace,
  VButton,
  VEmpty,
  VLoading,
  IconRefreshLine,
  VPagination,
  VCard,
  Toast,
  Dialog,
  VStatusDot,
} from '@halo-dev/components'
import { useQuery } from '@tanstack/vue-query'
import { apiExcalidrawCoreApiClient, excalidrawCoreApiClient } from '../api'
import type { Drawing } from '../api/generated'
import SimpleIconsExcalidraw from '~icons/simple-icons/excalidraw'

const keyword = ref('')
const page = ref(1)
const size = ref(20)
const total = ref(0)
const selectedNames = ref<string[]>([])
const checkAll = ref(false)

const {
  data: drawings,
  isLoading: loading,
  isFetching,
  refetch,
} = useQuery({
  queryKey: ['drawings', page, size, keyword],
  queryFn: async () => {
    const { data } = await apiExcalidrawCoreApiClient.listDrawings({
      page: page.value,
      size: size.value,
      keyword: keyword.value || undefined,
    })
    total.value = data.total || 0
    return data.items || []
  },
  refetchInterval: (query) => {
    const hasDeletingItem = query.state.data?.some((d) => d.metadata?.deletionTimestamp)
    return hasDeletingItem ? 1000 : false
  },
})

const handleDelete = (drawing: Drawing) => {
  Dialog.warning({
    title: '确定要删除该绘图吗？',
    description: '删除之后将无法恢复。',
    confirmType: 'danger',
    confirmText: '确定',
    cancelText: '取消',
    onConfirm: async () => {
      try {
        await excalidrawCoreApiClient.deleteDrawing({
          name: drawing.metadata?.name as string,
        })
        Toast.success('删除成功')
        refetch()
      } catch (error) {
        console.error('删除失败:', error)
        Toast.error('删除失败')
      }
    },
  })
}

const handleDeleteInBatch = () => {
  Dialog.warning({
    title: '删除所选绘图',
    description: `将删除 ${selectedNames.value.length} 个绘图，该操作不可恢复。`,
    confirmType: 'danger',
    confirmText: '确定',
    cancelText: '取消',
    onConfirm: async () => {
      try {
        const promises = selectedNames.value.map((name) => {
          return excalidrawCoreApiClient.deleteDrawing({ name })
        })
        await Promise.all(promises)
        selectedNames.value = []
        Toast.success('删除成功')
        refetch()
      } catch (error) {
        console.error('批量删除失败:', error)
        Toast.error('删除失败')
      }
    },
  })
}

const handleCheckAllChange = (e: Event) => {
  const { checked } = e.target as HTMLInputElement
  if (checked) {
    selectedNames.value = (drawings.value || [])
      .filter((d: Drawing) => !d.metadata?.deletionTimestamp)
      .map((d: Drawing) => d.metadata?.name as string)
  } else {
    selectedNames.value = []
  }
}

const isSelected = (drawing: Drawing) => {
  return selectedNames.value.includes(drawing.metadata?.name as string)
}

const toggleSelect = (drawing: Drawing) => {
  if (drawing.metadata?.deletionTimestamp) return
  const name = drawing.metadata?.name as string
  const index = selectedNames.value.indexOf(name)
  if (index > -1) {
    selectedNames.value.splice(index, 1)
  } else {
    selectedNames.value.push(name)
  }
}

const isDeleting = (drawing: Drawing) => {
  return !!drawing.metadata?.deletionTimestamp
}

const formatDatetime = (datetime?: string | null) => {
  if (!datetime) return '-'
  return new Date(datetime).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

watch(
  selectedNames,
  (newValue) => {
    const selectableCount = (drawings.value || []).filter(
      (d: Drawing) => !d.metadata?.deletionTimestamp,
    ).length
    checkAll.value = newValue.length > 0 && newValue.length === selectableCount
  },
  { deep: true },
)
</script>

<template>
  <VPageHeader title="绘图管理">
    <template #icon>
      <SimpleIconsExcalidraw class="excalidraw-header-icon" />
    </template>
  </VPageHeader>

  <div class="drawing-page-container">
    <VCard flush>
      <template #header>
        <div class="drawing-toolbar">
          <div class="drawing-toolbar-inner">
            <div class="drawing-checkall">
              <input
                v-model="checkAll"
                type="checkbox"
                class="drawing-checkbox"
                @change="handleCheckAllChange"
              />
            </div>
            <div class="drawing-toolbar-main">
              <SearchInput v-if="!selectedNames.length" v-model="keyword" />
              <VSpace v-else>
                <HasPermission :permissions="['plugin:excalidraw:manage']">
                  <VButton color="danger" @click="handleDeleteInBatch">
                    删除所选 ({{ selectedNames.length }})
                  </VButton>
                </HasPermission>
                <VButton @click="selectedNames = []"> 取消选择 </VButton>
              </VSpace>
            </div>
            <VSpace spacing="lg" wrap>
              <button
                type="button"
                class="drawing-refresh-btn"
                v-tooltip="'刷新'"
                @click="refetch()"
              >
                <IconRefreshLine
                  :class="{ 'is-spinning': isFetching }"
                  class="drawing-refresh-icon"
                />
              </button>
            </VSpace>
          </div>
        </div>
      </template>

      <VLoading v-if="loading" />

      <Transition v-else-if="!drawings?.length" appear name="fade">
        <VEmpty title="暂无绘图" message="在文章中使用 Excalidraw 创建绘图后会显示在这里">
          <template #actions>
            <VSpace>
              <VButton @click="refetch()">刷新</VButton>
            </VSpace>
          </template>
        </VEmpty>
      </Transition>

      <Transition v-else appear name="fade">
        <div class="drawing-grid-wrapper">
          <div class="drawing-grid">
            <div
              v-for="drawing in drawings"
              :key="drawing.metadata?.name"
              class="drawing-card"
              :class="{ selected: isSelected(drawing), deleting: isDeleting(drawing) }"
              @click="toggleSelect(drawing)"
            >
              <div class="drawing-preview-box">
                <img
                  v-if="drawing.spec?.previewUrl"
                  :src="drawing.spec.previewUrl"
                  loading="lazy"
                  class="drawing-preview-img"
                  alt="预览"
                />
                <div v-else class="drawing-preview-placeholder">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    class="placeholder-icon"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="1"
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                </div>
              </div>
              <div class="drawing-card-body">
                <div
                  class="drawing-title"
                  :title="drawing.spec?.displayName || drawing.metadata?.name"
                >
                  {{ drawing.spec?.displayName || drawing.metadata?.name }}
                </div>
                <div class="drawing-meta">
                  <span class="drawing-time">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      class="time-icon"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    {{ formatDatetime(drawing.metadata?.creationTimestamp) }}
                  </span>
                  <VStatusDot v-if="isDeleting(drawing)" color="warning" text="删除中" animate />
                </div>
              </div>
              <div class="drawing-hover-overlay"></div>
              <div class="drawing-select-box" :class="{ visible: isSelected(drawing) }">
                <input
                  type="checkbox"
                  :checked="isSelected(drawing)"
                  :disabled="isDeleting(drawing)"
                  class="drawing-checkbox"
                  @click.stop
                  @change="toggleSelect(drawing)"
                />
              </div>
              <HasPermission :permissions="['plugin:excalidraw:manage']">
                <div v-if="!isDeleting(drawing)" class="drawing-delete-box">
                  <button
                    type="button"
                    class="drawing-delete-btn"
                    title="删除"
                    @click.stop="handleDelete(drawing)"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      class="delete-icon"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              </HasPermission>
            </div>
          </div>
        </div>
      </Transition>

      <template #footer>
        <VPagination
          v-model:page="page"
          v-model:size="size"
          page-label="页"
          size-label="条/页"
          :total-label="`共 ${total} 项数据`"
          :total="total"
          :size-options="[20, 30, 50, 100]"
        />
      </template>
    </VCard>
  </div>
</template>

<style scoped>
@layer halo-plugins.excalidraw {
  @keyframes excalidraw-spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .excalidraw-header-icon {
    font-size: 1.5rem;
    color: var(--ui-color-foreground);
  }

  .drawing-page-container {
    margin: 0;
  }

  @media (min-width: 768px) {
    .drawing-page-container {
      margin: var(--ui-page-padding-block, 1rem) var(--ui-page-padding-inline, 1rem);
    }
  }

  .drawing-toolbar {
    display: block;
    width: 100%;
    background: var(--ui-color-surface);
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--ui-color-border);
  }

  .drawing-toolbar-inner {
    position: relative;
    display: flex;
    flex-direction: column;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 1rem;
  }

  @media (min-width: 640px) {
    .drawing-toolbar-inner {
      flex-direction: row;
      align-items: center;
    }
  }

  .drawing-checkall {
    display: none;
    align-items: center;
  }

  @media (min-width: 640px) {
    .drawing-checkall {
      display: flex;
    }
  }

  .drawing-checkbox {
    width: 1rem;
    height: 1rem;
    border-radius: var(--ui-radius-sm);
    border: 1px solid var(--ui-color-input);
    accent-color: var(--ui-color-primary);
    cursor: pointer;
  }

  .drawing-toolbar-main {
    display: flex;
    width: 100%;
    flex: 1;
    align-items: center;
  }

  @media (min-width: 640px) {
    .drawing-toolbar-main {
      width: auto;
    }
  }

  .drawing-refresh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    border: none;
    background: transparent;
    border-radius: var(--ui-radius-sm);
    padding: 0.25rem;
    color: var(--ui-color-foreground-muted);
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .drawing-refresh-btn:hover {
    background: var(--ui-color-surface-hover);
    color: var(--ui-color-foreground);
  }

  .drawing-refresh-icon {
    width: 1rem;
    height: 1rem;
  }

  .drawing-refresh-icon.is-spinning {
    animation: excalidraw-spin 1s linear infinite;
    color: var(--ui-color-foreground);
  }

  .drawing-grid-wrapper {
    padding: 1.5rem;
  }

  .drawing-grid {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 1.25rem;
  }

  @media (min-width: 640px) {
    .drawing-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 768px) {
    .drawing-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (min-width: 1024px) {
    .drawing-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (min-width: 1280px) {
    .drawing-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  .drawing-card {
    position: relative;
    background: var(--ui-color-surface);
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-2xl);
    box-shadow: var(--ui-shadow-xs);
    overflow: hidden;
    cursor: pointer;
    transition:
      transform 0.25s ease,
      border-color 0.25s ease,
      box-shadow 0.25s ease;
  }

  .drawing-card:hover {
    transform: translateY(-4px) scale(1.01);
    border-color: var(--ui-color-primary);
    box-shadow: var(--ui-shadow-md);
  }

  .drawing-card.selected {
    border-color: var(--ui-color-primary);
    box-shadow: 0 0 0 var(--ui-focus-ring-width) var(--ui-color-primary-soft);
  }

  .drawing-card.deleting {
    opacity: var(--ui-opacity-disabled);
  }

  .drawing-preview-box {
    height: 11rem;
    background: var(--ui-color-surface-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 1rem;
  }

  .drawing-preview-img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  .drawing-preview-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: var(--ui-color-foreground-subtle);
  }

  .placeholder-icon {
    width: 3rem;
    height: 3rem;
  }

  .drawing-card-body {
    padding: 1rem;
    background: var(--ui-color-surface);
    border-top: 1px solid var(--ui-color-border);
  }

  .drawing-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--ui-color-foreground);
  }

  .drawing-meta {
    margin-top: 0.625rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .drawing-time {
    display: flex;
    align-items: center;
    font-size: 0.75rem;
    color: var(--ui-color-foreground-muted);
  }

  .time-icon {
    width: 0.875rem;
    height: 0.875rem;
    margin-right: 0.25rem;
  }

  .drawing-hover-overlay {
    position: absolute;
    inset: 0;
    background: transparent;
    pointer-events: none;
    transition: background-color 0.25s ease;
  }

  .drawing-card:hover .drawing-hover-overlay {
    background: var(--ui-color-surface-hover);
  }

  .drawing-select-box {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    opacity: 0;
    transition: opacity 0.2s ease;
  }

  .drawing-card:hover .drawing-select-box,
  .drawing-select-box.visible {
    opacity: 1;
  }

  .drawing-delete-box {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    opacity: 0;
    transform: translateY(4px);
    transition:
      opacity 0.2s ease,
      transform 0.2s ease;
  }

  .drawing-card:hover .drawing-delete-box {
    opacity: 1;
    transform: translateY(0);
  }

  .drawing-delete-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.5rem;
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface-elevated);
    color: var(--ui-color-foreground-muted);
    box-shadow: var(--ui-shadow-sm);
    cursor: pointer;
    transition:
      color 0.15s ease,
      background-color 0.15s ease,
      border-color 0.15s ease;
  }

  .drawing-delete-btn:hover {
    color: var(--ui-color-danger);
    background: var(--ui-color-danger-soft);
    border-color: var(--ui-color-danger);
  }

  .delete-icon {
    width: 1rem;
    height: 1rem;
  }
}
</style>

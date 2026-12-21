<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@halo-dev/richtext-editor'
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { VButton, Toast } from '@halo-dev/components'
import ExcalidrawEditor from './ExcalidrawEditor.vue'
import { excalidrawCoreApiClient, apiExcalidrawCoreApiClient } from '../api'

const props = defineProps(nodeViewProps)

const showEditor = ref(false)
const drawingData = ref<string | null>(null)
const previewContent = ref<string | null>(null) // SVG 字符串或 PNG base64
const previewUrl = ref<string | null>(null) // 附件库 URL
const previewFormat = ref<'svg' | 'png'>('svg') // 预览格式
const previewAttachmentName = ref<string | null>(null) // 附件 metadata.name
const isLoading = ref(false)
const isSaving = ref(false)
const isExistingDrawing = ref(false)
const libraryItems = ref<any[]>([])
const libraryPage = ref(1)
const libraryTotalPages = ref(1)
const libraryPageSize = 50
const inputFileName = ref('')
const pendingSaveData = ref<{ jsonData: string; previewContent: string } | null>(null)
const pendingUpload = ref(false)
const nameDialogRef = ref<HTMLDialogElement | null>(null)
const nameInputRef = ref<HTMLInputElement | null>(null)

const showNameDialog = () => {
  nameDialogRef.value?.showModal()
  setTimeout(() => nameInputRef.value?.focus(), 100)
}

const closeNameDialog = () => {
  nameDialogRef.value?.close()
}

const fontCache = new Map<string, string>()

const drawingName = computed(() => props.node.attrs.drawingName)
const selected = computed(() => props.selected)

const FONT_CDN_BASE =
  'https://cdn.jsdmirror.com/npm/@excalidraw/excalidraw@0.17.6/dist/excalidraw-assets/'
const FONT_FILES: Record<string, string> = {
  Virgil: 'Virgil.woff2',
  Cascadia: 'Cascadia.woff2',
  Assistant: 'Assistant-Regular.woff2',
}

const embedFontsInSvg = async (svgString: string): Promise<string> => {
  const usedFonts = Object.keys(FONT_FILES).filter(
    (font) => svgString.includes(`"${font}"`) || svgString.includes(`'${font}'`),
  )
  if (usedFonts.length === 0) return svgString

  const fontData = await Promise.all(
    usedFonts.map(async (fontName) => {
      try {
        if (fontCache.has(fontName)) {
          return { fontName, base64: fontCache.get(fontName)! }
        }
        const res = await fetch(FONT_CDN_BASE + FONT_FILES[fontName])
        if (!res.ok) return null
        const blob = await res.blob()
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onloadend = () => resolve(reader.result as string)
          reader.readAsDataURL(blob)
        })
        fontCache.set(fontName, base64)
        return { fontName, base64 }
      } catch {
        return null
      }
    }),
  )

  let result = svgString
  fontData.filter(Boolean).forEach(({ fontName, base64 }: any) => {
    const regex = new RegExp(
      `(@font-face\\s*\\{[^}]*font-family:\\s*["']?${fontName}["']?[^}]*src:\\s*)url\\([^)]+\\)`,
      'g',
    )
    result = result.replace(regex, `$1url("${base64}")`)
  })
  return result
}

const openEditor = async () => {
  await loadLibraryItems()
  showEditor.value = true
}

const closeEditor = () => {
  showEditor.value = false
}

const handleFooterSave = () => {
  const event = new CustomEvent('excalidraw:save')
  document.dispatchEvent(event)
}

const handleClick = (e: MouseEvent) => {
  e.stopPropagation()
  const pos = props.getPos()
  if (typeof pos === 'number') {
    props.editor.commands.setNodeSelection(pos)
  }
}

const handleDblClick = (e: MouseEvent) => {
  e.stopPropagation()
  e.preventDefault()
  openEditor()
}

const handleEditEvent = () => {
  if (selected.value) {
    openEditor()
  }
}

const handleUploadEvent = () => {
  if (selected.value) {
    uploadToAttachment()
  }
}

onMounted(() => {
  document.addEventListener('excalidraw:edit', handleEditEvent)
  document.addEventListener('excalidraw:upload', handleUploadEvent)
})

onBeforeUnmount(() => {
  document.removeEventListener('excalidraw:edit', handleEditEvent)
  document.removeEventListener('excalidraw:upload', handleUploadEvent)
})

const handleSave = async (data: { elements: any[]; appState: any; files: any }) => {
  if (isSaving.value) return

  isSaving.value = true
  try {
    const { serializeAsJSON } = await import('@excalidraw/excalidraw')
    const jsonData = serializeAsJSON(data.elements, data.appState, data.files || {}, 'local')
    drawingData.value = jsonData

    let content: string
    if (previewFormat.value === 'png') {
      const { exportToBlob } = await import('@excalidraw/excalidraw')
      const blob = await exportToBlob({
        elements: data.elements,
        appState: {
          ...data.appState,
          exportWithDarkMode: false,
        },
        files: data.files,
        exportPadding: 10,
        mimeType: 'image/png',
        quality: 1,
        getDimensions: (width: number, height: number) => ({
          width: width * 3,
          height: height * 3,
          scale: 3,
        }),
      })
      content = await blobToBase64(blob)
    } else {
      const { exportToSvg } = await import('@excalidraw/excalidraw')
      const svg = await exportToSvg({
        elements: data.elements,
        appState: {
          ...data.appState,
          exportWithDarkMode: false,
          exportEmbedScene: true,
        },
        files: data.files,
        exportPadding: 10,
      })
      content = await embedFontsInSvg(svg.outerHTML)
    }

    previewContent.value = content

    if (!drawingName.value) {
      pendingSaveData.value = { jsonData, previewContent: content }
      pendingUpload.value = false
      inputFileName.value = ''
      showNameDialog()
      isSaving.value = false
      return
    }

    await saveDrawing(jsonData, content)
    closeEditor()
  } catch (error) {
    console.error('保存绘图失败:', error)
    Toast.error('保存失败')
  } finally {
    isSaving.value = false
  }
}

const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

const confirmFileName = async () => {
  const name = inputFileName.value.trim() || `drawing-${Date.now()}`
  closeNameDialog()

  isSaving.value = true
  try {
    if (pendingSaveData.value) {
      await saveDrawingWithName(
        name,
        pendingSaveData.value.jsonData,
        pendingSaveData.value.previewContent,
      )

      if (pendingUpload.value) {
        await doUploadToAttachment(name, pendingSaveData.value.jsonData)
      }

      pendingSaveData.value = null
      closeEditor()
    }
  } catch (error) {
    console.error('保存失败:', error)
    Toast.error('保存失败')
  } finally {
    isSaving.value = false
  }
}

const cancelNameModal = () => {
  closeNameDialog()
  pendingSaveData.value = null
  pendingUpload.value = false
}

const saveDrawingWithName = async (name: string, jsonData: string, content: string) => {
  const uploadResult = await uploadPreviewToAttachment(name, content)

  const drawingPayload: any = {
    apiVersion: 'excalidraw.xhhao.com/v1alpha1',
    kind: 'Drawing',
    metadata: { name },
    spec: {
      displayName: name,
      data: jsonData,
      previewUrl: uploadResult.url,
      previewFormat: previewFormat.value,
      previewAttachmentName: uploadResult.attachmentName,
    },
  }

  await excalidrawCoreApiClient.createDrawing({ drawing: drawingPayload })
  previewUrl.value = uploadResult.url
  previewAttachmentName.value = uploadResult.attachmentName
  isExistingDrawing.value = true
  props.updateAttributes({ drawingName: name })
  Toast.success('保存成功')
}

const saveDrawing = async (jsonData: string, content: string) => {
  const name = drawingName.value!
  const isNewDrawing = !isExistingDrawing.value

  const uploadResult = await uploadPreviewToAttachment(name, content)

  const drawingPayload: any = {
    apiVersion: 'excalidraw.xhhao.com/v1alpha1',
    kind: 'Drawing',
    metadata: { name },
    spec: {
      displayName: name,
      data: jsonData,
      previewUrl: uploadResult.url,
      previewFormat: previewFormat.value,
      previewAttachmentName: uploadResult.attachmentName,
    },
  }
  if (isExistingDrawing.value) {
    try {
      const { data: existing } = await excalidrawCoreApiClient.getDrawing({ name })
      drawingPayload.metadata = existing.metadata
      drawingPayload.spec = {
        ...existing.spec,
        displayName: name,
        data: jsonData,
        previewUrl: uploadResult.url,
        previewFormat: previewFormat.value,
        previewAttachmentName: uploadResult.attachmentName,
      }
      await excalidrawCoreApiClient.updateDrawing({ name, drawing: drawingPayload })
    } catch {
      await excalidrawCoreApiClient.createDrawing({ drawing: drawingPayload })
      isExistingDrawing.value = true
    }
  } else {
    await excalidrawCoreApiClient.createDrawing({ drawing: drawingPayload })
    isExistingDrawing.value = true
  }

  previewUrl.value = uploadResult.url
  previewAttachmentName.value = uploadResult.attachmentName
  if (isNewDrawing) {
    props.updateAttributes({ drawingName: name })
  }
}

const uploadPreviewToAttachment = async (
  fileName: string,
  content: string,
): Promise<{ url: string; attachmentName: string | null }> => {
  try {
    const { data } = await apiExcalidrawCoreApiClient.uploadPreviewImage({
      uploadPreviewRequest: {
        fileName,
        content,
        format: previewFormat.value,
        userName: '',
        oldAttachmentName: previewAttachmentName.value || '',
      },
    })
    if (data.url && data.url !== '未配置存储策略') {
      return { url: data.url, attachmentName: data.attachmentName || null }
    }
    return { url: '', attachmentName: null }
  } catch (e) {
    console.error('上传预览图失败:', e)
    return { url: '', attachmentName: null }
  }
}

const isUploading = ref(false)

const doUploadToAttachment = async (fileName: string, jsonContent: string) => {
  const { data } = await apiExcalidrawCoreApiClient.uploadExcalidrawFile({
    uploadRequest: { fileName, jsonContent, userName: '' },
  })
  if (data.url === 'ok') {
    Toast.success('已保存到附件库')
  } else if (data.url === '未配置存储策略') {
    Toast.warning('请先在插件设置中配置附件存储策略')
  } else {
    Toast.error('上传失败')
  }
}

const uploadToAttachment = async () => {
  if (isUploading.value) return

  if (!drawingName.value || !drawingData.value) {
    if (!drawingData.value) {
      Toast.warning('请先保存绘图')
      return
    }
    pendingSaveData.value = {
      jsonData: drawingData.value,
      previewContent: previewContent.value || '',
    }
    pendingUpload.value = true
    inputFileName.value = ''
    showNameDialog()
    return
  }

  isUploading.value = true
  try {
    await doUploadToAttachment(drawingName.value, drawingData.value)
  } catch (e) {
    console.error('上传失败:', e)
    Toast.error('上传失败')
  } finally {
    isUploading.value = false
  }
}

const loadDrawing = async () => {
  if (!drawingName.value) return

  isLoading.value = true
  try {
    const { data: drawing } = await excalidrawCoreApiClient.getDrawing({ name: drawingName.value })
    if (drawing.spec?.data) {
      drawingData.value = drawing.spec.data
      isExistingDrawing.value = true

      if (drawing.spec.previewUrl) {
        previewUrl.value = drawing.spec.previewUrl
        previewFormat.value = (drawing.spec.previewFormat as 'svg' | 'png') || 'svg'
        previewAttachmentName.value = drawing.spec.previewAttachmentName || null
      }
    }
  } catch (error: any) {
    if (error?.response?.status !== 404) {
      console.error('加载绘图失败:', error)
    }
    isExistingDrawing.value = false
  } finally {
    isLoading.value = false
  }
}

const fetchPreviewFormat = async () => {
  try {
    const { data } = await apiExcalidrawCoreApiClient.getPreviewFormat()
    if (data.format) {
      previewFormat.value = data.format as 'svg' | 'png'
    }
  } catch (e) {
    console.warn('获取预览格式设置失败:', e)
  }
}

const loadLibraryItems = async (page = 1) => {
  try {
    const { data } = await apiExcalidrawCoreApiClient.listDrawings({
      page,
      size: libraryPageSize,
    })
    libraryPage.value = page
    libraryTotalPages.value = Math.ceil((data.total || 0) / libraryPageSize) || 1
    const items = (data.items || [])
      .filter((drawing: any) => drawing.spec?.data)
      .map((drawing: any) => {
        try {
          const parsedData = JSON.parse(drawing.spec.data)
          return {
            id: drawing.metadata?.name,
            status: 'published',
            elements: parsedData.elements || [],
            created: new Date(drawing.metadata?.creationTimestamp || Date.now()).getTime(),
          }
        } catch {
          return null
        }
      })
      .filter(Boolean)
    libraryItems.value = items
  } catch (error) {
    console.error('加载素材库失败:', error)
  }
}

onMounted(async () => {
  await fetchPreviewFormat()
  if (drawingName.value) {
    loadDrawing()
  }
})

watch(
  () => drawingName.value,
  (newName) => {
    if (newName) {
      loadDrawing()
    }
  },
)
</script>

<template>
  <NodeViewWrapper class="excalidraw-node-wrapper" :class="{ 'is-selected': selected }">
    <div
      class="excalidraw-container"
      :style="{ height: node.attrs.height }"
      @click="handleClick"
      @dblclick="handleDblClick"
    >
      <div v-if="isLoading" class="excalidraw-loading">
        <span>加载中...</span>
      </div>

      <div v-else-if="previewUrl" class="excalidraw-preview">
        <img :src="previewUrl" class="preview-image" alt="Excalidraw Drawing" />
        <div class="preview-hint">
          <span>双击编辑 · 单击选中后可删除</span>
        </div>
      </div>

      <div v-else class="excalidraw-empty">
        <div class="empty-content">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <path d="M12 19l7-7 3 3-7 7-3-3z" />
            <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
            <path d="M2 2l7.586 7.586" />
            <circle cx="11" cy="11" r="2" />
          </svg>
          <span>双击创建 Excalidraw 绘图</span>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="showEditor" class="excalidraw-fullscreen-overlay">
        <div class="excalidraw-fullscreen-container">
          <ExcalidrawEditor
            :initial-data="drawingData"
            :library-items="libraryItems"
            @save="handleSave"
            @close="closeEditor"
          />
          <div class="excalidraw-floating-buttons">
            <VButton :disabled="isSaving" @click="closeEditor">取消</VButton>
            <VButton
              color="default"
              :loading="isUploading"
              :disabled="isSaving || isUploading"
              @click="uploadToAttachment"
            >
              保存到附件
            </VButton>
            <VButton
              color="secondary"
              :loading="isSaving"
              :disabled="isSaving"
              @click="handleFooterSave"
            >
              {{ isSaving ? '保存中...' : '保存' }}
            </VButton>
          </div>
          <div class="library-pagination">
            <VButton
              size="sm"
              :disabled="libraryPage <= 1"
              @click="loadLibraryItems(libraryPage - 1)"
            >
              ‹
            </VButton>
            <span class="page-info">素材 {{ libraryPage }}/{{ libraryTotalPages }}</span>
            <VButton
              size="sm"
              :disabled="libraryPage >= libraryTotalPages"
              @click="loadLibraryItems(libraryPage + 1)"
            >
              ›
            </VButton>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <dialog ref="nameDialogRef" class="name-dialog" @close="cancelNameModal">
        <div class="name-dialog-header">
          <h3>输入绘图名称</h3>
          <button type="button" class="close-btn" @click="cancelNameModal">×</button>
        </div>
        <div class="name-dialog-content">
          <p class="name-dialog-hint">请输入绘图名称，留空将自动生成</p>
          <input
            ref="nameInputRef"
            v-model="inputFileName"
            type="text"
            class="name-input"
            placeholder="例如：my-drawing"
            @keyup.enter="confirmFileName"
          />
        </div>
        <div class="name-dialog-footer">
          <button type="button" class="dialog-btn cancel-btn" @click="cancelNameModal">取消</button>
          <button
            type="button"
            class="dialog-btn confirm-btn"
            :disabled="isSaving"
            @click="confirmFileName"
          >
            {{ isSaving ? '保存中...' : '确定' }}
          </button>
        </div>
      </dialog>
    </Teleport>
  </NodeViewWrapper>
</template>

<style lang="scss" scoped>
@layer halo-plugins.excalidraw {
  .excalidraw-node-wrapper {
    width: 100%;
    margin: 1rem 0;

    &.is-selected .excalidraw-container {
      border-color: var(--ui-color-primary);
    }
  }

  .excalidraw-container {
    border: 2px dashed var(--ui-color-border);
    border-radius: var(--ui-radius-lg);
    overflow: hidden;
    background: var(--ui-color-surface-subtle);
    position: relative;
    min-height: 200px;
    cursor: pointer;
    transition:
      border-color 0.2s,
      background-color 0.2s;

    &:hover {
      border-color: var(--ui-color-border-strong);
    }
  }

  .excalidraw-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    min-height: 200px;
    color: var(--ui-color-foreground-muted);
  }

  .excalidraw-preview {
    width: 100%;
    height: 100%;
    position: relative;
    overflow: hidden;

    .preview-image {
      width: 100%;
      max-height: 500px;
      display: block;
      object-fit: contain;
      padding: 1rem;
      box-sizing: border-box;
    }

    .svg-container {
      width: 100%;
      min-height: 200px;
      max-height: 500px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      box-sizing: border-box;

      :deep(svg) {
        max-width: 100%;
        max-height: 100%;
        width: auto;
        height: auto;
        display: block;
        object-fit: contain;
      }
    }

    .preview-hint {
      position: absolute;
      bottom: 0;
      left: 0;
      right: 0;
      padding: 8px;
      background: linear-gradient(transparent, var(--ui-color-scrim-strong));
      color: var(--ui-color-foreground-inverse);
      font-size: 12px;
      text-align: center;
      opacity: 0;
      transition: opacity 0.2s;
    }

    &:hover .preview-hint {
      opacity: 1;
    }
  }

  .excalidraw-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    min-height: 200px;
    transition: background-color 0.2s;

    &:hover {
      background: var(--ui-color-surface-hover);
    }

    .empty-content {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      color: var(--ui-color-foreground-muted);

      svg {
        opacity: 0.5;
      }

      span {
        font-size: 0.875rem;
      }
    }
  }
}
</style>

<style lang="scss">
@layer halo-plugins.excalidraw {
  .excalidraw-fullscreen-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    z-index: 9999;
    background: var(--ui-color-surface);
  }

  .excalidraw-fullscreen-container {
    width: 100%;
    height: 100%;
    position: relative;
  }

  .excalidraw-floating-buttons {
    position: absolute;
    top: 16px;
    right: 106px;
    display: flex;
    gap: 8px;
    z-index: 4;
    align-items: center;
  }

  .library-pagination {
    position: fixed;
    bottom: 60px;
    left: 16px;
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--ui-color-surface-elevated);
    border: 1px solid var(--ui-color-border);
    padding: 8px 12px;
    border-radius: var(--ui-radius-lg);
    box-shadow: var(--ui-shadow-md);
    z-index: 10000;

    .page-info {
      font-size: 12px;
      color: var(--ui-color-foreground-muted);
      min-width: 70px;
      text-align: center;
    }
  }

  .name-dialog {
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-2xl);
    padding: 0;
    background: var(--ui-color-surface-elevated);
    color: var(--ui-color-foreground);
    box-shadow: var(--ui-shadow-2xl);
    max-width: 420px;
    width: 90%;
    overflow: hidden;

    &::backdrop {
      background: var(--ui-color-overlay);
      backdrop-filter: blur(4px);
    }
  }

  .name-dialog-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 20px 24px 16px;

    h3 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      color: var(--ui-color-foreground);
      letter-spacing: -0.025em;
    }

    .close-btn {
      background: none;
      border: none;
      font-size: 24px;
      line-height: 1;
      color: var(--ui-color-foreground-muted);
      cursor: pointer;
      padding: 4px;
      border-radius: var(--ui-radius-md);
      display: flex;
      align-items: center;
      justify-content: center;
      transition:
        background-color 0.15s,
        color 0.15s;

      &:hover {
        background: var(--ui-color-surface-hover);
        color: var(--ui-color-foreground);
      }
    }
  }

  .name-dialog-content {
    padding: 0 24px 24px;
  }

  .name-dialog-hint {
    margin: 0 0 16px;
    color: var(--ui-color-foreground-muted);
    font-size: 14px;
    line-height: 1.5;
  }

  .name-input {
    display: block;
    width: 100%;
    padding: 12px 14px;
    border: 1.5px solid var(--ui-color-input);
    border-radius: var(--ui-radius-xl);
    font-size: 15px;
    line-height: 1.5;
    outline: none;
    transition:
      border-color 0.2s ease,
      box-shadow 0.2s ease;
    box-sizing: border-box;
    background: var(--ui-color-surface);
    color: var(--ui-color-foreground);
    font-family: var(--ui-font-sans);

    &:hover {
      border-color: var(--ui-color-border-strong);
    }

    &:focus {
      border-color: var(--ui-color-ring);
      box-shadow: 0 0 0 var(--ui-focus-ring-width) var(--ui-color-primary-soft);
    }

    &::placeholder {
      color: var(--ui-color-foreground-subtle);
      font-weight: 400;
    }
  }

  .name-dialog-footer {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    padding: 16px 24px;
    background: var(--ui-color-surface-subtle);
    border-top: 1px solid var(--ui-color-border);
  }

  .dialog-btn {
    padding: 8px 18px;
    border-radius: var(--ui-radius-lg);
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      border-color 0.15s ease,
      box-shadow 0.15s ease;
    line-height: 1.25;

    &:disabled {
      opacity: var(--ui-opacity-disabled);
      cursor: not-allowed;
    }
  }

  .cancel-btn {
    background: var(--ui-color-surface);
    border: 1px solid var(--ui-color-border-strong);
    color: var(--ui-color-foreground-secondary);

    &:hover:not(:disabled) {
      background: var(--ui-color-surface-hover);
      color: var(--ui-color-foreground);
    }
  }

  .confirm-btn {
    background: var(--ui-color-primary);
    border: 1px solid transparent;
    color: var(--ui-color-primary-foreground);
    box-shadow: var(--ui-shadow-xs);

    &:hover:not(:disabled) {
      background: var(--ui-color-primary-hover);
      box-shadow: var(--ui-shadow-sm);
    }

    &:active:not(:disabled) {
      background: var(--ui-color-primary-active);
    }
  }
}
</style>

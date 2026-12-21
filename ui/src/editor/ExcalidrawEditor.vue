<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import * as React from 'react'
import * as ReactDOM from 'react-dom/client'

type ExcalidrawTheme = 'light' | 'dark'

const props = defineProps<{
  initialData?: string | null
  libraryItems?: any[]
}>()

const emit = defineEmits<{
  save: [data: { elements: any[]; appState: any; files: any }]
  close: []
}>()

const getHaloTheme = (): ExcalidrawTheme => {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

const containerRef = ref<HTMLDivElement | null>(null)
const isLoading = ref(true)
const loadError = ref<string | null>(null)
const currentTheme = ref<ExcalidrawTheme>(getHaloTheme())
let root: ReactDOM.Root | null = null
let reactContainer: HTMLDivElement | null = null
let excalidrawAPI: any = null
let renderExcalidraw: ((theme: ExcalidrawTheme) => void) | null = null
let isUnmounting = false
let isInitialized = false
let resizeObserver: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null

const triggerResize = () => {
  window.dispatchEvent(new Event('resize'))
}

const cleanupReact = () => {
  isUnmounting = true
  renderExcalidraw = null
  if (root) {
    try {
      root.unmount()
    } catch (e) {
      console.warn('React unmount warning:', e)
    }
    root = null
  }
  if (reactContainer && reactContainer.parentNode) {
    try {
      reactContainer.parentNode.removeChild(reactContainer)
    } catch {
      // ignore
    }
    reactContainer = null
  }
  isUnmounting = false
}

const initExcalidraw = async () => {
  if (isInitialized || !containerRef.value || isUnmounting) {
    return
  }
  isInitialized = true
  isLoading.value = true
  loadError.value = null

  try {
    const ExcalidrawModule = await import('@excalidraw/excalidraw')
    const { Excalidraw, MainMenu } = ExcalidrawModule

    let initialElements: any[] = []
    let initialAppState: any = {}
    let initialFiles: any = null

    if (props.initialData) {
      try {
        const data = JSON.parse(props.initialData)
        initialElements = data.elements || []
        initialAppState = data.appState || {}
        initialFiles = data.files || null
      } catch (e) {
        console.error('解析初始数据失败:', e)
      }
    }

    cleanupReact()
    await nextTick()

    if (!containerRef.value || isUnmounting) return

    reactContainer = document.createElement('div')
    reactContainer.style.width = '100%'
    reactContainer.style.height = '100%'
    reactContainer.style.display = 'flex'
    containerRef.value.appendChild(reactContainer)

    const customMenu = React.createElement(
      MainMenu,
      null,
      React.createElement(MainMenu.DefaultItems.LoadScene),
      React.createElement(MainMenu.DefaultItems.SaveToActiveFile),
      React.createElement(MainMenu.DefaultItems.Export),
      React.createElement(MainMenu.DefaultItems.SaveAsImage),
      React.createElement(MainMenu.DefaultItems.Help),
      React.createElement(MainMenu.DefaultItems.ClearCanvas),
      React.createElement(MainMenu.Separator),
      React.createElement(MainMenu.DefaultItems.ChangeCanvasBackground),
      React.createElement(MainMenu.Separator),
      React.createElement(
        MainMenu.ItemLink as any,
        { href: 'https://www.xhhao.com', children: '🏠 插件开发者博客' },
      ),
      React.createElement(
        MainMenu.ItemLink as any,
        { href: 'https://github.com/acanyo/excalidraw/issues', children: '💬 问题反馈' },
      ),
    )

    const initialDataPayload = {
      elements: initialElements,
      appState: {
        ...initialAppState,
        viewBackgroundColor: initialAppState.viewBackgroundColor || '#ffffff',
      },
      files: initialFiles,
      libraryItems: props.libraryItems || [],
    }

    const handleExcalidrawAPI = (api: any) => {
      excalidrawAPI = api
    }

    const uiOptions = {
      canvasActions: {
        export: { saveFileToDisk: true },
        loadScene: true,
        saveToActiveFile: true,
        saveAsImage: true,
        clearCanvas: true,
      },
      tools: {
        image: true,
      },
    }

    root = ReactDOM.createRoot(reactContainer)
    renderExcalidraw = (theme: ExcalidrawTheme) => {
      if (!root) return
      root.render(
        React.createElement(
          Excalidraw,
          {
            initialData: initialDataPayload,
            excalidrawAPI: handleExcalidrawAPI,
            langCode: 'zh-CN',
            theme,
            UIOptions: uiOptions,
          },
          customMenu,
        ),
      )
    }

    currentTheme.value = getHaloTheme()
    renderExcalidraw(currentTheme.value)
    isLoading.value = false

    if (containerRef.value) {
      resizeObserver = new ResizeObserver(() => {
        triggerResize()
      })
      resizeObserver.observe(containerRef.value)
    }

    setTimeout(triggerResize, 100)
    setTimeout(triggerResize, 300)
    setTimeout(triggerResize, 500)
  } catch (error) {
    console.error('加载 Excalidraw 失败:', error)
    loadError.value = String(error)
    isLoading.value = false
    isInitialized = false
  }
}

const handleSave = () => {
  if (!excalidrawAPI) {
    console.error('Excalidraw API 未初始化')
    return
  }

  const elements = excalidrawAPI.getSceneElements()
  const appState = excalidrawAPI.getAppState()
  const files = excalidrawAPI.getFiles()

  emit('save', {
    elements: JSON.parse(JSON.stringify(elements)),
    appState: {
      viewBackgroundColor: appState.viewBackgroundColor,
      currentItemFontFamily: appState.currentItemFontFamily,
      zoom: appState.zoom,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
    },
    files,
  })
}

const handleSaveEvent = () => {
  handleSave()
}

onMounted(() => {
  document.addEventListener('excalidraw:save', handleSaveEvent)
  themeObserver = new MutationObserver(() => {
    const nextTheme = getHaloTheme()
    if (nextTheme !== currentTheme.value) {
      currentTheme.value = nextTheme
      renderExcalidraw?.(nextTheme)
    }
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  setTimeout(() => {
    initExcalidraw()
  }, 100)
})

onBeforeUnmount(() => {
  document.removeEventListener('excalidraw:save', handleSaveEvent)
  if (themeObserver) {
    themeObserver.disconnect()
    themeObserver = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  cleanupReact()
  excalidrawAPI = null
  isInitialized = false
})

watch(
  () => props.initialData,
  (newVal, oldVal) => {
    if (!isUnmounting && isInitialized && newVal !== oldVal) {
      isInitialized = false
      initExcalidraw()
    }
  },
)
</script>

<template>
  <div class="excalidraw-editor">
    <div v-if="isLoading" class="editor-loading">
      <span>正在加载 Excalidraw...</span>
    </div>
    <div v-else-if="loadError" class="editor-error">
      <span>加载失败: {{ loadError }}</span>
    </div>
    <div
      ref="containerRef"
      class="editor-container"
      :style="{ display: isLoading || loadError ? 'none' : 'flex' }"
    ></div>
  </div>
</template>

<style lang="scss" scoped>
@layer halo-plugins.excalidraw {
  .excalidraw-editor {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    position: relative;
  }

  .editor-loading,
  .editor-error {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ui-color-foreground-muted);
  }

  .editor-error {
    color: var(--ui-color-danger);
  }

  .editor-container {
    flex: 1;
    width: 100%;
    height: 100%;
    position: relative;
  }
}
</style>

<style lang="scss">
@layer halo-plugins.excalidraw {
  .excalidraw-editor .editor-container {
    .excalidraw {
      width: 100%;
      height: 100%;
      touch-action: none;
    }

    .excalidraw-container {
      width: 100% !important;
      height: 100% !important;
    }

    canvas {
      touch-action: none;
    }
  }

  .excalidraw .context-menu ul,
  .excalidraw .context-menu li {
    list-style: none !important;
    margin: 0 !important;
    padding: 0 !important;
  }

  .excalidraw .context-menu ul {
    padding: 4px 0 !important;
  }

  .excalidraw .library-unit {
    width: 120px !important;
    height: 120px !important;
  }

  .excalidraw .library-unit__dragger {
    width: 100% !important;
    height: 100% !important;
  }

  .excalidraw .library-unit svg {
    max-width: 100% !important;
    max-height: 100% !important;
  }

  .excalidraw-modal-container,
  .excalidraw .Modal,
  .excalidraw .Dialog,
  .excalidraw [role='dialog'] {
    z-index: 99999 !important;
  }

  .excalidraw .layer-ui__library,
  .excalidraw .layer-ui__library-sidebar,
  .excalidraw .library-menu-items-container,
  .excalidraw .Stack,
  .excalidraw .library-menu-items-container__items {
    overflow: visible !important;
  }

  .excalidraw .layer-ui__library-sidebar {
    width: 400px !important;
    min-width: 400px !important;
    max-width: 90vw !important;
  }

  .excalidraw .sidebar {
    width: auto !important;
    max-width: 90vw !important;
  }

  .excalidraw .sidebar__wrapper {
    overflow: visible !important;
  }

  .excalidraw .dropdown-menu-group:has(.dropdown-menu-item__icon svg[class*='github']),
  .excalidraw .dropdown-menu-group:has(a[href*='github.com/excalidraw']),
  .excalidraw .dropdown-menu-group:has(a[href*='discord']),
  .excalidraw [class*='excalidraw-links'],
  .excalidraw .dropdown-menu-group--header:has(+ .dropdown-menu-group a[href*='github']) {
    display: none !important;
  }

  .excalidraw .HelpDialog a[href*='docs.excalidraw'],
  .excalidraw .HelpDialog a[href*='blog.excalidraw'],
  .excalidraw .HelpDialog a[href*='github.com/excalidraw'],
  .excalidraw [class*='HelpDialog'] a[href*='excalidraw'],
  .excalidraw .Modal a[href*='excalidraw.com'],
  .excalidraw .Dialog a[href*='excalidraw.com'] {
    display: none !important;
  }
}
</style>

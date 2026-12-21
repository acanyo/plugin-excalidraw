import { rsbuildConfig } from '@halo-dev/ui-plugin-bundler-kit/rsbuild'
import Icons from 'unplugin-icons/rspack'
import { pluginSass } from '@rsbuild/plugin-sass'
import { pluginReact } from '@rsbuild/plugin-react'
import type { ConfigParams, RsbuildConfig } from '@rsbuild/core'

const config: (env: ConfigParams) => RsbuildConfig = rsbuildConfig({
  rsbuild: {
    resolve: {
      alias: {
        '@': './src',
      },
    },
    source: {
      define: {
        'process.env': JSON.stringify({}),
      },
    },
    plugins: [pluginSass(), pluginReact()],
    tools: {
      rspack: {
        plugins: [Icons({ compiler: 'vue3' })],
      },
    },
  },
})

export default config

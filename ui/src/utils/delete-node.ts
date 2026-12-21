import type { Editor } from '@halo-dev/richtext-editor'
import { deleteNode as richtextDeleteNode } from '@halo-dev/richtext-editor'

export const deleteNode = (nodeType: string, editor: Editor) => {
  return richtextDeleteNode(nodeType, editor)
}

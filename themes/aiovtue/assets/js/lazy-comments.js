import { cleanupPageComments, initPageComments, initTwikooVisitors } from './comments.js'
import {
  customizeTwikooCommentForm,
  observeTwikooCommentForm,
  cleanupTwikooFormObserver,
} from './twikoo-form.js'

export { cleanupPageComments, cleanupTwikooFormObserver }

/** 评论区初始化（仅在页面存在评论/访问量元素时按需调用）。 */
export function mountComments() {
  initPageComments({
    onTwikooReady: () => {
      customizeTwikooCommentForm()
      observeTwikooCommentForm()
    },
  })
  initTwikooVisitors()
}

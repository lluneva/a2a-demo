// Vue's JSX type definitions (vue/jsx-runtime) don't declare a `children`
// prop on native HTML element attributes under TypeScript's "automatic" JSX
// runtime: tsc/esbuild merge JSX children into the props object, but Vue's
// own typings assume children are passed as h()'s third argument instead.
// This augmentation restores proper type-checking for JSX children on native
// elements. See https://github.com/vuejs/core/issues/7102.
import type { VNodeChild } from "vue";

declare module "@vue/runtime-dom" {
  interface HTMLAttributes {
    children?: VNodeChild | VNodeChild[];
  }
}

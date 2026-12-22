// Ant Design marks its modules "use client" for server rendering frameworks; that means nothing
// in a browser bundle, so the warning about it is dropped.
export default {
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return
        warn(warning)
      },
    },
  },
}

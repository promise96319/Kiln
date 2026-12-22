const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  // Empty for clipboard images that never existed on disk.
  pathFor: (file) => webUtils.getPathForFile(file),
  async call(operation, ...args) {
    const result = await ipcRenderer.invoke('workspace', operation, ...args)
    if (result.error) throw Error(result.error)
    return result.value
  },
  opened(fn) {
    const listener = (_event, id) => fn(id)
    ipcRenderer.on('opened', listener)
    return () => ipcRenderer.off('opened', listener)
  },
  subscribe(fn) {
    const listener = (_event, chat) => fn(chat)
    ipcRenderer.on('changed', listener)
    return () => ipcRenderer.off('changed', listener)
  },
})

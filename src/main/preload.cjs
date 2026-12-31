const { contextBridge, ipcRenderer, webUtils } = require('electron')
// macOS draws the window's buttons over the page: the page keeps room for them, except in full screen.
if (process.platform === 'darwin') {
  addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('inset'))
  ipcRenderer.on('fullscreen', (_event, on) => document.documentElement.classList.toggle('full', on))
}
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
  // ⌘W in an open file (main.mjs).
  closeFile(fn) {
    const listener = () => fn()
    ipcRenderer.on('closeFile', listener)
    return () => ipcRenderer.off('closeFile', listener)
  },
  // A file or a terminal that Claude puts on screen (tools.mjs), and for which conversation.
  shown(fn) {
    const listener = (_event, chat, what) => fn(chat, what)
    ipcRenderer.on('shown', listener)
    return () => ipcRenderer.off('shown', listener)
  },
  // What the shells print, where they are, and that they have ended (terminals.mjs).
  shell(fn) {
    const listener = (_event, key, data) => fn(key, data)
    ipcRenderer.on('shell', listener)
    return () => ipcRenderer.off('shell', listener)
  },
  // The scheduled tasks, after any of them has changed (schedules.mjs), and the runs dropped as too old.
  schedules(fn) {
    const listener = (_event, list, gone) => fn(list, gone)
    ipcRenderer.on('schedules', listener)
    return () => ipcRenderer.off('schedules', listener)
  },
  // Claude has changed the user's instructions (instructions.mjs).
  instructions(fn) {
    const listener = () => fn()
    ipcRenderer.on('instructions', listener)
    return () => ipcRenderer.off('instructions', listener)
  },
  subscribe(fn) {
    const listener = (_event, chat) => fn(chat)
    ipcRenderer.on('changed', listener)
    return () => ipcRenderer.off('changed', listener)
  },
})

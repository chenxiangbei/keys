'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('keys', {
  load: () => ipcRenderer.invoke('vault:load'),
  save: (vault) => ipcRenderer.invoke('vault:save', vault),
  exportVault: (text) => ipcRenderer.invoke('vault:export', text),
  importVault: () => ipcRenderer.invoke('vault:import'),
  showFile: () => ipcRenderer.invoke('vault:show')
})

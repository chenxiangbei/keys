'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('keys', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  status: () => ipcRenderer.invoke('vault:status'),
  load: () => ipcRenderer.invoke('vault:load'),
  save: (vault) => ipcRenderer.invoke('vault:save', vault),
  unlock: (pin) => ipcRenderer.invoke('vault:unlock', pin),
  enableEncryption: (pin) => ipcRenderer.invoke('vault:enable-encryption', pin),
  disableEncryption: (pin) => ipcRenderer.invoke('vault:disable-encryption', pin),
  changePin: (oldPin, newPin) => ipcRenderer.invoke('vault:change-pin', oldPin, newPin),
  decryptBackup: (text, pin) => ipcRenderer.invoke('vault:decrypt-backup', text, pin),
  exportVault: () => ipcRenderer.invoke('vault:export'),
  importVault: () => ipcRenderer.invoke('vault:import'),
  showFile: () => ipcRenderer.invoke('vault:show')
})

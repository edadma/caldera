import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('caldera', {
  // Colima VM
  colimaList: () => ipcRenderer.invoke('colima-list'),
  colimaStart: (profile?: string) => ipcRenderer.invoke('colima-start', profile),
  colimaStop: (profile?: string) => ipcRenderer.invoke('colima-stop', profile),
  colimaDelete: (profile: string) => ipcRenderer.invoke('colima-delete', profile),
  colimaStatus: (profile?: string) => ipcRenderer.invoke('colima-status', profile),

  // Docker containers
  dockerPs: () => ipcRenderer.invoke('docker-ps'),
  dockerStats: () => ipcRenderer.invoke('docker-stats'),
  dockerInspect: (id: string) => ipcRenderer.invoke('docker-inspect', id),
  dockerImages: () => ipcRenderer.invoke('docker-images'),
  dockerPull: (image: string) => ipcRenderer.invoke('docker-pull', image),
  dockerPullCancel: () => ipcRenderer.invoke('docker-pull-cancel'),
  dockerStart: (id: string) => ipcRenderer.invoke('docker-start', id),
  dockerStop: (id: string) => ipcRenderer.invoke('docker-stop', id),
  dockerRm: (id: string) => ipcRenderer.invoke('docker-rm', id),
  dockerRmi: (id: string) => ipcRenderer.invoke('docker-rmi', id),
  dockerLogs: (id: string, tail?: number) => ipcRenderer.invoke('docker-logs', id, tail),
})

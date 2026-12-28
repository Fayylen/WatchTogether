const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('watchTogether',{connect:url=>ipcRenderer.invoke('connect',url)});

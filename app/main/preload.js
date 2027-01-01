// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const EVENTS = ['frame', 'audio', 'device', 'upload', 'fullscreen', 'closing'];

contextBridge.exposeInMainWorld('host', {
  call: (name, ...args) => ipcRenderer.invoke('call', name, ...args),
  on: (event, fn) => { if (EVENTS.includes(event)) ipcRenderer.on(event, (_, ...args) => fn(...args)); },
  closed: (channel) => { if (/^closed-\d+$/.test(channel)) ipcRenderer.send(channel); },
  pathOf: (file) => webUtils.getPathForFile(file),
});

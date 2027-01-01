// Draws build/icon.png from the original artwork: a dark rounded tile with the "64" logo. Run with electron.
const { app, BrowserWindow } = require('electron'); const fs = require('node:fs'); const path = require('node:path');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }); await w.loadURL('about:blank');
  const src = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'icon-src.png')).toString('base64')}`;
  const url = await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src=${JSON.stringify(src)};await i.decode();const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');g.beginPath();g.roundRect(8,8,496,496,96);g.clip();g.fillStyle='#f4f1e8';g.fillRect(0,0,512,512);g.drawImage(i,0,0,512,512);return c.toDataURL('image/png')})()`);
  fs.writeFileSync(path.join(__dirname, 'icon.png'), Buffer.from(url.split(',')[1], 'base64')); app.quit();
});

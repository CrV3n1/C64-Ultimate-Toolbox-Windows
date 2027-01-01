// Drives the real window against the mock device: electron test/ui-smoke.cjs <control|capture> <output folder>
// The two parts are independent and can run at the same time.
const { app, BrowserWindow, webContents } = require('electron');
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
const part = process.argv.at(-2); const out = path.resolve(process.argv.at(-1), part); const ports = part === 'control' ? [18064, 18021] : [18164, 18121]; fs.mkdirSync(out, { recursive: true });
Object.assign(process.env, { C64_HTTP_PORT: String(ports[0]), C64_FTP_PORT: String(ports[1]), C64_NO_SCAN: '1', C64_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'c64ui-')), C64_CAPTURE_DIR: out });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }); const results = []; const check = (n, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${extra}`); };
require('../main/main.js');
app.whenReady().then(async () => {
  const mock = await (await import('./mock-device.mjs')).startMock({ httpPort: ports[0], ftpPort: ports[1], password: 'Secret' });
  try {
    await sleep(1500); const win = BrowserWindow.getAllWindows()[0]; const wc = win.webContents;
    wc.on('console-message', (e) => { if (e.level !== 'info' && e.level !== 'debug') console.log(`console ${e.level}: ${e.message}`); });
    const js = (c) => wc.executeJavaScript(`(async()=>{${c}})()`, true); const shot = async (n) => fs.writeFileSync(path.join(out, `${n}.png`), (await wc.capturePage()).toPNG());
    const click = (t) => js(`const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(b.title===${JSON.stringify(t)}||b.textContent.trim()===${JSON.stringify(t)})).at(-1); if(!b) throw new Error('no button '+${JSON.stringify(t)}); b.click();`);
    const key = (keyCode, type, modifiers = []) => wc.sendInputEvent({ type, keyCode, modifiers }); const inputs = () => mock.log.filter((l) => l.url === '/v1/machine:input').flatMap((l) => JSON.parse(l.body).events);
    win.setSize(1400, 880); win.focus(); await sleep(300); await shot('1-connect'); check('credits shown', await js(`return /CrV3n1/.test(document.querySelector('.credits').textContent) && /amiantos/.test(document.querySelector('.credits').textContent)`));
    await js(`document.querySelector('input[placeholder]').value='127.0.0.1'`); await click('Connect'); await sleep(700);
    await js(`document.querySelector('dialog input').value='wrong'`); await js(`document.querySelector('dialog .primary').click()`); await sleep(500);
    check('wrong password is explained', await js(`return document.querySelector('dialog').textContent.includes('Incorrect')`));
    await js(`document.querySelector('dialog input').value='Secret';document.querySelector('dialog .primary').click()`); await sleep(2800);
    check('connected with picture', await js(`return !document.getElementById('device').hidden && document.getElementById('notice').hidden`), await js(`return document.getElementById('status').textContent`));
    check('about 50 fps', Math.abs(parseInt(await js(`return document.getElementById('status').lastChild.textContent`), 10) - 50) <= 4);
    check('settings and drives loaded', await js(`return document.querySelectorAll('details.cat').length===3 && document.querySelectorAll('.drive').length===2`));
    if (part === 'control') {
    await js(`[...document.querySelectorAll('.node')].find(n=>n.title==='USB2').querySelector('.twist').click()`); await sleep(400);
    check('folder opens', await js(`return !!document.querySelector('.node[title="Cubic Dream.d64"]')`));
    await js(`document.querySelector('.node[title="Cubic Dream.d64"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`); await sleep(3900);
    check('disk mounted and typed', mock.drives.a.image_file === '/USB2/Cubic Dream.d64' && inputs().length === 14, `${inputs().length} events`);
    await js(`[...document.querySelectorAll('details.cat')][1].open=true`); await js(`document.querySelectorAll('details.cat')[1].querySelectorAll('.setting button')[1].click()`); await sleep(300);
    await js(`const i=document.querySelector('.setting input[type=number]');i.value='9';i.dispatchEvent(new Event('change'));i.blur()`); await sleep(300); check('setting changed', mock.configs['Drive A Settings']['Drive Bus ID'].current === '9');
    await click('Memory and Monitor'); await sleep(500); check('memory shown', await js(`return document.querySelectorAll('.hex i').length===256`));
    await js(`const i=document.querySelector('.term input');i.value='d e000 e010';i.form.requestSubmit()`); await sleep(400); check('monitor answers', await js(`return /E000: /.test(document.querySelector('.term').textContent)`));
    await click('Send Keyboard'); await sleep(200); await click('Enable'); await sleep(300); const before = inputs().length;
    key('A', 'keyDown'); await sleep(120); key('A', 'keyUp'); await sleep(250); const sent = inputs().slice(before); check('key press and release', sent.length === 2 && sent[0].transition === 'press' && sent[0].inputs[0] === 'a' && sent[1].transition === 'release', JSON.stringify(sent));
    await js(`const s=[...document.querySelectorAll('#inspector select')].find(s=>s.ariaLabel==='CRT preset');s.value='Home CRT';s.dispatchEvent(new Event('change'))`); await sleep(500); await shot('2-device');
    await click('BASIC Scratchpad'); await sleep(300); await click('Run on C64'); await sleep(600); check('BASIC uploaded', mock.memory[0x805] === 0x99 && mock.memory[0x2d] + mock.memory[0x2e] * 256 > 0x801); await shot('3-basic');
    } else {
    await click('App Settings'); await sleep(200); check('all CRT controls shown', await js(`return document.querySelectorAll('#inspector .slider').length===18 && !document.body.textContent.includes('[object')`));
    for (const p of ['P3 Amber', 'Old TV', 'Warm Glow', 'Clean']) { await js(`const s=[...document.querySelectorAll('#inspector select')].find(s=>s.ariaLabel==='CRT preset');s.value='${p}';s.dispatchEvent(new Event('change'))`); await sleep(500); await shot(`3-${p}`); await js(`dispatchEvent(new KeyboardEvent('keydown',{key:'S',ctrlKey:true,shiftKey:true}))`); await sleep(1100); }
    await click('Record (Ctrl+Shift+R)'); await sleep(4000); await click('Stop Recording (Ctrl+Shift+R)'); await sleep(1500);
    const dir = path.join(out, 'C64 Ultimate Toolbox'); const list = fs.readdirSync(dir); const vid = list.find((f) => /\.(mp4|webm)$/.test(f)); check('screenshots', list.filter((f) => f.endsWith('.png')).length === 4); check('recording', vid && fs.statSync(path.join(dir, vid)).size > 50000, `${vid} ${vid && fs.statSync(path.join(dir, vid)).size}`);
    const v = new BrowserWindow({ show: false }); fs.writeFileSync(path.join(out, 'player.html'), `<video src="C64 Ultimate Toolbox/${vid}"></video>`); await v.loadFile(path.join(out, 'player.html')); const meta = await v.webContents.executeJavaScript(`new Promise(r=>{const v=document.querySelector('video');const f=()=>r([v.duration,v.videoWidth,v.videoHeight,v.webkitAudioDecodedByteCount]);v.muted=true;v.play();setTimeout(f,1200)})`); v.destroy(); check('recording plays with sound', meta[0] > 3 && meta[0] < 6 && meta[1] > 300 && meta[3] > 0, JSON.stringify(meta));
    }
    await click('Disconnect'); await sleep(700); check('streams stopped on disconnect', Object.keys(mock.streams).length === 0); check('recent device listed', await js(`return document.getElementById('connect').textContent.includes('C64-Ultimate-MOCK')`)); await shot('4-recent');
    await js(`[...document.querySelectorAll('.item button')].find(b=>b.textContent.includes('MOCK')).click()`); await sleep(2000); check('reconnects with the saved password', await js(`return !document.getElementById('device').hidden`));
    const saved = fs.readFileSync(path.join(process.env.C64_USER_DATA, 'settings.json'), 'utf8'); check('password is not stored in clear text', !saved.includes('Secret') && saved.includes('passwords'));
    if (part === 'capture') { await click('Disconnect'); await sleep(500); await click('Viewer'); await js(`document.querySelectorAll('#connect input[type=number]').forEach((e,i)=>{e.value=23000+i})`); await click('Listen'); await sleep(300); mock.streams.video = { ip: '127.0.0.1', port: 23000 }; mock.streams.audio = { ip: '127.0.0.1', port: 23001 }; await sleep(2200); check('viewer mode shows the picture', await js(`return document.getElementById('notice').hidden && parseInt(document.getElementById('status').lastChild.textContent)>40`)); await shot('5-viewer'); mock.streams.video = mock.streams.audio = undefined; delete mock.streams.video; delete mock.streams.audio; }
    win.close(); await sleep(1500); check('streams stopped on close', Object.keys(mock.streams).length === 0);
  } catch (e) { console.log('FAIL', e); results.push(false); }
  mock.close(); console.log(results.every(Boolean) ? 'ALL PASSED' : 'SOME FAILED'); app.exit(results.every(Boolean) ? 0 : 1);
});
app.removeAllListeners('window-all-closed'); app.on('window-all-closed', () => {});
